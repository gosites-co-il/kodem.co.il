import type {
  BusinessAsset,
  BusinessAssetType,
  BusinessCandidate,
  BusinessSearchFailure,
  BusinessSearchState,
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
  log: Pick<BusinessSearchLogRepository, 'record' | 'countByIpSince' | 'findCached'>;
  checkWebsite: (url: string) => Promise<boolean>;
  setup: SetupStore;
  emit: (event: {
    type: string;
    workspaceId: WorkspaceId;
    payload: Record<string, unknown>;
  }) => Promise<void>;
  discover: (workspaceId: WorkspaceId, url: string) => Promise<unknown>;
  /** UsageService.assertAndTrack for ai_requests. */
  meter: (workspaceId: WorkspaceId) => Promise<void>;
  now?: () => Date;
}

const OVERALL_TIMEOUT_MS = 30_000;
const PROVIDER_TIMEOUT_MS = 25_000;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const MAX_PER_IP_HOUR = 5;
const MAX_PER_IP_DAY = 20;
const MAX_PER_WORKSPACE = 3;

const PRIMARY_ORDER: readonly BusinessAssetType[] = [
  'website', 'google_business', 'instagram', 'facebook', 'tiktok',
];

const SOCIAL_TYPES: readonly SetupSocialChannel[] = [
  'facebook', 'instagram', 'tiktok', 'google_business', 'linkedin', 'twitter',
];

