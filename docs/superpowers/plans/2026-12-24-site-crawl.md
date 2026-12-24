# Site Crawl — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An owner discovers the pages of the business website, chooses which to crawl (plus external pages), and Kodem stores their text as versioned raw data, shown in a hierarchical "דפי האתר" screen.

**Architecture:** A pure engine (`@kodem/engines/site-crawl`) parses robots, sitemaps and HTML and decides outcomes. A platform service (`@kodem/platform/site-crawl`) does the HTTP and quotas. `SiteCrawlRepository` owns every transaction, including the event row. Each crawl is a queue of URLs in PostgreSQL that scanners on any number of instances drain together. The crawler is the worker image deployed as its own app, so a crawl never delays agent replies.

**Tech Stack:** Nx 23, TypeScript strict, NestJS 11, Next.js, Prisma 6 (PostgreSQL), Jest + ts-jest, `htmlparser2` ^10.1.0 (already installed transitively; becomes a direct dependency).

**Spec:** `docs/superpowers/specs/2026-12-24-site-crawl-design.md` (Hebrew, update 8)

## Global Constraints

- Every query is scoped by `workspaceId`. No `any`, no `@ts-ignore`. Domain-specific errors. Prisma rows are mapped before they leave `@kodem/database`.
- Engine: no database, no HTTP. `scope:web` imports no engine or database.
- Crawler requests: `https` on port 443 only, public addresses only, connect to the checked address, at most 3 redirects, each hop re-checked. HTML/XML only, 2 MB after decompression, 10 s per request.
- Discovery: at most 20 nested sitemaps, 10 MB of XML, 5,000 URLs returned, 30 s in total.
- Crawl: 60 minutes at most; User-Agent is exactly `KodemBot/1.0 (+https://kodem.co.il/bot)`.
- Blocking: honor `Retry-After` on 429/503 (max 60 s, 10 s without the header), for all scanners of that host together; 2 retries per page. Never evade a block: no proxies, no browser impersonation, no CAPTCHA solving.
- Host pace is shared by all instances and is per site, never per IP. It starts at 1 request per second, rises after 20 good answers in a row up to the plan's ceiling, and halves on 429, 503 or an answer slower than 3 s. `Crawl-delay` is always honored.
- Scanners per crawl, which is also the pace ceiling per second / pages per crawl: Free 1 / 30, Starter and Beta 2 / 200, Growth 4 / 1000, Pro 6 / 5000; an unknown plan id gets Free's.
- Analysis goes through the AI Gateway only, at most Free 1, Starter and Beta 3, Growth 10, Pro 20 calls per crawl. Its results are unverified knowledge the owner approves; verified or removed items are never overwritten. Page text is untrusted input.
- `robots.txt`: valid → obey; 404 → continue; 403 → stop that host; timeout/5xx → 2 tries, then stop that host.
- Success rate = succeeded / (succeeded + counted failures). 404, 410 and robots-disallowed are not counted. Replace publishes automatically at ≥ 0.8.
- Quota metric `site_pages`: pages processed successfully, unchanged pages included. At most 5 external sources per workspace.
- Free plan: replace only. Paid plans: replace or merge.
- UI in Hebrew, RTL, `DESIGN.md` tokens, URLs in `dir="ltr"`. Page text is rendered as text, never as HTML.
- Work on a feature branch from `dev`. Commit after each task; do not push. Leave the uncommitted `.gitignore` change alone.

## Decisions This Plan Adds to the Spec

- **Event names** follow the repo convention: `setup.site_crawl.started`, `.completed`, `.awaiting_approval`, `.failed`, `.canceled`, and `setup.site_page.deleted`.
- **Page status `staged`**: collected by a crawl that is not published. Publishing activates it; cancel, failure or a newer crawl deletes it.
- **`SiteCrawlPage.change`** (`new` / `changed` / `unchanged`) is set at publish. The UI shows it only when the page's `crawlId` is the source's latest published crawl.
- **`SiteCrawl.goneUrls`**: pages verified as 404/410, kept so an approval given later can still mark them `absent`.
- **Page titles in discovery are optional**: a sitemap has none, and fetching every page for them is not acceptable. The UI falls back to the decoded path segment.
- **A shared queue instead of fixed address lists per scanner**: a scanner takes one URL at a time, so a slow or dead one never holds back a share of the site.
- **The plan's crawl settings live in `SITE_CRAWL_PLANS`** in contracts, not in the editable price list. All its numbers are temporary, like the quotas below.
- **Temporary `site_pages` limits, to be confirmed by the owner before release:** Free 30, Beta 500, Starter 200, Growth 1000, Pro unlimited.

## Review Focus

1. A plan row stored before this feature has no `site_pages` limit, and today a missing limit reads as unlimited. Free must get its real limit — Task 3.
2. A site whose pages are all built by JavaScript returns no text. The crawl must fail with a clear reason, not publish empty pages — Tasks 4, 5.
3. The worker restarts mid-crawl. The crawl continues with its remaining URLs, does not charge twice, and does not stay `running` forever — Tasks 6, 8.
4. The owner deletes a page while a crawl of it is running. It must not come back at publish — Task 5, 6.
5. Hebrew URLs arrive percent-encoded in the sitemap and raw in a pasted link. They are one page, shown in Hebrew — Tasks 4, 10.

---

### Task 1: Guarded fetch for all website requests (security fix, shippable alone)

`POST /api/workspace/setup/guest` is public and makes the server fetch any address. Fix this first.

**Files:**
- Create: `libs/engines/discovery/src/lib/infrastructure/safe-fetch.ts`, `safe-fetch.spec.ts`
- Modify: `libs/engines/discovery/src/lib/infrastructure/http-client.ts`, `libs/engines/discovery/src/index.ts`, `libs/platform/workspace/src/lib/workspace-setup.service.ts` (`peekWebsiteBusinessName`), `libs/platform/workspace/src/lib/business-search/candidate-validation.ts`

It lives in the discovery engine because that engine already does HTTP and both engines and platform may import it; every existing caller is then protected without wiring.

**Interfaces — produces:**

```ts
export type SafeFetchFailure =
  | 'blocked_address' | 'too_many_redirects' | 'too_large' | 'timeout' | 'network' | 'unsupported_type';
export type SafeFetchResult =
  | { ok: true; status: number; url: string; contentType: string; body: string; headers: Record<string, string> }  // lower-case names
  | { ok: false; reason: SafeFetchFailure };
export interface SafeFetchOptions {
  timeoutMs: number;
  maxBytes: number;
  allowHttp?: boolean;            // default false
  headers?: Record<string, string>;
  /** Called before following a redirect; false stops with 'blocked_address'. */
  onRedirect?: (next: URL) => Promise<boolean>;
}
export function safeFetch(url: string, options: SafeFetchOptions, deps?: SafeFetchDeps): Promise<SafeFetchResult>;
export function isPrivateAddress(address: string): boolean;
export function isPublicHostname(host: string): boolean;
```

`SafeFetchDeps` injects the DNS lookup and the request function, for tests only.

- [ ] **Step 1: Write failing tests** in `safe-fetch.spec.ts`:
  - blocked: `https://localhost`, `https://127.0.0.1`, `https://[::1]`, `https://a.internal`, `https://site.com:8443`, `http://site.com` without `allowHttp`
  - blocked when any resolved address is `10.0.0.1`, `169.254.169.254`, `::ffff:127.0.0.1`, `::ffff:7f00:1` or `fd00::1`
  - public host redirecting to `https://10.0.0.1/` → `blocked_address`, and the second request is never made
  - 4 redirects → `too_many_redirects`; 3 succeed; the result's `url` is the final one
  - a lookup that answers a public address first and a private one second → the connection uses the checked answer; lookup is called once per hop
  - a gzip body that expands past `maxBytes` → `too_large`
  - `image/png` → `unsupported_type`; a 404 HTML page → `{ ok: true, status: 404 }`
