import type { EarlyDiscoverySource } from '@kodem/contracts';

export function normalizeComparableUrl(url: string): string {
  try {
    const parsed = new URL(url.trim());
    const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();
    const path = parsed.pathname.replace(/\/+$/, '') || '';
    return `${host}${path}`;
  } catch {
    return url.trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/+$/, '');
  }
}

function extractHostname(url: string): string | null {
  try {
    let candidate = url.trim();
    if (!candidate) return null;
    if (!/^https?:\/\//i.test(candidate)) {
      candidate = `https://${candidate}`;
    }
    return new URL(candidate).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return null;
  }
}

export function domainsMatch(a: string, b: string): boolean {
  const hostA = extractHostname(a);
  const hostB = extractHostname(b);
  if (hostA && hostB) return hostA === hostB;
  return normalizeComparableUrl(a) === normalizeComparableUrl(b);
}

export function classifySocialUrlToEarlySource(
  url: string,
): EarlyDiscoverySource['id'] | null {
  const lower = url.toLowerCase();
  if (/(^|\.|\/\/)facebook\.com\//.test(lower)) return 'facebook';
  if (/(^|\.|\/\/)instagram\.com\//.test(lower)) return 'instagram';
  if (/(^|\.|\/\/)tiktok\.com\/@/.test(lower)) return 'tiktok';
  if (/(^|\.|\/\/)google\.com\/maps|(^|\.|\/\/)business\.google\.com/.test(lower)) {
    return 'google_business';
  }
  if (/(^|\.|\/\/)linkedin\.com\/(company|school|showcase)\//.test(lower)) {
    return 'linkedin';
  }
  if (/(^|\.|\/\/)(?:twitter|x)\.com\//.test(lower)) return 'twitter';
  return null;
}
