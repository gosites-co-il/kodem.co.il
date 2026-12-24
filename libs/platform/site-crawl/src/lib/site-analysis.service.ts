import { setTimeout as wait } from 'node:timers/promises';
import {
  emptyBusinessKnowledge,
  isStubLLM,
  siteCrawlPlan,
  type AnalysisPage,
  type BusinessKnowledge,
  type BusinessProfile,
  type KnowledgeValue,
  type LLMProvider,
  type SiteAnalysisStatus,
  type WorkspaceId,
} from '@kodem/contracts';
import { BusinessProfileRepository, SiteCrawlRepository, type AnalysisJob } from '@kodem/database';
import { buildKnowledgeDraft, readPageKnowledge } from '@kodem/engines/business-intelligence';
import { extractFactsFromJsonLd } from '@kodem/engines/discovery';
import { batchPages, businessPagesFirst } from '@kodem/engines/site-crawl';
import { defaultLLMProvider, withUsageMeter } from '@kodem/platform/ai';
import { EntitlementsService, UsageLimitExceededError } from '@kodem/platform/subscription';
import { UsageService } from '@kodem/platform/usage';
import { KNOWLEDGE_LISTS, KNOWLEDGE_SINGLES, mergeKnowledge, readProvenance } from '@kodem/workspace/bkm';

const BATCH_CHARS = 24_000;
/** Pages read from the database at once. */
const LOAD_SIZE = 50;
/** No new AI call starts after this. */
const MAX_ANALYSIS_MS = 15 * 60_000;
/** Unchanged pages are not analyzed again, so a passing failure must not lose them. */
const RETRY_WAITS_MS = [3_000, 20_000];
const SAVE_ATTEMPTS = 5;
/** A list the owner can still review. */
const MAX_ITEMS = 100;

export interface SiteAnalysisDeps {
  repo?: Pick<SiteCrawlRepository, 'analysisPages'>;
  profiles?: Pick<BusinessProfileRepository, 'findByWorkspace' | 'updateIfUnchanged'>;
  llm?: LLMProvider;
  retryWaitsMs?: number[];
  entitlements?: { resolve(workspaceId: WorkspaceId): Promise<{ planId: string }> };
  usage?: {
    assertAndTrack(input: {
      workspaceId: WorkspaceId;
      metric: 'ai_requests';
      metadata: Record<string, unknown>;
    }): Promise<unknown>;
  };
}

interface Findings {
  knowledge: BusinessKnowledge;
  services: string[];
  /** Pages whose earlier suggestions these findings replace, by the way they were read. */
  read: { schema_org: Set<string>; website: Set<string> };
}

/** Turns crawled pages into business facts that wait for the owner's approval. */
export class SiteAnalysisService {
  private readonly deps: Required<SiteAnalysisDeps>;

  constructor(deps: SiteAnalysisDeps = {}) {
    this.deps = {
      repo: deps.repo ?? new SiteCrawlRepository(),
      profiles: deps.profiles ?? new BusinessProfileRepository(),
      llm: deps.llm ?? defaultLLMProvider,
      retryWaitsMs: deps.retryWaitsMs ?? RETRY_WAITS_MS,
      entitlements: deps.entitlements ?? new EntitlementsService(),
      usage: deps.usage ?? new UsageService(),
    };
  }

  /** Null when a shutdown cut it: another instance starts it again. */
  async analyze(job: AnalysisJob, shutdown: AbortSignal): Promise<SiteAnalysisStatus | null> {
    const { workspaceId } = job;
    const deadline = Date.now() + MAX_ANALYSIS_MS;
    if (!(await this.deps.profiles.findByWorkspace(workspaceId))) return 'failed';
    const { planId } = await this.deps.entitlements.resolve(workspaceId);
    const maxBatches = siteCrawlPlan(planId).aiCalls;

    const found: Findings = {
      knowledge: emptyBusinessKnowledge(),
      services: [],
      read: { schema_org: new Set(), website: new Set() },
    };
    // Earlier pages describe the business better, so on a tie they win.
    const add = (fresh: BusinessKnowledge) => {
      found.knowledge = mergeKnowledge(fresh, found.knowledge);
    };

    const texts: AnalysisPage[] = [];
    let chars = 0;
    let unread = 0;
    const ids = businessPagesFirst(job.pages).map((page) => page.id);
    for (let start = 0; start < ids.length; start += LOAD_SIZE) {
      if (shutdown.aborted) return null;
      for (const page of businessPagesFirst(await this.deps.repo.analysisPages(workspaceId, ids.slice(start, start + LOAD_SIZE)))) {
        if (page.structuredData.length) add(schemaKnowledge(page));
        found.read.schema_org.add(page.url);
        if (chars < maxBatches * BATCH_CHARS) texts.push({ ...page, structuredData: [] });
        else unread += 1;
        chars += Math.min(page.text.length, BATCH_CHARS);
      }
    }

    const { batches, skipped } = batchPages(texts, { maxBatches, maxChars: BATCH_CHARS });
    unread += skipped;
    const llm = withUsageMeter(withRetries(this.deps.llm, this.deps.retryWaitsMs, shutdown), async () => {
      await this.deps.usage.assertAndTrack({
        workspaceId,
        metric: 'ai_requests',
        metadata: { feature: 'site_crawl' },
      });
    });
    let limited = isStubLLM(llm);
    for (const batch of batches) {
      if (shutdown.aborted) return null;
      if (limited || Date.now() > deadline) {
        unread += batch.length;
        continue;
      }
      try {
        // react-doctor-disable-next-line react-doctor/async-await-in-loop -- each batch first checks the deadline, shutdown and the AI limit
        const facts = await readPageKnowledge(batch, llm);
        if (!facts) {
          unread += batch.length;
          logUnread(job, batch, 'unusable reply');
          continue;
        }
        add(facts.knowledge);
        found.services.push(...facts.services);
        if (!facts.complete) {
          // What these pages suggested before may be in the part that is missing, so it stays.
          unread += batch.length;
          logUnread(job, batch, 'the reply was cut');
          continue;
        }
        for (const page of batch) found.read.website.add(page.url);
      } catch (error) {
        if (shutdown.aborted) return null;
        if (error instanceof UsageLimitExceededError) limited = true;
        unread += batch.length;
        logUnread(job, batch, error instanceof Error ? error.message : String(error));
      }
    }

    const nothing = isEmpty(found);
    if (nothing && unread > 0 && found.read.website.size === 0) return limited ? 'partial' : 'failed';
    if (!(await this.save(workspaceId, found))) return 'failed';
    return unread > 0 ? 'partial' : 'done';
  }

