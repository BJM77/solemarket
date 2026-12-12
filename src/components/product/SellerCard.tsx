'use client';

import { Card, CardContent } from '@/components/ui/card';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Star, ShieldCheck, ChevronRight, MessageSquare, Phone } from 'lucide-react';
import { cn } from "@/lib/utils/ui";
import Link from 'next/link';
import type { UserProfile } from '@/lib/types';
import { useState } from 'react';
import { revealSellerPhone } from '@/app/actions/seller/public-seller';
import { getIdTokenLazy } from '@/lib/firebase/lazy';

interface SellerCardProps {
  seller: UserProfile;
  isPhoneRevealed: boolean;
  onStartConversation: () => void;
  onRevealPhone: () => void;
  sellerShopId: string;
}

export function SellerCard({
  seller,
  isPhoneRevealed,
  onStartConversation,
  onRevealPhone,
  sellerShopId
}: SellerCardProps) {
  // The number is fetched (rate limited) only when the buyer taps "Show Phone".
  const [phone, setPhone] = useState<string | null>(seller.phoneNumber || null);
  const hasPhone = !!seller.phoneNumber || (seller as { hasPhone?: boolean }).hasPhone === true;
  const handleReveal = async () => {
    onRevealPhone();
    if (!phone) {
      const token = await getIdTokenLazy().catch(() => null);
      const res = await revealSellerPhone(seller.id, token).catch(() => null);
      setPhone(res?.phoneNumber || null);
    }
  };
  return (
    <Card>
      <CardContent className="pt-6">
        <div className="flex items-center gap-3 mb-4">
          <Avatar className="h-12 w-12 border border-border">
            <AvatarImage src={seller.photoURL || ''} />
            <AvatarFallback>{seller.displayName?.[0]}</AvatarFallback>
          </Avatar>
          <div className="flex-1">
            <h3 className="font-black uppercase tracking-tight text-foreground flex items-center gap-1">
              {seller.displayName}
              {seller.isVerified && <ShieldCheck className="h-4 w-4 text-orange-700" />}
            </h3>
            <div className="flex items-center gap-3 mt-1">
              <div className="flex items-center gap-1">
                <Star className="h-4 w-4 fill-yellow-400 text-yellow-700" />
                <span className="text-sm font-bold text-foreground">{typeof seller.rating === 'number' ? seller.rating.toFixed(1) : 'N/A'}</span>
                <span className="text-xs text-muted-foreground">({seller.totalSales || 0} sales)</span>
              </div>
            </div>
          </div>
          <Button variant="outline" size="sm" asChild>
            <Link href={`/seller/${sellerShopId}`}>
              View Shop <ChevronRight className="w-4 h-4 ml-1" />
            </Link>
          </Button>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" size="sm" onClick={onStartConversation}>
            <MessageSquare className="h-4 w-4 mr-2" />
            Message
          </Button>
          {hasPhone && (
            <Button
              variant={isPhoneRevealed ? "secondary" : "default"}
              size="sm"
              onClick={handleReveal}
              className={cn(isPhoneRevealed ? "bg-emerald-500/10 text-emerald-700 border border-emerald-500/20" : "")}
            >
              <Phone className="h-4 w-4 mr-2" />
              {isPhoneRevealed ? (phone || '…') : "Show Phone"}
            </Button>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
