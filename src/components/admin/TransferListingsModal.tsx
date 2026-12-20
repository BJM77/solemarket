'use client';

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowRightLeft, Loader2, Search, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useUser } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import {
  listTransferTargetsAction,
  transferListingsAction,
  type TransferTargetUser,
} from '@/app/actions/admin/transfer-listings';

interface Props {
  open: boolean;
  onClose: () => void;
  productIds: string[];
  label?: string;
  onTransferred?: (count: number, targetName: string) => void;
}

export function TransferListingsModal({
  open,
  onClose,
  productIds,
  label,
  onTransferred,
}: Props) {
  const { user } = useUser();
  const { toast } = useToast();
  const [users, setUsers] = useState<TransferTargetUser[]>([]);
  const [loadingUsers, setLoadingUsers] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedUid, setSelectedUid] = useState<string>('');
  const [transferring, setTransferring] = useState(false);

  useEffect(() => {
    if (!open || !user) return;
    let cancelled = false;
    setLoadingUsers(true);
    setSelectedUid('');
    (async () => {
      try {
        const token = await user.getIdToken();
        const res = await listTransferTargetsAction(token);
        if (!cancelled) {
          if (res.success) setUsers(res.users);
          else toast({ title: 'Could not load users', description: res.error, variant: 'destructive' });
        }
      } catch (e: any) {
        if (!cancelled) toast({ title: 'Error', description: e?.message, variant: 'destructive' });
      } finally {
        if (!cancelled) setLoadingUsers(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, user, toast]);

  if (!open || typeof document === 'undefined') return null;

  const q = search.trim().toLowerCase();
  const filtered = q
    ? users.filter(
        (u) =>
          u.displayName.toLowerCase().includes(q) ||
          u.email.toLowerCase().includes(q) ||
          (u.storeName || '').toLowerCase().includes(q)
      )
    : users;

  const handleConfirm = async () => {
    if (!user || !selectedUid || productIds.length === 0) return;
    setTransferring(true);
    try {
      const token = await user.getIdToken();
      const res = await transferListingsAction(token, productIds, selectedUid);
      if (res.success) {
        toast({
          title: 'Listings transferred',
          description: `Transferred ${res.count} listing${res.count === 1 ? '' : 's'} to ${res.targetName}.`,
        });
        onTransferred?.(res.count, res.targetName);
        onClose();
      } else {
        toast({ title: 'Transfer failed', description: res.error, variant: 'destructive' });
      }
    } catch (e: any) {
      toast({ title: 'Transfer failed', description: e?.message, variant: 'destructive' });
    } finally {
      setTransferring(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[100] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-border bg-background text-foreground p-5 shadow-2xl space-y-4"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2 border-b border-border pb-3">
          <div className="flex items-center gap-2 min-w-0">
            <ArrowRightLeft className="h-5 w-5 text-primary shrink-0" />
            <div className="min-w-0">
              <h2 className="text-base font-black tracking-tight truncate">
                Transfer {productIds.length === 1 ? 'Listing' : `${productIds.length} Listings`}
              </h2>
              {label && <p className="text-xs text-muted-foreground truncate">{label}</p>}
            </div>
          </div>
          <Button type="button" size="icon" variant="ghost" onClick={onClose} className="h-8 w-8 shrink-0">
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="relative">
          <Search className="h-4 w-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <Input
            placeholder="Search user by name or email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 h-9"
          />
        </div>

        <div className="max-h-60 overflow-y-auto rounded-xl border border-border divide-y divide-border/60">
          {loadingUsers ? (
            <div className="p-6 flex items-center justify-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading users...
            </div>
          ) : filtered.length === 0 ? (
            <div className="p-6 text-center text-xs text-muted-foreground">No matching users found.</div>
          ) : (
            filtered.map((u) => (
              <button
                key={u.uid}
                type="button"
                onClick={() => setSelectedUid(u.uid)}
                className={`w-full text-left px-3 py-2.5 text-xs transition-colors flex items-center justify-between gap-2 ${
                  selectedUid === u.uid ? 'bg-primary/15 text-foreground' : 'hover:bg-muted/60'
                }`}
              >
                <div className="min-w-0">
                  <div className="font-bold truncate">{u.displayName}</div>
                  <div className="text-[11px] text-muted-foreground truncate">{u.email || u.uid}</div>
                </div>
                {selectedUid === u.uid && (
                  <span className="shrink-0 rounded-full bg-primary text-primary-foreground px-2 py-0.5 text-[10px] font-bold">
                    Selected
                  </span>
                )}
              </button>
            ))
          )}
        </div>

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button type="button" size="sm" variant="outline" onClick={onClose} disabled={transferring}>
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!selectedUid || transferring}
            onClick={() => void handleConfirm()}
          >
            {transferring && <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />}
            Transfer Now
          </Button>
        </div>
      </div>
    </div>,
    document.body
  );
}
