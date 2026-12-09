import {
  parseCandidates,
  validateCandidates,
  checkWebsiteReachable,
  RawCandidate,
} from './candidate-validation';

const yes = { checkWebsite: async () => true };
const no = { checkWebsite: async () => false };

function cand(over: Partial<RawCandidate> = {}): RawCandidate {
  return { name: 'Cafe', city: 'Tel Aviv', assets: [], ...over };
}

describe('validateCandidates', () => {
  it('drops an instagram post url', async () => {
    const [c] = await validateCandidates(
      [cand({ assets: [{ type: 'instagram', url: 'https://instagram.com/p/abc', confidence: 'high' }] })],
      yes,
    );
    expect(c.assets).toHaveLength(0);
  });

  it('drops google search urls', async () => {
    const [c] = await validateCandidates(
      [cand({ assets: [{ type: 'google_business', url: 'https://www.google.com/search?q=x', confidence: 'high' }] })],
      yes,
    );
    expect(c.assets).toHaveLength(0);
  });

  it('drops low confidence assets', async () => {
    const [c] = await validateCandidates(
      [cand({ assets: [{ type: 'instagram', url: 'https://instagram.com/cafe', confidence: 'low' }] })],
      yes,
    );
    expect(c.assets).toHaveLength(0);
  });

  it('rejects a type/host mismatch', async () => {
    const [c] = await validateCandidates(
      [cand({ assets: [{ type: 'instagram', url: 'https://facebook.com/x', confidence: 'high' }] })],
      yes,
    );
    expect(c.assets).toHaveLength(0);
  });

  it('keeps matching assets and upgrades http to https', async () => {
    const [c] = await validateCandidates(
      [cand({ assets: [{ type: 'instagram', url: 'http://instagram.com/cafe', confidence: 'high' }] })],
      yes,
    );
    expect(c.assets.map((a) => a.url)).toEqual(['https://instagram.com/cafe']);
  });

  it('keeps website only when reachable', async () => {
    const raw = cand({ assets: [{ type: 'website', url: 'https://cafe.co.il', confidence: 'high' }] });
    expect((await validateCandidates([raw], yes))[0].assets).toHaveLength(1);
    expect((await validateCandidates([raw], no))[0].assets).toHaveLength(0);
  });

  it('dedupes www and trailing slash', async () => {
    const [c] = await validateCandidates(
      [
        cand({
          assets: [
            { type: 'website', url: 'https://www.a.co.il/', confidence: 'high' },
            { type: 'website', url: 'https://a.co.il', confidence: 'high' },
          ],
        }),
      ],
      yes,
    );
    expect(c.assets).toHaveLength(1);
  });

  it('drops an empty candidate without location', async () => {
    const out = await validateCandidates([{ name: 'Ghost', assets: [] }], yes);
    expect(out).toHaveLength(0);
  });

  it('caps at 5 candidates', async () => {
    const raw = Array.from({ length: 8 }, (_, i) => cand({ name: `Cafe ${i}` }));
    expect(await validateCandidates(raw, yes)).toHaveLength(5);
  });

  it('gives a stable id from name and city', async () => {
    const [a] = await validateCandidates([cand()], yes);
    const [b] = await validateCandidates([cand()], yes);
    expect(a.id).toBe(b.id);
    expect(a.id.length).toBeGreaterThan(5);
  });
});

describe('parseCandidates', () => {
  it('returns null for prose (malformed, worth a retry)', () => {
    expect(parseCandidates('Sorry, I could not find anything.')).toBeNull();
  });

  it('returns [] for a valid empty answer (not found)', () => {
    expect(parseCandidates('{"candidates":[]}')).toEqual([]);
    expect(parseCandidates('[]')).toEqual([]);
  });

  it('reads fenced json', () => {
    const raw = '```json\n{"candidates":[{"name":"Cafe","city":"Haifa","assets":[{"type":"instagram","url":"https://instagram.com/c","confidence":"high"}]}]}\n```';
    const out = parseCandidates(raw);
    expect(out).toHaveLength(1);
    expect(out?.[0].name).toBe('Cafe');
  });

  it('returns null for a bad shape', () => {
    expect(parseCandidates('{"candidates":"nope"}')).toBeNull();
    expect(parseCandidates('{"candidates":[{"name":5}]}')).toBeNull();
  });
});

