import { ENTRY_ROUTES, SystemRole, type EntryResolution } from '@kodem/contracts';
import { api } from '../api';
import { setToken } from '../auth/storage';

export type { EntryResolution };

/** Fetch server-side entry resolution (authoritative). */
export async function fetchEntryResolution(options?: {
  workspaceSelected?: boolean;
}): Promise<EntryResolution> {
  return api.resolveEntry(options?.workspaceSelected);
}

/** Persist auth and navigate to entry — or honor a safe `next` redirect. */
export async function completeAuthFlow(
  result: {
    token: string;
    user: import('@kodem/contracts').User;
    workspace: import('@kodem/contracts').Workspace;
    role: import('@kodem/contracts').RoleName;
  },
  options?: { next?: string | null },
): Promise<string> {
  setToken(result.token);
  const next = options?.next?.trim();
  if (next && isSafeNextPath(next)) {
    return next;
  }
  if (result.user.platformRole === SystemRole.SuperAdmin) {
    return ENTRY_ROUTES.adminWorkspaces;
  }
  return ENTRY_ROUTES.entry;
}

function isSafeNextPath(path: string): boolean {
  if (!path.startsWith('/') || path.startsWith('//')) return false;
  // Browsers read "/\\host" as another site.
  if (path.includes('://') || path.includes('\\')) return false;
  return true;
}

const OAUTH_NEXT_KEY = 'kodem_oauth_next';

/** Signing in with Google leaves the app, so the destination waits here. */
export function rememberOAuthNext(next: string | null): void {
  if (next && isSafeNextPath(next)) sessionStorage.setItem(OAUTH_NEXT_KEY, next);
  else sessionStorage.removeItem(OAUTH_NEXT_KEY);
}

export function takeOAuthNext(): string | null {
  const next = sessionStorage.getItem(OAUTH_NEXT_KEY);
  sessionStorage.removeItem(OAUTH_NEXT_KEY);
  return next && isSafeNextPath(next) ? next : null;
}
