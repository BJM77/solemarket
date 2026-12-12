import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('server-only', () => ({}));
const { verifyIdToken, reportDenied, loadExitReport } = vi.hoisted(() => ({
  verifyIdToken: vi.fn(),
  reportDenied: vi.fn(async () => {}),
  loadExitReport: vi.fn(async (days: number) => ({ days, totalExits: 3, totalOutbound: 1, exitPages: [], outbound: [] })),
}));
vi.mock('@/lib/firebase/admin', () => ({ authAdmin: { verifyIdToken }, firestoreDb: {} }));
vi.mock('@/lib/security/server', () => ({
  reportDenied,
  guardRoute: vi.fn(async () => null),
  afterRoute: vi.fn(async () => {}),
}));
vi.mock('@/lib/analytics/exit-store', () => ({ loadExitReport }));

import { NextRequest } from 'next/server';
import { GET } from './route';

const req = (auth?: string, qs = '') =>
  new NextRequest('https://benched.au/api/admin/analytics/exits' + qs, { headers: auth ? { authorization: auth } : {} });

beforeEach(() => { vi.clearAllMocks(); });

describe('GET /api/admin/analytics/exits', () => {
  it('rejects requests with no token', async () => {
    const res = await GET(req());
    expect(res.status).toBe(403);
    expect(loadExitReport).not.toHaveBeenCalled();
  });
  it('rejects a signed-in non-admin and logs an escalation attempt', async () => {
    verifyIdToken.mockResolvedValue({ uid: 'u1', email: 'someone@example.com', email_verified: true, role: 'seller' });
    const res = await GET(req('Bearer t'));
    expect(res.status).toBe(403);
    expect(reportDenied).toHaveBeenCalled();
    expect(loadExitReport).not.toHaveBeenCalled();
  });
  it('rejects an invalid token', async () => {
    verifyIdToken.mockRejectedValue(new Error('bad'));
    expect((await GET(req('Bearer nope'))).status).toBe(403);
  });
  it('allows an admin claim and defaults to 7 days', async () => {
    verifyIdToken.mockResolvedValue({ uid: 'a1', email: 'a@x.com', role: 'admin' });
    const res = await GET(req('Bearer t'));
    expect(res.status).toBe(200);
    expect(loadExitReport).toHaveBeenCalledWith(7);
  });
  it('allows bjmack135@gmail.com (verified) even before the superadmin claim exists, and supports 30 days', async () => {
    verifyIdToken.mockResolvedValue({ uid: 'b1', email: 'BJMack135@gmail.com', email_verified: true });
    const res = await GET(req('Bearer t', '?days=30'));
    expect(res.status).toBe(200);
    expect(loadExitReport).toHaveBeenCalledWith(30);
  });
  it('does not trust an unverified email matching the allow-list', async () => {
    verifyIdToken.mockResolvedValue({ uid: 'x', email: 'bjmack135@gmail.com', email_verified: false });
    expect((await GET(req('Bearer t'))).status).toBe(403);
  });
});
