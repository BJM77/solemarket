'use client';

import { useEffect, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import { Camera, ImagePlus, Lock, RotateCcw, ScanSearch } from 'lucide-react';
import { Button } from '@/components/ui/button';

const CenteringTool = dynamic(() => import('@/components/autocard/CenteringTool'), {
  ssr: false,
});

export default function StandaloneLoupeClient() {
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const libraryInputRef = useRef<HTMLInputElement>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string>('');

  useEffect(() => {
    return () => {
      if (imageUrl) URL.revokeObjectURL(imageUrl);
    };
  }, [imageUrl]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    setImageUrl(URL.createObjectURL(file));
    setFileName(file.name);
  };

  const handleReset = () => {
    if (imageUrl) URL.revokeObjectURL(imageUrl);
    setImageUrl(null);
    setFileName('');
  };

  return (
    <div className="max-w-xl mx-auto space-y-5">
      {/* Hidden native camera & photo library inputs */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleFileChange}
        className="hidden"
      />
      <input
        ref={libraryInputRef}
        type="file"
        accept="image/*"
        onChange={handleFileChange}
        className="hidden"
      />

      {!imageUrl ? (
        <div className="rounded-2xl border border-border bg-card p-6 sm:p-8 text-center space-y-5 shadow-sm">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-primary/15 text-primary flex items-center justify-center">
            <ScanSearch className="h-7 w-7" />
          </div>
          <div className="space-y-1.5">
            <h2 className="text-xl font-black tracking-tight">Quick Event Card Check</h2>
            <p className="text-sm text-muted-foreground">
              Snap a flat, top-down photo of any card to measure front centering and zoom all 4 corners on the spot.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
            <Button
              type="button"
              size="lg"
              className="h-12 font-bold"
              onClick={() => cameraInputRef.current?.click()}
            >
              <Camera className="h-5 w-5 mr-2" />
              Take Card Photo
            </Button>
            <Button
              type="button"
              size="lg"
              variant="outline"
              className="h-12 font-bold"
              onClick={() => libraryInputRef.current?.click()}
            >
              <ImagePlus className="h-5 w-5 mr-2" />
              Choose Photo
            </Button>
          </div>

          <div className="rounded-xl bg-muted/50 p-3 text-xs text-muted-foreground text-left space-y-1">
            <p><strong>Quick tip for card shows:</strong> Hold your phone directly above the card on a flat table to avoid perspective skew and overhead glare.</p>
            <p className="flex items-center gap-1.5 pt-1">
              <Lock className="h-3.5 w-3.5 shrink-0 text-primary" />
              <span>100% on-device — photos never leave your phone and no sign-in is required.</span>
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button
              type="button"
              size="sm"
              className="font-bold"
              onClick={() => cameraInputRef.current?.click()}
            >
              <Camera className="h-4 w-4 mr-1.5" />
              Snap Next Card
            </Button>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => libraryInputRef.current?.click()}
              >
                <ImagePlus className="h-4 w-4 mr-1.5" />
                Pick Photo
              </Button>
              <Button type="button" size="sm" variant="ghost" onClick={handleReset}>
                <RotateCcw className="h-4 w-4 mr-1" />
                Clear
              </Button>
            </div>
          </div>

          <CenteringTool
            key={imageUrl}
            imageUrl={imageUrl}
            cardTitle={fileName || 'Event Card Check'}
          />
        </div>
      )}
    </div>
  );
}
