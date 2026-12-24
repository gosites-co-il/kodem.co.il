import {
  emptyBusinessKnowledge, type AnalysisPage, type BusinessKnowledge, type BusinessProfile, type LLMProvider, type WorkspaceId,
} from '@kodem/contracts';
import type { AnalysisJob } from '@kodem/database';
import { UsageLimitExceededError } from '@kodem/platform/subscription';
import { SiteAnalysisService } from './site-analysis.service';

const HOME = 'https://site.co.il/';
const page = (path: string, extra: Partial<AnalysisPage> = {}): AnalysisPage => ({
  url: HOME + path, title: path, text: `דף ${path}`, structuredData: [], ...extra,
});
const faqPage = page('faq', {
  structuredData: [{
    '@type': 'FAQPage',
    mainEntity: [{ '@type': 'Question', name: 'יש חניה?', acceptedAnswer: { '@type': 'Answer', text: 'כן, חינם' } }],
  }],
});
const fact = <T,>(value: T, extra: object = {}) => ({ value, source: 'website' as const, confidence: 0.7, verified: false, ...extra });
const readAt = new Date('2026-12-24T10:00:00Z');

function setup(options: {
  pages: AnalysisPage[]; planId?: string; stub?: boolean; allowed?: number; profile?: Partial<BusinessProfile> | null;
  /** What the owner saves while the pages are read. */
  editedMeanwhile?: Partial<BusinessProfile>;
  reply?: (urls: string[]) => unknown;
}) {
  let stored = options.profile === null ? null : ({
    workspaceId: 'ws', name: 'עסק', services: [], products: [], phones: [], emails: [], addresses: [], verifiedFields: [],
    knowledge: emptyBusinessKnowledge(), version: 1, updatedAt: readAt, ...options.profile,
  } as unknown as BusinessProfile);
  let calls = 0;
  let edited = !options.editedMeanwhile;
  const tracked: unknown[] = [];
  const llm: LLMProvider = {
    name: options.stub ? 'stub' : 'test',
    complete: async (messages) => {
      const titles = (JSON.parse(messages[1].content) as { title: string }[]).map((item) => item.title);
      const reply = options.reply?.(titles);
      if (typeof reply === 'string') return reply;
      return JSON.stringify(reply ?? { faqs: titles.map((title, i) => ({ question: title, answer: 'כן', page: i + 1 })) });
    },
  };
  const service = new SiteAnalysisService({
    retryWaitsMs: [0, 0],
    llm,
    repo: {
      analysisPages: async (_ws: WorkspaceId, ids: string[]) => options.pages.filter((item) => ids.includes(item.url)),
    },
    profiles: {
      findByWorkspace: async () => stored,
      updateIfUnchanged: async (next, at) => {
        if (!edited && stored) {
          edited = true;
          stored = { ...stored, ...options.editedMeanwhile, updatedAt: new Date(at.getTime() + 1000) };
        }
        if (stored?.updatedAt.getTime() !== at.getTime()) return false;
        stored = { ...next, updatedAt: new Date(at.getTime() + 2000) };
        return true;
      },
    },
    entitlements: { resolve: async () => ({ planId: options.planId ?? 'growth' }) },
    usage: {
      assertAndTrack: async (input) => {
        if (options.allowed !== undefined && calls >= options.allowed) throw new UsageLimitExceededError('ai_requests', 1, 1);
        calls += 1;
        tracked.push(input);
      },
    },
  });
  const job: AnalysisJob = {
    crawlId: 'c', workspaceId: 'ws' as WorkspaceId, sourceId: 's', attempt: 1, pages: options.pages.map(({ url }) => ({ id: url, url })),
  };
  return {
    analyze: (signal = new AbortController().signal) => service.analyze(job, signal),
    profile: () => stored,
    knowledge: () => stored?.knowledge as BusinessKnowledge,
    calls: () => calls,
    tracked,
  };
}
const questions = (knowledge: BusinessKnowledge) => knowledge.faqs.map((item) => item.value.question);
const long = (path: string) => page(path, { text: 'א'.repeat(20_000) });

