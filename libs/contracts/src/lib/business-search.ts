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
}

export interface WebSearchRequest {
  system: string;
  user: string;
  timeoutMs: number;
}

export interface WebSearchResult {
  text: string;
  citations: string[];
}

export interface WebSearchProvider {
  readonly name: string;
  search(request: WebSearchRequest): Promise<WebSearchResult>;
}
