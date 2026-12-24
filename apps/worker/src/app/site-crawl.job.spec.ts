import { SiteCrawlJob } from './site-crawl.job';

const step = jest.fn<Promise<boolean>, [AbortSignal]>();
jest.mock('@kodem/platform/site-crawl', () => ({
  SiteCrawlRunner: class {
    step = step;
  },
}));

describe('SiteCrawlJob', () => {
  it('finds new work while one scanner is held up by a slow site', async () => {
    jest.useFakeTimers();
    step.mockResolvedValue(false).mockImplementationOnce(
      (shutdown) => new Promise((resolve) => shutdown.addEventListener('abort', () => resolve(true))),
    );
    const job = new SiteCrawlJob();
    job.onModuleInit();
    await jest.advanceTimersByTimeAsync(100);
    const before = step.mock.calls.length;
    await jest.advanceTimersByTimeAsync(10_000);
    expect(step.mock.calls.length).toBeGreaterThan(before);
    await job.beforeApplicationShutdown();
    jest.useRealTimers();
  });
});
