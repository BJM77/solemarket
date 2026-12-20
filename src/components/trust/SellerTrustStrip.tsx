'use client';

import { BadgeCheck, Calendar, Camera, Mail, Phone, ShoppingBag } from 'lucide-react';
import { cn } from '@/lib/utils/ui';

export interface SellerTrustProps {
  emailVerified?: boolean;
  phoneVerified?: boolean;
  idVerified?: boolean;
  completedSalesCount?: number;
  exifVerified?: boolean;
  memberSince?: string | number | Date | null;
  className?: string;
}

function formatMemberYear(value: SellerTrustProps['memberSince']): string | null {
  if (!value) return null;
  const d =
    value instanceof Date
      ? value
      : typeof value === 'number'
        ? new Date(value)
        : new Date(String(value));
  const year = d.getFullYear();
  return Number.isFinite(year) && year >= 2020 && year <= 2100 ? String(year) : null;
}

export function SellerTrustStrip({
  emailVerified,
  phoneVerified,
  idVerified,
  completedSalesCount = 0,
  exifVerified,
  memberSince,
  className,
}: SellerTrustProps) {
  const year = formatMemberYear(memberSince);
  const badges = [
    emailVerified && {
      key: 'email',
      icon: Mail,
      label: 'Email Verified',
      title: 'Seller email address has been verified.',
      cls: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
    },
    phoneVerified && {
      key: 'phone',
      icon: Phone,
      label: 'Mobile Verified',
      title: 'Australian mobile number (+61) verified.',
      cls: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
    },
    idVerified && {
      key: 'id',
      icon: BadgeCheck,
      label: 'ID Verified',
      title: 'Seller identity verified by Benched.',
      cls: 'border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300',
    },
    completedSalesCount >= 1 && {
      key: 'sales',
      icon: ShoppingBag,
      label: `${completedSalesCount} Completed ${completedSalesCount === 1 ? 'Sale' : 'Sales'}`,
      title: `${completedSalesCount} verified completed sale(s) on Benched.`,
      cls: 'border-border bg-muted/60 text-foreground',
    },
    exifVerified && {
      key: 'exif',
      icon: Camera,
      label: 'Photo Location & Date Verified',
      title:
        'Metadata confirmed this photo was taken recently in Australia, then permanently stripped to protect seller privacy.',
      cls: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
    },
    year && {
      key: 'member',
      icon: Calendar,
      label: `Member since ${year}`,
      title: `Joined Benched in ${year}.`,
      cls: 'border-border bg-muted/40 text-muted-foreground',
    },
  ].filter(Boolean) as {
    key: string;
    icon: typeof Mail;
    label: string;
    title: string;
    cls: string;
  }[];

  if (badges.length === 0) return null;

  return (
    <div
      className={cn('flex flex-wrap items-center gap-1.5', className)}
      aria-label="Seller trust verification badges"
    >
      {badges.map(({ key, icon: Icon, label, title, cls }) => (
        <span
          key={key}
          title={title}
          className={cn(
            'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold leading-tight whitespace-nowrap',
            cls
          )}
        >
          <Icon className="h-3 w-3 shrink-0" />
          {label}
        </span>
      ))}
    </div>
  );
}
