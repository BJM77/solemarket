'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import type { Product } from '@/lib/types';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Loader2, Check, X, ExternalLink, Lock, UserCheck } from 'lucide-react';
import { updateListing } from '@/app/actions/seller/seller-actions';
import {
  listTransferTargetsAction,
  transferListingsAction,
  type TransferTargetUser,
} from '@/app/actions/admin/transfer-listings';
import { getIdTokenLazy as getCurrentUserIdToken } from '@/lib/firebase/lazy';
import { useToast } from '@/hooks/use-toast';

interface InlineListingEditorProps {
  product: Product;
  isAdmin: boolean;
  fullEditHref: string;
  onClose: () => void;
  onSaved: (patch: Partial<Product>) => void;
}

const CONDITIONS = [
  'New',
  'Brand New',
  'Mint',
  'Near Mint',
  'Excellent',
  'Very Good',
  'Good',
  'Used',
  'Fair',
];

export function InlineListingEditor({
  product,
  isAdmin,
  fullEditHref,
  onClose,
  onSaved,
}: InlineListingEditorProps) {
  const { toast } = useToast();
  const [isSaving, setIsSaving] = useState(false);

  const [price, setPrice] = useState(product.price != null ? String(product.price) : '');
  const [isNegotiable, setIsNegotiable] = useState(product.isNegotiable !== false);
  const [floorPrice, setFloorPrice] = useState(product.floorPrice != null ? String(product.floorPrice) : '');
  const [autoAcceptPrice, setAutoAcceptPrice] = useState(
    product.autoAcceptPrice != null ? String(product.autoAcceptPrice) : ''
  );
  const [multiCardTier, setMultiCardTier] = useState<string>(product.multiCardTier || 'none');

  const [title, setTitle] = useState(product.title || '');
  const [condition, setCondition] = useState(product.condition || '');
  const [year, setYear] = useState(product.year != null ? String(product.year) : '');
  const [brand, setBrand] = useState(product.brand || product.manufacturer || '');
  const [size, setSize] = useState(product.size || '');
  const [description, setDescription] = useState(product.description || '');

  // Admin-only seller reassignment
  const [selectedSellerId, setSelectedSellerId] = useState(product.sellerId || '');
  const [sellerOptions, setSellerOptions] = useState<TransferTargetUser[]>([]);
  const [loadingSellers, setLoadingSellers] = useState(false);

  useEffect(() => {
    if (!isAdmin) return;
    let cancelled = false;
    setLoadingSellers(true);
    (async () => {
      try {
        const idToken = await getCurrentUserIdToken();
        if (!idToken || cancelled) return;
        const res = await listTransferTargetsAction(idToken);
        if (!cancelled && res.success) {
          setSellerOptions(res.users);
        }
      } catch {
        // Silently ignore if caller doesn't have super-admin transfer rights
      } finally {
        if (!cancelled) setLoadingSellers(false);
      }
    })();
    return () => { cancelled = true; };
  }, [isAdmin]);

  const isShoe = /shoe|sneaker|footwear|kick/i.test(`${product.category || ''} ${product.subCategory || ''}`);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsedPrice = Number(price);
    if (!Number.isFinite(parsedPrice) || parsedPrice <= 0) {
      toast({ title: 'Invalid price', description: 'Please enter a price greater than $0.', variant: 'destructive' });
      return;
    }

    const parsedFloor = floorPrice.trim() === '' ? null : Number(floorPrice);
    if (parsedFloor !== null && (!Number.isFinite(parsedFloor) || parsedFloor < 0)) {
      toast({ title: 'Invalid minimum offer', description: 'Enter a valid dollar amount or leave blank.', variant: 'destructive' });
      return;
    }

    const parsedAutoAccept = autoAcceptPrice.trim() === '' ? null : Number(autoAcceptPrice);
    if (parsedAutoAccept !== null && (!Number.isFinite(parsedAutoAccept) || parsedAutoAccept < 0)) {
      toast({ title: 'Invalid auto-accept price', description: 'Enter a valid dollar amount or leave blank.', variant: 'destructive' });
      return;
    }

    setIsSaving(true);
    try {
      const idToken = await getCurrentUserIdToken();
      if (!idToken) throw new Error('Please sign in again to save changes.');

      const payload: Record<string, any> = {
        price: parsedPrice,
        isNegotiable,
        floorPrice: parsedFloor,
        autoAcceptPrice: parsedAutoAccept,
        title: title.trim() || product.title,
        title_lowercase: (title.trim() || product.title).toLowerCase(),
        description: description.trim(),
        condition: condition || product.condition,
      };

      if (year.trim() !== '') {
        const yr = Number(year);
        payload.year = Number.isFinite(yr) ? yr : year.trim();
      }
      if (brand.trim() !== '') {
        payload.brand = brand.trim();
        payload.manufacturer = brand.trim();
      }
      if (isShoe && size.trim() !== '') {
        payload.size = size.trim();
      }
      if (isAdmin) {
        payload.multiCardTier = multiCardTier === 'none' ? null : multiCardTier;
      }

      const result = await updateListing(idToken, product.id, payload);
      if (!result.success) {
        throw new Error(result.error || 'Could not update listing.');
      }

      if (isAdmin && selectedSellerId && selectedSellerId !== product.sellerId) {
        const transferRes = await transferListingsAction(idToken, [product.id], selectedSellerId);
        if (!transferRes.success) {
          throw new Error(transferRes.error || 'Listing saved, but failed to reassign seller.');
        }
        payload.sellerId = selectedSellerId;
        payload.sellerName = transferRes.targetName;
      }

      toast({ title: 'Listing updated', description: 'Changes saved directly on the listing.' });
      onSaved(payload as Partial<Product>);
      onClose();
    } catch (err: any) {
      toast({ title: 'Update failed', description: err.message || 'Please try again.', variant: 'destructive' });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <form
      onSubmit={handleSave}
      className="rounded-2xl border border-primary/30 bg-card p-4 shadow-sm space-y-4 animate-in fade-in slide-in-from-top-2"
      data-testid="inline-listing-editor"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border/60 pb-2.5">
        <div>
          <h3 className="text-sm font-black uppercase tracking-wide">Quick Edit Listing</h3>
          <p className="text-[11px] text-muted-foreground">Updates save right here without leaving the page.</p>
        </div>
        <Button type="button" variant="ghost" size="icon" className="h-8 w-8 rounded-full" onClick={onClose} aria-label="Close quick editor">
          <X className="h-4 w-4" />
        </Button>
      </div>

      {/* Price & Offer Settings */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div className="space-y-1">
          <Label htmlFor="inline-price" className="text-xs font-bold uppercase tracking-wider">Price (AUD)</Label>
          <Input
            id="inline-price"
            type="number"
            min="0"
            step="0.01"
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            required
            className="h-9"
          />
        </div>

        <div className="flex items-center justify-between rounded-lg border border-border/70 px-3 h-9 sm:mt-5">
          <Label htmlFor="inline-offers" className="text-xs font-bold cursor-pointer">Accept Offers</Label>
          <Switch
            id="inline-offers"
            checked={isNegotiable}
            onCheckedChange={setIsNegotiable}
          />
        </div>
      </div>

      {isNegotiable && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-xl bg-muted/40 p-3 border border-border/60">
          <div className="space-y-1">
            <Label htmlFor="inline-floor" className="text-xs font-bold flex items-center gap-1">
              <Lock className="h-3 w-3 text-primary" /> Minimum Offer ($)
            </Label>
            <Input
              id="inline-floor"
              type="number"
              min="0"
              step="0.01"
              placeholder="Private — e.g. 25"
              value={floorPrice}
              onChange={(e) => setFloorPrice(e.target.value)}
              className="h-9 bg-background"
            />
            <p className="text-[10px] text-muted-foreground">Only visible to you. Offers below this are declined.</p>
          </div>
          <div className="space-y-1">
            <Label htmlFor="inline-auto-accept" className="text-xs font-bold">Auto-Accept ($) <span className="font-normal text-muted-foreground">(optional)</span></Label>
            <Input
              id="inline-auto-accept"
              type="number"
              min="0"
              step="0.01"
              placeholder="Leave blank to review manually"
              value={autoAcceptPrice}
              onChange={(e) => setAutoAcceptPrice(e.target.value)}
              className="h-9 bg-background"
            />
          </div>
        </div>
      )}

      {/* Package / Deal Tier & Seller (Admin / Super Admin only) */}
      {isAdmin && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label htmlFor="inline-tier" className="text-xs font-bold uppercase tracking-wider">Package / Deal Tier</Label>
            <Select value={multiCardTier} onValueChange={setMultiCardTier}>
              <SelectTrigger id="inline-tier" className="h-9">
                <SelectValue placeholder="Select tier" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">None (Standard Listing)</SelectItem>
                <SelectItem value="bronze">Bronze</SelectItem>
                <SelectItem value="silver">Silver</SelectItem>
                <SelectItem value="gold">Gold</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label htmlFor="inline-seller" className="text-xs font-bold uppercase tracking-wider flex items-center gap-1">
              <UserCheck className="h-3 w-3 text-primary" /> Seller (Admin)
            </Label>
            <Select
              value={selectedSellerId}
              onValueChange={setSelectedSellerId}
              disabled={loadingSellers || sellerOptions.length === 0}
            >
              <SelectTrigger id="inline-seller" className="h-9">
                <SelectValue placeholder={loadingSellers ? 'Loading sellers...' : (product.sellerName || 'Select seller')} />
              </SelectTrigger>
              <SelectContent>
                {sellerOptions.map((u) => {
                  const label = u.storeName
                    ? `${u.storeName} (${u.email || u.displayName})`
                    : (u.email ? `${u.displayName} (${u.email})` : u.displayName);
                  return (
                    <SelectItem key={u.uid} value={u.uid}>
                      {label}
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>
          </div>
        </div>
      )}

      {/* Listing Details */}
      <div className="space-y-3 pt-1 border-t border-border/60">
        <div className="space-y-1">
          <Label htmlFor="inline-title" className="text-xs font-bold uppercase tracking-wider">Title</Label>
          <Input id="inline-title" value={title} onChange={(e) => setTitle(e.target.value)} className="h-9" />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          <div className="space-y-1">
            <Label htmlFor="inline-condition" className="text-xs font-bold uppercase tracking-wider">Condition</Label>
            <Select value={condition || 'Near Mint'} onValueChange={setCondition}>
              <SelectTrigger id="inline-condition" className="h-9">
                <SelectValue placeholder="Condition" />
              </SelectTrigger>
              <SelectContent>
                {CONDITIONS.map((c) => (
                  <SelectItem key={c} value={c}>{c}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1">
            <Label htmlFor="inline-year" className="text-xs font-bold uppercase tracking-wider">Year</Label>
            <Input id="inline-year" value={year} onChange={(e) => setYear(e.target.value)} placeholder="e.g. 2024" className="h-9" />
          </div>

          <div className="space-y-1 col-span-2 sm:col-span-1">
            <Label htmlFor="inline-brand" className="text-xs font-bold uppercase tracking-wider">{isShoe ? 'Brand' : 'Manufacturer'}</Label>
            <Input id="inline-brand" value={brand} onChange={(e) => setBrand(e.target.value)} placeholder={isShoe ? 'Nike / Jordan' : 'Panini / Topps'} className="h-9" />
          </div>
        </div>

        {isShoe && (
          <div className="space-y-1 max-w-[160px]">
            <Label htmlFor="inline-size" className="text-xs font-bold uppercase tracking-wider">Size</Label>
            <Input id="inline-size" value={size} onChange={(e) => setSize(e.target.value)} placeholder="e.g. US 10" className="h-9" />
          </div>
        )}

        <div className="space-y-1">
          <Label htmlFor="inline-desc" className="text-xs font-bold uppercase tracking-wider">Description</Label>
          <Textarea
            id="inline-desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            className="text-sm resize-y"
          />
        </div>
      </div>

      <div className="flex items-center justify-between gap-2 pt-1">
        <Link
          href={fullEditHref}
          className="text-[11px] font-semibold text-muted-foreground hover:text-primary inline-flex items-center gap-1"
        >
          <ExternalLink className="h-3 w-3" /> Full edit page (photos)
        </Link>

        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={isSaving}>
            Cancel
          </Button>
          <Button type="submit" size="sm" disabled={isSaving} className="gap-1.5">
            {isSaving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />}
            Save Changes
          </Button>
        </div>
      </div>
    </form>
  );
}
