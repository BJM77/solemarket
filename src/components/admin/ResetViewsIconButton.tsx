'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, RotateCcw } from 'lucide-react';
import { useUser } from '@/firebase';
import { useToast } from '@/hooks/use-toast';
import { resetAllProductViewsAction } from '@/app/actions/admin/reset-views';

export function ResetViewsIconButton() {
  const { user } = useUser();
  const { toast } = useToast();
  const router = useRouter();
  const [resetting, setResetting] = useState(false);

  const handleReset = async (e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    if (!user || resetting) return;
    const confirmed = window.confirm(
      'Reset view counts to 0 on ALL product listings? This cannot be undone.'
    );
    if (!confirmed) return;

    setResetting(true);
    try {
      const idToken = await user.getIdToken();
      const res = await resetAllProductViewsAction(idToken);
      if (res.success) {
        toast({
          title: 'Product views reset',
          description: `Reset views to 0 on ${res.count} listing${res.count === 1 ? '' : 's'}.`,
        });
        router.refresh();
      } else {
        toast({
          title: 'Reset failed',
          description: res.error,
          variant: 'destructive',
        });
      }
    } catch (err: any) {
      toast({
        title: 'Reset failed',
        description: err?.message || 'Unexpected error.',
        variant: 'destructive',
      });
    } finally {
      setResetting(false);
    }
  };

  return (
    <button
      type="button"
      onClick={handleReset}
      disabled={resetting}
      title="Reset all product listing views to 0"
      aria-label="Reset all product listing views to 0"
      className="inline-flex items-center justify-center h-7 w-7 rounded-md text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors disabled:opacity-50"
    >
      {resetting ? (
        <Loader2 className="h-3.5 w-3.5 animate-spin" />
      ) : (
        <RotateCcw className="h-3.5 w-3.5" />
      )}
    </button>
  );
}
