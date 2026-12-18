'use client';

import { useUser } from '@/firebase';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import {
    Upload,
    FileSpreadsheet,
    Edit3,
    TrendingUp,
    Bell,
    BarChart3,
    QrCode,
    Package,
    Settings,
    Zap,
    Brain,
    Megaphone,
    Sparkles,
    Camera,
    ScanLine,
    Layers,
    Footprints,
} from 'lucide-react';
import { PageHeader } from '@/components/layout/PageHeader';
import { SUPER_ADMIN_EMAILS, SUPER_ADMIN_UIDS } from '@/lib/constants';
import { getAdminStats, type AdminStats } from '@/app/actions/admin/admin-stats';
import { useUserPermissions } from '@/hooks/use-user-permissions';

interface PowerToolItem {
    title: string;
    description: string;
    icon: any;
    href: string;
    color: string;
    comingSoon?: boolean;
}

const archivedListingTools: PowerToolItem[] = [
    {
        title: 'GradeCam v2 (Angled Multi-Card)',
        description: 'Detect multiple cards at any angle, rectify to 5:7, flip in place, and auto-pair backs via Hungarian spatial matching + BQI',
        icon: Sparkles,
        href: '/gradecam/multi',
        color: 'bg-emerald-600 text-white',
    },
    {
        title: '4-Up / 6-Up Bulk Grid',
        description: 'Snap 4 or 6 cards at once (grid, landscape row, or portrait column) with auto-straightening',
        icon: Layers,
        href: '/sell/bulk-4up',
        color: 'bg-indigo-600 text-white',
    },
    {
        title: 'Lock Stage Scanner',
        description: '2-tap fixed-stage lock with motion auto-snap and All-Fronts → All-Backs batch pairing',
        icon: ScanLine,
        href: '/sell/lock-stage',
        color: 'bg-amber-600 text-white',
    },
    {
        title: 'SamCam Studio',
        description: 'High-speed camera booth workspace with AI card identification and review queues',
        icon: Camera,
        href: '/samcam',
        color: 'bg-violet-600 text-white',
    },
    {
        title: 'ProCam Studio',
        description: 'Studio capture and review workflow for multi-angle collectibles',
        icon: Layers,
        href: '/procam',
        color: 'bg-sky-600 text-white',
    },
    {
        title: 'Standalone AutoCard',
        description: 'Original single-card AutoCard page (/autocard) outside the rapid Autofast queue',
        icon: ScanLine,
        href: '/autocard',
        color: 'bg-teal-600 text-white',
    },
    {
        title: 'Fast Bulk Lister',
        description: 'Upload multiple device photos at once and let AI pair and draft listings',
        icon: Upload,
        href: '/sell/fast-bulk',
        color: 'bg-orange-500 text-white',
    },
    {
        title: 'Classic Bulk Upload',
        description: 'Legacy batch card uploader (/sell/bulk)',
        icon: Upload,
        href: '/sell/bulk',
        color: 'bg-slate-700 text-white',
    },
    {
        title: 'Bulk CSV Lister',
        description: 'Import listings from a CSV spreadsheet with image URLs',
        icon: FileSpreadsheet,
        href: '/sell/bulk-csv-lister',
        color: 'bg-green-700 text-white',
    },
    {
        title: 'Classic Sell Wizard',
        description: 'Legacy step-by-step listing wizard (/sell/wizard)',
        icon: Sparkles,
        href: '/sell/wizard',
        color: 'bg-blue-600 text-white',
    },
];

