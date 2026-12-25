import { isPublicHostname } from '@kodem/engines/discovery';
import { normalizePageUrl } from '@kodem/engines/site-crawl';
import { InvalidSiteUrlError } from './errors';

/** Owners type addresses without a scheme. */
export function publicPageUrl(raw: string): string {
  const value = raw.trim();
  const url = normalizePageUrl(/^[a-z][a-z\d+.-]*:/i.test(value) ? value : `https://${value}`);
  if (!url || !isPublicHostname(new URL(url).hostname)) throw new InvalidSiteUrlError(raw);
  return url;
}
