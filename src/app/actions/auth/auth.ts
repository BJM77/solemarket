'use server';

import { firestoreDb } from '@/lib/firebase/admin';
import { SUPER_ADMIN_EMAILS, SUPER_ADMIN_UIDS } from '@/lib/constants';
import { verifyIdToken } from '@/lib/firebase/auth-admin';
import { deriveRole } from '@/lib/security/roles';

export async function syncUserOnLogin(idToken: string) {
    try {
        const decodedToken = await verifyIdToken(idToken);
        const uid = decodedToken.uid;
        const email = decodedToken.email;
        const displayName = decodedToken.name || 'User';

        const userRef = firestoreDb.collection('users').doc(uid);
        const userSnap = await userRef.get();

        // Clear any guest holds associated with this email
        if (email) {
            const guestId = `guest_${email.replace(/\./g, '_')}`;
            const heldProductsQuery = await firestoreDb.collection('products').where('heldBy', '==', guestId).get();
            if (!heldProductsQuery.empty) {
                const batch = firestoreDb.batch();
                heldProductsQuery.docs.forEach((doc: any) => {
                    batch.update(doc.ref, {
                        heldBy: null,
                        holdExpiresAt: null
                    });
                });
                await batch.commit();
                console.log(`[Auth Sync] Cleared ${heldProductsQuery.size} guest holds for ${email}`);
            }
        }

        // Role comes only from server-controlled sources (env super-admin lists, or an admin
        // claim a super admin already granted). Client-writable Firestore flags such as
        // isAdmin / isSuperAdmin are never trusted.
        const role = deriveRole({
            uid,
            email,
            emailVerified: decodedToken.email_verified,
            currentClaimRole: (decodedToken as any).role,
            profile: userSnap.exists ? (userSnap.data() as Record<string, unknown>) : null,
            superAdminEmails: SUPER_ADMIN_EMAILS,
            superAdminUids: SUPER_ADMIN_UIDS,
        });

        console.log(`[Auth Sync] Syncing claims for ${uid} with role: ${role}`);

        // 1. Set Custom Claims for Security Rules
        const { authAdmin } = await import('@/lib/firebase/admin');
        await authAdmin.setCustomUserClaims(uid, { role, admin: role === 'admin' || role === 'superadmin' });

        // 2. Sync Firestore Profile
        const updatePayload: any = {
            email,
            displayName,
            role,
        };
        if (role === 'superadmin' || role === 'admin') {
            updatePayload.isAdmin = true;
            updatePayload.isSuperAdmin = role === 'superadmin';
            updatePayload.accountType = 'seller';
            updatePayload.canSell = true;
        } else {
            // Clear any self-written privilege flags left from before the rules fix.
            updatePayload.isAdmin = false;
            updatePayload.isSuperAdmin = false;
        }

        if (!userSnap.exists) {
            updatePayload.createdAt = new Date();
        }

        await userRef.set(updatePayload, { merge: true });
        // Initialize stats if needed
        const statsRef = firestoreDb.collection('platform_stats').doc('global');
        const statsSnap = await statsRef.get();
        if (!statsSnap.exists) {
            await statsRef.set({
                totalRevenue: 0,
                activeSellers: 0,
                disputeCount: 0,
                totalItems: 0,
            });
        }

        return { success: true, role, tokenRole: (decodedToken as any).role as string | undefined };
    } catch (error: any) {
        console.error("Error syncing user:", error);
        return { success: false, error: error.message };
    }
}
