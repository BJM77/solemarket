import type { SecurityZone } from './zones';
import { SECURITY_ZONES } from './zones';

export interface ZoneLockState {
  locked: boolean;
  reason?: string;
  by?: string; // 'auto' or the admin uid
  at?: number; // ms
  auto?: boolean;
}
export type LockdownState = Partial<Record<SecurityZone, ZoneLockState>>;

/** Where lockdown state persists (Firestore system_security/lockdown in production). */
export interface LockdownStore {
  read(): Promise<LockdownState>;
  write(zone: SecurityZone, state: ZoneLockState): Promise<void>;
}

export class MemoryLockdownStore implements LockdownStore {
  state: LockdownState = {};
  async read() { return { ...this.state }; }
  async write(zone: SecurityZone, s: ZoneLockState) { this.state[zone] = s; }
}

/**
 * Lockdown circuit breaker. State is persisted so every container instance honours a
 * lock, and cached in memory for cacheMs so checks stay fast and cheap.
 * If the store can't be read it keeps the last known state (a store outage shouldn't take
 * the site down); a local trip always applies immediately on this instance.
 */
export class CircuitBreaker {
  private cache: LockdownState = {};
  private cachedAt = 0;
  private localTrips: LockdownState = {};

  constructor(private store: LockdownStore, private cacheMs = 5_000, private now: () => number = Date.now) {}

  async state(force = false): Promise<LockdownState> {
    if (force || this.now() - this.cachedAt > this.cacheMs) {
      try {
        this.cache = await this.store.read();
        this.cachedAt = this.now();
        // Persisted state wins once it has caught up with a local trip/unlock.
        for (const z of Object.keys(this.localTrips) as SecurityZone[]) {
          const p = this.cache[z];
          const l = this.localTrips[z]!;
          if (p && (p.at || 0) >= (l.at || 0)) delete this.localTrips[z];
        }
      } catch {
        /* keep last known state */
      }
    }
    return { ...this.cache, ...this.localTrips };
  }

  async isLocked(zone: SecurityZone): Promise<boolean> {
    return (await this.state())[zone]?.locked === true;
  }

  async lock(zone: SecurityZone, reason: string, by: string, auto: boolean): Promise<ZoneLockState> {
    const s: ZoneLockState = { locked: true, reason: reason.slice(0, 300), by, at: this.now(), auto };
    this.localTrips[zone] = s;
    await this.store.write(zone, s);
    return s;
  }

  async unlock(zone: SecurityZone, by: string, reason = 'Unlocked by super admin'): Promise<ZoneLockState> {
    const s: ZoneLockState = { locked: false, reason: reason.slice(0, 300), by, at: this.now(), auto: false };
    this.localTrips[zone] = s;
    await this.store.write(zone, s);
    return s;
  }

  async summary(): Promise<Record<SecurityZone, ZoneLockState>> {
    const st = await this.state(true);
    const out = {} as Record<SecurityZone, ZoneLockState>;
    for (const z of SECURITY_ZONES) out[z] = st[z] || { locked: false };
    return out;
  }
}
