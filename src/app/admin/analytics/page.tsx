
'use client';

import { useEffect, useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import EmptyState from "@/components/ui/EmptyState";
import { BarChart as BarChartIcon, PieChart as PieChartIcon, Loader2 } from "lucide-react";
import { LineChart, PieChart, ResponsiveContainer, XAxis, YAxis, Tooltip, Legend, Line, Pie, Cell } from 'recharts';
import { getSalesAnalytics, getCategoryDistribution, getRealtimeUsers, getExitReport, type ExitReportData } from "@/services/analytics";
import { Users, Activity, LogOut, ExternalLink } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

function formatTime(sec: number): string {
    if (sec < 60) return sec + "s";
    return Math.floor(sec / 60) + "m " + (sec % 60) + "s";
}

const COLORS = ['#0088FE', '#00C49F', '#FFBB28', '#FF8042', '#8884d8', '#82ca9d'];

export default function AnalyticsPage() {
    const [salesData, setSalesData] = useState<any[]>([]);
    const [categoryData, setCategoryData] = useState<any[]>([]);
    const [realtimeUsers, setRealtimeUsers] = useState<number>(0);
    const [isLoading, setIsLoading] = useState(true);
    const [exitDays, setExitDays] = useState<7 | 30>(7);
    const [exitReport, setExitReport] = useState<ExitReportData | null>(null);
    const [exitLoading, setExitLoading] = useState(true);

    useEffect(() => {
        async function fetchData() {
            try {
                const [sales, categories, active] = await Promise.all([
                    getSalesAnalytics(),
                    getCategoryDistribution(),
                    getRealtimeUsers()
                ]);
                setSalesData(sales);
                setCategoryData(categories);
                setRealtimeUsers(active);
            } catch (error) {
                console.error("Failed to fetch analytics:", error);
            } finally {
                setIsLoading(false);
            }
        }
        fetchData();

        // Refresh realtime users every 30 seconds
        const interval = setInterval(async () => {
            const active = await getRealtimeUsers();
            setRealtimeUsers(active);
        }, 30000);

        return () => clearInterval(interval);
    }, []);

    useEffect(() => {
        let cancelled = false;
        setExitLoading(true);
        getExitReport(exitDays).then((report) => {
            if (!cancelled) { setExitReport(report); setExitLoading(false); }
        });
        return () => { cancelled = true; };
    }, [exitDays]);

    if (isLoading) {
        return (
            <div className="flex flex-col items-center justify-center min-h-[400px]">
                <Loader2 className="h-12 w-12 animate-spin text-primary mb-4" />
                <p className="text-muted-foreground animate-pulse">Scanning Intelligence Matrix...</p>
            </div>
        );
    }

    return (
        <div className="space-y-8 animate-in fade-in duration-500">
            <PageHeader
                title="Intelligence Matrix"
                description="Predictive analytics and platform performance metrics."
            />

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
                <Card className="bg-primary/5 border-primary/20">
                    <CardHeader className="flex flex-row items-center justify-between pb-2 space-y-0">
                        <CardTitle className="text-sm font-medium">Real-time Intelligence</CardTitle>
                        <Activity className="h-4 w-4 text-primary animate-pulse" />
                    </CardHeader>
                    <CardContent>
                        <div className="text-2xl font-bold">{realtimeUsers}</div>
                        <p className="text-xs text-muted-foreground flex items-center gap-1 mt-1">
                            <span className="relative flex h-2 w-2">
                                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75"></span>
                                <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-700"></span>
                            </span>
                            Active operatives currently online
                        </p>
                    </CardContent>
                </Card>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
                <Card className="shadow-lg border-primary/10">
                    <CardHeader className="border-b bg-slate-50/50">
                        <CardTitle className="flex items-center gap-2">
                            <BarChartIcon className="h-5 w-5 text-primary" />
                            Sales Performance
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="pt-6">
                        {salesData.length > 0 ? (
                            <ResponsiveContainer width="100%" height={300}>
                                <LineChart data={salesData}>
                                    <XAxis dataKey="name" stroke="#888888" fontSize={12} tickLine={false} axisLine={false} />
                                    <YAxis stroke="#888888" fontSize={12} tickLine={false} axisLine={false} tickFormatter={(value) => `$${value}`} />
                                    <Tooltip
                                        contentStyle={{ backgroundColor: 'white', borderRadius: '8px', border: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }}
                                    />
                                    <Legend verticalAlign="top" height={36} />
                                    <Line
                                        type="monotone"
                                        name="Revenue ($)"
                                        dataKey="revenue"
                                        stroke="#f26c0d"
                                        strokeWidth={3}
                                        dot={{ r: 4, fill: '#f26c0d' }}
                                        activeDot={{ r: 6, strokeWidth: 0 }}
                                    />
                                    <Line
                                        type="monotone"
                                        name="Orders"
                                        dataKey="sales"
                                        stroke="#10b981"
                                        strokeWidth={2}
                                        dot={{ r: 3, fill: '#10b981' }}
                                    />
                                </LineChart>
                            </ResponsiveContainer>
                        ) : (
                            <EmptyState
                                icon={<BarChartIcon className="h-12 w-12 text-foreground/80" />}
                                title="No Transactional Intelligence"
                                description="Data streams will initialize once the first sales are detected on the protocol."
                                className="h-[300px]"
                            />
                        )}
                    </CardContent>
                </Card>

                <Card className="shadow-lg border-primary/10">
                    <CardHeader className="border-b bg-slate-50/50">
                        <CardTitle className="flex items-center gap-2">
                            <PieChartIcon className="h-5 w-5 text-primary" />
                            Asset Distribution
                        </CardTitle>
                    </CardHeader>
                    <CardContent className="pt-6">
                        {categoryData.length > 0 ? (
                            <ResponsiveContainer width="100%" height={300}>
                                <PieChart>
                                    <Pie
                                        dataKey="value"
                                        data={categoryData}
                                        cx="50%"
                                        cy="50%"
                                        innerRadius={60}
                                        outerRadius={100}
                                        paddingAngle={5}
                                        label={({ name, percent }) => `${name} ${(percent * 100).toFixed(0)}%`}
                                    >
                                        {categoryData.map((entry, index) => (
                                            <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                                        ))}
                                    </Pie>
                                    <Tooltip
                                        contentStyle={{ backgroundColor: 'white', borderRadius: '8px', border: 'none', boxShadow: '0 4px 12px rgba(0,0,0,0.1)' }}
                                    />
                                </PieChart>
                            </ResponsiveContainer>
                        ) : (
                            <EmptyState
                                icon={<PieChartIcon className="h-12 w-12 text-foreground/80" />}
                                title="No Asset Data Found"
                                description="The matrix requires more listings to generate a meaningful distribution map."
                                className="h-[300px]"
                            />
                        )}
                    </CardContent>
                </Card>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8 mt-8">
                <Card className="shadow-lg border-primary/10">
                    <CardHeader className="border-b bg-slate-50/50">
                        <div className="flex items-center justify-between gap-2">
                            <CardTitle className="flex items-center gap-2">
                                <LogOut className="h-5 w-5 text-primary" />
                                Where Visitors Leave
                            </CardTitle>
                            <div className="flex gap-1">
                                {([7, 30] as const).map((d) => (
                                    <Button key={d} size="sm" variant={exitDays === d ? "default" : "outline"} onClick={() => setExitDays(d)}>
                                        {d}d
                                    </Button>
                                ))}
                            </div>
                        </div>
                        <p className="text-xs text-muted-foreground">
                            Last page viewed before a visitor left or switched away. {exitReport ? exitReport.totalExits.toLocaleString() + " tracked exits" : ""}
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
                                title={exitReport ? "No exits tracked yet" : "Exit data unavailable"}
                                description={exitReport ? "Exit pages appear here as visitors browse and leave the site." : "Could not load exit analytics. Sign out and back in as an admin, then retry."}
                                className="h-[240px]"
                            />
                        )}
                    </CardContent>
                </Card>

                <Card className="shadow-lg border-primary/10">
                    <CardHeader className="border-b bg-slate-50/50">
                        <CardTitle className="flex items-center gap-2">
                            <ExternalLink className="h-5 w-5 text-primary" />
                            Where Visitors Click Out
                        </CardTitle>
                        <p className="text-xs text-muted-foreground">
                            External links clicked (eBay comps, Facebook and so on), last {exitDays} days. {exitReport ? exitReport.totalOutbound.toLocaleString() + " clicks" : ""}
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
                                                {row.samplePath && row.samplePath !== "/" ? <span className="text-muted-foreground">{row.samplePath}</span> : null}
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
                                title={exitReport ? "No outbound clicks yet" : "Outbound data unavailable"}
                                description={exitReport ? "Clicks on external links will show up here." : "Could not load outbound analytics. Sign out and back in as an admin, then retry."}
                                className="h-[240px]"
                            />
                        )}
                    </CardContent>
                </Card>
            </div>
        </div>
    );
}

