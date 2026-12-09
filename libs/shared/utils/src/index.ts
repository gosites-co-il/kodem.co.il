export function assertNever(value: never): never {
  throw new Error(`Unexpected value: ${String(value)}`);
}

export function isDefined<T>(value: T | null | undefined): value is T {
  return value !== null && value !== undefined;
}

export {
  corporateEmailIdentityHints,
  domainLabelForSlug,
  isFreeEmailDomain,
  parseEmailDomain,
  websiteUrlFromEmailDomain,
} from './lib/email-domain';
export { hashToken, generateRawToken } from './lib/secure-token';
export { RateLimitService, type RateLimitResult } from './lib/rate-limit';