- [ ] **Step 2:** Run `CI=true npx nx test engines-discovery --testFile=safe-fetch.spec.ts`. Expected: FAIL, module not found.
- [ ] **Step 3: Implement** with `node:http` / `node:https` and their `lookup` option: resolve all addresses inside that hook, reject if any is private, and return the checked address, so no second DNS query exists. Decompress gzip, deflate and br with `node:zlib` while counting output bytes. One `AbortSignal` covers all hops. Move `isPrivateAddress` here from `candidate-validation.ts`; it must handle both spellings of IPv4-mapped IPv6.
- [ ] **Step 4: Replace the callers.** `fetchTextOnce` uses `safeFetch` with `allowHttp: true`, 2 MB and the existing headers, and returns null unless the status is 2xx. `peekWebsiteBusinessName` uses the same options with 4500 ms. `checkWebsiteReachable` keeps its signature and its behavior of not following redirects, and imports the address checks from `@kodem/engines/discovery`.
- [ ] **Step 5:** Run `CI=true npx nx run-many -t test,lint -p engines-discovery,platform-workspace`. Expected: PASS, 0 lint errors. `grep -rnE "[^a-zA-Z.]fetch\(" libs/engines libs/platform/workspace/src` finds no direct fetch of a customer URL.
- [ ] **Step 6: Commit** `fix(security): block private addresses when reading customer websites`

---

### Task 2: Terms, contracts and events that join a transaction

**Files:**
- Create: `libs/contracts/src/lib/site-crawl.ts`, `libs/events/src/lib/event-bus.spec.ts` (with `jest.config.cts` and `tsconfig.spec.json` copied from `libs/platform/usage` if the lib has none)
- Modify: `.cursor/rules/glossary.md`, `libs/contracts/src/index.ts`, `libs/contracts/src/lib/events.ts`, `libs/events/src/lib/constants.ts`, `libs/events/src/lib/event-bus.ts`, `libs/database/src/lib/client.ts`, `libs/database/src/lib/repositories.ts` (`PrismaEventStore`), `AGENTS.md`, `deploy/azure/README.md`

**Interfaces — produces:**

```ts
// contracts/site-crawl.ts
export type SiteSourceKind = 'website' | 'external_page';
export type SiteCrawlStatus = 'pending' | 'running' | 'awaiting_approval' | 'done' | 'failed' | 'canceled';
export type SiteCrawlMode = 'replace' | 'merge';
export type SitePageStatus = 'staged' | 'active' | 'superseded' | 'absent';
export type SitePageChange = 'new' | 'changed' | 'unchanged';
export type SiteFailureReason =
  | 'timeout' | 'server_error' | 'forbidden' | 'too_large' | 'empty' | 'blocked_address'
  | 'unsupported_type' | 'network' | 'not_found' | 'robots_disallowed'
  | 'rate_limited' | 'bot_challenge';
export type SiteCrawlErrorCode = 'no_pages_succeeded' | 'interrupted';
export interface SitePageFailure { url: string; reason: SiteFailureReason }

export interface PublishState {
  mode: SiteCrawlMode;
  active: { id: string; url: string; contentHash: string }[];
  staged: { id: string; url: string; contentHash: string }[];
  failures: SitePageFailure[];
  goneUrls: string[];
  excludedUrls: string[];
}
export interface PublishPlan {
  activate: { id: string; change: SitePageChange }[];
  supersede: string[];
  absent: string[];
  discard: string[];
  counts: { added: number; changed: number; unchanged: number; absent: number };
}

export interface SiteSourceView { id: string; kind: SiteSourceKind; baseUrl: string; host: string; lastCrawledAt: string | null; every: SiteCrawlEvery; nextCrawlAt: string | null; crawl: SiteCrawlView | null }
export interface SiteCrawlView {
  id: string; sourceId: string; status: SiteCrawlStatus; mode: SiteCrawlMode;
  total: number; processed: number; saved: number; failed: number;
  failures: SitePageFailure[]; errorCode: SiteCrawlErrorCode | null; finishedAt: string | null; analysis: SiteAnalysisStatus | null;
}
export interface SitePageView {
  id: string; sourceId: string; url: string; title: string | null;
  status: 'active' | 'absent'; change: SitePageChange | null;   // null unless from the latest published crawl
  fetchedAt: string; contentLength: number; language: string | null;
}
export interface SitePageDetail extends SitePageView { text: string }
export interface SitePagesView {
  sources: SiteSourceView[]; pages: SitePageView[];
  quota: { limit: number | null; used: number }; canMerge: boolean; maxPagesPerCrawl: number;   // from the plan
}
export interface DiscoveredPage { url: string; title?: string; suggested: boolean; deleted: boolean }
export interface SiteDiscoveryView { source: SiteSourceView; pages: DiscoveredPage[]; complete: boolean }

export const SITE_CRAWL_LIMITS = { maxExternalSources: 5, successThreshold: 0.8 } as const;
export type SiteCrawlEvery = 'off' | 'weekly' | 'monthly';
export type SiteAnalysisStatus = 'pending' | 'running' | 'done' | 'partial' | 'failed';
export interface SiteCrawlPlan { scanners: number; maxPages: number; aiCalls: number; scheduled: boolean }
export function siteCrawlPlan(planId: PlanId): SiteCrawlPlan;            // reads SITE_CRAWL_PLANS, unknown → free

// contracts/events.ts
export function createEvent<T extends Record<string, unknown>>(input: CreateEventInput<T>): KodemEvent<T>;

// database
export type DbClient = PrismaClient | Prisma.TransactionClient;         // client.ts
class PrismaEventStore { constructor(db?: DbClient) }                   // default: getPrismaClient()
```

