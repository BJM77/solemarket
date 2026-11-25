'use client';

import { useRef, useState } from 'react';
import Image from 'next/image';
import { Camera, Crosshair, ImagePlus, Pencil, Trash2 } from 'lucide-react';
import { CameraCapture } from '@/components/ui/camera-capture';
import { PhotoEditorDialog } from '@/components/sell/PhotoEditorDialog';
import { useToast } from '@/hooks/use-toast';
import { processListingImage } from '@/lib/utils/image';
import { focalCssPosition, normalizeFocalPoint } from '@/lib/images/focal-point';
import {
  addPhotos,
  cropPhoto,
  movePhoto,
  photoFromFile,
  removePhoto,
  revokePhotoPreview,
  rotatePhoto,
  setPhotoFocal,
  type ListingPhoto,
} from '@/lib/images/listing-photos';
import type { CaptureFrameKind } from '@/lib/photo-capture/frame';

type Props = {
  photos: ListingPhoto[];
  /** Functional update so async work (resizing, rotating) never overwrites newer changes. */
  onChange: (update: (prev: ListingPhoto[]) => ListingPhoto[]) => void;
  max: number;
  /** Camera guide and crop shape (card, coin, …). */
  frame: CaptureFrameKind;
  hint?: string;
  error?: string;
  testIdPrefix?: string;
};

/** Turn an image 90° clockwise into a new JPEG file. */
async function rotateClockwise(src: string, name: string): Promise<File> {
  const img = new window.Image();
  img.crossOrigin = 'anonymous';
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error('Could not load the photo'));
    img.src = src;
  });
  const canvas = document.createElement('canvas');
  canvas.width = img.height;
  canvas.height = img.width;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate(Math.PI / 2);
  ctx.drawImage(img, -img.width / 2, -img.height / 2);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
  if (!blob) throw new Error('Could not rotate the photo');
  return new File([blob], name, { type: 'image/jpeg' });
}

/**
 * Listing photos for the storefront sell forms: upload or camera (with the
 * product-shaped guide), tap a photo to open the photo editor (centre pin,
 * crop, rotate, make main, remove). Photos publish in the order shown.
 */
