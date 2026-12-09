import type { WorkspaceId } from '@kodem/contracts';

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
  if (websiteUrl && businessName) {
    throw new Error('Provide either websiteUrl or businessName, not both');
  }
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
  await deps.startSearch(workspaceId, { query: name, ipHash: input.ipHash });
  return result;
}