- [ ] **Step 1: Docs.** Add `Site Source` and `Site Crawl` to the glossary, in English and in its existing format, before any code uses them. In `AGENTS.md` and `deploy/azure/README.md`, add `ollama` / `OLLAMA_API_KEY` wherever `AI_SEARCH_PROVIDER` values are listed, using the wording in `.env.example`.
- [ ] **Step 2: Failing test** in `event-bus.spec.ts`: `emit` saves an event with an `evt` id, `status: 'pending'` and `immutable: true`, then calls subscribers; `createEvent` returns the same shape without calling any.
- [ ] **Step 3: Implement.** `createEvent` holds the construction now inside `KodemEventBus.emit`, and `emit` calls it. Add the seven event types to `EventType` and `EVENT_TYPES` (`SITE_CRAWL_STARTED`, `SITE_CRAWL_COMPLETED`, `SITE_CRAWL_AWAITING_APPROVAL`, `SITE_CRAWL_FAILED`, `SITE_CRAWL_CANCELED`, `SITE_PAGE_DELETED`, `SITE_ANALYSIS_COMPLETED` = `setup.site_analysis.completed`). The `EventStore` interface does not change.
- [ ] **Step 4:** Run `CI=true npx nx run-many -t test,lint -p events,contracts,database`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(contracts): site crawl types and transactional events`

---

### Task 3: Tables and the `site_pages` quota

**Files:**
- Modify: `libs/database/prisma/schema.prisma`, `libs/contracts/src/lib/subscription.ts`, `libs/contracts/src/lib/pricing.ts`, `libs/database/src/lib/pricing-repository.ts`, `libs/database/src/lib/admin-repository.ts` (`deleteWorkspace`), `libs/platform/usage/src/lib/usage.service.ts` (`METRIC_LABELS`), `apps/app/src/app/(app)/workspace/settings/page.tsx` (`LIMIT_LABELS`)
- Create: `libs/database/prisma/migrations/20261224090000_site_crawl/migration.sql`, `libs/database/src/lib/pricing-repository.spec.ts`

**Models** (all with `id`, `createdAt`, `updatedAt`; relation to `Workspace` with `onDelete: Cascade`):

| Model | Fields |
|---|---|
| `SiteSource` | `workspaceId`, `kind`, `baseUrl`, `host`, `status` default `active`, `excludedUrls Json` default `[]`, `every` default `off`, `nextCrawlAt?`; unique `[workspaceId, kind, baseUrl]` |
| `SiteCrawl` | `workspaceId`, `sourceId`, `requestedBy?` (null when scheduled), `status`, `mode`, `idempotencyKey`, `urls Json`, `phase` (`preparing` / `fetching` / `finishing`), `scanners Int`, `blockedStreak Int`, `lastServedAt?`, `failures Json`, `goneUrls Json`, `discoveryComplete Boolean`, `discoveredCount`, `processedCount`, `savedCount`, `failedCount`, `quotaReserved Int`, `quotaConsumed Int?`, `attempts Int`, `claimedAt?`, `startedAt?`, `finishedAt?`, `errorCode?`, `analysisStatus?`, `analysisClaimedAt?`, `analysisAttempts Int`; unique `[workspaceId, idempotencyKey]`; index `[status, createdAt]` |
| `SiteCrawlPage` | `workspaceId`, `sourceId`, `crawlId`, `url`, `canonicalUrl?`, `version Int`, `status`, `change?`, `title?`, `text`, `contentHash`, `contentLength`, `httpStatus`, `extractionVersion Int`, `language?`, `structuredData Json` default `[]`, `fetchedAt`; unique `[sourceId, url, version]`; indexes `[workspaceId, sourceId, url, status]`, `[workspaceId, crawlId]` |
| `SiteCrawlUrl` | `workspaceId`, `crawlId`, `url`, `kind` (`page` / `gone_check`), `status` (`queued` / `claimed` / `done` / `failed` / `gone`), `reason?`, `attempts Int`, `claimedAt?`; unique `[crawlId, url]`; index `[crawlId, status]`. Deleted when the crawl settles |
| `SiteHostSlot` | `host @id`, `nextAt`, `intervalMs` default 1000, `goodStreak` (no workspace: it only paces requests to a host) |

- [ ] **Step 1: Failing tests** in `pricing-repository.spec.ts`: a stored `free` row whose limits have no `site_pages` maps to 30; a stored `null` stays null (unlimited); an unknown plan id without the key gets Free's 30.
- [ ] **Step 2: Implement the quota.** Add `site_pages` to `UsageMetric`, `USAGE_METRICS` and every plan, with the temporary values above. In the row mapper, a **missing** key falls back to that plan's built-in limit, then to Free's; an explicit null keeps meaning unlimited. Label in both places: `דפי אתר בחודש`.
- [ ] **Step 3: Schema and migration.** Generate with `npm run db:migrate -- --create-only --name site_crawl`, rename to the folder above, and append what Prisma cannot express:

```sql
CREATE UNIQUE INDEX "SiteCrawl_one_running" ON "SiteCrawl" ("sourceId") WHERE status IN ('pending', 'running');
CREATE UNIQUE INDEX "SiteCrawlPage_one_active" ON "SiteCrawlPage" ("sourceId", "url") WHERE status = 'active';
```

These are a backstop: local databases use `db:push`, which does not create them, so Task 6 enforces both rules under a lock as well.
- [ ] **Step 4:** In `deleteWorkspace`, delete `siteCrawlUrl`, `siteCrawlPage`, `siteCrawl` and `siteSource` explicitly, in that order, inside the existing transaction and before `workspace.delete`.
- [ ] **Step 5:** Run `npm run db:generate`, then `CI=true npx nx run-many -t test,lint -p database,contracts,platform-usage,platform-subscription`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(database): site crawl tables and page quota`

---

### Task 4: Engine — URLs, robots, sitemap, text

**Files:**
- Create: `libs/engines/site-crawl/` (project files copied from `libs/engines/discovery`, name `engines-site-crawl`, tags `scope:engine`, `type:feature`), `src/index.ts`, and in `src/lib/`: `page-url.ts`, `robots.ts`, `sitemap.ts`, `extract-page.ts`, with a `.spec.ts` for each
- Modify: `tsconfig.base.json` (`@kodem/engines/site-crawl`), `package.json` (`htmlparser2`)

**Interfaces — produces:**

```ts
export function normalizePageUrl(raw: string, base?: string): string | null;
export function isSameSite(a: string, b: string): boolean;          // www and the bare domain are equal
export function isSuggestedPage(url: string): boolean;
export interface RobotsRules { isAllowed(url: string): boolean; sitemaps: string[]; crawlDelayMs: number | null }
export function parseRobots(text: string, agent: string): RobotsRules;
export type Sitemap = { kind: 'index' | 'pages'; urls: string[] };
export function parseSitemap(xml: string): Sitemap | null;
export const EXTRACTION_VERSION = 1;
export interface ExtractedPage { title: string | null; text: string; canonicalUrl: string | null; contentHash: string; links: string[]; language: string | null; structuredData: Record<string, unknown>[] }
export function detectLanguage(text: string, declared: string | null): string | null;
export function extractPage(html: string, url: string): ExtractedPage;
```

- [ ] **Step 1: Failing tests.**
  - `normalizePageUrl`: `HTTPS://Site.co.il/a/#x` → `https://site.co.il/a`; the root keeps its slash; `utm_*`, `fbclid` and `gclid` are dropped, other query parameters stay; `/שירותים` and `/%D7%A9%D7%99%D7%A8%D7%95%D7%AA%D7%99%D7%9D` give one result; `http:` becomes `https:`; `mailto:`, `javascript:` and URLs with a username → null
  - `isSuggestedPage`: true for the home page, `/services`, `/מחירון`, `/contact`, `/about`; false for `/blog/post-1` and `/privacy`
  - `parseRobots`: a `KodemBot` group wins over `*`; the longest match wins and Allow wins a tie; `*` and `$` work; empty `Disallow:` allows all; `Sitemap:` lines are collected from anywhere
  - `parseSitemap`: `urlset`, `sitemapindex`, HTML → null; a document with `<!DOCTYPE … SYSTEM "file:///etc/passwd">` returns no file content
  - `extractPage`: keeps h1–h3 as `#`–`###`, paragraphs and lists as `- `, and starts with the meta description; drops `nav`, `header`, `footer`, `script`, `style`, `form`, `noscript` and elements whose class or id contains `cookie`, `comment` or `popup`; `<div id="root"></div>` → `text: ''`; equal text with different whitespace → equal hash
  - `detectLanguage`: Hebrew text declared `en` → `he`; Hebrew with English product names → `he`; Arabic → `ar`, Cyrillic → `ru`; Latin text declared `fr-FR` → `fr`; Latin without a declaration → `en`; under 20 letters → the declaration or null
  - `structuredData`: nodes inside `@graph` are found; Organization, LocalBusiness and its subtypes, Product, Service, Offer and FAQPage stay; BreadcrumbList and WebSite are dropped; broken JSON is skipped; the total stops at 50 KB
  - canonical: same site accepted; another domain, a private address, an invalid value or two different canonical tags → null
