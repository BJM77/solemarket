'use client';

import { useCallback, useEffect, useState } from 'react';
import { PageHeader } from '@/components/layout/PageHeader';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Loader2, Lock, Unlock, ShieldAlert, RefreshCw } from 'lucide-react';
import { useUserPermissions } from '@/hooks/use-user-permissions';
import { getIdTokenLazy } from '@/lib/firebase/lazy';
import { useToast } from '@/hooks/use-toast';

type ZoneState = { locked: boolean; reason?: string; by?: string; at?: number; auto?: boolean };
type Policy = { label: string; perIp: { limit: number; windowMs: number }; perUser: { limit: number; windowMs: number }; global: { limit: number; windowMs: number }; bytes: { limit: number; windowMs: number }; maxPayloadBytes: number; deniedBurst: { limit: number; windowMs: number }; autoLock: boolean };
type Status = { zones: Record<string, ZoneState>; policies: Record<string, Policy>; memory: { rss: number; heapUsed: number; heapTotal: number; heapLimit?: number }; memoryThresholds: { heapUsedRatio: number; rssBytes: number } };
type Event = { id: string; type: string; severity: string; zone?: string; path?: string; detail?: string; uid?: string | null; ipHash?: string; at: number };

const SEVERITY_CLASS: Record<string, string> = {
  low: 'bg-muted text-muted-foreground', medium: 'bg-amber-100 text-amber-800', high: 'bg-orange-100 text-orange-800', critical: 'bg-red-100 text-red-800',
};
const mb = (n: number) => `${Math.round(n / 1048576)} MB`;
const mins = (ms: number) => `${Math.round(ms / 60000)} min`;
const perth = (ms?: number) => (ms ? new Date(ms).toLocaleString('en-AU', { timeZone: 'Australia/Perth' }) + ' AWST' : '');

