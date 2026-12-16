'use client';

import Link from 'next/link';
import {
    Footprints,
    Layers,
    ScanLine,
    Search,
    Sparkles,
    PlusCircle,
    ArrowRight,
    Wrench,
    Zap,
} from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { PageHeader } from '@/components/layout/PageHeader';
import { useUserPermissions } from '@/hooks/use-user-permissions';

interface SellerTool {
    title: string;
    badge: string;
    description: string;
    bestFor: string;
    href: string;
    icon: React.ComponentType<{ className?: string }>;
    color: string;
}

const PRIMARY_TOOLS: SellerTool[] = [
    {
        title: 'Scan Cards',
        badge: 'AutoCard',
        description: 'Auto-capture straight front & back card photos with crash-recovery queuing, centering checks, and background AI drafting.',
        bestFor: 'Rapid basketball card scanning & centering checks',
        href: '/sell/autofast',
        icon: ScanLine,
        color: 'bg-amber-600',
    },
    {
        title: 'Snap Shoes',
        badge: 'ShoeCam',
        description: 'Snap your basketball sneakers with the 4-shot Court-Ready checklist and let AI fill brand, model, and size.',
        bestFor: 'Fast 2nd-hand basketball shoe listings from your phone',
        href: '/shoecam',
        icon: Footprints,
        color: 'bg-orange-500',
    },
    {
        title: 'Import from FB',
        badge: 'Proload',
        description: 'Screenshot your existing Facebook Marketplace listing and convert it into a live Benched listing in seconds.',
        bestFor: 'Moving your Facebook Marketplace shoes & cards over',
        href: '/sell/proload',
        icon: Sparkles,
        color: 'bg-emerald-700',
    },
];

const ADVANCED_TOOLS: SellerTool[] = [
    {
        title: 'Single Item Form',
        badge: 'Standard',
        description: 'Full listing form with custom photos, pricing, bundle tiers, and delivery options.',
        bestFor: 'One-off graded slabs, rare pairs, or desktop uploads',
        href: '/sell/create',
        icon: PlusCircle,
        color: 'bg-primary',
    },
    {
        title: 'Card Loupe',
        badge: 'Events',
        description: 'On-device centering & 4-corner loupe for quick card checks at shows and trades.',
        bestFor: 'Checking raw cards on the spot at events',
        href: '/loupe',
        icon: ScanLine,
        color: 'bg-teal-600',
    },
    {
        title: "What's It Worth?",
        badge: 'Comps',
        description: 'Instant Australian sold comps (Average, Median, Low, High) with 1-click listing.',
        bestFor: 'Pricing shoes & cards before listing',
        href: '/value',
        icon: Search,
        color: 'bg-slate-800',
    },
];

export default function SellerToolsHubPage() {
    const { canSell, isSuperAdmin, isLoading } = useUserPermissions();

    if (isLoading) {
        return (
            <div className="container mx-auto py-12 px-4 text-center text-muted-foreground animate-pulse">
                Loading seller tools...
            </div>
        );
    }

    if (!canSell && !isSuperAdmin) {
        return (
            <div className="container mx-auto max-w-xl py-16 px-4 text-center space-y-4">
                <Wrench className="h-10 w-10 mx-auto text-muted-foreground" />
                <h1 className="text-2xl font-bold">Seller Tools</h1>
                <p className="text-muted-foreground">
                    Seller tools are available to verified Benched sellers. Apply to start selling basketball sneakers and cards.
                </p>
                <Button asChild>
                    <Link href="/sell">Become a Seller</Link>
                </Button>
            </div>
        );
    }

    return (
        <div className="container mx-auto max-w-6xl py-8 px-4 space-y-10">
            <PageHeader
                title="Seller Tools"
                description="Three clear ways to list your basketball cards and sneakers on Benched."
            />

            {isSuperAdmin && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-sm">
                    <div className="flex items-center gap-2 font-medium text-amber-950">
                        <Zap className="h-4 w-4 text-amber-700 shrink-0" />
                        <span>
                            <strong>Super Admin:</strong> Experimental &amp; legacy scanners (4-Up Bulk, Lock Stage, SamCam, ProCam, Fast Bulk, CSV) are preserved in the Admin Listing Lab.
                        </span>
                    </div>
                    <Button asChild size="sm" variant="outline" className="font-semibold">
                        <Link href="/admin/power-tools">Open Admin Listing Lab →</Link>
                    </Button>
                </div>
            )}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                {PRIMARY_TOOLS.map((tool) => {
                    const Icon = tool.icon;
                    return (
                        <Card key={tool.href} className="flex flex-col justify-between border-primary/20 hover:shadow-md transition-shadow">
                            <CardHeader>
                                <div className="flex items-center justify-between mb-3">
                                    <div className={`p-2.5 rounded-xl text-white ${tool.color}`}>
                                        <Icon className="h-5 w-5" />
                                    </div>
                                    <Badge variant="secondary" className="text-xs font-semibold">
                                        {tool.badge}
                                    </Badge>
                                </div>
                                <CardTitle className="text-xl">{tool.title}</CardTitle>
                                <CardDescription className="text-sm leading-relaxed">
                                    {tool.description}
                                </CardDescription>
                            </CardHeader>
                            <CardContent className="space-y-4">
                                <div className="text-xs text-muted-foreground bg-muted/60 rounded-lg px-3 py-2 flex items-center gap-2">
                                    <Layers className="h-3.5 w-3.5 shrink-0 text-primary" />
                                    <span><strong>Best for:</strong> {tool.bestFor}</span>
                                </div>
                                <Button asChild className="w-full font-bold">
                                    <Link href={tool.href}>
                                        Open {tool.title}
                                        <ArrowRight className="ml-2 h-4 w-4" />
                                    </Link>
                                </Button>
                            </CardContent>
                        </Card>
                    );
                })}
            </div>

            <div className="space-y-4">
                <h2 className="text-sm font-bold uppercase tracking-wider text-muted-foreground">
                    More Tools &amp; Pricing
                </h2>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {ADVANCED_TOOLS.map((tool) => {
                        const Icon = tool.icon;
                        return (
                            <Card key={tool.href} className="flex flex-col justify-between hover:shadow-sm transition-shadow">
                                <CardHeader className="pb-3">
                                    <div className="flex items-center justify-between mb-2">
                                        <div className={`p-2 rounded-lg text-white ${tool.color}`}>
                                            <Icon className="h-4 w-4" />
                                        </div>
                                        <Badge variant="outline" className="text-[11px]">
                                            {tool.badge}
                                        </Badge>
                                    </div>
                                    <CardTitle className="text-base">{tool.title}</CardTitle>
                                    <CardDescription className="text-xs leading-relaxed">
                                        {tool.description}
                                    </CardDescription>
                                </CardHeader>
                                <CardContent>
                                    <Button variant="outline" size="sm" asChild className="w-full">
                                        <Link href={tool.href}>
                                            Open {tool.title}
                                            <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                                        </Link>
                                    </Button>
                                </CardContent>
                            </Card>
                        );
                    })}
                </div>
            </div>
        </div>
    );
}
