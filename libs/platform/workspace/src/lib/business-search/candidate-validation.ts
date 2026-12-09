import { createHash } from 'node:crypto';
import { lookup as dnsLookup } from 'node:dns/promises';
import { isIP } from 'node:net';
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

const BLOCKED_SEGMENTS = ['p', 'reel', 'posts', 'videos', 'explore', 'hashtag', 'watch', 'search'];

const PLATFORM_DOMAINS = [
  'instagram.com', 'facebook.com', 'fb.com', 'tiktok.com', 'google.com', 'linkedin.com',
  'x.com', 'twitter.com', 'youtube.com', 'linktr.ee', 'wolt.com', '10bis.co.il',
  'wa.me', 'whatsapp.com', 'g.page', 'goo.gl', 'maps.app.goo.gl', 'youtu.be', 't.me',
  'tenbis.co.il',
  // Business index / directory sites: a listing there is not the business's own website.
  'b144.co.il', 'zap.co.il', 'easy.co.il', 'rest.co.il',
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

/**
 * Parse the model reply into loosely typed candidates.
 * Returns [] only for a valid empty answer ("not found") and null for malformed output.
 */
export function parseCandidates(raw: string): RawCandidate[] | null {
  const value = extractJson(raw);
  const list = Array.isArray(value)
    ? value
    : isRecord(value)
      ? value['candidates']
      : undefined;
  if (!Array.isArray(list) || !list.every(isRawCandidate)) return null;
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
      return !PLATFORM_DOMAINS.some((d) => hostMatches(host, d));
    case 'other':
      return false;
    case 'instagram':
      return hostMatches(host, 'instagram.com');
    case 'facebook':
      return hostMatches(host, 'facebook.com') || hostMatches(host, 'fb.com');
    case 'tiktok':
      return hostMatches(host, 'tiktok.com');
    case 'google_business':
      return (
        (host === 'google.com' && path.startsWith('/maps') && !path.startsWith('/maps/search')) ||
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
      return hostMatches(host, '10bis.co.il') || hostMatches(host, 'tenbis.co.il');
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
  if (path.split('/').some((seg) => BLOCKED_SEGMENTS.includes(seg))) return null;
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
  const cleaned = raw.map((item) => ({
    item,
    assets: (item.assets ?? [])
      .map(cleanAsset)
      .filter((c): c is CleanAsset => c !== null),
  }));

  // Reachability checks run in parallel across every candidate.
  const pending = new Map<string, Promise<boolean>>();
  for (const { assets } of cleaned) {
    for (const { asset } of assets) {
      if (asset.type === 'website' && !pending.has(asset.url)) {
        pending.set(asset.url, deps.checkWebsite(asset.url).catch(() => false));
      }
    }
  }
  const results = new Map<string, boolean>();
  await Promise.all(
    [...pending].map(async ([url, p]) => {
      results.set(url, await p);
    }),
  );

  const out: BusinessCandidate[] = [];
  for (const { item, assets: cleanAssets } of cleaned) {
    const name = item.name?.trim();
    if (!name) continue;

    const seen = new Set<string>();
    const assets: BusinessAsset[] = [];
    for (const clean of cleanAssets) {
      if (seen.has(clean.key)) continue;
      if (clean.asset.type === 'website' && !results.get(clean.asset.url)) continue;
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

export type DnsLookup = (
  host: string,
) => Promise<Array<{ address: string; family: number }>>;

const defaultLookup: DnsLookup = (host) => dnsLookup(host, { all: true });

function isPrivateIPv4(ip: string): boolean {
  const [a, b, c] = ip.split('.').map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && c === 0) || // 192.0.0.0/24 IETF protocol assignments
    (a === 198 && (b === 18 || b === 19)) || // 198.18.0.0/15 benchmarking
    (a === 100 && b >= 64 && b <= 127) ||
    // 224.0.0.0/4 multicast and 240.0.0.0/4 reserved (incl. broadcast).
    a >= 224
  );
}

function isPrivateAddress(address: string): boolean {
  const ip = address.toLowerCase();
  if (isIP(ip) === 4) return isPrivateIPv4(ip);
  const mapped = ip.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateIPv4(mapped[1]);
  if (ip === '::' || ip === '::1') return true;
  return /^f[cd]/.test(ip) || /^fe[89ab]/.test(ip) || ip.startsWith('::ffff:');
}

async function isPublicTarget(url: URL, lookupImpl: DnsLookup): Promise<boolean> {
  if (url.protocol !== 'https:') return false;
  if (url.port !== '' && url.port !== '443') return false;
  const host = url.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.startsWith('[') ||
    isIP(host) !== 0 ||
    /\.(internal|local|localhost)$/.test(host) ||
    !host.includes('.')
  ) {
    return false;
  }
  const addresses = await lookupImpl(host);
  return addresses.length > 0 && addresses.every((a) => !isPrivateAddress(a.address));
}

export async function checkWebsiteReachable(
  url: string,
  fetchImpl: typeof fetch = fetch,
  lookupImpl: DnsLookup = defaultLookup,
): Promise<boolean> {
  try {
    const target = new URL(url);
    if (!(await isPublicTarget(target, lookupImpl))) return false;
    const res = await fetchImpl(target.toString(), {
      method: 'GET',
      redirect: 'manual',
      signal: AbortSignal.timeout(WEBSITE_TIMEOUT_MS),
    });
    return res.status < 400;
  } catch {
    return false;
  }
}
