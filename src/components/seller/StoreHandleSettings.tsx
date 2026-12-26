'use client';

import { useEffect, useState } from 'react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';
import { useUser, useDoc, useFirebaseRef } from '@/firebase';
import { getIdTokenLazy } from '@/lib/firebase/lazy';
import { claimStoreSlugAction } from '@/app/actions/seller/store-slug';
import { Check, Copy, Link2, Loader2 } from 'lucide-react';

export function StoreHandleSettings() {
  const { user } = useUser();
  const { toast } = useToast();
  const userRef = useFirebaseRef(
    ({ db, fs: { doc } }) => (user?.uid ? doc(db, 'users', user.uid) : null),
    [user?.uid]
  );
  const { data: profile } = useDoc<any>(userRef);

  const [slug, setSlug] = useState('');
  const [saving, setSaving] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (profile?.storeSlug) {
      setSlug(String(profile.storeSlug));
    }
  }, [profile?.storeSlug]);

  const savedSlug = profile?.storeSlug ? String(profile.storeSlug) : '';
  const publicUrl = savedSlug ? `https://benched.au/u/${savedSlug}` : '';

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const idToken = await getIdTokenLazy();
      if (!idToken) throw new Error('Please sign in again.');
      const res = await claimStoreSlugAction(idToken, slug);
      if (!res.success) {
        toast({ title: 'Handle unavailable', description: res.error, variant: 'destructive' });
        return;
      }
      setSlug(res.slug || slug);
      toast({
        title: 'Storefront handle saved!',
        description: `Your shareable link is now benched.au/u/${res.slug}`,
      });
    } catch (err: any) {
      toast({ title: 'Could not save handle', description: err?.message, variant: 'destructive' });
    } finally {
      setSaving(false);
    }
  };

  const handleCopy = async () => {
    if (!publicUrl) return;
    try {
      await navigator.clipboard.writeText(publicUrl);
      setCopied(true);
      toast({ title: 'Link copied!', description: publicUrl });
      setTimeout(() => setCopied(false), 2000);
    } catch {
      toast({ title: 'Copy failed', variant: 'destructive' });
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-lg">
          <Link2 className="h-4 w-4 text-primary" />
          Storefront Handle
        </CardTitle>
        <CardDescription>
          Claim a short, clean link to share your listings on Facebook Groups, Instagram, or Discord.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <form onSubmit={handleSave} className="space-y-3">
          <div className="space-y-1.5">
            <Label htmlFor="store-slug">Your handle</Label>
            <div className="flex items-center gap-2">
              <div className="flex flex-1 items-center rounded-md border border-input bg-background px-3 h-10 focus-within:ring-2 focus-within:ring-ring">
                <span className="text-xs font-semibold text-muted-foreground select-none">
                  benched.au/u/
                </span>
                <Input
                  id="store-slug"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''))}
                  placeholder="perthhoops"
                  maxLength={24}
                  className="border-0 shadow-none focus-visible:ring-0 px-1 h-8 text-sm font-semibold"
                />
              </div>
              <Button type="submit" disabled={saving || !slug.trim()}>
                {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
                Save Handle
              </Button>
            </div>
            <p className="text-xs text-muted-foreground">
              3–24 characters. Lowercase letters, numbers, and hyphens only.
            </p>
          </div>
        </form>

        {publicUrl && (
          <div className="flex items-center justify-between gap-2 rounded-lg border bg-muted/40 px-3 py-2 text-xs">
            <span className="font-mono font-semibold truncate">{publicUrl}</span>
            <Button type="button" variant="outline" size="sm" className="h-7 gap-1 shrink-0" onClick={handleCopy}>
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? 'Copied' : 'Copy'}
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
