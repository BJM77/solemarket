'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Camera, ImagePlus, Loader2, Pipette, RotateCcw, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import { useUser } from '@/firebase';
import { createCardDraft, type BulkDefaults } from '@/lib/bulk/process-card';
import {
  loadCalibratedMat,
  sampleEmptyMatFromRgba,
  saveCalibratedMat,
} from '@/lib/autocard/mat-calibration';
import { detectCardsInRgba, quadCenter, type DetectedCard } from '@/lib/gradecam/multi/detect-multi';
import { assessAndRectifyCard } from '@/lib/gradecam/multi/perspective-metrics';
import { grabStillWithSettle } from '@/lib/gradecam/multi/capture-still';
import { loadLatestSession } from '@/lib/gradecam/multi/pairing-store';
import {
  commitBacks,
  commitFronts,
  createSession,
  discardSession,
  replaceBackForFront,
  replaceFrontForIndex,
  revokeSessionUrls,
  rotateBlobIfNeeded,
  rotateCapturedSide,
  type CapturedCardSide,
  type MultiCardSession,
  type RetakeTarget,
} from '@/lib/gradecam/multi/session';
import DraftReviewGrid from '@/components/bulk/DraftReviewGrid';
import { MultiCardStage } from './MultiCardStage';
import { FlipGuide } from './FlipGuide';
import { PairingReview, type GradeCamBatchDefaults } from './PairingReview';

function pickCentermostCard(cards: DetectedCard[], fw: number, fh: number): DetectedCard | null {
  if (cards.length === 0) return null;
  const cx = fw / 2;
  const cy = fh / 2;
  return [...cards].sort((a, b) => {
    const ca = quadCenter(a.quad);
    const cb = quadCenter(b.quad);
    return Math.hypot(ca.x - cx, ca.y - cy) - Math.hypot(cb.x - cx, cb.y - cy);
  })[0];
}

