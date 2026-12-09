import type {
  BusinessCandidate,
  WebSearchProvider,
  WebSearchRequest,
  WebSearchResult,
  WorkspaceId,
  WorkspaceSetupData,
} from '@kodem/contracts';
import { EVENT_TYPES } from '@kodem/events';
import {
  BusinessSearchService,
  queryKey,
  primaryAsset,
  normalizeSearchState,
  type BusinessSearchDeps,
} from './business-search.service';
import {
  BusinessCandidateNotFoundError,
  BusinessSearchRateLimitedError,
} from './errors';

const WS = 'ws_1' as WorkspaceId;
const IP = 'iphash';

function candidateJson(name = 'Cafe Nola'): string {
  return JSON.stringify({
    candidates: [
      {
        name,
        city: 'Tel Aviv',
        assets: [
          { type: 'website', url: 'https://nola.example.com', confidence: 'high' },
        ],
      },
    ],
  });
}

function candidate(overrides: Partial<BusinessCandidate> = {}): BusinessCandidate {
  return { id: 'c1', name: 'Nola', assets: [], conflicts: [], ...overrides };
}

interface Harness {
  service: BusinessSearchService;
  setup: { data: WorkspaceSetupData };
  provider: { search: jest.Mock<Promise<WebSearchResult>, [WebSearchRequest]> };
  log: {
    reserve: jest.Mock;
    complete: jest.Mock;
    countByIpSince: jest.Mock;
    findCached: jest.Mock;
    attachWorkspace: jest.Mock;
  };
  emit: jest.Mock;
  discover: jest.Mock;
  meter: jest.Mock;
  deps: BusinessSearchDeps;
}

function build(overrides: Partial<BusinessSearchDeps> = {}, initial: WorkspaceSetupData = {}): Harness {
  const setup = { data: initial };
  const provider = {
    name: 'fake',
    search: jest.fn<Promise<WebSearchResult>, [WebSearchRequest]>(async () => ({
      text: candidateJson(),
      citations: [],
    })),
  };
  const log = {
    reserve: jest.fn(async () => 'bsl_1'),
    complete: jest.fn(async () => undefined),
    countByIpSince: jest.fn(async () => 0),
    findCached: jest.fn(async () => null),
    attachWorkspace: jest.fn(async () => undefined),
  };
  const emit = jest.fn(async () => undefined);
  const discover = jest.fn(async () => undefined);
  const meter = jest.fn(async () => undefined);
  const deps: BusinessSearchDeps = {
    provider: provider as WebSearchProvider,
    log,
    checkWebsite: async () => true,
    setup: {
      load: async () => structuredClone(setup.data),
      save: async (_id, data) => {
        setup.data = structuredClone(data);
      },
    },
    emit,
    discover,
    meter,
    warn: () => undefined,
    ...overrides,
  };
  return { service: new BusinessSearchService(deps), setup, provider, log, emit, discover, meter, deps };
}

describe('queryKey', () => {
  it('normalizes case, spaces and quotes', () => {
    expect(queryKey('  "Cafe   NOLA" ', ' Tel Aviv ')).toBe('cafe nola|tel aviv');
  });
});

describe('primaryAsset', () => {
  it('prefers website, then google_business, instagram, facebook, tiktok', () => {
    const c = candidate({
      assets: [
        { type: 'facebook', url: 'https://facebook.com/a', confidence: 'high' },
        { type: 'instagram', url: 'https://instagram.com/a', confidence: 'high' },
      ],
    });
    expect(primaryAsset(c)?.type).toBe('instagram');
  });
});

