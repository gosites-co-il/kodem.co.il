import type { SafeFetchOptions, SafeFetchResult } from '@kodem/engines/discovery';
import { HostBusyError, KODEM_BOT_USER_AGENT, SiteFetcher } from './site-fetcher';

type Answer = Partial<{ status: number; body: string; headers: Record<string, string>; to: string; tookMs: number }> | { fail: string };
const HOME = 'https://site.co.il/';
const long = `<p>${'מילה '.repeat(200)}</p>`;

function setup(answers: Record<string, Answer | Answer[]>, minIntervalMs = 500) {
  const requests: string[] = [];
  const slots: [string, number][] = [];
  const turns: number[] = [];
  const reports: unknown[] = [];
  const waits: number[] = [];
  const agents = new Set<string | undefined>();
  let now = 0;
  const fetcher = new SiteFetcher({
    minIntervalMs,
    now: () => now,
    sleep: async (ms) => void waits.push(ms),
    reserveHostSlot: async (host, min) => {
      slots.push([host, min]);
      return turns.shift() ?? slots.length;
    },
    reportHost: async (host, report) => void reports.push([host, report]),
    fetch: async (url: string, options: SafeFetchOptions): Promise<SafeFetchResult> => {
      requests.push(url);
      agents.add(options.headers?.['User-Agent']);
      const listed = answers[url] ?? (url.endsWith('/robots.txt') ? { status: 404 } : { status: 200, body: long });
      const answer = Array.isArray(listed) ? (listed.length > 1 ? (listed.shift() as Answer) : listed[0]) : listed;
      if ('fail' in answer) return { ok: false, reason: answer.fail as 'timeout' };
      now += answer.tookMs ?? 10;
      if (answer.to) {
        const follow = await options.onRedirect?.(new URL(answer.to, url));
        if (follow === false) return { ok: false, reason: 'blocked_address' };
        throw new Error('the fetcher must handle redirects itself');
      }
      return { ok: true, status: answer.status ?? 200, url, contentType: 'text/html', body: answer.body ?? '', headers: answer.headers ?? {} };
    },
  });
  const signal = new AbortController().signal;
  return { fetcher, turns, requests, slots, reports, waits, agents, get: (url: string) => fetcher.fetchPage(url, signal) };
}

describe('SiteFetcher robots.txt', () => {
  const robots = `${HOME}robots.txt`;

  it('obeys it, without asking for a disallowed page', async () => {
    const t = setup({ [robots]: { body: 'User-agent: *\nDisallow: /private' } });
    expect(await t.get(`${HOME}private/a`)).toEqual({ ok: false, reason: 'robots_disallowed' });
    expect(await t.get(`${HOME}a`)).toMatchObject({ ok: true, status: 200 });
    expect(t.requests).toEqual([robots, `${HOME}a`]);
    expect([...t.agents]).toEqual([KODEM_BOT_USER_AGENT]);
  });

  it('continues when there is none', async () => {
    expect(await setup({ [robots]: { status: 404 } }).get(HOME)).toMatchObject({ ok: true });
  });

  it('stops at a site that forbids it', async () => {
    const t = setup({ [robots]: { status: 403 } });
    expect(await t.get(HOME)).toEqual({ ok: false, reason: 'forbidden' });
    expect(await t.get(`${HOME}a`)).toEqual({ ok: false, reason: 'forbidden' });
    expect(t.requests).toEqual([robots]);
  });

  it.each([
    [{ status: 500 }, 'server_error'],
    [{ fail: 'timeout' }, 'timeout'],
  ] as const)('tries twice, then stops, on %j', async (answer, reason) => {
    const t = setup({ [robots]: answer });
    expect(await t.get(HOME)).toEqual({ ok: false, reason });
    expect(t.requests).toEqual([robots, robots]);
  });

  it('goes on when the second try works', async () => {
    expect(await setup({ [robots]: [{ status: 500 }, { status: 404 }] }).get(HOME)).toMatchObject({ ok: true });
  });

  it('checks the rules of a new host before following a redirect to it', async () => {
    const t = setup({
      [HOME]: { to: 'https://new.co.il/x' },
      'https://new.co.il/robots.txt': { body: 'User-agent: *\nDisallow: /' },
    });
    expect(await t.get(HOME)).toEqual({ ok: false, reason: 'robots_disallowed' });
    expect(t.requests).not.toContain('https://new.co.il/x');
  });
});

