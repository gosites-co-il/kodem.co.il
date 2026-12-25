import type { SiteFailureReason } from '@kodem/contracts';
import type { SiteCrawlRepository } from '@kodem/database';
import type { SafeFetchFailure, SafeFetchResult, safeFetch } from '@kodem/engines/discovery';
import { extractPage, parseRobots, type RobotsRules } from '@kodem/engines/site-crawl';

export const KODEM_BOT_USER_AGENT = 'KodemBot/1.0 (+https://kodem.co.il/bot)';
const ROBOTS_AGENT = 'KodemBot';

const REQUEST_TIMEOUT_MS = 10_000;
const MAX_PAGE_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 3;
const MAX_TRIES = 3;
const ROBOTS_TRIES = 2;
const ROBOTS_TTL_MS = 10 * 60_000;
const MAX_CACHED_HOSTS = 500;
const SLOW_ANSWER_MS = 3000;
const DEFAULT_RETRY_AFTER_MS = 10_000;
const MAX_RETRY_AFTER_MS = 60_000;
/** The longest wait for a turn by a caller that has other work, before and after its first request. */
const SHORT_WAIT_MS = 10_000;
const LONG_WAIT_MS = 75_000;

export type PageFetch =
  | { ok: true; url: string; status: number; body: string }
  | { ok: false; reason: SiteFailureReason };

/** The host is not to be called for a while. Nothing was requested. */
export class HostBusyError extends Error {
  constructor(readonly waitMs: number) {
    super(`The site may be read again in ${waitMs} ms`);
    this.name = 'HostBusyError';
  }
}

/** The host does not let us in, or its rules cannot be read. */
export interface HostBlocked {
  blocked: SiteFailureReason;
}

export interface SiteFetcherDeps {
  fetch: typeof safeFetch;
  /** The fastest pace this crawl's plan allows. */
  minIntervalMs: number;
  reserveHostSlot: SiteCrawlRepository['reserveHostSlot'];
  reportHost: SiteCrawlRepository['reportHost'];
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  now?: () => number;
}

type Answer = Extract<SafeFetchResult, { ok: true }>;
type Hop = { redirect: URL } | { answer: Answer } | { reason: SiteFailureReason };

const FAILURES: Record<SafeFetchFailure, SiteFailureReason> = {
  blocked_address: 'blocked_address',
  too_many_redirects: 'network',
  too_large: 'too_large',
  timeout: 'timeout',
  network: 'network',
  unsupported_type: 'unsupported_type',
};

/**
 * Reads pages the way a guest would: it identifies itself, obeys robots.txt,
 * waits its turn, and stops where it is not wanted. It never works around a block.
 */
export class SiteFetcher {
  private readonly robotsByOrigin = new Map<string, { until: number; rules: Promise<RobotsRules | HostBlocked> }>();
  private readonly now: () => number;
  private readonly sleep: (ms: number, signal: AbortSignal) => Promise<void>;

  constructor(private readonly deps: SiteFetcherDeps) {
    this.now = deps.now ?? Date.now;
    this.sleep = deps.sleep ?? abortableSleep;
  }

