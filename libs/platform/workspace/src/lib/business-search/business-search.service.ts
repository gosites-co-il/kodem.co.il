import type {
  BusinessAsset,
  BusinessAssetType,
  BusinessCandidate,
  BusinessSearchFailure,
  BusinessSearchState,
  EventType,
  SetupBusinessData,
  SetupSocialChannel,
  WebSearchProvider,
  WebSearchResult,
  WorkspaceId,
  WorkspaceSetupData,
} from '@kodem/contracts';
import type { BusinessSearchLogRepository } from '@kodem/database';
import { EVENT_TYPES } from '@kodem/events';
import { businessSearchPrompt, WebSearchProviderError } from '@kodem/platform/ai';
import { parseCandidates, validateCandidates } from './candidate-validation';
import {
  BusinessCandidateNotFoundError,
  BusinessSearchRateLimitedError,
} from './errors';

export * from './errors';

export interface SetupStore {
  load(id: WorkspaceId): Promise<WorkspaceSetupData>;
  save(id: WorkspaceId, setup: WorkspaceSetupData): Promise<void>;
}

export interface BusinessSearchDeps {
  provider: WebSearchProvider | null;
  log: Pick<
    BusinessSearchLogRepository,
    'reserve' | 'complete' | 'countByIpSince' | 'findCached' | 'attachWorkspace'
  >;
  checkWebsite: (url: string) => Promise<boolean>;
  setup: SetupStore;
  emit: (event: {
    type: EventType;
    workspaceId: WorkspaceId;
    payload: Record<string, unknown>;
  }) => Promise<void>;
  discover: (workspaceId: WorkspaceId, url: string) => Promise<unknown>;
  /** UsageService.assertAndTrack for ai_requests. */
  meter: (workspaceId: WorkspaceId) => Promise<void>;
  now?: () => Date;
  /** Diagnostics sink for swallowed background errors. Defaults to console.warn. */
  warn?: (message: string, error: unknown) => void;
}

const OVERALL_TIMEOUT_MS = 30_000;
const PROVIDER_TIMEOUT_MS = 25_000;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const MAX_PER_IP_HOUR = 5;
const MAX_PER_IP_DAY = 20;
const MAX_PER_WORKSPACE = 3;
const STALE_RUNNING_MS = 35_000;

const PRIMARY_ORDER: readonly BusinessAssetType[] = [
  'website', 'google_business', 'instagram', 'facebook', 'tiktok',
];

const SOCIAL_TYPES: readonly SetupSocialChannel[] = [
  'facebook', 'instagram', 'tiktok', 'google_business', 'linkedin', 'twitter',
];

class SearchTimeoutError extends Error {}

/** A 'running' search older than the overall budget can never finish: report it as timed out. */
export function normalizeSearchState(
  state: BusinessSearchState | undefined,
  now: Date,
): BusinessSearchState | undefined {
  if (!state || state.status !== 'running') return state;
  if (now.getTime() - new Date(state.startedAt).getTime() <= STALE_RUNNING_MS) return state;
  return { ...state, status: 'failed', failure: 'timeout', finishedAt: now.toISOString() };
}

