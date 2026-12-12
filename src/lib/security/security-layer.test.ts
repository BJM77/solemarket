import { describe, it, expect, beforeEach } from 'vitest';
import { SlidingWindow } from './sliding-window';
import { CircuitBreaker, MemoryLockdownStore } from './circuit-breaker';
import { IntrusionDetector, MemoryEventSink, hashIp, isMemoryAnomalous } from './intrusion-detector';
import { TransferGuard } from './transfer-guard';
import { ZONE_POLICIES, type SecurityZone, type ZonePolicy } from './zones';
import { validatePrivateContact, mergeContact } from './private-contacts';

let now = 1_000_000;
const clock = () => now;

describe('SlidingWindow', () => {
  it('counts within the window and forgets old hits', () => {
    const w = new SlidingWindow();
    expect(w.tryTake('k', 2, 1000, 0)).toBe(true);
    expect(w.tryTake('k', 2, 1000, 10)).toBe(true);
    expect(w.tryTake('k', 2, 1000, 20)).toBe(false);
    expect(w.tryTake('k', 2, 1000, 1500)).toBe(true);
  });
  it('sums weights (bytes)', () => {
    const w = new SlidingWindow();
    w.add('b', 1000, 300, 0);
    expect(w.add('b', 1000, 700, 1)).toBe(1000);
    expect(w.total('b', 1000, 2000)).toBe(0);
  });
});

describe('CircuitBreaker', () => {
  it('locks, persists so other instances see it, and unlocks', async () => {
    now = 1_000_000;
    const store = new MemoryLockdownStore();
    const a = new CircuitBreaker(store, 5000, clock);
    const b = new CircuitBreaker(store, 5000, clock);
    expect(await a.isLocked('private_contacts')).toBe(false);
    await a.lock('private_contacts', 'test', 'auto', true);
    expect(await a.isLocked('private_contacts')).toBe(true);
    now += 6000; // past b's cache
    expect(await b.isLocked('private_contacts')).toBe(true);
    await b.unlock('private_contacts', 'admin1');
    now += 6000;
    expect(await a.isLocked('private_contacts')).toBe(false);
    const s = await a.summary();
    expect(Object.keys(s)).toEqual(['private_contacts', 'admin_exports', 'auth_sensitive', 'public_api']);
  });
  it('keeps last known state when the store fails', async () => {
    const store = new MemoryLockdownStore();
    const br = new CircuitBreaker(store, 0, clock);
    await br.lock('admin_exports', 'x', 'u', false);
    store.read = async () => { throw new Error('down'); };
    expect(await br.isLocked('admin_exports')).toBe(true);
  });
});

function tinyPolicies(over: Partial<ZonePolicy> = {}): Record<SecurityZone, ZonePolicy> {
  const p: ZonePolicy = { ...ZONE_POLICIES.private_contacts, perIp: { limit: 3, windowMs: 60_000 }, perUser: { limit: 5, windowMs: 60_000 },
    global: { limit: 6, windowMs: 60_000 }, bytes: { limit: 1000, windowMs: 60_000 }, maxPayloadBytes: 100, deniedBurst: { limit: 4, windowMs: 60_000 }, autoLock: true, ...over };
  return { private_contacts: p, admin_exports: p, auth_sensitive: p, public_api: { ...p, autoLock: false } };
}

describe('TransferGuard', () => {
  let sink: MemoryEventSink; let breaker: CircuitBreaker; let guard: TransferGuard;
  beforeEach(() => {
    now = 5_000_000;
    sink = new MemoryEventSink();
    breaker = new CircuitBreaker(new MemoryLockdownStore(), 0, clock);
    guard = new TransferGuard(breaker, new IntrusionDetector(sink, clock), tinyPolicies(), clock);
  });

  it('rate limits per IP with 429', async () => {
    for (let i = 0; i < 3; i++) expect((await guard.check({ zone: 'private_contacts', ip: '1.1.1.1' })).allowed).toBe(true);
    const r = await guard.check({ zone: 'private_contacts', ip: '1.1.1.1' });
    expect(r).toEqual({ allowed: false, status: 429, reason: 'Too many requests' });
    expect(sink.events.some((e) => e.type === 'rate_limited')).toBe(true);
  });

  it('rejects oversized payloads with 413', async () => {
    const r = await guard.check({ zone: 'private_contacts', ip: '2.2.2.2', requestBytes: 101 });
    expect(r.allowed).toBe(false);
    if (!r.allowed) expect(r.status).toBe(413);
  });

  it('auto-trips lockdown when site-wide volume is exceeded, then refuses everything with 503', async () => {
    for (let i = 0; i < 6; i++) await guard.check({ zone: 'private_contacts', ip: '10.0.0.' + i });
    const r = await guard.check({ zone: 'private_contacts', ip: '10.0.1.1' });
    expect(r).toMatchObject({ allowed: false, status: 503 });
    expect(await breaker.isLocked('private_contacts')).toBe(true);
    expect(sink.events.find((e) => e.type === 'lockdown_tripped')?.severity).toBe('critical');
    const after = await guard.check({ zone: 'private_contacts', ip: '9.9.9.9' });
    expect(after).toMatchObject({ allowed: false, status: 503, reason: 'Service Locked Down' });
    await breaker.unlock('private_contacts', 'admin');
    guard.windows.reset();
    expect((await guard.check({ zone: 'private_contacts', ip: '9.9.9.9' })).allowed).toBe(true);
  });

  it('auto-trips on byte volume', async () => {
    await guard.recordBytes({ zone: 'admin_exports', ip: '1.2.3.4' }, 1001);
    expect(await breaker.isLocked('admin_exports')).toBe(true);
  });

  it('auto-trips on a burst of denied attempts', async () => {
    for (let i = 0; i < 5; i++) await guard.recordDenied({ zone: 'auth_sensitive', ip: '6.6.6.' + i }, 'probe');
    expect(await breaker.isLocked('auth_sensitive')).toBe(true);
  });

  it('public_api throttles and alerts but never auto-locks', async () => {
    for (let i = 0; i < 8; i++) await guard.check({ zone: 'public_api', ip: '7.7.7.' + i });
    expect(await breaker.isLocked('public_api')).toBe(false);
    expect(sink.events.some((e) => e.type === 'transfer_volume_exceeded')).toBe(true);
  });

  it('never stores raw IPs', async () => {
    await guard.recordDenied({ zone: 'private_contacts', ip: '203.0.113.9' }, 'x');
    expect(JSON.stringify(sink.events)).not.toContain('203.0.113.9');
    expect(sink.events[0].ipHash).toBe(hashIp('203.0.113.9'));
  });
});

