import { NextResponse } from 'next/server';

/**
 * centralized security utilities for hardening the platform.
 */

export const IS_PROD = process.env.NODE_ENV === 'production';
export const PROJECT_ID = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || '';
export const IS_STRICT_PROD = IS_PROD || PROJECT_ID.includes('-prod');

/**
 * Blocks execution if in a production environment.
 * Used for dev-only routes like seeding and claim elevation.
 */
export function enforceDevOnly() {
    if (IS_STRICT_PROD) {
        return NextResponse.json(
            { error: 'Forbidden: This action is disabled in production environments for safety.' },
            { status: 403 }
        );
    }
    return null;
}
