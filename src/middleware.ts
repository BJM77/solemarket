import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

import { jwtVerify, decodeProtectedHeader, importX509, decodeJwt } from 'jose';
import { SUPER_ADMIN_UIDS, SUPER_ADMIN_EMAILS } from '@/lib/constants';
import { STOREFRONT_HEADER, resolveStorefrontId } from '@/config/storefronts';
import { isCoinsPath } from '@/lib/coin-listings';
import { routeCoinsHost, routeMainHost, routePokemonHost } from '@/lib/storefront-routing';
import { isSellerAreaProtected } from '@/lib/auth/protected-routes';
import { collapseDuplicatedPath } from '@/lib/seo/duplicated-path';

// Cache keys in memory during Edge function execution
let cachedPublicKeys: Record<string, string> | null = null;
let keysExpiry = 0;

async function getFirebasePublicKeys() {
  if (cachedPublicKeys && Date.now() < keysExpiry) {
    return cachedPublicKeys;
  }
  const res = await fetch('https://www.googleapis.com/identitytoolkit/v3/relyingparty/publicKeys', {
    next: { revalidate: 3600 } // Cache for 1 hour
  });
  const keys = await res.json();
  const maxAgeMatch = res.headers.get('cache-control')?.match(/max-age=(\d+)/);
  const maxAge = maxAgeMatch ? parseInt(maxAgeMatch[1], 10) * 1000 : 3600000;

  cachedPublicKeys = keys;
  keysExpiry = Date.now() + maxAge;
  return keys;
}

const EXPLOIT_SCANNER_RE = /(?:^|\/)(?:\.env(?:\.[^/]+)?|\.git(?:\/|$)|wp-login\.php|wp-admin(?:\/|$)|wp-content(?:\/|$)|xmlrpc\.php|phpinfo\.php|cgi-bin(?:\/|$))|\.(?:php|asp|aspx|jsp|bak|sql)$/i;

