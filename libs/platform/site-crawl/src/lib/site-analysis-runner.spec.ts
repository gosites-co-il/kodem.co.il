import type { SiteAnalysisStatus, WorkspaceId } from '@kodem/contracts';
import type { AnalysisJob } from '@kodem/database';
import { SiteAnalysisRunner } from './site-analysis-runner';

const job: AnalysisJob = { crawlId: 'a', workspaceId: 'ws' as WorkspaceId, sourceId: 's', attempt: 1, pages: [] };
const signal = new AbortController().signal;

function setup(analyze: () => Promise<SiteAnalysisStatus | null>, jobs = [job]) {
  const waiting = [...jobs];
  const finished: string[] = [];
  const renewAnalysis = jest.fn(async () => undefined);
  const claimAnalysis = jest.fn(async () => waiting.shift() ?? null);
  const runner = new SiteAnalysisRunner({
    repo: {
      claimAnalysis,
      renewAnalysis,
      finishAnalysis: async (done, status) => {
        finished.push(`${done.crawlId}:${status}`);
      },
    },
    analysis: { analyze },
  });
  return { runner, finished, renewAnalysis, claimAnalysis };
}

describe('SiteAnalysisRunner', () => {
  afterEach(() => jest.useRealTimers());

  it('analyzes a waiting crawl and says when there is none', async () => {
    const t = setup(async () => 'partial');
    expect(await t.runner.step(signal)).toBe(true);
    expect(t.finished).toEqual(['a:partial']);
    expect(await t.runner.step(signal)).toBe(false);
  });

  it('leaves an analysis that a shutdown cut to another instance, and takes no new one', async () => {
    const t = setup(async () => null);
    expect(await t.runner.step(signal)).toBe(true);
    expect(t.finished).toEqual([]);
    expect(await t.runner.step(AbortSignal.abort())).toBe(false);
    expect(t.claimAnalysis).toHaveBeenCalledTimes(1);
  });

  it('keeps its claim during a long analysis, and stops after an error', async () => {
    jest.useFakeTimers();
    let fail: (error: Error) => void = () => undefined;
    const t = setup(() => new Promise((_, reject) => (fail = reject)));
    const step = expect(t.runner.step(signal)).rejects.toThrow('database is away');
    await jest.advanceTimersByTimeAsync(61_000);
    expect(t.renewAnalysis).toHaveBeenCalledTimes(2);
    fail(new Error('database is away'));
    await step;
    await jest.advanceTimersByTimeAsync(61_000);
    expect(t.renewAnalysis).toHaveBeenCalledTimes(2);
    expect(t.finished).toEqual([]);
  });
});
