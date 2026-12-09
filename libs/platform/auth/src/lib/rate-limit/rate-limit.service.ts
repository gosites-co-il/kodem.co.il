// Lives in @kodem/shared/utils so libs that platform-auth depends on (such as
// platform-workspace) can use it without a circular dependency.
export { RateLimitService, type RateLimitResult } from '@kodem/shared/utils';
