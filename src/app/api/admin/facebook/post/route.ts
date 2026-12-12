import { AuthenticatedRequest, withAuth } from '@/lib/auth-wrapper';
import { SUPER_ADMIN_EMAILS, SUPER_ADMIN_UIDS } from '@/lib/constants';
import { NextResponse } from 'next/server';
import { guardRoute, reportDenied } from '@/lib/security/server';

/**
 * Admin API: Post to Official Facebook Page
 * This uses the Facebook Graph API to create a post on the Benched.au page wall.
 */
export const POST = withAuth(async (request: AuthenticatedRequest) => {
    try {
        const decodedToken = request.user!;
        
        // Posting to the official page is admin / super-admin only (verified custom claims,
        // or the server-side super-admin allow-list).
        const isEnvSuperAdmin = SUPER_ADMIN_UIDS.includes(decodedToken.uid) ||
                           (!!decodedToken.email && decodedToken.emailVerified !== false && SUPER_ADMIN_EMAILS.includes(decodedToken.email.toLowerCase()));
        if (!isEnvSuperAdmin && decodedToken.role !== 'admin' && decodedToken.role !== 'superadmin') {
            await reportDenied(request, 'admin_exports', 'Non-admin tried to post to the Facebook page', decodedToken.uid, 'role_escalation_attempt');
            return NextResponse.json({ error: 'Forbidden: admins only.' }, { status: 403 });
        }
        const blocked = await guardRoute(request, 'admin_exports', decodedToken.uid);
        if (blocked) return blocked;

        const body = await request.json().catch(() => null);
        const title = typeof body?.title === 'string' ? body.title.slice(0, 200) : '';
        const imageUrl = typeof body?.imageUrl === 'string' ? body.imageUrl.slice(0, 2000) : '';
        const link = typeof body?.link === 'string' ? body.link.slice(0, 2000) : '';
        if (!title || !/^https:\/\/(www\.)?benched\.au\//.test(link)) {
            return NextResponse.json({ error: 'Invalid post details.' }, { status: 400 });
        }

        const PAGE_ID = process.env.FACEBOOK_PAGE_ID || '61586602780294';
        const ACCESS_TOKEN = process.env.FACEBOOK_PAGE_ACCESS_TOKEN;

        if (!ACCESS_TOKEN) {
            return NextResponse.json({ 
                error: 'Facebook Page Access Token not configured in environment variables.' 
            }, { status: 500 });
        }

        // Facebook Graph API call: Post to page feed
        // Documentation: https://developers.facebook.com/docs/graph-api/reference/v22.0/page/feed
        const fbResponse = await fetch(`https://graph.facebook.com/v22.0/${PAGE_ID}/feed`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                message: `🔥 JUST IN: ${title}\n\nCheck it out now on Benched.au!\n\n${link}`,
                link: link,
                picture: imageUrl,
                access_token: ACCESS_TOKEN
            })
        });

        const fbData = await fbResponse.json();

        if (!fbResponse.ok) {
            console.error('Facebook Graph API Error:', fbData);
            return NextResponse.json({ 
                error: fbData.error?.message || 'Failed to post to Facebook' 
            }, { status: fbResponse.status });
        }

        return NextResponse.json({ 
            success: true, 
            postId: fbData.id,
            message: 'Successfully posted to Facebook Page Wall!' 
        });

    } catch (error: any) {
        console.error('Facebook Posting Error:', error);
        return NextResponse.json({ error: 'Failed to post to Facebook' }, { status: 500 });
    }
}, { requiredRole: ['admin', 'superadmin'] });
