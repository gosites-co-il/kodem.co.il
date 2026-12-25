import type { PagePriority } from '@kodem/contracts';

const TRACKING_PARAM = /^(utm_.*|fbclid|gclid)$/i;

/** One address per page, so the same page is never crawled or stored twice. */
export function normalizePageUrl(raw: string, base?: string): string | null {
  const value = raw.trim();
  if (!value || !URL.canParse(value, base)) return null;
  const url = new URL(value, base);
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  if (url.username || url.password || url.port) return null;

  url.protocol = 'https:';
  url.hash = '';
  // Reading the parameters rewrites their encoding, so touch them only when needed.
  const tracking = [...url.searchParams.keys()].filter((name) => TRACKING_PARAM.test(name));
  for (const name of tracking) url.searchParams.delete(name);
  if (!url.searchParams.size) url.search = '';
  url.pathname = upperCaseEscapes(url.pathname).replace(/\/$/, '') || '/';
  return url.toString();
}

export function upperCaseEscapes(value: string): string {
  return value.replace(/%[0-9a-f]{2}/gi, (escape) => escape.toUpperCase());
}

/** `www` and the bare domain are one site; any other subdomain is a different one. */
export function isSameSite(a: string, b: string): boolean {
  if (!URL.canParse(a) || !URL.canParse(b)) return false;
  const host = (url: string) => new URL(url).hostname.replace(/^www\./, '');
  return host(a) === host(b);
}

const FILE_EXTENSION =
  /\.(pdf|docx?|xlsx?|pptx?|csv|zip|rar|gz|jpe?g|png|gif|webp|avif|svg|ico|bmp|mp[34]|m4[av]|mov|avi|webm|wav|css|js|json|xml|rss|txt|woff2?|ttf|eot|apk|exe|dmg)$/i;

/** False for addresses of files, which the crawler does not read. */
export function isPageAddress(url: string): boolean {
  return URL.canParse(url) && !FILE_EXTENSION.test(new URL(url).pathname);
}

const SUGGESTED_WORDS = [
  'contact', 'צור-קשר', 'צור קשר', 'צרו-קשר', 'יצירת-קשר',
  'about', 'אודות', 'מי-אנחנו',
  'service', 'שירותים',
  'pricing', 'price', 'מחירון', 'מחירים',
  'faq', 'questions', 'שאלות',
  'product', 'shop', 'מוצרים', 'חנות',
];
const NOT_SUGGESTED = /(^|\/)(blog|news|articles?|tags?|category|author|בלוג|מאמרים|חדשות)(\/|$)|privacy|cookie|accessibility|פרטיות|עוגיות|נגישות/;

/** How much a page is likely to tell about the business: the lower, the sooner it is crawled. */
export function pagePriority(url: string): PagePriority {
  if (!URL.canParse(url)) return 2;
  const { pathname } = new URL(url);
  if (pathname === '/') return 0;
  let path = pathname.toLowerCase();
  try {
    path = decodeURIComponent(pathname).toLowerCase();
  } catch {
    // A broken escape: compare the raw path.
  }
  if (NOT_SUGGESTED.test(path)) return 2;
  return SUGGESTED_WORDS.some((word) => path.includes(word)) ? 0 : 1;
}

/** Likely to describe the business. */
export function isSuggestedPage(url: string): boolean {
  return pagePriority(url) === 0;
}

/** The order inside each priority stays. */
export function byPriority(urls: string[]): string[] {
  return ([0, 1, 2] as const).flatMap((priority) => urls.filter((url) => pagePriority(url) === priority));
}
