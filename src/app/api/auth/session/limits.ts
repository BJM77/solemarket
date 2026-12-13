/**
 * Explicit rate-limit constants for POST /api/auth/session.
 * Shared between the route handler and its unit tests so limits never drift.
 *
 * Note: memoryRateLimit is per-instance (App Hosting runs minInstances: 1;
 * TODO: upgrade to a shared Redis/Upstash store if scaling horizontally).
 */
export const SESSION_RATE_LIMIT_PER_IP = 30;
export const SESSION_RATE_LIMIT_GLOBAL = 300;
export const SESSION_RATE_WINDOW_MS = 60_000;