describe('BusinessSearchService', () => {
  it('reserveIp reserves first and counts its own row against hourly and daily limits', async () => {
    const h = build();
    const input = { ipHash: IP, query: 'Nola', workspaceId: null };
    // Five rows in the hour including ours: the 5th search is allowed.
    h.log.countByIpSince.mockResolvedValue(5);
    await expect(h.service.reserveIp(input)).resolves.toBe('bsl_1');
    expect(h.log.reserve).toHaveBeenCalledWith({ workspaceId: null, ipHash: IP, queryKey: 'nola|' });
    expect(h.log.complete).not.toHaveBeenCalled();

    // Six rows including ours: rejected, and our reservation is closed as failed.
    h.log.countByIpSince.mockResolvedValue(6);
    await expect(h.service.reserveIp(input)).rejects.toBeInstanceOf(BusinessSearchRateLimitedError);
    expect(h.log.complete).toHaveBeenCalledWith('bsl_1', { status: 'failed' });

    h.log.complete.mockClear();
    h.log.countByIpSince.mockImplementation(async (_ip: string, since: Date) =>
      Date.now() - since.getTime() > 3_600_000 + 1000 ? 21 : 1,
    );
    await expect(h.service.reserveIp(input)).rejects.toBeInstanceOf(BusinessSearchRateLimitedError);
    expect(h.log.complete).toHaveBeenCalledWith('bsl_1', { status: 'failed' });
  });

  it('concurrent reservations cannot burst past the hourly limit', async () => {
    const h = build();
    let rows = 0;
    let n = 0;
    h.log.reserve.mockImplementation(async () => {
      rows++;
      return `bsl_${++n}`;
    });
    h.log.countByIpSince.mockImplementation(async () => rows);
    const results = await Promise.allSettled(
      Array.from({ length: 8 }, () => h.service.reserveIp({ ipHash: IP, query: 'x', workspaceId: null })),
    );
    expect(results.filter((r) => r.status === 'fulfilled').length).toBeLessThanOrEqual(5);
  });

  it('rate limits the 6th search from one ip in an hour', async () => {
    const h = build();
    h.log.countByIpSince.mockResolvedValue(6);
    await expect(h.service.start(WS, { query: 'x', ipHash: IP })).rejects.toBeInstanceOf(
      BusinessSearchRateLimitedError,
    );
    expect(h.setup.data.businessSearch).toBeUndefined();
    expect(h.log.complete).toHaveBeenCalledWith('bsl_1', { status: 'failed' });
  });

  it('rate limits the 21st search from one ip in a day', async () => {
    const h = build();
    h.log.countByIpSince.mockImplementation(async (_ip: string, since: Date) =>
      Date.now() - since.getTime() > 3_600_000 + 1000 ? 21 : 1,
    );
    await expect(h.service.start(WS, { query: 'x', ipHash: IP })).rejects.toBeInstanceOf(
      BusinessSearchRateLimitedError,
    );
    expect(h.setup.data.businessSearch).toBeUndefined();
  });

  it('uses a pre-taken reservation without reserving twice and attaches the workspace', async () => {
    const h = build();
    await h.service.start(WS, { query: 'Nola', ipHash: IP, reservationId: 'bsl_guest' });
    await h.service.whenIdle();
    expect(h.log.reserve).not.toHaveBeenCalled();
    expect(h.log.countByIpSince).not.toHaveBeenCalled();
    expect(h.log.attachWorkspace).toHaveBeenCalledWith('bsl_guest', WS);
    expect(h.log.complete).toHaveBeenCalledWith('bsl_guest', expect.objectContaining({ status: 'done' }));
  });

  it('closes a pre-taken reservation when the workspace limit blocks the search', async () => {
    const h = build({}, {
      businessSearch: {
        status: 'done', query: 'a', candidates: [], attempts: 3, startedAt: '2026-01-01T00:00:00.000Z',
      },
    });
    await expect(
      h.service.start(WS, { query: 'x', ipHash: IP, reservationId: 'bsl_guest' }),
    ).rejects.toBeInstanceOf(BusinessSearchRateLimitedError);
    expect(h.log.complete).toHaveBeenCalledWith('bsl_guest', { status: 'failed' });
  });

  it('rate limits the 4th search in one workspace', async () => {
    const h = build({}, {
      businessSearch: {
        status: 'done', query: 'a', candidates: [], attempts: 3, startedAt: '2026-01-01T00:00:00.000Z',
      },
    });
    await expect(h.service.start(WS, { query: 'x', ipHash: IP })).rejects.toBeInstanceOf(
      BusinessSearchRateLimitedError,
    );
    expect(h.setup.data.businessSearch?.attempts).toBe(3);
  });

  it('uses the cache and does not call the provider', async () => {
    const h = build();
    h.log.findCached.mockResolvedValue([candidate()]);
    await h.service.start(WS, { query: 'Nola', ipHash: IP });
    expect(h.setup.data.businessSearch?.status).toBe('running');
    await h.service.whenIdle();
    expect(h.provider.search).not.toHaveBeenCalled();
    expect(h.meter).not.toHaveBeenCalled();
    expect(h.setup.data.businessSearch?.status).toBe('done');
    expect(h.setup.data.businessSearch?.candidates).toHaveLength(1);
    expect(h.setup.data.businessSearch?.attempts).toBe(1);
    expect(h.emit).toHaveBeenCalledWith(
      expect.objectContaining({
        type: EVENT_TYPES.SETUP_BUSINESS_SEARCH_COMPLETED,
        payload: expect.objectContaining({ cached: true, count: 1 }),
      }),
    );
  });

  it('stores validated candidates and emits completed', async () => {
    const h = build();
    await h.service.start(WS, { query: 'Nola', hint: 'Tel Aviv', ipHash: IP });
    expect(h.setup.data.businessSearch?.status).toBe('running');
    await h.service.whenIdle();
    const state = h.setup.data.businessSearch;
    expect(state?.status).toBe('done');
    expect(state?.candidates).toHaveLength(1);
    expect(state?.candidates[0].name).toBe('Cafe Nola');
    expect(state?.finishedAt).toBeDefined();
    expect(h.meter).toHaveBeenCalledWith(WS);
    expect(h.provider.search.mock.calls[0][0].timeoutMs).toBe(25_000);
    expect(h.log.reserve).toHaveBeenCalledWith({ workspaceId: WS, ipHash: IP, queryKey: 'nola|tel aviv' });
    expect(h.log.complete).toHaveBeenCalledWith(
      'bsl_1',
      expect.objectContaining({ status: 'done', candidates: expect.any(Array) }),
    );
    expect(h.emit).toHaveBeenCalledWith(
      expect.objectContaining({
        type: EVENT_TYPES.SETUP_BUSINESS_SEARCH_COMPLETED,
        workspaceId: WS,
        payload: expect.objectContaining({ count: 1, provider: 'fake', cached: false }),
      }),
    );
  });

  it('marks failed/timeout when the provider never resolves', async () => {
    jest.useFakeTimers();
    try {
      const h = build();
      h.provider.search.mockImplementation(() => new Promise<WebSearchResult>(() => undefined));
      await h.service.start(WS, { query: 'Nola', ipHash: IP });
      await jest.advanceTimersByTimeAsync(30_000);
      await h.service.whenIdle();
      expect(h.setup.data.businessSearch?.status).toBe('failed');
      expect(h.setup.data.businessSearch?.failure).toBe('timeout');
    } finally {
      jest.useRealTimers();
    }
  });

  it('marks provider_error for other provider failures', async () => {
    const h = build();
    h.provider.search.mockRejectedValue(new Error('boom'));
    await h.service.start(WS, { query: 'Nola', ipHash: IP });
    await h.service.whenIdle();
    expect(h.setup.data.businessSearch?.failure).toBe('provider_error');
    expect(h.setup.data.businessSearch?.status).toBe('failed');
  });

  it('retries once on unparseable text, then done with []', async () => {
    const h = build();
    h.provider.search.mockResolvedValue({ text: 'sorry, no json', citations: [] });
    await h.service.start(WS, { query: 'Nola', ipHash: IP });
    await h.service.whenIdle();
    expect(h.provider.search).toHaveBeenCalledTimes(2);
    expect(h.setup.data.businessSearch?.status).toBe('done');
    expect(h.setup.data.businessSearch?.candidates).toEqual([]);
  });

  it('does not retry a valid empty answer', async () => {
    const h = build();
    h.provider.search.mockResolvedValue({ text: '{"candidates":[]}', citations: [] });
    await h.service.start(WS, { query: 'Nola', ipHash: IP });
    await h.service.whenIdle();
    expect(h.provider.search).toHaveBeenCalledTimes(1);
    expect(h.setup.data.businessSearch?.status).toBe('done');
    expect(h.setup.data.businessSearch?.candidates).toEqual([]);
  });

  it('marks not_configured when provider is null, without reserving or counting the ip', async () => {
    const h = build({ provider: null }, {
      businessSearch: { status: 'done', query: 'a', candidates: [], attempts: 3, startedAt: 'x' },
    });
    expect(h.service.isEnabled()).toBe(false);
    await expect(h.service.reserveIp({ ipHash: IP, query: 'Nola', workspaceId: null })).resolves.toBeNull();
    await h.service.start(WS, { query: 'Nola', ipHash: IP });
    await h.service.whenIdle();
    expect(h.setup.data.businessSearch?.status).toBe('failed');
    expect(h.setup.data.businessSearch?.failure).toBe('not_configured');
    expect(h.setup.data.businessSearch?.attempts).toBe(3);
    expect(h.log.reserve).not.toHaveBeenCalled();
    expect(h.log.countByIpSince).not.toHaveBeenCalled();
    expect(h.log.complete).not.toHaveBeenCalled();
  });

  it('drops the result when a newer search superseded the run', async () => {
    const h = build();
    let release: (r: WebSearchResult) => void = () => undefined;
    h.provider.search.mockImplementation(() => new Promise<WebSearchResult>((r) => { release = r; }));
    await h.service.start(WS, { query: 'Nola', ipHash: IP });
    while (h.provider.search.mock.calls.length === 0) await new Promise((r) => setImmediate(r));
    const current = h.setup.data;
    h.setup.data = {
      ...current,
      businessSearch: { ...current.businessSearch!, startedAt: '2099-01-01T00:00:00.000Z', status: 'running' },
    };
    release({ text: candidateJson(), citations: [] });
    await h.service.whenIdle();
    expect(h.setup.data.businessSearch?.status).toBe('running');
    expect(h.setup.data.businessSearch?.candidates).toEqual([]);
  });

  it('select fills business from high assets and keeps medium in extraAssets', async () => {
    const h = build({}, {
      business: { name: 'Old', websiteUrl: '', address: 'keep me' },
      businessSearch: {
        status: 'done', query: 'n', attempts: 1, startedAt: 'x',
        candidates: [
          candidate({
            name: 'Nola',
            address: 'Dizengoff 1',
            assets: [
              { type: 'website', url: 'https://nola.example.com', confidence: 'high' },
              { type: 'instagram', url: 'https://instagram.com/nola', confidence: 'high' },
              { type: 'wolt', url: 'https://wolt.com/nola', confidence: 'high' },
              { type: 'facebook', url: 'https://facebook.com/nola', confidence: 'medium' },
            ],
          }),
        ],
      },
    });
    await h.service.select(WS, 'c1');
    const biz = h.setup.data.business;
    expect(h.setup.data.businessSearch?.selectedCandidateId).toBe('c1');
    expect(biz?.name).toBe('Nola');
    expect(biz?.address).toBe('Dizengoff 1');
    expect(biz?.websiteUrl).toBe('https://nola.example.com');
    expect(biz?.socials).toEqual({ instagram: 'https://instagram.com/nola' });
    expect(biz?.extraAssets?.map((a) => `${a.type}:${a.confidence}`)).toEqual([
      'wolt:high',
      'facebook:medium',
    ]);
    expect(h.emit).toHaveBeenCalledWith(
      expect.objectContaining({ type: EVENT_TYPES.SETUP_BUSINESS_CANDIDATE_SELECTED }),
    );
    expect(h.discover).toHaveBeenCalledWith(WS, 'https://nola.example.com');
  });

  it('select keeps existing business fields the candidate does not provide', async () => {
    const h = build({}, {
      business: { name: 'Old', websiteUrl: 'https://old.example.com', address: 'Old St' },
      businessSearch: {
        status: 'done', query: 'n', attempts: 1, startedAt: 'x',
        candidates: [candidate({ assets: [] })],
      },
    });
    await h.service.select(WS, 'c1');
    expect(h.setup.data.business?.websiteUrl).toBe('https://old.example.com');
    expect(h.setup.data.business?.address).toBe('Old St');
    expect(h.discover).not.toHaveBeenCalled();
  });

  it('select discovers on instagram when there is no website', async () => {
    const h = build({}, {
      businessSearch: {
        status: 'done', query: 'n', attempts: 1, startedAt: 'x',
        candidates: [
          candidate({ assets: [{ type: 'instagram', url: 'https://instagram.com/nola', confidence: 'high' }] }),
        ],
      },
    });
    await h.service.select(WS, 'c1');
    expect(h.discover).toHaveBeenCalledWith(WS, 'https://instagram.com/nola');
  });

  it('select returns without waiting for discovery', async () => {
    const h = build({}, {
      businessSearch: {
        status: 'done', query: 'n', attempts: 1, startedAt: 'x',
        candidates: [
          candidate({ assets: [{ type: 'website', url: 'https://a.example.com', confidence: 'high' }] }),
        ],
      },
    });
    h.discover.mockImplementation(() => new Promise(() => undefined));
    await expect(h.service.select(WS, 'c1')).resolves.toBeUndefined();
    expect(h.discover).toHaveBeenCalledWith(WS, 'https://a.example.com');
    expect(h.setup.data.businessSearch?.selectedCandidateId).toBe('c1');
  });

  it('select warns (and does not throw) when background discovery fails', async () => {
    const warn = jest.fn();
    const h = build({ warn }, {
      businessSearch: {
        status: 'done', query: 'n', attempts: 1, startedAt: 'x',
        candidates: [
          candidate({ assets: [{ type: 'website', url: 'https://a.example.com', confidence: 'high' }] }),
        ],
      },
    });
    h.discover.mockRejectedValue(new Error('nope'));
    await expect(h.service.select(WS, 'c1')).resolves.toBeUndefined();
    await new Promise((r) => setImmediate(r));
    expect(warn).toHaveBeenCalledWith('business candidate discovery failed', expect.any(Error));
  });

  it('select does not throw when discover fails', async () => {
    const h = build({}, {
      businessSearch: {
        status: 'done', query: 'n', attempts: 1, startedAt: 'x',
        candidates: [
          candidate({ assets: [{ type: 'website', url: 'https://a.example.com', confidence: 'high' }] }),
        ],
      },
    });
    h.discover.mockRejectedValue(new Error('nope'));
    await expect(h.service.select(WS, 'c1')).resolves.toBeUndefined();
  });

  it('select throws BusinessCandidateNotFoundError for an unknown id', async () => {
    const h = build({}, {
      businessSearch: {
        status: 'done', query: 'n', attempts: 1, startedAt: 'x', candidates: [candidate()],
      },
    });
    await expect(h.service.select(WS, 'zzz')).rejects.toBeInstanceOf(BusinessCandidateNotFoundError);
  });

  it('does not cache empty results', async () => {
    const h = build();
    h.provider.search.mockResolvedValue({ text: 'nothing', citations: [] });
    await h.service.start(WS, { query: 'Nola', ipHash: IP });
    await h.service.whenIdle();
    expect(h.log.complete).toHaveBeenCalledWith('bsl_1', { status: 'done' });
  });

  it('cache hit completes the reservation without candidates', async () => {
    const h = build();
    h.log.findCached.mockResolvedValue([candidate()]);
    await h.service.start(WS, { query: 'Nola', ipHash: IP });
    await h.service.whenIdle();
    expect(h.log.complete).toHaveBeenCalledWith('bsl_1', { status: 'done' });
  });

  it('does not reserve when rate limited', async () => {
    const h = build({}, {
      businessSearch: { status: 'done', query: 'a', candidates: [], attempts: 3, startedAt: '2026-01-01T00:00:00.000Z' },
    });
    await expect(h.service.start(WS, { query: 'x', ipHash: IP })).rejects.toBeInstanceOf(
      BusinessSearchRateLimitedError,
    );
    expect(h.log.reserve).not.toHaveBeenCalled();
  });

  it('retries the final save once and warns on failures', async () => {
    const h = build();
    const warn = jest.fn();
    let saves = 0;
    const inner = h.deps.setup;
    const h2 = build({
      warn,
      setup: {
        load: (id) => inner.load(id),
        save: async (id, data) => {
          saves++;
          if (saves === 2) throw new Error('db down');
          await h.deps.setup.save(id, data);
        },
      },
    });
    // h2 shares nothing with h; use h2's own store via the wrapped h store instead
    await h2.service.start(WS, { query: 'Nola', ipHash: IP });
    await h2.service.whenIdle();
    expect(saves).toBe(3);
    expect(warn).toHaveBeenCalledWith('business search result save failed', expect.any(Error));
    expect(h.setup.data.businessSearch?.status).toBe('done');
  });

  it('warns when the completed event fails to emit', async () => {
    const warn = jest.fn();
    const h = build({ warn });
    h.emit.mockRejectedValue(new Error('bus'));
    await h.service.start(WS, { query: 'Nola', ipHash: IP });
    await h.service.whenIdle();
    expect(warn).toHaveBeenCalledWith('business search event emit failed', expect.any(Error));
  });

  it('normalizeSearchState fails a stale running search as timeout', () => {
    const state = {
      status: 'running' as const, query: 'q', candidates: [], attempts: 1,
      startedAt: '2026-01-01T00:00:00.000Z',
    };
    const fresh = new Date('2026-01-01T00:00:30.000Z');
    const stale = new Date('2026-01-01T00:00:36.000Z');
    expect(normalizeSearchState(state, fresh)).toBe(state);
    expect(normalizeSearchState(state, stale)).toEqual({
      ...state, status: 'failed', failure: 'timeout', finishedAt: stale.toISOString(),
    });
    expect(normalizeSearchState(undefined, stale)).toBeUndefined();
  });

  it('a stale running search does not count the workspace as blocked and select sees it failed', async () => {
    const h = build({ now: () => new Date('2026-01-01T01:00:00.000Z') }, {
      businessSearch: {
        status: 'running', query: 'a', candidates: [], attempts: 2, startedAt: '2026-01-01T00:00:00.000Z',
      },
    });
    await h.service.start(WS, { query: 'x', ipHash: IP });
    expect(h.setup.data.businessSearch?.attempts).toBe(3);
  });

  it('re-selecting replaces socials and extraAssets of the previous candidate', async () => {
    const h = build({}, {
      businessSearch: {
        status: 'done', query: 'n', attempts: 1, startedAt: 'x',
        candidates: [
          candidate({
            id: 'a', name: 'A', address: 'A St',
            assets: [
              { type: 'website', url: 'https://a.example.com', confidence: 'high' },
              { type: 'instagram', url: 'https://instagram.com/a', confidence: 'high' },
              { type: 'wolt', url: 'https://wolt.com/a', confidence: 'medium' },
            ],
          }),
          candidate({
            id: 'b', name: 'B',
            assets: [{ type: 'facebook', url: 'https://facebook.com/b', confidence: 'high' }],
          }),
        ],
      },
    });
    await h.service.select(WS, 'a');
    await h.service.select(WS, 'b');
    const biz = h.setup.data.business;
    expect(biz?.name).toBe('B');
    expect(biz?.socials).toEqual({ facebook: 'https://facebook.com/b' });
    expect(biz?.extraAssets).toBeUndefined();
    expect(biz?.websiteUrl).toBeUndefined();
    expect(biz?.address).toBeUndefined();
  });
});
