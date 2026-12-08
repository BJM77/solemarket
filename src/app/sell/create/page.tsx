'use client';

import { getCurrentUserIdToken } from '@/lib/firebase/auth';
import Image from 'next/image';

import { useState, useEffect, useCallback, useMemo, Suspense, useRef } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import * as z from 'zod';
import { useToast } from "@/hooks/use-toast";
import { handleStaleDeploy } from "@/lib/stale-deploy";
import { useFirebase, useUser, useDoc, useMemoFirebase } from '@/firebase';
import { uploadImages } from '@/lib/firebase/storage';
import { BeforeUnload } from '@/hooks/use-before-unload';
import { suggestListingDetails } from '@/ai/flows/suggest-listing-details';
import { getDraftListing, saveDraftListing, publishListing } from '@/app/actions/seller/sell';
import { doc } from 'firebase/firestore';
import { withRetry } from '@/ai/utils/retry';
import { MARKETPLACE_CATEGORIES } from '@/config/categories';
import { resizeAndCompressImage, processListingImages } from "@/lib/utils/image";
import { saveListingImagesCache, getListingImagesCache, clearListingImagesCache } from '@/lib/indexeddb';

import { Button } from '@/components/ui/button';
import { Form } from '@/components/ui/form';
import { ChevronLeft, ChevronRight, Eye, Loader2, Sparkles, CheckCircle2, Send, Package, ImagePlus, ShieldCheck } from 'lucide-react';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from '@/components/ui/dialog';
import { ListingTypeStep } from '@/components/sell/wizard/ListingTypeStep';
import { isCoinListing } from '@/lib/coin-listings';
import { isTcgListing } from '@/lib/tcg-listings';
import { isCardCategory, isCoinCategory } from '@/lib/constants/marketplace';
import { missingCardBasics } from '@/lib/sell/card-listing-text';
import { isTcgRedirectValue } from '@/lib/storefront-routing';
import { isTcgSellRequest } from '@/lib/pokemon/listing-form';
import { ImageUploadStep } from '@/components/sell/wizard/ImageUploadStep';
import { focalCssPosition, normalizeFocalPoint, type ImageFocalPoint } from '@/lib/images/focal-point';
import {
  addPhotos,
  cropPhoto,
  draftPhotoFields,
  listingPhotoFields,
  localFiles,
  movePhoto,
  photoFormValues,
  photoFromFile,
  removePhoto,
  restoreDraftPhotos,
  revokePhotoPreview,
  rotatePhoto,
  setPhotoFocal,
  type ListingPhoto,
} from '@/lib/images/listing-photos';
import { DetailsStep } from '@/components/sell/wizard/DetailsStep';
import { PricingAndDeliveryStep } from '@/components/sell/wizard/PricingAndDeliveryStep';

const formSchema = z.object({
  title: z.string().min(1, 'Title is required'),
  description: z.string().optional(),
  price: z.coerce.number().min(0, 'Price must be 0 or more'), // > 0 enforced below unless reverse bidding
  category: z.string().min(1, 'Category is required'),
  subCategory: z.string().optional(),
  condition: z.string().min(1, 'Condition is required'),
  quantity: z.coerce.number().min(1, 'Quantity must be at least 1'),
  isReverseBidding: z.boolean().default(false),
  isNegotiable: z.boolean().default(false),
  autoRepricingEnabled: z.boolean().default(false),
  isVault: z.boolean().default(false),
  allowLocalPickup: z.boolean().default(true),
  imageFiles: z.array(z.any()).default([]),
  // Benched Specs
  brand: z.string().optional(),
  model: z.string().optional(),
  size: z.string().optional(),
  styleCode: z.string().optional(),
  colorway: z.string().optional(),
  color: z.string().optional(),
  year: z.coerce.number().optional(),
  material: z.string().optional(),
  hasOtherBrand: z.boolean().default(false),
  // Graded & Cards specs
  gradingCompany: z.string().optional(),
  grade: z.string().optional(),
  certNumber: z.string().optional(),
  cardNumber: z.string().optional(),
  player: z.string().optional(),
  parallel: z.string().optional(),
  // Multibuy
  multibuyEnabled: z.boolean().default(false),
  multiCardTier: z.string().nullable().optional(),
  multibuyTiers: z.array(z.object({
    minQuantity: z.coerce.number().min(2),
    discountPercent: z.coerce.number().min(1).max(90),
  })).optional(),
  acceptsPayId: z.boolean().default(false),
  // Gamified Dutch Auction
  isDutchAuction: z.boolean().default(false),
  dutchAuctionDropAmount: z.coerce.number().optional(),
  dutchAuctionIntervalHours: z.coerce.number().optional(),
  dutchAuctionFloorPrice: z.coerce.number().optional(),
  dutchAuctionStartTime: z.any().optional(),
  imageAltTexts: z.array(z.string()).optional(),
  seoDescription: z.string().optional(),
}).refine((d) => d.isReverseBidding || d.price > 0, {
  message: 'Price must be more than $0',
  path: ['price'],
}).superRefine((d, ctx) => {
  // Sports cards need a year and set so the title and listing page can say which card it is.
  if (!isCardCategory(d.category) || isCoinCategory(d.category)) return;
  for (const field of missingCardBasics(d)) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: [field],
      message: field === 'year' ? 'Year is required for cards' : 'Manufacturer / set is required for cards',
    });
  }
});

type ListingFormValues = z.infer<typeof formSchema>;

const STEPS = ['Type', 'Item Description', 'Pricing'];

