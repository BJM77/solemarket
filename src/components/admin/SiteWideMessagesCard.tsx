'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Megaphone, Wrench, Save, Loader2 } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Switch } from '@/components/ui/switch';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import { useUser } from '@/firebase';
import { getSiteConfigDraft, updateSiteAnnouncement } from '@/app/actions/admin/site-config';
import { DEFAULT_SITE_CONFIG, type AnnouncementConfig } from '@/lib/types/site-config';

const COLOR_PRESETS = [
  { label: 'Brand Orange', bg: '#f26c0d', text: '#ffffff' },
  { label: 'Dark Slate', bg: '#0f172a', text: '#ffffff' },
  { label: 'Emerald', bg: '#059669', text: '#ffffff' },
  { label: 'Crimson', bg: '#dc2626', text: '#ffffff' },
  { label: 'Amber', bg: '#f59e0b', text: '#0f172a' },
];

export function SiteWideMessagesCard() {
  const { user } = useUser();
  const { toast } = useToast();
  const router = useRouter();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState<AnnouncementConfig>({
    ...DEFAULT_SITE_CONFIG.announcement,
    constructionBarEnabled: true,
    constructionBarText: 'Site Under Construction — New Seller Enquiries & Contact',
  });

  useEffect(() => {
    let active = true;
    async function load() {
      if (!user) return;
      try {
        const token = await user.getIdToken();
        const { published } = await getSiteConfigDraft(token);
        if (active && published?.announcement) {
          setForm({
            ...DEFAULT_SITE_CONFIG.announcement,
            ...published.announcement,
            constructionBarEnabled: published.announcement.constructionBarEnabled !== false,
            constructionBarText:
              published.announcement.constructionBarText ||
              'Site Under Construction — New Seller Enquiries & Contact',
          });
        }
      } catch (err) {
        console.error('Failed to load site-wide messages:', err);
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, [user]);

  const handleSave = async () => {
    if (!user) return;
    setSaving(true);
    try {
      const token = await user.getIdToken(true);
      await updateSiteAnnouncement(token, form);
      toast({
        title: 'Site-wide messages updated',
        description: 'Your top banner settings are now live across the site.',
      });
      router.refresh();
    } catch (err: any) {
      toast({
        title: 'Save failed',
        description: err?.message || 'Could not update site-wide messages.',
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="rounded-2xl border-border">
      <CardHeader className="pb-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-primary/10 text-primary">
              <Megaphone className="h-5 w-5" />
            </div>
            <div>
              <CardTitle className="text-lg font-bold tracking-tight">Site-Wide Top Messages</CardTitle>
              <CardDescription>
                Turn on/off and edit the announcement banners shown above the main navigation bar.
              </CardDescription>
            </div>
          </div>
          <Button onClick={handleSave} disabled={loading || saving} size="sm" className="font-bold">
            {saving ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <Save className="h-4 w-4 mr-2" />}
            Save &amp; Publish
          </Button>
        </div>
      </CardHeader>

      <CardContent className="space-y-6">
        {/* Live Preview */}
        <div className="rounded-xl overflow-hidden border border-border bg-muted/30">
          <div className="px-3 py-1.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground border-b border-border">
            Live Top Bar Preview
          </div>
          {!form.enabled && form.constructionBarEnabled === false ? (
            <div className="py-3 text-center text-xs text-muted-foreground italic">
              All top banners are currently turned OFF.
            </div>
          ) : (
            <div>
              {form.enabled && form.text.trim() && (
                <div
                  className="w-full px-4 py-2 text-center text-sm font-semibold"
                  style={{ backgroundColor: form.bgColor || '#f26c0d', color: form.textColor || '#ffffff' }}
                >
                  {form.text}
                </div>
              )}
              {form.constructionBarEnabled !== false && (
                <div className="w-full bg-amber-500 text-slate-950 text-center py-1 px-3 text-xs font-bold tracking-wide flex items-center justify-center gap-1.5">
                  <Wrench className="h-3 w-3 shrink-0" />
                  <span>{form.constructionBarText?.trim() || 'Site Under Construction — New Seller Enquiries & Contact'}</span>
                </div>
              )}
            </div>
          )}
        </div>

        {/* 1. Primary Announcement Banner */}
        <div className="space-y-4 rounded-xl border border-border p-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <Label htmlFor="announcement-enabled" className="text-sm font-bold">
                Top Announcement Banner
              </Label>
              <p className="text-xs text-muted-foreground">
                Promotions, drop alerts, or site-wide notices at the very top of every page.
              </p>
            </div>
            <Switch
              id="announcement-enabled"
              checked={form.enabled}
              onCheckedChange={(checked) => setForm((prev) => ({ ...prev, enabled: checked }))}
              disabled={loading}
            />
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="announcement-text" className="text-xs font-semibold">
                Banner Message
              </Label>
              <Input
                id="announcement-text"
                value={form.text}
                onChange={(e) => setForm((prev) => ({ ...prev, text: e.target.value }))}
                placeholder="e.g. Free shipping on 5+ Bronze cards this weekend!"
                disabled={loading}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="announcement-href" className="text-xs font-semibold">
                Optional Link URL
              </Label>
              <Input
                id="announcement-href"
                value={form.href || ''}
                onChange={(e) => setForm((prev) => ({ ...prev, href: e.target.value }))}
                placeholder="/cards or https://..."
                disabled={loading}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4">
            <div className="flex items-center gap-2">
              <Label htmlFor="announcement-bg" className="text-xs font-semibold">Background</Label>
              <input
                id="announcement-bg"
                type="color"
                value={form.bgColor || '#f26c0d'}
                onChange={(e) => setForm((prev) => ({ ...prev, bgColor: e.target.value }))}
                className="h-8 w-10 rounded border border-border cursor-pointer bg-transparent"
                disabled={loading}
              />
            </div>
            <div className="flex items-center gap-2">
              <Label htmlFor="announcement-fg" className="text-xs font-semibold">Text</Label>
              <input
                id="announcement-fg"
                type="color"
                value={form.textColor || '#ffffff'}
                onChange={(e) => setForm((prev) => ({ ...prev, textColor: e.target.value }))}
                className="h-8 w-10 rounded border border-border cursor-pointer bg-transparent"
                disabled={loading}
              />
            </div>
            <div className="flex flex-wrap items-center gap-1.5">
              {COLOR_PRESETS.map((p) => (
                <button
                  key={p.label}
                  type="button"
                  onClick={() => setForm((prev) => ({ ...prev, bgColor: p.bg, textColor: p.text }))}
                  className="px-2 py-1 rounded-md text-[11px] font-bold border border-border hover:opacity-90 transition-opacity"
                  style={{ backgroundColor: p.bg, color: p.text }}
                  disabled={loading}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* 2. Secondary Under Construction / Enquiries Bar */}
        <div className="space-y-3 rounded-xl border border-border p-4">
          <div className="flex items-center justify-between gap-4">
            <div>
              <Label htmlFor="construction-bar-enabled" className="text-sm font-bold">
                Under Construction / Enquiries Bar
              </Label>
              <p className="text-xs text-muted-foreground">
                The amber bar that opens the New Seller Enquiries &amp; Contact popup.
              </p>
            </div>
            <Switch
              id="construction-bar-enabled"
              checked={form.constructionBarEnabled !== false}
              onCheckedChange={(checked) => setForm((prev) => ({ ...prev, constructionBarEnabled: checked }))}
              disabled={loading}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="construction-bar-text" className="text-xs font-semibold">
              Bar Text
            </Label>
            <Input
              id="construction-bar-text"
              value={form.constructionBarText || ''}
              onChange={(e) => setForm((prev) => ({ ...prev, constructionBarText: e.target.value }))}
              placeholder="Site Under Construction — New Seller Enquiries & Contact"
              disabled={loading}
            />
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
