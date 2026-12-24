/** A dotted brand (e.g. Booking.com) can be a name; an explicit URL is not. */
export const BUSINESS_SEARCH_NAME_PATTERN = String.raw`(?!\s*(?:\w+:\/\/|[Ww]{3}\.|\S+\.\S+\/))\s*\S.*`;

export type BusinessAssetType =
  | 'website'
  | 'instagram'
  | 'facebook'
  | 'tiktok'
  | 'google_business'
  | 'linkedin'
  | 'twitter'
  | 'youtube'
  | 'linktree'
  | 'wolt'
  | 'tenbis'
  | 'other';

export type AssetConfidence = 'high' | 'medium' | 'low';

export interface BusinessAsset {
  type: BusinessAssetType;
  url: string;
  handle?: string;
  evidence?: string;
  confidence: AssetConfidence;
}

export interface BusinessCandidate {
  id: string;
  name: string;
  category?: string;
  city?: string;
  address?: string;
  phone?: string;
  assets: BusinessAsset[];
  conflicts: string[];
}

export type BusinessSearchFailure =
  | 'not_configured'
  | 'rate_limited'
  | 'timeout'
  | 'provider_error';

export interface BusinessSearchState {
  status: 'running' | 'done' | 'failed';
  query: string;
  hint?: string;
  candidates: BusinessCandidate[];
  selectedCandidateId?: string;
  failure?: BusinessSearchFailure;
  attempts: number;
  startedAt: string;
  finishedAt?: string;
  /** Set when the guest left the search for a pasted link (discoverWebsite). */
  dismissedAt?: string;
}

/** Search sub-state of business_discovery is open: nothing picked and not dismissed. */
export function isBusinessSearchPending(
  search: BusinessSearchState | undefined,
): boolean {
  return !!search && !search.selectedCandidateId && !search.dismissedAt;
}

export interface WebSearchRequest {
  system: string;
  user: string;
  timeoutMs: number;
  /** Short search query, for providers that search through a plain search API. */
  query?: string;
}

export interface WebSearchResult {
  text: string;
  citations: string[];
}

export interface WebSearchProvider {
  readonly name: string;
  search(request: WebSearchRequest): Promise<WebSearchResult>;
}