- [ ] **Step 2:** Run `CI=true npx nx test engines-site-crawl`. Expected: FAIL.
- [ ] **Step 3: Implement.** Both XML and HTML go through `htmlparser2`, which resolves no external entities. The hash is SHA-256 of the title and the text. A page `<header>` inside `main` or `article` is content and stays. The suggestion words are those of `INTERNAL_PAGE_HINTS` for contact, about, services, pricing, faq and products, copied into the engine.
- [ ] **Step 4:** Run the tests and `npx nx lint engines-site-crawl`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(site-crawl): read robots, sitemaps and page text`

---

### Task 5: Engine — outcome and publish decisions

**Files:** Create `libs/engines/site-crawl/src/lib/outcome.ts`, `publish-plan.ts`, a `.spec.ts` for each; export from `src/index.ts`.

**Interfaces — consumes** `PublishState`, `PublishPlan`, `SitePageFailure`, `SITE_CRAWL_LIMITS` (Task 2). **Produces:**

```ts
export type CrawlOutcome = 'publish' | 'await_approval' | 'fail';
export function decideOutcome(input: { mode: SiteCrawlMode; succeeded: number; failures: SitePageFailure[]; hasActivePages: boolean }): CrawlOutcome;
export function planPublish(state: PublishState): PublishPlan;
export function mergeCanonicalDuplicates<T extends { url: string; canonicalUrl: string | null; contentHash: string }>(pages: T[]): T[];
```

- [ ] **Step 1: Failing tests for `decideOutcome`:** 0 succeeded → `fail`; 2 of 20 with no active pages → `publish`; 2 of 20 merge → `publish`; 2 of 20 replace → `await_approval`; exactly 16 of 20 replace → `publish`; 15 of 20 → `await_approval`; 4 succeeded, 1 `timeout` and 10 `not_found` → `publish`.
- [ ] **Step 2: Failing tests for `planPublish`:**
  - replace: a scanned page is activated and its previous version superseded; an active page that was not selected is superseded; a selected page that failed stays active
  - merge: same hash → the staged row is discarded and counted `unchanged`; different hash → `changed`, old version superseded; pages not in the crawl are untouched
  - both: an active page in `goneUrls` becomes `absent`, not superseded; a staged page in `excludedUrls` is discarded and never activated; no page id appears in two lists
- [ ] **Step 3: Failing tests for `mergeCanonicalDuplicates`:** same canonical and same hash → one page, the one whose URL is the canonical, else the first; same canonical and different hashes → both stay (a site that points every canonical at its home page).
- [ ] **Step 4: Implement**, run `CI=true npx nx test engines-site-crawl`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(site-crawl): decide crawl outcomes and page versions`

---

### Task 6: Repository — every transaction in one place

**Files:**
- Create: `libs/database/src/lib/site-crawl-repository.ts`, `site-crawl-repository.spec.ts`, `libs/database/src/lib/mappers/site-crawl.mapper.ts`
- Modify: `libs/database/src/index.ts`, `libs/database/src/lib/mappers/index.ts`

**Interfaces — produces:**

```ts
export class SiteCrawlActiveError extends Error {}
export class SiteQuotaExceededError extends Error { limit: number; used: number; requested: number }
export class SiteSourceLimitError extends Error {}
export class SiteCrawlNotFoundError extends Error {}
export class SiteCrawlStateError extends Error {}      // e.g. publishing a crawl that is not awaiting approval

export interface CrawlJob { id: string; workspaceId: WorkspaceId; sourceId: string; baseUrl: string; kind: SiteSourceKind; mode: SiteCrawlMode; urls: string[]; scanners: number }
export interface UrlJob { id: string; crawl: CrawlJob; url: string; kind: 'page' | 'gone_check' }
export interface CollectedPage { url: string; canonicalUrl: string | null; title: string | null; text: string; contentHash: string; httpStatus: number; extractionVersion: number; language: string | null; structuredData: Record<string, unknown>[] }
export type UrlResult = { page: CollectedPage } | { failure: SiteFailureReason } | { gone: boolean };
export interface SettledCrawl { succeeded: number; failures: SitePageFailure[]; hasActivePages: boolean }

export class SiteCrawlRepository {
  constructor(db?: PrismaClient);
  upsertSource(input: { workspaceId: WorkspaceId; kind: SiteSourceKind; baseUrl: string; host: string }): Promise<SiteSourceView>;
  excludedUrls(workspaceId: WorkspaceId, sourceId: string): Promise<string[]>;
  createCrawl(input: { workspaceId: WorkspaceId; sourceId: string; requestedBy: UserId; mode: SiteCrawlMode; urls: string[]; scanners: number; idempotencyKey: string; quota: { limit: number | null; since: Date } }): Promise<SiteCrawlView>;
  claimPreparation(): Promise<CrawlJob | null>;
  activeUrls(job: CrawlJob): Promise<string[]>;
  queueUrls(job: CrawlJob, input: { goneChecks: string[]; discoveryComplete: boolean; discoveredCount: number }): Promise<void>;
  claimUrl(): Promise<UrlJob | null>;
  releaseUrl(job: UrlJob): Promise<void>;
  completeUrl(job: UrlJob, result: UrlResult): Promise<void>;
  claimFinish(): Promise<CrawlJob | null>;
  stagedPages(job: CrawlJob): Promise<{ id: string; url: string; canonicalUrl: string | null; contentHash: string }[]>;
  settle(job: CrawlJob, input: { duplicateIds: string[] }): Promise<SettledCrawl>;
  publish(workspaceId: WorkspaceId, crawlId: string, from: 'running' | 'awaiting_approval', plan: (state: PublishState) => PublishPlan): Promise<void>;
  awaitApproval(job: CrawlJob): Promise<void>;
  fail(job: CrawlJob, code: SiteCrawlErrorCode): Promise<void>;
  cancel(workspaceId: WorkspaceId, crawlId: string): Promise<void>;
  getCrawl(workspaceId: WorkspaceId, crawlId: string): Promise<SiteCrawlView>;
  listPages(workspaceId: WorkspaceId): Promise<{ sources: SiteSourceView[]; pages: SitePageView[] }>;
  getPage(workspaceId: WorkspaceId, pageId: string): Promise<SitePageDetail | null>;
  deletePage(workspaceId: WorkspaceId, pageId: string): Promise<void>;
  pagesUsed(workspaceId: WorkspaceId, since: Date): Promise<number>;   // charged + reserved
  reserveHostSlot(host: string, minIntervalMs: number): Promise<number>;   // ms to wait, by the database clock
  reportHost(host: string, result: { kind: 'good' } | { kind: 'slow' } | { kind: 'limited'; retryAfterMs: number }, minIntervalMs: number): Promise<void>;
}
```

**Rules the signatures do not show:**
- `upsertSource`, `createCrawl`, `publish`, `cancel` and `deletePage` first lock the workspace row: `SELECT id FROM "Workspace" WHERE id = $1 FOR UPDATE`. That lock is what makes quota, "one crawl per source" and "one active version" safe.
- `upsertSource` throws `SiteSourceLimitError` for a sixth external source; an existing one is returned.
- `createCrawl`: an existing `idempotencyKey` returns that crawl. A pending or running crawl of the source → `SiteCrawlActiveError`. One awaiting approval is canceled, with its event. Selected URLs leave `excludedUrls`. Writes `started`.
- Usage = sum of `site_pages` usage events since `since` + `quotaReserved` of all pending and running crawls.
- `claimPreparation` takes the oldest `pending` crawl. `claimFinish` takes a `fetching` crawl with no `queued` or `claimed` URL left, or one older than 60 minutes, whose unfinished URLs then fail as `timeout`. Both use a 2-minute lease on `SiteCrawl.claimedAt`; a phase claimed twice without finishing fails the crawl as `interrupted`.
- `claimUrl` uses `FOR UPDATE SKIP LOCKED`. It considers only crawls with fewer `claimed` URLs than `scanners`, picks the one with the oldest `lastServedAt` (so a large crawl never starves a small one), locks that crawl row and rechecks the count. A URL claimed over 2 minutes ago is taken again; after 2 attempts it fails as `timeout`.
- `completeUrl` stores a page as `staged` with the next version for its URL, or the failure. It does nothing when the crawl is no longer `running` or the URL is already finished, so a late scanner cannot write twice. `forbidden` and `bot_challenge` raise `blockedStreak`, any other answer resets it, and at 3 every remaining URL fails with that reason.
- `releaseUrl` puts a URL back without counting an attempt, for shutdown.
- `settle` charges all staged pages, duplicates included, then deletes the duplicates. It creates the usage event and sets `quotaConsumed` only if `quotaConsumed` is null, sets `quotaReserved` to 0, copies failures and gone URLs to the crawl, and deletes its `SiteCrawlUrl` rows.
- `SiteCrawlView` counts come from the URL rows while the crawl runs.
- `cancel` of a running crawl charges `savedCount`; `fail` and `cancel` delete staged pages and URL rows and release the reservation.
- `deletePage` deletes every version of the URL in that source, staged ones included, and adds the URL to `excludedUrls`. For an `external_page` source it deletes the source.
- Every status change saves its event through `new PrismaEventStore(tx)` in the same transaction. Payloads hold ids and counts only, never a URL or text.
- `reserveHostSlot` runs one statement and returns when the caller may send. All instances share the row, so adding instances or IP addresses never raises the pace of a site:

