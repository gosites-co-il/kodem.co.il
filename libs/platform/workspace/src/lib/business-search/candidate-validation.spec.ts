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
  it('returns [] for prose', () => {
    expect(parseCandidates('Sorry, I could not find anything.')).toEqual([]);
  });

  it('reads fenced json', () => {
    const raw = '```json\n{"candidates":[{"name":"Cafe","city":"Haifa","assets":[{"type":"instagram","url":"https://instagram.com/c","confidence":"high"}]}]}\n```';
    const out = parseCandidates(raw);
    expect(out).toHaveLength(1);
    expect(out[0].name).toBe('Cafe');
  });

  it('returns [] for a bad shape', () => {
    expect(parseCandidates('{"candidates":"nope"}')).toEqual([]);
  });
});

describe('checkWebsiteReachable', () => {
  it('is true for status < 400 and false otherwise or on error', async () => {
    const ok = (async () => ({ status: 200 })) as unknown as typeof fetch;
    const bad = (async () => ({ status: 404 })) as unknown as typeof fetch;
    const boom = (async () => {
      throw new Error('x');
    }) as unknown as typeof fetch;
    expect(await checkWebsiteReachable('https://a.co', ok)).toBe(true);
    expect(await checkWebsiteReachable('https://a.co', bad)).toBe(false);
    expect(await checkWebsiteReachable('https://a.co', boom)).toBe(false);
  });
});
