'use client';

import React, { useState, useEffect } from 'react';
import { useSiteConfig } from '@/providers/SiteConfigProvider';
import { SiteConfig, CategoryCardItem, HomepageSectionConfig, HeroButtonConfig, MenuItem, MenuItemSubItem } from '@/lib/types/site-config';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Switch } from '@/components/ui/switch';
import { useToast } from '@/hooks/use-toast';
import { 
  Palette, 
  Layout, 
  Image as ImageIcon, 
  Save, 
  MoveUp, 
  MoveDown, 
  Plus, 
  Trash2, 
  Upload, 
  Check, 
  Loader2, 
  Eye, 
  Sparkles, 
  Link as LinkIcon, 
  Type, 
  Layers
} from 'lucide-react';
import { storage } from '@/lib/firebase/config';
import { ref, uploadBytes, getDownloadURL } from 'firebase/storage';
import Image from 'next/image';
import { getCurrentUserIdToken } from '@/lib/firebase/auth';
import { getSiteConfigDraft, saveSiteConfigDraft, publishSiteConfig } from '@/app/actions/admin/site-config';
import { FooterFontsSettings, SeoContentSettings } from '@/components/admin/brand-refresh/ExtraSettings';
import { HistoryPanel } from '@/components/admin/brand-refresh/HistoryPanel';
import { mergeSiteConfig } from '@/lib/types/site-config';

