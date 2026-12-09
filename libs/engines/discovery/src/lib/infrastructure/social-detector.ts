import type { DiscoveryAsset, DiscoveryAssetType } from '@kodem/contracts';
import { createAsset } from '../domain/fact-utils';
import { normalizeUrl } from './url-utils';

interface SocialPattern {
  type: DiscoveryAssetType;
  priority: number;
  test: RegExp;
  normalize: (url: string) => string | null;
}

const SOCIAL_PATTERNS: SocialPattern[] = [
  {
    type: 'FACEBOOK',
    priority: 90,
    test: /(^|\.)facebook\.com\//i,
    normalize: (url) => normalizeUrl(url),
  },
  {
    type: 'INSTAGRAM',
    priority: 80,
    test: /(^|\.)instagram\.com\//i,
    normalize: (url) => normalizeUrl(url),
  },
  {
    type: 'LINKEDIN',
    priority: 70,
    test: /(^|\.)linkedin\.com\/(company|school|showcase)\//i,
    normalize: (url) => normalizeUrl(url),
  },
  {
    type: 'TIKTOK',
    priority: 60,
    test: /(^|\.)tiktok\.com\/@/i,
    normalize: (url) => normalizeUrl(url),
  },
  {
    type: 'GOOGLE_BUSINESS',
    priority: 85,
    test: /(^|\.)google\.com\/maps|(^|\.)business\.google\.com/i,
    normalize: (url) => normalizeUrl(url),
  },
  {
    type: 'TWITTER',
    priority: 55,
    test: /(^|\.)(?:twitter|x)\.com\//i,
    normalize: (url) => normalizeUrl(url),
  },
];

export function detectSocialAssets(
  links: string[],
  sourceAssetId: string,
  depth: number,
): DiscoveryAsset[] {
  const assets: DiscoveryAsset[] = [];
  const seen = new Set<string>();

  for (const link of links) {
    for (const pattern of SOCIAL_PATTERNS) {
      if (!pattern.test.test(link)) {
        continue;
      }

      const normalized = pattern.normalize(link);
      if (!normalized || seen.has(normalized)) {
        continue;
      }

      seen.add(normalized);
      const asset = createAsset(
        pattern.type,
        normalized,
        sourceAssetId,
        pattern.priority,
        depth,
      );

      if (asset) {
        assets.push(asset);
      }
    }
  }

  return assets;
}

export function classifySocialUrl(url: string): DiscoveryAssetType | null {
  for (const pattern of SOCIAL_PATTERNS) {
    if (pattern.test.test(url)) {
      return pattern.type;
    }
  }
  return null;
}

/**
 * Internal pages worth reading, in priority order: the crawl budget is small,
 * so contact and offering pages come before policies. Matched against the
 * percent-decoded path, so Hebrew slugs work.
 */
const INTERNAL_PAGE_HINTS: string[][] = [
  ['contact', 'צור-קשר', 'צור קשר', 'צרו-קשר', 'יצירת-קשר'],
  ['about', 'about-us', 'אודות', 'מי-אנחנו'],
  ['services', 'service', 'שירותים', 'השירותים'],
  ['pricing', 'prices', 'price', 'מחירון', 'מחירים'],
  ['faq', 'questions', 'שאלות-נפוצות', 'שאלות'],
  ['products', 'product', 'shop', 'מוצרים', 'חנות'],
  ['shipping', 'delivery', 'משלוחים', 'משלוח'],
  ['return', 'refund', 'החזרות', 'החלפות', 'cancel', 'ביטול'],
  ['terms', 'policy', 'תקנון', 'מדיניות'],
  ['team', 'company', 'employers', 'careers', 'מעסיקים', 'דרושים'],
];

const MAX_INTERNAL_PAGES = 10;

/** Legal pages that match a hint ("policy") but carry nothing the agent can use. */
const SKIPPED_PAGE_HINTS = ['privacy', 'cookie', 'accessibility', 'פרטיות', 'עוגיות', 'נגישות'];

function decodePath(url: URL): string {
  const path = `${url.pathname}${url.search}`;
  try {
    return decodeURIComponent(path).toLowerCase();
  } catch {
    return path.toLowerCase();
  }
}

export function findInternalPages(links: string[], baseUrl: string): string[] {
  const base = normalizeUrl(baseUrl);
  if (!base) {
    return [];
  }

  const baseOrigin = new URL(base).origin;
  const seen = new Set<string>();
  const ranked: Array<{ url: string; rank: number }> = [];

  for (const link of links) {
    const normalized = normalizeUrl(link, base);
    if (!normalized || seen.has(normalized) || normalized === base) {
      continue;
    }

    try {
      const url = new URL(normalized);
      if (url.origin !== baseOrigin) {
        continue;
      }

      const path = decodePath(url);
      if (SKIPPED_PAGE_HINTS.some((hint) => path.includes(hint))) {
        continue;
      }
      const rank = INTERNAL_PAGE_HINTS.findIndex((hints) =>
        hints.some((hint) => path.includes(hint)),
      );
      if (rank >= 0) {
        seen.add(normalized);
        ranked.push({ url: normalized, rank });
      }
    } catch {
      // skip
    }
  }

  return ranked
    .sort((a, b) => a.rank - b.rank)
    .slice(0, MAX_INTERNAL_PAGES)
    .map((page) => page.url);
}

export function getProviderPriority(type: DiscoveryAssetType): number {
  const pattern = SOCIAL_PATTERNS.find((p) => p.type === type);
  if (pattern) {
    return pattern.priority;
  }
  return type === 'WEBSITE' ? 100 : 50;
}