  /** Saves over the profile as it is now, so that an edit made meanwhile stays. */
  private async save(workspaceId: WorkspaceId, found: Findings): Promise<boolean> {
    for (let attempt = 0; attempt < SAVE_ATTEMPTS; attempt += 1) {
      const current = await this.deps.profiles.findByWorkspace(workspaceId);
      if (!current) return false;
      const next = { ...applyFindings(current, found), version: current.version + 1 };
      if (await this.deps.profiles.updateIfUnchanged(next, current.updatedAt)) return true;
    }
    return false;
  }
}

/** Under the meter, so that a repeated call is counted once. */
function withRetries(llm: LLMProvider, waitsMs: number[], shutdown: AbortSignal): LLMProvider {
  return {
    name: llm.name,
    async complete(messages, options) {
      for (const waitMs of waitsMs) {
        try {
          return await llm.complete(messages, options);
        } catch {
          await wait(waitMs, undefined, { signal: shutdown });
        }
      }
      return llm.complete(messages, options);
    },
  };
}

function logUnread(job: AnalysisJob, batch: AnalysisPage[], reason: string): void {
  console.warn('[site-analysis] pages were not read', { crawlId: job.crawlId, pages: batch.length, reason });
}

function schemaKnowledge(page: AnalysisPage): BusinessKnowledge {
  const draft = buildKnowledgeDraft(extractFactsFromJsonLd(page.structuredData, page.url, 'WEBSITE'), null);
  return mapItems(draft, (item) => ({ ...item, verified: false, sourceUrl: page.url }));
}

function applyFindings(profile: BusinessProfile, found: Findings): BusinessProfile {
  const stored = profile.knowledge ?? emptyBusinessKnowledge();
  // What these pages suggested before gives way to what they say now.
  const base = mapItems(stored, (item) => {
    const read = item.source === 'website' || item.source === 'schema_org' ? found.read[item.source] : undefined;
    return !item.verified && item.sourceUrl && read?.has(item.sourceUrl) ? null : item;
  });
  // The same policy is worded differently each time, so an approved one is matched by its kind.
  const approvedKinds = new Set(base.policies.filter((item) => item.verified).map((item) => item.value.kind));
  approvedKinds.delete('other');
  const incoming = {
    ...found.knowledge,
    policies: found.knowledge.policies.filter((item) => !approvedKinds.has(item.value.kind)),
  };
  const merged = mergeKnowledge(base, incoming);
  for (const list of KNOWLEDGE_LISTS) {
    // What was there comes first in a merged list, and is never cut.
    merged[list].splice(Math.max(MAX_ITEMS, base[list].length));
  }

  const approvedServices = readProvenance(profile).fields.services?.source === 'USER';
  const services = approvedServices
    ? profile.services
    : [...new Set([...profile.services, ...found.services])].slice(0, Math.max(MAX_ITEMS, profile.services.length));
  return { ...profile, knowledge: merged, services };
}

function isEmpty({ knowledge, services }: Findings): boolean {
  return (
    services.length === 0 &&
    KNOWLEDGE_LISTS.every((list) => knowledge[list].length === 0) &&
    KNOWLEDGE_SINGLES.every((key) => !knowledge[key])
  );
}

/** Changes each fact, or drops it for null. */
function mapItems(
  knowledge: BusinessKnowledge,
  change: <T>(item: KnowledgeValue<T>) => KnowledgeValue<T> | null,
): BusinessKnowledge {
  const list = <T>(items: KnowledgeValue<T>[]) => items.map(change).filter((item): item is KnowledgeValue<T> => item !== null);
  const next: BusinessKnowledge = {
    ...knowledge,
    serviceAreas: list(knowledge.serviceAreas),
    pricing: list(knowledge.pricing),
    faqs: list(knowledge.faqs),
    policies: list(knowledge.policies),
    advantages: list(knowledge.advantages),
    paymentMethods: list(knowledge.paymentMethods),
  };
  for (const key of KNOWLEDGE_SINGLES) {
    const item = knowledge[key] as KnowledgeValue<unknown> | undefined;
    const changed = item && change(item);
    if (changed) Object.assign(next, { [key]: changed });
    else delete next[key];
  }
  return next;
}