async function call(path: string, init?: RequestInit) {
  const token = await getIdTokenLazy();
  if (!token) throw new Error('Not signed in');
  const res = await fetch(path, { ...init, headers: { ...(init?.headers || {}), Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

export default function SecurityPage() {
  const { isSuperAdmin, isLoading } = useUserPermissions();
  const { toast } = useToast();
  const [status, setStatus] = useState<Status | null>(null);
  const [events, setEvents] = useState<Event[]>([]);
  const [severity, setSeverity] = useState('');
  const [zone, setZone] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ ...(severity ? { severity } : {}), ...(zone ? { zone } : {}) }).toString();
      const [s, e] = await Promise.all([call('/api/admin/security/lockdown'), call('/api/admin/security/events' + (qs ? '?' + qs : ''))]);
      setStatus(s); setEvents(e.events || []);
    } catch (err) {
      toast({ variant: 'destructive', title: 'Could not load security status', description: (err as Error).message });
    } finally { setLoading(false); }
  }, [severity, zone, toast]);

  useEffect(() => { if (isSuperAdmin) load(); }, [isSuperAdmin, load]);

  const toggle = async (z: string, action: 'lock' | 'unlock') => {
    const reason = window.prompt(action === 'lock' ? `Reason for locking ${z}?` : `Reason for unlocking ${z}?`) || '';
    setBusy(z);
    try {
      await call('/api/admin/security/lockdown', { method: 'POST', body: JSON.stringify({ zone: z, action, reason }) });
      toast({ title: action === 'lock' ? 'Zone locked' : 'Zone unlocked', description: z });
      await load();
    } catch (err) {
      toast({ variant: 'destructive', title: 'Failed', description: (err as Error).message });
    } finally { setBusy(null); }
  };

  if (isLoading) return <div className="flex h-[400px] items-center justify-center"><Loader2 className="h-8 w-8 animate-spin" /></div>;
  if (!isSuperAdmin) return <div className="p-8 text-center text-muted-foreground">Super admins only.</div>;

  return (
    <div className="space-y-6">
      <PageHeader title="Security & Intrusion Detection" description="Data-transfer zones, automatic lockdowns and recent security events." />

      <div className="flex justify-end">
        <Button variant="outline" size="sm" onClick={load} disabled={loading}>
          <RefreshCw className="h-4 w-4 mr-2" /> Refresh
        </Button>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {status && Object.entries(status.zones).map(([z, s]) => {
          const p = status.policies[z];
          return (
            <Card key={z}>
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <CardTitle className="text-base">{z}</CardTitle>
                  <Badge className={s.locked ? 'bg-red-100 text-red-800' : 'bg-emerald-100 text-emerald-800'}>{s.locked ? 'Locked' : 'Active'}</Badge>
                </div>
                <CardDescription>{p?.label}</CardDescription>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                {s.reason && <p className="text-muted-foreground">{s.auto ? 'Auto: ' : ''}{s.reason}{s.at ? ` (${perth(s.at)})` : ''}</p>}
                {p && (
                  <ul className="text-xs text-muted-foreground space-y-0.5">
                    <li>Per IP: {p.perIp.limit} / {mins(p.perIp.windowMs)}</li>
                    <li>Per user: {p.perUser.limit} / {mins(p.perUser.windowMs)}</li>
                    <li>Site-wide: {p.global.limit} / {mins(p.global.windowMs)}{p.autoLock ? ' (auto-lock)' : ''}</li>
                    <li>Data: {mb(p.bytes.limit)} / {mins(p.bytes.windowMs)} · max request {Math.round(p.maxPayloadBytes / 1024)} KB</li>
                    <li>Denied burst: {p.deniedBurst.limit} / {mins(p.deniedBurst.windowMs)}</li>
                  </ul>
                )}
                {s.locked ? (
                  <Button size="sm" variant="outline" className="w-full" disabled={busy === z} onClick={() => toggle(z, 'unlock')}><Unlock className="h-4 w-4 mr-2" /> Unlock</Button>
                ) : (
                  <Button size="sm" variant="destructive" className="w-full" disabled={busy === z} onClick={() => toggle(z, 'lock')}><Lock className="h-4 w-4 mr-2" /> Lock now</Button>
                )}
              </CardContent>
            </Card>
          );
        })}
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base"><ShieldAlert className="h-5 w-5" /> Recent events</CardTitle>
            <div className="flex flex-wrap gap-2 pt-2">
              <select className="border rounded-md px-2 py-1 text-sm bg-background" value={severity} onChange={(e) => setSeverity(e.target.value)} aria-label="Severity">
                <option value="">All severities</option>{['low', 'medium', 'high', 'critical'].map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
              <select className="border rounded-md px-2 py-1 text-sm bg-background" value={zone} onChange={(e) => setZone(e.target.value)} aria-label="Zone">
                <option value="">All zones</option>{status && Object.keys(status.zones).map((z) => <option key={z} value={z}>{z}</option>)}
              </select>
            </div>
          </CardHeader>
          <CardContent>
            {loading ? <Loader2 className="h-6 w-6 animate-spin" /> : events.length === 0 ? (
              <p className="text-sm text-muted-foreground">No security events recorded.</p>
            ) : (
              <ul className="divide-y text-sm">
                {events.map((e) => (
                  <li key={e.id} className="py-2 flex flex-col gap-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge className={SEVERITY_CLASS[e.severity] || ''}>{e.severity}</Badge>
                      <span className="font-semibold">{e.type}</span>
                      {e.zone && <span className="text-muted-foreground">{e.zone}</span>}
                      <span className="text-xs text-muted-foreground ml-auto">{perth(e.at)}</span>
                    </div>
                    <div className="text-xs text-muted-foreground break-all">
                      {e.detail}{e.path ? ` · ${e.path}` : ''}{e.uid ? ` · uid ${e.uid}` : ''}{e.ipHash ? ` · ip#${e.ipHash}` : ''}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>

        <div className="space-y-4">
          {status && (
            <Card>
              <CardHeader><CardTitle className="text-base">Server memory (this instance)</CardTitle></CardHeader>
              <CardContent className="text-sm space-y-1">
                <p>Heap used: {mb(status.memory.heapUsed)}{status.memory.heapLimit ? ` of ${mb(status.memory.heapLimit)}` : ''}</p>
                <p>RSS: {mb(status.memory.rss)}</p>
                <p className="text-xs text-muted-foreground">Alerts at {Math.round(status.memoryThresholds.heapUsedRatio * 100)}% heap or {mb(status.memoryThresholds.rssBytes)} RSS.</p>
              </CardContent>
            </Card>
          )}
          <Card>
            <CardHeader><CardTitle className="text-base">Steps you control</CardTitle></CardHeader>
            <CardContent>
              <ul className="text-sm space-y-2 list-disc pl-4">
                <li>Deploy the rules from your Mac: <code className="text-xs">firebase deploy --only firestore:rules,storage</code></li>
                <li>Remove the old <code className="text-xs">phoneNumber</code> field from the one listing that still has it.</li>
                <li>Turn on Cloudflare rate limiting and &quot;Always Use HTTPS&quot;.</li>
                <li>Turn on Firebase App Check.</li>
                <li>Rotate the exposed Gemini key and restrict the Firebase web key.</li>
              </ul>
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  );
}
