/** What a worker instance does. The crawler is the same image with `WORKER_JOBS=crawl`. */
const WORKER_JOBS = ['events', 'crawl'] as const;
export type WorkerJob = (typeof WORKER_JOBS)[number];

/** `WORKER_JOBS` is a comma-separated list; an instance runs everything when it is empty. */
export function runsJob(job: WorkerJob, env: NodeJS.ProcessEnv = process.env): boolean {
  const names = (env['WORKER_JOBS'] ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
  const unknown = names.filter((name) => !WORKER_JOBS.some((known) => known === name));
  // A typo must not leave an instance that looks healthy and does nothing.
  if (unknown.length) throw new Error(`Unknown WORKER_JOBS: ${unknown.join(', ')}. Use: ${WORKER_JOBS.join(', ')}`);
  return names.length === 0 || names.includes(job);
}
