/**
 * Data-transfer zones. Every guarded route declares which zone it moves data in, and
 * each zone has explicit low-volume limits. Sensitive zones auto-lock when exceeded.
 */
export type SecurityZone = 'private_contacts' | 'admin_exports' | 'auth_sensitive' | 'public_api';
export const SECURITY_ZONES: readonly SecurityZone[] = ['private_contacts', 'admin_exports', 'auth_sensitive', 'public_api'];

export interface Window { limit: number; windowMs: number }

export interface ZonePolicy {
  label: string;
  /** Requests per IP. Exceeding returns 429. */
  perIp: Window;
  /** Requests per signed-in user. Exceeding returns 429. */
  perUser: Window;
  /** Requests site-wide (this instance). Exceeding trips lockdown when autoLock. */
  global: Window;
  /** Bytes moved site-wide per window. Exceeding trips lockdown when autoLock. */
  bytes: { limit: number; windowMs: number };
  /** Largest single request/response body allowed. */
  maxPayloadBytes: number;
  /** Denied/unauthorised attempts (any source) before lockdown when autoLock. */
  deniedBurst: Window;
  /** Sensitive zones lock themselves automatically; public zones only throttle and alert. */
  autoLock: boolean;
}

const MIN = 60_000;

export const ZONE_POLICIES: Record<SecurityZone, ZonePolicy> = {
  private_contacts: {
    label: 'Private contacts (phone, email, PayID, address)',
    perIp: { limit: 10, windowMs: 10 * MIN },
    perUser: { limit: 30, windowMs: 60 * MIN },
    global: { limit: 120, windowMs: 10 * MIN },
    bytes: { limit: 256 * 1024, windowMs: 10 * MIN },
    maxPayloadBytes: 4 * 1024,
    deniedBurst: { limit: 25, windowMs: 5 * MIN },
    autoLock: true,
  },
  admin_exports: {
    label: 'Admin APIs and exports',
    perIp: { limit: 120, windowMs: 10 * MIN },
    perUser: { limit: 120, windowMs: 10 * MIN },
    global: { limit: 600, windowMs: 10 * MIN },
    bytes: { limit: 50 * 1024 * 1024, windowMs: 10 * MIN },
    maxPayloadBytes: 64 * 1024,
    deniedBurst: { limit: 20, windowMs: 5 * MIN },
    autoLock: true,
  },
  auth_sensitive: {
    label: 'One-time links and account actions',
    perIp: { limit: 20, windowMs: 10 * MIN },
    perUser: { limit: 40, windowMs: 10 * MIN },
    global: { limit: 300, windowMs: 10 * MIN },
    bytes: { limit: 2 * 1024 * 1024, windowMs: 10 * MIN },
    maxPayloadBytes: 4 * 1024,
    deniedBurst: { limit: 50, windowMs: 10 * MIN },
    autoLock: true,
  },
  public_api: {
    label: 'Public listing API and image proxy',
    perIp: { limit: 120, windowMs: MIN },
    perUser: { limit: 240, windowMs: MIN },
    global: { limit: 5000, windowMs: MIN },
    bytes: { limit: 1536 * 1024 * 1024, windowMs: 10 * MIN },
    maxPayloadBytes: 25 * 1024 * 1024,
    deniedBurst: { limit: 300, windowMs: 5 * MIN },
    autoLock: false,
  },
};

export function isSecurityZone(v: unknown): v is SecurityZone {
  return typeof v === 'string' && (SECURITY_ZONES as readonly string[]).includes(v);
}