export async function middleware(request: NextRequest) {
  if (EXPLOIT_SCANNER_RE.test(request.nextUrl.pathname)) {
    return new NextResponse(null, { status: 404 });
  }

  const isDev = process.env.NODE_ENV === 'development';

  const cspHeader = `
    default-src 'self';
    script-src 'self' 'unsafe-inline' ${isDev ? "'unsafe-eval'" : ""} https://apis.google.com https://www.googletagmanager.com https://js.stripe.com https://m.stripe.network https://cdn.jsdelivr.net https://static.cloudflareinsights.com https://connect.facebook.net https://www.google.com/recaptcha/ https://www.gstatic.com/recaptcha/;
    worker-src 'self' blob:;
    style-src 'self' 'unsafe-inline' https://fonts.googleapis.com;
    img-src 'self' data: blob: https: *.googleapis.com *.firebasestorage.app *.firebaseapp.com https://www.facebook.com *.unsplash.com;
    font-src 'self' https://fonts.gstatic.com;
    object-src 'none';
    base-uri 'self';
    form-action 'self' https://www.facebook.com;
    frame-ancestors 'none';
    frame-src https://js.stripe.com https://hooks.stripe.com https://*.firebaseapp.com https://www.facebook.com https://www.google.com/recaptcha/ https://recaptcha.google.com/recaptcha/;
    connect-src 'self' https://*.googleapis.com https://firebaseremoteconfig.googleapis.com https://*.firebasestorage.app https://*.firebaseapp.com https://www.googletagmanager.com https://www.google-analytics.com https://api.stripe.com https://maps.googleapis.com https://*.facebook.com blob: data:;
    ${isDev ? '' : 'upgrade-insecure-requests;'}
  `.replace(/\s{2,}/g, ' ').trim();

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('Content-Security-Policy', cspHeader);
  const host = request.headers.get('x-forwarded-host') || request.headers.get('host') || '';
  const hostname = host.split(',')[0].trim().toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');
  // www.benched.au currently 403s at Cloudflare (error 1000) before this runs.
  // When that DNS conflict is fixed, send www to the apex so there is one indexable host.
  if (hostname === 'www.benched.au') {
    const dest = request.nextUrl.clone();
    dest.protocol = 'https:';
    dest.hostname = 'benched.au';
    dest.port = '';
    return NextResponse.redirect(dest, 308);
  }
  // Repair "/x,/x" paths from Next's duplicated redirect Location header (see duplicated-path.ts).
  const collapsedPath = collapseDuplicatedPath(request.nextUrl.pathname);
  if (collapsedPath) {
    const dest = request.nextUrl.clone();
    dest.pathname = collapsedPath;
    return NextResponse.redirect(dest, 308);
  }
  const hostStorefront = resolveStorefrontId(host);

  // 1. Security Headers (Always Safe & Recommended)
  requestHeaders.set('X-Frame-Options', 'DENY');
  requestHeaders.set('X-Content-Type-Options', 'nosniff');
  requestHeaders.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  requestHeaders.set('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
  requestHeaders.set('X-XSS-Protection', '1; mode=block');
  if (!isDev) {
    requestHeaders.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  // Multi-storefront routing. The coins storefront lives in src/app/coins: on
  // coins.benched.au, "/browse" is served from /coins/browse (and /coins/... links
  // work as-is); on benched.au it's reached at /coins. See lib/storefront-routing.ts.
  const pathname = request.nextUrl.pathname;
  // pokemon.benched.au works the same way with src/app/pokemon (Pokémon and other TCG listings only).
  const route = hostStorefront === 'coins'
    ? routeCoinsHost(pathname, request.nextUrl.search, request.nextUrl, host)
    : hostStorefront === 'pokemon'
      ? routePokemonHost(pathname, request.nextUrl.search, request.nextUrl, host)
      : routeMainHost(pathname, request.nextUrl.searchParams);
  if (route.type === 'redirect') {
    return NextResponse.redirect(new URL(route.url, request.url), route.temporary ? 307 : 308);
  }
  const internalPath = route.type === 'rewrite' ? route.pathname : pathname;
  // Tell server code which storefront this request is for (never trust a client-sent value).
  requestHeaders.set(STOREFRONT_HEADER, hostStorefront === 'coins' || isCoinsPath(internalPath) ? 'coins' : hostStorefront);

  // 1. Critical Bypass: Allow internal Next.js and all static files to pass through instantly.
  // This prevents MIME-type errors and ChunkLoadErrors during development.
  const isStaticFile = pathname.includes('.') || pathname.startsWith('/_next');

  if (route.type !== 'rewrite' && (isStaticFile || pathname.startsWith('/api/'))) {
    return NextResponse.next();
  }

  const response = route.type === 'rewrite'
    ? NextResponse.rewrite(new URL(internalPath + request.nextUrl.search, request.url), { request: { headers: requestHeaders } })
    : NextResponse.next({
        request: {
          headers: requestHeaders,
        },
      });

  response.headers.set('Content-Security-Policy', cspHeader);
  response.headers.set('X-Frame-Options', 'DENY');
  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
  response.headers.set('X-XSS-Protection', '1; mode=block');
  if (!isDev) {
    response.headers.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }

  // 1.5. SEO Rules (Noindex parametric search pages to prevent crawl bloat)
  const searchParams = request.nextUrl.searchParams;
  const hasFilterParams = ['price', 'size', 'condition', 'brand', 'model', 'sort', 'colorway'].some(param => searchParams.has(param));
  if (hasFilterParams) {
    response.headers.set('X-Robots-Tag', 'noindex, follow');
  }

  // 2. Route Protection
  const session = request.cookies.get('session') || request.cookies.get('__session');
  let isAuth = false;
  let userRole = 'user';

  if (session?.value) {
    try {
      const token = session.value;
      const header = decodeProtectedHeader(token);

      // E2E only: emulator session cookies are unsigned. Accepted solely in builds made with
      // NEXT_PUBLIC_E2E_EMULATORS=true against a demo-* project (never set in apphosting.yaml).
      const e2eProject = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID || '';
      if (!header.kid && process.env.NEXT_PUBLIC_E2E_EMULATORS === 'true' && e2eProject.startsWith('demo-')) {
        const payload = decodeJwt(token);
        if (payload.aud === e2eProject && payload.exp && payload.exp > Date.now() / 1000) {
          isAuth = true;
          userRole = 'user';
        }
      } else if (header.kid) {
        const publicKeys = await getFirebasePublicKeys();
        const pem = publicKeys[header.kid];

        if (pem) {
          const publicKey = await importX509(pem, 'RS256');

          const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID;
          const { payload } = await jwtVerify(token, publicKey, {
            audience: projectId,
            issuer: `https://session.firebase.google.com/${projectId}`,
            algorithms: ['RS256']
          });

          // Token is cryptographically verified
          const currentTime = Date.now() / 1000;
          if (payload.exp && payload.exp > currentTime) {
            isAuth = true;
            const isSuper = payload.sub && (
              SUPER_ADMIN_UIDS.includes(payload.sub) ||
              (payload.email && payload.email_verified === true && SUPER_ADMIN_EMAILS.includes((payload.email as string).toLowerCase()))
            );
            userRole = isSuper ? 'superadmin' : ((payload.role as string) || 'user');
          }
        }
      }
    } catch (error) {
      console.warn("Middleware Auth Verification Failed:", error);
      isAuth = false;
    }
  }

  // Protect Admin Routes
  if (internalPath.startsWith('/admin')) {
    const isAdmin = isAuth && (userRole === 'admin' || userRole === 'superadmin');
    if (!isAdmin) {
      const signInUrl = new URL('/sign-in', request.url);
      signInUrl.searchParams.set('redirect', request.nextUrl.pathname);
      return NextResponse.redirect(signInUrl);
    }
  }

  // Protect seller tools. Public: the /sell landing page, the /sellers directory and seller
  // storefronts (/seller/{id}), so signed-out buyers can browse and buy.
  if (isSellerAreaProtected(internalPath)) {
    if (!isAuth) {
      const signInUrl = new URL('/sign-in', request.url);
      signInUrl.searchParams.set('redirect', request.nextUrl.pathname);
      return NextResponse.redirect(signInUrl);
    }
  }

  return response;
}

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - api (API routes)
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico
     * (sitemap.xml and robots.txt do reach middleware: the coins host serves its own.)
     *
     * Also skipped, so Firebase App Hosting's CDN may cache them (it never caches a route
     * middleware matches): the homepage, the info pages, listing/topic pages, and the public
     * section indexes (/browse, /cards, /shoes, /coins, /pokemon, /multibuy, /wtb). They need no
     * sign-in check; their headers, www redirect and storefront-host routing are in
     * next.config.js via src/config/edge-routing.js. Keep this list in sync with that file
     * (src/config/edge-routing.test.ts checks it).
     */
    '/((?!$|api|_next/static|_next/image|favicon.ico|browse(?:/)?$|multibuy(?:/)?$|wtb(?:/)?$|(?:cards|shoes|coins|pokemon)/?$|(?:help|terms|privacy|about|contact|dmca|report-infringement|prohibited-items|safety-tips|authenticity|size-guide|how-it-works|drops|card-drops|guides|journal|players|sets|perth)(?:/|$)|(?:cards|shoes|coins|pokemon)/(?!page/|sell/)[^/]+/[^/]+/?$|(?:cards|shoes)/(?!page/?$)[^/]+/?$).*)',
  ],
};
