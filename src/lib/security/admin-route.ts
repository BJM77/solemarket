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
      if (isEnvSuperAdmin(d.uid, d.email, SUPER_ADMIN_EMAILS, SUPER_ADMIN_UIDS) || d.role === 'superadmin') return { uid: d.uid };
      await reportDenied(req, 'admin_exports', 'Non-super-admin called a security admin API', d.uid, 'role_escalation_attempt');
      return null;
    } catch { /* fallthrough */ }
  }
  await reportDenied(req, 'admin_exports', 'Unauthenticated call to a security admin API');
  return null;
}
