'use client';

import { useState } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { ArrowRight, ArrowUpCircle, Check, Layers, Loader2, Lock, Sparkles } from 'lucide-react';
import { useCart } from '@/context/CartContext';
import { useTierSettings } from '@/hooks/use-tier-settings';
import {
  BUNDLE_TIERS,
  TIER_LABEL,
  TIER_RANK,
  allowedItemTiersForPackage,
  canAddTierToPackage,
  computePackageSavings,
  isBundleTier,
  tierGroupFor,
  tierOfferText,
  type BundleTier,
} from '@/lib/tier-bundles';
import { formatPrice } from '@/lib/utils/format';
import { productCoverStyle } from '@/lib/images/focal-point';
import type { Product } from '@/lib/types';
import type { FixedPriceBundle } from '@/types/bundles';

interface MultiDealSelectionModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  product: Product;
  eligibleProducts: Product[];
  bundle?: FixedPriceBundle | null;
  loading?: boolean;
}

export function MultiDealSelectionModal({
  open,
  onOpenChange,
  product,
  eligibleProducts,
  bundle,
  loading = false,
}: MultiDealSelectionModalProps) {
  const router = useRouter();
  const { items, addItem, setIsCartOpen } = useCart();
  const tierSettings = useTierSettings();
  const group = tierGroupFor(product.category) || 'cards';
  const initialTier: BundleTier = isBundleTier(product.multiCardTier) ? product.multiCardTier : 'bronze';
  const [selectedTier, setSelectedTier] = useState<BundleTier>(initialTier);
  const [upgradePrompt, setUpgradePrompt] = useState<{ card: Product; targetTier: BundleTier } | null>(null);

  const rule = tierSettings[group] ? tierSettings[group][selectedTier] : null;
  const quotaTarget = bundle?.quantity || rule?.quantity || 5;
  const allowedTiers = allowedItemTiersForPackage(selectedTier);

  // Downward-mix: items from this seller whose tier is <= selectedTier
  const eligibleInCart = items.filter((it) => {
    if (it.sellerId !== product.sellerId) return false;
    const itTier = isBundleTier(it.multiCardTier) ? it.multiCardTier : null;
    if (!itTier) return false;
    return canAddTierToPackage(selectedTier, itTier);
  });

  const inCartCount = eligibleInCart.reduce((sum, it) => sum + (it.quantity || 1), 0);
  const remainingQuota = Math.max(0, quotaTarget - inCartCount);

  const currentPrices = eligibleInCart.flatMap((it) =>
    Array(Math.max(1, it.quantity || 1)).fill(Number(it.price || 0))
  );
  const currentSavings = rule ? computePackageSavings(currentPrices, rule) : null;

  const upgradeRule = upgradePrompt && tierSettings[group] ? tierSettings[group][upgradePrompt.targetTier] : null;
  const upgradedPrices = upgradePrompt
    ? [...currentPrices, Number(upgradePrompt.card.price || 0)]
    : currentPrices;
  const upgradedSavings = upgradeRule ? computePackageSavings(upgradedPrices, upgradeRule) : null;

  const handleCheckoutNow = () => {
    onOpenChange(false);
    router.push('/checkout');
  };

  const handleViewCart = () => {
    onOpenChange(false);
    setIsCartOpen(true);
  };

  const handleAddCard = (p: Product) => {
    const pTier = isBundleTier(p.multiCardTier) ? p.multiCardTier : null;
    if (pTier && !canAddTierToPackage(selectedTier, pTier)) {
      setUpgradePrompt({ card: p, targetTier: pTier });
      return;
    }
    setUpgradePrompt(null);
    addItem(p, 1);
  };

  const handleConfirmUpgrade = () => {
    if (!upgradePrompt) return;
    setSelectedTier(upgradePrompt.targetTier);
    addItem(upgradePrompt.card, 1);
    setUpgradePrompt(null);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] flex flex-col p-0 overflow-hidden rounded-2xl">
        <DialogHeader className="p-5 pb-3 border-b space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div>
              <DialogTitle className="text-lg font-black uppercase tracking-tight flex items-center gap-2">
                <Layers className="h-5 w-5 text-primary" />
                Build Your Best Deal
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground mt-0.5">
                {TIER_LABEL[selectedTier]} Package:{' '}
                {rule ? tierOfferText(rule) : bundle ? `${bundle.quantity} for $${bundle.price}` : ''}
                {' '}· Includes <b>{allowedTiers.map((t) => TIER_LABEL[t]).join(' + ')}</b> cards
              </DialogDescription>
            </div>
            <Badge className="bg-primary/10 text-primary border-primary/20 text-xs uppercase font-black px-2.5 py-1">
              {TIER_LABEL[selectedTier]}
            </Badge>
          </div>

          {/* Package Tier Switcher (downward-mix hierarchy) */}
          <div className="flex items-center gap-1.5 rounded-xl bg-muted/60 p-1">
            {BUNDLE_TIERS.map((t) => {
              const tRule = tierSettings[group]?.[t];
              const active = selectedTier === t;
              return (
                <button
                  key={t}
                  type="button"
                  onClick={() => {
                    setSelectedTier(t);
                    setUpgradePrompt(null);
                  }}
                  className={`flex-1 py-1.5 px-2 rounded-lg text-[11px] font-bold transition-colors ${
                    active
                      ? 'bg-primary text-primary-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {TIER_LABEL[t]}
                  {tRule ? ` · ${tierOfferText(tRule)}` : ''}
                </button>
              );
            })}
          </div>

          {/* Quota Progress & Live Savings Banner */}
          <div className="p-3 bg-muted/60 rounded-xl flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="space-y-0.5 min-w-0">
              <div className="font-bold text-foreground">
                {remainingQuota === 0 ? (
                  <span className="text-emerald-600 flex items-center gap-1">
                    <Check className="h-4 w-4" /> Package Ready! ({inCartCount} cards)
                  </span>
                ) : (
                  <span>
                    Add <b>{remainingQuota} more</b> eligible card{remainingQuota > 1 ? 's' : ''} to unlock {TIER_LABEL[selectedTier]} pricing
                  </span>
                )}
              </div>
              {currentSavings && currentSavings.savings > 0 && (
                <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 flex items-center gap-1">
                  <Sparkles className="h-3 w-3" />
                  Current savings on {TIER_LABEL[selectedTier]}: ${formatPrice(currentSavings.savings)} off (${formatPrice(currentSavings.packageTotal)} vs ${formatPrice(currentSavings.originalTotal)})
                </div>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <Button size="sm" variant="outline" className="h-8 text-xs font-bold" onClick={handleViewCart}>
                View Cart
              </Button>
              <Button size="sm" className="h-8 text-xs font-bold bg-primary hover:bg-primary/90 text-primary-foreground" onClick={handleCheckoutNow}>
                Checkout <ArrowRight className="ml-1 h-3.5 w-3.5" />
              </Button>
            </div>
          </div>

          {/* Upgrade Prompt when buyer selects a higher-tier card */}
          {upgradePrompt && upgradeRule && (
            <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs space-y-2">
              <div className="flex items-start gap-2">
                <ArrowUpCircle className="h-4 w-4 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <div className="font-black text-foreground">
                    Upgrade to {TIER_LABEL[upgradePrompt.targetTier]} Package to add this card
                  </div>
                  <p className="text-muted-foreground">
                    Your current <b>{TIER_LABEL[selectedTier]}</b> package only covers{' '}
                    {allowedTiers.map((t) => TIER_LABEL[t]).join(' + ')} cards. Switching to{' '}
                    <b>{TIER_LABEL[upgradePrompt.targetTier]}</b> ({tierOfferText(upgradeRule)}) lets you include{' '}
                    <b>{allowedItemTiersForPackage(upgradePrompt.targetTier).map((t) => TIER_LABEL[t]).join(' + ')}</b> cards together!
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-background/80 border border-border/60 px-3 py-2 text-[11px]">
                <div>
                  <span className="text-muted-foreground">Current ({TIER_LABEL[selectedTier]}): </span>
                  <span className="font-bold">${formatPrice(currentSavings?.savings ?? 0)} saved</span>
                </div>
                <div>
                  <span className="text-muted-foreground">New ({TIER_LABEL[upgradePrompt.targetTier]}): </span>
                  <span className="font-black text-emerald-700 dark:text-emerald-400">
                    ${formatPrice(upgradedSavings?.savings ?? 0)} saved
                  </span>
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => setUpgradePrompt(null)}>
                  Keep {TIER_LABEL[selectedTier]}
                </Button>
                <Button size="sm" className="h-7 text-xs font-bold" onClick={handleConfirmUpgrade}>
                  Upgrade to {TIER_LABEL[upgradePrompt.targetTier]} &amp; Add Card
                </Button>
              </div>
            </div>
          )}
        </DialogHeader>

        {/* Eligible Cards Grid */}
        <ScrollArea className="flex-1 p-5">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
              Cards from {product.sellerName || 'this seller'}
            </h3>
            <span className="text-[11px] text-muted-foreground">
              {eligibleProducts.length} available
            </span>
          </div>

          {loading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-6 w-6 animate-spin text-primary" />
            </div>
          ) : eligibleProducts.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground text-sm">
              <p>No other cards currently available in this deal tier from this seller.</p>
              <Button variant="outline" size="sm" className="mt-4" onClick={handleCheckoutNow}>
                Proceed to Checkout
              </Button>
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {eligibleProducts.map((p) => {
                const isSelected = items.some((it) => it.id === p.id);
                const pTier = isBundleTier(p.multiCardTier) ? p.multiCardTier : null;
                const needsUpgrade = Boolean(pTier && TIER_RANK[pTier] > TIER_RANK[selectedTier]);
                return (
                  <div
                    key={p.id}
                    className={`group border rounded-xl p-2.5 bg-card flex flex-col justify-between transition-colors ${
                      needsUpgrade ? 'border-amber-500/40' : 'border-border/70 hover:border-primary/40'
                    }`}
                  >
                    <div className="relative aspect-[5/7] w-full rounded-lg overflow-hidden bg-muted">
                      {p.imageUrls?.[0] ? (
                        <Image
                          src={p.imageUrls[0]}
                          alt={p.title}
                          fill
                          sizes="(max-width: 640px) 50vw, 33vw"
                          className="object-cover group-hover:scale-105 transition-transform"
                          style={productCoverStyle(p, 0)}
                        />
                      ) : null}
                      {pTier && (
                        <span className="absolute top-1.5 right-1.5 rounded bg-black/70 px-1.5 py-0.5 text-[9px] font-bold text-white uppercase">
                          {TIER_LABEL[pTier]}
                        </span>
                      )}
                    </div>
                    <div className="mt-2 min-w-0">
                      <p className="text-xs font-bold line-clamp-1 group-hover:text-primary transition-colors">
                        {p.title}
                      </p>
                      <p className="text-xs font-black text-primary mt-0.5">
                        ${formatPrice(p.price)}
                      </p>
                    </div>
                    <Button
                      size="sm"
                      variant={isSelected ? 'secondary' : needsUpgrade ? 'outline' : 'default'}
                      className="w-full mt-2 h-8 text-[11px] font-bold"
                      onClick={() => handleAddCard(p)}
                      disabled={isSelected}
                    >
                      {isSelected ? (
                        <>
                          <Check className="h-3 w-3 mr-1" /> Added
                        </>
                      ) : needsUpgrade && pTier ? (
                        <>
                          <Lock className="h-3 w-3 mr-1" /> Upgrade to {TIER_LABEL[pTier]}
                        </>
                      ) : (
                        '+ Add Card'
                      )}
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </ScrollArea>
      </DialogContent>
    </Dialog>
  );
}