describe('SiteAnalysisService', () => {
  it('suggests what the pages say, and counts each AI call', async () => {
    const t = setup({ pages: [page('about'), faqPage] });
    expect(await t.analyze()).toBe('done');
    expect(questions(t.knowledge()).sort()).toEqual(['about', 'faq', 'יש חניה?']);
    expect(t.knowledge().faqs.every((item) => !item.verified && item.sourceUrl)).toBe(true);
    expect(t.profile()?.version).toBe(2);
    expect(t.tracked).toEqual([{ workspaceId: 'ws', metric: 'ai_requests', metadata: { feature: 'site_crawl' } }]);
  });

  it('saves Schema.org facts when no AI is configured', async () => {
    const t = setup({ pages: [faqPage], stub: true });
    expect(await t.analyze()).toBe('partial');
    expect(t.knowledge().faqs).toEqual([
      expect.objectContaining({ value: { question: 'יש חניה?', answer: 'כן, חינם' }, source: 'schema_org', verified: false, sourceUrl: `${HOME}faq` }),
    ]);
  });

  it('keeps what it found when the AI limit is reached', async () => {
    const t = setup({ pages: [long('about'), long('contact')], allowed: 1 });
    expect(await t.analyze()).toBe('partial');
    expect(questions(t.knowledge())).toEqual(['about']);
  });

  it('makes only the calls the plan allows for one crawl', async () => {
    const t = setup({ pages: [long('about'), long('contact')], planId: 'free' });
    expect(await t.analyze()).toBe('partial');
    expect(t.calls()).toBe(1);
  });

  it('leaves what the owner approved or removed as it is', async () => {
    const t = setup({
      pages: [page('about')],
      profile: {
        knowledge: {
          ...emptyBusinessKnowledge(),
          faqs: [fact({ question: 'חניה', answer: 'אין' }, { source: 'user', verified: true })],
          policies: [fact({ kind: 'cancellation', text: 'בלי ביטולים' }, { source: 'user', verified: true })],
          removed: ['faqs:משלוחים'],
        },
      },
      reply: () => ({
        faqs: [{ question: 'חניה', answer: 'יש', page: 1 }, { question: 'משלוחים', answer: 'כן', page: 1 }],
        policies: [{ kind: 'cancellation', text: 'ביטול עד 24 שעות', page: 1 }],
      }),
    });
    expect(await t.analyze()).toBe('done');
    expect(t.knowledge().faqs).toHaveLength(1);
    expect(t.knowledge().faqs[0].value.answer).toBe('אין');
    expect(t.knowledge().policies).toHaveLength(1);
  });

  it('replaces what the same page suggested before', async () => {
    const t = setup({
      pages: [page('about')],
      profile: {
        knowledge: {
          ...emptyBusinessKnowledge(),
          policies: [
            fact({ kind: 'returns', text: 'החזרה תוך 14 ימים' }, { sourceUrl: `${HOME}about` }),
            fact({ kind: 'shipping', text: 'משלוח חינם' }, { sourceUrl: `${HOME}other` }),
          ],
        },
      },
      reply: () => ({ policies: [{ kind: 'returns', text: 'החזרה תוך 30 ימים', page: 1 }] }),
    });
    await t.analyze();
    expect(t.knowledge().policies.map((item) => item.value.text).sort()).toEqual(['החזרה תוך 30 ימים', 'משלוח חינם']);
  });

  it('adds services until the owner approves the list', async () => {
    const reply = () => ({ services: ['תספורת', 'צבע'] });
    const open = setup({ pages: [page('services')], profile: { services: ['צבע'] }, reply });
    await open.analyze();
    expect(open.profile()?.services).toEqual(['צבע', 'תספורת']);
    const approved = setup({
      pages: [page('services')], reply,
      profile: { services: ['צבע'], sourceData: { fieldProvenance: { fields: { services: { source: 'USER', verified: true } } } } },
    });
    await approved.analyze();
    expect(approved.profile()?.services).toEqual(['צבע']);
  });

  it('does not overwrite an edit made during the analysis', async () => {
    const t = setup({ pages: [page('about')], editedMeanwhile: { name: 'שם חדש' } });
    expect(await t.analyze()).toBe('done');
    expect(t.profile()?.name).toBe('שם חדש');
    expect(questions(t.knowledge())).toEqual(['about']);
  });

  it('fails quietly without a profile, before any AI call', async () => {
    const t = setup({ pages: [page('about')], profile: null });
    expect(await t.analyze()).toBe('failed');
    expect(t.calls()).toBe(0);
  });

  it('fails when no page could be understood', async () => {
    const t = setup({ pages: [page('about')], reply: () => [] });
    expect(await t.analyze()).toBe('failed');
    expect(t.profile()?.version).toBe(1);
  });

  it('keeps the facts of a reply that was cut in the middle, and says that some are missing', async () => {
    const t = setup({
      pages: [page('faq')],
      profile: { knowledge: { ...emptyBusinessKnowledge(), faqs: [fact({ question: 'ישן', answer: 'כן' }, { sourceUrl: `${HOME}faq` })] } },
      reply: () => '{"faqs":[{"question":"חדש","answer":"כן","page":1},{"question":"חת',
    });
    expect(await t.analyze()).toBe('partial');
    expect(questions(t.knowledge()).sort()).toEqual(['חדש', 'ישן']);
  });

  it('tries again after a passing AI failure, and counts the call once', async () => {
    let failures = 2;
    const t = setup({
      pages: [page('about')],
      reply: () => { if (failures-- > 0) throw new Error('503'); return { services: ['תספורת'] }; },
    });
    expect(await t.analyze()).toBe('done');
    expect(t.profile()?.services).toEqual(['תספורת']);
    expect(t.calls()).toBe(1);
  });

  it('leaves the work to another instance when a shutdown cuts the wait', async () => {
    const shutdown = new AbortController();
    const t = setup({ pages: [page('about')], reply: () => { shutdown.abort(); throw new Error('503'); } });
    expect(await t.analyze(shutdown.signal)).toBeNull();
  });

  it('logs why an AI call failed, so that an operator can tell', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const broken = setup({ pages: [page('about')], reply: () => { throw new Error('429 quota'); } });
    expect(await broken.analyze()).toBe('failed');
    expect(warn).toHaveBeenCalledWith('[site-analysis] pages were not read', { crawlId: 'c', pages: 1, reason: '429 quota' });

    await setup({ pages: [page('about')], reply: () => [] }).analyze();
    expect(warn).toHaveBeenLastCalledWith('[site-analysis] pages were not read', { crawlId: 'c', pages: 1, reason: 'unusable reply' });
    warn.mockRestore();
  });

  it('leaves the work to another instance on shutdown', async () => {
    const t = setup({ pages: [page('about')] });
    expect(await t.analyze(AbortSignal.abort())).toBeNull();
    expect(t.calls()).toBe(0);
  });
});
