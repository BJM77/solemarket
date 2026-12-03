"use client";

import { listingPriceError } from '@/lib/listings/listing-price';
import { useState, useRef, useEffect, useCallback } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { 
  ArrowLeft, 
  Target, 
  Sun, 
  Gauge, 
  Flame, 
  CheckCircle2, 
  Loader2, 
  RefreshCw, 
  Layers, 
  Rocket,
  Trash2, 
  Smartphone, 
  Contrast, 
  Eye, 
  EyeOff, 
  Settings,
  Thermometer,
  Zap,
  ZapOff,
  Info,
  Clock,
  XCircle,
  FileText,
  ListChecks,
  Save,
  Gem,
  BadgeCheck,
  Camera,
  SkipForward,
  Send,
  ChevronDown,
  ChevronUp,
  AlertTriangle
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Progress } from "@/components/ui/progress";
import { useToast } from "@/samcam/hooks/use-toast";
import { db, auth } from "@/samcam/lib/firebase";
import { syncStorage, PendingUpload } from "@/samcam/lib/sync-storage";
import { cn } from "@/samcam/lib/utils";
import { analyzeImageQuality, QualityMetrics } from "@/samcam/lib/image-processing";
import { detectDevice, getProfileForPreset, DeviceProfile } from "@/samcam/lib/device-detector";
import SettingsSheet from "@/samcam/components/settings-sheet";
import { useErrorLog } from "@/samcam/hooks/use-error-log";
import { SyncStatusTracker, SyncStatus } from "@/samcam/components/sync-status-tracker";
import { syncService, SyncResult } from "@/samcam/lib/sync-service";
import { audioSynth } from "@/samcam/lib/audio-effects";
import { collection, addDoc, doc, updateDoc } from "firebase/firestore";
import { useAuth } from "@/app/samcam/auth-provider";
import { saveCollectionItemAction } from "@/app/actions/collection/collection";
import { samcamToCollectionFields } from "@/lib/collection/item";
import { coverRectToVideo, openRearCamera } from "@/samcam/lib/camera-view";

// ─── Types ────────────────────────────────────────────────────────────
type BoothStep = 'CAPTURE' | 'REVIEW' | 'SUBMITTING';

interface ReviewData {
  docId: string;
  frontUrl: string;
  backUrl: string;
  cardName: string;
  setName: string;
  cardNumber: string;
  sport: string;
  year: number | undefined;
  pokemonCode: string;
  rarity: string;
  isRare: boolean;
  description: string;
  condition: string;
  price: number | undefined;
  manufacturer: string;
  subCategory: string;
  identificationSource: string;
  identificationConfidence: number;
}

// ─── Camera Constraints ──────────────────────────────────────────────
const getCameraConstraints = (device: DeviceProfile) => {
  // Use native 4:3 sensor ratio and high ideal resolution for card framing
  const constraints: MediaTrackConstraints = {
    facingMode: 'environment',
    width: { ideal: 2560 },
    height: { ideal: 1920 },
    aspectRatio: { ideal: 4 / 3 },
  };

  if (device.manufacturer === 'apple') {
    return {
      ...constraints,
      // @ts-ignore
      advanced: [
        { focusMode: 'continuous' },
        { exposureMode: 'auto' },
        { whiteBalanceMode: 'auto' },
        { 'com.apple.capture.session.preset': 'photo' },
        { 'com.apple.capture.quality': 1.0 },
      ],
    };
  }

  if (device.manufacturer === 'samsung') {
    return {
      ...constraints,
      // @ts-ignore
      advanced: [
        { focusMode: 'continuous' },
        { exposureMode: 'auto' },
        { whiteBalanceMode: 'auto' },
        { 'com.samsung.android.camera.macro': true },
      ],
    };
  }

  if (device.manufacturer === 'google') {
    return {
      ...constraints,
      // @ts-ignore
      advanced: [
        { focusMode: 'continuous' },
        { exposureMode: 'auto' },
        { whiteBalanceMode: 'auto' },
        { 'com.google.android.camera.hdrplus': true },
        { 'com.google.android.camera.ai_auto': true },
        { 'com.google.android.camera.macro': true },
      ],
    };
  }

  return {
    ...constraints,
    // @ts-ignore
    advanced: [
      { focusMode: 'continuous' },
      { exposureMode: 'auto' },
      { whiteBalanceMode: 'auto' },
    ],
  };
};

