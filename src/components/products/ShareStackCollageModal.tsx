'use client';

import { useEffect, useState } from 'react';
import { Copy, Download, Loader2, Check, Share2 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Textarea } from '@/components/ui/textarea';
import { useToast } from '@/hooks/use-toast';
import {
  buildFacebookStackPost,
  generateStackCollage,
  type CollageItem,
} from '@/lib/facebook-export/stack-collage';

interface ShareStackCollageModalProps {
  open: boolean;
  onClose: () => void;
  items: CollageItem[];
  storeLabel: string;
  storefrontUrl: string;
}

export function ShareStackCollageModal({
  open,
  onClose,
  items,
  storeLabel,
  storefrontUrl,
}: ShareStackCollageModalProps) {
  const { toast } = useToast();
  const [blob, setBlob] = useState<Blob | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [postText, setPostText] = useState('');
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open || items.length === 0) return;
    let cancelled = false;
    let createdUrl: string | null = null;

    setPostText(buildFacebookStackPost(items, storefrontUrl));
    setIsGenerating(true);
    setError(null);
    setBlob(null);
    setPreviewUrl(null);

    generateStackCollage(items, storeLabel)
      .then((resultBlob) => {
        if (cancelled) return;
        createdUrl = URL.createObjectURL(resultBlob);
        setBlob(resultBlob);
        setPreviewUrl(createdUrl);
      })
      .catch((err: any) => {
        if (cancelled) return;
        setError(err?.message || 'Could not generate collage.');
      })
      .finally(() => {
        if (!cancelled) setIsGenerating(false);
      });

    return () => {
      cancelled = true;
      if (createdUrl) URL.revokeObjectURL(createdUrl);
    };
  }, [open, items, storeLabel, storefrontUrl]);

  const handleDownload = () => {
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `benched-stack-${Date.now()}.jpg`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  };

  const handleCopyText = async () => {
    try {
      await navigator.clipboard.writeText(postText);
      setCopied(true);
      toast({ title: 'Copied!', description: 'Ready to paste into Facebook or Instagram.' });
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast({ title: 'Copy failed', variant: 'destructive' });
    }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!v) onClose(); }}>
      <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Share2 className="h-4 w-4 text-primary" />
            Share Stack Collage ({Math.min(items.length, 9)} items)
          </DialogTitle>
          <DialogDescription>
            Download the branded 2×2 / 3×3 collage and paste the post into Facebook Groups or Instagram.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="rounded-xl border bg-muted/30 min-h-[220px] flex items-center justify-center overflow-hidden p-2">
            {isGenerating ? (
              <div className="flex flex-col items-center gap-2 text-xs text-muted-foreground py-8">
                <Loader2 className="h-6 w-6 animate-spin text-primary" />
                <span>Building collage in your browser...</span>
              </div>
            ) : error ? (
              <p className="text-sm text-destructive py-6">{error}</p>
            ) : previewUrl ? (
              <img
                src={previewUrl}
                alt="Stack collage preview"
                className="max-h-[380px] w-auto rounded-lg object-contain shadow"
              />
            ) : null}
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Facebook / Instagram Post Copy
            </label>
            <Textarea
              value={postText}
              onChange={(e) => setPostText(e.target.value)}
              rows={6}
              className="text-xs font-mono"
            />
          </div>

          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button type="button" variant="outline" onClick={handleCopyText} className="gap-1.5">
              {copied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
              {copied ? 'Copied Post' : 'Copy Post Text'}
            </Button>
            <Button type="button" onClick={handleDownload} disabled={!blob} className="gap-1.5">
              <Download className="h-4 w-4" />
              Download Collage JPG
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
