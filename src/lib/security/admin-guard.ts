import 'server-only';
import { ensureActionAuth, type AuthContext } from '@/lib/action-utils';

/** Server-action gate: a verified Firebase ID token whose custom claim is admin or superadmin. */
export async function requireAdminAction(idToken?: string | null): Promise<AuthContext> {
  if (!idToken || typeof idToken !== 'string') throw new Error('Unauthorized: Authentication required.');
  return ensureActionAuth(idToken, ['admin', 'superadmin']);
}

/** Server-action gate: verified super admin only. */
export async function requireSuperAdminAction(idToken?: string | null): Promise<AuthContext> {
  if (!idToken || typeof idToken !== 'string') throw new Error('Unauthorized: Authentication required.');
  return ensureActionAuth(idToken, ['superadmin']);
}