describe('SiteFetcher requests', () => {
  it('is not stopped by another crawl that was reading the same robots.txt', async () => {
    const { fetcher } = setup({});
    const other = new AbortController();
    const stopped = fetcher.fetchPage(HOME, other.signal);
    const running = fetcher.fetchPage(`${HOME}a`, new AbortController().signal);
    other.abort();
    await expect(stopped).rejects.toThrow();
    await expect(running).resolves.toMatchObject({ ok: true });
  });

  it('takes a turn for every request, robots and redirects included', async () => {
    const t = setup({ [HOME]: { to: '/he' } });
    expect(await t.get(HOME)).toMatchObject({ ok: true, url: `${HOME}he` });
    expect(t.slots).toEqual(Array(3).fill(['site.co.il', 500]));
    expect(t.waits).toEqual([1, 2, 3]);
  });

  it('follows a redirect through http on https, and stops a loop', async () => {
    expect(await setup({ [HOME]: { to: 'http://www.site.co.il/' } }).get(HOME)).toMatchObject({ url: 'https://www.site.co.il/' });
    const loop = setup({ [HOME]: { to: HOME } });
    expect(await loop.get(HOME)).toEqual({ ok: false, reason: 'network' });
    expect(loop.requests.filter((url) => url === HOME)).toHaveLength(4);
  });

  it.each([
    [404, 'not_found'], [410, 'not_found'], [403, 'forbidden'], [401, 'forbidden'], [500, 'server_error'],
  ])('%d → %s', async (status, reason) => {
    expect(await setup({ [HOME]: { status } }).get(HOME)).toEqual({ ok: false, reason });
  });

  it.each([
    ['5', 5000], ['600', 60_000], [undefined, 10_000], ['nonsense', 10_000],
  ])('Retry-After %s makes the whole host wait %d ms', async (header, retryAfterMs) => {
    const headers: Record<string, string> = header ? { 'retry-after': header } : {};
    const t = setup({ [HOME]: [{ status: 429, headers }, { body: long }] });
    expect(await t.get(HOME)).toMatchObject({ ok: true });
    expect(t.reports).toContainEqual(['site.co.il', { kind: 'limited', retryAfterMs }]);
  });

  it.each([429, 503])('gives up on a page after three answers of %d', async (status) => {
    const t = setup({ [HOME]: { status } });
    expect(await t.get(HOME)).toEqual({ ok: false, reason: 'rate_limited' });
    expect(t.requests.filter((url) => url === HOME)).toHaveLength(3);
  });

  it('reports slow and good answers', async () => {
    const t = setup({ [HOME]: { body: long, tookMs: 3500 } });
    await t.get(HOME);
    await t.get(`${HOME}a`);
    expect(t.reports.map((report) => (report as [string, { kind: string }])[1].kind)).toEqual(['good', 'slow', 'good']);
  });

  it('honors Crawl-delay for every page', async () => {
    const t = setup({ [`${HOME}robots.txt`]: { body: 'User-agent: *\nCrawl-delay: 4' } });
    await t.get(HOME);
    expect(t.slots[1]).toEqual(['site.co.il', 4000]);
  });

  describe('for a caller that does not wait long', () => {
    const read = (t: ReturnType<typeof setup>) => t.fetcher.fetchPage(HOME, new AbortController().signal, { patient: false });

    it('says how long the site has to be left alone', async () => {
      const t = setup({});
      t.turns.push(1, 600_000);
      await expect(read(t)).rejects.toEqual(new HostBusyError(600_000));
      expect(t.requests).toEqual([`${HOME}robots.txt`]);
      expect(t.waits).toEqual([1]);
    });

    it('still waits for the next step of a page it started, up to a minute or so', async () => {
      const t = setup({ [HOME]: { to: '/a' } });
      t.turns.push(1, 1, 60_000);
      expect(await read(t)).toMatchObject({ ok: true, url: `${HOME}a` });
      const slow = setup({ [HOME]: { to: '/a' } });
      slow.turns.push(1, 1, 600_000);
      expect(await read(slow)).toEqual({ ok: false, reason: 'rate_limited' });
      const limited = setup({ [HOME]: { status: 429 } });
      limited.turns.push(1, 1, 600_000);
      expect(await read(limited)).toEqual({ ok: false, reason: 'rate_limited' });
    });
  });

  it('stops waiting when it is told to', async () => {
    const { fetcher } = setup({});
    await expect(fetcher.fetchPage(HOME, AbortSignal.abort())).rejects.toThrow();
  });
});

describe('SiteFetcher challenges', () => {
  it.each([
    ['the Cloudflare header', { status: 200, body: long, headers: { 'cf-mitigated': 'challenge' } }],
    ['the header on 503', { status: 503, headers: { 'cf-mitigated': 'challenge' } }],
    ['a script page', { body: '<p>Just a moment</p><script src="/cdn-cgi/challenge-platform/x"></script>' }],
    ['a captcha page', { status: 403, body: '<div class="g-recaptcha"></div>' }],
    ['a turnstile page', { body: '<div class="cf-turnstile"></div>' }],
  ])('recognizes %s', async (_name, answer) => {
    expect(await setup({ [HOME]: answer }).get(HOME)).toEqual({ ok: false, reason: 'bot_challenge' });
  });

  it('accepts a short contact page with a reCAPTCHA form', async () => {
    const body = '<nav><a href="/about">אודות</a></nav><h1>צור קשר</h1><p>03-1234567</p><form><div class="g-recaptcha"></div></form>';
    expect(await setup({ [HOME]: { body } }).get(HOME)).toMatchObject({ ok: true });
  });
});