describe('IntrusionDetector', () => {
  it('dedupes repeat low/medium events but always writes critical', async () => {
    now = 9_000_000;
    const sink = new MemoryEventSink();
    const d = new IntrusionDetector(sink, clock);
    await d.record({ type: 'rate_limited', severity: 'medium', zone: 'public_api', ipHash: 'a' });
    await d.record({ type: 'rate_limited', severity: 'medium', zone: 'public_api', ipHash: 'a' });
    await d.record({ type: 'lockdown_tripped', severity: 'critical', zone: 'public_api' });
    await d.record({ type: 'lockdown_tripped', severity: 'critical', zone: 'public_api' });
    expect(sink.events.map((e) => e.type)).toEqual(['rate_limited', 'lockdown_tripped', 'lockdown_tripped']);
  });
  it('caps writes per minute', async () => {
    const sink = new MemoryEventSink();
    const d = new IntrusionDetector(sink, clock, 3);
    for (let i = 0; i < 10; i++) await d.record({ type: 'denied_access', severity: 'high', ipHash: String(i) });
    expect(sink.events.length).toBe(3);
  });
  it('detects memory anomalies with a cooldown', async () => {
    now = 20_000_000;
    const sink = new MemoryEventSink();
    const d = new IntrusionDetector(sink, clock);
    const hot = { rss: 100, heapUsed: 90, heapTotal: 95, heapLimit: 100 };
    const ok = { rss: 100, heapUsed: 10, heapTotal: 50, heapLimit: 100 };
    expect(isMemoryAnomalous(ok)).toBe(false);
    expect(isMemoryAnomalous(hot)).toBe(true);
    expect(await d.checkMemory({ zone: 'admin_exports' }, hot)).toBe(true);
    expect(await d.checkMemory({ zone: 'admin_exports' }, hot)).toBe(false);
    now += 6 * 60_000;
    expect(await d.checkMemory({ zone: 'admin_exports' }, hot)).toBe(true);
    expect(sink.events.filter((e) => e.type === 'memory_anomaly').length).toBe(2);
  });
});

describe('private contact vault validation', () => {
  it('accepts known fields and normalises', () => {
    const v = validatePrivateContact({ phoneNumber: '0400 123 456', abn: '12 345 678 901', postcode: '6000' });
    expect(v).toEqual({ ok: true, value: { phoneNumber: '0400 123 456', abn: '12345678901', postcode: '6000' } });
  });
  it('rejects unknown fields, bad types and bad formats', () => {
    expect(validatePrivateContact({ role: 'admin' }).ok).toBe(false);
    expect(validatePrivateContact({ phoneNumber: 5 }).ok).toBe(false);
    expect(validatePrivateContact({ contactEmail: 'nope' }).ok).toBe(false);
    expect(validatePrivateContact({ postcode: '60000' }).ok).toBe(false);
    expect(validatePrivateContact([]).ok).toBe(false);
    expect(validatePrivateContact({}).ok).toBe(false);
  });
  it('reads the vault first and falls back to the legacy users doc', () => {
    expect(mergeContact({ phoneNumber: '1', payId: 'p' }, { phoneNumber: '2' })).toMatchObject({ phoneNumber: '1', payId: 'p', source: 'vault' });
    expect(mergeContact({ payId: 'p' }, { phoneNumber: '2' })).toMatchObject({ phoneNumber: '2', source: 'vault' });
    expect(mergeContact(null, { phoneNumber: '2', email: 'e@x.com' })).toMatchObject({ phoneNumber: '2', contactEmail: 'e@x.com', source: 'legacy' });
    expect(mergeContact(null, null)).toEqual({ source: 'none' });
  });
});
