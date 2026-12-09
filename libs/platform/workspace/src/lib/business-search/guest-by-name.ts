import type { WorkspaceId } from '@kodem/contracts';
import { BusinessSearchRateLimitedError } from './errors';

export const MAX_GUEST_BUSINESS_NAME = 80;

export type GuestInput =
  | { kind: 'website'; websiteUrl: string }
  | { kind: 'name'; businessName: string };

/** Exactly one of websiteUrl / businessName must be provided. */
export function resolveGuestInput(input: {
  websiteUrl?: string;
  businessName?: string;
}): GuestInput {
  const websiteUrl = input.websiteUrl?.trim();
  const businessName = input.businessName?.trim();
  // websiteUrl wins when both are sent (original behaviour).
  if (websiteUrl) return { kind: 'website', websiteUrl };
  if (businessName) return { kind: 'name', businessName };
  throw new Error('websiteUrl or businessName is required');
}

export function normalizeGuestBusinessName(raw: string): string {
  const name = raw.trim().slice(0, MAX_GUEST_BUSINESS_NAME).trim();
  if (!name) throw new Error('businessName is required');
  return name;
}

export interface GuestByNameDeps<T> {
  assertIpAllowed(ipHash: string): Promise<void>;
  /** Creates the guest user + workspace; returns the caller's result and the workspace id. */
  provision(name: string): Promise<{ workspaceId: WorkspaceId; result: T }>;
  startSearch(
    workspaceId: WorkspaceId,
    input: { query: string; ipHash: string },
  ): Promise<void>;
  /** Records a failed/rate_limited search state when the limit is hit after provisioning. */
  markRateLimited(workspaceId: WorkspaceId, query: string): Promise<void>;
}

/** Guest bootstrap by business name: the IP limit is checked before anything is created. */
export async function createGuestByName<T>(
  deps: GuestByNameDeps<T>,
  input: { businessName: string; ipHash?: string },
): Promise<T> {
  const name = normalizeGuestBusinessName(input.businessName);
  if (!input.ipHash) throw new Error('ipHash is required');
  await deps.assertIpAllowed(input.ipHash);
  const { workspaceId, result } = await deps.provision(name);
  try {
    await deps.startSearch(workspaceId, { query: name, ipHash: input.ipHash });
  } catch (error) {
    // A concurrent race past the IP limit: keep the guest, show the link fallback.
    if (!(error instanceof BusinessSearchRateLimitedError)) throw error;
    await deps.markRateLimited(workspaceId, name);
  }
  return result;
}