class SearchTimeoutError extends Error {}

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

  async assertAllowed(input: { workspaceId: WorkspaceId; ipHash: string }): Promise<void> {
    const now = this.now();
    const [hour, day, setup] = await Promise.all([
      this.deps.log.countByIpSince(input.ipHash, new Date(now.getTime() - HOUR_MS)),
      this.deps.log.countByIpSince(input.ipHash, new Date(now.getTime() - DAY_MS)),
      this.deps.setup.load(input.workspaceId),
    ]);
    if (
      hour >= MAX_PER_IP_HOUR ||
      day >= MAX_PER_IP_DAY ||
      (setup.businessSearch?.attempts ?? 0) >= MAX_PER_WORKSPACE
    ) {
      throw new BusinessSearchRateLimitedError();
    }
  }

  async start(
    workspaceId: WorkspaceId,
    input: { query: string; hint?: string; ipHash: string },
  ): Promise<void> {
    await this.assertAllowed({ workspaceId, ipHash: input.ipHash });

    const setup = await this.deps.setup.load(workspaceId);
    const startedAt = this.now().toISOString();
    const state: BusinessSearchState = {
      status: 'running',
      query: input.query,
      ...(input.hint ? { hint: input.hint } : {}),
      candidates: [],
      attempts: (setup.businessSearch?.attempts ?? 0) + 1,
      startedAt,
    };
    await this.deps.setup.save(workspaceId, { ...setup, businessSearch: state });

    const run = this.run(workspaceId, input, startedAt).catch(() => undefined);
    this.runs.add(run);
    void run.finally(() => this.runs.delete(run));
  }

  async select(workspaceId: WorkspaceId, candidateId: string): Promise<void> {
    const setup = await this.deps.setup.load(workspaceId);
    const search = setup.businessSearch;
    const candidate = search?.candidates.find((c) => c.id === candidateId);
    if (!search || !candidate) throw new BusinessCandidateNotFoundError(candidateId);

    const business = this.mergeBusiness(setup.business, candidate);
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

    const primary = primaryAsset(candidate);
    if (primary) {
      try {
        await this.deps.discover(workspaceId, primary.url);
      } catch {
        // Discovery tracks its own status; selection must not fail because of it.
      }
    }
  }

  private mergeBusiness(
    existing: SetupBusinessData | undefined,
    candidate: BusinessCandidate,
  ): SetupBusinessData {
    const business: SetupBusinessData = { ...existing, name: candidate.name };
    if (candidate.address) business.address = candidate.address;
    const socials: Partial<Record<SetupSocialChannel, string>> = { ...existing?.socials };
    const extras: BusinessAsset[] = [...(existing?.extraAssets ?? [])];
    let touchedSocials = false;
    for (const asset of candidate.assets) {
      if (asset.confidence === 'low') continue;
      if (asset.confidence === 'high' && asset.type === 'website') {
        business.websiteUrl = asset.url;
        continue;
      }
      const channel = socialChannel(asset.type);
      if (asset.confidence === 'high' && channel) {
        socials[channel] = asset.url;
        touchedSocials = true;
        continue;
      }
      if (!extras.some((e) => e.type === asset.type && e.url === asset.url)) extras.push(asset);
    }
    if (touchedSocials) business.socials = socials;
    if (extras.length > 0) business.extraAssets = extras;
    return business;
  }

  private now(): Date {
    return this.deps.now ? this.deps.now() : new Date();
  }

  private async run(
    workspaceId: WorkspaceId,
    input: { query: string; hint?: string; ipHash: string },
    startedAt: string,
  ): Promise<void> {
    const began = Date.now();
    const key = queryKey(input.query, input.hint);
    let candidates: BusinessCandidate[] = [];
    let failure: BusinessSearchFailure | undefined;
    let cached = false;

    try {
      if (!this.deps.provider) {
        failure = 'not_configured';
      } else {
        const hit = await this.deps.log.findCached(
          key,
          new Date(this.now().getTime() - CACHE_TTL_MS),
        );
        if (hit) {
          candidates = hit;
          cached = true;
        } else {
          candidates = await this.withDeadline(this.searchOnce(this.deps.provider, workspaceId, input));
        }
      }
    } catch (error) {
      failure =
        error instanceof SearchTimeoutError ||
        (error instanceof WebSearchProviderError && error.kind === 'timeout')
          ? 'timeout'
          : 'provider_error';
    }

    if (failure !== 'not_configured') {
      try {
        await this.deps.log.record({
          workspaceId,
          ipHash: input.ipHash,
          queryKey: key,
          status: failure ? 'failed' : 'done',
          // A cache hit is logged for rate limiting only, so it never extends the cache.
          ...(failure || cached ? {} : { candidates }),
        });
      } catch {
        // Logging is best-effort.
      }
    }

    const durationMs = Date.now() - began;
    let saved = false;
    try {
      const current = await this.deps.setup.load(workspaceId);
      const search = current.businessSearch;
      if (search && search.startedAt === startedAt) {
        const next: BusinessSearchState = {
          ...search,
          status: failure ? 'failed' : 'done',
          candidates: failure ? [] : candidates,
          finishedAt: this.now().toISOString(),
        };
        if (failure) next.failure = failure;
        else delete next.failure;
        await this.deps.setup.save(workspaceId, { ...current, businessSearch: next });
        saved = true;
      }
    } catch {
      return;
    }
    if (!saved) return;

    try {
      await this.deps.emit({
        type: EVENT_TYPES.SETUP_BUSINESS_SEARCH_COMPLETED,
        workspaceId,
        payload: {
          count: failure ? 0 : candidates.length,
          provider: this.deps.provider?.name ?? null,
          durationMs,
          cached,
          ...(failure ? { failure } : {}),
        },
      });
    } catch {
      // Event emission failure must not surface as an unhandled rejection.
    }
  }

  private searchOnce(
    provider: WebSearchProvider,
    workspaceId: WorkspaceId,
    input: { query: string; hint?: string },
  ): () => Promise<BusinessCandidate[]> {
    return async () => {
      await this.deps.meter(workspaceId);
      const prompt = businessSearchPrompt({ businessName: input.query, hint: input.hint });
      const request = { ...prompt, timeoutMs: PROVIDER_TIMEOUT_MS };
      let result: WebSearchResult = await provider.search(request);
      let raw = parseCandidates(result.text);
      if (raw.length === 0) {
        result = await provider.search(request);
        raw = parseCandidates(result.text);
      }
      return validateCandidates(raw, { checkWebsite: this.deps.checkWebsite });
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
