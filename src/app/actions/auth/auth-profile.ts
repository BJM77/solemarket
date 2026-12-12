'use server';

import { firestoreDb } from '@/lib/firebase/admin';
import { getUserIdFromSession } from '../seller/seller-actions'; // Reuse this robust token decrypter
import { safeSelfAccountType } from '@/lib/security/roles';

export async function completeUserProfile(data: {
    accountType: 'buyer' | 'seller';
    phoneNumber: string;
    location: string;
    storeName?: string;
    storeDescription?: string;
    acceptsStripe?: boolean;
    acceptsCOD?: boolean;
    acceptsPayID?: boolean;
    idToken?: string;
}) {
    try {
        const uid = await getUserIdFromSession(data.idToken);
        if (!uid) {
            return { success: false, error: 'Unauthorized. Please sign in again.' };
        }

        // Server actions accept any payload: only buyer/seller may be self-selected.
        const accountType = safeSelfAccountType(data?.accountType);
        if (!accountType) {
            return { success: false, error: 'Invalid account type.' };
        }

        const userRef = firestoreDb.collection('users').doc(uid);
        const userSnap = await userRef.get();

        if (!userSnap.exists) {
            return { success: false, error: 'User profile not found.' };
        }

        const updateData: any = {
            accountType,
            phoneNumber: typeof data.phoneNumber === 'string' ? data.phoneNumber.slice(0, 32) : '',
            location: typeof data.location === 'string' ? data.location.slice(0, 120) : '',
            agreedToTerms: true,
        };

        if (accountType === 'seller') {
            updateData.storeName = data.storeName || '';
            updateData.storeDescription = data.storeDescription || '';
            updateData.acceptsStripe = data.acceptsStripe ?? false;
            updateData.acceptsCOD = data.acceptsCOD ?? false;
            updateData.acceptsPayID = data.acceptsPayID ?? false;
        }

        // Never downgrade an existing admin / business role.
        const existingRole = userSnap.data()?.role;
        const keepRole = existingRole === 'admin' || existingRole === 'superadmin' || existingRole === 'business';
        if (!keepRole) updateData.role = accountType;

        await userRef.set(updateData, { merge: true });

        if (!keepRole) {
            const { authAdmin } = await import('@/lib/firebase/admin');
            const current = (await authAdmin.getUser(uid)).customClaims || {};
            if (current.role !== 'admin' && current.role !== 'superadmin') {
                await authAdmin.setCustomUserClaims(uid, { ...current, role: accountType, admin: false });
            }
        }

        return { success: true };
    } catch (error: any) {
        console.error('Error completing user profile:', error);
        return { success: false, error: error.message || 'Failed to complete profile.' };
    }
}