const powerTools: PowerToolItem[] = [
    {
        title: 'Autofast (Primary Card Scanner)',
        description: 'Production AutoCard rapid front/back card scanner with crash-recovery queue',
        icon: ScanLine,
        href: '/sell/autofast',
        color: 'bg-orange-500 text-white',
    },
    {
        title: 'ShoeCam (Primary Shoe Scanner)',
        description: 'Production 4-shot Court-Ready basketball sneaker scanner',
        icon: Footprints,
        href: '/shoecam',
        color: 'bg-amber-600 text-white',
    },
    {
        title: 'Proload (FB Import)',
        description: 'Production screenshot importer for moving Facebook Marketplace listings over',
        icon: Layers,
        href: '/sell/proload',
        color: 'bg-emerald-700 text-white',
    },
    {
        title: 'AI Price Checker',
        description: 'Automatically evaluate and correct marketplace listings using Gemini',
        icon: Sparkles,
        href: '/admin/ai-price-check',
        color: 'bg-violet-500 text-white',
    },
    {
        title: 'AI Intelligence Console',
        description: 'Track AI usage, tokens, and estimated costs in real-time',
        icon: Brain,
        href: '/admin/ai-usage',
        color: 'bg-emerald-700 text-white',
    },
    {
        title: 'Ads Management',
        description: 'Configure and monitor onsite advertising placements and metrics',
        icon: Megaphone,
        href: '/admin/ads',
        color: 'bg-pink-600 text-white',
    },
    {
        title: 'Bulk Editor',
        description: 'Edit prices, conditions, and status for multiple items',
        icon: Edit3,
        href: '/admin/bulk-editor',
        color: 'bg-purple-500 text-white',
    },
    {
        title: 'Auto Repricing',
        description: 'Automatically match lowest prices in categories',
        icon: TrendingUp,
        href: '/admin/auto-repricing',
        color: 'bg-orange-500 text-white',
    },
    {
        title: 'Inventory Alerts',
        description: 'Get notified about low stock and trends',
        icon: Bell,
        href: '/admin/inventory-alerts',
        color: 'bg-red-500 text-white',
    },
    {
        title: 'Sales Analytics',
        description: 'View performance metrics and best selling times',
        icon: BarChart3,
        href: '/admin/analytics',
        color: 'bg-orange-500 text-white',
    },
    {
        title: 'QR Codes',
        description: 'Generate and manage product QR codes',
        icon: QrCode,
        href: '/admin/qr-codes',
        color: 'bg-pink-500 text-white',
    },
    {
        title: 'Shipping Labels',
        description: 'Generate shipping labels via Shippo integration',
        icon: Package,
        href: '/admin/shipping',
        color: 'bg-cyan-500 text-white',
    },
    {
        title: 'MultiCard Fast Lister',
        description: 'Super-fast 5:7 capture for trading cards',
        icon: Zap,
        href: '/admin/power-tools/multi-card',
        color: 'bg-orange-600 text-white',
    },
    {
        title: 'MultiGen Fast Lister',
        description: 'Wide 16:9 capture for general memorabilia',
        icon: Zap,
        href: '/admin/power-tools/multi-gen',
        color: 'bg-emerald-600 text-white',
    },
];