```sql
INSERT INTO "SiteHostSlot" (host, "nextAt", "intervalMs", "goodStreak", "createdAt", "updatedAt")
VALUES ($1, now() + GREATEST(1000, $2) * interval '1 millisecond', 1000, 0, now(), now())
ON CONFLICT (host) DO UPDATE
  SET "nextAt" = GREATEST("SiteHostSlot"."nextAt", now())
        + GREATEST("SiteHostSlot"."intervalMs", $2) * interval '1 millisecond', "updatedAt" = now()
RETURNING "nextAt" - GREATEST("intervalMs", $2) * interval '1 millisecond' AS "startAt";
```

- `reportHost`: `good` raises `goodStreak`, and at 20 multiplies `intervalMs` by 0.7, never below `minIntervalMs`, and restarts the streak. `slow` and `limited` double `intervalMs` up to 10000 and reset the streak; `limited` also moves `nextAt` to at least now + `retryAfterMs`. A host idle for an hour starts again at 1000.

- [ ] **Step 1: Failing integration tests.** These rules live in PostgreSQL, so the spec runs only when `TEST_DATABASE_URL` is set and otherwise skips with a visible message. It must never fall back to `DATABASE_URL`. Cases:
  - two parallel `createCrawl` calls for one source → one succeeds, one `SiteCrawlActiveError`
  - limit 30, two sources asking for 20 pages each in parallel → one succeeds, one `SiteQuotaExceededError`
  - the same `idempotencyKey` twice → same id, one `started` event
  - a plan callback that throws inside `publish` → pages, status and events are unchanged
  - a successful `publish` → exactly one `completed` event, one active version per URL
  - `settle` called twice → one usage event
  - 6 parallel `claimUrl` calls on a crawl with `scanners: 4` → 4 different URLs and 2 nulls
  - a crawl of 1000 URLs and one of 3 → the small one is served within the first few claims
  - a URL whose scanner died is taken by another after the lease, and the first scanner's late result is ignored
  - 10 parallel `reserveHostSlot` calls → 10 times at least one interval apart; `limited` delays the next one for everybody
  - a crawl whose finishing phase was claimed twice is failed as `interrupted`
  - `deletePage` during a running crawl, then `publish` → the page is not active
  - another workspace's ids → `SiteCrawlNotFoundError` or null
  - `AdminRepository.deleteWorkspace` leaves no source, crawl, page or event
- [ ] **Step 2: Create the test database** and run:

```bash
docker run -d --name kodem-test-db -e POSTGRES_PASSWORD=test -p 127.0.0.1:55432:5432 postgres:16-alpine
export TEST_DATABASE_URL=postgresql://postgres:test@127.0.0.1:55432/postgres
DATABASE_URL=$TEST_DATABASE_URL npm run db:migrate:deploy
CI=true npx nx test database --testFile=site-crawl-repository.spec.ts
```

Expected: FAIL, repository missing.
- [ ] **Step 3: Implement**, then run the same test. Expected: PASS, none skipped.
- [ ] **Step 4: Commit** `feat(database): site crawl repository with transactional publish`

---

**Version cap (spec section 4):** `publish` and approval keep the 5 newest `superseded` versions of each page (`SITE_CRAWL_LIMITS.keptVersions`) and delete older ones in the same transaction. Test: after 8 changed crawls a page has 1 active and 5 superseded rows, the newest ones; `absent` rows are not counted or deleted.

---

### Task 7: Fetching politely and discovering pages

**Files:** Create `libs/platform/site-crawl/` (project files copied from `libs/platform/usage`, name `platform-site-crawl`, tag `scope:platform`), `src/index.ts`, and in `src/lib/`: `site-fetcher.ts`, `site-discovery.ts`, with a `.spec.ts` for each. Modify `tsconfig.base.json` (`@kodem/platform/site-crawl`).

**Interfaces — consumes** `safeFetch` (Task 1), the engine (Task 4), `reserveHostSlot` (Task 6). **Produces:**

```ts
export type PageFetch = { ok: true; url: string; status: number; body: string } | { ok: false; reason: SiteFailureReason };
export class SiteFetcher {               // caches robots per host for 10 minutes
  constructor(deps: { fetch: typeof safeFetch; minIntervalMs: number; reserveHostSlot: SiteCrawlRepository['reserveHostSlot']; reportHost: SiteCrawlRepository['reportHost']; sleep: (ms: number) => Promise<void> });
  fetchPage(url: string, signal: AbortSignal): Promise<PageFetch>;
  robots(origin: string, signal: AbortSignal): Promise<RobotsRules | 'blocked'>;
}
export interface DiscoveryResult { urls: { url: string; title?: string }[]; complete: boolean }
export function discoverPages(baseUrl: string, fetcher: SiteFetcher, signal: AbortSignal): Promise<DiscoveryResult>;
```

- [ ] **Step 1: Failing tests for `SiteFetcher`:** each robots row in Global Constraints; a disallowed path → `robots_disallowed` with no request; a redirect to a new host checks that host's robots first; every request, robots included, takes a host slot; 404 and 410 → `not_found`, 403 → `forbidden`, 5xx → `server_error`.
  - 429 with `Retry-After: 5` waits 5 s and retries; `Retry-After: 600` waits 60 s; a third 429 → `rate_limited`; each 429 or 503 is reported as `limited`, an answer over 3 s as `slow`, others as `good`; `Crawl-delay: 4` → every slot of that host is reserved with at least 4000 ms
  - a challenge → `bot_challenge` even with status 200: header `cf-mitigated: challenge`, or a page with under 500 characters of text whose HTML contains `/cdn-cgi/challenge-platform/`, `g-recaptcha`, `h-captcha` or `cf-turnstile`. A normal contact page with a reCAPTCHA form is **not** a challenge
- [ ] **Step 2: Failing tests for `discoverPages`:** sitemap from robots; default `/sitemap.xml`; an index with 25 children → 20 read and `complete: false`; 6000 URLs → 5000 and `complete: false`; a child that fails → `complete: false`; URLs from another domain dropped; no sitemap → home page and its internal links, `complete: false`; the signal aborts → what was found so far, `complete: false`.
- [ ] **Step 3: Implement**, run `CI=true npx nx run-many -t test,lint -p platform-site-crawl`. Expected: PASS.
- [ ] **Step 4: Commit** `feat(site-crawl): discover pages within robots and rate limits`

---

### Task 8: Service and runner

**Interfaces — consumes** Tasks 4–7.

**Files:** Create in `libs/platform/site-crawl/src/lib/`: `site-crawl.service.ts`, `site-crawl-runner.ts`, `errors.ts`, with a `.spec.ts` for the first two.

**Interfaces — produces:**

```ts
export class InvalidSiteUrlError extends Error {}
export class SiteCrawlModeNotAllowedError extends Error {}
export class TooManyPagesError extends Error { max: number }
export class SiteRightsNotConfirmedError extends Error {}

export class SiteCrawlService {
  discover(workspaceId: WorkspaceId, websiteUrl: string): Promise<SiteDiscoveryView>;
  addExternal(workspaceId: WorkspaceId, input: { url: string; rightsConfirmed: boolean }): Promise<SiteSourceView>;
  start(workspaceId: WorkspaceId, userId: UserId, input: { sourceId: string; urls: string[]; mode: SiteCrawlMode; idempotencyKey: string }): Promise<SiteCrawlView>;
  approve(workspaceId: WorkspaceId, crawlId: string): Promise<SiteCrawlView>;
  cancel(workspaceId: WorkspaceId, crawlId: string): Promise<SiteCrawlView>;
  crawl(workspaceId: WorkspaceId, crawlId: string): Promise<SiteCrawlView>;
  pages(workspaceId: WorkspaceId): Promise<SitePagesView>;
  page(workspaceId: WorkspaceId, pageId: string): Promise<SitePageDetail | null>;
  deletePage(workspaceId: WorkspaceId, pageId: string): Promise<void>;
}
export class SiteCrawlRunner { step(shutdown: AbortSignal): Promise<boolean> }   // one unit of work; false when there was none
```

