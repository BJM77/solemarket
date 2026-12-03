'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { Loader2, Pencil, Trash2 } from 'lucide-react';
import type { Product } from '@/lib/types';
import { useUser } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import { getIdTokenLazy as getCurrentUserIdToken } from '@/lib/firebase/lazy';
import { deleteListing } from '@/app/actions/seller/seller-actions';
import { Button } from '@/components/ui/button';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { canShowListingOwnerActions, getListingEditHref } from '@/lib/listings/owner-actions';
import { cn } from '@/lib/utils/ui';

const iconButtonClass =
  'h-9 w-9 rounded-full bg-black/50 backdrop-blur-sm border-none text-white shadow-md hover:bg-black/70 hover:text-white';

type OwnerActionsState = {
  show: boolean;
  editHref: string;
  isDeleting: boolean;
  confirmOpen: boolean;
  setConfirmOpen: (open: boolean) => void;
  handleConfirmDelete: (e: React.MouseEvent) => void;
};

export function useListingOwnerActions(product: Product, onDeleted?: () => void): OwnerActionsState {
  const { user, isUserLoading } = useUser();
  const { toast } = useToast();
  const [mounted, setMounted] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  const show = canShowListingOwnerActions({
    authReady: mounted && !isUserLoading,
    user,
    sellerId: product.sellerId,
    status: product.status,
  });

  const handleConfirmDelete = async (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!show) return;
    setIsDeleting(true);
    try {
      const idToken = await getCurrentUserIdToken();
      if (!idToken) throw new Error('Authentication session expired.');
      const result = await deleteListing(idToken, product.id);
      if (!result.success) throw new Error(result.error || 'Failed to delete listing');
      toast({
        title: 'Listing deleted',
        description: `"${product.title}" has been removed.`,
      });
      onDeleted?.();
    } catch (error: any) {
      toast({
        variant: 'destructive',
        title: 'Deletion failed',
        description: error?.message || 'An error occurred.',
      });
    } finally {
      setIsDeleting(false);
      setConfirmOpen(false);
    }
  };

  return {
    show,
    editHref: getListingEditHref(product),
    isDeleting,
    confirmOpen,
    setConfirmOpen,
    handleConfirmDelete,
  };
}

export function ListingOwnerEditButton({
  href,
  className,
}: {
  href: string;
  className?: string;
}) {
  return (
    <Button asChild variant="secondary" size="icon" className={cn(iconButtonClass, className)}>
      <Link
        href={href}
        aria-label="Edit listing"
        data-testid="listing-card-edit"
        title="Edit listing"
        onClick={(e) => e.stopPropagation()}
      >
        <Pencil className="h-4 w-4" />
      </Link>
    </Button>
  );
}

export function ListingOwnerDeleteButton({
  onClick,
  isDeleting,
  className,
}: {
  onClick: (e: React.MouseEvent<HTMLButtonElement>) => void;
  isDeleting?: boolean;
  className?: string;
}) {
  return (
    <Button
      type="button"
      variant="secondary"
      size="icon"
      className={cn(iconButtonClass, className)}
      aria-label="Delete listing"
      data-testid="listing-card-delete"
      title="Delete listing"
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onClick(e);
      }}
      disabled={isDeleting}
    >
      {isDeleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
    </Button>
  );
}

export function ListingOwnerDeleteDialog({
  title,
  open,
  onOpenChange,
  onConfirm,
}: {
  title: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (e: React.MouseEvent) => void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent onClick={(e) => e.stopPropagation()}>
        <AlertDialogHeader>
          <AlertDialogTitle>Delete this listing?</AlertDialogTitle>
          <AlertDialogDescription>
            &ldquo;{title}&rdquo; will be removed from the site. An admin can still recover it.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={(e) => e.stopPropagation()}>Cancel</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm} className="bg-red-600 hover:bg-red-700">
            Delete
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/**
 * Overlay icons on a listing image: pen at the top-left, trash at the top-right.
 * Renders nothing until auth has resolved, so cached HTML stays anonymous.
 */
export function ListingOwnerImageActions({
  product,
  onDeleted,
  className,
}: {
  product: Product;
  onDeleted?: () => void;
  className?: string;
}) {
  const actions = useListingOwnerActions(product, onDeleted);
  if (!actions.show) return null;

  return (
    <div className={className}>
      <div className="absolute top-2 left-2 z-40" onClick={(e) => e.stopPropagation()}>
        <ListingOwnerEditButton href={actions.editHref} />
      </div>
      <div className="absolute top-2 right-2 z-40" onClick={(e) => e.stopPropagation()}>
        <ListingOwnerDeleteButton
          onClick={() => actions.setConfirmOpen(true)}
          isDeleting={actions.isDeleting}
        />
      </div>
      <ListingOwnerDeleteDialog
        title={product.title}
        open={actions.confirmOpen}
        onOpenChange={actions.setConfirmOpen}
        onConfirm={actions.handleConfirmDelete}
      />
    </div>
  );
}

/** Compact/list row: the same two icons, laid out inline. */
export function ListingOwnerInlineActions({
  product,
  onDeleted,
  className,
}: {
  product: Product;
  onDeleted?: () => void;
  className?: string;
}) {
  const actions = useListingOwnerActions(product, onDeleted);
  if (!actions.show) return null;

  return (
    <div className={cn('flex items-center gap-1 pointer-events-auto', className)} onClick={(e) => e.stopPropagation()}>
      <ListingOwnerEditButton href={actions.editHref} />
      <ListingOwnerDeleteButton
        onClick={() => actions.setConfirmOpen(true)}
        isDeleting={actions.isDeleting}
      />
      <ListingOwnerDeleteDialog
        title={product.title}
        open={actions.confirmOpen}
        onOpenChange={actions.setConfirmOpen}
        onConfirm={actions.handleConfirmDelete}
      />
    </div>
  );
}
