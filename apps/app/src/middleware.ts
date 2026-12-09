import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';
import { ROUTES, TOKEN_COOKIE } from './lib/constants';

const publicPaths = [
  ROUTES.login,
  ROUTES.register,
  ROUTES.callback,
  ROUTES.verifyEmail,
  ROUTES.terms,
  ROUTES.privacy,
  ROUTES.cookies,
  ROUTES.aiTerms,
  '/invite',
];

const authRequiredPaths = [
  ROUTES.entry,
  // Covers /workspace/select, /settings, /integrations, etc.
  '/workspace',
  ROUTES.setup,
  ROUTES.onboarding,
  ROUTES.dashboard,
  ROUTES.crm,
  ROUTES.conversations,
  ROUTES.admin,
];

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const token = request.cookies.get(TOKEN_COOKIE)?.value;
  const guestClaim = request.nextUrl.searchParams.get('guestClaim');
  const websiteUrl = request.nextUrl.searchParams.get('websiteUrl');
  const businessName = request.nextUrl.searchParams.get('businessName');
  const hasGuestBootstrap = Boolean(websiteUrl?.trim() || businessName?.trim());

  const isPublic = publicPaths.some(
    (path) => pathname === path || pathname.startsWith(`${path}/`),
  );

  if (isPublic) {
    if (
      token &&
      (pathname === ROUTES.login ||
        pathname === ROUTES.loginEmail ||
        pathname.startsWith(`${ROUTES.login}/`) ||
        pathname === ROUTES.register)
    ) {
      // Guest handoff clears the token client-side; if a guestClaim query is
      // present, allow register/login so the real account can claim the workspace.
      if (guestClaim === '1') {
        return NextResponse.next();
      }
      return NextResponse.redirect(new URL(ROUTES.entry, request.url));
    }
    return NextResponse.next();
  }

  const isProtected = authRequiredPaths.some(
    (path) => pathname === path || pathname.startsWith(`${path}/`),
  );

  if (isProtected && !token) {
    // Marketing hero lands here without a session — guest bootstrap runs client-side.
    if (pathname.startsWith(ROUTES.setup) && hasGuestBootstrap) {
      return NextResponse.next();
    }
    const loginUrl = new URL(ROUTES.login, request.url);
    const nextPath =
      request.nextUrl.search && (websiteUrl || businessName)
        ? `${pathname}${request.nextUrl.search}`
        : pathname;
    loginUrl.searchParams.set('next', nextPath);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    '/entry',
    '/dashboard',
    '/dashboard/:path*',
    '/crm',
    '/crm/:path*',
    '/conversations',
    '/conversations/:path*',
    '/admin',
    '/admin/:path*',
    '/setup/:path*',
    '/onboarding/:path*',
    '/workspace/:path*',
    '/invite/:path*',
    '/login',
    '/login/:path*',
    '/register',
    '/auth/callback',
    '/auth/verify-email',
    '/terms',
    '/privacy',
    '/cookies',
    '/ai-terms',
  ],
};
