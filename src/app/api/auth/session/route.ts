import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { checkRateLimit } from "@/lib/rate-limit-guard";
import {
    SESSION_RATE_LIMIT_GLOBAL,
    SESSION_RATE_LIMIT_PER_IP,
    SESSION_RATE_WINDOW_MS,
} from "./limits";

export async function POST(request: NextRequest) {
    const cfIp = request.headers.get("cf-connecting-ip");
    const forwarded = request.headers.get("x-forwarded-for");
    const ip = (cfIp || (forwarded ? forwarded.split(",").pop() : null) || "unknown").trim();
    const retryAfterSec = String(Math.ceil(SESSION_RATE_WINDOW_MS / 1000));
    const windowSeconds = Math.ceil(SESSION_RATE_WINDOW_MS / 1000);
    // The e2e emulator build (CI only; never set in production) has every browser on one IP and signs in
    // dozens of times a minute, so the per-IP limit would randomly fail sign-ins there.
    const limiterOff =
        process.env.NEXT_PUBLIC_E2E_EMULATORS === 'true' && (process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || '').startsWith('demo-');
    if (
        !limiterOff && (
        !(await checkRateLimit("auth-session-ip", { limit: SESSION_RATE_LIMIT_PER_IP, windowSeconds, identifier: ip, persistent: true })) ||
        !(await checkRateLimit("auth-session-global", { limit: SESSION_RATE_LIMIT_GLOBAL, windowSeconds, identifier: "all", persistent: true })))
    ) {
        return NextResponse.json(
            { error: "Too many session requests. Please try again shortly." },
            { status: 429, headers: { "Retry-After": retryAfterSec } }
        );
    }

    try {
        let idToken = null;
        try {
            const body = await request.json();
            idToken = body.idToken;
        } catch (e) {
            // body might be empty
        }

        if (!idToken) {
            const authHeader = request.headers.get("authorization");
            if (authHeader && authHeader.startsWith("Bearer ")) {
                idToken = authHeader.split("Bearer ")[1];
            }
        }

        if (!idToken) {
            (await cookies()).delete("session");
            return NextResponse.json({ status: "success" }, { status: 200 });
        }

        const { authAdmin } = await import('@/lib/firebase/admin');
        const cookieStore = await cookies();
        const existingSessionCookie = cookieStore.get("session")?.value;

        if (existingSessionCookie) {
            try {
                // If they already have a valid session, just return 200 and skip recreating it
                const existing = await authAdmin.verifySessionCookie(existingSessionCookie, true);
                const incoming = await authAdmin.verifyIdToken(idToken);
                // Only reuse the cookie if it belongs to the same user AND carries the
                // same role claim. Otherwise a cookie minted before the role claim was
                // set (e.g. new admin) would block /admin in middleware for 5 days.
                if (existing.uid === incoming.uid && (existing as any).role === (incoming as any).role) {
                    return NextResponse.json({ status: "success" }, { status: 200 });
                }
            } catch (err) {
                // Session expired or invalid, we will try to create a new one below if the ID token is fresh
            }
        }

        // Verify the ID token first
        const decodedIdToken = await authAdmin.verifyIdToken(idToken);

        // ALWAYS allow session creation if the ID token is valid. 
        // Previously we checked if auth_time was < 5 mins, but this caused 
        // persistent 401s for returning users who were still logged into 
        // the client SDK but had no session cookie.

        // expiry: 5 days
        const expiresIn = 60 * 60 * 24 * 5 * 1000;

        const sessionCookie = await authAdmin.createSessionCookie(idToken, { expiresIn });

        cookieStore.set("session", sessionCookie, {
            maxAge: Math.floor(expiresIn / 1000), // Next.js maxAge takes seconds
            httpOnly: true,
            secure: process.env.NODE_ENV === "production",
            path: "/",
            sameSite: "lax",
        });

        // Trigger user sync (claims, holds, role) safely on the server side
        try {
            const { syncUserOnLogin } = await import('@/app/actions/auth/auth');
            const sync: any = await syncUserOnLogin(idToken);
            // The cookie above was minted from a token without the freshly-set role
            // claim. Ask the client to refresh its ID token and call us again.
            if (sync?.success && sync.role && sync.role !== sync.tokenRole) {
                return NextResponse.json({ status: "success", refreshToken: true }, { status: 200 });
            }
        } catch (syncErr) {
            console.warn('[Session API] User sync warning:', syncErr);
        }

        return NextResponse.json({ status: "success" }, { status: 200 });

    } catch (error) {
        console.error('Session creation failed:', error);
        return NextResponse.json({ error: "Internal Server Error" }, { status: 500 });
    }
}


export async function DELETE() {
    (await cookies()).delete("session");
    return NextResponse.json({ status: "success" }, { status: 200 });
}