// Main component that uses searchParams
function CreateListingForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const editId = searchParams.get('edit');

  const [currentStep, setCurrentStep] = useState(0);
  const [selectedType, setSelectedType] = useState<'sneakers' | 'collector-cards' | 'coins' | null>(null);

  const { toast } = useToast();
  const { user } = useUser();
  const { firestore } = useFirebase();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);
  const [isLoadingDraft, setIsLoadingDraft] = useState(false);
  // One array of photo objects (file/URL, preview, AI copy, pin) so they can't drift apart.
  const [photos, setPhotosState] = useState<ListingPhoto[]>([]);
  const photosRef = useRef<ListingPhoto[]>([]);
  const [suggestedFields, setSuggestedFields] = useState<string[]>([]);
  const [analysisStage, setAnalysisStage] = useState<string>('');

  // UX Optimizations: Track undo history snapshots and active backfilling fields
  const [formHistory, setFormHistory] = useState<ListingFormValues[]>([]);
  const [analyzingFields, setAnalyzingFields] = useState<Record<string, boolean>>({});
  
  const [pendingAlternatives, setPendingAlternatives] = useState<any[]>([]);
  const [showAlternativesModal, setShowAlternativesModal] = useState(false);
  const [pendingAiData, setPendingAiData] = useState<any>(null);
  const [previousTitle, setPreviousTitle] = useState<string>('');
  const [showRetryModal, setShowRetryModal] = useState(false);
  const [retryHint, setRetryHint] = useState('');

  const optionsRef = useMemoFirebase(() => firestore ? doc(firestore, 'settings', 'marketplace_options') : null, [firestore]);
  const { data: marketplaceOptions } = useDoc<any>(optionsRef);

  // Derive subcategories from config and database
  const SUB_CATEGORIES: Record<string, string[]> = useMemo(() => {
    const map: Record<string, string[]> = {};
    
    // 1. Load from static config
    MARKETPLACE_CATEGORIES.forEach(cat => {
      map[cat.name] = cat.subcategories?.map(sub => sub.name) || [];
    });

    // 2. Merge from dynamic database options
    if (marketplaceOptions?.subCategories) {
      Object.entries(marketplaceOptions.subCategories).forEach(([catName, subs]) => {
        const existing = map[catName] || [];
        const dynamicSubs = subs as string[];
        map[catName] = Array.from(new Set([...existing, ...dynamicSubs]));
      });
    }
    
    return map;
  }, [marketplaceOptions]);

  const CONDITION_OPTIONS: string[] = marketplaceOptions?.conditions || ['New', 'Used', 'Mint', 'Near Mint', 'Excellent', 'Good', 'Fair'];

  const form = useForm<ListingFormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      title: '',
      description: '',
      price: 0,
      category: '',
      subCategory: '',
      condition: 'Used',
      quantity: 1,
      isReverseBidding: false,
      isNegotiable: true,
      autoRepricingEnabled: false,
      isVault: false,
      allowLocalPickup: true,
      imageFiles: [],
      brand: '',
      model: '',
      size: '',
      styleCode: '',
      colorway: '',
      color: '',
      year: '' as any,
      material: '',
      hasOtherBrand: false,
      gradingCompany: '',
      grade: '',
      certNumber: '',
      cardNumber: '',
      player: '',
      parallel: '',
      multibuyEnabled: false,
      multibuyTiers: [],
      acceptsPayId: true,
      isDutchAuction: false,
      dutchAuctionDropAmount: 5,
      dutchAuctionIntervalHours: 24,
      dutchAuctionFloorPrice: 0,
      imageAltTexts: [],
      seoDescription: '',
    },
  });

  const isTradingCard = form.watch('category') === 'Collector Cards';

  /** Update the photo list and keep the form's imageFiles field (used for validation) in step. */
  const updatePhotos = useCallback((update: (prev: ListingPhoto[]) => ListingPhoto[]) => {
    const next = update(photosRef.current);
    if (next === photosRef.current) return;
    photosRef.current = next;
    setPhotosState(next);
    form.setValue('imageFiles', photoFormValues(next), { shouldValidate: true });
  }, [form]);

  const imageFiles = form.watch('imageFiles');
  const formValues = form.watch();

  const initializedDraftIdRef = useRef<string | null>(null);

  // Cache local image files to IndexedDB whenever they change
  useEffect(() => {
    if (!editId) return;
    saveListingImagesCache(editId, localFiles(photos) as File[]);
  }, [photos, editId]);

  // Background Autosave
  useEffect(() => {
    if (!user || currentStep === 0 || isSubmitting) return;

    const autosaveTimer = setTimeout(async () => {
      const { imageFiles, ...rest } = form.getValues();

      // Sanitize data: remove undefined values and ensure serializability
      const sanitizedDraft: any = JSON.parse(JSON.stringify({
        ...rest,
        status: 'draft',
      }));

      // Only photos already uploaded are autosaved, each with its own pin.
      const photoFields = draftPhotoFields(photosRef.current);
      if (photoFields) Object.assign(sanitizedDraft, photoFields);

      const draftData = sanitizedDraft;

      try {
        const draftId = await saveDraftListing((await getCurrentUserIdToken()) ?? '', draftData, editId || undefined);
        if (draftId && draftId !== editId) {
          initializedDraftIdRef.current = draftId;
          router.replace(`/sell/create?edit=${draftId}`, { scroll: false });
        }
      } catch (e) {
        console.warn("Autosave failed", e);
      }
    }, 5000);

    return () => clearTimeout(autosaveTimer);
  }, [formValues, user, currentStep, photos, editId, isSubmitting, form, router]);

  // Pokémon and other TCG cards are listed in the Benched Pokémon form (/pokemon/sell),
  // e.g. old links like /sell/create?subCategory=Pokémon&storefront=pokemon.
  const sendToPokemonForm = !editId && isTcgSellRequest(searchParams);
  useEffect(() => {
    if (sendToPokemonForm) router.replace('/pokemon/sell');
  }, [sendToPokemonForm, router]);

  // Initialize from persistence/URL
  useEffect(() => {
    if (sendToPokemonForm) return;
    // 1. Check URL for pre-fill data (from Scanner)
    const title = searchParams.get('title');
    if (title && !editId) {
      form.reset({
        title: title || '',
        category: searchParams.get('category') || 'Sneakers',
        brand: searchParams.get('brand') || '',
        model: searchParams.get('model') || '',
        styleCode: searchParams.get('styleCode') || '',
        colorway: searchParams.get('colorway') || '',
        size: searchParams.get('size') || '',
        condition: searchParams.get('condition') || 'Used',
        description: searchParams.get('description') || '',
        price: 0,
        quantity: 1,
        imageFiles: [],
        acceptsPayId: true,
      });
      setSelectedType('sneakers');
      setCurrentStep(1);
      return;
    }

    // Prevent re-initialization if already loaded
    if (editId && initializedDraftIdRef.current === editId) {
      return;
    }

    // 2. Load draft if editId exists
    if (!user || !editId) {
      const storedType = localStorage.getItem('preferredListingType') as 'sneakers' | 'collector-cards' | 'coins' | null;
      // Coins aren't listed on benched.au any more; don't reopen an old coin preference.
      if (storedType && storedType !== 'coins') {
        setSelectedType(storedType);
        form.setValue('category', storedType === 'sneakers' ? 'Sneakers' : 'Collector Cards', { shouldValidate: true });
      }
      return;
    }

    const loadDraft = async () => {
      setIsLoadingDraft(true);
      try {
        const data = await getDraftListing(editId, (await getCurrentUserIdToken()) ?? '');
        if (data) {
          initializedDraftIdRef.current = editId;
          
          form.reset({
            ...data,
            imageFiles: data.imageUrls || [],
            price: Number(data.price),
            quantity: Number(data.quantity),
            year: data.year ? Number(data.year) : undefined,
          });

          // Recover local image files from IndexedDB cache if available
          const cachedFiles = (await getListingImagesCache(editId)) || [];
          // Restore small base64 copies for AI (800px, like fresh uploads) so the
          // server action payload stays well under React's 1M-char limit.
          const cached = await Promise.all(cachedFiles.map(async (file) => ({
            file,
            preview: URL.createObjectURL(file),
            base64: await resizeAndCompressImage(file, 800, 0.6),
          })));
          updatePhotos(() => restoreDraftPhotos(data.imageUrls, data.imageFocalPoints, cached));

          // Infer type
          if (data.category === 'Sneakers') setSelectedType('sneakers');
          else if (isTcgListing(data)) {
            // Pokémon and other TCG listings are edited in the Benched Pokémon sell form.
            router.replace(`/pokemon/sell?edit=${encodeURIComponent(editId)}`);
            return;
          }
          else if (isCoinListing(data)) {
            // Coin and bullion listings are edited in the Benched Coins sell form.
            router.replace(`/coins/sell?edit=${encodeURIComponent(editId)}`);
            return;
          }
          else if (data.category === 'Collector Cards') setSelectedType('collector-cards');

          setCurrentStep(1);
        }
      } catch (e) {
        console.error(e);
        toast({ title: "Error loading draft", variant: "destructive" });
      } finally {
        setIsLoadingDraft(false);
      }
    };
    loadDraft();
  }, [editId, user, form, toast, searchParams, router, updatePhotos, sendToPokemonForm]);

  // Restores the snapshot of form values prior to the last AI overwrite
  const undoLastAIAction = useCallback(() => {
    if (formHistory.length === 0) return;
    const previousSnapshot = formHistory[formHistory.length - 1];
    setFormHistory(prev => prev.slice(0, -1));

    Object.entries(previousSnapshot).forEach(([key, value]) => {
      // AI never changes photos; the snapshot can't hold File objects anyway.
      if (key === 'imageFiles') return;
      form.setValue(key as any, value);
    });

    setTimeout(() => {
      form.trigger();
      toast({ title: '✨ AI Magic Un-done!', description: 'Your previous form entries have been restored.' });
    }, 100);
  }, [formHistory, form, toast]);

  // Handle Type Selection
  const handleTypeSelect = (type: 'sneakers' | 'collector-cards' | 'coins') => {
    setSelectedType(type);
    localStorage.setItem('preferredListingType', type);
    form.setValue('category', type === 'sneakers' ? 'Sneakers' : type === 'coins' ? 'Coins' : 'Collector Cards');
    setCurrentStep(1);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleRotateImage = (index: number) => {
    const photo = photosRef.current[index];
    if (!photo) return;
    const photoId = photo.id;

    const img = new window.Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.height;
      canvas.height = img.width;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate(90 * Math.PI / 180);
      ctx.drawImage(img, -img.width / 2, -img.height / 2);

      canvas.toBlob((blob) => {
        if (blob) {
          const name = photo.file instanceof File && photo.file.name ? photo.file.name : `rotated_${Date.now()}.jpg`;
          const rotatedFile = new File([blob], name, { type: 'image/jpeg' });
          const newUrl = URL.createObjectURL(rotatedFile);

          const canvasAI = document.createElement('canvas');
          const aiMaxWidth = 800;
          let wAI = canvas.width;
          let hAI = canvas.height;
          if (wAI > aiMaxWidth || hAI > aiMaxWidth) {
            if (wAI > hAI) {
              hAI = (aiMaxWidth / wAI) * hAI;
              wAI = aiMaxWidth;
            } else {
              wAI = (aiMaxWidth / hAI) * wAI;
              hAI = aiMaxWidth;
            }
          }
          canvasAI.width = wAI;
          canvasAI.height = hAI;
          const ctxAI = canvasAI.getContext('2d');
          ctxAI?.drawImage(canvas, 0, 0, wAI, hAI);
          const base64ForAI = canvasAI.toDataURL('image/jpeg', 0.6);

          // Find the photo again by id: the seller may have moved or removed photos meanwhile.
          const at = photosRef.current.findIndex((p) => p.id === photoId);
          if (at < 0) { URL.revokeObjectURL(newUrl); return; }
          revokePhotoPreview(photosRef.current[at]);
          // The pin turns with the photo so it stays on the same spot.
          updatePhotos((prev) => rotatePhoto(prev, at, { file: rotatedFile, preview: newUrl, base64: base64ForAI }));

          toast({ title: 'Image rotated 90°', duration: 1500 });
        }
      }, 'image/jpeg', 0.8);
    };
    img.crossOrigin = 'anonymous';
    img.src = photo.preview;
  };

  // Swap a photo for a cropped copy (same pipeline as fresh uploads).
  const handleReplaceImage = async (index: number, cropped: File) => {
    const photoId = photosRef.current[index]?.id;
    if (!photoId) return;
    try {
      const [result] = await processListingImages([cropped]);
      const at = photosRef.current.findIndex((p) => p.id === photoId);
      if (at < 0) return;
      revokePhotoPreview(photosRef.current[at]);
      // The old pin no longer matches the cropped photo; let the seller set it again.
      updatePhotos((prev) => cropPhoto(prev, at, { file: result.file, preview: result.previewUrl, base64: result.base64ForAI }));
      toast({ title: 'Photo cropped', duration: 1500 });
    } catch (error) {
      console.error('Crop failed:', error);
      toast({ title: 'Could not crop that photo.', variant: 'destructive' });
    }
  };

  const handleImagesChange = (newFiles: File[], newPreviews: string[], base64s?: string[]) => {
    updatePhotos((prev) => addPhotos(prev, newFiles.map((file, i) => photoFromFile(file, newPreviews[i], base64s?.[i]))));

    // PROACTIVE AI: Trigger analysis if we have enough images and fields are empty
    if (photosRef.current.length >= 2 && !form.getValues('title')) {
      handleAutoFill();
    }
  };

  const removeImage = (index: number) => {
    const { photos: next, removed } = removePhoto(photosRef.current, index);
    updatePhotos(() => next);
    revokePhotoPreview(removed);
  };

  const handleMoveImage = (from: number, to: number) => updatePhotos((prev) => movePhoto(prev, from, to));

  const handleFocalChange = (index: number, point: ImageFocalPoint | null) => updatePhotos((prev) => setPhotoFocal(prev, index, point));

  const handleAutoFill = async (searchHint?: string) => {
    const currentFiles = form.getValues('imageFiles');
    if (!currentFiles.length || !user || isAnalyzing) return;
    setIsAnalyzing(true);

    // Save snapshot for Undo recovery
    const currentFormValues = form.getValues();
    const snapshot = JSON.parse(JSON.stringify({
      ...currentFormValues,
      imageFiles: currentFormValues.imageFiles
    }));
    setFormHistory(prev => [...prev, snapshot]);

    // Track fields as analyzing to show shimmer skeletons (Optimistic UI backfill)
    const aiFields = ['title', 'description', 'brand', 'model', 'condition', 'price', 'year', 'size', 'styleCode', 'colorway', 'gradingCompany', 'grade', 'certNumber', 'cardNumber'];
    const fieldMap: Record<string, boolean> = {};
    aiFields.forEach(f => {
      if (!currentFormFormValueIsEmpty((currentFormValues as any)[f]) && !searchHint) {
        // Do not highlight already-completed fields to avoid UI flashing unless retrying
      } else {
        fieldMap[f] = true;
      }
    });
    setAnalyzingFields(fieldMap);

    try {
      setAnalysisStage('Optimizing photos...');
      
      // Load pre-compressed base64 data URIs from cache, falling back to on-the-fly compression if missing
      const photosToProcess = photosRef.current.slice(0, 3);
      const aiPhotoPayload: string[] = [];

      for (const photo of photosToProcess) {
        if (photo.url) {
          aiPhotoPayload.push(photo.url);
        } else if (photo.base64) {
          aiPhotoPayload.push(photo.base64);
        } else if (photo.file) {
          const base64 = await resizeAndCompressImage(photo.file, 800, 0.6);
          aiPhotoPayload.push(base64);
          updatePhotos((prev) => prev.map((p) => (p.id === photo.id ? { ...p, base64 } : p)));
        }
      }

      if (aiPhotoPayload.length === 0) return;
      const idToken = await user.getIdToken();

      const suggestionsResponse = await withRetry(
        async () => {
          setAnalysisStage(searchHint ? 'Consulting AI with refined hint...' : 'Analyzing item details...');
          
          let titlePayload = searchHint || '';
          if (previousTitle) {
            titlePayload = `${titlePayload} (Note: Avoid matching as "${previousTitle}" as it is incorrect. Look for other variants or parallels.)`.trim();
          }

          return await suggestListingDetails({
            photoDataUris: aiPhotoPayload,
            title: titlePayload || form.getValues('title') || undefined,
            category: form.getValues('category'),
            idToken
          });
        },
        {
          maxRetries: 3,
          onRetry: (_err: any, attemptNum: number) => {
            setIsRetrying(true);
            setAnalysisStage(`High Demand... Retrying (Attempt ${attemptNum})`);
          }
        }
      );

      setIsRetrying(false);

      if (suggestionsResponse.error) {
        throw new Error(suggestionsResponse.error);
      }

      setAnalysisStage('Mapping suggestions...');
      const suggestions = suggestionsResponse.data;
      if (suggestions) {
        // If there are alternatives, open alternatives modal
        if (suggestions.alternatives && suggestions.alternatives.length > 0) {
            setPendingAlternatives([{...suggestions, isPrimary: true}, ...suggestions.alternatives]);
            setPendingAiData({
                baseSuggestions: suggestions,
                fieldMap,
                detectedCategory: suggestions.category || form.getValues('category') || 'Sneakers',
                isCard: (suggestions.category || '').toLowerCase().includes('card') || form.getValues('category') === 'Collector Cards'
            });
            setShowAlternativesModal(true);
            return;
        }

        const newSuggestedFields = suggestions.suggestedFields || [];
        setSuggestedFields(prev => [...new Set([...prev, ...newSuggestedFields])]);

        const detectedCategory = suggestions.category || form.getValues('category') || 'Sneakers';
        const norm = detectedCategory.toLowerCase();
        let finalType: 'sneakers' | 'collector-cards' | 'coins' | null = null;
        if (isTcgRedirectValue(suggestions.subCategory) || isTcgRedirectValue(suggestions.category)) {
          // Benched is for basketball cards and sneakers; TCG cards go to Benched Pokémon.
          notifyTcgElsewhere();
          return;
        } else if (norm.includes('card')) {
          finalType = 'collector-cards';
        } else if (norm.includes('coin')) {
          // Benched is for basketball cards and sneakers; coins aren't accepted.
          notifyCoinsNotAccepted();
          return;
        } else if (norm.includes('sneaker') || norm.includes('shoe')) {
          finalType = 'sneakers';
        }

        if (finalType) {
          setSelectedType(finalType);
          localStorage.setItem('preferredListingType', finalType);
        } else {
          setSelectedType(null);
        }

        const isCard = finalType === 'collector-cards' || norm.includes('card');

        applyAiDataToForm(suggestions, fieldMap, detectedCategory, isCard);
      }
    } catch (error: any) {
      console.error("Auto-fill error detailed:", error);
      const isHighDemand = error.message?.includes('503') || error.message?.toLowerCase().includes('demand') || error.message?.toLowerCase().includes('busy');
      
      toast({
        title: isHighDemand ? "AI High Demand" : "Auto-fill stalled",
        description: isHighDemand 
            ? "The AI service is very busy. Please try again in 30 seconds." 
            : "AI analysis failed. You can still fill details manually.",
        variant: "destructive"
      });
    } finally {
      setIsAnalyzing(false);
      setIsRetrying(false);
      setAnalysisStage('');
      setAnalyzingFields({});
    }
  };

  const notifyCoinsNotAccepted = () => {
    setSelectedType(null);
    setCurrentStep(0);
    toast({
      title: "List coins on Benched Coins",
      description: "Benched is for basketball cards and sneakers. Coins and bullion are listed on Benched Coins: taking you there now.",
    });
    router.push('/coins/sell');
  };

  const notifyTcgElsewhere = () => {
    setSelectedType(null);
    setCurrentStep(0);
    toast({
      title: "List Pokémon cards on Benched Pokémon",
      description: "Pokémon and other trading card game cards are listed on Benched Pokémon: taking you there now.",
    });
    router.push('/pokemon/sell');
  };

  const applyAiDataToForm = (suggestions: any, fieldMap: Record<string, boolean>, detectedCategory: string, isCard: boolean) => {
    if (suggestions.title) {
      setPreviousTitle(suggestions.title);
    }
    
    Object.entries(suggestions).forEach(([key, value]) => {
      if (value && key !== 'suggestedFields' && key !== 'alternatives') {
        const currentVal = form.getValues(key as any);
        const isFieldPending = fieldMap[key] || currentValFormValueIsEmpty(currentVal);

        if (isFieldPending) {
          let finalValue = value;
          if (isCard) {
            if (key === 'brand' && suggestions.model && !String(value).includes(suggestions.model)) {
              finalValue = `${value} ${suggestions.model}`;
            }
            if (key === 'manufacturer' && !suggestions.brand) {
              form.setValue('brand', value as string);
            }
          }
          form.setValue(key as any, finalValue);
        }
      }
    });

    if (isCard && suggestions.manufacturer && currentValFormValueIsEmpty(form.getValues('brand'))) {
      form.setValue('brand', suggestions.manufacturer);
    }

    if (!form.getValues('quantity')) form.setValue('quantity', 1);
    if (form.getValues('isNegotiable') === undefined) form.setValue('isNegotiable', true);

    setTimeout(() => {
      form.trigger();
      toast({
        title: '✨ AI Picture Check Complete!',
        description: `Detected ${detectedCategory}. All details filled.`,
        action: (
          <div className="flex gap-1.5 flex-shrink-0">
            <Button 
              variant="outline" 
              size="sm" 
              className="border-orange-500/30 text-orange-700 bg-orange-500/10 hover:bg-orange-500/20 h-8 rounded-lg text-xs font-semibold" 
              onClick={(e) => {
                e.preventDefault();
                setShowRetryModal(true);
              }}
            >
              Search Again
            </Button>
            <Button 
              variant="outline" 
              size="sm" 
              className="border-border text-foreground/80 bg-muted/60 hover:bg-muted h-8 rounded-lg text-xs" 
              onClick={(e) => {
                e.preventDefault();
                undoLastAIAction();
              }}
            >
              Undo
            </Button>
          </div>
        )
      });
    }, 100);
  };

  const handleStep0AutoFill = async (files: File[]) => {
    if (!files.length || !user || isAnalyzing) return;
    setIsAnalyzing(true);
    
    // Optimistic guessing: analyze filenames to immediately select category layout
    const fileNames = files.map(f => f.name.toLowerCase()).join(' ');
    let optimisticType: 'sneakers' | 'collector-cards' | 'coins' | null = null;
    if (fileNames.includes('card') || fileNames.includes('panini') || fileNames.includes('topps') || fileNames.includes('pokemon')) {
      optimisticType = 'collector-cards';
    } else if (fileNames.includes('shoe') || fileNames.includes('sneaker') || fileNames.includes('nike') || fileNames.includes('jordan') || fileNames.includes('yeezy')) {
      optimisticType = 'sneakers';
    }

    if (optimisticType) {
      setSelectedType(optimisticType);
      form.setValue('category', optimisticType === 'sneakers' ? 'Sneakers' : 'Collector Cards');
    }

    // Save snapshot of empty values for rollback
    const initialFormState = form.getValues();
    const snapshot = JSON.parse(JSON.stringify({
      ...initialFormState,
      imageFiles: initialFormState.imageFiles
    }));
    setFormHistory(prev => [...prev, snapshot]);

    // Setup analyzing skeletons for all AI target fields
    const aiFields = ['title', 'description', 'brand', 'model', 'condition', 'price', 'year', 'size', 'styleCode', 'colorway', 'gradingCompany', 'grade', 'certNumber', 'cardNumber'];
    const fieldMap: Record<string, boolean> = {};
    aiFields.forEach(f => {
      fieldMap[f] = true;
    });
    setAnalyzingFields(fieldMap);

    try {
      setAnalysisStage('Optimizing photos...');
      // 1. Process files in a single pass canvas operation
      const processedResults = await processListingImages(files);
      
      const newBase64s = processedResults.map((r: any) => r.base64ForAI as string);
      photosRef.current.forEach(revokePhotoPreview);
      updatePhotos(() => processedResults.map((r: any) => photoFromFile(r.file, r.previewUrl, r.base64ForAI)));

      // Optimistic transition: instantly advance to Step 1 while AI works in background
      setCurrentStep(1);
      window.scrollTo({ top: 0, behavior: 'smooth' });

      // 2. Perform AI classification and detail extraction
      const aiPhotoPayload = newBase64s.slice(0, 3);
      const idToken = await user.getIdToken();

      setAnalysisStage('Classifying listing type...');
      const suggestionsResponse = await withRetry(
        async () => {
          return await suggestListingDetails({
            photoDataUris: aiPhotoPayload,
            idToken
          });
        },
        {
          maxRetries: 3,
          onRetry: (_err, attemptNum) => {
            setIsRetrying(true);
            setAnalysisStage(`High Demand... Retrying (Attempt ${attemptNum})`);
          }
        }
      );

      setIsRetrying(false);

      if (suggestionsResponse.error) {
        throw new Error(suggestionsResponse.error);
      }

      setAnalysisStage('Mapping details...');
      const suggestions = suggestionsResponse.data;
      if (suggestions) {
        const newSuggestedFields = suggestions.suggestedFields || [];
        setSuggestedFields(newSuggestedFields);

        // Map final refined category and update category states
        const detectedCategory = suggestions.category || 'Sneakers';
        const norm = detectedCategory.toLowerCase();
        let finalType: 'sneakers' | 'collector-cards' | 'coins' | null = null;
        if (isTcgRedirectValue(suggestions.subCategory) || isTcgRedirectValue(suggestions.category)) {
          // Benched is for basketball cards and sneakers; TCG cards go to Benched Pokémon.
          notifyTcgElsewhere();
          return;
        } else if (norm.includes('card')) {
          finalType = 'collector-cards';
        } else if (norm.includes('coin')) {
          // Benched is for basketball cards and sneakers; coins aren't accepted.
          notifyCoinsNotAccepted();
          return;
        } else if (norm.includes('sneaker') || norm.includes('shoe')) {
          finalType = 'sneakers';
        }

        setSelectedType(finalType);
        if (finalType) {
          localStorage.setItem('preferredListingType', finalType);
          form.setValue('category', finalType === 'sneakers' ? 'Sneakers' : 'Collector Cards');
        } else {
          form.setValue('category', detectedCategory);
        }

        const isCard = finalType === 'collector-cards' || norm.includes('card');

        // Check for alternatives
        if (suggestions.alternatives && suggestions.alternatives.length > 0) {
            setPendingAlternatives([{...suggestions, isPrimary: true}, ...suggestions.alternatives]);
            setPendingAiData({
                baseSuggestions: suggestions,
                fieldMap,
                detectedCategory,
                isCard
            });
            setShowAlternativesModal(true);
            return; // Pause execution until user selects
        }

        applyAiDataToForm(suggestions, fieldMap, detectedCategory, isCard);
      }
    } catch (error: any) {
      console.error("Step 0 Auto-fill error:", error);
      toast({
        title: "AI Analysis stalled",
        description: "We couldn't classify your item. Please fill out details manually.",
        variant: "destructive"
      });
    } finally {
      setIsAnalyzing(false);
      setIsRetrying(false);
      setAnalysisStage('');
      setAnalyzingFields({});
    }
  };

  const nextStep = async () => {
    const fieldsToValidate: any[] = [];
    if (currentStep === 1) {
      if (photosRef.current.length === 0) {
        toast({
          title: "Photos Required",
          description: "Please upload at least one photo to proceed.",
          variant: "destructive"
        });
        return;
      }
      fieldsToValidate.push('title', 'category', 'condition');
      if (selectedType === 'sneakers') {
        fieldsToValidate.push('brand');
      }
      const category = form.getValues('category');
      if (isCardCategory(category) && !isCoinCategory(category)) {
        fieldsToValidate.push('year', 'brand');
      }
    } else if (currentStep === 2) {
      fieldsToValidate.push('price', 'quantity');
    }

    if (fieldsToValidate.length > 0) {
      const isValid = await form.trigger(fieldsToValidate);
      if (!isValid) {
        toast({
          title: "Missing Information",
          description: "Please check the highlighted fields.",
          variant: "destructive"
        });
        return;
      }
    }

    if (currentStep < STEPS.length - 1) {
      setCurrentStep(prev => prev + 1);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } else {
      await handleSubmit();
    }
  };

  const prevStep = () => {
    if (currentStep > 0) {
      setCurrentStep(prev => prev - 1);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const handleSubmit = async (createNew: boolean = false) => {
    setIsSubmitting(true);
    try {
      const isValid = await form.trigger();
      if (!isValid) {
        toast({ title: "Please check all fields", variant: "destructive" });
        setIsSubmitting(false);
        return;
      }
      if (!user) {
        toast({ title: "You must be logged in", variant: "destructive" });
        setIsSubmitting(false);
        return;
      }

      const values = form.getValues();
      // Snapshot now: "Publish & New" clears the form while this upload runs.
      const photosToPublish = photosRef.current;
      const newFiles = localFiles(photosToPublish);

      const performPublish = async () => {
        try {
          const uploaded = newFiles.length > 0 ? await uploadImages(newFiles, `products/${user.uid}`) : [];
          // Photos keep the order the seller arranged, each with its own pin.
          const photoFields = listingPhotoFields(photosToPublish, uploaded);

          if (!photoFields.imageUrls.length) {
            throw new Error("Upload failed. Please re-select your images.");
          }

          const { imageFiles, ...rest } = values;
          const listingData = JSON.parse(JSON.stringify({
            ...rest,
            ...photoFields,
            category: values.category || 'Sneakers',
            isVault: false,
          }));

          const draftId = await saveDraftListing((await getCurrentUserIdToken()) ?? '', listingData, editId || undefined);
          await publishListing(draftId, (await getCurrentUserIdToken()) ?? '');

          if (draftId) {
            await clearListingImagesCache(draftId);
          }

          toast({ title: "Success!", description: `Your listing "${values.title}" is now LIVE!` });

          if (!createNew) {
            // Bypass router cache to ensure images load correctly
            router.refresh();
            router.push(`/product/${draftId}`);
          }
        } catch (error: any) {
          if (handleStaleDeploy(error)) return;
          toast({ title: "Error publishing listing", description: error.message, variant: "destructive" });
        }
      };

      if (createNew) {
        toast({ title: "Publishing in background...", description: "You can start your next listing now." });
        
        // Start background upload & publish without awaiting it
        performPublish();

        // Immediately reset form to let user create a new listing
        form.reset({
          title: '',
          description: '',
          price: 0,
          category: '',
          subCategory: '',
          condition: 'Used',
          quantity: 1,
          isReverseBidding: false,
          isNegotiable: true,
          autoRepricingEnabled: false,
          isVault: false,
          allowLocalPickup: true,
          imageFiles: [],
          brand: '',
          model: '',
          size: '',
          styleCode: '',
          colorway: '',
          color: '',
          year: '' as any,
          material: '',
          hasOtherBrand: false,
          gradingCompany: '',
          grade: '',
          certNumber: '',
          cardNumber: '',
          player: '',
          parallel: '',
          multibuyEnabled: false,
          multibuyTiers: [],
          acceptsPayId: true,
        });
        // The background publish still holds its own snapshot of these photos.
        photosRef.current = [];
        setPhotosState([]);
        setSuggestedFields([]);
        setAnalyzingFields({});
        setFormHistory([]);
        setPendingAlternatives([]);
        setPendingAiData(null);
        setPreviousTitle('');
        setRetryHint('');
        setAnalysisStage('');
        setSelectedType(null); // Reset layout category choice
        setCurrentStep(0); // Return to camera selection/type selection step
        if (editId) {
          router.replace('/sell/create'); // Remove edit param from URL
        }
        setIsSubmitting(false);
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else {
        setAnalysisStage('Publishing listing live...');
        await performPublish();
        setIsSubmitting(false);
        setAnalysisStage('');
      }

    } catch (error: any) {
      if (handleStaleDeploy(error)) return;
      toast({ title: "Error starting publish", description: error.message, variant: "destructive" });
      setIsSubmitting(false);
    }
  };

  const handleSaveDraftOnly = async () => {
    if (!user) {
      toast({ title: "Must be logged in", variant: "destructive" });
      return;
    }
    setIsSubmitting(true);
    try {
      const values = form.getValues();
      const photosToSave = photosRef.current;
      const newFiles = localFiles(photosToSave);
      const uploaded = newFiles.length > 0 ? await uploadImages(newFiles, `products/${user.uid}`) : [];

      const { imageFiles, ...rest } = values;
      const listingData = JSON.parse(JSON.stringify({
        ...rest,
        ...listingPhotoFields(photosToSave, uploaded),
        category: values.category || 'Sneakers',
        isVault: false,
      }));

      const draftId = await saveDraftListing((await getCurrentUserIdToken()) ?? '', listingData, editId || undefined);

      if (draftId) {
        await clearListingImagesCache(draftId);
      }

      toast({ title: "Draft Saved!", description: "Your listing draft has been saved." });
      router.push(`/sell/dashboard`);
    } catch (error: any) {
      if (handleStaleDeploy(error)) return;
      toast({ title: "Error saving draft", description: error.message, variant: "destructive" });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleFieldChange = useCallback((field: string) => {
    setSuggestedFields(prev => prev.filter(f => f !== field));
    setAnalyzingFields(prev => {
      const next = { ...prev };
      delete next[field];
      return next;
    });
  }, []);

  if (isLoadingDraft) {
    return <div className="min-h-screen flex items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>;
  }

  if (currentStep === 0) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center px-4 pt-6 pb-28 sm:justify-center sm:py-10">
        <div className="max-w-4xl w-full">
          <ListingTypeStep 
            onSelect={handleTypeSelect} 
            selectedType={selectedType}
            onImagesSelect={handleStep0AutoFill}
            isAnalyzing={isAnalyzing}
            analysisStage={analysisStage}
          />
        </div>
      </div>
    );
  }

  return (
    <Form {...form}>
      <BeforeUnload when={form.formState.isDirty && !isSubmitting} />
      <div className="bg-background min-h-screen pb-32">
        {/* Header */}
        <div className="bg-card/80 backdrop-blur-md border-b border-border sticky top-0 z-30 shadow-sm">
          <div className="container mx-auto px-4 h-16 flex items-center justify-between">
            <div className="flex items-center gap-4">
              <Button 
                variant="ghost" 
                size="icon" 
                className="text-foreground hover:bg-muted" 
                onClick={() => {
                  setCurrentStep(0);
                  setSelectedType(null);
                }}
              >
                <ChevronLeft className="h-5 w-5" />
              </Button>
              <h1 className="text-lg font-bold text-foreground">Create Your Listing</h1>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs bg-orange-500/10 text-orange-700 border border-orange-500/20 px-3 py-1 rounded-full font-bold uppercase tracking-wider">
                {selectedType === 'sneakers' ? 'Sneakers' : selectedType === 'coins' ? 'Coins' : 'Collector Cards'}
              </span>
            </div>
          </div>
        </div>

        <main className="container mx-auto px-4 py-8 pb-32 max-w-7xl">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            
            {/* Left Column: Form Section */}
            <div className="lg:col-span-7 space-y-6">
              
              {/* Category Header Switcher */}
              <div className="bg-card p-5 rounded-2xl border border-border flex items-center justify-between shadow-lg">
                <div>
                  <h3 className="text-xs font-black text-foreground uppercase tracking-widest">Listing Category</h3>
                  <p className="text-xs text-muted-foreground mt-1">Currently listing in <span className="font-bold text-orange-700">{selectedType === 'sneakers' ? 'Sneakers' : selectedType === 'coins' ? 'Coins' : 'Collector Cards'}</span></p>
                </div>
                <Button 
                  variant="outline" 
                  size="sm" 
                  className="border-border text-foreground/80 bg-muted/60 hover:bg-muted text-xs rounded-lg font-semibold"
                  onClick={() => {
                    setCurrentStep(0);
                    setSelectedType(null);
                  }}
                >
                  Change Category
                </Button>
              </div>

              {/* 1. Photos Section */}
              <div className="space-y-4">
                <ImageUploadStep
                  photos={photos}
                  onFocalChange={handleFocalChange}
                  onImagesChange={handleImagesChange}
                  onRemoveImage={removeImage}
                  onMoveImage={handleMoveImage}
                  onRotateImage={handleRotateImage}
                  onReplaceImage={handleReplaceImage}
                  onAutoFill={() => handleAutoFill()}
                  isAnalyzing={isAnalyzing}
                  isRetrying={isRetrying}
                  analysisStage={analysisStage}
                  selectedType={selectedType || 'sneakers'}
                  onGradeComplete={(grade) => form.setValue('condition', grade)}
                  onApplySuggestions={(res) => { Object.entries(res).forEach(([k, v]) => { if (v) form.setValue(k as any, v) }); }}
                  form={form}
                />
              </div>

              {/* 2. Specs & Descriptions */}
              <div className="animate-in fade-in duration-300">
                <DetailsStep
                  form={form}
                  selectedType={selectedType || 'sneakers'}
                  subCategories={SUB_CATEGORIES}
                  conditionOptions={CONDITION_OPTIONS}
                  onAutoFill={handleAutoFill}
                  isAnalyzing={isAnalyzing}
                  analysisStage={analysisStage}
                  suggestedFields={suggestedFields}
                  onFieldChange={handleFieldChange}
                  imageFiles={imageFiles}
                  analyzingFields={analyzingFields}
                />
              </div>

              {/* 3. Pricing, Inventory & Shipping */}
              <div className="animate-in fade-in duration-400">
                <PricingAndDeliveryStep 
                  form={form} 
                  suggestedFields={suggestedFields} 
                  onFieldChange={handleFieldChange}
                  analyzingFields={analyzingFields}
                />
              </div>

              {/* Bottom Unified Action Buttons */}
              <div className="flex flex-col md:flex-row items-center gap-3 justify-center py-8 border-t border-border pt-8 mt-10">
                <Button 
                  onClick={(e) => { e.preventDefault(); handleSubmit(false); }} 
                  disabled={isSubmitting} 
                  className="w-full md:w-auto min-w-[180px] bg-gradient-to-r from-orange-500 to-purple-600 hover:from-orange-600 hover:to-purple-700 text-white font-black rounded-xl h-14 text-sm shadow-lg shadow-orange-500/20 active:scale-95 transition-all flex items-center justify-center gap-2"
                >
                  {isSubmitting ? <Loader2 className="animate-spin h-4 w-4" /> : <Send className="h-4 w-4" />}
                  Publish Listing
                </Button>

                <Button 
                  onClick={(e) => { e.preventDefault(); handleSubmit(true); }} 
                  disabled={isSubmitting} 
                  className="w-full md:w-auto min-w-[180px] bg-white text-orange-950 hover:bg-slate-100 font-black rounded-xl h-14 text-sm shadow-lg active:scale-95 transition-all flex items-center justify-center gap-2"
                >
                  {isSubmitting ? <Loader2 className="animate-spin h-4 w-4" /> : <Sparkles className="h-4 w-4" />}
                  Publish & Add New
                </Button>

                <Button 
                  variant="outline" 
                  onClick={(e) => { e.preventDefault(); handleSaveDraftOnly(); }} 
                  disabled={isSubmitting} 
                  className="w-full md:w-auto min-w-[180px] border-border bg-muted/60 text-foreground hover:bg-muted rounded-xl h-14 text-sm font-bold transition-all flex items-center justify-center gap-2"
                >
                  <Package className="h-4 w-4 text-foreground/80" />
                  Save Draft
                </Button>
              </div>

            </div>

            {/* Right Column: Sticky Buyer Live Preview */}
            <div className="lg:col-span-5 lg:sticky lg:top-24 space-y-4">
              <h3 className="text-xs font-black text-orange-700 uppercase tracking-widest flex items-center gap-1.5 px-1 animate-pulse">
                <Eye className="h-4 w-4" /> Live Buyer Preview
              </h3>
              
              {/* Interactive Live Preview Card */}
              <div className="bg-card border border-border rounded-3xl overflow-hidden shadow-2xl shadow-black/80 hover:border-orange-500/30 transition-all duration-300">
                <div className="flex flex-col">
                  {/* Photo Section */}
                  <div className="aspect-square bg-background relative flex items-center justify-center overflow-hidden border-b border-border">
                    {photos[0] ? (
                      <Image
                        src={photos[0].preview}
                        alt="Preview"
                        fill
                        className="object-cover animate-in fade-in duration-300"
                        style={{ objectPosition: focalCssPosition(normalizeFocalPoint(photos[0].focal)) }}
                        unoptimized
                      />
                    ) : (
                      <div className="flex flex-col items-center justify-center text-slate-500 p-8 text-center space-y-3">
                        <div className="bg-card p-4 rounded-full border border-border">
                          <ImagePlus className="w-8 h-8 text-slate-600" />
                        </div>
                        <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">No photos captured yet</p>
                        <p className="text-[10px] text-slate-500">Your first photo will display here as the cover image</p>
                      </div>
                    )}
                    
                    {photos.length > 1 && (
                      <div className="absolute bottom-4 left-4 flex gap-2">
                        <span className="bg-black/70 backdrop-blur-sm px-3 py-1 rounded-full text-[10px] font-bold tracking-wider text-white shadow-sm border border-border">
                          + {photos.length - 1} Photos
                        </span>
                      </div>
                    )}
                    
                    {form.watch('isVault') && (
                      <div className="absolute top-4 right-4 bg-emerald-700 text-slate-950 text-[10px] font-black uppercase px-2.5 py-0.5 rounded-md flex items-center gap-1 border border-emerald-400/40 shadow-lg">
                        <ShieldCheck className="h-3.5 w-3.5" /> VAULT
                      </div>
                    )}
                  </div>

                  {/* Details Body */}
                  <div className="p-6 space-y-4">
                    <div className="flex items-center justify-between">
                      <span className="bg-orange-500/10 text-orange-700 border border-orange-500/20 px-2.5 py-0.5 rounded-full text-[10px] font-bold tracking-wider uppercase">
                        {form.watch('category') || 'Category'}
                      </span>
                      {form.watch('condition') && (
                        <span className="text-[10px] text-foreground/80 font-bold uppercase tracking-wider bg-muted/60 px-2.5 py-0.5 rounded border border-border">
                          {form.watch('condition')}
                        </span>
                      )}
                    </div>

                    <h2 className="text-lg font-black text-foreground line-clamp-2 min-h-[48px] leading-snug">
                      {form.watch('title') || "Your Listing Title"}
                    </h2>

                    {/* Specs badges */}
                    <div className="flex flex-wrap gap-1.5">
                      {form.watch('brand') && (
                        <span className="text-[9px] bg-muted border border-border px-2 py-0.5 rounded text-foreground/80 font-bold uppercase tracking-wider">{form.watch('brand')}</span>
                      )}
                      {form.watch('model') && (
                        <span className="text-[9px] bg-muted border border-border px-2 py-0.5 rounded text-foreground/80 font-bold uppercase tracking-wider">{form.watch('model')}</span>
                      )}
                      {form.watch('size') && (
                        <span className="text-[9px] bg-muted border border-border px-2 py-0.5 rounded text-foreground/80 font-bold uppercase tracking-wider">US {form.watch('size')}</span>
                      )}
                      {form.watch('year') && (
                        <span className="text-[9px] bg-muted border border-border px-2 py-0.5 rounded text-foreground/80 font-bold uppercase tracking-wider">{form.watch('year')}</span>
                      )}
                    </div>

                    {/* Multibuy discount badge indicator */}
                    {form.watch('multiCardTier') && (
                      <div className="pt-2 border-t border-border flex items-center justify-between">
                        <span className="text-[10px] font-bold uppercase text-muted-foreground">Volume Discount:</span>
                        {[
                          { id: 'bronze', label: 'Bronze Discount', color: 'bg-gradient-to-r from-amber-700 via-amber-800 to-amber-900 border border-amber-600/30 text-amber-100' },
                          { id: 'silver', label: 'Silver Discount', color: 'bg-gradient-to-r from-slate-400 via-slate-500 to-slate-600 border border-slate-300/30 text-white' },
                          { id: 'gold', label: 'Gold Discount', color: 'bg-gradient-to-r from-yellow-500 via-amber-500 to-yellow-600 border border-yellow-400/30 text-amber-950 font-black' },
                          { id: 'platinum', label: 'Platinum Discount', color: 'bg-gradient-to-r from-slate-100 via-orange-100 to-slate-200 border border-orange-200/30 text-orange-950 font-black' }
                        ].map((t) => form.watch('multiCardTier') === t.id && (
                          <span key={t.id} className={`px-2.5 py-0.5 rounded-full text-[9px] uppercase font-black tracking-wider ${t.color}`}>
                            {t.label}
                          </span>
                        ))}
                      </div>
                    )}

                    {/* Price & Offers */}
                    <div className="pt-4 border-t border-border flex items-center justify-between">
                      <div>
                        <p className="text-[10px] text-muted-foreground uppercase font-black tracking-wider">Listing Price</p>
                        <p className="text-2xl font-black text-orange-700">${form.watch('price') || '0.00'}</p>
                      </div>
                      {form.watch('isNegotiable') && (
                        <span className="bg-orange-500/10 text-orange-700 border border-orange-500/20 px-2.5 py-0.5 rounded text-[9px] font-black uppercase tracking-wider">
                          Offers Allowed
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            </div>

          </div>
        </main>
      </div>

        {/* Alternative Selection Modal */}
        <Dialog open={showAlternativesModal} onOpenChange={setShowAlternativesModal}>
          <DialogContent className="max-w-md bg-background border-border text-foreground">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-orange-700" /> Did we get this right?
              </DialogTitle>
              <DialogDescription className="text-muted-foreground">
                The AI found a few possible matches. Please select the correct option below.
              </DialogDescription>
            </DialogHeader>
            
            <div className="flex flex-col gap-3 mt-4 max-h-[60vh] overflow-y-auto pr-2 custom-scrollbar">
              {pendingAlternatives.map((alt, idx) => (
                <div 
                  key={idx}
                  onClick={() => {
                    const finalSuggestions = { ...pendingAiData.baseSuggestions, ...alt };
                    applyAiDataToForm(finalSuggestions, pendingAiData.fieldMap, pendingAiData.detectedCategory, pendingAiData.isCard);
                    setShowAlternativesModal(false);
                    setPendingAlternatives([]);
                    setPendingAiData(null);
                  }}
                  className="p-4 rounded-xl border border-border hover:border-orange-500 bg-muted/60 hover:bg-orange-500/10 cursor-pointer transition-all group flex gap-3 items-start relative"
                >
                  {alt.isPrimary && (
                    <div className="absolute top-0 right-0 bg-orange-600 text-[10px] uppercase font-bold px-2 py-0.5 rounded-bl-lg rounded-tr-xl">
                      Best Match
                    </div>
                  )}
                  <div className="w-8 h-8 rounded-full bg-black/30 flex items-center justify-center flex-shrink-0 group-hover:bg-orange-600 transition-colors">
                    <CheckCircle2 className="w-4 h-4 text-muted-foreground group-hover:text-foreground" />
                  </div>
                  <div className="space-y-1">
                    <h4 className="font-bold text-sm text-foreground">{alt.title || `${alt.year || ''} ${alt.brand || ''} ${alt.model || ''} ${alt.cardNumber || ''}`}</h4>
                    {alt.description && <p className="text-xs text-muted-foreground line-clamp-2">{alt.description}</p>}
                    <div className="flex flex-wrap gap-2 pt-1">
                      {alt.brand && <span className="text-[10px] bg-muted px-2 py-0.5 rounded text-foreground/80">{alt.brand}</span>}
                      {alt.cardNumber && <span className="text-[10px] bg-muted px-2 py-0.5 rounded text-foreground/80">{alt.cardNumber}</span>}
                    </div>
                  </div>
                </div>
              ))}
            </div>

            <DialogFooter className="mt-4 flex flex-col gap-2 sm:flex-col">
              <Button 
                variant="outline" 
                className="border-orange-500/30 text-orange-700 bg-orange-500/5 hover:bg-orange-500/10 w-full font-bold flex items-center justify-center gap-1.5" 
                onClick={() => {
                  setShowAlternativesModal(false);
                  setShowRetryModal(true);
                }}
              >
                <Sparkles className="w-4 h-4 text-orange-700" />
                None of these match (Search Again)
              </Button>
              <Button variant="outline" className="border-border bg-transparent text-foreground w-full hover:bg-muted" onClick={() => setShowAlternativesModal(false)}>
                Cancel (Fill Manually)
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

        {/* Search Again / Retry Modal */}
        <Dialog open={showRetryModal} onOpenChange={setShowRetryModal}>
          <DialogContent className="max-w-md bg-background border-border text-foreground">
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2">
                <Sparkles className="w-5 h-5 text-orange-700 animate-pulse" /> Search Again with Hint
              </DialogTitle>
              <DialogDescription className="text-muted-foreground">
                Type a specific keyword, color parallel, year, or variant (e.g. "Red Wave parallel", "2022 Select", "Bowman Chrome") to help the AI narrow down the correct match.
              </DialogDescription>
            </DialogHeader>
            
            <div className="space-y-4 my-4">
              {previousTitle && (
                <div className="p-3 bg-red-950/20 border border-red-500/20 rounded-xl text-xs text-red-600">
                  <span className="font-bold">Avoided previous match:</span> "{previousTitle}"
                </div>
              )}
              
              <div className="space-y-2">
                <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Search Hint</label>
                <input 
                  type="text" 
                  value={retryHint} 
                  onChange={(e) => setRetryHint(e.target.value)}
                  placeholder="e.g. Pink Ice parallel, rookie card, etc."
                  className="w-full h-11 bg-muted/60 border border-border focus:border-orange-500 rounded-xl px-4 text-sm text-foreground focus:outline-none transition-colors"
                />
              </div>
            </div>

            <DialogFooter className="flex gap-2">
              <Button variant="outline" className="border-border bg-transparent text-foreground hover:bg-muted/60" onClick={() => setShowRetryModal(false)}>
                Cancel
              </Button>
              <Button 
                className="bg-primary hover:bg-primary text-primary-foreground font-bold" 
                onClick={() => {
                  setShowRetryModal(false);
                  handleAutoFill(retryHint);
                  setRetryHint('');
                }}
              >
                Search Again
              </Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>

    </Form>
  );
}

function currentFormFormValueIsEmpty(val: any): boolean {
  return val === undefined || val === null || val === '';
}

function currentValFormValueIsEmpty(val: any): boolean {
  return val === undefined || val === null || val === '' || val === 0;
}

export default function CreateListingPage() {

  return (
    <Suspense fallback={<div className="min-h-screen flex items-center justify-center"><Loader2 className="h-8 w-8 animate-spin text-primary" /></div>}>
      <CreateListingForm />
    </Suspense>
  );
}

