'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table';
import EmptyState from '@/components/ui/EmptyState';
import {
  Activity,
  BarChart as BarChartIcon,
  Download,
  ExternalLink,
  Eye,
  Flame,
  Handshake,
  Layers,
  Loader2,
  LogOut,
  PieChart as PieChartIcon,
  RefreshCw,
  ShieldCheck,
  Snowflake,
  Target,
  TrendingUp,
  Users,
  Wallet,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  getCategoryDistribution,
  getExitReport,
  getRealtimeUsers,
  getSalesAnalytics,
  type ExitReportData,
} from '@/services/analytics';
import {
  getIntelligenceMatrixAction,
  type IntelligenceMatrixReport,
} from '@/app/actions/admin/intelligence-matrix';
import { getIdTokenLazy } from '@/lib/firebase/lazy';
import { useToast } from '@/hooks/use-toast';

function formatTime(sec: number): string {
  if (sec < 60) return `${sec}s`;
  return `${Math.floor(sec / 60)}m ${sec % 60}s`;
}

function formatAud(n: number): string {
  return `$${Math.round(n).toLocaleString('en-AU')}`;
}

const COLORS = ['#f26c0d', '#10b981', '#3b82f6', '#eab308', '#8b5cf6', '#ec4899'];

export default function AnalyticsPage() {
  const { toast } = useToast();
  const [salesData, setSalesData] = useState<any[]>([]);
  const [categoryData, setCategoryData] = useState<any[]>([]);
  const [realtimeUsers, setRealtimeUsers] = useState<number>(0);
  const [matrix, setMatrix] = useState<IntelligenceMatrixReport | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [exitDays, setExitDays] = useState<7 | 30>(7);
  const [exitReport, setExitReport] = useState<ExitReportData | null>(null);
  const [exitLoading, setExitLoading] = useState(true);

  const loadAll = useCallback(async (isManual = false) => {
    if (isManual) setIsRefreshing(true);
    try {
      const idToken = await getIdTokenLazy();
      const [sales, categories, active, matrixRes] = await Promise.all([
        getSalesAnalytics(),
        getCategoryDistribution(),
        getRealtimeUsers(),
        idToken ? getIntelligenceMatrixAction(idToken) : Promise.resolve(null),
      ]);
      setSalesData(sales);
      setCategoryData(categories);
      setRealtimeUsers(active);
      if (matrixRes && matrixRes.success) {
        setMatrix(matrixRes.data);
      } else if (matrixRes && !matrixRes.success && isManual) {
        toast({ title: 'Intelligence Matrix error', description: matrixRes.error, variant: 'destructive' });
      }
    } catch (error) {
      console.error('Failed to fetch analytics:', error);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [toast]);

  useEffect(() => {
    loadAll(false);
    const interval = setInterval(async () => {
      const active = await getRealtimeUsers();
      setRealtimeUsers(active);
    }, 30000);
    return () => clearInterval(interval);
  }, [loadAll]);

  useEffect(() => {
    let cancelled = false;
    setExitLoading(true);
    getExitReport(exitDays).then((report) => {
      if (!cancelled) {
        setExitReport(report);
        setExitLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [exitDays]);

  const exportCsv = () => {
    if (!matrix) return;
    const rows: string[][] = [
      ['Metric', 'Value'],
      ['Generated At', matrix.generatedAt],
      ['Active Listings', String(matrix.kpis.activeListings)],
      ['Active Cards', String(matrix.kpis.activeCards)],
      ['Active Shoes', String(matrix.kpis.activeShoes)],
      ['Active Inventory Value (AUD)', String(matrix.kpis.activeInventoryValue)],
      ['Realized GMV (AUD)', String(matrix.kpis.realizedGmv)],
      ['Sell-Through Rate (%)', String(matrix.kpis.sellThroughRatePct)],
      ['Avg Order Value (AUD)', String(matrix.kpis.avgOrderValue)],
      ['Total Views', String(matrix.kpis.totalViews)],
      ['Unique Views', String(matrix.kpis.totalUniqueViews)],
      ['Pending Offers', String(matrix.kpis.pendingOffersCount)],
      ['Pending Offers Value (AUD)', String(matrix.kpis.pendingOffersValue)],
      ['Active Chat Deals', String(matrix.kpis.activeChatDeals)],
      ['Open WTB Requests', String(matrix.kpis.openWtbCount)],
      ['Total Users', String(matrix.kpis.totalUsers)],
      ['Inventory Health Score (/100)', String(matrix.forecast.inventoryHealthScore)],
      ['30d Projected GMV Conservative (AUD)', String(matrix.forecast.projected30dConservative)],
      ['30d Projected GMV Expected (AUD)', String(matrix.forecast.projected30dExpected)],
      ['30d Projected GMV Optimistic (AUD)', String(matrix.forecast.projected30dOptimistic)],
    ];
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `benched-intelligence-matrix-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    toast({ title: 'Report exported', description: 'Intelligence Matrix CSV downloaded.' });
  };

  if (isLoading) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[420px]">
        <Loader2 className="h-12 w-12 animate-spin text-primary mb-4" />
        <p className="text-muted-foreground animate-pulse">Scanning Intelligence Matrix...</p>
      </div>
    );
  }

  const kpis = matrix?.kpis;
  const forecast = matrix?.forecast;

  return (
    <div className="space-y-6 animate-in fade-in duration-500">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <PageHeader
          title="Intelligence Matrix"
          description="Predictive analytics, demand intelligence, and live platform performance metrics."
        />
        <div className="flex items-center gap-2 shrink-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => loadAll(true)}
            disabled={isRefreshing}
            className="gap-1.5"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${isRefreshing ? 'animate-spin' : ''}`} />
            Refresh
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={exportCsv}
            disabled={!matrix}
            className="gap-1.5"
          >
            <Download className="h-3.5 w-3.5" />
            Export CSV
          </Button>
        </div>
      </div>

      {/* Executive KPI Pulse Row */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6 gap-4">
        <Card className="bg-primary/5 border-primary/20">
          <CardHeader className="flex flex-row items-center justify-between pb-1.5 space-y-0">
            <CardTitle className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Live Online</CardTitle>
            <Activity className="h-4 w-4 text-primary animate-pulse" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-black">{realtimeUsers}</div>
            <p className="text-[11px] text-muted-foreground flex items-center gap-1.5 mt-1">
              <span className="relative flex h-2 w-2">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-600" />
              </span>
              {kpis ? `${kpis.totalUsers.toLocaleString()} total users` : 'Active now'}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-1.5 space-y-0">
            <CardTitle className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Active Inventory</CardTitle>
            <Layers className="h-4 w-4 text-primary" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-black">{kpis ? formatAud(kpis.activeInventoryValue) : '—'}</div>
            <p className="text-[11px] text-muted-foreground mt-1">
              {kpis ? `${kpis.activeCards} cards · ${kpis.activeShoes} shoes` : 'Live catalog'}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-1.5 space-y-0">
            <CardTitle className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Realized GMV</CardTitle>
            <Wallet className="h-4 w-4 text-emerald-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-black text-emerald-600">{kpis ? formatAud(kpis.realizedGmv) : '—'}</div>
            <p className="text-[11px] text-muted-foreground mt-1">
              {kpis ? `${kpis.sellThroughRatePct}% sell-through · AOV ${formatAud(kpis.avgOrderValue)}` : 'Completed sales'}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-1.5 space-y-0">
            <CardTitle className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Listing Views</CardTitle>
            <Eye className="h-4 w-4 text-blue-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-black">{kpis ? kpis.totalViews.toLocaleString() : '—'}</div>
            <p className="text-[11px] text-muted-foreground mt-1">
              {kpis ? `${kpis.totalUniqueViews.toLocaleString()} unique · ${kpis.avgViewsPerListing}/item` : 'Deduplicated'}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-1.5 space-y-0">
            <CardTitle className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Deal Pipeline</CardTitle>
            <Handshake className="h-4 w-4 text-amber-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-black">
              {kpis ? formatAud(kpis.pendingOffersValue + kpis.activeChatDealsValue) : '—'}
            </div>
            <p className="text-[11px] text-muted-foreground mt-1">
              {kpis ? `${kpis.pendingOffersCount} offers · ${kpis.activeChatDeals} chat deals` : 'Open negotiations'}
            </p>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between pb-1.5 space-y-0">
            <CardTitle className="text-xs font-bold uppercase tracking-wider text-muted-foreground">WTB Demand</CardTitle>
            <Target className="h-4 w-4 text-purple-600" />
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-black">{kpis ? formatAud(kpis.openWtbBudget) : '—'}</div>
            <p className="text-[11px] text-muted-foreground mt-1">
              {kpis ? `${kpis.openWtbCount} active buyer requests` : 'Unmet buyer budget'}
            </p>
          </CardContent>
        </Card>
      </div>

      <Tabs defaultValue="overview" className="space-y-6">
        <TabsList className="grid w-full max-w-xl grid-cols-3">
          <TabsTrigger value="overview">Overview &amp; Forecast</TabsTrigger>
          <TabsTrigger value="opportunities">Opportunities &amp; Demand</TabsTrigger>
          <TabsTrigger value="traffic">Traffic &amp; Exits</TabsTrigger>
        </TabsList>

        {/* TAB 1: OVERVIEW & FORECAST */}
        <TabsContent value="overview" className="space-y-6">
          {forecast && matrix && (
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
              {/* Predictive 30-Day GMV Forecast */}
              <Card className="lg:col-span-2 border-primary/20 shadow-sm">
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between gap-2">
                    <CardTitle className="flex items-center gap-2 text-base">
                      <TrendingUp className="h-5 w-5 text-primary" />
                      30-Day Predictive GMV Forecast
                    </CardTitle>
                    {forecast.avgDaysToSell !== null && (
                      <Badge variant="secondary" className="font-bold">
                        Avg {forecast.avgDaysToSell}d to sell
                      </Badge>
                    )}
                  </div>
                  <CardDescription>
                    Modelled from 30-day sales velocity ({forecast.soldLast30dCount} sold / {formatAud(forecast.soldLast30dGmv)}), weighted open offers, active chat deals, and WTB demand ($0 AI cost).
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <div className="grid grid-cols-3 gap-3">
                    <div className="rounded-xl border bg-muted/30 p-3">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Conservative</p>
                      <p className="text-xl font-black mt-1">{formatAud(forecast.projected30dConservative)}</p>
                    </div>
                    <div className="rounded-xl border-2 border-primary/40 bg-primary/5 p-3">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-primary">Expected 30d</p>
                      <p className="text-2xl font-black text-primary mt-1">{formatAud(forecast.projected30dExpected)}</p>
                    </div>
                    <div className="rounded-xl border bg-emerald-500/5 border-emerald-500/20 p-3">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-700 dark:text-emerald-400">Optimistic</p>
                      <p className="text-xl font-black text-emerald-700 dark:text-emerald-400 mt-1">{formatAud(forecast.projected30dOptimistic)}</p>
                    </div>
                  </div>

                  {/* Conversion Funnel Bar */}
                  <div className="pt-2 border-t space-y-2">
                    <p className="text-xs font-black uppercase tracking-wider text-muted-foreground">Marketplace Conversion Funnel</p>
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                      {[
                        { label: 'Total Views', value: matrix.funnel.totalViews, pct: '100%' },
                        {
                          label: 'Unique Viewers',
                          value: matrix.funnel.uniqueViewers,
                          pct: matrix.funnel.totalViews > 0 ? `${Math.round((matrix.funnel.uniqueViewers / matrix.funnel.totalViews) * 100)}%` : '—',
                        },
                        {
                          label: 'Offers & Deals',
                          value: matrix.funnel.offersAndDeals,
                          pct: matrix.funnel.totalViews > 0 ? `${((matrix.funnel.offersAndDeals / matrix.funnel.totalViews) * 100).toFixed(1)}%` : '—',
                        },
                        {
                          label: 'Completed Sales',
                          value: matrix.funnel.completedSales,
                          pct: matrix.funnel.totalViews > 0 ? `${((matrix.funnel.completedSales / matrix.funnel.totalViews) * 100).toFixed(1)}%` : '—',
                        },
                      ].map((step) => (
                        <div key={step.label} className="rounded-lg bg-muted/40 p-2.5 border">
                          <div className="text-lg font-black">{step.value.toLocaleString()}</div>
                          <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{step.label}</div>
                          <div className="text-[11px] font-bold text-primary mt-0.5">{step.pct}</div>
                        </div>
                      ))}
                    </div>
                  </div>
                </CardContent>
              </Card>

              {/* Inventory Health Score */}
              <Card className="shadow-sm">
                <CardHeader className="pb-3">
                  <div className="flex items-center justify-between">
                    <CardTitle className="flex items-center gap-2 text-base">
                      <ShieldCheck className="h-5 w-5 text-emerald-600" />
                      Catalog Health
                    </CardTitle>
                    <span className="text-2xl font-black text-primary">{forecast.inventoryHealthScore}/100</span>
                  </div>
                  <CardDescription>Listing quality &amp; freshness across live inventory.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  {[
                    { label: 'Multi-Photo (2+ photos)', pct: forecast.healthBreakdown.multiPhotoPct },
                    { label: 'Fresh Listings (≤30 days)', pct: forecast.healthBreakdown.freshListingsPct },
                    { label: 'Clean Pricing (>$0)', pct: forecast.healthBreakdown.pricedCleanlyPct },
                    { label: 'Detailed Descriptions', pct: forecast.healthBreakdown.describedWellPct },
                  ].map((item) => (
                    <div key={item.label} className="space-y-1">
                      <div className="flex items-center justify-between text-xs font-semibold">
                        <span>{item.label}</span>
                        <span className="font-black">{item.pct}%</span>
                      </div>
                      <div className="h-2 rounded-full bg-muted overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            item.pct >= 80 ? 'bg-emerald-500' : item.pct >= 50 ? 'bg-amber-500' : 'bg-rose-500'
                          }`}
                          style={{ width: `${item.pct}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </CardContent>
              </Card>
            </div>
          )}

          {/* Price Band Chart + Tier Breakdown */}
          {matrix && (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <Card className="shadow-sm">
                <CardHeader className="border-b bg-muted/20">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <BarChartIcon className="h-5 w-5 text-primary" />
                    Price Band Performance (AUD)
                  </CardTitle>
                  <CardDescription>Active inventory vs. sold volume and average views by price tier.</CardDescription>
                </CardHeader>
                <CardContent className="pt-5">
                  <ResponsiveContainer width="100%" height={270}>
                    <BarChart data={matrix.priceBands}>
                      <CartesianGrid strokeDasharray="3 3" opacity={0.2} />
                      <XAxis dataKey="band" fontSize={12} tickLine={false} axisLine={false} />
                      <YAxis fontSize={12} tickLine={false} axisLine={false} />
                      <Tooltip />
                      <Legend />
                      <Bar dataKey="activeCount" name="Active Listings" fill="#f26c0d" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="soldCount" name="Sold" fill="#10b981" radius={[6, 6, 0, 0]} />
                      <Bar dataKey="avgViews" name="Avg Views" fill="#3b82f6" radius={[6, 6, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </CardContent>
              </Card>

              <Card className="shadow-sm">
                <CardHeader className="border-b bg-muted/20">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Layers className="h-5 w-5 text-primary" />
                    Package Tier Performance
                  </CardTitle>
                  <CardDescription>How Gold, Silver, Bronze, and Standard listings compare in value and engagement.</CardDescription>
                </CardHeader>
                <CardContent className="pt-4">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Tier</TableHead>
                        <TableHead className="text-right">Listings</TableHead>
                        <TableHead className="text-right">Avg Price</TableHead>
                        <TableHead className="text-right">Avg Views</TableHead>
                        <TableHead className="text-right">Total Value</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {matrix.tierPerformance.map((t) => (
                        <TableRow key={t.tier}>
                          <TableCell className="font-bold">{t.tier}</TableCell>
                          <TableCell className="text-right">{t.count}</TableCell>
                          <TableCell className="text-right">${t.avgPrice.toFixed(2)}</TableCell>
                          <TableCell className="text-right">{t.avgViews}</TableCell>
                          <TableCell className="text-right font-bold">{formatAud(t.totalValue)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </CardContent>
              </Card>
            </div>
          )}

          {/* Sales Trend & Asset Distribution */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card className="shadow-sm">
              <CardHeader className="border-b bg-muted/20">
                <CardTitle className="flex items-center gap-2 text-base">
                  <BarChartIcon className="h-5 w-5 text-primary" />
                  Sales Performance
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-6">
                {salesData.length > 0 ? (
                  <ResponsiveContainer width="100%" height={280}>
                    <LineChart data={salesData}>
                      <XAxis dataKey="name" stroke="#888888" fontSize={12} tickLine={false} axisLine={false} />
                      <YAxis stroke="#888888" fontSize={12} tickLine={false} axisLine={false} tickFormatter={(value) => `$${value}`} />
                      <Tooltip />
                      <Legend verticalAlign="top" height={36} />
                      <Line type="monotone" name="Revenue ($)" dataKey="revenue" stroke="#f26c0d" strokeWidth={3} dot={{ r: 4 }} />
                      <Line type="monotone" name="Orders" dataKey="sales" stroke="#10b981" strokeWidth={2} dot={{ r: 3 }} />
                    </LineChart>
                  </ResponsiveContainer>
                ) : (
                  <EmptyState
                    icon={<BarChartIcon className="h-12 w-12 text-foreground/80" />}
                    title="No Completed Orders Yet"
                    description="Revenue and order curves populate automatically once sales complete."
                    className="h-[280px]"
                  />
                )}
              </CardContent>
            </Card>

            <Card className="shadow-sm">
              <CardHeader className="border-b bg-muted/20">
                <CardTitle className="flex items-center gap-2 text-base">
                  <PieChartIcon className="h-5 w-5 text-primary" />
                  Asset Distribution
                </CardTitle>
              </CardHeader>
              <CardContent className="pt-6">
                {categoryData.length > 0 ? (
                  <ResponsiveContainer width="100%" height={280}>
                    <PieChart>
                      <Pie
                        dataKey="value"
                        data={categoryData}
                        cx="50%"
                        cy="50%"
                        innerRadius={55}
                        outerRadius={95}
                        paddingAngle={4}
                        label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                      >
                        {categoryData.map((_: any, index: number) => (
                          <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                        ))}
                      </Pie>
                      <Tooltip />
                    </PieChart>
                  </ResponsiveContainer>
                ) : (
                  <EmptyState
                    icon={<PieChartIcon className="h-12 w-12 text-foreground/80" />}
                    title="No Asset Data Found"
                    description="Add listings to populate the category distribution."
                    className="h-[280px]"
                  />
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>

        {/* TAB 2: OPPORTUNITIES & DEMAND */}
        <TabsContent value="opportunities" className="space-y-6">
          {matrix && (
            <>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* Hot / High-Intent Listings */}
                <Card className="shadow-sm">
                  <CardHeader className="border-b bg-orange-500/5">
                    <CardTitle className="flex items-center gap-2 text-base">
                      <Flame className="h-5 w-5 text-orange-600" />
                      Hot Listings (Highest Velocity)
                    </CardTitle>
                    <CardDescription>Items getting the most collector interest and most likely to sell next.</CardDescription>
                  </CardHeader>
                  <CardContent className="pt-3">
                    {matrix.hotListings.length > 0 ? (
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Listing</TableHead>
                            <TableHead className="text-right">Price</TableHead>
                            <TableHead className="text-right">Views</TableHead>
                            <TableHead className="text-right">Score</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {matrix.hotListings.map((item) => (
                            <TableRow key={item.id}>
                              <TableCell className="max-w-[220px]">
                                <Link href={`/product/${item.id}`} className="font-bold hover:text-primary line-clamp-1">
                                  {item.title}
                                </Link>
                                <p className="text-[11px] text-muted-foreground truncate">{item.suggestion}</p>
                              </TableCell>
                              <TableCell className="text-right font-semibold">${item.price.toFixed(0)}</TableCell>
                              <TableCell className="text-right">{item.views}</TableCell>
                              <TableCell className="text-right">
                                <Badge variant="secondary" className="font-black text-orange-700 bg-orange-500/10">
                                  {item.velocityScore}
                                </Badge>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    ) : (
                      <p className="text-sm text-muted-foreground py-8 text-center">No active listings yet.</p>
                    )}
                  </CardContent>
                </Card>

                {/* Stale / Price Drop Candidates */}
                <Card className="shadow-sm">
                  <CardHeader className="border-b bg-blue-500/5">
                    <CardTitle className="flex items-center gap-2 text-base">
                      <Snowflake className="h-5 w-5 text-blue-600" />
                      Price Drop &amp; Refresh Candidates
                    </CardTitle>
                    <CardDescription>Older or high-view listings with 0 offers — click to Quick Edit right on the listing.</CardDescription>
                  </CardHeader>
                  <CardContent className="pt-3">
                    {matrix.staleOpportunities.length > 0 ? (
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Listing</TableHead>
                            <TableHead className="text-right">Age</TableHead>
                            <TableHead className="text-right">Views</TableHead>
                            <TableHead className="text-right">Price</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {matrix.staleOpportunities.map((item) => (
                            <TableRow key={item.id}>
                              <TableCell className="max-w-[220px]">
                                <Link href={`/product/${item.id}`} className="font-bold hover:text-primary line-clamp-1">
                                  {item.title}
                                </Link>
                                <p className="text-[11px] text-muted-foreground truncate">{item.suggestion}</p>
                              </TableCell>
                              <TableCell className="text-right text-xs">{item.daysListed}d</TableCell>
                              <TableCell className="text-right">{item.views}</TableCell>
                              <TableCell className="text-right font-semibold">${item.price.toFixed(0)}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    ) : (
                      <p className="text-sm text-muted-foreground py-8 text-center">All listings are fresh — no stale items flagged!</p>
                    )}
                  </CardContent>
                </Card>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                {/* WTB Unmet Demand Gap Analysis */}
                <Card className="shadow-sm">
                  <CardHeader className="border-b bg-purple-500/5">
                    <CardTitle className="flex items-center gap-2 text-base">
                      <Target className="h-5 w-5 text-purple-600" />
                      Unmet Buyer Demand (WTB Gap)
                    </CardTitle>
                    <CardDescription>Open Wanted-To-Buy posts vs. matching inventory currently live on Benched.</CardDescription>
                  </CardHeader>
                  <CardContent className="pt-3">
                    {matrix.wtbDemand.length > 0 ? (
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Wanted Item</TableHead>
                            <TableHead className="text-right">Budget</TableHead>
                            <TableHead className="text-right">Live Matches</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {matrix.wtbDemand.map((w) => (
                            <TableRow key={w.id}>
                              <TableCell className="font-medium max-w-[240px] truncate" title={w.title}>{w.title}</TableCell>
                              <TableCell className="text-right font-bold">{w.maxPrice > 0 ? formatAud(w.maxPrice) : 'Open'}</TableCell>
                              <TableCell className="text-right">
                                <Badge variant={w.matchingLiveCount === 0 ? 'destructive' : 'secondary'}>
                                  {w.matchingLiveCount} {w.matchingLiveCount === 0 ? 'Gap' : 'Live'}
                                </Badge>
                              </TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    ) : (
                      <p className="text-sm text-muted-foreground py-8 text-center">No open WTB requests right now.</p>
                    )}
                  </CardContent>
                </Card>

                {/* Top Sellers Leaderboard */}
                <Card className="shadow-sm">
                  <CardHeader className="border-b bg-muted/20">
                    <CardTitle className="flex items-center gap-2 text-base">
                      <Users className="h-5 w-5 text-primary" />
                      Seller Performance Leaderboard
                    </CardTitle>
                    <CardDescription>Active inventory value, views, and sold counts by seller.</CardDescription>
                  </CardHeader>
                  <CardContent className="pt-3">
                    {matrix.topSellers.length > 0 ? (
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Seller</TableHead>
                            <TableHead className="text-right">Live</TableHead>
                            <TableHead className="text-right">Sold</TableHead>
                            <TableHead className="text-right">Views</TableHead>
                            <TableHead className="text-right">Value</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {matrix.topSellers.map((s) => (
                            <TableRow key={s.sellerId}>
                              <TableCell className="font-bold max-w-[180px] truncate">
                                <Link href={`/seller/${s.sellerId}`} className="hover:text-primary">
                                  {s.sellerName}
                                </Link>
                              </TableCell>
                              <TableCell className="text-right">{s.activeCount}</TableCell>
                              <TableCell className="text-right text-emerald-600 font-semibold">{s.soldCount}</TableCell>
                              <TableCell className="text-right">{s.totalViews.toLocaleString()}</TableCell>
                              <TableCell className="text-right font-bold">{formatAud(s.inventoryValue)}</TableCell>
                            </TableRow>
                          ))}
                        </TableBody>
                      </Table>
                    ) : (
                      <p className="text-sm text-muted-foreground py-8 text-center">No seller activity recorded yet.</p>
                    )}
                  </CardContent>
                </Card>
              </div>
            </>
          )}
        </TabsContent>

        {/* TAB 3: TRAFFIC & EXITS */}
        <TabsContent value="traffic" className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <Card className="shadow-sm">
              <CardHeader className="border-b bg-muted/20">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <LogOut className="h-5 w-5 text-primary" />
                    Where Visitors Leave
                  </CardTitle>
                  <div className="flex gap-1">
                    {([7, 30] as const).map((d) => (
                      <Button key={d} size="sm" variant={exitDays === d ? 'default' : 'outline'} onClick={() => setExitDays(d)}>
                        {d}d
                      </Button>
                    ))}
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">
                  Last page viewed before a visitor left. {exitReport ? `${exitReport.totalExits.toLocaleString()} tracked exits` : ''}
                </p>
              </CardHeader>
              <CardContent className="pt-4">
                {exitLoading ? (
                  <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
                ) : exitReport && exitReport.exitPages.length > 0 ? (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Page</TableHead>
                        <TableHead className="text-right">Exits</TableHead>
                        <TableHead className="text-right">Avg time</TableHead>
                        <TableHead className="text-right">Avg scroll</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {exitReport.exitPages.map((row) => (
                        <TableRow key={row.path}>
                          <TableCell className="max-w-[220px] truncate font-medium" title={row.path}>{row.path}</TableCell>
                          <TableCell className="text-right">{row.exits.toLocaleString()}</TableCell>
                          <TableCell className="text-right">{formatTime(row.avgTimeSec)}</TableCell>
                          <TableCell className="text-right">{row.avgScrollPct}%</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                ) : (
                  <EmptyState
                    icon={<LogOut className="h-12 w-12 text-foreground/80" />}
                    title={exitReport ? 'No exits tracked yet' : 'Exit data unavailable'}
                    description={exitReport ? 'Exit pages appear here as visitors browse and leave the site.' : 'Could not load exit analytics. Sign out and back in as an admin, then retry.'}
                    className="h-[240px]"
                  />
                )}
              </CardContent>
            </Card>

            <Card className="shadow-sm">
              <CardHeader className="border-b bg-muted/20">
                <CardTitle className="flex items-center gap-2 text-base">
                  <ExternalLink className="h-5 w-5 text-primary" />
                  Where Visitors Click Out
                </CardTitle>
                <p className="text-xs text-muted-foreground">
                  External links clicked (eBay comps, Facebook, etc.), last {exitDays} days. {exitReport ? `${exitReport.totalOutbound.toLocaleString()} clicks` : ''}
                </p>
              </CardHeader>
              <CardContent className="pt-4">
                {exitLoading ? (
                  <div className="flex justify-center py-12"><Loader2 className="h-6 w-6 animate-spin text-primary" /></div>
                ) : exitReport && exitReport.outbound.length > 0 ? (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Destination</TableHead>
                        <TableHead className="text-right">Clicks</TableHead>
                        <TableHead>Left from</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {exitReport.outbound.map((row) => (
                        <TableRow key={row.host}>
                          <TableCell className="max-w-[200px] truncate font-medium" title={row.host + row.samplePath}>
                            {row.host}
                            {row.samplePath && row.samplePath !== '/' ? <span className="text-muted-foreground">{row.samplePath}</span> : null}
                          </TableCell>
                          <TableCell className="text-right">{row.clicks.toLocaleString()}</TableCell>
                          <TableCell className="max-w-[160px] truncate" title={row.topSourcePath}>{row.topSourcePath}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                ) : (
                  <EmptyState
                    icon={<ExternalLink className="h-12 w-12 text-foreground/80" />}
                    title={exitReport ? 'No outbound clicks yet' : 'Outbound data unavailable'}
                    description={exitReport ? 'Clicks on external links will show up here.' : 'Could not load outbound analytics. Sign out and back in as an admin, then retry.'}
                    className="h-[240px]"
                  />
                )}
              </CardContent>
            </Card>
          </div>
        </TabsContent>
      </Tabs>
    </div>
  );
}