- [ ] **Step 1: Failing service tests** (fake repository): merge on `free` → `SiteCrawlModeNotAllowedError`, on `starter` → allowed; a URL from another domain on a website source → `InvalidSiteUrlError`; duplicates after normalization count once; 31 pages on `free` → `TooManyPagesError`, on `starter` → allowed with `scanners: 2`; an external page without `rightsConfirmed: true` → `SiteRightsNotConfirmedError`; quota uses `UsageService.period().start` and `EntitlementsService.getLimit('site_pages')`; pages in `excludedUrls` come back with `deleted: true, suggested: false`.
- [ ] **Step 2: Failing runner tests** (fake fetcher and an in-memory repository):
  - preparing: discovery runs again on the server for website sources; active pages missing from a **complete** discovery become `gone_check` URLs, at most 50; none when discovery is incomplete
  - a page with empty text → failure `empty`; a gone check that answers 404 → `{ gone: true }`, 200 or 500 → `{ gone: false }`
  - 20 pages, 2 succeed, replace, active pages exist → `awaitApproval`, `publish` never called; every page empty → `fail('no_pages_succeeded')`
  - four runners on one crawl → each URL fetched once, the crawl finishes once
  - shutdown during a request → `releaseUrl`, no failure recorded
- [ ] **Step 3: Implement** `step`: finish a crawl if one is ready (`stagedPages` → `mergeCanonicalDuplicates` → `settle` → `decideOutcome` → `publish` / `awaitApproval` / `fail`), else prepare one (`discoverPages` → `queueUrls`), else fetch one URL (`claimUrl` → `fetchPage` → `extractPage` → `completeUrl`). The pace floor passed to the fetcher is `1000 / scanners` ms.
- [ ] **Step 4:** Run `CI=true npx nx run-many -t test,lint -p platform-site-crawl`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(site-crawl): run crawls and publish their pages`

---

### Task 9: Worker loop and API

**Files:**
- Create: `apps/worker/src/app/site-crawl.job.ts`, `apps/api/src/app/site-crawl/site-crawl.controller.ts`, `site-crawl.module.ts`, `site-crawl.errors.ts`, `site-crawl.errors.spec.ts` (if `api` has no `test` target, add `jest.config.cts` and `tsconfig.spec.json` like `libs/platform/usage`)
- Modify: `apps/worker/src/app/app.module.ts`, `apps/worker/src/app/event-processor.service.ts`, `apps/api/src/app/app.module.ts`

- [ ] **Step 1: Worker.** `SiteCrawlJob` runs `SITE_CRAWL_SCANNERS` loops (default 8 per instance) that call `step` again at once after work and after `WORKER_POLL_MS` when idle, and aborts on `beforeApplicationShutdown`. `WORKER_JOBS` (default `events,crawl`) chooses what an instance runs: `events` for `EventProcessorService` and `PlatformCleanupJob`, `crawl` for this job. Test that `WORKER_JOBS=crawl` never claims an event.
- [ ] **Step 2: Events.** Rename `MESSAGE_EVENTS` to `EVENTS_WITHOUT_INSIGHTS` and add the site crawl and page events, but not `SITE_ANALYSIS_COMPLETED`, so a crawl does not run the insight pipeline.
- [ ] **Step 3: API** at `workspace/site-crawl`, `JwtAuthGuard` on all, `workspace.settings.update` on every write and on `discover`. Declare the fixed paths before `:id`.

| Route | Service call |
|---|---|
| `POST discover` `{ websiteUrl }` | `discover`, at most 10 per hour per workspace (`RateLimitService`) → 429 |
| `POST sources` `{ url, rightsConfirmed }` | `addExternal` |
| `GET pages`, `GET pages/:id`, `DELETE pages/:id` | `pages`, `page` (null → 404), `deletePage` |
| `POST /` | `start` → 202 |
| `GET :id`, `POST :id/cancel`, `POST :id/publish` | `crawl`, `cancel`, `approve` |

- [ ] **Step 4: Failing test, then implement** `toHttpError(error: unknown): HttpException | null` in `site-crawl.errors.ts`:

| Error | Status | Message |
|---|---|---|
| `InvalidSiteUrlError` | 400 | `הכתובת לא תקינה או לא שייכת לאתר הזה` |
| `SiteRightsNotConfirmedError` | 400 | `צריך לאשר שהתוכן שלכם או שיש לכם רשות להשתמש בו` |
| `TooManyPagesError` | 400 | `אפשר לסרוק עד {max} דפים בכל פעם בתוכנית שלכם` |
| `SiteSourceLimitError` | 400 | `אפשר להוסיף עד 5 דפים חיצוניים` |
| `SiteCrawlModeNotAllowedError` | 403 | `הוספה למידע הקיים זמינה בתוכניות בתשלום` |
| `SiteQuotaExceededError` | 403 | `נשארו לכם {limit − used, at least 0} דפים לסריקה החודש, ובחרתם {requested}` |
| `SiteCrawlNotFoundError` | 404 | `הסריקה לא נמצאה` |
| `SiteCrawlActiveError` | 409 | `כבר יש סריקה פעילה לאתר הזה` |
| `SiteCrawlStateError` | 409 | `הסריקה כבר לא ממתינה לאישור` |

- [ ] **Step 5:** Run `CI=true npx nx run-many -t lint,build -p api,worker` and `npx nx test api`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(site-crawl): api endpoints and worker job`

---

### Task 10: The "דפי האתר" screen

**Files:**
- Create: `apps/app/src/app/(app)/workspace/business/pages/page.tsx`; in `apps/app/src/components/site-pages/`: `build-page-tree.ts`, `build-page-tree.spec.ts`, `page-tree.tsx`, `page-tree.spec.tsx`, `page-details.tsx`; `apps/app/jest.config.cts` and `apps/app/tsconfig.spec.json` (jsdom, `jsx: react-jsx`)
- Modify: `libs/contracts/src/lib/entry-routes.ts` (`workspaceBusinessPages: '/workspace/business/pages'`), `apps/app/src/lib/api.ts` (one method per route in Task 9), `apps/app/src/app/(app)/workspace/business/page.tsx`

**Interfaces — produces:**

```ts
export type PageState = 'active' | 'new' | 'changed' | 'failed' | 'absent';
export interface TreePage { key: string; url: string; title: string | null; state?: PageState; failure?: SiteFailureReason }
export interface TreeNode { key: string; label: string; path: string; page: TreePage | null; children: TreeNode[]; pageCount: number; hasIssue: boolean }
export function buildPageTree(pages: TreePage[]): TreeNode[];
export function filterTree(nodes: TreeNode[], match: (page: TreePage) => boolean): TreeNode[];
// page-tree.tsx — also used by Task 11
<PageTree nodes onOpen? selection?={{ selected: Set<string>; onChange(next: Set<string>): void }} expandAll? />
```