export function ListingPhotosField({ photos, onChange, max, frame, hint, error, testIdPrefix = 'listing' }: Props) {
  const { toast } = useToast();
  const [editId, setEditId] = useState<string | null>(null);
  const editIndex = editId ? photos.findIndex((p) => p.id === editId) : -1;
  const inputRef = useRef<HTMLInputElement>(null);

  const addFiles = async (list: FileList | File[] | null) => {
    if (!list?.length) return;
    const room = max - photos.length;
    const picked = Array.from(list).filter((f) => f.type.startsWith('image/')).slice(0, Math.max(0, room));
    const added: ListingPhoto[] = [];
    for (const f of picked) {
      try {
        const r = await processListingImage(f);
        added.push(photoFromFile(r.file, r.previewUrl));
      } catch {
        toast({ title: "Couldn't read that photo", description: 'Try a JPEG or PNG (HEIC photos from some iPhones need converting first).', variant: 'destructive' });
      }
    }
    if (added.length) onChange((prev) => addPhotos(prev, added).slice(0, max));
  };

  const remove = (index: number) => {
    onChange((prev) => {
      const { photos: next, removed } = removePhoto(prev, index);
      revokePhotoPreview(removed);
      return next;
    });
  };

  const rotate = async (id: string) => {
    const photo = photos.find((p) => p.id === id);
    if (!photo) return;
    try {
      const name = photo.file instanceof File && photo.file.name ? photo.file.name : `rotated_${Date.now()}.jpg`;
      const file = await rotateClockwise(photo.preview, name);
      const preview = URL.createObjectURL(file);
      onChange((prev) => {
        const at = prev.findIndex((p) => p.id === id);
        if (at < 0) { URL.revokeObjectURL(preview); return prev; }
        revokePhotoPreview(prev[at]);
        return rotatePhoto(prev, at, { file, preview });
      });
    } catch {
      toast({ title: "Couldn't rotate that photo", variant: 'destructive' });
    }
  };

  const crop = async (id: string, cropped: File) => {
    try {
      const r = await processListingImage(cropped);
      onChange((prev) => {
        const at = prev.findIndex((p) => p.id === id);
        if (at < 0) return prev;
        revokePhotoPreview(prev[at]);
        return cropPhoto(prev, at, { file: r.file, preview: r.previewUrl });
      });
    } catch {
      toast({ title: "Couldn't crop that photo", variant: 'destructive' });
    }
  };

  const tile = 'flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border border-dashed text-xs font-semibold text-muted-foreground transition hover:border-red-500 hover:text-foreground';

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-3 sm:grid-cols-5">
        {photos.map(({ id, preview, focal }, i) => (
          <div key={id} data-testid={`${testIdPrefix}-photo`} className="relative aspect-square overflow-hidden rounded-xl border bg-card">
            <button
              type="button"
              onClick={() => setEditId(id)}
              className="absolute inset-0 h-full w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-500"
              aria-label={`Edit photo ${i + 1}${i === 0 ? ' (main photo)' : ''}`}
              data-testid={`${testIdPrefix}-photo-edit`}
            >
              <Image src={preview} fill alt="" unoptimized className="object-cover" style={{ objectPosition: focalCssPosition(normalizeFocalPoint(focal)) }} sizes="160px" />
              {focal && (
                <span className="pointer-events-none absolute left-1 top-1 rounded-full bg-black/70 p-1 text-white" title="Centre set">
                  <Crosshair aria-hidden className="h-3 w-3" />
                  <span className="sr-only">Centre set</span>
                </span>
              )}
            </button>
            {i === 0 && <span className="pointer-events-none absolute bottom-1 left-1 z-10 rounded-full bg-black/70 px-2 py-0.5 text-[10px] font-bold text-white">Main</span>}
            <span aria-hidden className="pointer-events-none absolute bottom-1 right-1 z-10 rounded-full bg-black/70 p-1 text-white"><Pencil className="h-3 w-3" /></span>
            <button type="button" onClick={() => remove(i)} aria-label={`Remove photo ${i + 1}`} className="absolute right-1 top-1 z-10 rounded-full bg-black/70 p-1.5 text-white hover:bg-black/90">
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
        {photos.length < max && (
          <button type="button" className={tile} onClick={() => inputRef.current?.click()}>
            <ImagePlus className="h-5 w-5" aria-hidden />
            Add photos
          </button>
        )}
        {photos.length < max && (
          <CameraCapture onCapture={(files) => addFiles(files)} captureMode={frame} variant="custom" maxFiles={max - photos.length}>
            <button type="button" className={tile} data-testid={`${testIdPrefix}-camera`}>
              <Camera className="h-5 w-5" aria-hidden />
              Camera
            </button>
          </CameraCapture>
        )}
      </div>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        multiple
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        data-testid={`${testIdPrefix}-photo-input`}
        onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }}
      />
      <p className="text-xs text-muted-foreground">
        {photos.length > 0 ? 'Tap a photo to set its centre, crop, rotate or make it the main photo. ' : ''}
        {hint}
      </p>
      {error && <p className="text-xs font-medium text-destructive">{error}</p>}
      <PhotoEditorDialog
        photo={editIndex >= 0 ? photos[editIndex] : null}
        index={editIndex}
        count={photos.length}
        cropKind={frame}
        onClose={() => setEditId(null)}
        onFocalChange={(point) => onChange((prev) => {
          const at = prev.findIndex((p) => p.id === editId);
          return at < 0 ? prev : setPhotoFocal(prev, at, point);
        })}
        onRotate={() => { if (editId) rotate(editId); }}
        onCrop={(file) => (editId ? crop(editId, file) : undefined)}
        onMakeMain={() => onChange((prev) => {
          const at = prev.findIndex((p) => p.id === editId);
          return at < 0 ? prev : movePhoto(prev, at, 0);
        })}
        onRemove={() => { const i = editIndex; setEditId(null); if (i >= 0) remove(i); }}
      />
    </div>
  );
}