export function MultiCardCapture() {
  const { user } = useUser();
  const router = useRouter();
  const { toast } = useToast();

  const videoRef = useRef<HTMLVideoElement>(null);
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  const [cards, setCards] = useState<DetectedCard[]>([]);
  const [liveFrameDims, setLiveFrameDims] = useState<{ w: number; h: number }>({ w: 1920, h: 1080 });
  const [session, setSession] = useState<MultiCardSession | null>(null);
  const sessionRef = useRef<MultiCardSession | null>(null);
  sessionRef.current = session;

  const [retakeState, setRetakeState] = useState<{ frontIdx: number; target: RetakeTarget } | null>(
    null
  );
  const [recoveredSession, setRecoveredSession] = useState<MultiCardSession | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [savingDrafts, setSavingDrafts] = useState(false);
  const [createdDraftIds, setCreatedDraftIds] = useState<string[]>([]);
  const [reviewingDrafts, setReviewingDrafts] = useState(false);
  const [batchDefaults, setBatchDefaults] = useState<GradeCamBatchDefaults>({
    price: '',
    tier: 'none',
    condition: 'Near Mint',
  });

  useEffect(() => {
    let alive = true;
    void loadLatestSession().then((saved) => {
      if (!alive || !saved) return;
      if (saved.fronts.length > 0) setRecoveredSession(saved);
    });
    return () => {
      alive = false;
      revokeSessionUrls(sessionRef.current);
    };
  }, []);

  const side: 'front' | 'back' =
    retakeState
      ? retakeState.target === 'front'
        ? 'front'
        : 'back'
      : !session || session.phase === 'fronts'
        ? 'front'
        : 'back';

  const handleDetected = useCallback((detected: DetectedCard[], fw: number, fh: number) => {
    setCards(detected);
    setLiveFrameDims({ w: fw, h: fh });
  }, []);

  const handleTrackReady = useCallback((track: MediaStreamTrack | null) => {
    trackRef.current = track;
  }, []);

  const handleSampleEmptyMat = useCallback(() => {
    const v = videoRef.current;
    if (!v || v.videoWidth <= 0 || v.videoHeight <= 0) {
      toast({ title: 'Camera not ready', description: 'Wait for the camera preview before sampling.' });
      return;
    }
    const c = document.createElement('canvas');
    c.width = 320;
    c.height = Math.round((320 * v.videoHeight) / v.videoWidth);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    ctx.drawImage(v, 0, 0, c.width, c.height);
    const mat = sampleEmptyMatFromRgba(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
    saveCalibratedMat(window.localStorage, mat);
    toast({
      title: mat.isUniform ? `Surface calibrated (${mat.hex})` : 'Surface sampled (uneven lighting)',
      description: mat.isUniform
        ? 'GradeCam will now lock onto cards against your exact mat colour.'
        : 'Saved, though a plainer empty area gives cleaner edges.',
    });
  }, [toast]);

  const processFullFrame = useCallback(
    async (
      imageData: { data: Uint8ClampedArray; width: number; height: number },
      detectedQuads: DetectedCard[]
    ) => {
      if (detectedQuads.length === 0) {
        toast({
          title: 'No cards detected in that frame',
          description: 'Place cards on a contrasting plain surface with a small gap between them.',
          variant: 'destructive',
        });
        return;
      }

      // Single-card retake mode: pick the detected card closest to frame center
      if (retakeState && session) {
        const chosen = pickCentermostCard(detectedQuads, imageData.width, imageData.height);
        if (!chosen) return;
        const res = await assessAndRectifyCard(imageData, chosen.quad, retakeState.frontIdx);
        const newSide: Omit<CapturedCardSide, 'index'> = {
          quad: session.fronts[retakeState.frontIdx].quad,
          angleDeg: chosen.angleDeg,
          rotationDeg: 0,
          quality: res.quality,
          blob: res.blob,
          previewUrl: URL.createObjectURL(res.blob),
        };

        const prevBackIdx = session.pairing?.frontToBack[retakeState.frontIdx] ?? -1;
        const oldBqi =
          retakeState.target === 'front'
            ? session.fronts[retakeState.frontIdx]?.quality.bqi.composite ?? 0
            : prevBackIdx >= 0
              ? session.backs[prevBackIdx]?.quality.bqi.composite ?? 0
              : 0;

        const next =
          retakeState.target === 'front'
            ? await replaceFrontForIndex(session, retakeState.frontIdx, newSide)
            : await replaceBackForFront(session, retakeState.frontIdx, newSide);

        setSession(next);
        setRetakeState(null);
        setCards([]);
        toast({
          title: `Card #${retakeState.frontIdx + 1} ${retakeState.target} updated`,
          description: `BQI ${res.quality.bqi.composite}${oldBqi ? ` (was ${oldBqi})` : ''}`,
        });
        return;
      }

      const capturedSides: CapturedCardSide[] = [];
      for (let i = 0; i < detectedQuads.length; i++) {
        const c = detectedQuads[i];
        const res = await assessAndRectifyCard(imageData, c.quad, i);
        capturedSides.push({
          index: i,
          quad: c.quad,
          angleDeg: c.angleDeg,
          rotationDeg: 0,
          quality: res.quality,
          blob: res.blob,
          previewUrl: URL.createObjectURL(res.blob),
        });
      }

      if (!session || session.phase === 'fronts') {
        revokeSessionUrls(session);
        const fresh = createSession(imageData.width, imageData.height);
        const next = await commitFronts(fresh, capturedSides);
        setSession(next);
        setCards([]);
      } else {
        session.backs.forEach((b) => URL.revokeObjectURL(b.previewUrl));
        const next = await commitBacks(session, capturedSides, imageData.width, imageData.height);
        setSession(next);
        setCards([]);
      }
    },
    [retakeState, session, toast]
  );

  const handleCaptureLive = useCallback(async () => {
    const v = videoRef.current;
    if (!v || v.videoWidth <= 0 || v.videoHeight <= 0 || cards.length === 0) return;
    setCapturing(true);
    try {
      const still = await grabStillWithSettle(trackRef.current, v);
      const frame = still.imageData;

      const savedMat = loadCalibratedMat(window.localStorage);
      const freshDetected = detectCardsInRgba(frame.data, frame.width, frame.height, {
        bg: savedMat?.background ?? 'auto',
        mat:
          savedMat && savedMat.isUniform !== false
            ? {
                r: savedMat.r,
                g: savedMat.g,
                b: savedMat.b,
                threshold: savedMat.threshold,
                maskMode: savedMat.maskMode,
              }
            : null,
      });

      const scaledFallback = cards.map((c) => ({
        ...c,
        quad: c.quad.map((p) => ({
          x: (p.x / Math.max(1, v.videoWidth)) * frame.width,
          y: (p.y / Math.max(1, v.videoHeight)) * frame.height,
        })) as typeof c.quad,
      }));

      await processFullFrame(frame, freshDetected.length > 0 ? freshDetected : scaledFallback);
    } catch (e: any) {
      toast({
        title: 'Capture failed',
        description: e?.message || 'Could not process frame.',
        variant: 'destructive',
      });
    } finally {
      setCapturing(false);
    }
  }, [cards, processFullFrame, toast]);

  const handleUploadPicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setCapturing(true);
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Could not load uploaded image.'));
        img.src = url;
      });
      const c = document.createElement('canvas');
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('Canvas unavailable.');
      ctx.drawImage(img, 0, 0);
      const frame = ctx.getImageData(0, 0, c.width, c.height);

      const savedMat = loadCalibratedMat(window.localStorage);
      const detected = detectCardsInRgba(frame.data, frame.width, frame.height, {
        bg: savedMat?.background ?? 'auto',
        mat:
          savedMat && savedMat.isUniform !== false
            ? {
                r: savedMat.r,
                g: savedMat.g,
                b: savedMat.b,
                threshold: savedMat.threshold,
                maskMode: savedMat.maskMode,
              }
            : null,
      });
      await processFullFrame(frame, detected);
    } catch (err: any) {
      toast({
        title: 'Photo detection failed',
        description: err?.message || 'Try a clearer photo on a contrasting plain surface.',
        variant: 'destructive',
      });
    } finally {
      URL.revokeObjectURL(url);
      setCapturing(false);
    }
  };

  const handleCreateDrafts = async () => {
    if (!session) return;
    if (!user) {
      router.push('/sign-in?redirect=%2Fgradecam%2Fmulti');
      return;
    }

    setSavingDrafts(true);
    const draftIds: string[] = [];
    let failed = 0;

    const parsedPrice = Number(batchDefaults.price);
    const defaults: BulkDefaults = {
      condition: batchDefaults.condition,
      ...(Number.isFinite(parsedPrice) && parsedPrice > 0 ? { price: parsedPrice } : {}),
      ...(batchDefaults.tier !== 'none'
        ? { multiCardTier: batchDefaults.tier, isBundleEligible: true }
        : {}),
    };

    try {
      const frontToBack = session.pairing?.frontToBack ?? session.fronts.map(() => -1);
      for (let frontIdx = 0; frontIdx < session.fronts.length; frontIdx++) {
        const front = session.fronts[frontIdx];
        const backIdx = frontToBack[frontIdx] ?? -1;
        const back = backIdx >= 0 ? session.backs[backIdx] : null;
        try {
          const finalFrontBlob = await rotateBlobIfNeeded(front.blob, front.rotationDeg ?? 0);
          const finalBackBlob = back
            ? await rotateBlobIfNeeded(back.blob, back.rotationDeg ?? 0)
            : null;
          const res = await createCardDraft(user.uid, finalFrontBlob, finalBackBlob, defaults);
          if (res?.draftId) draftIds.push(res.draftId);
        } catch {
          failed++;
        }
      }

      if (draftIds.length > 0) {
        setCreatedDraftIds((prev) => [...prev, ...draftIds]);
        await discardSession(session);
        setSession(null);
        setReviewingDrafts(true);
        toast({
          title: `${draftIds.length} card draft${draftIds.length === 1 ? '' : 's'} created`,
          description:
            failed > 0
              ? `${failed} card(s) failed to upload.`
              : 'All angled cards rectified, paired, and AI-drafted!',
        });
      } else {
        toast({
          title: 'Could not save drafts',
          description: 'Please check your connection and try again.',
          variant: 'destructive',
        });
      }
    } finally {
      setSavingDrafts(false);
    }
  };

  const handleResetAll = async () => {
    await discardSession(session);
    setSession(null);
    setRetakeState(null);
    setCards([]);
  };

  if (reviewingDrafts) {
    return (
      <div className="container mx-auto max-w-4xl py-6 px-4 space-y-4">
        <div className="flex items-center justify-between">
          <Button variant="outline" onClick={() => setReviewingDrafts(false)}>
            ← Scan Another Multi-Card Batch
          </Button>
          <span className="text-xs text-muted-foreground">
            {createdDraftIds.length} draft{createdDraftIds.length === 1 ? '' : 's'} ready
          </span>
        </div>
        <DraftReviewGrid ids={createdDraftIds} />
      </div>
    );
  }

  const retakeGhostUrl =
    retakeState && session
      ? retakeState.target === 'front'
        ? session.fronts[retakeState.frontIdx]?.previewUrl ?? null
        : (() => {
            const bi = session.pairing?.frontToBack[retakeState.frontIdx] ?? -1;
            return bi >= 0 ? session.backs[bi]?.previewUrl ?? null : null;
          })()
      : null;

  return (
    <div className="min-h-dvh bg-zinc-950 text-white">
      <input
        ref={uploadInputRef}
        type="file"
        accept="image/*"
        onChange={handleUploadPicked}
        className="hidden"
        data-testid="gradecam-upload-input"
      />

      <header className="px-4 py-3 border-b border-zinc-800 bg-zinc-950/90 backdrop-blur sticky top-0 z-20">
        <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <Link href="/gradecam" className="text-xs text-zinc-400 hover:text-white">
                ← GradeCam
              </Link>
              <Badge variant="outline" className="border-emerald-500/40 text-emerald-300 text-[10px]">
                Angled Multi-Card + Smart Flip
              </Badge>
            </div>
            <h1 className="font-bold text-base sm:text-lg mt-0.5">
              {retakeState
                ? `Retake Card #${retakeState.frontIdx + 1} (${retakeState.target === 'front' ? 'Front' : 'Back'})`
                : !session || session.phase === 'fronts'
                  ? 'Step 1 of 3 — Capture Fronts (Any Angle)'
                  : session.phase === 'flip-prompt'
                    ? 'Step 2 of 3 — Flip Cards in Place'
                    : session.phase === 'backs'
                      ? `Step 2 of 3 — Capture Backs (Matching ${session.fronts.length} Fronts)`
                      : 'Step 3 of 3 — Spatial Pairing & BQI Review'}
            </h1>
          </div>

          <div className="flex items-center gap-2">
            {(!session || session.phase === 'fronts' || session.phase === 'backs' || retakeState) && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={handleSampleEmptyMat}
                className="h-8 text-xs border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800 hover:text-white"
              >
                <Pipette className="h-3.5 w-3.5 mr-1.5" />
                Sample Mat
              </Button>
            )}
            {createdDraftIds.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                onClick={() => setReviewingDrafts(true)}
                className="font-bold h-8 text-xs"
              >
                Review Drafts ({createdDraftIds.length})
              </Button>
            )}
          </div>
        </div>
      </header>

      <main className="p-4 max-w-4xl mx-auto space-y-4">
        {recoveredSession && !session && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-200">
            <span>
              Recovered an unfinished {recoveredSession.fronts.length}-card GradeCam session.
            </span>
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                className="h-7 text-xs font-bold bg-amber-400 text-slate-950 hover:bg-amber-300"
                onClick={() => {
                  setSession(recoveredSession);
                  setRecoveredSession(null);
                }}
              >
                Resume Batch
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 text-xs text-zinc-300"
                onClick={() => {
                  void discardSession(recoveredSession);
                  setRecoveredSession(null);
                }}
              >
                Discard
              </Button>
            </div>
          </div>
        )}

        {session?.phase === 'review' && !retakeState ? (
          <PairingReview
            session={session}
            saving={savingDrafts}
            batchDefaults={batchDefaults}
            onBatchDefaultsChange={setBatchDefaults}
            onSessionChange={setSession}
            onStartRetakeSingle={(frontIdx, target) => setRetakeState({ frontIdx, target })}
            onRetakeAllBacks={() => setSession({ ...session, phase: 'backs' })}
            onResetAll={() => void handleResetAll()}
            onCreateDrafts={() => void handleCreateDrafts()}
          />
        ) : session?.phase === 'flip-prompt' && !retakeState ? (
          <FlipGuide
            fronts={session.fronts}
            onRotateFront={(idx) => {
              void rotateCapturedSide(session, 'front', idx).then(setSession);
            }}
            onReady={() => setSession({ ...session, phase: 'backs' })}
            onRetakeFronts={() => void handleResetAll()}
          />
        ) : (
          <>
            <p className="text-xs text-zinc-400">
              {retakeState
                ? `Hold Card #${retakeState.frontIdx + 1} (${retakeState.target}) in the center of the frame. The card closest to center will replace only this side.`
                : !session || session.phase === 'fronts'
                  ? 'Lay out 1–8 cards on a plain contrasting surface at any angle. Tap anywhere on the video to focus.'
                  : 'Line up the camera over the flipped cards (faint F1..FN guides show where the fronts sat). Relative spatial matching pairs every back automatically.'}
            </p>

            <MultiCardStage
              videoRef={videoRef}
              cards={cards}
              retakeGhostUrl={retakeGhostUrl}
              ghostFrontQuads={
                !retakeState && side === 'back' && session
                  ? session.fronts.map(
                      (f) =>
                        f.quad.map((p) => ({
                          x: (p.x / Math.max(1, session.frameWidth)) * liveFrameDims.w,
                          y: (p.y / Math.max(1, session.frameHeight)) * liveFrameDims.h,
                        })) as typeof f.quad
                    )
                  : undefined
              }
              onDetected={handleDetected}
              onTrackReady={handleTrackReady}
              side={side}
              paused={capturing}
            />

            <div className="flex flex-wrap items-center justify-between gap-2 text-sm px-1">
              <span className="text-zinc-300 font-medium">
                {cards.length === 0
                  ? 'Place cards on a plain background…'
                  : retakeState
                    ? `${cards.length} card${cards.length === 1 ? '' : 's'} detected — center card will be captured`
                    : `${cards.length} card${cards.length === 1 ? '' : 's'} detected${
                        side === 'back' && session ? ` (expecting ${session.fronts.length})` : ''
                      }`}
              </span>
              {cards.length > 0 && (
                <span className="text-xs text-emerald-400 font-semibold">
                  Tap video to focus · full-res still + burst fallback
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <Button
                type="button"
                variant="outline"
                onClick={() => uploadInputRef.current?.click()}
                disabled={capturing}
                className="h-12 px-4 rounded-xl border-zinc-700 bg-zinc-900 text-zinc-200 hover:bg-zinc-800 hover:text-white"
              >
                <ImagePlus className="h-4 w-4 mr-1.5" />
                Upload Photo
              </Button>

              {retakeState && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setRetakeState(null)}
                  disabled={capturing}
                  className="h-12 px-3 rounded-xl text-zinc-400 hover:text-white hover:bg-zinc-900"
                >
                  Cancel
                </Button>
              )}

              {!retakeState && side === 'back' && session && (
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setSession({ ...session, phase: 'flip-prompt' })}
                  disabled={capturing}
                  className="h-12 px-3 rounded-xl text-zinc-400 hover:text-white hover:bg-zinc-900"
                >
                  <RotateCcw className="h-4 w-4 mr-1" />
                  Back
                </Button>
              )}

              <Button
                type="button"
                onClick={() => void handleCaptureLive()}
                disabled={cards.length === 0 || capturing}
                className="flex-1 h-12 rounded-xl bg-emerald-500 text-slate-950 font-bold hover:bg-emerald-400 disabled:opacity-40"
                data-testid="gradecam-capture-btn"
              >
                {capturing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin mr-2" />
                    Settling &amp; Capturing…
                  </>
                ) : retakeState ? (
                  <>
                    <Camera className="h-4 w-4 mr-2" />
                    Capture Replacement {retakeState.target === 'front' ? 'Front' : 'Back'}
                  </>
                ) : side === 'front' ? (
                  <>
                    <Camera className="h-4 w-4 mr-2" />
                    Capture {cards.length || ''} Front{cards.length === 1 ? '' : 's'}
                  </>
                ) : (
                  <>
                    <Sparkles className="h-4 w-4 mr-2" />
                    Capture {cards.length || ''} Back{cards.length === 1 ? '' : 's'} &amp; Auto-Pair
                  </>
                )}
              </Button>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