// ─── Main Component ──────────────────────────────────────────────────
export default function BenchedPhotoBooth() {
  // Booth stepper state
  const [boothStep, setBoothStep] = useState<BoothStep>('CAPTURE');
  const [reviewData, setReviewData] = useState<ReviewData | null>(null);
  const [saving, setSaving] = useState(false);
  /** ?dest=collection: the main action saves to My Collection instead of listing. */
  const [destCollection, setDestCollection] = useState(false);
  useEffect(() => {
    try { setDestCollection(new URLSearchParams(window.location.search).get('dest') === 'collection'); } catch { /* ignore */ }
  }, []);
  const [aiScanning, setAiScanning] = useState(false);
  /** Plain reason the last AI auto-fill / AI Check failed (shown with a Retry button). */
  const [aiError, setAiError] = useState<string | null>(null);
  const [cameraCollapsed, setCameraCollapsed] = useState(false);

  // Capture state
  const [isProcessing, setIsProcessing] = useState(false);
  const [labStatus, setLabStatus] = useState("READY");
  const [syncQueue, setSyncQueue] = useState<PendingUpload[]>([]);
  const [syncStatuses, setSyncStatuses] = useState<Map<string, SyncStatus>>(new Map());
  const [lastQuality, setLastQuality] = useState<QualityMetrics | null>(null);
  const [currentSide, setCurrentSide] = useState<'FRONT' | 'BACK'>('FRONT');
  const [tempCapture, setTempCapture] = useState<Blob | null>(null);
  const [torchActive, setTorchActive] = useState(false);
  const [sessionThumbnails, setSessionThumbnails] = useState<string[]>([]);
  const [focusState, setFocusState] = useState<'idle' | 'focusing' | 'locked'>('idle');
  const videoTrackRef = useRef<MediaStreamTrack | null>(null);
  const createdUrlsRef = useRef<string[]>([]);

  // Captured image previews for review panel
  const [capturedFrontPreview, setCapturedFrontPreview] = useState<string | null>(null);
  const [capturedBackPreview, setCapturedBackPreview] = useState<string | null>(null);

  // Active upload ID we're watching for the inline review
  const [activeUploadId, setActiveUploadId] = useState<string | null>(null);
  const activeUploadRef = useRef<string | null>(null);

  useEffect(() => {
    const urls = createdUrlsRef.current;
    return () => {
      urls.forEach(url => {
        try {
          URL.revokeObjectURL(url);
        } catch (e) {
          console.warn("Failed to revoke URL", url, e);
        }
      });
    };
  }, []);
  
  const [selectedDevice, setSelectedDevice] = useState<string>('auto');
  const [deviceProfile, setDeviceProfile] = useState<DeviceProfile>({
    name: 'Generic Device',
    manufacturer: 'generic',
    model: 'unknown',
    isHighEnd: false,
    hasMacroMode: false,
    hasNightMode: false,
    recommendedAspectRatio: '16:9',
    recommendedResolution: { width: 1920, height: 1080 },
    aiAcceleration: 'basic',
  });
  const [showHUD, setShowHUD] = useState(true);
  const [hudPosition, setHudPosition] = useState<'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'>('top-right');
  // Collapsed by default so the quality panel never covers the card; remembered per device.
  const [isHudCollapsed, setIsHudCollapsedState] = useState(true);
  useEffect(() => {
    try { if (window.localStorage.getItem('samcam.hudExpanded') === '1') setIsHudCollapsedState(false); } catch { /* private mode */ }
  }, []);
  const setIsHudCollapsed = (collapsed: boolean) => {
    setIsHudCollapsedState(collapsed);
    try { window.localStorage.setItem('samcam.hudExpanded', collapsed ? '0' : '1'); } catch { /* private mode */ }
  };
  const [qualityHistory, setQualityHistory] = useState<QualityMetrics[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const reviewPanelRef = useRef<HTMLDivElement>(null);
  const router = useRouter();
  const { toast } = useToast();
  const errorLog = useErrorLog();
  const { user } = useAuth();

  // Evaluate active device profile based on selection
  useEffect(() => {
    if (selectedDevice === 'auto') {
      setDeviceProfile(detectDevice());
    } else {
      setDeviceProfile(getProfileForPreset(selectedDevice));
    }
  }, [selectedDevice]);

  // Robust Camera Lifecycle driven by profile constraints
  useEffect(() => {
    let stream: MediaStream | null = null;

    const startCamera = async () => {
      try {
        // Rear colour camera first; any camera only as the last resort.
        stream = await openRearCamera(getCameraConstraints(deviceProfile) as MediaTrackConstraints);
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
        videoTrackRef.current = stream.getVideoTracks()[0] ?? null;
      } catch (err: any) {
        console.error("Camera access failed", err);
        toast({ 
          variant: "destructive", 
          title: "Camera Error", 
          description: err?.message || "Please enable camera permissions." 
        });
      }
    };
    
    startCamera();
    syncStorage.getAll().then(setSyncQueue);

    return () => {
      if (stream) {
        stream.getTracks().forEach(track => track.stop());
      }
      videoTrackRef.current = null;
    };
  }, [deviceProfile, toast]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;

    const handleFocus = () => {
      setFocusState('locked');
      setTimeout(() => setFocusState('idle'), 1000);
    };

    video.addEventListener('focus', handleFocus);
    video.addEventListener('focusin', handleFocus);

    return () => {
      video.removeEventListener('focus', handleFocus);
      video.removeEventListener('focusin', handleFocus);
    };
  }, []);

  const triggerVibrate = (pattern: number | number[]) => {
    try {
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate(pattern);
      }
    } catch (e) {
      console.warn("Haptic vibration blocked by environment", e);
    }
  };

  const toggleTorch = async () => {
    try {
      const track = videoTrackRef.current;
      if (!track) {
        toast({ title: "Torch Not Ready", description: "Camera stream is initializing." });
        return;
      }
      const capabilities = typeof track.getCapabilities === 'function' ? track.getCapabilities() : {};
      if (capabilities && (capabilities as any).torch) {
        const nextState = !torchActive;
        await track.applyConstraints({
          advanced: [{ torch: nextState }]
        } as any);
        setTorchActive(nextState);
        audioSynth.playChime();
      } else {
        toast({ title: "Torch Not Supported", description: "Your device camera does not support browser-controlled torch light." });
      }
    } catch (e) {
      console.error("Failed to toggle torch", e);
    }
  };

  // Background Queue Uploader with Stepper Status + AI Result Capture
  useEffect(() => {
    let isQueueProcessing = false;

    const processQueue = async () => {
      if (isQueueProcessing || syncQueue.length === 0) return;
      
      const activeItem = syncQueue.find(i => i.status === 'PENDING' || i.status === 'ERROR');
      if (!activeItem) return;
      
      // Check if already processing in the service
      const existingStatus = syncService.getActiveSync(activeItem.id);
      if (existingStatus) {
        setSyncStatuses(prev => new Map(prev).set(activeItem.id, existingStatus));
        return;
      }

      isQueueProcessing = true;

      try {
        const result: SyncResult = await syncService.processUpload(
          activeItem,
          deviceProfile,
          (status) => {
            // Update UI with status update from worker
            setSyncStatuses(prev => new Map(prev).set(activeItem.id, status));
          }
        );

        if (result.success) {
          audioSynth.playChime();
          // Remove from queue
          setSyncQueue(prev => prev.filter(i => i.id !== activeItem.id));
          // Remove from sync statuses in UI after a success delay
          setTimeout(() => {
            setSyncStatuses(prev => {
              const next = new Map(prev);
              next.delete(activeItem.id);
              return next;
            });
          }, 6000);

          // If this is the card we're actively watching, populate review form
          if (activeUploadRef.current === activeItem.id && result.aiResult) {
            const ai = result.aiResult;
            setAiError(result.aiError ?? null);
            setReviewData({
              docId: result.docId || activeItem.id,
              frontUrl: result.frontUrl || '',
              backUrl: result.backUrl || '',
              cardName: ai.cardName || '',
              setName: ai.setName || '',
              cardNumber: ai.cardNumber || '',
              sport: ai.sport || 'Pokemon',
              year: ai.year || undefined,
              pokemonCode: ai.pokemonCode || '',
              rarity: ai.rarity || '',
              isRare: ai.isRare || false,
              description: ai.description || '',
              condition: ai.condition || 'Near Mint',
              price: ai.price || undefined,
              manufacturer: ai.manufacturer || 'Panini',
              subCategory: ai.subCategory || 'Sports Cards',
              identificationSource: ai.identificationSource || 'AI_FALLBACK',
              identificationConfidence: ai.identificationConfidence || 0,
            });
            setBoothStep('REVIEW');
            setAiScanning(false);
            // Scroll to review panel
            setTimeout(() => {
              reviewPanelRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }, 300);
          }
        } else {
          // Update status to error in database queue
          const updated = { ...activeItem, status: 'ERROR' as const, retries: activeItem.retries + 1 };
          await syncStorage.update(updated);
          setSyncQueue(prev => prev.map(i => i.id === activeItem.id ? updated : i));
          
          // If this was the active upload, still go to review with empty fields
          if (activeUploadRef.current === activeItem.id) {
            setBoothStep('REVIEW');
            setAiScanning(false);
            setAiError("The photos didn't upload, so the AI couldn't run. Check your connection; the card stays in the queue and retries.");
            toast({ variant: "destructive", title: "Upload failed", description: "The card is still in the queue and will retry. You can fill in the details meanwhile." });
          }
        }
      } catch (error) {
        console.error("[Queue] Processing error:", error);
      } finally {
        isQueueProcessing = false;
      }
    };

    const interval = setInterval(processQueue, 2000);
    return () => clearInterval(interval);
  }, [syncQueue, deviceProfile, toast]);

  const capture = async () => {
    if (!videoRef.current || isProcessing) return;
    setIsProcessing(true);
    setLabStatus("LOCKING...");

    try {
      const v = videoRef.current;
      const vWidth = v.videoWidth || 1920;
      const vHeight = v.videoHeight || 1440;

      // Card aspect ratio: 2.5 / 3.5 = ~0.714
      const CARD_ASPECT = 2.5 / 3.5;
      let cropW: number;
      let cropH: number;

      // Crop exactly what is inside the on-screen card frame (the preview is object-cover,
      // so map the frame back through that crop). Fall back to a centred 85% crop.
      const vr = v.getBoundingClientRect(), fr = frameRef.current?.getBoundingClientRect();
      const mapped = fr ? coverRectToVideo(vWidth, vHeight, vr.width, vr.height, { x: fr.left - vr.left, y: fr.top - vr.top, w: fr.width, h: fr.height }, CARD_ASPECT) : null;
      if (mapped) {
        cropW = mapped.sw; cropH = mapped.sh;
      } else if (vWidth / vHeight > CARD_ASPECT) {
        cropH = Math.round(vHeight * 0.85);
        cropW = Math.round(cropH * CARD_ASPECT);
      } else {
        cropW = Math.round(vWidth * 0.85);
        cropH = Math.round(cropW / CARD_ASPECT);
      }

      const xOffset = mapped ? mapped.sx : Math.max(0, Math.round((vWidth - cropW) / 2));
      const yOffset = mapped ? mapped.sy : Math.max(0, Math.round((vHeight - cropH) / 2));

      // Output canvas capped at 1600px long edge for pristine card detail without bloat
      const targetHeight = Math.min(1600, cropH);
      const targetWidth = Math.round(targetHeight * CARD_ASPECT);

      const c = document.createElement('canvas');
      c.width = targetWidth; 
      c.height = targetHeight;
      const ctx = c.getContext('2d', { alpha: false })!;
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      
      ctx.drawImage(v, xOffset, yOffset, cropW, cropH, 0, 0, targetWidth, targetHeight);

      // Run image analysis in the background on an 800px scaled copy
      const analysisCanvas = document.createElement('canvas');
      analysisCanvas.width = 600;
      analysisCanvas.height = 840;
      const aCtx = analysisCanvas.getContext('2d')!;
      aCtx.drawImage(c, 0, 0, 600, 840);
      const imageData = aCtx.getImageData(0, 0, 600, 840);
      analyzeImageInBackground(imageData, analysisCanvas).then((q) => {
        setLastQuality(q);
        setQualityHistory(prev => [...prev.slice(-9), q]);
      }).catch(err => console.warn('Background analysis failed:', err));

      c.toBlob(async (blob) => {
        if (!blob) {
          setIsProcessing(false);
          setLabStatus("READY");
          return;
        }

        audioSynth.playShutter();
        triggerVibrate(60);

        // Track captured thumbnail in the session feed list
        const objectUrl = URL.createObjectURL(blob);
        createdUrlsRef.current.push(objectUrl);

        if (currentSide === 'FRONT') {
          setTempCapture(blob);
          setCapturedFrontPreview(objectUrl);
          setCurrentSide('BACK');
          setLabStatus("FLIP CARD");
          setSessionThumbnails(prev => [objectUrl, ...prev]);
          triggerVibrate([30, 50, 30]);
          setIsProcessing(false);
        } else {
          const id = `card_${Date.now()}`;
          const newUpload: PendingUpload = {
            id,
            frontBlob: tempCapture!,
            backBlob: blob,
            status: 'PENDING',
            retries: 0,
            createdAt: Date.now()
          };

          await syncStorage.add(newUpload);
          setSyncQueue(prev => [...prev, newUpload]);
          setSessionThumbnails(prev => [objectUrl, ...prev]);
          setCapturedBackPreview(objectUrl);

          // Set this as the active upload we're watching for AI results
          setActiveUploadId(id);
          activeUploadRef.current = id;
          setAiError(null);
          setAiScanning(true);
          setLabStatus("AI SCANNING...");
          setCameraCollapsed(true);

          // Initialize empty review data while we wait for AI
          setReviewData({
            docId: id,
            frontUrl: '',
            backUrl: '',
            cardName: '',
            setName: '',
            cardNumber: '',
            sport: 'Pokemon',
            year: undefined,
            pokemonCode: '',
            rarity: '',
            isRare: false,
            description: '',
            condition: 'Near Mint',
            price: undefined,
            manufacturer: 'Panini',
            subCategory: 'Sports Cards',
            identificationSource: 'AI_FALLBACK',
            identificationConfidence: 0,
          });

          setTempCapture(null);
          setCurrentSide('FRONT');
          setIsProcessing(false);
        }
      }, 'image/jpeg', 0.92);

    } catch (e) {
      console.error("Capture Error", e);
      setLabStatus("ERROR");
      setTimeout(() => setLabStatus("READY"), 2000);
      setIsProcessing(false);
    }
  };

  const purgeQueue = async () => {
    for (const item of syncQueue) {
      await syncStorage.remove(item.id);
    }
    setSyncQueue([]);
    setSyncStatuses(new Map());
    toast({ title: "Queue Cleared", description: "Stuck uploads have been removed." });
  };

  const analyzeImageInBackground = async (imageData: ImageData, canvas: HTMLCanvasElement) => {
    return new Promise<QualityMetrics>((resolve) => {
      const analyze = () => {
        try {
          const tempCanvas = document.createElement('canvas');
          tempCanvas.width = canvas.width;
          tempCanvas.height = canvas.height;
          const tempCtx = tempCanvas.getContext('2d');
          if (!tempCtx) throw new Error('Could not get context');
          tempCtx.putImageData(imageData, 0, 0);
          
          const quality = analyzeImageQuality(tempCanvas, { minBlur: 15, minBrightness: 50 });
          resolve(quality);
        } catch (err) {
          console.warn('Background analysis failed:', err);
          resolve({
            blurScore: 20, brightnessScore: 120, glarePercentage: 5, contrastScore: 60, sharpnessScore: 70, colorTemperature: 6500, overallScore: 75, isAcceptable: true, messages: []
          });
        }
      };
      if ('requestIdleCallback' in window) {
        requestIdleCallback(analyze, { timeout: 2000 });
      } else {
        setTimeout(analyze, 100);
      }
    });
  };

  // ─── AI Re-Check (manual trigger from review panel) ─────────────
  const handleAiCheck = async () => {
    if (!reviewData?.frontUrl) {
      toast({ title: "No Image", description: "Front image URL not available for AI scan." });
      return;
    }
    setAiScanning(true);
    setAiError(null);
    try {
      const { deepScanCardSafe } = await import('@/ai/flows/deep-scan-card');
      // Send both front AND back to get maximum data extraction
      const r = await deepScanCardSafe(reviewData.frontUrl, reviewData.backUrl || undefined);
      if (!r.ok) {
        setAiError(r.error);
        toast({ variant: "destructive", title: "AI auto-fill failed", description: r.error });
        return;
      }
      const aiResult = r.data;
      
      setReviewData(prev => {
        if (!prev) return prev;
        return {
          ...prev,
          cardName: aiResult.cardName || prev.cardName,
          setName: aiResult.setName || prev.setName,
          cardNumber: aiResult.cardNumber || prev.cardNumber,
          sport: aiResult.sport || prev.sport,
          year: aiResult.year || prev.year,
          pokemonCode: aiResult.pokemonCode || prev.pokemonCode,
          rarity: aiResult.rarity || prev.rarity,
          isRare: aiResult.isRare !== undefined ? aiResult.isRare : prev.isRare,
          description: aiResult.description || prev.description,
          manufacturer: aiResult.manufacturer || prev.manufacturer,
          subCategory: aiResult.subCategory || prev.subCategory,
          condition: aiResult.condition || prev.condition,
          identificationSource: 'AI_DEEP_SCAN',
        };
      });
      toast({ title: "AI Check Complete", description: "Successfully extracted additional card details." });
    } catch (err: any) {
      console.error(err);
      const msg = /failed to fetch|network/i.test(err?.message ?? '') ? 'No connection to the AI. Check your signal and tap Retry.' : 'AI auto-fill failed. Tap Retry, or fill in the details yourself.';
      setAiError(msg);
      toast({ variant: "destructive", title: "AI auto-fill failed", description: msg });
    } finally {
      setAiScanning(false);
    }
  };

  // ─── Submit to Bench (promote to products) ──────────────────────
  const handleSubmitToBench = async () => {
    if (!reviewData) return;
    if (!user) {
      toast({ variant: "destructive", title: "Authentication Required", description: "You must be signed in to list cards." });
      return;
    }
    setSaving(true);
    try {
      // 1. Promote to products
      // Never put a $0 listing live (it shows as free/InStock to search engines).
      const priceError = listingPriceError(reviewData.price);
      if (priceError) {
        toast({ variant: "destructive", title: "Add a price", description: priceError });
        return;
      }
      await addDoc(collection(db, "products"), {
        title: reviewData.cardName || 'Trading Card',
        price: reviewData.price || 0,
        description: reviewData.description || '',
        imageUrls: [reviewData.frontUrl, reviewData.backUrl].filter(Boolean),
        sellerId: user.uid,
        status: 'available',
        category: 'Collector Cards',
        brand: reviewData.manufacturer || 'Panini',
        model: reviewData.setName || '',
        subCategory: reviewData.subCategory || 'Sports Cards',
        condition: reviewData.condition || 'Near Mint',
        quantity: 1,
        createdAt: Date.now(),
        isDraft: false,
        specs: {
          gradingCompany: '',
          grade: '',
          certNumber: '',
          cardNumber: reviewData.cardNumber || '',
          year: reviewData.year || '',
          setName: reviewData.setName || '',
          pokemonCode: reviewData.pokemonCode || '',
          isRare: reviewData.isRare || false,
          rarity: reviewData.rarity || '',
          brand: reviewData.manufacturer || 'Panini',
          subCategory: reviewData.subCategory || 'Sports Cards',
        }
      });

      // 2. Mark import as VERIFIED
      await updateDoc(doc(db, "card_imports", reviewData.docId), {
        status: 'VERIFIED',
        cardName: reviewData.cardName,
        setName: reviewData.setName,
        cardNumber: reviewData.cardNumber,
        sport: reviewData.sport,
        year: reviewData.year,
        condition: reviewData.condition,
        price: reviewData.price,
        description: reviewData.description,
        pokemonCode: reviewData.pokemonCode,
        rarity: reviewData.rarity,
        isRare: reviewData.isRare,
        updatedAt: Date.now()
      });

      audioSynth.playChime();
      toast({ title: "✓ Submitted to Bench", description: "Card is now live on the marketplace!" });
      
      // Reset for next card
      resetBooth();
    } catch (err: any) {
      console.error("Submit failed", err);
      toast({ variant: "destructive", title: "Submit Failed", description: err.message || "Failed to list product." });
    } finally {
      setSaving(false);
    }
  };

  // ─── Save to My Collection (private record, not a listing) ──────
  const handleSaveToCollection = async () => {
    if (!reviewData) return;
    if (!user) {
      toast({ variant: "destructive", title: "Sign in needed", description: "Sign in to save cards to My Collection." });
      return;
    }
    if (!reviewData.frontUrl) {
      toast({ variant: "destructive", title: "Photos still uploading", description: "Wait for the upload to finish, then save." });
      return;
    }
    setSaving(true);
    try {
      const token = await user.getIdToken();
      const res = await saveCollectionItemAction(token, samcamToCollectionFields(reviewData), undefined, 'samcam');
      if (!res.success) {
        toast({ variant: "destructive", title: "Could not save to My Collection", description: res.error });
        return;
      }
      audioSynth.playChime();
      toast({ title: "✓ Saved to My Collection", description: "Only you can see it. Open My Collection to check its value or list it later." });
      resetBooth();
    } catch (err: any) {
      toast({ variant: "destructive", title: "Could not save to My Collection", description: err?.message || "Please try again." });
    } finally {
      setSaving(false);
    }
  };

  // ─── Skip & Queue for later review ──────────────────────────────
  const handleSkipAndQueue = () => {
    toast({ title: "Queued for Review", description: "Card saved to the review queue. You can edit it later." });
    resetBooth();
  };

  // ─── Reset booth back to capture mode ───────────────────────────
  const resetBooth = () => {
    setBoothStep('CAPTURE');
    setReviewData(null);
    setActiveUploadId(null);
    activeUploadRef.current = null;
    setCapturedFrontPreview(null);
    setCapturedBackPreview(null);
    setCameraCollapsed(false);
    setAiScanning(false);
    setLabStatus("READY");
    setCurrentSide('FRONT');
  };

  const getDeviceTips = (device: DeviceProfile) => {
    if (device.manufacturer === 'samsung') {
      return "For best results, tap to focus and hold steady to combat over-sharpening.";
    }
    if (device.manufacturer === 'google') {
      return "Pixel Macro Mode is active. Move closer for pristine close-up clarity!";
    }
    if (device.manufacturer === 'apple') {
      return "Pristine iOS Capture active. Adjust angle slightly to reduce specular glare.";
    }
    return "Keep card flat, centered, and aligned with grid lines.";
  };

  const QualityAlerts = ({ quality }: { quality: QualityMetrics }) => {
    const alerts = [];
    if (quality.brightnessScore < 50) {
      alerts.push({ icon: <Sun className="w-3.5 h-3.5" />, text: "Too Dark", color: "text-yellow-700 border-yellow-400/20" });
    }
    if (quality.blurScore < 10) {
      alerts.push({ icon: <Gauge className="w-3.5 h-3.5" />, text: "Blurry Focus", color: "text-red-600 border-red-400/20" });
    }
    if (quality.glarePercentage > 15) {
      alerts.push({ icon: <Target className="w-3.5 h-3.5" />, text: "Glare Detected", color: "text-red-500 border-red-500/20" });
    }

    if (alerts.length === 0) {
      return (
        <div className="absolute bottom-24 left-4 bg-emerald-500/20 border border-emerald-500/30 rounded-full px-4 py-1.5 backdrop-blur-md">
          <span className="text-[9px] font-black text-emerald-700 uppercase tracking-widest flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5" /> Ready to Capture
          </span>
        </div>
      );
    }

    return (
      <div className="absolute bottom-24 left-4 flex flex-col gap-2">
        {alerts.map((alert, i) => (
          <div key={i} className={cn("bg-black/80 border rounded-full px-4 py-1.5 backdrop-blur-md flex items-center", alert.color)}>
            <span className="text-[9px] font-black uppercase tracking-widest flex items-center gap-1.5">
              {alert.icon} {alert.text}
            </span>
          </div>
        ))}
      </div>
    );
  };

  // ─── Render ─────────────────────────────────────────────────────
  return (
    <div className="fixed inset-0 z-40 bg-background text-foreground font-mono flex flex-col overflow-hidden" data-testid="samcam-capture">
      {/* ─── Header ──────────────────────────────────────────────── */}
      <header className="p-3 bg-card border-b border-border flex justify-between items-center z-20 shrink-0">
        <Button variant="ghost" size="icon" onClick={() => router.push('/samcam')}><ArrowLeft className="w-5 h-5" /></Button>
        
        <div className="flex gap-2 items-center">
          {boothStep === 'CAPTURE' ? (
            <Badge className={cn("text-[9px] font-black uppercase tracking-widest", currentSide === 'FRONT' ? "bg-primary" : "bg-orange-500")}>
              {currentSide === 'FRONT' ? 'Capture Front' : 'Flip for Back'}
            </Badge>
          ) : (
            <Badge className="text-[9px] font-black uppercase tracking-widest bg-emerald-600">
              <BadgeCheck className="w-3 h-3 mr-1" /> Review & Submit
            </Badge>
          )}

          <Button 
            variant="outline" 
            size="sm" 
            className="hidden sm:flex bg-muted text-foreground/80 border-border hover:bg-secondary h-[32px] px-3 text-[10px] uppercase font-black tracking-widest gap-2 ml-2"
            onClick={() => router.push('/samcam/review')}
          >
            <ListChecks className="w-3.5 h-3.5" />
            Review Queue
          </Button>
          
          <Button 
            variant="outline" 
            size="icon" 
            className="sm:hidden bg-muted text-foreground/80 border-border hover:bg-secondary h-[32px] w-[32px] ml-2"
            onClick={() => router.push('/samcam/review')}
          >
            <ListChecks className="w-3.5 h-3.5" />
          </Button>
          
          {boothStep === 'CAPTURE' && (
            <>
              <button 
                onClick={() => setShowHUD(prev => !prev)}
                className="p-2 rounded-lg bg-muted hover:bg-secondary transition"
                title={showHUD ? "Hide HUD" : "Show HUD"}
              >
                {showHUD ? <EyeOff className="w-4 h-4 text-muted-foreground" /> : <Eye className="w-4 h-4 text-muted-foreground" />}
              </button>

              <Link
                href="/sell/autofast"
                className="p-2 rounded-lg bg-muted hover:bg-secondary transition"
                title="Try Autofast: auto or manual photos with AI auto-fill"
                aria-label="Open Autofast (auto or manual photos with AI auto-fill)"
                data-testid="samcam-autofast-link"
              >
                <Rocket className="w-4 h-4 text-muted-foreground" />
              </Link>

              <button 
                onClick={toggleTorch}
                className={cn(
                  "p-2 rounded-lg transition",
                  torchActive ? "bg-primary text-primary-foreground shadow-glow" : "bg-muted hover:bg-secondary text-muted-foreground"
                )}
                title={torchActive ? "Turn Flash Off" : "Turn Flash On"}
              >
                {torchActive ? <ZapOff className="w-4 h-4" /> : <Zap className="w-4 h-4" />}
              </button>

              <button 
                onClick={() => setSettingsOpen(true)}
                className="p-2 rounded-lg bg-muted hover:bg-secondary transition"
                title="Configure Presets"
              >
                <Settings className="w-4 h-4 text-muted-foreground" />
              </button>
            </>
          )}

          <Sheet>
            <SheetTrigger asChild>
              <button className="flex items-center gap-2 bg-muted px-3 py-1.5 rounded-full hover:bg-secondary transition-all active:scale-95">
                <Flame className={cn("w-3.5 h-3.5", syncQueue.length > 0 ? "text-orange-700 animate-pulse" : "text-zinc-600")} />
                <span className="text-[10px] font-black">
                  {syncQueue.filter(i => i.status === 'PENDING').length} PENDING
                  {syncQueue.filter(i => i.status === 'ERROR').length > 0 && 
                    ` • ${syncQueue.filter(i => i.status === 'ERROR').length} ERRORS`
                  }
                </span>
              </button>
            </SheetTrigger>
            <SheetContent className="bg-background text-foreground border-border font-mono w-full sm:w-[450px] overflow-y-auto">
              <SheetHeader className="flex flex-row justify-between items-center pr-10">
                <SheetTitle className="text-foreground uppercase font-black text-sm">System Monitor</SheetTitle>
                <div className="flex gap-2">
                  <Button 
                    variant="outline" 
                    size="sm" 
                    className="text-[8px] font-black uppercase px-2 h-7 border-border"
                    onClick={() => {
                      const logs = Array.from(syncStatuses.values()).map(s => ({
                        id: s.id,
                        steps: s.steps.map(step => ({
                          label: step.label,
                          status: step.status,
                          detail: step.detail,
                          timestamp: step.timestamp,
                        })),
                        error: s.error,
                      }));
                      navigator.clipboard.writeText(JSON.stringify(logs, null, 2));
                      toast({ title: "Logs Copied", description: "Diagnostics copied to clipboard." });
                    }}
                  >
                    <FileText className="w-3 h-3 mr-1" /> Export Logs
                  </Button>
                  <Button variant="destructive" size="sm" className="text-[8px] font-black uppercase px-2 h-7" onClick={purgeQueue}>
                    <Trash2 className="w-3 h-3 mr-1" /> Purge Queue
                  </Button>
                </div>
              </SheetHeader>
              
              <div className="mt-6 space-y-4">
                {syncStatuses.size === 0 && syncQueue.length === 0 && (
                  <div className="text-center py-10 opacity-30">
                    <CheckCircle2 className="w-8 h-8 mx-auto mb-2" />
                    <p className="text-[10px] font-black uppercase">No Active Syncs</p>
                    <p className="text-[8px] text-muted-foreground mt-1">Capture front/back of a card to begin</p>
                  </div>
                )}
                
                {/* Active Sync Statuses with stepper UI */}
                {Array.from(syncStatuses.values()).map(status => (
                  <SyncStatusTracker 
                    key={status.id}
                    status={status}
                    onRetry={(id) => {
                      const item = syncQueue.find(i => i.id === id);
                      if (item) {
                        syncStorage.update({ ...item, status: 'PENDING', retries: 0 });
                        setSyncQueue(prev => prev.map(i => i.id === id ? { ...i, status: 'PENDING', retries: 0 } : i));
                      }
                    }}
                    onCancel={(id) => {
                      syncStorage.remove(id);
                      setSyncQueue(prev => prev.filter(i => i.id !== id));
                      setSyncStatuses(prev => {
                        const next = new Map(prev);
                        next.delete(id);
                        return next;
                      });
                    }}
                  />
                ))}

                {/* Queued items (pending processing) */}
                {syncQueue.filter(i => i.status === 'PENDING' && !syncStatuses.has(i.id)).map(item => (
                  <div key={item.id} className="bg-card border border-border rounded-xl p-4 flex items-center gap-3">
                    <Clock className="w-5 h-5 text-muted-foreground" />
                    <div>
                      <div className="font-bold text-xs text-foreground">Queued: {item.id}</div>
                      <div className="text-[9px] text-muted-foreground uppercase tracking-widest mt-0.5">Waiting for sync pipeline...</div>
                    </div>
                  </div>
                ))}

                {/* Queued Error Items */}
                {syncQueue.filter(i => i.status === 'ERROR' && !syncStatuses.has(i.id)).map(item => (
                  <div key={item.id} className="bg-red-950/20 border border-red-500/20 rounded-xl p-4 flex flex-col gap-2">
                    <div className="flex items-start gap-3">
                      <XCircle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
                      <div className="flex-grow">
                        <div className="font-bold text-xs text-red-600">Failed: {item.id}</div>
                        <div className="text-[10px] font-mono text-red-600 mt-1 break-all">{item.error || "Unknown upload error."}</div>
                        <div className="text-[8px] text-muted-foreground mt-1 uppercase font-black tracking-widest">
                          Retries: {item.retries} • Created: {new Date(item.createdAt).toLocaleTimeString()}
                        </div>
                      </div>
                    </div>
                    <Button 
                      size="sm" 
                      className="text-[8px] font-black uppercase h-7 bg-red-500/20 text-red-600 hover:bg-red-500/30"
                      onClick={() => {
                        syncStorage.update({ ...item, status: 'PENDING' });
                        setSyncQueue(prev => prev.map(i => i.id === item.id ? { ...i, status: 'PENDING' } : i));
                      }}
                    >
                      <RefreshCw className="w-3 h-3 mr-1" /> Retry Upload
                    </Button>
                  </div>
                ))}
              </div>
            </SheetContent>
          </Sheet>
        </div>
      </header>

      {/* ─── Camera Section (collapsible in review mode) ───────── */}
      <div className={cn(
        "relative transition-all duration-500 ease-in-out overflow-hidden",
        boothStep === 'CAPTURE' ? "flex-1 min-h-0" : cameraCollapsed ? "h-0 shrink-0" : "h-48 shrink-0"
      )}>
        {boothStep !== 'CAPTURE' && !cameraCollapsed && (
          <button 
            onClick={() => setCameraCollapsed(true)}
            className="absolute top-2 right-2 z-20 bg-black/60 backdrop-blur-sm rounded-full p-1.5 hover:bg-black/80 transition"
          >
            <ChevronUp className="w-4 h-4 text-foreground" />
          </button>
        )}
        
        <video ref={videoRef} autoPlay playsInline muted data-testid="samcam-video" className="absolute inset-0 w-full h-full object-cover" />
        
        {boothStep === 'CAPTURE' && (
          <>
            {showHUD && (
              <div className="absolute inset-0 pointer-events-none flex items-center justify-center p-6 z-10">
                {focusState === 'focusing' && (
                  <div className="absolute inset-0 border-2 border-yellow-400/50 rounded-2xl animate-pulse">
                    <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-black/50 text-yellow-700 px-4 py-2 rounded-full text-xs font-bold shadow-lg">
                      FOCUSING...
                    </div>
                  </div>
                )}
                {focusState === 'locked' && (
                  <div className="absolute inset-0 border-2 border-green-400/50 rounded-2xl animate-in fade-in duration-300">
                    <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 bg-black/50 text-green-700 px-4 py-2 rounded-full text-xs font-bold shadow-lg">
                      FOCUS LOCKED
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* Advanced Quality HUD */}
            {showHUD && lastQuality && (
              <div 
                onClick={() => setIsHudCollapsed(!isHudCollapsed)}
                className={cn(
                  "absolute bg-black/70 backdrop-blur-md p-4 rounded-xl border border-border text-[9px] z-10 transition-all duration-300 cursor-pointer hover:bg-black/80 shadow-2xl",
                  hudPosition === 'top-left' && "top-4 left-4",
                  hudPosition === 'top-right' && "top-4 right-4",
                  hudPosition === 'bottom-left' && "bottom-24 left-4",
                  hudPosition === 'bottom-right' && "bottom-24 right-4",
                  isHudCollapsed ? "p-1.5 px-2.5 rounded-full w-auto" : "w-48"
                )}
                data-testid="samcam-hud"
                aria-label={isHudCollapsed ? `Photo quality ${lastQuality.overallScore}%. Tap for details` : 'Hide quality details'}>
                
                {isHudCollapsed ? (
                  <div className="flex items-center gap-1.5" data-testid="samcam-hud-pill">
                    <Gauge className={cn("w-3.5 h-3.5", lastQuality.overallScore > 80 ? "text-green-500" : lastQuality.overallScore > 60 ? "text-yellow-400" : "text-red-400")} />
                    <span className="font-black text-[11px] text-white">{lastQuality.overallScore}%</span>
                  </div>
                ) : (
                  <>
                    <div className="flex justify-between border-b border-border pb-2 mb-2 items-center">
                      <span className="text-muted-foreground flex gap-1.5 uppercase font-bold"><Smartphone className="w-3 h-3 text-orange-700" /> Device</span>
                      <span className="font-black text-orange-700 truncate max-w-[100px]">{deviceProfile.name}</span>
                    </div>
                    
                    <div className="flex justify-between border-b border-border pb-2 mb-2 items-center">
                      <span className="text-muted-foreground flex gap-1.5 uppercase font-bold"><Gauge className="w-3 h-3 text-emerald-700" /> Focus</span>
                      <span className={cn("font-black", lastQuality.blurScore > 15 ? "text-green-700" : "text-red-600")}>
                        {lastQuality.blurScore}
                      </span>
                    </div>
                    
                    <div className="flex justify-between border-b border-border pb-2 mb-2 items-center">
                      <span className="text-muted-foreground flex gap-1.5 uppercase font-bold"><Sun className="w-3 h-3 text-yellow-700" /> Brightness</span>
                      <span className={cn(
                        "font-black",
                        lastQuality.brightnessScore > 180 || lastQuality.brightnessScore < 60 ? "text-red-600" : "text-green-700"
                      )}>
                        {lastQuality.brightnessScore} LUX
                      </span>
                    </div>
                    
                    <div className="flex justify-between border-b border-border pb-2 mb-2 items-center">
                      <span className="text-muted-foreground flex gap-1.5 uppercase font-bold"><Target className="w-3 h-3 text-red-600" /> Glare</span>
                      <span className={cn("font-black", lastQuality.glarePercentage < 15 ? "text-green-700" : "text-red-600")}>
                        {lastQuality.glarePercentage}%
                      </span>
                    </div>

                    <div className="flex justify-between border-b border-border pb-2 mb-2 items-center">
                      <span className="text-muted-foreground flex gap-1.5 uppercase font-bold"><Contrast className="w-3 h-3 text-orange-700" /> Contrast</span>
                      <span className={cn("font-black", lastQuality.contrastScore > 50 ? "text-green-700" : "text-yellow-700")}>
                        {lastQuality.contrastScore}%
                      </span>
                    </div>

                    <div className="flex justify-between border-b border-border pb-2 mb-2">
                      <span className="text-muted-foreground flex gap-1.5 uppercase font-bold"><Zap className="w-3 h-3 text-purple-600" /> Sharpness</span>
                      <span className={cn("font-black", lastQuality.sharpnessScore > 60 ? "text-green-700" : "text-yellow-700")}>
                        {lastQuality.sharpnessScore}%
                      </span>
                    </div>

                    <div className="flex justify-between pb-2 items-center">
                      <span className="text-muted-foreground flex gap-1.5 uppercase font-bold"><Thermometer className="w-3 h-3 text-orange-700" /> Temp</span>
                      <span className="font-black text-foreground">{lastQuality.colorTemperature}K</span>
                    </div>

                    <div className="mt-3 pt-3 border-t border-border">
                      <div className="flex items-center justify-between mb-1 text-[8px] font-bold text-muted-foreground uppercase tracking-widest">
                        <span>Quality Score</span>
                        <span className={cn(
                          lastQuality.overallScore > 80 ? "text-green-700" :
                          lastQuality.overallScore > 60 ? "text-yellow-700" : "text-red-600"
                        )}>
                          {lastQuality.overallScore}%
                        </span>
                      </div>
                      <div className="w-full h-1 bg-muted rounded-full overflow-hidden">
                        <div 
                          className={cn(
                            "h-full transition-all duration-500",
                            lastQuality.overallScore > 80 ? "bg-green-700" :
                            lastQuality.overallScore > 60 ? "bg-yellow-500" : "bg-red-500"
                          )}
                          style={{ width: `${lastQuality.overallScore}%` }}
                        />
                      </div>
                    </div>
                  </>
                )}
              </div>
            )}

            {/* Quality Alerts */}
            {lastQuality && <QualityAlerts quality={lastQuality} />}

            {/* Session Thumbnail strip on the left */}
            {sessionThumbnails.length > 0 && (
              <div className="absolute left-4 top-24 bottom-32 w-14 overflow-y-auto flex flex-col gap-2.5 scrollbar-none z-10">
                {sessionThumbnails.map((url, i) => (
                  <div key={i} className="w-12 h-16 rounded-lg border border-border bg-card overflow-hidden relative shrink-0 shadow-md">
                    <img src={url} className="w-full h-full object-cover" alt="thumbnail" />
                  </div>
                ))}
              </div>
            )}

            {/* Camera Viewport Framing Overlay with AR Pulsing Glow */}
            <div className="absolute inset-0 flex items-center justify-center">
              <div ref={frameRef} data-testid="samcam-frame" style={{ height: 'min(78%, calc(85vw * 1.4), 448px)', aspectRatio: '2.5 / 3.5' }} className={cn(
                "border-2 rounded-2xl flex items-center justify-center relative transition-all duration-300 bg-white/[0.02]",
                !lastQuality && "border-dashed border-border",
                lastQuality && lastQuality.overallScore > 80 && "border-solid border-primary shadow-[0_0_25px_rgba(37, 99, 235,0.4)] animate-pulse",
                lastQuality && lastQuality.overallScore <= 80 && "border-solid border-yellow-500 shadow-[0_0_25px_rgba(234,179,8,0.25)]"
              )}>
                {/* Status sits at the top edge of the frame so the card itself stays visible. */}
                <div className="absolute top-2 inset-x-0 flex flex-col items-center gap-1 px-2 pointer-events-none text-center">
                   <Badge className="bg-card/90 px-4 py-1 uppercase tracking-[0.2em] font-black text-[10px] border border-border">{labStatus}</Badge>
                   {currentSide === 'BACK' && <Layers className="w-6 h-6 text-orange-700 animate-bounce" />}
                   {/* Device tips only with the details panel open */}
                   {!isHudCollapsed && (
                     <div className="p-2 bg-black/60 border border-border rounded-lg text-[8px] font-bold uppercase tracking-wider text-muted-foreground flex gap-1.5 items-start text-left">
                       <Info className="w-3.5 h-3.5 text-orange-700 shrink-0" />
                       <span>{getDeviceTips(deviceProfile)}</span>
                     </div>
                   )}
                </div>
              </div>
            </div>

            {/* Quality Trend sparkline */}
            {showHUD && !isHudCollapsed && qualityHistory.length > 0 && (
              <div className="absolute bottom-32 right-4 bg-black/60 backdrop-blur-md p-2.5 rounded-xl border border-border w-44">
                <div className="flex items-center justify-between mb-1 text-[7px] font-bold text-muted-foreground uppercase tracking-widest">
                  <span>Trend</span>
                  <span>{qualityHistory.length}/10 runs</span>
                </div>
                <div className="flex items-end h-8 gap-0.5 pt-1">
                  {qualityHistory.map((q, i) => (
                    <div 
                      key={i}
                      className={cn(
                        "flex-1 rounded-sm transition-all duration-300",
                        q.overallScore > 80 ? "bg-green-700" :
                        q.overallScore > 60 ? "bg-yellow-500" : "bg-red-500"
                      )}
                      style={{ height: `${q.overallScore}%` }}
                    />
                  ))}
                </div>
              </div>
            )}

            {/* Capture Button */}
            <button 
              onClick={capture} 
              disabled={isProcessing} 
              data-testid="samcam-shutter"
              className="absolute bottom-8 left-1/2 -translate-x-1/2 w-20 h-20 bg-white rounded-full border-8 border-border active:scale-90 shadow-[0_0_50px_rgba(255,255,255,0.2)] flex items-center justify-center transition-all disabled:opacity-50"
            >
              {isProcessing ? <Loader2 className="w-10 h-10 text-zinc-900 animate-spin" /> : <div className="w-8 h-8 rounded-full bg-card" />}
            </button>
          </>
        )}
      </div>

      {/* ─── Review & Edit Panel ───────────────────────────────── */}
      {boothStep !== 'CAPTURE' && (
        <div ref={reviewPanelRef} className="flex-1 min-h-0 bg-background overflow-y-auto">
          {/* Camera expand button when collapsed */}
          {cameraCollapsed && (
            <button 
              onClick={() => setCameraCollapsed(false)}
              className="w-full py-2 bg-card border-b border-border flex items-center justify-center gap-2 text-[10px] font-black uppercase tracking-widest text-muted-foreground hover:bg-muted transition"
            >
              <Camera className="w-3.5 h-3.5" />
              Show Camera
              <ChevronDown className="w-3.5 h-3.5" />
            </button>
          )}

          {/* AI failure: say why and offer Retry */}
          {aiError && !aiScanning && (
            <div role="alert" data-testid="samcam-ai-error" className="mx-4 mt-4 p-4 bg-red-50 border border-red-200 rounded-xl flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
              <div className="flex-1">
                <p className="text-xs font-bold text-red-700">AI auto-fill didn&apos;t work</p>
                <p className="text-xs text-red-700/90 mt-0.5">{aiError}</p>
              </div>
              <Button size="sm" variant="outline" onClick={handleAiCheck} disabled={!reviewData?.frontUrl} data-testid="samcam-ai-retry" className="shrink-0 h-8">Retry</Button>
            </div>
          )}

          {/* AI Scanning Indicator */}
          {aiScanning && (
            <div className="mx-4 mt-4 p-4 bg-primary/10 border border-primary/20 rounded-xl flex items-center gap-3 animate-pulse">
              <Loader2 className="w-5 h-5 text-primary animate-spin" />
              <div>
                <p className="text-[10px] font-black uppercase tracking-widest text-primary">AI Scanning Card...</p>
                <p className="text-[8px] text-muted-foreground mt-0.5">Analyzing image with Gemini for card identification</p>
              </div>
            </div>
          )}

          <div className="p-4 md:p-6 max-w-4xl mx-auto space-y-6">
            {/* ─── Image Previews ──────────────────────────────── */}
            <div>
              <h2 className="text-xs font-black uppercase tracking-widest text-muted-foreground flex items-center gap-2 mb-3">
                <Camera className="w-3.5 h-3.5" /> Captured Images
              </h2>
              <div className="grid grid-cols-2 gap-3">
                <div className="aspect-[2.5/3.5] relative bg-card rounded-xl overflow-hidden border-2 border-border">
                  {capturedFrontPreview ? (
                    <img src={capturedFrontPreview} alt="Front" className="w-full h-full object-cover" />
                  ) : reviewData?.frontUrl ? (
                    <img src={reviewData.frontUrl} alt="Front" className="w-full h-full object-cover" />
                  ) : (
                    <div className="flex items-center justify-center h-full text-zinc-600">
                      <Loader2 className="w-6 h-6 animate-spin" />
                    </div>
                  )}
                  <Badge className="absolute top-2 left-2 bg-black/80 font-black text-[8px] border-none uppercase text-white">Front</Badge>
                </div>
                <div className="aspect-[2.5/3.5] relative bg-card rounded-xl overflow-hidden border-2 border-border">
                  {capturedBackPreview ? (
                    <img src={capturedBackPreview} alt="Back" className="w-full h-full object-cover" />
                  ) : reviewData?.backUrl ? (
                    <img src={reviewData.backUrl} alt="Back" className="w-full h-full object-cover" />
                  ) : (
                    <div className="flex items-center justify-center h-full text-zinc-600">
                      <Loader2 className="w-6 h-6 animate-spin" />
                    </div>
                  )}
                  <Badge className="absolute top-2 left-2 bg-black/80 font-black text-[8px] border-none uppercase text-white">Back</Badge>
                </div>
              </div>
            </div>

            {/* ─── Metadata Form ───────────────────────────────── */}
            {reviewData && (
              <div>
                <h2 className="text-xs font-black uppercase tracking-widest text-muted-foreground flex items-center justify-between w-full mb-3">
                  <div className="flex items-center gap-2">
                    <BadgeCheck className="w-3.5 h-3.5" /> Card Details
                  </div>
                  <Button 
                    size="sm" 
                    variant="outline" 
                    onClick={handleAiCheck} 
                    disabled={aiScanning || !reviewData.frontUrl}
                    className="h-7 text-[10px] font-black uppercase bg-primary/10 text-primary border-primary/20 hover:bg-primary/20"
                  >
                    {aiScanning ? <Loader2 className="w-3 h-3 animate-spin mr-1" /> : <Gem className="w-3 h-3 mr-1" />}
                    AI Check
                  </Button>
                </h2>

                <Card className="bg-card border-border text-foreground shadow-none">
                  <CardContent className="pt-6">
                    <div className="space-y-4">
                      {/* ID Source indicator */}
                      <div className="flex items-center justify-between p-3 bg-background rounded-lg border border-border">
                        <div>
                          <p className="text-[8px] font-black text-muted-foreground uppercase tracking-widest">ID Source</p>
                          <p className="text-[10px] font-black uppercase text-primary flex items-center gap-1">
                            <Gem className="w-3 h-3 text-primary" /> {reviewData.identificationSource} 
                          </p>
                        </div>
                        {reviewData.identificationConfidence > 0 && (
                          <div className="text-right">
                            <p className="text-[8px] font-black text-muted-foreground uppercase tracking-widest">Confidence</p>
                            <Badge variant="outline" className={cn("text-[9px] font-black uppercase border-none", reviewData.identificationConfidence > 0.9 ? "text-green-700 bg-green-950/20" : "text-yellow-700 bg-yellow-950/20")}>
                              {Math.round(reviewData.identificationConfidence * 100)}% Match
                            </Badge>
                          </div>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-1.5 col-span-2">
                          <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Card / Player Name</Label>
                          <Input 
                            value={reviewData.cardName} 
                            onChange={e => setReviewData({...reviewData, cardName: e.target.value})}
                            className="font-bold bg-background border-border text-foreground focus:ring-primary" 
                            placeholder="e.g. Charizard, LeBron James"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Set Name</Label>
                          <Input 
                            value={reviewData.setName} 
                            onChange={e => setReviewData({...reviewData, setName: e.target.value})}
                            className="font-medium bg-background border-border text-foreground focus:ring-primary" 
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Card # / Number</Label>
                          <Input 
                            value={reviewData.cardNumber} 
                            onChange={e => setReviewData({...reviewData, cardNumber: e.target.value})}
                            className="font-medium bg-background border-border text-foreground focus:ring-primary" 
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Category / Sport</Label>
                          <Select value={reviewData.sport} onValueChange={val => setReviewData({...reviewData, sport: val})}>
                            <SelectTrigger className="font-bold bg-background border-border text-foreground">
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent className="bg-card border-border text-foreground">
                              <SelectItem value="Pokemon">Pokemon</SelectItem>
                              <SelectItem value="NBA">NBA</SelectItem>
                              <SelectItem value="NFL">NFL</SelectItem>
                              <SelectItem value="MLB">MLB</SelectItem>
                              <SelectItem value="Soccer">Soccer</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                        <div className="space-y-1.5">
                          <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Year</Label>
                          <Input 
                            type="number" 
                            value={reviewData.year || ''} 
                            onChange={e => setReviewData({...reviewData, year: parseInt(e.target.value) || undefined})}
                            className="font-medium bg-background border-border text-foreground focus:ring-primary" 
                          />
                        </div>
                        {reviewData.sport === "Pokemon" && (
                          <>
                            <div className="space-y-1.5">
                              <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Pokemon Code</Label>
                              <Input 
                                value={reviewData.pokemonCode} 
                                onChange={e => setReviewData({...reviewData, pokemonCode: e.target.value})}
                                className="font-medium bg-background border-border text-foreground focus:ring-primary" 
                                placeholder="e.g. SV4a, 150/150"
                              />
                            </div>
                            <div className="space-y-1.5">
                              <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Rarity / Stars</Label>
                              <Input 
                                value={reviewData.rarity} 
                                onChange={e => setReviewData({...reviewData, rarity: e.target.value})}
                                className="font-medium bg-background border-border text-foreground focus:ring-primary" 
                                placeholder="e.g. Rare, Secret Rare, **"
                              />
                            </div>
                          </>
                        )}
                        
                        <div className="flex items-center justify-between p-3 bg-background rounded-lg border border-border col-span-2">
                          <div className="space-y-0.5">
                            <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">Rare Designation</Label>
                            <p className="text-[8px] text-muted-foreground uppercase">Mark if this card is considered rare or a collector item</p>
                          </div>
                          <input 
                            type="checkbox" 
                            checked={reviewData.isRare}
                            onChange={e => setReviewData({...reviewData, isRare: e.target.checked})}
                            className="w-4 h-4 accent-primary rounded border-border bg-background focus:ring-primary"
                          />
                        </div>

                        <div className="space-y-1.5 col-span-2">
                          <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">AI Listing Description</Label>
                          <textarea
                            value={reviewData.description}
                            onChange={e => setReviewData({...reviewData, description: e.target.value})}
                            placeholder="Gemini is analyzing the card..."
                            className="w-full min-h-[70px] rounded-lg border border-border bg-background p-2 text-xs font-semibold focus:outline-none focus:ring-1 focus:ring-primary focus:border-primary resize-none text-foreground placeholder-zinc-600"
                          />
                        </div>
                      </div>

                      {/* Condition & Price */}
                      <div className="pt-4 border-t border-border">
                        <div className="grid grid-cols-2 gap-4">
                          <div className="space-y-1.5">
                            <Label className="text-[10px] font-black uppercase tracking-widest text-primary">Condition Estimate</Label>
                            <Select value={reviewData.condition} onValueChange={val => setReviewData({...reviewData, condition: val})}>
                              <SelectTrigger className="border-primary/20 bg-background text-foreground font-black uppercase text-[10px]">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent className="bg-card border-border text-foreground">
                                <SelectItem value="Mint">Gem Mint (10)</SelectItem>
                                <SelectItem value="Near Mint">Near Mint (NM)</SelectItem>
                                <SelectItem value="Lightly Played">Lightly Played (LP)</SelectItem>
                                <SelectItem value="Moderately Played">Mod. Played (MP)</SelectItem>
                                <SelectItem value="Damaged">Damaged (DMG)</SelectItem>
                              </SelectContent>
                            </Select>
                          </div>
                          <div className="space-y-1.5">
                            <Label className="text-[10px] font-black uppercase tracking-widest text-primary">Est. Market Price ($)</Label>
                            <Input 
                              type="number" 
                              value={reviewData.price || ''} 
                              onChange={e => setReviewData({...reviewData, price: parseFloat(e.target.value) || undefined})}
                              className="font-black border-primary/20 bg-background text-foreground focus:ring-primary" 
                            />
                          </div>
                        </div>
                      </div>

                      {/* Action Buttons */}
                      <div className="pt-6 space-y-3">
                        {destCollection && (
                          <Button
                            className="w-full bg-primary text-primary-foreground hover:bg-primary/90 font-black uppercase tracking-wider py-6 text-sm"
                            onClick={handleSaveToCollection}
                            disabled={saving || aiScanning}
                            data-testid="samcam-save-collection"
                          >
                            {saving ? <Loader2 className="w-5 h-5 animate-spin mr-2" /> : <Save className="w-5 h-5 mr-2" />}
                            Save to My Collection
                          </Button>
                        )}
                        <Button 
                          variant={destCollection ? "outline" : "default"}
                          className={destCollection ? "w-full border-border text-foreground/80 hover:bg-muted font-black uppercase tracking-wider py-5 text-xs" : "w-full bg-primary text-primary-foreground hover:bg-primary/90 font-black uppercase tracking-wider py-6 text-sm"}
                          onClick={handleSubmitToBench}
                          disabled={saving || aiScanning}
                        >
                          {saving ? <Loader2 className="w-5 h-5 animate-spin mr-2" /> : <Send className="w-5 h-5 mr-2" />}
                          Submit to Bench
                        </Button>
                        {!destCollection && (
                          <Button
                            variant="outline"
                            className="w-full border-border text-foreground/80 hover:bg-muted font-black uppercase tracking-wider py-5 text-xs"
                            onClick={handleSaveToCollection}
                            disabled={saving || aiScanning}
                            data-testid="samcam-save-collection"
                          >
                            <Save className="w-4 h-4 mr-2" />
                            Save to My Collection instead
                          </Button>
                        )}

                        <Button 
                          variant="outline"
                          className="w-full border-border text-foreground/80 hover:bg-muted font-black uppercase tracking-wider py-5 text-xs"
                          onClick={handleSkipAndQueue}
                          disabled={saving}
                        >
                          <SkipForward className="w-4 h-4 mr-2" />
                          Skip — Add to Review Queue
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              </div>
            )}
          </div>
        </div>
      )}

      <SettingsSheet 
        isOpen={settingsOpen}
        setIsOpen={setSettingsOpen}
        errorLog={errorLog}
        selectedDevice={selectedDevice}
        setSelectedDevice={setSelectedDevice}
        showHUD={showHUD}
        setShowHUD={setShowHUD}
        hudPosition={hudPosition}
        setHudPosition={setHudPosition}
      />
    </div>
  );
}
