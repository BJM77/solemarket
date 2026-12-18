'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Camera, ImagePlus, Loader2, RotateCcw, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import { useUser } from '@/firebase';
import { createCardDraft } from '@/lib/bulk/process-card';
import { loadCalibratedMat } from '@/lib/autocard/mat-calibration';
import { detectCardsInRgba, type DetectedCard } from '@/lib/gradecam/multi/detect-multi';
import { assessAndRectifyCard } from '@/lib/gradecam/multi/perspective-metrics';
import { loadLatestSession } from '@/lib/gradecam/multi/pairing-store';
import {
  commitBacks,
  commitFronts,
  createSession,
  discardSession,
  revokeSessionUrls,
  type CapturedCardSide,
  type MultiCardSession,
} from '@/lib/gradecam/multi/session';
import DraftReviewGrid from '@/components/bulk/DraftReviewGrid';
import { MultiCardStage } from './MultiCardStage';
import { FlipGuide } from './FlipGuide';
import { PairingReview } from './PairingReview';

export function MultiCardCapture() {
  const { user } = useUser();
  const router = useRouter();
  const { toast } = useToast();

  const videoRef = useRef<HTMLVideoElement>(null);
  const uploadInputRef = useRef<HTMLInputElement | null>(null);

  const [cards, setCards] = useState<DetectedCard[]>([]);
  const [liveFrameDims, setLiveFrameDims] = useState<{ w: number; h: number }>({ w: 1920, h: 1080 });
  const [session, setSession] = useState<MultiCardSession | null>(null);
  const sessionRef = useRef<MultiCardSession | null>(null);
  sessionRef.current = session;

  const [recoveredSession, setRecoveredSession] = useState<MultiCardSession | null>(null);
  const [capturing, setCapturing] = useState(false);
  const [savingDrafts, setSavingDrafts] = useState(false);
  const [createdDraftIds, setCreatedDraftIds] = useState<string[]>([]);
  const [reviewingDrafts, setReviewingDrafts] = useState(false);

  // Restore any interrupted IndexedDB session on mount
  useEffect(() => {
    let alive = true;
    void loadLatestSession().then((saved) => {
      if (!alive || !saved) return;
      if (saved.fronts.length > 0) {
        setRecoveredSession(saved);
      }
    });
    return () => {
      alive = false;
      revokeSessionUrls(sessionRef.current);
    };
  }, []);

  const side: 'front' | 'back' =
    !session || session.phase === 'fronts' ? 'front' : 'back';

  const handleDetected = useCallback((detected: DetectedCard[], fw: number, fh: number) => {
    setCards(detected);
    setLiveFrameDims({ w: fw, h: fh });
  }, []);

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

      const capturedSides: CapturedCardSide[] = [];
      for (let i = 0; i < detectedQuads.length; i++) {
        const c = detectedQuads[i];
        const res = await assessAndRectifyCard(imageData, c.quad, i);
        capturedSides.push({
          index: i,
          quad: c.quad,
          angleDeg: c.angleDeg,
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
    [session, toast]
  );

  const handleCaptureLive = useCallback(async () => {
    const v = videoRef.current;
    if (!v || v.videoWidth <= 0 || v.videoHeight <= 0 || cards.length === 0) return;
    setCapturing(true);
    try {
      const c = document.createElement('canvas');
      c.width = v.videoWidth;
      c.height = v.videoHeight;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('Canvas unavailable.');
      ctx.drawImage(v, 0, 0, c.width, c.height);
      const frame = ctx.getImageData(0, 0, c.width, c.height);

      // Re-run full-frame detection on the crisp captured still (falling back to live quads)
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

      await processFullFrame(frame, freshDetected.length > 0 ? freshDetected : cards);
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

    try {
      const frontToBack = session.pairing?.frontToBack ?? session.fronts.map(() => -1);
      for (let frontIdx = 0; frontIdx < session.fronts.length; frontIdx++) {
        const front = session.fronts[frontIdx];
        const backIdx = frontToBack[frontIdx] ?? -1;
        const back = backIdx >= 0 ? session.backs[backIdx] : null;
        try {
          const res = await createCardDraft(user.uid, front.blob, back ? back.blob : null, {});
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
              {!session || session.phase === 'fronts'
                ? 'Step 1 of 3 — Capture Fronts (Any Angle)'
                : session.phase === 'flip-prompt'
                  ? 'Step 2 of 3 — Flip Cards in Place'
                  : session.phase === 'backs'
                    ? `Step 2 of 3 — Capture Backs (Matching ${session.fronts.length} Fronts)`
                    : 'Step 3 of 3 — Spatial Pairing & BQI Review'}
            </h1>
          </div>

          {createdDraftIds.length > 0 && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => setReviewingDrafts(true)}
              className="font-bold"
            >
              Review Drafts ({createdDraftIds.length})
            </Button>
          )}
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

        {session?.phase === 'review' ? (
          <PairingReview
            session={session}
            saving={savingDrafts}
            onSessionChange={setSession}
            onRetakeAllBacks={() => setSession({ ...session, phase: 'backs' })}
            onResetAll={() => void handleResetAll()}
            onCreateDrafts={() => void handleCreateDrafts()}
          />
        ) : session?.phase === 'flip-prompt' ? (
          <FlipGuide
            fronts={session.fronts}
            onReady={() => setSession({ ...session, phase: 'backs' })}
            onRetakeFronts={() => void handleResetAll()}
          />
        ) : (
          <>
            <p className="text-xs text-zinc-400">
              {!session || session.phase === 'fronts'
                ? 'Lay out 1–8 cards on a plain contrasting surface at any angle. Green outlines lock onto each card and straighten it automatically.'
                : 'Line up the camera over the flipped cards (faint F1..FN guides show where the fronts sat). Spatial matching pairs every back automatically.'}
            </p>

            <MultiCardStage
              videoRef={videoRef}
              cards={cards}
              ghostFrontQuads={
                side === 'back' && session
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
              side={side}
              paused={capturing}
            />

            <div className="flex flex-wrap items-center justify-between gap-2 text-sm px-1">
              <span className="text-zinc-300 font-medium">
                {cards.length === 0
                  ? 'Place cards on a plain background…'
                  : `${cards.length} card${cards.length === 1 ? '' : 's'} detected${
                      side === 'back' && session ? ` (expecting ${session.fronts.length})` : ''
                    }`}
              </span>
              {cards.length > 0 && (
                <span className="text-xs text-emerald-400 font-semibold">
                  Yellow bar = detected top edge · perspective warp ready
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

              {side === 'back' && session && (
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
                    Rectifying &amp; Scoring…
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