export function queryKey(query: string, hint?: string): string {
  const norm = (value: string): string =>
    value
      .normalize('NFKC')
      .toLowerCase()
      .replace(/["'`\u201c\u201d\u2018\u2019\u05f3\u05f4]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  return `${norm(query)}|${norm(hint ?? '')}`;
}

/** The most useful high-confidence asset to start discovery from. */
export function primaryAsset(candidate: BusinessCandidate): BusinessAsset | null {
  for (const type of PRIMARY_ORDER) {
    const found = candidate.assets.find((a) => a.type === type && a.confidence === 'high');
    if (found) return found;
  }
  return null;
}

function socialChannel(type: BusinessAssetType): SetupSocialChannel | null {
  return SOCIAL_TYPES.find((channel) => channel === type) ?? null;
}

export class BusinessSearchService {
  private readonly runs = new Set<Promise<void>>();

  constructor(private readonly deps: BusinessSearchDeps) {}

  isEnabled(): boolean {
    return this.deps.provider !== null;
  }

  /** Resolves when all background searches started so far have settled. */
  async whenIdle(): Promise<void> {
    while (this.runs.size > 0) {
      await Promise.all([...this.runs]);
    }
  }

  /**
   * Takes a per-IP slot: reserve first, then count including our own row, so concurrent
   * requests cannot burst past the limit. Usable before a workspace exists.
   * Returns null (no reservation, no IP counting) when search is not configured.
   */
  async reserveIp(input: {
    ipHash: string;
    query: string;
    hint?: string;
    workspaceId: WorkspaceId | null;
  }): Promise<string | null> {
    if (!this.isEnabled()) return null;
    const id = await this.deps.log.reserve({
      workspaceId: input.workspaceId,
      ipHash: input.ipHash,
      queryKey: queryKey(input.query, input.hint),
    });
    const now = this.now();
    const [hour, day] = await Promise.all([
      this.deps.log.countByIpSince(input.ipHash, new Date(now.getTime() - HOUR_MS)),
      this.deps.log.countByIpSince(input.ipHash, new Date(now.getTime() - DAY_MS)),
    ]);
    if (hour > MAX_PER_IP_HOUR || day > MAX_PER_IP_DAY) {
      await this.failReservation(id);
      throw new BusinessSearchRateLimitedError();
    }
    return id;
  }

  /**
   * Starts a background search. Pass `reservationId` when the IP slot was already taken
   * (guest bootstrap reserves before provisioning) so it is not reserved twice.
   */
  async start(
    workspaceId: WorkspaceId,
    input: { query: string; hint?: string; ipHash: string; reservationId?: string },
  ): Promise<void> {
    const provider = this.deps.provider;
    const setup = await this.deps.setup.load(workspaceId);
    const previous = normalizeSearchState(setup.businessSearch, this.now());
    if (!provider) {
      await this.recordNotConfigured(workspaceId, setup, input, previous?.attempts ?? 0);
      return;
    }
    if ((previous?.attempts ?? 0) >= MAX_PER_WORKSPACE) {
      if (input.reservationId) await this.failReservation(input.reservationId);
      throw new BusinessSearchRateLimitedError();
    }

    let reservationId: string;
    if (input.reservationId) {
      reservationId = input.reservationId;
      await this.deps.log.attachWorkspace(reservationId, workspaceId);
    } else {
      const reserved = await this.reserveIp({ ...input, workspaceId });
      if (!reserved) throw new Error('business search reservation unavailable');
      reservationId = reserved;
    }

    const startedAt = this.now().toISOString();
    const state: BusinessSearchState = {
      status: 'running',
      query: input.query,
      ...(input.hint ? { hint: input.hint } : {}),
      candidates: [],
      attempts: (previous?.attempts ?? 0) + 1,
      startedAt,
    };
    await this.deps.setup.save(workspaceId, { ...setup, businessSearch: state });

    const run = this.run(provider, workspaceId, input, startedAt, reservationId).catch(
      () => undefined,
    );
    this.runs.add(run);
    void run.finally(() => this.runs.delete(run));
  }

  async select(workspaceId: WorkspaceId, candidateId: string): Promise<void> {
    const setup = await this.deps.setup.load(workspaceId);
    const search = normalizeSearchState(setup.businessSearch, this.now());
    const candidate = search?.candidates.find((c) => c.id === candidateId);
    if (!search || !candidate) throw new BusinessCandidateNotFoundError(candidateId);

    const previous = search.candidates.find((c) => c.id === search.selectedCandidateId);
    const business = this.mergeBusiness(setup.business, candidate, previous);
    await this.deps.setup.save(workspaceId, {
      ...setup,
      business,
      businessSearch: { ...search, selectedCandidateId: candidateId },
    });
    await this.deps.emit({
      type: EVENT_TYPES.SETUP_BUSINESS_CANDIDATE_SELECTED,
      workspaceId,
      payload: { candidateId, name: candidate.name },
    });

    // Fire-and-forget like early discovery: the client polls discovery status.
    const primary = primaryAsset(candidate);
    if (primary) {
      void this.deps
        .discover(workspaceId, primary.url)
        .catch((error: unknown) => this.warn('business candidate discovery failed', error));
    }
  }

  /** Search disabled: no reservation, no IP counting, no attempt counted. */
  private async recordNotConfigured(
    workspaceId: WorkspaceId,
    setup: WorkspaceSetupData,
    input: { query: string; hint?: string },
    attempts: number,
  ): Promise<void> {
    const now = this.now().toISOString();
    await this.deps.setup.save(workspaceId, {
      ...setup,
      businessSearch: {
        status: 'failed',
        failure: 'not_configured',
        query: input.query,
        ...(input.hint ? { hint: input.hint } : {}),
        candidates: [],
        attempts,
        startedAt: now,
        finishedAt: now,
      },
    });
    try {
      await this.deps.emit({
        type: EVENT_TYPES.SETUP_BUSINESS_SEARCH_COMPLETED,
        workspaceId,
        payload: { count: 0, provider: null, durationMs: 0, cached: false, failure: 'not_configured' },
      });
    } catch (error) {
      this.warn('business search event emit failed', error);
    }
  }

  private async failReservation(id: string): Promise<void> {
    try {
      await this.deps.log.complete(id, { status: 'failed' });
    } catch (error) {
      this.warn('business search log completion failed', error);
    }
  }

  private mergeBusiness(
    existing: SetupBusinessData | undefined,
    candidate: BusinessCandidate,
    previous: BusinessCandidate | undefined,
  ): SetupBusinessData {
    const business: SetupBusinessData = { ...existing, name: candidate.name };
    // Values that came from the previously selected candidate are not user input: drop them.
    if (previous?.address && business.address === previous.address) delete business.address;
    const previousSite = previous?.assets.find((a) => a.type === 'website')?.url;
    if (previousSite && business.websiteUrl === previousSite) delete business.websiteUrl;
    if (candidate.address) business.address = candidate.address;
    // Socials and extra assets always reflect the selected candidate only.
    const socials: Partial<Record<SetupSocialChannel, string>> = {};
    const extras: BusinessAsset[] = [];
    for (const asset of candidate.assets) {
      if (asset.confidence === 'low') continue;
      if (asset.confidence === 'high' && asset.type === 'website') {
        business.websiteUrl = asset.url;
        continue;
      }
      const channel = socialChannel(asset.type);
      if (asset.confidence === 'high' && channel) {
        socials[channel] = asset.url;
        continue;
      }
      if (!extras.some((e) => e.type === asset.type && e.url === asset.url)) extras.push(asset);
    }
    if (Object.keys(socials).length > 0) business.socials = socials;
    else delete business.socials;
    if (extras.length > 0) business.extraAssets = extras;
    else delete business.extraAssets;
    return business;
  }

  private now(): Date {
    return this.deps.now ? this.deps.now() : new Date();
  }

  private warn(message: string, error: unknown): void {
    (this.deps.warn ?? ((m, e) => console.warn(m, e)))(message, error);
  }

  private async run(
    provider: WebSearchProvider,
    workspaceId: WorkspaceId,
    input: { query: string; hint?: string; ipHash: string },
    startedAt: string,
    reservationId: string,
  ): Promise<void> {
    const began = Date.now();
    const key = queryKey(input.query, input.hint);
    let candidates: BusinessCandidate[] = [];
    let failure: BusinessSearchFailure | undefined;
    let cached = false;

    try {
      const hit = await this.deps.log.findCached(
        key,
        new Date(this.now().getTime() - CACHE_TTL_MS),
      );
      if (hit) {
        candidates = hit;
        cached = true;
      } else {
        candidates = await this.withDeadline(this.searchOnce(provider, workspaceId, input));
      }
    } catch (error) {
      this.warn('business search failed', error);
      failure =
        error instanceof SearchTimeoutError ||
        (error instanceof WebSearchProviderError && error.kind === 'timeout')
          ? 'timeout'
          : 'provider_error';
    }

    try {
      await this.deps.log.complete(reservationId, {
        status: failure ? 'failed' : 'done',
        // Cache hits and empty results are never cached.
        ...(failure || cached || candidates.length === 0 ? {} : { candidates }),
      });
    } catch (error) {
      this.warn('business search log completion failed', error);
    }

    const durationMs = Date.now() - began;
    const saved = await this.saveResult(workspaceId, startedAt, failure, failure ? [] : candidates);
    if (!saved) return;

    try {
      await this.deps.emit({
        type: EVENT_TYPES.SETUP_BUSINESS_SEARCH_COMPLETED,
        workspaceId,
        payload: {
          count: failure ? 0 : candidates.length,
          provider: provider.name,
          durationMs,
          cached,
          ...(failure ? { failure } : {}),
        },
      });
    } catch (error) {
      this.warn('business search event emit failed', error);
    }
  }

  /** Reloads setup and replaces only businessSearch; retries once. Returns false if dropped/failed. */
  private async saveResult(
    workspaceId: WorkspaceId,
    startedAt: string,
    failure: BusinessSearchFailure | undefined,
    candidates: BusinessCandidate[],
  ): Promise<boolean> {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const current = await this.deps.setup.load(workspaceId);
        const search = current.businessSearch;
        if (!search || search.startedAt !== startedAt) return false;
        const next: BusinessSearchState = {
          ...search,
          status: failure ? 'failed' : 'done',
          candidates,
          finishedAt: this.now().toISOString(),
        };
        if (failure) next.failure = failure;
        else delete next.failure;
        await this.deps.setup.save(workspaceId, { ...current, businessSearch: next });
        return true;
      } catch (error) {
        this.warn('business search result save failed', error);
      }
    }
    return false;
  }

  private searchOnce(
    provider: WebSearchProvider,
    workspaceId: WorkspaceId,
    input: { query: string; hint?: string },
  ): () => Promise<BusinessCandidate[]> {
    return async () => {
      await this.deps.meter(workspaceId);
      const prompt = businessSearchPrompt({ businessName: input.query, hint: input.hint });
      const query = input.hint ? `${input.query} ${input.hint}` : input.query;
      const request = { ...prompt, query, timeoutMs: PROVIDER_TIMEOUT_MS };
      let result: WebSearchResult = await provider.search(request);
      let raw = parseCandidates(result.text);
      // Retry only malformed output; a valid empty answer means "not found".
      if (raw === null) {
        result = await provider.search(request);
        raw = parseCandidates(result.text);
      }
      return validateCandidates(raw ?? [], { checkWebsite: this.deps.checkWebsite });
    };
  }

  /** Bounds the whole attempt (provider call, retry, validation) by one deadline. */
  private withDeadline(task: () => Promise<BusinessCandidate[]>): Promise<BusinessCandidate[]> {
    return new Promise<BusinessCandidate[]>((resolve, reject) => {
      const timer = setTimeout(() => reject(new SearchTimeoutError()), OVERALL_TIMEOUT_MS);
      task().then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        (error: unknown) => {
          clearTimeout(timer);
          reject(error);
        },
      );
    });
  }
}
