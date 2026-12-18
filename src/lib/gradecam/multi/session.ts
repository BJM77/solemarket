/**
 * Multi-card GradeCam capture session state machine:
 * fronts -> flip-prompt -> backs -> review
 */
import type { Quad } from '@/lib/autocard/geometry';
import type { CardQuality } from './perspective-metrics';
import { pairFrontsAndBacks, type PairingResult } from './quad-matching';
import { clearAllGradeCamSessions, saveSession } from './pairing-store';

export type CardRotationDeg = 0 | 90 | 180 | 270;
export type RetakeTarget = 'front' | 'back' | 'both';
export type SessionPhase = 'fronts' | 'flip-prompt' | 'backs' | 'review' | 'retake-single';

export interface CapturedCardSide {
  index: number;
  quad: Quad;
  angleDeg: number;
  /** Reversible user rotation (0 | 90 | 180 | 270), baked into JPEG only once at upload/AI time. */
  rotationDeg: CardRotationDeg;
  quality: CardQuality;
  blob: Blob;
  previewUrl: string;
}

export interface MultiCardSession {
  id: string;
  phase: SessionPhase;
  createdAt: number;
  fronts: CapturedCardSide[];
  backs: CapturedCardSide[];
  pairing: PairingResult | null;
  frameWidth: number;
  frameHeight: number;
}

