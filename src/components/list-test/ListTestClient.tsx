'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Compass,
  Crosshair,
  Eye,
  EyeOff,
  Flashlight,
  FlashlightOff,
  Loader2,
  Lock,
  Mic,
  MicOff,
  Pipette,
  Printer,
  RotateCcw,
  Ruler,
  Settings,
  Sparkles,
  Sun,
  Trash2,
  Unlock,
  Upload,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { useToast } from '@/hooks/use-toast';
import { useUser } from '@/firebase';
import { createCardDraft, type BulkDefaults } from '@/lib/bulk/process-card';
import { openHiResCamera, matReferencedColour, sampleMat } from '@/lib/autocard/hires-capture';
import { tapToFocus, vibrate } from '@/lib/autocard/capture-feedback';
import { expandQuad } from '@/lib/autocard/capture-frame';
import { dist, orderCorners, type Quad } from '@/lib/autocard/geometry';
import { warpQuad } from '@/lib/autocard/warp';
import { analyseLighting } from '@/lib/autocard/lighting';
import { toGray } from '@/lib/autocard/detect';
import {
  loadCalibratedMat,
  sampleEmptyMatFromRgba,
  saveCalibratedMat,
} from '@/lib/autocard/mat-calibration';
import { detectCardsInRgba } from '@/lib/gradecam/multi/detect-multi';
import { grabStillWithSettle } from '@/lib/gradecam/multi/capture-still';
import { scoreRectifiedBuffer } from '@/lib/gradecam/multi/perspective-metrics';
import { QUALITY_DISCLAIMER } from '@/lib/gradecam/quality-score';
import DraftReviewGrid from '@/components/bulk/DraftReviewGrid';
import {
  BUILTIN_PROFILES,
  DEFAULT_LAST_CARD,
  loadActiveProfileId,
  loadLastCardDefaults,
  loadProfiles,
  saveActiveProfileId,
  saveLastCardDefaults,
  saveProfiles,
  type BackdropStyle,
  type BundleTierChoice,
  type LastCardDefaults,
  type SetupProfile,
} from '@/lib/list-test/profiles';
import {
  buildCenteredGhostGuide,
  checkCardInsideGhost,
  clearGhostGuide,
  computeDHash,
  estimateQuickCentering,
  generateCornerCrops,
  glareTiltHint,
  hammingDistanceHex,
  loadGhostGuide,
  openPrintableBenchedMat,
  recommendedStandHeightCm,
  renderStudioCard,
  saveGhostGuide,
  type CornerCrop,
  type GhostGuide,
} from '@/lib/list-test/vision';

interface CapturedCardItem {
  id: string;
  frontBlob: Blob;
  frontUrl: string;
  backBlob: Blob | null;
  backUrl: string | null;
  cornerCrops: CornerCrop[];
  bqi: number;
  bqiBand: string;
  centering: { lr: string; tb: string } | null;
  dHash: string;
  isDuplicate: boolean;
  price: string;
  tier: BundleTierChoice;
  condition: string;
  setName: string;
}

const CONDITIONS = ['Near Mint', 'Lightly Played', 'Moderately Played', 'Damaged'] as const;