export default function PowerToolsPage() {
    const { user, isUserLoading: isAuthLoading } = useUser();
    const { isSuperAdmin, isLoading: isPermissionsLoading } = useUserPermissions();
    const router = useRouter();
    const [stats, setStats] = useState<AdminStats | null>(null);

    const isUserLoading = isAuthLoading || isPermissionsLoading;

    useEffect(() => {
        if (!isUserLoading && !isSuperAdmin) {
            router.push('/');
        }
    }, [isSuperAdmin, isUserLoading, router]);

    useEffect(() => {
        const fetchStats = async () => {
            if (isSuperAdmin) {
                const token = await user?.getIdToken();
                if (!token) return;
                const data = await getAdminStats(token);
                setStats(data);
            }
        };
        fetchStats();
    }, [isSuperAdmin]);

    if (isUserLoading) {
        return (
            <div className="flex h-screen items-center justify-center">
                <div className="text-center">
                    <Settings className="h-12 w-12 animate-spin mx-auto text-muted-foreground" />
                    <p className="mt-4 text-muted-foreground">Loading...</p>
                </div>
            </div>
        );
    }

    if (!isSuperAdmin) {
        return null;
    }

    return (
        <div className="container mx-auto py-8">
            <PageHeader
                title="⚡ Admin Listing Lab & Power Tools"
                description="All experimental, legacy, and bulk listing pages are preserved here for Super Admin testing while keeping the public seller flow clean."
            />

            <div className="mt-8 space-y-4">
                <div>
                    <h2 className="text-lg font-bold tracking-tight">🧪 Experimental &amp; Archived Listing Tools</h2>
                    <p className="text-sm text-muted-foreground">
                        Moved out of public seller menus to prevent confusion — every route remains 100% functional for testing and comparison.
                    </p>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {archivedListingTools.map((tool) => {
                        const Icon = tool.icon;
                        return (
                            <Card key={tool.href} className="relative overflow-hidden transition-all hover:shadow-lg border-amber-500/25">
                                <div className={`absolute top-0 right-0 w-28 h-28 ${tool.color} opacity-10 rounded-bl-full`} />
                                <CardHeader>
                                    <div className="flex items-start justify-between">
                                        <div className={`p-3 rounded-lg ${tool.color}`}>
                                            <Icon className="h-5 w-5" />
                                        </div>
                                        <span className="text-[11px] bg-amber-500/15 text-amber-800 px-2 py-0.5 rounded-full font-semibold">
                                            Admin Lab
                                        </span>
                                    </div>
                                    <CardTitle className="mt-3 text-lg">{tool.title}</CardTitle>
                                    <CardDescription>{tool.description}</CardDescription>
                                </CardHeader>
                                <CardContent>
                                    <Button asChild variant="outline" className="w-full font-semibold">
                                        <Link href={tool.href}>
                                            Open {tool.title}
                                        </Link>
                                    </Button>
                                </CardContent>
                            </Card>
                        );
                    })}
                </div>
            </div>

            <div className="mt-12 space-y-4">
                <div>
                    <h2 className="text-lg font-bold tracking-tight">🚀 Active Production Seller Paths &amp; Admin Utilities</h2>
                    <p className="text-sm text-muted-foreground">
                        Core seller workflows and marketplace operations tools.
                    </p>
                </div>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
                {powerTools.map((tool) => {
                    const Icon = tool.icon;
                    return (
                        <Card
                            key={tool.href}
                            className={`relative overflow-hidden transition-all hover:shadow-lg ${tool.comingSoon ? 'opacity-75' : ''}`}
                        >
                            <div className={`absolute top-0 right-0 w-32 h-32 ${tool.color} opacity-10 rounded-bl-full`} />

                            <CardHeader>
                                <div className="flex items-start justify-between">
                                    <div className={`p-3 rounded-lg ${tool.color} text-foreground`}>
                                        <Icon className="h-6 w-6" />
                                    </div>
                                    {tool.comingSoon && (
                                        <span className="text-xs bg-yellow-100 text-yellow-800 px-2 py-1 rounded-full font-semibold">
                                            Coming Soon
                                        </span>
                                    )}
                                </div>
                                <CardTitle className="mt-4">{tool.title}</CardTitle>
                                <CardDescription>{tool.description}</CardDescription>
                            </CardHeader>

                            <CardContent>
                                <Button
                                    asChild={!tool.comingSoon}
                                    disabled={tool.comingSoon}
                                    className="w-full"
                                    variant={tool.comingSoon ? "outline" : "default"}
                                >
                                    {tool.comingSoon ? (
                                        <span>Coming Soon</span>
                                    ) : (
                                        <Link href={tool.href}>
                                            <Zap className="mr-2 h-4 w-4" />
                                            Open Tool
                                        </Link>
                                    )}
                                </Button>
                            </CardContent>
                        </Card>
                    );
                })}
            </div>
            </div>

            {/* Quick Stats Section */}
            <div className="mt-12 grid grid-cols-1 md:grid-cols-4 gap-4">
                <Card>
                    <CardHeader className="pb-3">
                        <CardDescription>Total Listings</CardDescription>
                        <CardTitle className="text-3xl">
                            {stats ? stats.totalListings.toLocaleString() : '-'}
                        </CardTitle>
                    </CardHeader>
                </Card>
                <Card>
                    <CardHeader className="pb-3">
                        <CardDescription>Active Sellers</CardDescription>
                        <CardTitle className="text-3xl">
                            {stats ? stats.activeSellers.toLocaleString() : '-'}
                        </CardTitle>
                    </CardHeader>
                </Card>
                <Card>
                    <CardHeader className="pb-3">
                        <CardDescription>Total Revenue</CardDescription>
                        <CardTitle className="text-3xl">
                            {stats ? `$${stats.totalRevenue.toLocaleString()}` : '-'}
                        </CardTitle>
                    </CardHeader>
                </Card>
                <Card>
                    <CardHeader className="pb-3">
                        <CardDescription>Pending Orders</CardDescription>
                        <CardTitle className="text-3xl">
                            {stats ? stats.pendingOrders.toLocaleString() : '-'}
                        </CardTitle>
                    </CardHeader>
                </Card>
            </div>
        </div>
    );
}