export function createSession(frameWidth: number, frameHeight: number): MultiCardSession {
  const id =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `gc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  return {
    id,
    phase: 'fronts',
    createdAt: Date.now(),
    fronts: [],
    backs: [],
    pairing: null,
    frameWidth,
    frameHeight,
  };
}

export async function commitFronts(
  session: MultiCardSession,
  fronts: CapturedCardSide[]
): Promise<MultiCardSession> {
  const next: MultiCardSession = { ...session, fronts, phase: 'flip-prompt' };
  await saveSession(next);
  return next;
}

export async function commitBacks(
  session: MultiCardSession,
  backs: CapturedCardSide[],
  backFrameWidth?: number,
  backFrameHeight?: number
): Promise<MultiCardSession> {
  // Normalize back coordinates if the backs frame resolution differed (e.g. uploaded photo)
  const sx = backFrameWidth && backFrameWidth > 0 ? session.frameWidth / backFrameWidth : 1;
  const sy = backFrameHeight && backFrameHeight > 0 ? session.frameHeight / backFrameHeight : 1;
  const normalizedBacks = backs.map((b) => ({
    ...b,
    quad: b.quad.map((p) => ({ x: p.x * sx, y: p.y * sy })) as Quad,
  }));

  const pairing = pairFrontsAndBacks(
    session.fronts.map((f) => f.quad),
    normalizedBacks.map((b) => b.quad),
    session.frameWidth,
    session.frameHeight
  );
  const next: MultiCardSession = {
    ...session,
    backs: normalizedBacks,
    pairing,
    phase: 'review',
  };
  await saveSession(next);
  return next;
}

/** Replace or attach a single card's back photo directly onto `frontIndex`. */
export async function replaceBackForFront(
  session: MultiCardSession,
  frontIndex: number,
  newBack: Omit<CapturedCardSide, 'index'>
): Promise<MultiCardSession> {
  const pairing = session.pairing ?? {
    backToFront: [],
    frontToBack: new Array(session.fronts.length).fill(-1),
    confidence: [],
    unmatchedBacks: [],
    unmatchedFronts: session.fronts.map((_, i) => i),
    usedRelativeNormalization: false,
    centroidShiftFraction: 0,
    cameraShifted: false,
  };

  const existingBackIdx = pairing.frontToBack[frontIndex];
  const backs = [...session.backs];
  const backToFront = [...pairing.backToFront];
  const frontToBack = [...pairing.frontToBack];
  const confidence = [...pairing.confidence];

  if (existingBackIdx >= 0 && existingBackIdx < backs.length) {
    URL.revokeObjectURL(backs[existingBackIdx].previewUrl);
    backs[existingBackIdx] = { ...newBack, index: existingBackIdx };
    confidence[existingBackIdx] = 1;
  } else {
    const addedIdx = backs.length;
    backs.push({ ...newBack, index: addedIdx });
    backToFront.push(frontIndex);
    frontToBack[frontIndex] = addedIdx;
    confidence.push(1);
  }

  const next: MultiCardSession = {
    ...session,
    backs,
    phase: 'review',
    pairing: {
      ...pairing,
      backToFront,
      frontToBack,
      confidence,
      unmatchedBacks: backToFront.map((fj, i) => (fj < 0 ? i : -1)).filter((i) => i >= 0),
      unmatchedFronts: frontToBack.map((bi, i) => (bi < 0 ? i : -1)).filter((i) => i >= 0),
    },
  };
  await saveSession(next);
  return next;
}

/** Replace a single front card in place without disturbing existing pairings. */
export async function replaceFrontForIndex(
  session: MultiCardSession,
  frontIndex: number,
  newFront: Omit<CapturedCardSide, 'index'>
): Promise<MultiCardSession> {
  if (frontIndex < 0 || frontIndex >= session.fronts.length) return session;
  const fronts = [...session.fronts];
  URL.revokeObjectURL(fronts[frontIndex].previewUrl);
  fronts[frontIndex] = { ...newFront, index: frontIndex };
  const next: MultiCardSession = {
    ...session,
    fronts,
    phase: 'review',
  };
  await saveSession(next);
  return next;
}

/** Cycle reversible rotation (0 -> 90 -> 180 -> 270 -> 0) without re-encoding the canonical Blob. */
export async function rotateCapturedSide(
  session: MultiCardSession,
  side: 'front' | 'back',
  index: number
): Promise<MultiCardSession> {
  const nextDeg = (cur: CardRotationDeg): CardRotationDeg =>
    (((cur + 90) % 360) as CardRotationDeg);

  const next: MultiCardSession =
    side === 'front'
      ? {
          ...session,
          fronts: session.fronts.map((f, i) =>
            i === index ? { ...f, rotationDeg: nextDeg(f.rotationDeg ?? 0) } : f
          ),
        }
      : {
          ...session,
          backs: session.backs.map((b, i) =>
            i === index ? { ...b, rotationDeg: nextDeg(b.rotationDeg ?? 0) } : b
          ),
        };
  await saveSession(next);
  return next;
}

/** Bake rotationDeg into a JPEG Blob once at upload/AI time (no-op when 0°). */
export async function rotateBlobIfNeeded(blob: Blob, rotationDeg: CardRotationDeg): Promise<Blob> {
  if (!rotationDeg) return blob;
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Could not decode card image for rotation.'));
      img.src = url;
    });
    const swap = rotationDeg === 90 || rotationDeg === 270;
    const c = document.createElement('canvas');
    c.width = swap ? img.naturalHeight : img.naturalWidth;
    c.height = swap ? img.naturalWidth : img.naturalHeight;
    const ctx = c.getContext('2d');
    if (!ctx) return blob;
    ctx.translate(c.width / 2, c.height / 2);
    ctx.rotate((rotationDeg * Math.PI) / 180);
    ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    return await new Promise<Blob>((resolve) =>
      c.toBlob((b) => resolve(b ?? blob), 'image/jpeg', 0.92)
    );
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Manual pairing override: assign `backIndex` to `frontIndex` (or `-1` to unassign). */
export async function setManualPairing(
  session: MultiCardSession,
  frontIndex: number,
  backIndex: number
): Promise<MultiCardSession> {
  if (!session.pairing) return session;
  const frontToBack = [...session.pairing.frontToBack];
  const backToFront = [...session.pairing.backToFront];
  const confidence = [...session.pairing.confidence];

  const prevBack = frontToBack[frontIndex];
  if (prevBack >= 0) backToFront[prevBack] = -1;

  if (backIndex >= 0 && backIndex < session.backs.length) {
    const prevFront = backToFront[backIndex];
    if (prevFront >= 0) frontToBack[prevFront] = -1;
    backToFront[backIndex] = frontIndex;
    frontToBack[frontIndex] = backIndex;
    confidence[backIndex] = 1;
  } else {
    frontToBack[frontIndex] = -1;
  }

  const next: MultiCardSession = {
    ...session,
    pairing: {
      ...session.pairing,
      backToFront,
      frontToBack,
      confidence,
      unmatchedBacks: backToFront.map((fj, i) => (fj < 0 ? i : -1)).filter((i) => i >= 0),
      unmatchedFronts: frontToBack.map((bi, i) => (bi < 0 ? i : -1)).filter((i) => i >= 0),
    },
  };
  await saveSession(next);
  return next;
}

export function revokeSessionUrls(session: MultiCardSession | null): void {
  if (!session) return;
  session.fronts.forEach((f) => f.previewUrl && URL.revokeObjectURL(f.previewUrl));
  session.backs.forEach((b) => b.previewUrl && URL.revokeObjectURL(b.previewUrl));
}

export async function discardSession(session: MultiCardSession | null): Promise<void> {
  revokeSessionUrls(session);
  await clearAllGradeCamSessions();
}