  /** An impatient caller gets a HostBusyError instead of a long wait. */
  async fetchPage(
    url: string,
    signal: AbortSignal,
    { maxBytes = MAX_PAGE_BYTES, patient = true }: { maxBytes?: number; patient?: boolean } = {},
  ): Promise<PageFetch> {
    let current = new URL(url);
    for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
      const wait = patient ? Infinity : redirects ? LONG_WAIT_MS : SHORT_WAIT_MS;
      const rules = await this.robots(current.origin, signal, wait);
      if ('blocked' in rules) return { ok: false, reason: rules.blocked };
      if (!rules.isAllowed(current.href)) return { ok: false, reason: 'robots_disallowed' };

      const hop = await this.request(current, signal, maxBytes, rules.crawlDelayMs ?? 0, wait);
      if ('reason' in hop) return { ok: false, reason: hop.reason };
      if ('redirect' in hop) {
        current = hop.redirect;
        continue;
      }
      const reason = failureOf(hop.answer);
      return reason
        ? { ok: false, reason }
        : { ok: true, url: current.href, status: hop.answer.status, body: hop.answer.body };
    }
    return { ok: false, reason: 'network' };
  }

  /** The rules of a host, kept for ten minutes. */
  async robots(origin: string, signal: AbortSignal, maxWaitMs = Infinity): Promise<RobotsRules | HostBlocked> {
    const cached = this.robotsByOrigin.get(origin);
    if (cached && cached.until > this.now()) {
      const rules = await cached.rules.catch(() => null);
      signal.throwIfAborted();
      if (rules) return rules;
      // Whoever was reading them was stopped. Read them for ourselves.
    }
    if (this.robotsByOrigin.size >= MAX_CACHED_HOSTS) this.robotsByOrigin.clear();
    const rules = this.readRobots(origin, signal, maxWaitMs);
    this.robotsByOrigin.set(origin, { until: this.now() + ROBOTS_TTL_MS, rules });
    try {
      return await rules;
    } catch (error) {
      if (this.robotsByOrigin.get(origin)?.rules === rules) this.robotsByOrigin.delete(origin);
      throw error;
    }
  }

  private async readRobots(origin: string, signal: AbortSignal, maxWaitMs: number): Promise<RobotsRules | HostBlocked> {
    let blocked: SiteFailureReason = 'network';
    for (let attempt = 0; attempt < ROBOTS_TRIES; attempt += 1) {
      let url = new URL('/robots.txt', origin);
      let hop: Hop = { reason: 'network' };
      for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
        const first = attempt === 0 && redirects === 0;
        hop = await this.request(url, signal, MAX_PAGE_BYTES, 0, first ? maxWaitMs : Math.max(maxWaitMs, LONG_WAIT_MS));
        if (!('redirect' in hop)) break;
        url = hop.redirect;
      }
      // Rules that cannot be found are no rules (RFC 9309).
      if ('redirect' in hop) return parseRobots('', ROBOTS_AGENT);
      if ('reason' in hop) {
        if (hop.reason === 'unsupported_type') return parseRobots('', ROBOTS_AGENT);
        blocked = hop.reason;
        if (blocked === 'blocked_address' || blocked === 'bot_challenge' || blocked === 'rate_limited') break;
        continue;
      }
      const { status, body } = hop.answer;
      if (status >= 200 && status < 300) return parseRobots(body, ROBOTS_AGENT);
      if (status === 401 || status === 403) return { blocked: 'forbidden' };
      if (status < 500) return parseRobots('', ROBOTS_AGENT);
      blocked = 'server_error';
    }
    return { blocked };
  }

  /** One address, in turn. Waits and tries again when the host asks us to slow down. */
  private async request(
    url: URL,
    signal: AbortSignal,
    maxBytes: number,
    crawlDelayMs: number,
    maxWaitMs: number,
  ): Promise<Hop> {
    const host = url.hostname;
    const interval = Math.max(this.deps.minIntervalMs, crawlDelayMs);
    for (let attempt = 0; attempt < MAX_TRIES; attempt += 1) {
      signal.throwIfAborted();
      const limit = attempt ? Math.max(maxWaitMs, LONG_WAIT_MS) : maxWaitMs;
      const waitMs = await this.deps.reserveHostSlot(host, interval, limit);
      if (waitMs > limit) {
        // Giving a page back halfway would only start it again from its first request.
        if (limit > SHORT_WAIT_MS) return { reason: 'rate_limited' };
        throw new HostBusyError(waitMs);
      }
      if (waitMs > 0) await this.sleep(waitMs, signal);
      signal.throwIfAborted();

      let redirect: URL | null = null;
      const startedAt = this.now();
      const result = await orAbort(
        this.deps.fetch(url.href, {
          timeoutMs: REQUEST_TIMEOUT_MS,
          maxBytes,
          headers: {
            'User-Agent': KODEM_BOT_USER_AGENT,
            Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,text/plain;q=0.8',
          },
          // Every hop is a request of its own: its robots.txt, its turn.
          onRedirect: async (next) => {
            redirect = next;
            return false;
          },
        }),
        signal,
      );

      if (result.ok && isChallenge(result)) return { reason: 'bot_challenge' };
      if (result.ok && (result.status === 429 || result.status === 503)) {
        const retryAfterMs = readRetryAfter(result.headers['retry-after']);
        await this.deps.reportHost(host, { kind: 'limited', retryAfterMs }, interval);
        continue;
      }
      const slow = this.now() - startedAt > SLOW_ANSWER_MS || (result.ok === false && result.reason === 'timeout');
      await this.deps.reportHost(host, { kind: slow ? 'slow' : 'good' }, interval);
      if (redirect) return { redirect: toHttps(redirect) };
      return result.ok === false ? { reason: FAILURES[result.reason] } : { answer: result };
    }
    return { reason: 'rate_limited' };
  }
}

/** Many sites pass through http on the way to their www address. */
function toHttps(url: URL): URL {
  const next = new URL(url);
  if (next.protocol === 'http:') next.protocol = 'https:';
  return next;
}

function failureOf({ status }: Answer): SiteFailureReason | null {
  if (status >= 200 && status < 300) return null;
  if (status === 404 || status === 410) return 'not_found';
  if (status === 401 || status === 403) return 'forbidden';
  return 'server_error';
}

function readRetryAfter(header: string | undefined): number {
  const value = header?.trim() ?? '';
  const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
  if (Number.isNaN(ms)) return DEFAULT_RETRY_AFTER_MS;
  return Math.min(MAX_RETRY_AFTER_MS, Math.max(0, ms));
}

const CHALLENGE_MARKS = /\/cdn-cgi\/challenge-platform\/|g-recaptcha|h-captcha|cf-turnstile/;
const CHALLENGE_MAX_TEXT = 500;

/**
 * A page that asks for proof of being human, even with status 200. Real pages
 * carry the same marks, but they have a text or lead somewhere.
 */
function isChallenge(answer: Answer): boolean {
  if (answer.headers['cf-mitigated']?.toLowerCase() === 'challenge') return true;
  if (!CHALLENGE_MARKS.test(answer.body)) return false;
  const page = extractPage(answer.body, answer.url);
  return page.text.length < CHALLENGE_MAX_TEXT && page.links.length === 0;
}

function orAbort<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener('abort', abort, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

function abortableSleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort);
      resolve();
    }, ms);
    signal.addEventListener('abort', abort, { once: true });
  });
}