export function ListTestClient() {
  const { user } = useUser();
  const router = useRouter();
  const { toast } = useToast();

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const trackRef = useRef<MediaStreamTrack | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stillCounterRef = useRef(0);
  const lastAutoSnapRef = useRef(0);

  // Profiles & "Same as last card" defaults
  const [profiles, setProfiles] = useState<SetupProfile[]>(BUILTIN_PROFILES);
  const [activeProfileId, setActiveProfileId] = useState<string>(BUILTIN_PROFILES[0].id);
  const [defaults, setDefaults] = useState<LastCardDefaults>(DEFAULT_LAST_CARD);
  const [showSettingsModal, setShowSettingsModal] = useState(false);
  const [standCards, setStandCards] = useState<1 | 4 | 6>(1);
  const [phoneFov, setPhoneFov] = useState(68);

  // Camera & live telemetry
  const [cameraReady, setCameraReady] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [videoDims, setVideoDims] = useState({ w: 1920, h: 1080 });
  const [liveQuad, setLiveQuad] = useState<Quad | null>(null);
  const [pxPerMm, setPxPerMm] = useState(0);
  const [glareInfo, setGlareInfo] = useState<{ glare: number; at?: { u: number; v: number } }>({
    glare: 0,
  });
  const [detectedSleeveHint, setDetectedSleeveHint] = useState<string | null>(null);
  const [tiltDeg, setTiltDeg] = useState<{ beta: number; gamma: number } | null>(null);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [aeLocked, setAeLocked] = useState(false);
  const [voiceActive, setVoiceActive] = useState(false);
  const [capturing, setCapturing] = useState(false);

  // Perfect Ghost Guide (must be locked before capturing; all 4 corners must stay inside)
  const [ghostGuide, setGhostGuide] = useState<GhostGuide | null>(null);
  const [settingUpGhost, setSettingUpGhost] = useState(true);
  const [showGhostImage, setShowGhostImage] = useState(true);
  const [ghostFill, setGhostFill] = useState<number>(0.74);

  // Pending capture state (front -> back) & auto-retake warning
  const [side, setSide] = useState<'front' | 'back'>('front');
  const [pendingFront, setPendingFront] = useState<{
    blob: Blob;
    url: string;
    cornerCrops: CornerCrop[];
    bqi: number;
    bqiBand: string;
    centering: { lr: string; tb: string } | null;
    dHash: string;
    isDuplicate: boolean;
  } | null>(null);
  const [rejectedBqi, setRejectedBqi] = useState<{
    bqi: number;
    reasons: string[];
    overrideFn: () => void;
  } | null>(null);

  // Session items & draft review
  const [items, setItems] = useState<CapturedCardItem[]>([]);
  const [saving, setSaving] = useState(false);
  const [draftIds, setDraftIds] = useState<string[]>([]);
  const [reviewing, setReviewing] = useState(false);

  const activeProfile = useMemo(
    () => profiles.find((p) => p.id === activeProfileId) ?? profiles[0],
    [profiles, activeProfileId]
  );

  // Always open at the very top of the page (prevent browser/router scroll restoration)
  useEffect(() => {
    window.scrollTo(0, 0);
    const id = requestAnimationFrame(() => window.scrollTo(0, 0));
    return () => cancelAnimationFrame(id);
  }, []);

  // Hydrate saved profiles + last-card defaults + locked Ghost Guide
  useEffect(() => {
    setProfiles(loadProfiles(window.localStorage));
    setActiveProfileId(loadActiveProfileId(window.localStorage));
    setDefaults(loadLastCardDefaults(window.localStorage));
    const savedGhost = loadGhostGuide(window.localStorage);
    if (savedGhost) {
      setGhostGuide(savedGhost);
      setSettingUpGhost(false);
    }
  }, []);

  const setupGhostPreview = useMemo(
    () => buildCenteredGhostGuide(videoDims.w, videoDims.h, ghostFill),
    [videoDims.w, videoDims.h, ghostFill]
  );

  const activeGhostRect = settingUpGhost ? setupGhostPreview : ghostGuide;

  const ghostGate = useMemo(
    () => checkCardInsideGhost(liveQuad, ghostGuide, videoDims.w, videoDims.h),
    [liveQuad, ghostGuide, videoDims.w, videoDims.h]
  );

  const handleLockGhostGuide = useCallback(() => {
    const v = videoRef.current;
    if (!v || v.videoWidth <= 0) return;
    const base = buildCenteredGhostGuide(v.videoWidth, v.videoHeight, ghostFill);
    let ghostDataUrl: string | undefined;
    try {
      const c = document.createElement('canvas');
      c.width = 300;
      c.height = 420;
      const ctx = c.getContext('2d');
      if (ctx) {
        ctx.drawImage(
          v,
          base.x * v.videoWidth,
          base.y * v.videoHeight,
          base.width * v.videoWidth,
          base.height * v.videoHeight,
          0,
          0,
          300,
          420
        );
        ghostDataUrl = c.toDataURL('image/jpeg', 0.72);
      }
    } catch {
      // ignore snapshot failure
    }
    const locked: GhostGuide = { ...base, ghostDataUrl };
    saveGhostGuide(window.localStorage, locked);
    setGhostGuide(locked);
    setSettingUpGhost(false);
    setShowGhostImage(true);
    toast({
      title: 'Perfect Ghost Guide Locked',
      description: 'Place each card completely inside the guide with all 4 corners visible.',
    });
  }, [ghostFill, toast]);

  const handleResetGhostGuide = useCallback(() => {
    clearGhostGuide(window.localStorage);
    setGhostGuide(null);
    setSettingUpGhost(true);
  }, []);

  const updateActiveProfile = useCallback(
    (patch: Partial<SetupProfile>) => {
      setProfiles((prev) => {
        const next = prev.map((p) => (p.id === activeProfileId ? { ...p, ...patch } : p));
        saveProfiles(window.localStorage, next);
        return next;
      });
    },
    [activeProfileId]
  );

  const selectProfile = (id: string) => {
    setActiveProfileId(id);
    saveActiveProfileId(window.localStorage, id);
  };

  const updateDefaults = (patch: Partial<LastCardDefaults>) => {
    setDefaults((prev) => {
      const next = { ...prev, ...patch };
      saveLastCardDefaults(window.localStorage, next);
      return next;
    });
  };

  // Start hi-res camera
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const stream = await openHiResCamera();
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const track = stream.getVideoTracks()[0] ?? null;
        trackRef.current = track;
        const caps = (track?.getCapabilities?.() ?? {}) as Record<string, unknown>;
        setTorchSupported(!!caps.torch);
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
      } catch (e: any) {
        if (!cancelled) setCameraError(e?.message || 'Camera access unavailable.');
      }
    })();
    return () => {
      cancelled = true;
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  // Bubble level via DeviceOrientationEvent (mobile tilt sensor)
  useEffect(() => {
    const onOrient = (e: DeviceOrientationEvent) => {
      if (typeof e.beta === 'number' && typeof e.gamma === 'number') {
        setTiltDeg({ beta: Math.round(e.beta), gamma: Math.round(e.gamma) });
      }
    };
    window.addEventListener('deviceorientation', onOrient);
    return () => window.removeEventListener('deviceorientation', onOrient);
  }, []);

  const isLevel = !tiltDeg || (Math.abs(tiltDeg.beta) <= 6 && Math.abs(tiltDeg.gamma) <= 6);

  const toggleTorch = useCallback(async (force?: boolean) => {
    const t = trackRef.current;
    if (!t) return;
    const next = typeof force === 'boolean' ? force : !torchOn;
    try {
      await t.applyConstraints({ advanced: [{ torch: next } as any] });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  }, [torchOn]);

  const toggleExposureLock = useCallback(async () => {
    const t = trackRef.current;
    if (!t) return;
    const next = !aeLocked;
    try {
      await t.applyConstraints({
        advanced: [{ exposureMode: next ? 'manual' : 'continuous', whiteBalanceMode: next ? 'manual' : 'continuous' } as any],
      });
      setAeLocked(next);
      toast({
        title: next ? 'Exposure & White Balance Locked' : 'Auto Exposure Resumed',
        description: next ? 'Black mats will not blow out white card borders.' : undefined,
      });
    } catch {
      toast({ title: 'Exposure lock unsupported on this browser', variant: 'destructive' });
    }
  }, [aeLocked, toast]);

  const handleSampleEmptyMat = useCallback(() => {
    const v = videoRef.current;
    if (!v || v.videoWidth <= 0) return;
    const c = document.createElement('canvas');
    c.width = 320;
    c.height = Math.round((320 * v.videoHeight) / v.videoWidth);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;
    ctx.drawImage(v, 0, 0, c.width, c.height);
    const mat = sampleEmptyMatFromRgba(ctx.getImageData(0, 0, c.width, c.height).data, c.width, c.height);
    saveCalibratedMat(window.localStorage, mat);
    updateActiveProfile({ background: mat.background, matHex: mat.hex });
    toast({ title: `Mat calibrated (${mat.hex})`, description: `Saved to "${activeProfile.name}".` });
  }, [activeProfile.name, toast, updateActiveProfile]);

  const commitCapturedCard = useCallback(
    (payload: {
      blob: Blob;
      cornerCrops: CornerCrop[];
      bqi: number;
      bqiBand: string;
      centering: { lr: string; tb: string } | null;
      dHash: string;
      isDuplicate: boolean;
    }) => {
      if ((navigator as any).userActivation?.hasBeenActive) vibrate();
      if (side === 'front') {
        setPendingFront({ ...payload, url: URL.createObjectURL(payload.blob) });
        setSide('back');
        toast({
          title: `Front captured · BQI ${payload.bqi}`,
          description: payload.isDuplicate
            ? '⚠ Duplicate card detected — looks identical to an earlier front!'
            : 'Flip card over to capture the back.',
        });
      } else if (pendingFront) {
        const newItem: CapturedCardItem = {
          id: `lt_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          frontBlob: pendingFront.blob,
          frontUrl: pendingFront.url,
          backBlob: payload.blob,
          backUrl: URL.createObjectURL(payload.blob),
          cornerCrops: pendingFront.cornerCrops,
          bqi: Math.round((pendingFront.bqi + payload.bqi) / 2),
          bqiBand: pendingFront.bqiBand,
          centering: pendingFront.centering,
          dHash: pendingFront.dHash,
          isDuplicate: pendingFront.isDuplicate,
          price: defaults.price,
          tier: defaults.tier,
          condition: defaults.condition,
          setName: defaults.setName,
        };
        setItems((prev) => [newItem, ...prev]);
        setPendingFront(null);
        setSide('front');
        toast({
          title: `Card paired · BQI ${newItem.bqi}`,
          description: 'Swap in the next card.',
        });
      }
    },
    [defaults, pendingFront, side, toast]
  );

  const captureNow = useCallback(
    async (ignoreBqiGate = false) => {
      const v = videoRef.current;
      if (!v || v.videoWidth <= 0 || capturing) return;
      if (settingUpGhost || !ghostGuide) {
        toast({
          title: 'Lock Ghost Guide first',
          description: 'Align a test card and lock your Ghost Guide before taking listing photos.',
          variant: 'destructive',
        });
        return;
      }
      if (!ghostGate.ok) {
        toast({
          title: 'Card must be completely inside Ghost Guide',
          description: ghostGate.reason,
          variant: 'destructive',
        });
        return;
      }
      setCapturing(true);
      setRejectedBqi(null);

      try {
        // Holo/Foil dual-light mode: take torch-off and torch-on stills and pick lower glare
        let bestStill = await grabStillWithSettle(trackRef.current, v);
        if (activeProfile.holoDualLight && torchSupported) {
          await toggleTorch(true);
          const litStill = await grabStillWithSettle(trackRef.current, v, { settleMs: 220 });
          await toggleTorch(false);
          if (litStill.sharpness > bestStill.sharpness) {
            bestStill = litStill;
          }
        }

        const frame = bestStill.imageData;
        const savedMat = loadCalibratedMat(window.localStorage);
        const detected = detectCardsInRgba(frame.data, frame.width, frame.height, {
          bg: activeProfile.background,
          mat: savedMat && savedMat.isUniform !== false ? savedMat : null,
        });

        // Strict verification on the high-res still: all 4 corners must be detected and inside the Ghost Guide
        const rawQuad = detected[0]?.quad ?? null;
        const ordered = rawQuad ? (orderCorners(rawQuad) ?? rawQuad) : null;
        const stillGate = checkCardInsideGhost(ordered, ghostGuide, frame.width, frame.height);
        if (!ordered || !stillGate.ok) {
          toast({
            title: 'Capture blocked — card moved or corner cut off',
            description: stillGate.reason,
            variant: 'destructive',
          });
          return;
        }

        // Expand slightly around all 4 edges so the entire card + all 4 corners + small border are guaranteed
        const expanded = expandQuad(ordered, { frameW: frame.width, frameH: frame.height });
        const warped = warpQuad(frame.data, frame.width, frame.height, expanded, 1200, 1680);

        // Auto colour correction from mat sample
        const matSample = sampleMat(frame.data, frame.width, frame.height, ordered);
        matReferencedColour(warped, matSample);

        const quality = scoreRectifiedBuffer(warped, 1200, 1680, ordered, 0);
        const studioBlob = await renderStudioCard(warped, 1200, 1680, {
          backdrop: activeProfile.backdrop,
          sharpen: activeProfile.autoSharpen,
        });
        const cornerCrops =
          side === 'front' && activeProfile.includeCornerCrops
            ? await generateCornerCrops(warped, 1200, 1680)
            : [];
        const centering = side === 'front' ? estimateQuickCentering(warped, 1200, 1680) : null;
        const dHash = computeDHash(warped, 1200, 1680);
        const isDuplicate =
          side === 'front' && items.some((it) => hammingDistanceHex(it.dHash, dHash) <= 8);

        const payload = {
          blob: studioBlob,
          cornerCrops,
          bqi: quality.bqi.composite,
          bqiBand: quality.bqi.band,
          centering,
          dHash,
          isDuplicate,
        };

        // Auto-retake rule if BQI < profile.minBqi
        if (!ignoreBqiGate && quality.bqi.composite < activeProfile.minBqi) {
          setRejectedBqi({
            bqi: quality.bqi.composite,
            reasons: quality.bqi.reasons.length
              ? quality.bqi.reasons
              : ['Photo scored below quality threshold — adjust lighting or distance.'],
            overrideFn: () => {
              setRejectedBqi(null);
              commitCapturedCard(payload);
            },
          });
          return;
        }

        commitCapturedCard(payload);
      } catch (e: any) {
        toast({ title: 'Capture failed', description: e?.message || 'Try again.', variant: 'destructive' });
      } finally {
        setCapturing(false);
      }
    },
    [
      activeProfile,
      capturing,
      commitCapturedCard,
      ghostGate.ok,
      ghostGate.reason,
      ghostGuide,
      items,
      settingUpGhost,
      side,
      toast,
      toggleTorch,
      torchSupported,
    ]
  );

  // Live telemetry loop: card quad, px/mm distance, glare hotspot, auto-sleeve hint, and Hands-Free Rapid trigger
  useEffect(() => {
    if (!cameraReady || cameraError || reviewing) return;
    let raf = 0;
    let lastTick = 0;

    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      if (capturing || t - lastTick < 240) return;
      lastTick = t;

      const v = videoRef.current;
      if (!v || v.readyState < 2 || v.videoWidth <= 0) return;

      const vw = v.videoWidth;
      const vh = v.videoHeight;
      const scale = Math.min(1, 560 / Math.max(vw, vh));
      const sw = Math.round(vw * scale);
      const sh = Math.round(vh * scale);
      const c = (canvasRef.current ??= document.createElement('canvas'));
      if (c.width !== sw || c.height !== sh) {
        c.width = sw;
        c.height = sh;
      }
      const ctx = c.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;

      ctx.drawImage(v, 0, 0, sw, sh);
      const rgba = ctx.getImageData(0, 0, sw, sh).data;
      const savedMat = loadCalibratedMat(window.localStorage);
      const found = detectCardsInRgba(rgba, sw, sh, {
        bg: activeProfile.background,
        mat: savedMat && savedMat.isUniform !== false ? savedMat : null,
        maxAnalysisEdge: 560,
      });

      if (found.length === 0) {
        setLiveQuad(null);
        setPxPerMm(0);
        setGlareInfo({ glare: 0 });
        stillCounterRef.current = 0;
        return;
      }

      const best = found[0];
      const inv = 1 / scale;
      const fullQ = best.quad.map((p) => ({ x: p.x * inv, y: p.y * inv })) as Quad;
      setLiveQuad(fullQ);

      const cardWpx = (dist(fullQ[0], fullQ[1]) + dist(fullQ[3], fullQ[2])) / 2;
      const currentPxPerMm = Number((cardWpx / 63).toFixed(1));
      setPxPerMm(currentPxPerMm);

      const g = toGray(rgba, sw, sh);
      const light = analyseLighting(g, sw, sh, best.quad);
      setGlareInfo({ glare: light.glare, at: light.glareAt });

      // Auto-sleeve detection heuristic from edge glare band
      if (activeProfile.autoSleeve) {
        if (light.edgeGlare > 0.08) setDetectedSleeveHint('Toploader / Slab glare detected');
        else if (light.edgeGlare > 0.03) setDetectedSleeveHint('Penny sleeve sheen detected');
        else setDetectedSleeveHint(null);
      } else {
        setDetectedSleeveHint(null);
      }

      // Hands-Free Rapid Mode auto-shutter: strictly requires all 4 corners inside locked Ghost Guide
      const liveGate = checkCardInsideGhost(fullQ, ghostGuide, vw, vh);
      if (
        activeProfile.rapidHandsFree &&
        !settingUpGhost &&
        liveGate.ok &&
        !rejectedBqi &&
        currentPxPerMm >= 9 &&
        light.glare < 0.04 &&
        Date.now() - lastAutoSnapRef.current > 2400
      ) {
        stillCounterRef.current++;
        if (stillCounterRef.current >= 5) {
          stillCounterRef.current = 0;
          lastAutoSnapRef.current = Date.now();
          void captureNow(false);
        }
      } else {
        stillCounterRef.current = 0;
      }
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [activeProfile, cameraError, cameraReady, captureNow, capturing, ghostGuide, rejectedBqi, reviewing, settingUpGhost]);

  // Keyboard / Volume-button shutter (Space, Enter, AudioVolumeUp/Down) for tripod use
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
      if (e.code === 'Space' || e.key === 'AudioVolumeUp' || e.key === 'AudioVolumeDown') {
        e.preventDefault();
        void captureNow(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [captureNow]);

  // Optional Voice Shutter ("snap" / "shoot" / "capture") via Web Speech API
  useEffect(() => {
    if (!voiceActive) return;
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (!SpeechRec) {
      toast({ title: 'Voice shutter not supported in this browser', variant: 'destructive' });
      setVoiceActive(false);
      return;
    }
    const rec = new SpeechRec();
    rec.continuous = true;
    rec.interimResults = false;
    rec.lang = 'en-AU';
    rec.onresult = (ev: any) => {
      const transcript = String(ev.results[ev.results.length - 1]?.[0]?.transcript || '').toLowerCase();
      if (/\b(snap|shoot|capture|photo|take)\b/.test(transcript)) {
        void captureNow(false);
      }
    };
    rec.onerror = () => setVoiceActive(false);
    try {
      rec.start();
    } catch {
      setVoiceActive(false);
    }
    return () => {
      try {
        rec.stop();
      } catch {
        // ignore
      }
    };
  }, [voiceActive, captureNow, toast]);

  const handleDeleteItem = (id: string) => {
    setItems((prev) => {
      const target = prev.find((x) => x.id === id);
      if (target) {
        URL.revokeObjectURL(target.frontUrl);
        if (target.backUrl) URL.revokeObjectURL(target.backUrl);
        target.cornerCrops.forEach((cc) => URL.revokeObjectURL(cc.previewUrl));
      }
      return prev.filter((x) => x.id !== id);
    });
  };

  const handleRetakeItem = (id: string) => {
    handleDeleteItem(id);
    if (pendingFront) {
      URL.revokeObjectURL(pendingFront.url);
      pendingFront.cornerCrops.forEach((cc) => URL.revokeObjectURL(cc.previewUrl));
      setPendingFront(null);
    }
    setSide('front');
    toast({ title: 'Ready to retake', description: 'Place the card and snap Front.' });
  };

  const handleSaveAllDrafts = async () => {
    if (!user) {
      router.push('/sign-in?redirect=%2Flist-test');
      return;
    }
    if (items.length === 0) return;
    setSaving(true);
    const created: string[] = [];
    try {
      for (const item of items) {
        const parsedPrice = Number(item.price);
        const bulkDefs: BulkDefaults = {
          condition: item.condition,
          ...(Number.isFinite(parsedPrice) && parsedPrice > 0 ? { price: parsedPrice } : {}),
          ...(item.tier !== 'none' ? { multiCardTier: item.tier, isBundleEligible: true } : {}),
        };
        const res = await createCardDraft(user.uid, item.frontBlob, item.backBlob, bulkDefs);
        if (res?.draftId) created.push(res.draftId);
      }
      if (created.length > 0) {
        setDraftIds((prev) => [...prev, ...created]);
        setItems([]);
        setReviewing(true);
        toast({ title: `${created.length} studio draft(s) created!` });
      }
    } finally {
      setSaving(false);
    }
  };

  if (reviewing) {
    return (
      <div className="container mx-auto max-w-4xl py-6 px-4 space-y-4">
        <Button variant="outline" onClick={() => setReviewing(false)}>
          ← Back to List Test
        </Button>
        <DraftReviewGrid ids={draftIds} />
      </div>
    );
  }

  return (
    <div className="min-h-dvh bg-zinc-950 text-white pb-6">
      {/* All-in-One Settings Popup Modal (auto-saves to localStorage) */}
      {showSettingsModal && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-center justify-center p-3"
          onClick={() => setShowSettingsModal(false)}
        >
          <div
            className="w-full max-w-lg max-h-[88dvh] overflow-y-auto rounded-2xl border border-zinc-800 bg-zinc-900 text-white p-4 space-y-4 shadow-2xl text-xs"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-zinc-800 pb-2.5">
              <div className="flex items-center gap-2">
                <Settings className="h-4 w-4 text-emerald-400" />
                <h2 className="text-sm font-bold">List Test Settings</h2>
              </div>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                onClick={() => setShowSettingsModal(false)}
                className="h-7 w-7 text-zinc-400 hover:text-white hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>

            {/* 1. Profiles & Quick Calibration */}
            <div className="space-y-2">
              <div className="font-bold text-zinc-400 uppercase tracking-wider text-[10px]">Setup Profile</div>
              <div className="flex flex-wrap gap-1.5">
                {profiles.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => selectProfile(p.id)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-bold transition-colors ${
                      p.id === activeProfile.id
                        ? 'bg-emerald-500 text-slate-950'
                        : 'bg-zinc-950 text-zinc-300 border border-zinc-700 hover:bg-zinc-800'
                    }`}
                  >
                    {p.name}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap gap-1.5 pt-1">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setSettingUpGhost(true);
                    setShowSettingsModal(false);
                  }}
                  className="h-7 px-2.5 text-[11px] border-zinc-700 bg-zinc-950 text-zinc-200 hover:bg-zinc-800 hover:text-white"
                >
                  <Crosshair className="h-3 w-3 mr-1" />
                  {ghostGuide ? 'Re-lock Ghost Guide' : 'Setup Ghost Guide'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    handleSampleEmptyMat();
                    setShowSettingsModal(false);
                  }}
                  className="h-7 px-2.5 text-[11px] border-zinc-700 bg-zinc-950 text-zinc-200 hover:bg-zinc-800 hover:text-white"
                >
                  <Pipette className="h-3 w-3 mr-1" />
                  Calibrate Empty Mat
                </Button>
              </div>
            </div>

            {/* 2. Camera & Quality Options */}
            <div className="space-y-2.5 pt-3 border-t border-zinc-800">
              <div className="font-bold text-zinc-400 uppercase tracking-wider text-[10px]">Camera &amp; Output Quality</div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <span className="text-zinc-400 block">Studio Backdrop</span>
                  <select
                    value={activeProfile.backdrop}
                    onChange={(e) => updateActiveProfile({ backdrop: e.target.value as BackdropStyle })}
                    className="w-full h-8 rounded-md bg-zinc-950 border border-zinc-700 px-2 text-white"
                  >
                    <option value="studio-grey">Neutral Grey (2mm border)</option>
                    <option value="studio-white">Clean White (2mm border)</option>
                    <option value="original">Original Mat</option>
                  </select>
                </div>
                <div className="space-y-1">
                  <span className="text-zinc-400 block">Min BQI Auto-Retake</span>
                  <Input
                    type="number"
                    min={0}
                    max={95}
                    value={activeProfile.minBqi}
                    onChange={(e) => updateActiveProfile({ minBqi: Number(e.target.value) || 0 })}
                    className="h-8 bg-zinc-950 border-zinc-700 text-white"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 pt-1">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={activeProfile.rapidHandsFree}
                    onChange={(e) => updateActiveProfile({ rapidHandsFree: e.target.checked })}
                  />
                  <span>Hands-Free Rapid</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={activeProfile.includeCornerCrops}
                    onChange={(e) => updateActiveProfile({ includeCornerCrops: e.target.checked })}
                  />
                  <span>4× Corner Close-Ups</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={activeProfile.holoDualLight}
                    onChange={(e) => updateActiveProfile({ holoDualLight: e.target.checked })}
                  />
                  <span>Holo Dual-Light Mode</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={activeProfile.autoSharpen}
                    onChange={(e) => updateActiveProfile({ autoSharpen: e.target.checked })}
                  />
                  <span>Mild Auto-Sharpen</span>
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={activeProfile.autoSleeve}
                    onChange={(e) => updateActiveProfile({ autoSleeve: e.target.checked })}
                  />
                  <span>Auto-Sleeve Detect</span>
                </label>
              </div>
            </div>

            {/* 3. Same-As-Last-Card Listing Defaults */}
            <div className="space-y-2.5 pt-3 border-t border-zinc-800">
              <div className="font-bold text-zinc-400 uppercase tracking-wider text-[10px]">
                Same-As-Last-Card Defaults
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <span className="text-zinc-400">Price ($)</span>
                  <Input
                    type="number"
                    min={0}
                    value={defaults.price}
                    onChange={(e) => updateDefaults({ price: e.target.value })}
                    className="h-8 bg-zinc-950 border-zinc-700 text-white"
                  />
                </div>
                <div className="space-y-1">
                  <span className="text-zinc-400">Condition</span>
                  <select
                    value={defaults.condition}
                    onChange={(e) => updateDefaults({ condition: e.target.value })}
                    className="w-full h-8 rounded-md bg-zinc-950 border border-zinc-700 px-2 text-white"
                  >
                    {CONDITIONS.map((c) => (
                      <option key={c} value={c}>{c}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div className="space-y-1">
                <span className="text-zinc-400">Bundle Tier</span>
                <div className="flex gap-1">
                  {(['none', 'bronze', 'silver'] as const).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => updateDefaults({ tier: t })}
                      className={`flex-1 h-7 rounded capitalize font-bold border ${
                        defaults.tier === t
                          ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                          : 'bg-zinc-950 text-zinc-300 border-zinc-700'
                      }`}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>
              <div className="space-y-1">
                <span className="text-zinc-400">Set Name (optional)</span>
                <Input
                  placeholder="e.g. 2024-25 Panini Prizm"
                  value={defaults.setName}
                  onChange={(e) => updateDefaults({ setName: e.target.value })}
                  className="h-8 bg-zinc-950 border-zinc-700 text-white"
                />
              </div>
            </div>

            {/* 4. Mat & Stand Height Helper */}
            <div className="space-y-2 pt-3 border-t border-zinc-800">
              <div className="font-bold text-zinc-400 uppercase tracking-wider text-[10px] flex items-center gap-1">
                <Ruler className="h-3 w-3 text-emerald-400" /> Mat &amp; Phone Stand Helper
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {([1, 4, 6] as const).map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setStandCards(n)}
                    className={`px-2 py-0.5 rounded font-bold ${
                      standCards === n ? 'bg-emerald-500 text-slate-950' : 'bg-zinc-950 border border-zinc-700 text-zinc-300'
                    }`}
                  >
                    {n} card{n === 1 ? '' : 's'}
                  </button>
                ))}
                <span className="text-zinc-400">FOV°:</span>
                <Input
                  type="number"
                  min={50}
                  max={100}
                  value={phoneFov}
                  onChange={(e) => setPhoneFov(Number(e.target.value) || 68)}
                  className="h-7 w-16 bg-zinc-950 border-zinc-700 text-white"
                />
                <span className="text-emerald-300 font-bold">
                  ~{recommendedStandHeightCm(standCards, phoneFov)} cm
                </span>
              </div>
              <Button
                type="button"
                size="sm"
                onClick={openPrintableBenchedMat}
                className="w-full h-8 bg-white text-slate-950 font-bold hover:bg-zinc-200"
              >
                <Printer className="h-3.5 w-3.5 mr-1.5" />
                Print Benched Calibration Mat (PDF)
              </Button>
            </div>

            <div className="pt-2 border-t border-zinc-800 flex items-center justify-between">
              <span className="text-[11px] text-zinc-400">All settings save automatically.</span>
              <Button
                type="button"
                size="sm"
                onClick={() => setShowSettingsModal(false)}
                className="bg-emerald-500 text-slate-950 font-bold hover:bg-emerald-400"
              >
                Done
              </Button>
            </div>
          </div>
        </div>
      )}

      <main className="max-w-4xl mx-auto px-2 pt-1.5 sm:px-4 sm:pt-2 space-y-2">
        {/* Main Studio Workspace: Video near top of screen + Shutter + Telemetry below */}
        <div className="space-y-2">
          <div className="space-y-2">
            {/* Ghost Guide Setup Banner */}
            {settingUpGhost && (
              <div className="rounded-xl border border-emerald-500/40 bg-emerald-950/30 p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="space-y-0.5">
                  <div className="font-bold text-emerald-300">
                    Step 1: Set Up Your Perfect Ghost Guide
                  </div>
                  <p className="text-zinc-300">
                    Place a test card cleanly inside the dashed 5×7 box with all 4 corners visible, then lock it.
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  {([
                    { label: 'S', val: 0.62 },
                    { label: 'M', val: 0.74 },
                    { label: 'L', val: 0.84 },
                  ] as const).map((s) => (
                    <button
                      key={s.label}
                      type="button"
                      onClick={() => setGhostFill(s.val)}
                      className={`h-7 px-2 rounded font-bold border ${
                        ghostFill === s.val
                          ? 'bg-emerald-500 text-slate-950 border-emerald-400'
                          : 'bg-zinc-900 text-zinc-300 border-zinc-700'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleLockGhostGuide}
                    disabled={!cameraReady}
                    className="h-7 bg-emerald-500 text-slate-950 font-bold hover:bg-emerald-400"
                  >
                    <Lock className="h-3 w-3 mr-1" />
                    Lock Ghost Guide
                  </Button>
                  {ghostGuide && (
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      onClick={handleResetGhostGuide}
                      className="h-7 text-rose-400 hover:text-rose-300"
                    >
                      Clear
                    </Button>
                  )}
                </div>
              </div>
            )}

            {cameraError ? (
              <div className="rounded-2xl border border-rose-500/40 bg-rose-950/40 p-8 text-center text-sm text-rose-200">
                {cameraError}
              </div>
            ) : (
              <div
                onPointerDown={(e) => {
                  const r = e.currentTarget.getBoundingClientRect();
                  void tapToFocus(
                    trackRef.current,
                    (e.clientX - r.left) / r.width,
                    (e.clientY - r.top) / r.height
                  );
                }}
                className="relative mx-auto rounded-2xl overflow-hidden bg-black border border-white/15 cursor-crosshair select-none"
                style={{
                  aspectRatio: `${videoDims.w} / ${videoDims.h}`,
                  maxHeight: '74vh',
                  width: `min(100%, calc(74vh * ${videoDims.w} / ${videoDims.h}))`,
                }}
              >
                <video
                  ref={videoRef}
                  autoPlay
                  playsInline
                  muted
                  onLoadedMetadata={(e) => {
                    const v = e.currentTarget;
                    if (v.videoWidth > 0) {
                      setVideoDims({ w: v.videoWidth, h: v.videoHeight });
                      setCameraReady(true);
                    }
                  }}
                  className="w-full h-full object-contain"
                />

                {!cameraReady && (
                  <div className="absolute inset-0 flex items-center justify-center gap-2 text-xs text-zinc-400">
                    <Loader2 className="h-4 w-4 animate-spin" /> Starting studio camera…
                  </div>
                )}

                {/* Translucent Ghost Reference Image aligned inside locked Ghost Guide */}
                {!settingUpGhost && showGhostImage && ghostGuide?.ghostDataUrl && (
                  <img
                    src={ghostGuide.ghostDataUrl}
                    alt="Ghost guide reference"
                    className="absolute pointer-events-none opacity-25 rounded-sm object-fill"
                    style={{
                      left: `${ghostGuide.x * 100}%`,
                      top: `${ghostGuide.y * 100}%`,
                      width: `${ghostGuide.width * 100}%`,
                      height: `${ghostGuide.height * 100}%`,
                    }}
                  />
                )}

                <svg
                  viewBox={`0 0 ${videoDims.w} ${videoDims.h}`}
                  preserveAspectRatio="xMidYMid meet"
                  className="absolute inset-0 w-full h-full pointer-events-none"
                >
                  {/* Ghost Guide 5:7 Master Frame */}
                  {activeGhostRect && (
                    <rect
                      x={activeGhostRect.x * videoDims.w}
                      y={activeGhostRect.y * videoDims.h}
                      width={activeGhostRect.width * videoDims.w}
                      height={activeGhostRect.height * videoDims.h}
                      rx={Math.max(8, Math.round(Math.min(videoDims.w, videoDims.h) * 0.015))}
                      fill="none"
                      stroke={settingUpGhost ? '#38bdf8' : ghostGate.ok ? '#22c55e' : '#f43f5e'}
                      strokeWidth={Math.max(4, Math.round(Math.min(videoDims.w, videoDims.h) * 0.006))}
                      strokeDasharray={settingUpGhost ? '18 10' : ghostGate.ok ? 'none' : '16 10'}
                    />
                  )}

                  {liveQuad && (
                    <>
                      <polygon
                        points={liveQuad.map((p) => `${p.x},${p.y}`).join(' ')}
                        fill={
                          !settingUpGhost && !ghostGate.ok
                            ? 'rgba(244,63,94,0.14)'
                            : glareInfo.glare > 0.03
                              ? 'rgba(251,191,36,0.12)'
                              : 'rgba(34,197,94,0.14)'
                        }
                        stroke={
                          !settingUpGhost && !ghostGate.ok
                            ? '#f43f5e'
                            : pxPerMm >= 10 && glareInfo.glare <= 0.03
                              ? '#22c55e'
                              : '#fbbf24'
                        }
                        strokeWidth={Math.max(3, Math.round(Math.min(videoDims.w, videoDims.h) * 0.005))}
                      />
                      {/* Per-corner inside/outside status dots */}
                      {!settingUpGhost &&
                        liveQuad.map((p, idx) => (
                          <circle
                            key={idx}
                            cx={p.x}
                            cy={p.y}
                            r={Math.max(8, Math.round(Math.min(videoDims.w, videoDims.h) * 0.012))}
                            fill={ghostGate.cornersInside[idx] ? '#22c55e' : '#f43f5e'}
                            stroke="#09090b"
                            strokeWidth={2}
                          />
                        ))}
                    </>
                  )}
                  {/* Glare hotspot marker */}
                  {liveQuad && glareInfo.glare > 0.025 && glareInfo.at && (
                    <circle
                      cx={liveQuad[0].x + (liveQuad[1].x - liveQuad[0].x) * glareInfo.at.u}
                      cy={liveQuad[0].y + (liveQuad[3].y - liveQuad[0].y) * glareInfo.at.v}
                      r={Math.max(18, Math.round(Math.min(videoDims.w, videoDims.h) * 0.03))}
                      fill="rgba(251,191,36,0.35)"
                      stroke="#facc15"
                      strokeWidth={3}
                    />
                  )}
                </svg>

                {/* On-video quick hardware controls */}
                <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5 z-10">
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => void toggleExposureLock()}
                    className={`rounded-full px-2.5 py-1.5 text-[11px] font-bold flex items-center gap-1 ${
                      aeLocked ? 'bg-amber-400 text-slate-950' : 'bg-black/75 text-white'
                    }`}
                  >
                    {aeLocked ? <Lock className="h-3 w-3" /> : <Unlock className="h-3 w-3" />}
                    AE
                  </button>
                  {torchSupported && (
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() => void toggleTorch()}
                      className={`rounded-full p-1.5 ${
                        torchOn ? 'bg-amber-400 text-slate-950' : 'bg-black/75 text-white'
                      }`}
                    >
                      {torchOn ? <Flashlight className="h-3.5 w-3.5" /> : <FlashlightOff className="h-3.5 w-3.5" />}
                    </button>
                  )}
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => setVoiceActive((v) => !v)}
                    title='Voice shutter (say "Snap" or "Shoot")'
                    className={`rounded-full p-1.5 ${
                      voiceActive ? 'bg-emerald-400 text-slate-950' : 'bg-black/75 text-white'
                    }`}
                  >
                    {voiceActive ? <Mic className="h-3.5 w-3.5" /> : <MicOff className="h-3.5 w-3.5" />}
                  </button>
                </div>

                {/* Top-Left on-video: Small Settings Icon + Side Indicator */}
                <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 z-10">
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => setShowSettingsModal(true)}
                    title="Studio Settings"
                    aria-label="Studio Settings"
                    className="rounded-full p-1.5 bg-black/75 text-white hover:bg-zinc-800 border border-white/15"
                  >
                    <Settings className="h-4 w-4" />
                  </button>
                  {ghostGuide && !settingUpGhost && ghostGuide.ghostDataUrl && (
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() => setShowGhostImage((v) => !v)}
                      title={showGhostImage ? 'Hide Ghost Photo' : 'Show Ghost Photo'}
                      aria-label="Toggle Ghost Photo"
                      className="rounded-full p-1.5 bg-black/75 text-white hover:bg-zinc-800 border border-white/15"
                    >
                      {showGhostImage ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
                    </button>
                  )}
                  <div className="rounded-full bg-black/75 px-2.5 py-1 text-[11px] font-bold">
                    {side === 'front' ? '1 / 2 · Front' : '2 / 2 · Back'}
                    {activeProfile.rapidHandsFree ? ' · Rapid ON' : ''}
                  </div>
                </div>
              </div>
            )}

            {/* Auto-Retake BQI Guard Banner */}
            {rejectedBqi && (
              <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 flex flex-wrap items-center justify-between gap-2 text-xs text-amber-200">
                <div>
                  <strong className="text-amber-300">Auto-Retake Triggered (BQI {rejectedBqi.bqi} &lt; {activeProfile.minBqi}):</strong>{' '}
                  {rejectedBqi.reasons[0]}
                </div>
                <Button size="sm" variant="outline" onClick={rejectedBqi.overrideFn} className="h-7 text-xs border-amber-400/50 text-amber-200">
                  Keep Anyway
                </Button>
              </div>
            )}
          </div>

            {/* Compact Shutter + Pending Front Bar */}
            <div className="max-w-md mx-auto space-y-2.5">
              <Button
                type="button"
                onClick={() => void captureNow(false)}
                disabled={capturing || !cameraReady || settingUpGhost || !ghostGate.ok}
                className="w-full h-12 rounded-xl bg-emerald-500 text-slate-950 font-bold hover:bg-emerald-400 disabled:opacity-40"
              >
                {capturing ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin mr-2" />
                    Capturing HD 5×7…
                  </>
                ) : settingUpGhost ? (
                  <>
                    <Lock className="h-4 w-4 mr-2" />
                    Lock Ghost Guide First
                  </>
                ) : !ghostGate.ok ? (
                  <>
                    <Crosshair className="h-4 w-4 mr-2" />
                    Fit All 4 Corners Inside Ghost
                  </>
                ) : (
                  <>
                    <Camera className="h-4 w-4 mr-2" />
                    Snap {side === 'front' ? 'Front' : 'Back'} (Space / Vol)
                  </>
                )}
              </Button>

              {/* Live Quality Telemetry Bar (underneath the Snap button) */}
              <div className="flex flex-wrap items-center justify-center gap-1.5 text-[11px]">
                {!settingUpGhost && (
                  <span
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg font-bold ${
                      ghostGate.ok
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-rose-500/20 text-rose-300'
                    }`}
                  >
                    <Crosshair className="h-3.5 w-3.5" />
                    {ghostGate.reason}
                  </span>
                )}
                <span
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg font-bold ${
                    isLevel ? 'bg-emerald-500/20 text-emerald-300' : 'bg-amber-500/20 text-amber-300'
                  }`}
                >
                  <Compass className="h-3.5 w-3.5" />
                  {tiltDeg ? (isLevel ? 'Level ✓' : `Tilt ${tiltDeg.beta}°/${tiltDeg.gamma}°`) : 'Level Sensor Ready'}
                </span>

                <span
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg font-bold ${
                    pxPerMm >= 10
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : pxPerMm > 0
                        ? 'bg-amber-500/20 text-amber-300'
                        : 'bg-zinc-900 text-zinc-400'
                  }`}
                >
                  {pxPerMm >= 10
                    ? `${pxPerMm} px/mm ✓`
                    : pxPerMm > 0
                      ? `${pxPerMm} px/mm · Move closer`
                      : 'Waiting for 5×7 card…'}
                </span>

                {glareInfo.glare > 0.025 && (
                  <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg font-bold bg-amber-500/20 text-amber-300">
                    <Sun className="h-3.5 w-3.5" />
                    {glareTiltHint(glareInfo.at)}
                  </span>
                )}

                {detectedSleeveHint && (
                  <span className="px-2 py-1 rounded-lg bg-sky-500/20 text-sky-300 font-semibold">
                    {detectedSleeveHint}
                  </span>
                )}
              </div>

              {pendingFront && (
                <div className="rounded-xl border border-emerald-500/30 bg-zinc-900 p-2.5 flex items-center gap-3">
                  <img src={pendingFront.url} alt="Pending front" className="w-12 aspect-[5/7] object-cover rounded shrink-0" />
                  <div className="text-xs space-y-0.5 min-w-0 flex-1">
                    <div className="font-bold text-emerald-300">Front Ready · BQI {pendingFront.bqi}</div>
                    {pendingFront.centering && (
                      <div className="text-zinc-400">Est. Centering: {pendingFront.centering.lr}</div>
                    )}
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      title="Retake front"
                      aria-label="Retake front"
                      onClick={() => {
                        URL.revokeObjectURL(pendingFront.url);
                        pendingFront.cornerCrops.forEach((cc) => URL.revokeObjectURL(cc.previewUrl));
                        setPendingFront(null);
                        setSide('front');
                      }}
                      className="h-7 w-7 text-zinc-300 hover:text-white hover:bg-zinc-800"
                    >
                      <RotateCcw className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      title="Delete front"
                      aria-label="Delete front"
                      onClick={() => {
                        URL.revokeObjectURL(pendingFront.url);
                        pendingFront.cornerCrops.forEach((cc) => URL.revokeObjectURL(cc.previewUrl));
                        setPendingFront(null);
                        setSide('front');
                      }}
                      className="h-7 w-7 text-rose-400 hover:text-rose-300 hover:bg-rose-950/50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>

        {/* Captured Studio Cards Queue */}
        {items.length > 0 && (
          <div className="space-y-3 pt-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-bold">
                Studio Queue ({items.length} card{items.length === 1 ? '' : 's'})
              </h2>
              <Button
                type="button"
                onClick={() => void handleSaveAllDrafts()}
                disabled={saving}
                className="bg-emerald-500 text-slate-950 font-bold hover:bg-emerald-400"
              >
                {saving ? <Loader2 className="h-4 w-4 animate-spin mr-2" /> : <Upload className="h-4 w-4 mr-2" />}
                Create {items.length} Draft Listing{items.length === 1 ? '' : 's'}
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {items.map((it) => (
                <div key={it.id} className="rounded-2xl border border-zinc-800 bg-zinc-900 p-3 space-y-2.5">
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="inline-flex items-center gap-1 font-bold text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Photos: {it.bqiBand} (BQI {it.bqi})
                    </span>
                    <div className="flex items-center gap-1">
                      {it.isDuplicate && (
                        <Badge className="bg-amber-500/20 text-amber-300 border-amber-500/40 text-[10px]">
                          <AlertTriangle className="h-3 w-3 mr-1" /> Duplicate?
                        </Badge>
                      )}
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        title="Retake card"
                        aria-label="Retake card"
                        onClick={() => handleRetakeItem(it.id)}
                        className="h-7 w-7 text-zinc-300 hover:text-white hover:bg-zinc-800"
                      >
                        <RotateCcw className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        title="Delete card"
                        aria-label="Delete card"
                        onClick={() => handleDeleteItem(it.id)}
                        className="h-7 w-7 text-rose-400 hover:text-rose-300 hover:bg-rose-950/50"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <img src={it.frontUrl} alt="Studio front" className="w-full aspect-[5/7] object-cover rounded-lg bg-zinc-950" />
                    {it.backUrl && (
                      <img src={it.backUrl} alt="Studio back" className="w-full aspect-[5/7] object-cover rounded-lg bg-zinc-950" />
                    )}
                  </div>

                  {it.cornerCrops.length > 0 && (
                    <div className="grid grid-cols-4 gap-1.5">
                      {it.cornerCrops.map((cc) => (
                        <div key={cc.corner} className="relative aspect-square rounded overflow-hidden border border-zinc-700">
                          <img src={cc.previewUrl} alt={`Corner ${cc.corner}`} className="w-full h-full object-cover" />
                          <span className="absolute bottom-0.5 right-0.5 bg-black/75 text-[9px] px-1 rounded font-bold">
                            {cc.corner}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center justify-between text-[11px] text-zinc-400 pt-1 border-t border-zinc-800">
                    <span>
                      {it.centering ? `Est. Centering ${it.centering.lr}` : 'Borderless / No frame'}
                    </span>
                    <Link href="/loupe" className="text-emerald-400 hover:underline inline-flex items-center gap-1">
                      <Sparkles className="h-3 w-3" /> Precision Loupe
                    </Link>
                  </div>
                </div>
              ))}
            </div>
            <p className="text-[11px] text-zinc-500">{QUALITY_DISCLAIMER}</p>
          </div>
        )}
      </main>
    </div>
  );
}