export default function BrandRefreshPage() {
  const { config, updatePreviewConfig } = useSiteConfig();
  const [formData, setFormData] = useState<SiteConfig>(config);
  const [isSaving, setIsSaving] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const [hasDraft, setHasDraft] = useState(false);
  const [historyKey, setHistoryKey] = useState(0);
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);
  const [isUploadingSiteLogo, setIsUploadingSiteLogo] = useState(false);
  const { toast } = useToast();

  // Load the saved draft (falls back to the published config) once on mount.
  useEffect(() => {
    (async () => {
      const token = await getCurrentUserIdToken();
      if (!token) return;
      try {
        const { draft, published } = await getSiteConfigDraft(token);
        const start = draft ?? published;
        setHasDraft(!!draft && JSON.stringify(mergeSiteConfig(draft)) !== JSON.stringify(mergeSiteConfig(published)));
        setFormData(start);
        updatePreviewConfig(start);
      } catch (e: any) {
        toast({ variant: 'destructive', title: 'Could not load draft', description: e.message });
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleExtraChange = (next: SiteConfig) => {
    setFormData(next);
    updatePreviewConfig(next);
  };

  const handleBrandingChange = (key: keyof typeof formData.branding, value: string) => {
    const updated = {
      ...formData,
      branding: {
        ...formData.branding,
        [key]: value,
      },
    };
    setFormData(updated);
    updatePreviewConfig(updated);
  };

  const handleHeroChange = (key: keyof typeof formData.hero, value: any) => {
    const updated = {
      ...formData,
      hero: {
        ...formData.hero,
        [key]: value,
      },
    };
    setFormData(updated);
    updatePreviewConfig(updated);
  };

  const handleHeroButtonChange = (index: number, field: keyof HeroButtonConfig, value: string) => {
    const updatedButtons = [...formData.hero.buttons];
    updatedButtons[index] = { ...updatedButtons[index], [field]: value };
    handleHeroChange('buttons', updatedButtons);
  };

  const handleLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !storage) return;

    setIsUploadingLogo(true);
    try {
      const storageRef = ref(storage, `brand/secondary_${Date.now()}_${file.name}`);
      await uploadBytes(storageRef, file);
      const url = await getDownloadURL(storageRef);
      handleBrandingChange('logoUrl', url);
      toast({ title: 'Image Uploaded', description: 'Secondary brand image saved successfully.' });
    } catch (err: any) {
      console.error('Logo upload error:', err);
      toast({ variant: 'destructive', title: 'Upload Failed', description: err.message || 'Failed to upload image.' });
    } finally {
      setIsUploadingLogo(false);
    }
  };

  const handleSiteLogoUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !storage) return;

    setIsUploadingSiteLogo(true);
    try {
      const storageRef = ref(storage, `brand/sitelogo_${Date.now()}_${file.name}`);
      await uploadBytes(storageRef, file);
      const url = await getDownloadURL(storageRef);
      handleBrandingChange('siteLogoUrl', url);
      toast({ title: 'Logo Uploaded', description: 'Website Site Logo saved successfully.' });
    } catch (err: any) {
      console.error('Site logo upload error:', err);
      toast({ variant: 'destructive', title: 'Upload Failed', description: err.message || 'Failed to upload logo.' });
    } finally {
      setIsUploadingSiteLogo(false);
    }
  };

  // Section Ordering
  const moveSection = (index: number, direction: 'up' | 'down') => {
    const newSections = [...formData.sections];
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= newSections.length) return;

    const temp = newSections[index];
    newSections[index] = newSections[targetIndex];
    newSections[targetIndex] = temp;

    // re-assign order property
    const reordered = newSections.map((sec, idx) => ({ ...sec, order: idx + 1 }));
    const updated = { ...formData, sections: reordered };
    setFormData(updated);
    updatePreviewConfig(updated);
  };

  const updateSection = (secIndex: number, updatedFields: Partial<HomepageSectionConfig>) => {
    const newSections = [...formData.sections];
    newSections[secIndex] = { ...newSections[secIndex], ...updatedFields };
    const updated = { ...formData, sections: newSections };
    setFormData(updated);
    updatePreviewConfig(updated);
  };

  const addItemToSection = (secIndex: number) => {
    const sec = formData.sections[secIndex];
    const newItem: CategoryCardItem = {
      id: `item_${Date.now()}`,
      name: 'New Category',
      href: '/shoes',
      color: 'bg-card',
    };
    updateSection(secIndex, { items: [...sec.items, newItem] });
  };

  const removeItemFromSection = (secIndex: number, itemIndex: number) => {
    const sec = formData.sections[secIndex];
    const updatedItems = sec.items.filter((_, idx) => idx !== itemIndex);
    updateSection(secIndex, { items: updatedItems });
  };

  const updateSectionItem = (secIndex: number, itemIndex: number, field: keyof CategoryCardItem, value: string) => {
    const sec = formData.sections[secIndex];
    const updatedItems = [...sec.items];
    updatedItems[itemIndex] = { ...updatedItems[itemIndex], [field]: value };
    updateSection(secIndex, { items: updatedItems });
  };

  const moveMenuItem = (index: number, direction: 'up' | 'down') => {
    const newMenus = [...(formData.menus || [])];
    const targetIndex = direction === 'up' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= newMenus.length) return;

    const temp = newMenus[index];
    newMenus[index] = newMenus[targetIndex];
    newMenus[targetIndex] = temp;

    const reordered = newMenus.map((menu, idx) => ({ ...menu, order: idx + 1 }));
    const updated = { ...formData, menus: reordered };
    setFormData(updated);
    updatePreviewConfig(updated);
  };

  const updateMenuItem = (index: number, updatedFields: Partial<MenuItem>) => {
    const newMenus = [...(formData.menus || [])];
    newMenus[index] = { ...newMenus[index], ...updatedFields };
    const updated = { ...formData, menus: newMenus };
    setFormData(updated);
    updatePreviewConfig(updated);
  };

  const addMenuItem = (label: string, href: string) => {
    const currentMenus = formData.menus || [];
    const newMenu: MenuItem = {
      id: `menu_${Date.now()}`,
      label,
      href,
      enabled: true,
      order: currentMenus.length + 1,
      subItems: []
    };
    const updated = { ...formData, menus: [...currentMenus, newMenu] };
    setFormData(updated);
    updatePreviewConfig(updated);
  };

  const deleteMenuItem = (index: number) => {
    const currentMenus = formData.menus || [];
    const filtered = currentMenus.filter((_, idx) => idx !== index);
    const reordered = filtered.map((menu, idx) => ({ ...menu, order: idx + 1 }));
    const updated = { ...formData, menus: reordered };
    setFormData(updated);
    updatePreviewConfig(updated);
  };

  const addMenuItemSubItem = (menuIndex: number) => {
    const newMenus = [...(formData.menus || [])];
    const menu = newMenus[menuIndex];
    const newSubItem: MenuItemSubItem = {
      label: 'New Sub-link',
      href: '#'
    };
    menu.subItems = [...(menu.subItems || []), newSubItem];
    const updated = { ...formData, menus: newMenus };
    setFormData(updated);
    updatePreviewConfig(updated);
  };

  const deleteMenuItemSubItem = (menuIndex: number, subIndex: number) => {
    const newMenus = [...(formData.menus || [])];
    const menu = newMenus[menuIndex];
    menu.subItems = (menu.subItems || []).filter((_, idx) => idx !== subIndex);
    const updated = { ...formData, menus: newMenus };
    setFormData(updated);
    updatePreviewConfig(updated);
  };

  const updateMenuItemSubItem = (menuIndex: number, subIndex: number, field: keyof MenuItemSubItem, value: string) => {
    const newMenus = [...(formData.menus || [])];
    const menu = newMenus[menuIndex];
    const subs = [...(menu.subItems || [])];
    subs[subIndex] = { ...subs[subIndex], [field]: value };
    menu.subItems = subs;
    const updated = { ...formData, menus: newMenus };
    setFormData(updated);
    updatePreviewConfig(updated);
  };

  const handleSaveAll = async () => {
    setIsSaving(true);
    try {
      const token = await getCurrentUserIdToken();
      if (!token) throw new Error('Please sign in again');
      await saveSiteConfigDraft(token, formData);
      setHasDraft(true);
      toast({ title: 'Draft saved', description: 'Not live yet. Preview it, then Publish.' });
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Save Failed', description: err.message || 'Failed to persist changes.' });
    } finally {
      setIsSaving(false);
    }
  };

  const handlePreview = async () => {
    await handleSaveAll();
    window.open('/?sitePreview=draft', '_blank');
  };

  const handlePublish = async () => {
    if (!window.confirm('Publish these settings to the live site for everyone?')) return;
    setIsPublishing(true);
    try {
      const token = await getCurrentUserIdToken();
      if (!token) throw new Error('Please sign in again');
      await publishSiteConfig(token, formData);
      setHasDraft(false);
      setHistoryKey((k) => k + 1);
      toast({ title: 'Published', description: 'The live site now uses these settings. A restore point was saved.' });
    } catch (err: any) {
      toast({ variant: 'destructive', title: 'Publish Failed', description: err.message || 'Failed to publish.' });
    } finally {
      setIsPublishing(false);
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground p-4 md:p-8 max-w-7xl mx-auto space-y-8 font-sans">
      {/* Top Header & Sticky Save Bar */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 bg-card/90 border border-border p-6 rounded-2xl backdrop-blur-md sticky top-4 z-40 shadow-2xl">
        <div>
          <div className="flex items-center gap-2">
            <Sparkles className="w-6 h-6 text-primary animate-pulse" />
            <h1 className="text-2xl md:text-3xl font-black uppercase tracking-tight">Brand Refresh & Customizer</h1>
          </div>
          <p className="text-sm text-muted-foreground font-medium mt-1">
            Edit colours, logos, fonts, menus, homepage, footer, SEO defaults and the announcement banner. Save a draft, preview it, then publish.
          </p>
        </div>

        <div className="flex items-center gap-3 w-full md:w-auto">
          {hasDraft && <span className="rounded-full bg-amber-400/20 px-3 py-1 text-xs font-bold text-amber-700">Unpublished changes</span>}
          <Button
            variant="outline"
            onClick={handleSaveAll}
            disabled={isSaving || isPublishing}
            className="border-border text-foreground hover:bg-muted"
          >
            {isSaving ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Save className="w-4 h-4 mr-2" />}
            Save draft
          </Button>
          <Button
            variant="outline"
            onClick={handlePreview}
            disabled={isSaving || isPublishing}
            className="border-border text-foreground hover:bg-muted"
          >
            <Eye className="w-4 h-4 mr-2" /> Preview draft
          </Button>
          <Button
            onClick={handlePublish}
            disabled={isSaving || isPublishing}
            className="bg-primary hover:bg-primary/90 text-primary-foreground font-black uppercase tracking-wider px-6"
          >
            {isPublishing ? <Loader2 className="w-4 h-4 animate-spin mr-2" /> : <Check className="w-4 h-4 mr-2" />}
            Publish
          </Button>
        </div>
      </div>

      {/* Main Tabs */}
      <Tabs defaultValue="theme" className="w-full">
        <TabsList className="flex w-full overflow-x-auto justify-start gap-1.5 h-auto bg-card border border-border p-1.5 rounded-xl mb-8">
          <TabsTrigger value="theme" className="shrink-0 whitespace-nowrap data-[state=active]:bg-primary data-[state=active]:text-black font-bold">
            <Palette className="w-4 h-4 mr-2" /> Global Colors &amp; Logo
          </TabsTrigger>
          <TabsTrigger value="hero" className="shrink-0 whitespace-nowrap data-[state=active]:bg-primary data-[state=active]:text-black font-bold">
            <Type className="w-4 h-4 mr-2" /> Hero Banner Text &amp; CTAs
          </TabsTrigger>
          <TabsTrigger value="sections" className="shrink-0 whitespace-nowrap data-[state=active]:bg-primary data-[state=active]:text-black font-bold">
            <Layers className="w-4 h-4 mr-2" /> Homepage Sections (Lineup / Card / Vault)
          </TabsTrigger>
          <TabsTrigger value="menus" className="shrink-0 whitespace-nowrap data-[state=active]:bg-primary data-[state=active]:text-black font-bold">
            <LinkIcon className="w-4 h-4 mr-2" /> Navigation Menus
          </TabsTrigger>
          <TabsTrigger value="footer" className="shrink-0 whitespace-nowrap data-[state=active]:bg-primary data-[state=active]:text-black font-bold">Footer &amp; Fonts</TabsTrigger>
          <TabsTrigger value="seo" className="shrink-0 whitespace-nowrap data-[state=active]:bg-primary data-[state=active]:text-black font-bold">SEO, Banner &amp; Categories</TabsTrigger>
          <TabsTrigger value="history" className="shrink-0 whitespace-nowrap data-[state=active]:bg-primary data-[state=active]:text-black font-bold">History</TabsTrigger>
        </TabsList>

        {/* TAB 1: BRAND COLORS & LOGO */}
        <TabsContent value="theme" className="space-y-6">
          <Card className="bg-card border-border text-foreground">
            <CardHeader>
              <CardTitle className="text-xl font-black uppercase text-primary flex items-center gap-2">
                <Palette className="w-5 h-5" /> Site-Wide Color Palette
              </CardTitle>
              <CardDescription className="text-muted-foreground">
                These colors automatically roll out across all pages, buttons, and navigation tickers on Benched.
              </CardDescription>
            </CardHeader>
            <CardContent className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
              
              {/* Primary Color */}
              <div className="space-y-2 bg-black/50 p-4 rounded-xl border border-border">
                <Label className="font-bold text-xs uppercase tracking-wider text-foreground/80">Main Primary Brand Color</Label>
                <div className="flex gap-3 items-center">
                  <input
                    type="color"
                    value={formData.branding.primaryColor.startsWith('#') ? formData.branding.primaryColor : '#f26c0d'}
                    onChange={(e) => handleBrandingChange('primaryColor', e.target.value)}
                    className="w-12 h-12 rounded-lg cursor-pointer border-0 bg-transparent"
                  />
                  <Input
                    value={formData.branding.primaryColor}
                    onChange={(e) => handleBrandingChange('primaryColor', e.target.value)}
                    placeholder="e.g. 25 90% 50% or #f26c0d"
                    className="bg-background border-border font-mono text-sm"
                  />
                </div>
                <p className="text-[10px] text-muted-foreground">Affects highlights, badges, active links, and brand glows.</p>
              </div>

              {/* Button Color */}
              <div className="space-y-2 bg-black/50 p-4 rounded-xl border border-border">
                <Label className="font-bold text-xs uppercase tracking-wider text-foreground/80">Default Button Color</Label>
                <div className="flex gap-3 items-center">
                  <input
                    type="color"
                    value={formData.branding.buttonColor.startsWith('#') ? formData.branding.buttonColor : '#f26c0d'}
                    onChange={(e) => handleBrandingChange('buttonColor', e.target.value)}
                    className="w-12 h-12 rounded-lg cursor-pointer border-0 bg-transparent"
                  />
                  <Input
                    value={formData.branding.buttonColor}
                    onChange={(e) => handleBrandingChange('buttonColor', e.target.value)}
                    className="bg-background border-border font-mono text-sm"
                  />
                </div>
                <p className="text-[10px] text-muted-foreground">Sets the background color for main interactive call-to-action buttons.</p>
              </div>

              {/* Button Text Color */}
              <div className="space-y-2 bg-black/50 p-4 rounded-xl border border-border">
                <Label className="font-bold text-xs uppercase tracking-wider text-foreground/80">Button Text Color</Label>
                <div className="flex gap-3 items-center">
                  <input
                    type="color"
                    value={formData.branding.buttonTextColor.startsWith('#') ? formData.branding.buttonTextColor : '#ffffff'}
                    onChange={(e) => handleBrandingChange('buttonTextColor', e.target.value)}
                    className="w-12 h-12 rounded-lg cursor-pointer border-0 bg-transparent"
                  />
                  <Input
                    value={formData.branding.buttonTextColor}
                    onChange={(e) => handleBrandingChange('buttonTextColor', e.target.value)}
                    className="bg-background border-border font-mono text-sm"
                  />
                </div>
                <p className="text-[10px] text-muted-foreground">Sets text color inside main buttons.</p>
              </div>

              {/* Ticker BG Color */}
              <div className="space-y-2 bg-black/50 p-4 rounded-xl border border-border">
                <Label className="font-bold text-xs uppercase tracking-wider text-foreground/80">Market Ticker Background</Label>
                <div className="flex gap-3 items-center">
                  <input
                    type="color"
                    value={formData.branding.tickerBgColor.startsWith('#') ? formData.branding.tickerBgColor : '#18181b'}
                    onChange={(e) => handleBrandingChange('tickerBgColor', e.target.value)}
                    className="w-12 h-12 rounded-lg cursor-pointer border-0 bg-transparent"
                  />
                  <Input
                    value={formData.branding.tickerBgColor}
                    onChange={(e) => handleBrandingChange('tickerBgColor', e.target.value)}
                    className="bg-background border-border font-mono text-sm"
                  />
                </div>
                <p className="text-[10px] text-muted-foreground">Custom background color for the live top ticker bar.</p>
              </div>

              {/* Ticker Text Color */}
              <div className="space-y-2 bg-black/50 p-4 rounded-xl border border-border">
                <Label className="font-bold text-xs uppercase tracking-wider text-foreground/80">Market Ticker Text Color</Label>
                <div className="flex gap-3 items-center">
                  <input
                    type="color"
                    value={formData.branding.tickerTextColor.startsWith('#') ? formData.branding.tickerTextColor : '#ffffff'}
                    onChange={(e) => handleBrandingChange('tickerTextColor', e.target.value)}
                    className="w-12 h-12 rounded-lg cursor-pointer border-0 bg-transparent"
                  />
                  <Input
                    value={formData.branding.tickerTextColor}
                    onChange={(e) => handleBrandingChange('tickerTextColor', e.target.value)}
                    className="bg-background border-border font-mono text-sm"
                  />
                </div>
                <p className="text-[10px] text-muted-foreground">Custom text color for items scrolling in ticker.</p>
              </div>

            </CardContent>
          </Card>

          {/* Logo Uploader */}
          <Card className="bg-card border-border text-foreground">
            <CardHeader>
              <CardTitle className="text-xl font-black uppercase text-primary flex items-center gap-2">
                <ImageIcon className="w-5 h-5" /> Brand Logo Manager
              </CardTitle>
              <CardDescription className="text-muted-foreground">
                Upload and configure the primary website logo and secondary branding assets.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-8">
              
              {/* Site Header Logo */}
              <div className="flex flex-col sm:flex-row items-center gap-6 bg-black/50 p-6 rounded-2xl border border-border">
                <div className="w-32 h-32 bg-background border border-border rounded-2xl flex items-center justify-center relative overflow-hidden shrink-0">
                  <Image
                    src={formData.branding.siteLogoUrl || '/benchedlogo.png'}
                    alt="Website Site Logo"
                    fill
                    sizes="(max-width: 768px) 100vw, 128px"
                    className="object-contain p-2"
                  />
                </div>

                <div className="space-y-4 flex-grow w-full">
                  <div className="space-y-1">
                    <Label className="font-bold text-sm text-primary uppercase tracking-wider">Website Site Logo</Label>
                    <p className="text-xs text-muted-foreground">This is the main website logo displayed in the header, footer, and navigation. (Max 2MB).</p>
                  </div>

                  <div className="flex items-center gap-3">
                    <label className="cursor-pointer bg-primary text-primary-foreground font-black uppercase text-xs px-4 py-2.5 rounded-lg flex items-center gap-2 hover:bg-primary/90 transition">
                      {isUploadingSiteLogo ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                      {isUploadingSiteLogo ? 'Uploading...' : 'Choose File'}
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleSiteLogoUpload}
                        disabled={isUploadingSiteLogo}
                        className="hidden"
                      />
                    </label>
                    <Input
                      value={formData.branding.siteLogoUrl || ''}
                      onChange={(e) => handleBrandingChange('siteLogoUrl', e.target.value)}
                      placeholder="Or enter image URL (e.g. /benchedlogo.png)"
                      className="bg-background border-border font-mono text-xs flex-grow"
                    />
                  </div>
                </div>
              </div>

              {/* Secondary Brand Image */}
              <div className="flex flex-col sm:flex-row items-center gap-6 bg-black/50 p-6 rounded-2xl border border-border">
                <div className="w-32 h-32 bg-background border border-border rounded-2xl flex items-center justify-center relative overflow-hidden shrink-0">
                  <Image
                    src={formData.branding.logoUrl || '/benched.png'}
                    alt="Secondary Brand Image"
                    fill
                    sizes="(max-width: 768px) 100vw, 128px"
                    className="object-contain p-2"
                  />
                </div>

                <div className="space-y-4 flex-grow w-full">
                  <div className="space-y-1">
                    <Label className="font-bold text-sm text-foreground/80 uppercase tracking-wider">Secondary Brand Image</Label>
                    <p className="text-xs text-muted-foreground">Used for secondary branding contexts, court graphics, or generic brand placement. (Max 2MB).</p>
                  </div>

                  <div className="flex items-center gap-3">
                    <label className="cursor-pointer bg-muted text-foreground font-black uppercase text-xs px-4 py-2.5 rounded-lg flex items-center gap-2 hover:bg-secondary transition">
                      {isUploadingLogo ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                      {isUploadingLogo ? 'Uploading...' : 'Choose File'}
                      <input
                        type="file"
                        accept="image/*"
                        onChange={handleLogoUpload}
                        disabled={isUploadingLogo}
                        className="hidden"
                      />
                    </label>
                    <Input
                      value={formData.branding.logoUrl || ''}
                      onChange={(e) => handleBrandingChange('logoUrl', e.target.value)}
                      placeholder="Or enter image URL (e.g. /benched.png)"
                      className="bg-background border-border font-mono text-xs flex-grow"
                    />
                  </div>
                </div>
              </div>

            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 2: HERO SECTION EDITOR */}
        <TabsContent value="hero" className="space-y-6">
          <Card className="bg-card border-border text-foreground">
            <CardHeader>
              <CardTitle className="text-xl font-black uppercase text-primary flex items-center gap-2">
                <Type className="w-5 h-5" /> Front Hero Banner Settings
              </CardTitle>
              <CardDescription className="text-muted-foreground">
                Update the main H1 headline, subheadings, and action buttons on the home screen.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
              
              {/* Headlines */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label className="font-bold text-xs uppercase tracking-wider text-foreground/80">H1 Headline Line 1</Label>
                  <Input
                    value={formData.hero.h1TitleLine1}
                    onChange={(e) => handleHeroChange('h1TitleLine1', e.target.value)}
                    className="bg-background border-border font-bold"
                  />
                </div>

                <div className="space-y-2">
                  <Label className="font-bold text-xs uppercase tracking-wider text-foreground/80">H1 Headline Line 2 (Gradient Highlight)</Label>
                  <Input
                    value={formData.hero.h1TitleLine2}
                    onChange={(e) => handleHeroChange('h1TitleLine2', e.target.value)}
                    className="bg-background border-border font-bold text-primary"
                  />
                </div>
              </div>

              {/* Subtitles */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label className="font-bold text-xs uppercase tracking-wider text-foreground/80">Subtitle Line 1</Label>
                  <Input
                    value={formData.hero.subText1}
                    onChange={(e) => handleHeroChange('subText1', e.target.value)}
                    className="bg-background border-border"
                  />
                </div>

                <div className="space-y-2">
                  <Label className="font-bold text-xs uppercase tracking-wider text-foreground/80">Subtitle Line 2 (Highlighted Text)</Label>
                  <Input
                    value={formData.hero.subText2}
                    onChange={(e) => handleHeroChange('subText2', e.target.value)}
                    className="bg-background border-border"
                  />
                </div>
              </div>

              {/* Hero CTA Buttons */}
              <div className="space-y-4 pt-4 border-t border-border">
                <Label className="font-black text-sm uppercase tracking-wider text-primary">Hero CTA Buttons & Links</Label>
                
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  {formData.hero.buttons.map((btn, idx) => (
                    <div key={btn.id || idx} className="bg-black/50 p-4 rounded-xl border border-border space-y-3">
                      <div className="flex justify-between items-center">
                        <span className="font-bold text-xs text-muted-foreground">Button #{idx + 1}</span>
                        <input
                          type="color"
                          value={btn.bgColor.startsWith('#') ? btn.bgColor : '#f26c0d'}
                          onChange={(e) => handleHeroButtonChange(idx, 'bgColor', e.target.value)}
                          className="w-6 h-6 rounded cursor-pointer border-0"
                          title="Button Background Color"
                        />
                      </div>

                      <div className="space-y-1">
                        <Label className="text-[10px] uppercase text-muted-foreground">Button Label</Label>
                        <Input
                          value={btn.label}
                          onChange={(e) => handleHeroButtonChange(idx, 'label', e.target.value)}
                          className="bg-background border-border text-xs font-bold"
                        />
                      </div>

                      <div className="space-y-1">
                        <Label className="text-[10px] uppercase text-muted-foreground">Link Target URL</Label>
                        <Input
                          value={btn.href}
                          onChange={(e) => handleHeroButtonChange(idx, 'href', e.target.value)}
                          className="bg-background border-border text-xs font-mono"
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 3: DRAG & DROP HOMEPAGE SECTIONS */}
        <TabsContent value="sections" className="space-y-6">
          <Card className="bg-card border-border text-foreground">
            <CardHeader>
              <CardTitle className="text-xl font-black uppercase text-primary flex items-center gap-2">
                <Layers className="w-5 h-5" /> Drag & Re-order Homepage Sections
              </CardTitle>
              <CardDescription className="text-muted-foreground">
                Easily modify "Shop the Lineup", "The Card Room", and "The Vault". Update categories, images, links, and layout styling.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-8">
              
              {formData.sections.map((sec, secIdx) => (
                <div 
                  key={sec.id || secIdx} 
                  className="bg-black/60 border border-border rounded-2xl p-6 space-y-6 relative hover:border-border transition shadow-xl"
                >
                  {/* Section Title & Re-order Controls */}
                  <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 pb-4 border-b border-border">
                    <div className="flex items-center gap-3">
                      <div className="flex items-center gap-1">
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => moveSection(secIdx, 'up')}
                          disabled={secIdx === 0}
                          className="h-8 w-8 text-muted-foreground hover:text-foreground"
                        >
                          <MoveUp className="w-4 h-4" />
                        </Button>
                        <Button
                          size="icon"
                          variant="ghost"
                          onClick={() => moveSection(secIdx, 'down')}
                          disabled={secIdx === formData.sections.length - 1}
                          className="h-8 w-8 text-muted-foreground hover:text-foreground"
                        >
                          <MoveDown className="w-4 h-4" />
                        </Button>
                      </div>
                      <h3 className="text-lg font-black uppercase text-foreground flex items-center gap-2">
                        <span>Section #{secIdx + 1}:</span>
                        <span className="text-primary">{sec.title}</span>
                      </h3>
                    </div>

                    <div className="flex items-center gap-4">
                      <div className="flex items-center gap-2">
                        <Label className="text-xs text-muted-foreground font-bold uppercase">Section Enabled</Label>
                        <Switch
                          checked={sec.enabled}
                          onCheckedChange={(checked) => updateSection(secIdx, { enabled: checked })}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Section Metadata Inputs */}
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold uppercase text-foreground/80">Section Title</Label>
                      <Input
                        value={sec.title}
                        onChange={(e) => updateSection(secIdx, { title: e.target.value })}
                        className="bg-background border-border font-bold text-sm"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold uppercase text-foreground/80">Section Subtitle</Label>
                      <Input
                        value={sec.subtitle || ''}
                        onChange={(e) => updateSection(secIdx, { subtitle: e.target.value })}
                        className="bg-background border-border text-sm"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <Label className="text-xs font-bold uppercase text-foreground/80">Custom CSS Classes / Styling</Label>
                      <Input
                        value={sec.customClasses || ''}
                        onChange={(e) => updateSection(secIdx, { customClasses: e.target.value })}
                        placeholder="e.g. py-16 bg-background border-t"
                        className="bg-background border-border text-xs font-mono"
                      />
                    </div>
                  </div>

                  {/* Category Card Items */}
                  <div className="space-y-4 pt-4 border-t border-border">
                    <div className="flex justify-between items-center">
                      <Label className="font-bold text-xs uppercase tracking-wider text-muted-foreground">
                        Category Cards ({sec.items.length} Items)
                      </Label>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => addItemToSection(secIdx)}
                        className="h-8 text-xs border-primary/40 text-primary hover:bg-primary/10"
                      >
                        <Plus className="w-3.5 h-3.5 mr-1" /> Add Category Card
                      </Button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                      {sec.items.map((item, itemIdx) => (
                        <div key={item.id || itemIdx} className="bg-background p-4 rounded-xl border border-border space-y-3 relative group">
                          <Button
                            size="icon"
                            variant="ghost"
                            onClick={() => removeItemFromSection(secIdx, itemIdx)}
                            className="h-6 w-6 absolute top-2 right-2 text-muted-foreground hover:text-red-600 opacity-80 group-hover:opacity-100"
                            title="Remove Card"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </Button>

                          <div className="space-y-1">
                            <Label className="text-[10px] uppercase text-muted-foreground">Name / Label</Label>
                            <Input
                              value={item.name}
                              onChange={(e) => updateSectionItem(secIdx, itemIdx, 'name', e.target.value)}
                              className="bg-background border-border text-xs font-bold"
                            />
                          </div>

                          <div className="space-y-1">
                            <Label className="text-[10px] uppercase text-muted-foreground">Link Target (href)</Label>
                            <Input
                              value={item.href}
                              onChange={(e) => updateSectionItem(secIdx, itemIdx, 'href', e.target.value)}
                              className="bg-background border-border text-xs font-mono"
                            />
                          </div>

                          <div className="grid grid-cols-2 gap-2">
                            <div className="space-y-1">
                              <Label className="text-[10px] uppercase text-muted-foreground">Logo SVG / Image URL</Label>
                              <Input
                                value={item.logo || ''}
                                onChange={(e) => updateSectionItem(secIdx, itemIdx, 'logo', e.target.value)}
                                placeholder="/brand-logos/..."
                                className="bg-background border-border text-[10px] font-mono"
                              />
                            </div>
                            <div className="space-y-1">
                              <Label className="text-[10px] uppercase text-muted-foreground">Icon Name (Lucide)</Label>
                              <Input
                                value={item.iconName || ''}
                                onChange={(e) => updateSectionItem(secIdx, itemIdx, 'iconName', e.target.value)}
                                placeholder="Coins, Zap..."
                                className="bg-background border-border text-[10px] font-mono"
                              />
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                </div>
              ))}

            </CardContent>
          </Card>
        </TabsContent>

        {/* TAB 4: NAVIGATION MENU BUILDER */}
        <TabsContent value="menus" className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            
            {/* Quick Add Panel */}
            <div className="space-y-6 lg:col-span-1">
              <Card className="bg-card border-border text-foreground">
                <CardHeader>
                  <CardTitle className="text-lg font-black uppercase text-primary flex items-center gap-2">
                    <Plus className="w-5 h-5" /> Quick Add Pages
                  </CardTitle>
                  <CardDescription className="text-muted-foreground">
                    Click to add standard system pages directly to your navigation menu.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  {[
                    { label: 'Shoes', href: '/shoes' },
                    { label: 'Cards', href: '/cards' },
                    { label: 'Clubs', href: '/clubs' },
                    { label: 'Browse All', href: '/browse' },
                    { label: 'Top 10 Stores', href: '/top-stores' },
                    { label: 'Multi-Listing Deals', href: '/multilisting-deals' },
                    { label: 'How It Works', href: '/how-it-works' },
                  ].map((page) => (
                    <Button
                      key={page.href}
                      variant="outline"
                      onClick={() => addMenuItem(page.label, page.href)}
                      className="w-full justify-start border-border hover:border-primary/50 bg-black/50 hover:bg-primary/5 text-primary-foreground font-bold uppercase tracking-wider text-xs py-5 rounded-xl"
                    >
                      <Plus className="w-3.5 h-3.5 mr-2 text-primary" />
                      {page.label} <span className="ml-auto text-[10px] text-muted-foreground font-mono lowercase">{page.href}</span>
                    </Button>
                  ))}
                </CardContent>
              </Card>

              {/* Custom Link Form */}
              <Card className="bg-card border-border text-foreground">
                <CardHeader>
                  <CardTitle className="text-lg font-black uppercase text-primary flex items-center gap-2">
                    <LinkIcon className="w-5 h-5" /> Custom Menu Link
                  </CardTitle>
                  <CardDescription className="text-muted-foreground">
                    Create a custom navigation link.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <CustomLinkForm onAdd={addMenuItem} />
                </CardContent>
              </Card>
            </div>

            {/* Menu Structure List */}
            <div className="lg:col-span-2 space-y-6">
              <Card className="bg-card border-border text-foreground">
                <CardHeader>
                  <CardTitle className="text-xl font-black uppercase text-primary flex items-center gap-2">
                    <Layers className="w-5 h-5" /> Menu Layout Structure
                  </CardTitle>
                  <CardDescription className="text-muted-foreground">
                    Drag, reorder, show/hide, delete, and add nested sub-items to your navigation links.
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-6">
                  {(!formData.menus || formData.menus.length === 0) ? (
                    <div className="text-center py-12 text-muted-foreground font-bold uppercase tracking-wider text-xs">
                      No Menu Items Configured. Add some links to get started!
                    </div>
                  ) : (
                    formData.menus.map((menu, mIdx) => (
                      <div 
                        key={menu.id || mIdx}
                        className="bg-black/60 border border-border rounded-2xl p-5 space-y-4 relative hover:border-border transition shadow-lg"
                      >
                        {/* Top Action Bar */}
                        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3 pb-3 border-b border-border">
                          <div className="flex items-center gap-2">
                            <div className="flex items-center">
                              <Button
                                size="icon"
                                variant="ghost"
                                onClick={() => moveMenuItem(mIdx, 'up')}
                                disabled={mIdx === 0}
                                className="h-8 w-8 text-muted-foreground hover:text-foreground"
                              >
                                <MoveUp className="w-4 h-4" />
                              </Button>
                              <Button
                                size="icon"
                                variant="ghost"
                                onClick={() => moveMenuItem(mIdx, 'down')}
                                disabled={mIdx === formData.menus.length - 1}
                                className="h-8 w-8 text-muted-foreground hover:text-foreground"
                              >
                                <MoveDown className="w-4 h-4" />
                              </Button>
                            </div>
                            <span className="text-muted-foreground font-black text-xs uppercase">Link #{mIdx + 1}:</span>
                            <span className="font-black uppercase tracking-wider text-foreground text-sm">{menu.label || 'Unnamed Link'}</span>
                          </div>

                          <div className="flex items-center gap-4">
                            <div className="flex items-center gap-1.5">
                              <Label className="text-[10px] text-muted-foreground font-bold uppercase">Show in Menu</Label>
                              <Switch
                                checked={menu.enabled}
                                onCheckedChange={(checked) => updateMenuItem(mIdx, { enabled: checked })}
                              />
                            </div>
                            <Button
                              size="icon"
                              variant="ghost"
                              onClick={() => deleteMenuItem(mIdx)}
                              className="h-8 w-8 text-muted-foreground hover:text-red-600"
                            >
                              <Trash2 className="w-4 h-4" />
                            </Button>
                          </div>
                        </div>

                        {/* Form Inputs */}
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                          <div className="space-y-1.5">
                            <Label className="text-xs font-bold uppercase text-foreground/80">Link Label</Label>
                            <Input
                              value={menu.label}
                              onChange={(e) => updateMenuItem(mIdx, { label: e.target.value })}
                              className="bg-background border-border font-bold"
                            />
                          </div>
                          <div className="space-y-1.5">
                            <Label className="text-xs font-bold uppercase text-foreground/80">Link Path / URL</Label>
                            <Input
                              value={menu.href}
                              onChange={(e) => updateMenuItem(mIdx, { href: e.target.value })}
                              className="bg-background border-border font-mono text-xs"
                            />
                          </div>
                        </div>

                        {/* Nested Dropdown Sub-links */}
                        <div className="space-y-3 pt-3 border-t border-border bg-background/40 p-4 rounded-xl">
                          <div className="flex justify-between items-center">
                            <Label className="font-bold text-xs uppercase tracking-wider text-muted-foreground">
                              Sub-Menu Dropdown Items ({menu.subItems?.length || 0})
                            </Label>
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => addMenuItemSubItem(mIdx)}
                              className="h-7 text-[10px] border-primary/40 text-primary hover:bg-primary/10 px-3 font-bold uppercase tracking-wider"
                            >
                              <Plus className="w-3 h-3 mr-1" /> Add Dropdown Link
                            </Button>
                          </div>

                          {menu.subItems && menu.subItems.length > 0 && (
                            <div className="space-y-2">
                              {menu.subItems.map((sub, sIdx) => (
                                <div key={sIdx} className="flex gap-3 items-center bg-black/60 p-3 rounded-lg border border-border">
                                  <div className="grid grid-cols-2 gap-3 flex-grow">
                                    <Input
                                      value={sub.label}
                                      onChange={(e) => updateMenuItemSubItem(mIdx, sIdx, 'label', e.target.value)}
                                      placeholder="Sub-Link Label"
                                      className="bg-background border-border text-xs font-bold"
                                    />
                                    <Input
                                      value={sub.href}
                                      onChange={(e) => updateMenuItemSubItem(mIdx, sIdx, 'href', e.target.value)}
                                      placeholder="Sub-Link Path (e.g. /browse)"
                                      className="bg-background border-border text-xs font-mono"
                                    />
                                  </div>
                                  <Button
                                    size="icon"
                                    variant="ghost"
                                    onClick={() => deleteMenuItemSubItem(mIdx, sIdx)}
                                    className="h-8 w-8 text-muted-foreground hover:text-red-600 shrink-0"
                                  >
                                    <Trash2 className="w-3.5 h-3.5" />
                                  </Button>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>

                      </div>
                    ))
                  )}
                </CardContent>
              </Card>
            </div>

          </div>
        </TabsContent>

        <TabsContent value="footer" className="space-y-6">
          <FooterFontsSettings value={formData} onChange={handleExtraChange} />
        </TabsContent>
        <TabsContent value="seo" className="space-y-6">
          <SeoContentSettings value={formData} onChange={handleExtraChange} />
        </TabsContent>
        <TabsContent value="history" className="space-y-6">
          <HistoryPanel refreshKey={historyKey} onRestored={(c) => { setFormData(c); updatePreviewConfig(c); setHasDraft(false); }} />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function CustomLinkForm({ onAdd }: { onAdd: (label: string, href: string) => void }) {
  const [label, setLabel] = useState('');
  const [href, setHref] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!label || !href) return;
    onAdd(label, href);
    setLabel('');
    setHref('');
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-1">
        <Label className="text-xs font-bold uppercase text-foreground/80">Link Label</Label>
        <Input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="e.g. Help Center"
          required
          className="bg-background border-border font-bold"
        />
      </div>
      <div className="space-y-1">
        <Label className="text-xs font-bold uppercase text-foreground/80">Target Path / URL</Label>
        <Input
          value={href}
          onChange={(e) => setHref(e.target.value)}
          placeholder="e.g. /help"
          required
          className="bg-background border-border font-mono text-xs"
        />
      </div>
      <Button
        type="submit"
        className="w-full bg-primary text-primary-foreground font-black uppercase text-xs rounded-xl py-5"
      >
        Add Link to Menu
      </Button>
    </form>
  );
}