- [ ] **Step 1: Failing tests for the tree:** `/blog/a` and `/blog/b` without `/blog` → a group with `page: null` and `pageCount: 2`; `/he/products/x` and `/he/products/y` → one node with path `/he/products`; a folder that has its own page is never collapsed; an encoded Hebrew segment without a title → a Hebrew label; a broken encoding (`%E0%A4%A`) → shown as is, no throw; a flat site → no groups; a filter keeps the parents of matches only; 5,000 pages build in under 200 ms, and closed folders render no children.
- [ ] **Step 2: Failing component tests:** `role="tree"` with `aria-level` and `aria-expanded`; ArrowLeft opens and ArrowRight closes a branch (RTL), Up, Down, Home and End move; state is written as text; stored text `<img src=x onerror=alert(1)>` appears literally and creates no `img`.
- [ ] **Step 3: Implement the screen** as drawn in spec section 15: the website group first, then `דפים חיצוניים`; search in title and URL; filters `הכול`, `השתנו` (new and changed), `נכשלו`, `לא קיימים`; opening a page shows a `Sheet` (full width on mobile) with title, source link (`rel="noopener noreferrer"`), date, text and delete. The delete `AlertDialog` says `כל הגרסאות של הדף יימחקו, ואי אפשר לשחזר אותן.` States: `פעיל`, `חדש`, `השתנה`, `נכשל`, `לא קיים יותר`. Write controls show only with `workspace.settings.update`.
- [ ] **Step 4:** On the business page add a `דפי האתר` link and rename `רענון` to `סנכרון חיבורים`.
- [ ] **Step 5:** Run `CI=true npx nx test app && npx nx lint app`. Expected: PASS.
- [ ] **Step 6: Commit** `feat(app): show crawled pages by hierarchy`

---

### Task 11: Choosing pages, progress and approval

**Files:** Create in `apps/app/src/components/site-pages/`: `crawl-dialog.tsx`, `add-external-dialog.tsx`, `crawl-status.tsx`, `use-site-pages.ts`, `crawl-dialog.spec.tsx`. Modify the page from Task 10.

- [ ] **Step 1: Failing tests:** suggested pages start selected, blog and deleted pages do not; ticking a folder ticks everything under it, and a partly selected folder is `aria-checked="mixed"`; selecting more than the remaining quota or `maxPagesPerCrawl` disables the start button and says why; clicking start twice sends one `idempotencyKey`; merge is disabled with `זמין בתוכניות בתשלום` when `canMerge` is false.
- [ ] **Step 2: Implement.**
  - `crawl-dialog`: URL (filled from the business website) → `גילוי דפים` → the tree with checkboxes, `נבחרו X · נשארו Y החודש`, a field to add a page from the same site → `החלפת המידע הקיים` or `הוספה למידע הקיים` → `סריקה`. The key is created when the dialog opens and renewed after a finished request.
  - `add-external-dialog`: URL and a required checkbox `התוכן שלי, או שיש לי רשות להשתמש בו`. It adds the source and starts its crawl.
  - `crawl-status`: while running, processed of total with saved and failed, and `ביטול`; polled every 2 s, stopped when nothing is active. Awaiting approval: the failed pages with a Hebrew reason (`Record<SiteFailureReason, string>`, so none is missed), `הפעלה בכל זאת` and `השארת המידע הקיים`. Existing pages stay visible throughout.
  - Blocked site (`forbidden`, `bot_challenge` or `rate_limited`): `האתר חסם את הסורק שלנו. בקשו ממי שמנהל את האתר לאשר את KodemBot`, with a link to `https://kodem.co.il/bot`.
  - Empty screen: one sentence and `סריקת האתר`.
- [ ] **Step 3:** Run `CI=true npx nx test app && npx nx lint app && npx nx build app`. Expected: PASS.
- [ ] **Step 4: Commit** `feat(app): choose pages, follow a crawl and approve it`

---

### Task 12: Email when a crawl ends, and the bot page

**Files:**
- Create: `libs/platform/site-crawl/src/lib/crawl-mail.ts`, `crawl-mail.spec.ts`, `apps/marketing/src/pages/bot.astro`
- Modify: `apps/worker/src/app/event-processor.service.ts`, `libs/database/src/lib/platform-repositories.ts` (`MemberRepository`), `libs/database/src/lib/saas-repositories.ts` (`NotificationOutboxRepository`)

**Interfaces — produces:**

```ts
MemberRepository.listEmails(workspaceId: WorkspaceId): Promise<string[]>;
NotificationOutboxRepository.wasQueued(workspaceId: WorkspaceId, to: string, key: string): Promise<boolean>;
export class CrawlMailer { notify(event: KodemEvent): Promise<void> }
```

- [ ] **Step 1: Failing tests:**
  - `completed`, `failed` and `awaiting_approval` send one email per member; `started`, `canceled` and page deletion send none
  - each email has a single recipient; `@guest.kodem.local` addresses get none
  - the same event handled again (the worker stopped midway) sends only to members not yet queued for it
  - one failed delivery does not stop the others and does not throw
  - the body has the business name, the result, saved and failed counts and `appLink('/workspace/business/pages', { workspaceId })`; no page text or URL
- [ ] **Step 2: Implement** through `NotificationService.notify`, type `system.notification`, with the event id in `data.key` for `wasQueued`. Subjects: `סריקת האתר הסתיימה`, `סריקת האתר נכשלה`, `סריקת האתר מחכה לאישור שלכם`. The event processor calls `notify` for site events before `markCompleted`.
- [ ] **Step 3: Bot page** in Hebrew with a short English section: who KodemBot is, that it runs only when a business owner asks, its pace, that it obeys `robots.txt`, and how to allow or block it.
- [ ] **Step 4:** Run `CI=true npx nx run-many -t test,lint -p platform-site-crawl,database,worker` and `npx nx build marketing`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(site-crawl): email the workspace when a crawl ends`

---

### Task 13: The crawler as its own service

**Files:** Modify `deploy/azure/main.bicep`, `deploy/azure/main.parameters.dev.json`, `main.parameters.prod.json`, `deploy/azure/README.md`, `AGENTS.md`, `.env.example`, `docker-compose.yml` (keeps one worker with the default jobs).

- [ ] **Step 1:** Add container app `kodem-crawler`: the worker image, no ingress, the same health probe, `WORKER_JOBS=crawl`, and only the settings it needs (database and AI, which the analysis uses; no mail or connection secrets). Parameters `crawlerMinReplicas` / `crawlerMaxReplicas`: dev 1/1, prod 1/4. Set `WORKER_JOBS=events` on `kodem-worker`, which stays at one replica and sends the emails.
- [ ] **Step 2:** Scale on CPU above 60 %. Set the termination grace period to 30 s, longer than one request.
- [ ] **Step 3:** Run `az bicep build --file deploy/azure/main.bicep`. Expected: no errors. Do not deploy; that is the owner's decision.
- [ ] **Step 4: Local proof:** run two workers with `WORKER_JOBS=crawl` on different `WORKER_PORT`s against one database and a local test site of 300 pages. Expected: each page requested once, both instances took part, and the site's log never shows more requests per second than the plan allows.
- [ ] **Step 5: Commit** `feat(deploy): run the crawler as a scalable service`

**Not in this plan (V1.5):** fixed outbound IP addresses. They need a virtual network and a NAT Gateway, a monthly cost and probably a new Container Apps environment. When added, publish them on the bot page so site owners can allow them. They identify the crawler; they never raise a site's pace.

---

### Task 14: Scheduled crawls

**Files:** Create `libs/platform/site-crawl/src/lib/site-crawl-schedule.ts` and its spec. Modify the repository and its spec, `site-crawl.service.ts`, `site-crawl-runner.ts`, `crawl-mail.ts`, the API controller, `apps/app/src/lib/api.ts` and the pages screen.

**Interfaces — produces:**

```ts
export function nextCrawlAt(every: SiteCrawlEvery, from: Date): Date | null;            // +7 days, +1 calendar month
export function scheduledUrls(input: { active: string[]; discovered: string[]; excluded: string[]; remaining: number; maxPages: number }): string[];
SiteCrawlRepository.claimDueSource(now: Date): Promise<{ workspaceId: WorkspaceId; sourceId: string; baseUrl: string; every: SiteCrawlEvery } | null>;
SiteCrawlRepository.setSchedule(workspaceId: WorkspaceId, sourceId: string, every: SiteCrawlEvery, next: Date | null): Promise<void>;
SiteCrawlService.setSchedule(workspaceId: WorkspaceId, sourceId: string, every: SiteCrawlEvery): Promise<SiteSourceView>;
```

- [ ] **Step 1: Failing tests:** 31 January + monthly → the last day of February; suggested pages come first when `remaining` is short; new pages are added only when suggested, and excluded ones never; two parallel `claimDueSource` calls return the source once, because claiming moves `nextCrawlAt` forward; a Free workspace is skipped and keeps its setting; an active or awaiting crawl skips this round; no quota left → `nextCrawlAt` is the start of the next usage period; Free setting a schedule → `SiteCrawlModeNotAllowedError`; the first published crawl on a paid plan sets `monthly`, once, and never overrides a later `off`.
- [ ] **Step 2: Implement.** `step` checks for a due source at most once a minute per instance. A scheduled crawl is `merge` with `requestedBy: null`, and its idempotency key is `scheduled:<sourceId>:<due time>`. `PUT /workspace/site-crawl/sources/:id/schedule` `{ every }` needs `workspace.settings.update`. A scheduled crawl sends mail only when something was added, changed, absent or failed.
- [ ] **Step 3: UI:** `סריקה אוטומטית`: `כבוי`, `פעם בשבוע`, `פעם בחודש`, with the next date; on Free it is disabled with `זמין בתוכניות בתשלום`.
- [ ] **Step 4:** Run `CI=true npx nx run-many -t test,lint -p platform-site-crawl,database,app,api`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(site-crawl): crawl on a schedule on paid plans`

