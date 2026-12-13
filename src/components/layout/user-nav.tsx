

"use client";

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useUser } from '@/firebase';
import { signOutLazy as signOutUser } from '@/lib/firebase/lazy';
import { useRouter, usePathname } from 'next/navigation';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { cn } from "@/lib/utils/ui";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Shield,
  Zap,
  User,
  LayoutDashboard,
  Heart,
  ShoppingBag,
  Tag,
  PlusCircle,
  LogOut,
  CreditCard,
  Camera, ScanLine,
  Coins,
  Footprints,
  Layers,
  BellRing,
  Sparkles,
  Download,
  Eye
} from 'lucide-react';
import { Switch } from '@/components/ui/switch';
import { useAdminShowAllViews } from '@/hooks/use-admin-show-all-views';
import { useUserPermissions } from '@/hooks/use-user-permissions';
import { currentPathAndQuery, withRedirectParam } from '@/lib/auth/sanitize-redirect';


export function UserNav() {
  const { user, isUserLoading } = useUser();
  const { canSell, isSuperAdmin } = useUserPermissions();
  const { showAllViews, setShowAllViews } = useAdminShowAllViews();
  const router = useRouter();
  const pathname = usePathname();

  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const [isPwaInstallable, setIsPwaInstallable] = useState(false);
  const [signInHref, setSignInHref] = useState(() => withRedirectParam('/sign-in', pathname));

  useEffect(() => {
    setSignInHref(withRedirectParam('/sign-in', currentPathAndQuery()));
  }, [pathname]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      if (window.deferredPrompt) {
        setDeferredPrompt(window.deferredPrompt);
        setIsPwaInstallable(true);
      }

      const handlePwaInstallable = () => {
        setDeferredPrompt(window.deferredPrompt);
        setIsPwaInstallable(true);
      };

      window.addEventListener('pwa-installable', handlePwaInstallable);

      window.addEventListener('appinstalled', () => {
        setIsPwaInstallable(false);
        setDeferredPrompt(null);
        window.deferredPrompt = null;
      });

      return () => {
        window.removeEventListener('pwa-installable', handlePwaInstallable);
      };
    }
  }, []);

  const handleInstallApp = async () => {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    console.log(`PWA: User install response: ${outcome}`);
    setDeferredPrompt(null);
    window.deferredPrompt = null;
    setIsPwaInstallable(false);
  };

  const handleSignOut = async () => {
    await signOutUser();
    router.push('/');
    router.refresh();
  };

  if (isUserLoading) {
    return (
      <>
        <Skeleton className="hidden lg:block h-9 w-[4.75rem] rounded-md" aria-hidden="true" />
        <Skeleton className="lg:hidden h-10 w-10 rounded-full" aria-hidden="true" />
      </>
    );
  }

  if (!user) {
    return (
      <>
        <Button
          asChild
          variant="outline"
          size="sm"
          className="hidden lg:inline-flex h-9 border-primary text-primary hover:bg-primary/10 font-semibold"
        >
          <Link href={signInHref}>Sign in</Link>
        </Button>
        <Button asChild variant="ghost" size="icon" className="lg:hidden h-10 w-10" aria-label="Sign in">
          <Link href={signInHref}>
            <User className="h-5 w-5" />
          </Link>
        </Button>
      </>
    );
  }

  const getInitials = (name?: string | null) => {
    if (!name) return 'U';
    const names = name.split(' ');
    if (names.length > 1) {
      return `${names[0][0]}${names[names.length - 1][0]}`;
    }
    return name[0];
  };

  const isActive = (path: string) => pathname === path;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" className="relative h-10 w-10 rounded-full focus-visible:ring-offset-0 focus-visible:ring-0">
          <Avatar className="h-10 w-10 border border-border/50">
            <AvatarImage src={user.photoURL || ''} alt={user.displayName || 'User'} className="object-cover" />
            <AvatarFallback className="bg-primary/5 text-primary font-bold">{getInitials(user.displayName)}</AvatarFallback>
          </Avatar>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-64 p-2 z-[60] max-h-[calc(100vh-5rem)] overflow-y-auto overscroll-contain" align="end" sideOffset={8} collisionPadding={12}>
        <DropdownMenuLabel className="font-normal p-2">
          <div className="flex flex-col space-y-1">
            <p className="text-sm font-bold leading-none truncate">{user.displayName || 'User'}</p>
            <p className="text-xs leading-none text-muted-foreground truncate">{user.email}</p>
          </div>
        </DropdownMenuLabel>
        <DropdownMenuSeparator className="my-2" />

        {isSuperAdmin && (
          <DropdownMenuGroup>
            <DropdownMenuItem asChild className={cn("cursor-pointer w-full py-2.5 rounded-lg mb-1", isActive('/admin') && "bg-accent text-accent-foreground")}>
              <Link href="/admin" className="flex items-center">
                <Shield className="mr-3 h-4 w-4 text-primary" />
                <span className="font-medium">Admin Dashboard</span>
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className={cn("cursor-pointer w-full py-2.5 rounded-lg mb-1", isActive('/admin/brand-refresh') && "bg-accent text-accent-foreground")}>
              <Link href="/admin/brand-refresh" className="flex items-center">
                <Sparkles className="mr-3 h-4 w-4 text-primary" />
                <span className="font-medium">Brand Refresh & Customizer</span>
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className={cn("cursor-pointer w-full py-2.5 rounded-lg mb-1", isActive('/admin/users') && "bg-accent text-accent-foreground")}>
              <Link href="/admin/users" className="flex items-center">
                <User className="mr-3 h-4 w-4 text-emerald-700" />
                <span className="font-medium">User Management</span>
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className={cn("cursor-pointer w-full py-2.5 rounded-lg mb-1", isActive('/admin/power-tools') && "bg-accent text-accent-foreground")}>
              <Link href="/admin/power-tools" className="flex items-center">
                <Zap className="mr-3 h-4 w-4 text-amber-700" />
                <span className="font-medium">Power Tools</span>
              </Link>
            </DropdownMenuItem>
            <div
              className="flex items-center justify-between px-2 py-2 rounded-lg hover:bg-accent/50 mb-1"
              onClick={(e) => e.stopPropagation()}
            >
              <label htmlFor="admin-show-all-views-desktop" className="flex items-center text-sm font-medium cursor-pointer">
                <Eye className="mr-3 h-4 w-4 text-primary" />
                Show All Views
              </label>
              <Switch
                id="admin-show-all-views-desktop"
                checked={showAllViews}
                onCheckedChange={setShowAllViews}
                aria-label="Show views on all listings"
              />
            </div>
            <DropdownMenuItem asChild className={cn("cursor-pointer w-full py-2.5 rounded-lg text-primary hover:text-primary mb-1", isActive('/sell/autofast') && "bg-accent text-primary")}>
              <Link href="/sell/autofast" className="flex items-center">
                <ScanLine className="mr-3 h-4 w-4" />
                <span className="font-medium">AutoCard (Single)</span>
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className={cn("cursor-pointer w-full py-2.5 rounded-lg text-primary hover:text-primary mb-1", isActive('/sell/bulk-4up') && "bg-accent text-primary")}>
              <Link href="/sell/bulk-4up" className="flex items-center">
                <Layers className="mr-3 h-4 w-4" />
                <span className="font-medium">Bulk Cards (4/6-Up)</span>
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className={cn("cursor-pointer w-full py-2.5 rounded-lg text-primary hover:text-primary mb-1", isActive('/sell/lock-stage') && "bg-accent text-primary")}>
              <Link href="/sell/lock-stage" className="flex items-center">
                <ScanLine className="mr-3 h-4 w-4" />
                <span className="font-medium">Lock Stage</span>
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className={cn("cursor-pointer w-full py-2.5 rounded-lg text-primary hover:text-primary mb-1", isActive('/samcam') && "bg-accent text-primary")}>
              <Link href="/samcam" className="flex items-center">
                <Camera className="mr-3 h-4 w-4" />
                <span className="font-medium">SamCam Studio</span>
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className={cn("cursor-pointer w-full py-2.5 rounded-lg text-primary hover:text-primary mb-1", isActive('/coincam') && "bg-accent text-primary")}>
              <Link href="/coincam" className="flex items-center">
                <Coins className="mr-3 h-4 w-4" />
                <span className="font-medium">CoinCam Studio</span>
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className={cn("cursor-pointer w-full py-2.5 rounded-lg text-primary hover:text-primary mb-1", isActive('/shoecam') && "bg-accent text-primary")}>
              <Link href="/shoecam" className="flex items-center">
                <Footprints className="mr-3 h-4 w-4" />
                <span className="font-medium">ShoeCam Studio</span>
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className={cn("cursor-pointer w-full py-2.5 rounded-lg text-primary hover:text-primary mb-1", isActive('/procam') && "bg-accent text-primary")}>
              <Link href="/procam" className="flex items-center">
                <Layers className="mr-3 h-4 w-4" />
                <span className="font-medium">ProCam Studio</span>
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className={cn("cursor-pointer w-full py-2.5 rounded-lg text-emerald-700 hover:text-emerald-700 hover:bg-emerald-500/5", isActive('/sell/proload') && "bg-accent text-emerald-700")}>
              <Link href="/sell/proload" className="flex items-center">
                <Layers className="mr-3 h-4 w-4 text-emerald-700" />
                <span className="font-medium">Proload (FB Import)</span>
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator className="my-2" />
          </DropdownMenuGroup>
        )}

        <DropdownMenuGroup>
          <DropdownMenuItem asChild className={cn("cursor-pointer w-full py-2.5 rounded-lg mb-1", isActive('/profile') && "bg-accent text-accent-foreground")}>
            <Link href="/profile" className="flex items-center">
              <User className="mr-3 h-4 w-4 text-muted-foreground" />
              <span className="font-medium">My Profile</span>
            </Link>
          </DropdownMenuItem>

          {canSell && (
            <DropdownMenuItem asChild className={cn("cursor-pointer w-full py-2.5 rounded-lg mb-1", isActive('/sell/dashboard') && "bg-accent text-accent-foreground")}>
              <Link href="/sell/dashboard" className="flex items-center">
                <LayoutDashboard className="mr-3 h-4 w-4 text-muted-foreground" />
                <span className="font-medium">Seller Dashboard</span>
              </Link>
            </DropdownMenuItem>
          )}

          <DropdownMenuItem asChild className={cn("cursor-pointer w-full py-2.5 rounded-lg mb-1", isActive('/profile/favorites') && "bg-accent text-accent-foreground")}>
            <Link href="/profile/favorites" className="flex items-center">
              <Heart className="mr-3 h-4 w-4 text-muted-foreground" />
              <span className="font-medium">My Favorites</span>
            </Link>
          </DropdownMenuItem>

          <DropdownMenuItem asChild className={cn("cursor-pointer w-full py-2.5 rounded-lg mb-1", isActive('/profile/orders') && "bg-accent text-accent-foreground")}>
            <Link href="/profile/orders" className="flex items-center">
              <CreditCard className="mr-3 h-4 w-4 text-muted-foreground" />
              <span className="font-medium">My Purchases</span>
            </Link>
          </DropdownMenuItem>

          <DropdownMenuItem asChild className={cn("cursor-pointer w-full py-2.5 rounded-lg mb-1", isActive('/collection') && "bg-accent text-accent-foreground")}>
            <Link href="/collection" className="flex items-center" data-testid="nav-my-collection">
              <Layers className="mr-3 h-4 w-4 text-muted-foreground" />
              <span className="font-medium">My Collection</span>
            </Link>
          </DropdownMenuItem>

          <DropdownMenuItem asChild className={cn("cursor-pointer w-full py-2.5 rounded-lg mb-1", isActive('/wants') && "bg-accent text-accent-foreground")}>
            <Link href="/wants" className="flex items-center" data-testid="nav-my-wants">
              <BellRing className="mr-3 h-4 w-4 text-muted-foreground" />
              <span className="font-medium">My Wants</span>
            </Link>
          </DropdownMenuItem>

          {canSell && (
            <DropdownMenuItem asChild className={cn("cursor-pointer w-full py-2.5 rounded-lg", isActive('/profile/listings') && "bg-accent text-accent-foreground")}>
              <Link href="/profile/listings" className="flex items-center">
                <Tag className="mr-3 h-4 w-4 text-muted-foreground" />
                <span className="font-medium">My Listings</span>
              </Link>
            </DropdownMenuItem>
          )}
        </DropdownMenuGroup>

        <DropdownMenuSeparator className="my-2" />

        {canSell && (
          <DropdownMenuGroup>
            <DropdownMenuItem asChild className={cn("cursor-pointer w-full py-2.5 rounded-lg bg-primary/5 text-primary focus:bg-primary/10 focus:text-primary mb-1", isActive('/sell/create') && "bg-primary/10")}>
              <Link href="/sell/create" className="flex items-center">
                <PlusCircle className="mr-3 h-4 w-4" />
                <span className="font-bold">Sell an Item</span>
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className={cn("cursor-pointer w-full py-2.5 rounded-lg bg-emerald-500/5 text-emerald-700 focus:bg-emerald-500/10 focus:text-emerald-700", isActive('/sell/proload') && "bg-emerald-500/10")}>
              <Link href="/sell/proload" className="flex items-center">
                <Layers className="mr-3 h-4 w-4 text-emerald-700" />
                <span className="font-bold">Proload (FB Import)</span>
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator className="my-2" />
          </DropdownMenuGroup>
        )}

        {isPwaInstallable && (
          <>
            <DropdownMenuItem onClick={handleInstallApp} className="cursor-pointer w-full py-2.5 rounded-lg text-primary hover:text-primary mb-1">
              <Download className="mr-3 h-4 w-4" />
              <span className="font-bold">Install App</span>
            </DropdownMenuItem>
            <DropdownMenuSeparator className="my-2" />
          </>
        )}

        <DropdownMenuItem onClick={handleSignOut} className="focus:text-destructive cursor-pointer w-full py-2.5 rounded-lg text-muted-foreground focus:bg-destructive/5">
          <LogOut className="mr-3 h-4 w-4" />
          <span className="font-medium">Sign out</span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
