import 'server-only';
import { NextRequest } from 'next/server';
import { authAdmin } from '@/lib/firebase/admin';
import { SUPER_ADMIN_EMAILS, SUPER_ADMIN_UIDS } from '@/lib/constants';
import { isEnvSuperAdmin } from './roles';
import { reportDenied } from './server';

/** Verified super admin from a Bearer ID token, else null (and the attempt is logged). */
export async function requireSuperAdminRequest(req: NextRequest): Promise<{ uid: string } | null> {
  const h = req.headers.get('authorization') || '';
  if (h.startsWith('Bearer ')) {
    try {
      const d = await authAdmin.verifyIdToken(h.slice(7), true);
      if (isEnvSuperAdmin(d.uid, d.email, SUPER_ADMIN_EMAILS, SUPER_ADMIN_UIDS, d.email_verified) || d.role === 'superadmin') return { uid: d.uid };
      await reportDenied(req, 'admin_exports', 'Non-super-admin called a security admin API', d.uid, 'role_escalation_attempt');
      return null;
    } catch { /* fallthrough */ }
  }
  await reportDenied(req, 'admin_exports', 'Unauthenticated call to a security admin API');
  return null;
}

/**
 * Verified admin or super admin from a Bearer ID token, else null (and the attempt is logged).
 * Accepts the admin/superadmin custom claim, or a verified-email match on the server
 * super-admin allow-list (so it works before a fresh token claim has been issued).
 */
export async function requireAdminRequest(req: NextRequest): Promise<{ uid: string } | null> {
  const h = req.headers.get('authorization') || '';
  if (h.startsWith('Bearer ')) {
    try {
      const d = await authAdmin.verifyIdToken(h.slice(7), true);
      if (d.role === 'admin' || d.role === 'superadmin' || isEnvSuperAdmin(d.uid, d.email, SUPER_ADMIN_EMAILS, SUPER_ADMIN_UIDS, d.email_verified)) return { uid: d.uid };
      await reportDenied(req, 'admin_exports', 'Non-admin called an admin analytics API', d.uid, 'role_escalation_attempt');
      return null;
    } catch { /* fallthrough */ }
  }
  await reportDenied(req, 'admin_exports', 'Unauthenticated call to an admin analytics API');
  return null;
}