describe('validateCandidates hardening', () => {
  const one = async (type: string, url: string) =>
    (await validateCandidates([cand({ assets: [{ type, url, confidence: 'high' }] })], yes))[0].assets;

  it('drops type other', async () => {
    expect(await one('other', 'https://example.com/x')).toHaveLength(0);
  });
  it('rejects a website on a platform host', async () => {
    expect(await one('website', 'https://instagram.com/cafe')).toHaveLength(0);
    expect(await one('website', 'https://wa.me/972500000000')).toHaveLength(0);
  });
  it.each([
    'https://g.page/cafe', 'https://goo.gl/abc', 'https://maps.app.goo.gl/abc',
    'https://youtu.be/abc', 'https://t.me/cafe', 'https://www.tenbis.co.il/cafe',
    'https://www.b144.co.il/cafe', 'https://www.zap.co.il/cafe', 'https://easy.co.il/page/1',
    'https://www.rest.co.il/cafe',
  ])('rejects %s as a website', async (url) => {
    expect(await one('website', url)).toHaveLength(0);
  });
  it('blocks google maps search', async () => {
    expect(await one('google_business', 'https://www.google.com/maps/search/cafe')).toHaveLength(0);
    expect(await one('google_business', 'https://www.google.com/maps/place/cafe')).toHaveLength(1);
  });
  it('blocks nested post paths', async () => {
    expect(await one('instagram', 'https://instagram.com/cafe/p/abc')).toHaveLength(0);
    expect(await one('instagram', 'https://instagram.com/cafe/reel/abc')).toHaveLength(0);
    expect(await one('facebook', 'https://facebook.com/cafe/posts/1')).toHaveLength(0);
    expect(await one('tiktok', 'https://tiktok.com/@cafe/videos/1')).toHaveLength(0);
    expect(await one('tiktok', 'https://tiktok.com/@cafe')).toHaveLength(1);
  });
  it('runs website checks in parallel', async () => {
    let active = 0;
    let peak = 0;
    const checkWebsite = async () => {
      active++;
      peak = Math.max(peak, active);
      await new Promise((r) => setTimeout(r, 10));
      active--;
      return true;
    };
    await validateCandidates(
      [
        cand({ name: 'A', assets: [{ type: 'website', url: 'https://a.co.il', confidence: 'high' }] }),
        cand({ name: 'B', assets: [{ type: 'website', url: 'https://b.co.il', confidence: 'high' }] }),
      ],
      { checkWebsite },
    );
    expect(peak).toBe(2);
  });
});

describe('checkWebsiteReachable', () => {
  it('still allows public neighbours of the new private ranges', async () => {
    for (const address of ['198.20.0.1', '192.0.1.1', '223.255.255.1']) {
      const m = { fn: jest.fn(async () => ({ status: 200 })) };
      const lookup = async () => [{ address, family: 4 }];
      expect(
        await checkWebsiteReachable('https://a.co', m.fn as unknown as typeof fetch, lookup),
      ).toBe(true);
    }
  });

  const pub = async () => [{ address: '93.184.216.34', family: 4 }];
  const mk = (status: number) => {
    const fn = jest.fn(async (_url: string, _init: RequestInit) => ({ status }));
    return { fn, impl: fn as unknown as typeof fetch };
  };

  it('is true for status < 400 (3xx not followed) and false otherwise or on error', async () => {
    const ok = mk(200);
    const redirect = mk(301);
    const bad = mk(404);
    const boom = (async () => {
      throw new Error('x');
    }) as unknown as typeof fetch;
    expect(await checkWebsiteReachable('https://a.co', ok.impl, pub)).toBe(true);
    expect(await checkWebsiteReachable('https://a.co', redirect.impl, pub)).toBe(true);
    expect(await checkWebsiteReachable('https://a.co', bad.impl, pub)).toBe(false);
    expect(await checkWebsiteReachable('https://a.co', boom, pub)).toBe(false);
    expect(ok.fn.mock.calls[0][1]).toMatchObject({ redirect: 'manual' });
  });

  it.each([
    'https://localhost/x',
    'https://127.0.0.1/',
    'https://[::1]/',
    'https://db.internal/',
    'https://printer.local/',
    'https://a.co:8443/',
  ])('rejects non-public target %s without fetching', async (url) => {
    const m = mk(200);
    expect(await checkWebsiteReachable(url, m.impl, pub)).toBe(false);
    expect(m.fn).not.toHaveBeenCalled();
  });

  it.each([
    '127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254',
    '100.64.0.1', '0.0.0.0', '::1', 'fe80::1', 'fd00::1', '::ffff:10.0.0.1',
    '198.18.0.1', '198.19.255.254', '192.0.0.8', '224.0.0.1', '239.255.255.250',
    '240.0.0.1', '255.255.255.255',
  ])('rejects hosts resolving to %s', async (address) => {
    const m = mk(200);
    const lookup = async () => [
      { address: '93.184.216.34', family: 4 },
      { address, family: address.includes(':') ? 6 : 4 },
    ];
    expect(await checkWebsiteReachable('https://a.co', m.impl, lookup)).toBe(false);
    expect(m.fn).not.toHaveBeenCalled();
  });
});
