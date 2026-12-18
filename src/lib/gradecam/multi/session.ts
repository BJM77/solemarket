/**
 * Multi-card GradeCam capture session state machine:
 * fronts -> flip-prompt -> backs -> review
 */
import type { Quad } from '@/lib/autocard/geometry';
import type { CardQuality } from './perspective-metrics';
import { pairFrontsAndBacks, type PairingResult } from './quad-matching';
import { clearAllGradeCamSessions, saveSession } from './pairing-store';

export type SessionPhase = 'fronts' | 'flip-prompt' | 'backs' | 'review';

export interface CapturedCardSide {
  index: number;
  quad: Quad;
  angleDeg: number;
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
