import { EventProcessorService } from './event-processor.service';
import { SiteCrawlJob } from './site-crawl.job';
import { runsJob } from './worker-jobs';

describe('WORKER_JOBS', () => {
  const previous = process.env['WORKER_JOBS'];
  afterEach(() => {
    if (previous === undefined) delete process.env['WORKER_JOBS'];
    else process.env['WORKER_JOBS'] = previous;
    jest.useRealTimers();
  });

  it('runs everything by default', () => {
    expect([runsJob('events', {}), runsJob('crawl', {})]).toEqual([true, true]);
  });

  it('runs only what it names, and refuses a name it does not know', () => {
    expect(runsJob('events', { WORKER_JOBS: 'crawl' })).toBe(false);
    expect(runsJob('crawl', { WORKER_JOBS: ' events , crawl ' })).toBe(true);
    expect(() => runsJob('crawl', { WORKER_JOBS: 'crawler' })).toThrow('crawler');
  });

  it('never claims an event on a crawler instance', async () => {
    jest.useFakeTimers();
    process.env['WORKER_JOBS'] = 'crawl';
    const processor = new EventProcessorService();
    const store = { requeueInterrupted: jest.fn(), findPending: jest.fn(), claim: jest.fn() };
    Object.assign(processor, { eventStore: store });
    processor.onModuleInit();
    await jest.advanceTimersByTimeAsync(10_000);
    expect(await processor.processPending()).toBe(0);
    expect(store.requeueInterrupted).not.toHaveBeenCalled();
    expect(store.findPending).not.toHaveBeenCalled();
  });
});

describe('SiteCrawlJob', () => {
  const start = (step: (signal: AbortSignal) => Promise<boolean>, scanners = 3) => {
    const job = new SiteCrawlJob();
    Object.assign(job, { runner: { step }, scanners, idleMs: 20 });
    job.onModuleInit();
    return job;
  };
  const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  afterEach(() => {
    jest.useRealTimers();
  });

  it('works in parallel while there is work, and polls mostly with one loop when idle', async () => {
    jest.useFakeTimers();
    let left = 30;
    let busy = 0;
    let most = 0;
    let idle = 0;
    const job = start(async () => {
      if (left === 0) {
        idle += 1;
        return false;
      }
      left -= 1;
      busy += 1;
      most = Math.max(most, busy);
      await wait(3);
      busy -= 1;
      return true;
    });
    await jest.advanceTimersByTimeAsync(200);
    expect(left).toBe(0);
    expect(most).toBe(3);
    const before = idle;
    await jest.advanceTimersByTimeAsync(200);
    // Every 20 ms by the first loop, and every 100 ms by each of the other two.
    expect(idle - before).toBeGreaterThanOrEqual(10);
    expect(idle - before).toBeLessThanOrEqual(15);
    await job.beforeApplicationShutdown();
  });

  it('finds new work while the first scanner is held up by a slow site', async () => {
    jest.useFakeTimers();
    let held = false;
    let others = 0;
    const job = start((shutdown) => {
      if (held) {
        others += 1;
        return Promise.resolve(false);
      }
      held = true;
      return new Promise((resolve) => shutdown.addEventListener('abort', () => resolve(true)));
    });
    await jest.advanceTimersByTimeAsync(10);
    const before = others;
    await jest.advanceTimersByTimeAsync(200);
    expect(others).toBeGreaterThan(before);
    await job.beforeApplicationShutdown();
  });

  it('survives an error, and stops when told', async () => {
    let calls = 0;
    const job = start(async () => {
      calls += 1;
      throw new Error('database is away');
    }, 1);
    await wait(100);
    expect(calls).toBeGreaterThan(1);
    await job.beforeApplicationShutdown();
    const after = calls;
    await wait(60);
    expect(calls).toBe(after);
  });
});