---

### Task 15: Turn crawled pages into business knowledge

**Files:** Create `libs/engines/site-crawl/src/lib/page-batches.ts`, `libs/engines/business-intelligence/src/lib/ai/page-knowledge.ts`, `libs/platform/site-crawl/src/lib/site-analysis.service.ts`, a spec for each. Modify `libs/engines/discovery/src/index.ts` (export `extractFactsFromJsonLd`), the repository, the runner and the pages screen.

**Interfaces — produces:**

```ts
export interface AnalysisPage { url: string; title: string | null; text: string; structuredData: Record<string, unknown>[] }
export function batchPages(pages: AnalysisPage[], options: { maxBatches: number; maxChars: number }): { batches: AnalysisPage[][]; skipped: number };
export function readPageKnowledge(pages: AnalysisPage[], llm: LLMProvider): Promise<BusinessKnowledge | null>;   // null: no usable answer
SiteCrawlRepository.claimAnalysis(): Promise<{ crawlId: string; workspaceId: WorkspaceId; pages: AnalysisPage[] } | null>;
SiteCrawlRepository.finishAnalysis(crawlId: string, workspaceId: WorkspaceId, status: SiteAnalysisStatus): Promise<void>;
export class SiteAnalysisService { analyze(input: { workspaceId: WorkspaceId; pages: AnalysisPage[] }): Promise<SiteAnalysisStatus> }
```

- [ ] **Step 1: Failing tests:**
  - `batchPages`: suggested pages first; at most 24000 characters per batch; one long page is cut, not dropped
  - `readPageKnowledge`: reuses the existing knowledge parser; an item whose `sourceUrl` is not one of the given pages loses that URL; every item is `verified: false` with source `website`; prose or broken JSON → null; the prompt marks page text as untrusted data
  - service: Schema.org facts are saved with no AI configured; the AI limit reached midway → `partial`, facts found so far saved; a verified item and a removed item stay as the owner left them; a profile edited during the analysis is not overwritten (retry through `updateIfUnchanged`); no profile yet → `failed` without throwing
  - repository: only `new` and `changed` pages; a claimed analysis is retried once after its lease, then `failed`; `finishAnalysis` writes one event
- [ ] **Step 2: Implement.** `publish` sets `analysisStatus: 'pending'` when at least one page is new or changed. The analysis runs in the regular worker (`WORKER_JOBS=events`), in its own loop beside the event processor, never in the crawler (the owner's decision). Each AI call is metered as `ai_requests` with `feature: 'site_crawl'` through `withUsageMeter`. The service merges with `mergeKnowledge` and never touches verified items.
- [ ] **Step 3: UI:** while running `מנתחים את התוכן`; afterwards a link `לבדיקת המידע שמצאנו` to the business page; `partial` adds `הניתוח חלקי, כי מכסת ה-AI לחודש נוצלה`. The page details show the language.
- [ ] **Step 4:** Run `CI=true npx nx run-many -t test,lint -p engines-site-crawl,engines-business-intelligence,platform-site-crawl,database,app`. Expected: PASS.
- [ ] **Step 5: Commit** `feat(site-crawl): suggest business knowledge from crawled pages`

---

### Task 16: Export active pages as files

**Files:** Create `libs/platform/site-crawl/src/lib/page-export.ts` (pure: file names and Markdown), `site-export.service.ts`, `blob-page-store.ts`, a spec for the first two. Modify the schema and a new migration (`SiteSource.exportPendingAt?`, `exportAttempts Int`), the repository, the runner, workspace deletion, `.env.example`, `AGENTS.md`, `deploy/azure/main.bicep`.

**Interfaces — produces:**

```ts
export interface PageStore { list(prefix: string): Promise<string[]>; put(path: string, body: string): Promise<void>; remove(path: string): Promise<void> }
export function exportFiles(workspaceId: WorkspaceId, sourceId: string, pages: ExportPage[]): { path: string; body: string }[];   // sites/<workspaceId>/<sourceId>/<slug>-<hash8>.md and index.json
export class SiteExportService { exportSource(workspaceId: WorkspaceId, sourceId: string): Promise<void>; removeWorkspace(workspaceId: WorkspaceId): Promise<void> }
```

- [ ] **Step 1: Failing tests:** two URLs with the same slug get different names; `..`, slashes and Hebrew in a URL never leave the workspace's folder; a title with quotes or a line break cannot break the front matter; a page that is no longer active is removed from the store; one workspace's export never lists or removes another's files; a failing store leaves the crawl `done` and the export pending with a retry; no storage configured → nothing is marked or sent.
- [ ] **Step 2: Implement.** Publishing, deleting a page and approving set `exportPendingAt` in the same transaction; `step` exports pending sources after analysis. Private container, managed identity, no keys. Blob Storage is new in the deployment: the Bicep change is written, never deployed from here.
- [ ] **Step 3:** Run `CI=true npx nx run-many -t test,lint -p platform-site-crawl,database`. Expected: PASS.
- [ ] **Step 4: Commit** `feat(site-crawl): export active pages as files for other services`

---

### Task 17: End-to-end check and documentation

**Files:** Modify `docs/01-product/capabilities.md`, `CLAUDE.md` (the two new libraries), the spec (status, and the section "Decisions This Plan Adds").

- [ ] **Step 1:** Run `CI=true npx nx affected -t lint,test` and `npm run build`. Expected: PASS. Record any failure that already exists on `dev`.
- [ ] **Step 2: Local run** (api, worker, app) in the browser, on three real local business sites approved by the owner and one external landing page: discover, crawl, change the selection and re-crawl, delete a page and re-crawl, cancel midway, stop the worker midway and start it again. Check at 375 px, by keyboard only, that agent replies continue during a crawl, that two sites crawl in parallel, and that the email arrives (with the stub provider, check the outbox row).
- [ ] **Step 3: Extraction quality.** Read five stored pages against the live site. Fix the extractor where business text is lost or menus remain, with a test for each fix.
- [ ] **Step 4:** Update the documents to what now works, remove the test database (`docker rm -f kodem-test-db`), commit `docs: site crawl capability`.

**Before release, not blocking development:** the owner confirms the `site_pages` limits and `SITE_CRAWL_PLANS`; the bot page is live on `kodem.co.il/bot`; outbound traffic from Azure to private networks is reviewed (spec section 7).
