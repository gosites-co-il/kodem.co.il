import { createHash } from 'node:crypto';
import {
  BusinessAsset,
  BusinessAssetType,
  BusinessCandidate,
  extractJson,
} from '@kodem/contracts';

export interface RawAsset {
  type?: string;
  url?: string;
  handle?: string;
  evidence?: string;
  confidence?: string;
}

export interface RawCandidate {
  name?: string;
  category?: string;
  city?: string;
  address?: string;
  phone?: string;
  assets?: RawAsset[];
  conflicts?: string[];
}

const MAX_CANDIDATES = 5;
const WEBSITE_TIMEOUT_MS = 5000;

const ASSET_TYPES: readonly BusinessAssetType[] = [
  'website', 'instagram', 'facebook', 'tiktok', 'google_business', 'linkedin',
  'twitter', 'youtube', 'linktree', 'wolt', 'tenbis', 'other',
];

const BLOCKED_PATHS = ['/p/', '/reel/', '/posts/', '/search', '/explore', '/hashtag/', '/watch'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function optString(value: unknown): value is string | undefined {
  return value === undefined || typeof value === 'string';
}

function isRawAsset(value: unknown): value is RawAsset {
  return (
    isRecord(value) &&
    optString(value['type']) &&
    optString(value['url']) &&
    optString(value['handle']) &&
    optString(value['evidence']) &&
    optString(value['confidence'])
  );
}

function isRawCandidate(value: unknown): value is RawCandidate {
  if (!isRecord(value)) return false;
  const { assets, conflicts } = value;
  return (
    optString(value['name']) &&
    optString(value['category']) &&
    optString(value['city']) &&
    optString(value['address']) &&
    optString(value['phone']) &&
    (assets === undefined || (Array.isArray(assets) && assets.every(isRawAsset))) &&
    (conflicts === undefined ||
      (Array.isArray(conflicts) && conflicts.every((c) => typeof c === 'string')))
  );
}

/** Parse the model reply into loosely typed candidates; [] on anything malformed. */
export function parseCandidates(raw: string): RawCandidate[] {
  const value = extractJson(raw);
  const list = Array.isArray(value)
    ? value
    : isRecord(value)
      ? value['candidates']
      : undefined;
  if (!Array.isArray(list) || !list.every(isRawCandidate)) return [];
  return list;
}

function isAssetType(value: string | undefined): value is BusinessAssetType {
  return ASSET_TYPES.some((t) => t === value);
}

function hostMatches(host: string, domain: string): boolean {
  return host === domain || host.endsWith(`.${domain}`);
}

function matchesType(type: BusinessAssetType, host: string, path: string): boolean {
  switch (type) {
    case 'website':
    case 'other':
      return true;
    case 'instagram':
      return hostMatches(host, 'instagram.com');
    case 'facebook':
      return hostMatches(host, 'facebook.com') || hostMatches(host, 'fb.com');
    case 'tiktok':
      return hostMatches(host, 'tiktok.com');
    case 'google_business':
      return (
        (host === 'google.com' && path.startsWith('/maps')) ||
        host === 'maps.app.goo.gl' ||
        host === 'g.page' ||
        host === 'business.google.com'
      );
    case 'linkedin':
      return (
        hostMatches(host, 'linkedin.com') &&
        (path.startsWith('/company') || path.startsWith('/school'))
      );
    case 'twitter':
      return hostMatches(host, 'x.com') || hostMatches(host, 'twitter.com');
    case 'youtube':
      return hostMatches(host, 'youtube.com');
    case 'linktree':
      return hostMatches(host, 'linktr.ee');
    case 'wolt':
      return hostMatches(host, 'wolt.com');
    case 'tenbis':
      return hostMatches(host, '10bis.co.il');
  }
}

interface CleanAsset {
  asset: BusinessAsset;
  key: string;
}

function cleanAsset(raw: RawAsset): CleanAsset | null {
  if (!raw.url || !isAssetType(raw.type)) return null;
  if (raw.confidence !== 'high' && raw.confidence !== 'medium') return null;
  let url: URL;
  try {
    url = new URL(raw.url.trim());
  } catch {
    return null;
  }
  if (url.protocol === 'http:') url.protocol = 'https:';
  if (url.protocol !== 'https:') return null;

  const host = url.hostname.toLowerCase().replace(/^www\./, '');
  const path = url.pathname.toLowerCase();
  if (BLOCKED_PATHS.some((p) => path === p.replace(/\/$/, '') || path.startsWith(p))) {
    return null;
  }
  if (!matchesType(raw.type, host, path)) return null;

  const asset: BusinessAsset = {
    type: raw.type,
    url: url.toString(),
    confidence: raw.confidence,
    ...(raw.handle ? { handle: raw.handle } : {}),
    ...(raw.evidence ? { evidence: raw.evidence } : {}),
  };
  return { asset, key: `${host}${path.replace(/\/+$/, '')}` };
}

function candidateId(name: string, city: string | undefined): string {
  return createHash('sha256')
    .update(`${name}|${city ?? ''}`.toLowerCase())
    .digest('hex')
    .slice(0, 16);
}

/** Server-side gate: drops invented or malformed links and unusable candidates. */
export async function validateCandidates(
  raw: RawCandidate[],
  deps: { checkWebsite: (url: string) => Promise<boolean> },
): Promise<BusinessCandidate[]> {
  const out: BusinessCandidate[] = [];
  for (const item of raw) {
    const name = item.name?.trim();
    if (!name) continue;

    const seen = new Set<string>();
    const assets: BusinessAsset[] = [];
    for (const rawAsset of item.assets ?? []) {
      const clean = cleanAsset(rawAsset);
      if (!clean || seen.has(clean.key)) continue;
      if (clean.asset.type === 'website' && !(await deps.checkWebsite(clean.asset.url))) {
        continue;
      }
      seen.add(clean.key);
      assets.push(clean.asset);
    }

    const city = item.city?.trim() || undefined;
    const address = item.address?.trim() || undefined;
    if (assets.length === 0 && !city && !address) continue;

    out.push({
      id: candidateId(name, city),
      name,
      ...(item.category ? { category: item.category } : {}),
      ...(city ? { city } : {}),
      ...(address ? { address } : {}),
      ...(item.phone ? { phone: item.phone } : {}),
      assets,
      conflicts: item.conflicts ?? [],
    });
    if (out.length >= MAX_CANDIDATES) break;
  }
  return out;
}

export async function checkWebsiteReachable(
  url: string,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  try {
    const res = await fetchImpl(url, {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(WEBSITE_TIMEOUT_MS),
    });
    return res.status < 400;
  } catch {
    return false;
  }
}
