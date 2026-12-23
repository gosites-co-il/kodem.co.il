'use client';

import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useAuth } from '../../providers/auth-provider';
import { api } from '../../lib/api';
import { ROUTES } from '../../lib/constants';
import { guardRouteForWorkspace } from '../../lib/entry/routes';

function EntryGateFallback() {
  return (
    <div className="flex min-h-screen items-center justify-center">
      <p className="text-sm text-muted-foreground">טוען…</p>
    </div>
  );
}

function currentPathWithSearch(pathname: string): string {
  if (typeof window === 'undefined') return pathname;
  const search = window.location.search.replace(/^\?/, '');
  return search ? `${pathname}?${search}` : pathname;
}

function hasGuestBootstrapParam(): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  return Boolean(
    params.get('websiteUrl')?.trim() || params.get('businessName')?.trim(),
  );
}

/** Links in emails name their workspace; the owner may be in another one. */
function linkedWorkspaceId(): string | null {
  return new URLSearchParams(window.location.search).get('workspaceId');
}

/**
 * Enforces login + setup ↔ dashboard for the active workspace.
 * Middleware is the first line; this gate covers expired/missing client sessions.
 * Guest marketing bootstrap (`/setup/*?websiteUrl=` or `?businessName=`) is allowed through so
 * SetupJourney can create the ephemeral session.
 *
 * Avoids useSearchParams so navigations are not wrapped in a Suspense boundary
 * that remounts the whole tree (page flicker).
 */
export function EntryGate({ children }: { children: ReactNode }) {
  const { isLoading, isAuthenticated, workspace, setSession } = useAuth();
  const [noAccessTo, setNoAccessTo] = useState<string | null>(null);
  const router = useRouter();
  const pathname = usePathname();
  const onSetup = pathname.startsWith(ROUTES.setup);
  const [linked, setLinked] = useState<string | null>(null);
  const switchTo = isAuthenticated && linked && workspace && linked !== workspace.id ? linked : null;

  // Read after the navigation is committed: during render the address bar may
  // still show the previous page.
  useLayoutEffect(() => {
    setLinked(linkedWorkspaceId());
  }, [pathname, isAuthenticated]);

  useEffect(() => {
    if (!switchTo || switchTo === noAccessTo) return;
    let cancelled = false;
    api
      .switchWorkspace(switchTo)
      .then((result) => {
        if (cancelled) return;
        setSession({
          user: result.user,
          workspace: result.workspace,
          role: result.role,
          token: result.accessToken ?? result.token,
          impersonating: Boolean(result.impersonating),
        });
      })
      .catch(() => {
        if (!cancelled) setNoAccessTo(switchTo);
      });
    return () => {
      cancelled = true;
    };
  }, [switchTo, noAccessTo, setSession]);

  useEffect(() => {
    if (isLoading) return;

    if (!isAuthenticated) {
      if (onSetup && hasGuestBootstrapParam()) return;
      const loginUrl = new URL(ROUTES.login, window.location.origin);
      loginUrl.searchParams.set('next', currentPathWithSearch(pathname));
      router.replace(`${loginUrl.pathname}${loginUrl.search}`);
      return;
    }

    if (switchTo) return;

    const redirect = guardRouteForWorkspace(pathname, workspace);
    if (redirect) {
      router.replace(redirect);
    }
  }, [isLoading, isAuthenticated, onSetup, pathname, router, switchTo, workspace]);

  if (isLoading) {
    return <EntryGateFallback />;
  }

  if (!isAuthenticated) {
    // Setup routes may be guest bootstrap; effect redirects if not.
    if (onSetup) {
      return <>{children}</>;
    }
    return <EntryGateFallback />;
  }

  if (switchTo && switchTo === noAccessTo) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 px-4 text-center">
        <p className="text-sm">לא הצלחנו לפתוח את העסק שהקישור שייך אליו. ייתכן שאין לך גישה אליו.</p>
        <Link href={ROUTES.dashboard} className="text-sm font-medium underline">
          לדשבורד
        </Link>
      </div>
    );
  }
  if (switchTo) {
    return <EntryGateFallback />;
  }

  const redirect = guardRouteForWorkspace(pathname, workspace);
  if (redirect) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <p className="text-sm text-muted-foreground">מעביר…</p>
      </div>
    );
  }

  return <>{children}</>;
}
