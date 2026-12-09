# Business Search by Name — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The marketing hero takes a business name; an AI with web search finds matching businesses and their digital assets; the guest picks one, confirms assets on the existing "פרטי העסק" screen, and continues into the existing WOW flow.

**Architecture:** A web-search capability is added to the AI Gateway (`@kodem/platform/ai`) behind a `WebSearchProvider` port in `@kodem/contracts`. A `BusinessSearchService` in `@kodem/platform/workspace` runs the search in the background (like `startEarlyDiscovery`), validates every asset server-side, stores candidates in `WorkspaceSetupData.businessSearch`, and is rate-limited/cached via a new `BusinessSearchLog` table. The app shows the search as a sub-state of the existing `business_discovery` step (no new setup step).

**Tech Stack:** Nx 23, TypeScript strict, NestJS (api), Next.js (app), Astro + React (marketing), Prisma 6, Jest + ts-jest.

**Spec:** `docs/superpowers/specs/2026-12-09-business-name-search-design.md`

## Global Constraints

- AI only through `@kodem/platform/ai`; output parsed with a guard, never cast. AI never emits events or mutates BKM — the service does.
- Every query scoped by `workspaceId`. No `any`, no `@ts-ignore`. Domain-specific errors.
- `scope:web` (apps/app) imports no engines/database; marketing imports only shared/platform/design-system/contracts.
- Providers: `openai` (Responses API, tool `web_search`) and `gemini` (native `generateContent`, tool `google_search`) only.
- Env: `AI_SEARCH_PROVIDER`, `AI_SEARCH_API_KEY` (falls back to `AI_API_KEY` when `AI_SEARCH_PROVIDER === AI_PROVIDER`), `AI_SEARCH_MODEL`. Unconfigured → search disabled, hero falls back to link.
- Limits: per IP 5 searches/hour and 20/day; 3 searches per workspace; cache 24h keyed by normalized `query|hint`; overall search timeout 30s; website check timeout 5s, status < 400.
- Max 5 candidates. Asset confidence `low` is dropped; `medium` shown unchecked and needs explicit confirmation.
- Events: `setup.business_search.completed`, `setup.business_candidate.selected`.
- UI copy in Hebrew, RTL; follow `DESIGN.md` tokens.
- Commit after each task; never commit `apps/app/next-env.d.ts` (unrelated staged change).

## Review Focus

1. A Hebrew name with spaces or a single Hebrew word typed in the hero must go to name search, not be mistaken for a URL (`looksLikeLink("סושי ביי")` and `looksLikeLink("פלאפל")` are false) — Task 8.
2. The model returns an Instagram post URL, a `google.com/search?q=` URL, or a guessed handle with `confidence: low` — none may reach the UI — Task 2.
3. The provider hangs or returns non-JSON prose — the search must end as `failed` within 30s and the screen offer the link fallback, not spin forever — Task 5.
4. The same guest presses "חפשו שוב" a 4th time, or one IP opens 6 guests in an hour — a clear Hebrew message and the link fallback, no AI call — Tasks 4, 5.
5. Chosen business has no website, only Instagram — discovery runs on the Instagram URL and `business_understanding` still loads — Task 5.

---

### Task 1: Contracts — candidate types, search port, events

**Files:**
- Create: `libs/contracts/src/lib/business-search.ts`
- Modify: `libs/contracts/src/index.ts` (export), `libs/contracts/src/lib/workspace-setup.ts` (add `businessSearch?: BusinessSearchState` to `WorkspaceSetupData`; add `extraAssets?: BusinessAsset[]` to `SetupBusinessData`), `libs/events/src/lib/constants.ts`

**Interfaces — Produces:**
```ts
export type BusinessAssetType =
  | 'website' | 'instagram' | 'facebook' | 'tiktok' | 'google_business'
  | 'linkedin' | 'twitter' | 'youtube' | 'linktree' | 'wolt' | 'tenbis' | 'other';
export type AssetConfidence = 'high' | 'medium' | 'low';
export interface BusinessAsset { type: BusinessAssetType; url: string; handle?: string; evidence?: string; confidence: AssetConfidence; }
export interface BusinessCandidate { id: string; name: string; category?: string; city?: string; address?: string; phone?: string; assets: BusinessAsset[]; conflicts: string[]; }
export type BusinessSearchFailure = 'not_configured' | 'rate_limited' | 'timeout' | 'provider_error';
export interface BusinessSearchState { status: 'running' | 'done' | 'failed'; query: string; hint?: string; candidates: BusinessCandidate[]; selectedCandidateId?: string; failure?: BusinessSearchFailure; attempts: number; startedAt: string; finishedAt?: string; }
export interface WebSearchRequest { system: string; user: string; timeoutMs: number; }
export interface WebSearchResult { text: string; citations: string[]; }
export interface WebSearchProvider { readonly name: string; search(request: WebSearchRequest): Promise<WebSearchResult>; }
```
`EVENT_TYPES.SETUP_BUSINESS_SEARCH_COMPLETED = 'setup.business_search.completed'`, `EVENT_TYPES.SETUP_BUSINESS_CANDIDATE_SELECTED = 'setup.business_candidate.selected'`.

- [ ] **Step 1:** Add the types and constants above.
- [ ] **Step 2:** Run `npm run nx -- run-many -t lint -p contracts events` and `npx tsc -p libs/contracts/tsconfig.lib.json --noEmit`. Expected: no errors.
- [ ] **Step 3:** Commit `feat(contracts): business search candidate types and events`.

---

### Task 2: Asset validation (pure)

**Files:**
- Create: `libs/platform/workspace/src/lib/business-search/candidate-validation.ts`
- Test: `libs/platform/workspace/src/lib/business-search/candidate-validation.spec.ts`

**Interfaces:**
- Consumes: Task 1 types.
- Produces:
```ts
export function parseCandidates(raw: string): RawCandidate[]   // [] on bad JSON / bad shape; uses extractJson + a type guard
export async function validateCandidates(
  raw: RawCandidate[],
  deps: { checkWebsite: (url: string) => Promise<boolean> },
): Promise<BusinessCandidate[]>
export async function checkWebsiteReachable(url: string, fetchImpl?: typeof fetch): Promise<boolean> // GET, 5s AbortSignal.timeout, status < 400
```
Rules: https only (upgrade `http://` → `https://`); host must match type (`instagram.com`, `facebook.com|fb.com`, `tiktok.com`, `google.com/maps|maps.app.goo.gl|g.page|business.google.com`, `linkedin.com/company|school`, `x.com|twitter.com`, `youtube.com`, `linktr.ee`, `wolt.com`, `10bis.co.il`); reject paths `/p/`, `/reel/`, `/posts/`, `/search`, `/explore`, `/hashtag/`, `/watch`, and any `google.com/search`; drop `confidence: 'low'`; `website` kept only if `checkWebsite` resolves true (other types are pattern-only); dedupe by lowercase `host+path` without trailing slash and `www.`; drop a candidate with no surviving asset and no `city`/`address`; cap 5; `id` = stable hash of `name|city`.

- [ ] **Step 1: Write failing tests**
```ts
it('drops an instagram post url', ...)            // https://instagram.com/p/abc → asset removed
it('drops google search urls', ...)               // https://www.google.com/search?q=x → removed
it('drops low confidence assets', ...)
it('rejects a type/host mismatch', ...)           // type instagram, url facebook.com/x → removed
it('keeps website only when reachable', ...)      // checkWebsite false → removed
it('dedupes www and trailing slash', ...)         // https://www.a.co.il/ + https://a.co.il → 1
it('drops an empty candidate without location', ...)
it('caps at 5 candidates', ...)
it('parseCandidates returns [] for prose', ...)   // 'Sorry, I could not find…' → []
it('parseCandidates reads fenced json', ...)      // ```json {...}``` → 1 candidate
```
- [ ] **Step 2:** `npx nx test platform-workspace --testFile=candidate-validation.spec.ts` → FAIL (module missing).
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Same command → PASS.
- [ ] **Step 5:** Commit `feat(setup): validate AI business candidates`.

---

### Task 3: AI Gateway — web search providers and prompt

**Files:**
- Create: `libs/platform/ai/src/lib/web-search.ts`, `libs/platform/ai/src/lib/web-search.spec.ts`
- Modify: `libs/platform/ai/src/lib/prompts.ts` (add prompt), `libs/platform/ai/src/lib/metered-llm.ts` (add search metering), `libs/platform/ai/src/index.ts`, `.env.example`

**Interfaces — Produces:**
```ts
export type WebSearchProviderId = 'openai' | 'gemini';
export interface WebSearchConfig { id: WebSearchProviderId; apiKey: string; model: string; }
export function resolveWebSearchConfig(env?: NodeJS.ProcessEnv): WebSearchConfig | null
export class OpenAiWebSearchProvider implements WebSearchProvider   // POST https://api.openai.com/v1/responses, tools:[{type:'web_search'}], default model 'gpt-4.1-mini'
export class GeminiWebSearchProvider implements WebSearchProvider   // POST https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent?key=…, tools:[{google_search:{}}], default model 'gemini-2.5-flash'
export function createWebSearchProvider(env?: NodeJS.ProcessEnv, fetchImpl?: typeof fetch): WebSearchProvider | null
export function withSearchUsageMeter(inner: WebSearchProvider, meter: LLMUsageMeter): WebSearchProvider
export function businessSearchPrompt(input: { businessName: string; hint?: string }): { system: string; user: string }
```
Citations: OpenAI → `output[].content[].annotations[].url` where `type === 'url_citation'`; Gemini → `candidates[0].groundingMetadata.groundingChunks[].web.uri`. Text: OpenAI `output_text` (or concatenated `output_text` parts); Gemini `candidates[0].content.parts[].text`. Honor `timeoutMs` via `AbortSignal.timeout`. Non-2xx → throw `WebSearchProviderError`.

The prompt text is copied verbatim from spec §3 (`system` = the instructions and rules, `user` = `שם שהוקלד: …\nרמז: …`).

- [ ] **Step 1: Write failing tests** (fake `fetchImpl`):
```ts
it('resolveWebSearchConfig returns null without provider')
it('falls back to AI_API_KEY when providers match')        // AI_PROVIDER=gemini, AI_SEARCH_PROVIDER=gemini
it('openai sends web_search tool and reads citations')     // expect body.tools[0].type === 'web_search'
it('gemini sends google_search tool and reads grounding uris')
it('throws WebSearchProviderError on 500')
it('withSearchUsageMeter calls meter before search')
it('businessSearchPrompt includes the name and hint')
```
- [ ] **Step 2:** `npx nx test platform-ai --testFile=web-search.spec.ts` → FAIL.
- [ ] **Step 3:** Implement; add the three env vars, commented, to `.env.example` next to `GOOGLE_SEARCH_*`.
- [ ] **Step 4:** Same command → PASS; `npx nx lint platform-ai` → clean.
- [ ] **Step 5:** Commit `feat(ai): web search capability for openai and gemini`.

---

### Task 4: Database — `BusinessSearchLog` (rate limit + cache)

**Files:**
- Modify: `libs/database/prisma/schema.prisma`, `libs/database/src/index.ts`
- Create: `libs/database/src/lib/business-search-log-repository.ts`

Model:
```prisma
model BusinessSearchLog {
  id          String   @id
  workspaceId String
  ipHash      String
  queryKey    String
  status      String   // done | failed
  result      String?  // JSON BusinessCandidate[] when done
  createdAt   DateTime @default(now())
  updatedAt   DateTime @updatedAt
  workspace Workspace @relation(fields: [workspaceId], references: [id])
  @@index([ipHash, createdAt])
  @@index([queryKey, createdAt])
  @@index([workspaceId])
}
```
(Add the back-relation `businessSearchLogs BusinessSearchLog[]` on `Workspace`.)

**Interfaces — Produces:**
```ts
export class BusinessSearchLogRepository {
  record(input: { workspaceId: WorkspaceId; ipHash: string; queryKey: string; status: 'done' | 'failed'; candidates?: BusinessCandidate[] }): Promise<void>
  countByIpSince(ipHash: string, since: Date): Promise<number>
  findCached(queryKey: string, since: Date): Promise<BusinessCandidate[] | null>   // latest status 'done'
}
```
- [ ] **Step 1:** Edit schema; run `npm run db:generate` then `npm run db:migrate -- --name business_search_log`. Expected: migration created, client generated.
- [ ] **Step 2:** Implement repository following `agent-settings-repository.ts` style (`getPrismaClient()`, `createId()` for ids, JSON via `JSON.stringify`/guarded parse).
- [ ] **Step 3:** `npx nx lint database` and `npx nx test database` → pass.
- [ ] **Step 4:** Commit `feat(database): business search log for rate limits and cache`.

---

### Task 5: `BusinessSearchService`

**Files:**
- Create: `libs/platform/workspace/src/lib/business-search/business-search.service.ts`, `.../business-search.service.spec.ts`, `.../errors.ts`
- Modify: `libs/platform/workspace/src/index.ts`

**Interfaces:**
- Consumes: Tasks 1–4; `WorkspaceSetupService.discoverWebsite(workspaceId, url)`.
- Produces:
```ts
export class BusinessSearchRateLimitedError extends Error {}
export class BusinessSearchNotConfiguredError extends Error {}
export class BusinessCandidateNotFoundError extends Error {}
export interface BusinessSearchDeps {
  provider: WebSearchProvider | null;
  log: Pick<BusinessSearchLogRepository, 'record' | 'countByIpSince' | 'findCached'>;
  checkWebsite: (url: string) => Promise<boolean>;
  setup: SetupStore;                       // load/save WorkspaceSetupData by workspaceId
  emit: (event: { type: string; workspaceId: WorkspaceId; payload: Record<string, unknown> }) => Promise<void>;
  discover: (workspaceId: WorkspaceId, url: string) => Promise<unknown>;
  meter: (workspaceId: WorkspaceId) => Promise<void>;   // UsageService.assertAndTrack ai_requests
  now?: () => Date;
}
export interface SetupStore { load(id: WorkspaceId): Promise<WorkspaceSetupData>; save(id: WorkspaceId, setup: WorkspaceSetupData): Promise<void>; }
export class BusinessSearchService {
  constructor(deps: BusinessSearchDeps)
  isEnabled(): boolean
  assertAllowed(input: { workspaceId: WorkspaceId; ipHash: string }): Promise<void>   // throws BusinessSearchRateLimitedError
  start(workspaceId: WorkspaceId, input: { query: string; hint?: string; ipHash: string }): Promise<void> // sets status running synchronously, runs in background
  select(workspaceId: WorkspaceId, candidateId: string): Promise<void>
}
export function queryKey(query: string, hint?: string): string   // NFKC, lowercase, collapse spaces, strip quotes
export function primaryAsset(candidate: BusinessCandidate): BusinessAsset | null // website > google_business > instagram > facebook > tiktok
```
Behaviour:
- `assertAllowed`: IP count last hour ≥ 5 or last 24h ≥ 20, or `businessSearch.attempts ≥ 3` → throw.
- `start`: not enabled → state `failed`/`not_configured`. Cache hit → `done` without provider/meter. Otherwise meter, `provider.search` with `timeoutMs: 30000`, `parseCandidates` (one retry if `[]` from unparseable text), `validateCandidates`; record log; save `done` with candidates (single candidate ⇒ still `done`; the UI auto-selects); timeout → `failed`/`timeout`; other errors → `failed`/`provider_error`. Increment `attempts`. Emit `SETUP_BUSINESS_SEARCH_COMPLETED` with `{ count, provider, durationMs, cached, failure? }`.
- `select`: unknown id → `BusinessCandidateNotFoundError`. Sets `selectedCandidateId`; fills `setup.business`: `name`, `address`, `websiteUrl` (website asset), `socials` from `high` assets mapped to `SetupSocialChannel` (`twitter`↔`twitter`, `google_business`…), other `high` assets → `extraAssets`; `medium` assets → `extraAssets` with confidence kept (UI decides). Emits `SETUP_BUSINESS_CANDIDATE_SELECTED`. Then `discover(workspaceId, primaryAsset.url)` if any.

- [ ] **Step 1: Write failing tests** with in-memory fakes:
```ts
it('rate limits the 6th search from one ip in an hour')
it('rate limits the 4th search in one workspace')
it('uses the cache and does not call the provider')
it('stores validated candidates and emits completed')
it('marks failed/timeout when the provider never resolves')       // jest fake timers, 30_000
it('retries once on unparseable text, then done with []')
it('marks not_configured when provider is null')
it('select fills business from high assets and keeps medium in extraAssets')
it('select discovers on instagram when there is no website')      // Review Focus 5
it('select throws BusinessCandidateNotFoundError for an unknown id')
```
- [ ] **Step 2:** `npx nx test platform-workspace --testFile=business-search.service.spec.ts` → FAIL.
- [ ] **Step 3:** Implement.
- [ ] **Step 4:** Same command → PASS.
- [ ] **Step 5:** Commit `feat(setup): business search service`.

---

### Task 6: Wire into setup service and API

**Files:**
- Modify: `libs/platform/workspace/src/lib/workspace-setup.service.ts` (`createGuestSession`, `getState` strip nothing new), `apps/api/src/app/entry/workspace-setup.controller.ts`
- Test: `libs/platform/workspace/src/lib/business-search/guest-by-name.spec.ts` (or extend an existing setup spec if one exists)

**Interfaces:**
- `createGuestSession(input: { websiteUrl?: string; businessName?: string; ipHash?: string }): Promise<…same return…>` — exactly one of the two required. With `businessName`: workspace `name` = trimmed name (max 80), no `websiteUrl`, `setup.business = { name }`, then `businessSearch.start(...)` instead of `startEarlyDiscovery`. Callers passing a string keep working via an overload or by updating the single call site in the controller.
- `WorkspaceSetupService` builds its `BusinessSearchService` with `createWebSearchProvider()`, `BusinessSearchLogRepository`, `checkWebsiteReachable`, a `SetupStore` over `workspaceRepo` + `mergeSetupData`/`serializeSetup`, `eventBus.emit`, `this.discoverWebsite`, and `usage.assertAndTrack({ metric: 'ai_requests' … })` the same way `business-intelligence.service.ts` does. Expose `searchBusiness(workspaceId, {query, hint, ipHash})` and `selectBusinessCandidate(workspaceId, candidateId)` returning `getState`.
- Controller:
  - `POST workspace/setup/guest` body `{ websiteUrl?: string; businessName?: string }`; neither → 400. With name: `assertAllowed` first.
  - `POST workspace/setup/search` (JWT) body `{ businessName: string; hint?: string }`.
  - `POST workspace/setup/search/select` (JWT) body `{ candidateId: string }`.
  - `ipHash` = sha256 of `req.ip` salted with `JWT_SECRET`. The API does not set `trust proxy` today, so add `app.getHttpAdapter().getInstance().set('trust proxy', 1)` in `apps/api/src/main.ts` (Azure Container Apps sits behind one ingress hop). Never store the raw IP.
  - `BusinessSearchRateLimitedError` → `HttpException(…, 429)` with message `'יותר מדי חיפושים. אפשר להדביק לינק לאתר או לרשת במקום.'`; `BusinessCandidateNotFoundError` → 404.
  - `GET workspace/setup/search/enabled` (public) → `{ enabled: boolean }` (used by marketing).

- [ ] **Step 1: Failing test:** `createGuestSession({ businessName: 'סושי ביי' })` sets workspace name, `businessSearch.status === 'running'`, no `earlyDiscovery`; `createGuestSession({})` throws.
- [ ] **Step 2:** `npx nx test platform-workspace --testFile=guest-by-name.spec.ts` → FAIL.
- [ ] **Step 3:** Implement service + controller.
- [ ] **Step 4:** Test → PASS; `npx nx lint api platform-workspace` → clean; `npx nx build api` → success.
- [ ] **Step 5:** Manual: with api running, `curl -X POST localhost:3333/api/workspace/setup/guest -H 'Content-Type: application/json' -d '{"businessName":"קפה לנדוור"}'` → 201; poll `GET /api/workspace/setup` with the returned token until `setup.businessSearch.status` is `done` or `failed`.
- [ ] **Step 6:** Commit `feat(api): guest setup by business name and search endpoints`.

---

### Task 7: App — search state inside `business_discovery`

**Files:**
- Create: `apps/app/src/components/setup/screens/business-search-panel.tsx`
- Modify: `apps/app/src/lib/api.ts`, `apps/app/src/components/setup/setup-journey.tsx` (bootstrap), `apps/app/src/components/entry/entry-gate.tsx` (`hasGuestWebsiteUrl` → also `businessName`), `apps/app/src/middleware.ts` (same allowance if it checks `websiteUrl`), `apps/app/src/components/setup/screens/business-discovery-screen.tsx`, `apps/app/src/components/setup/screens/business-understanding-screen.tsx`

**Interfaces:**
- `api.createGuestSetup(input: { websiteUrl: string } | { businessName: string })`, `api.searchBusiness(businessName: string, hint?: string): Promise<SetupStateResponse>`, `api.selectBusinessCandidate(candidateId: string): Promise<SetupStateResponse>`.
- `BusinessSearchPanel({ state, onRefresh, onPasteLink }: { state: SetupStateResponse; onRefresh: () => Promise<void>; onPasteLink: (url: string) => void })`.
- In `BusinessDiscoveryScreen`: if `setup.businessSearch && !setup.businessSearch.selectedCandidateId` → render `BusinessSearchPanel`; else the current form. `onPasteLink` calls existing `api.discoverWebsite`.

Panel states (copy is fixed):
- running: title `מחפשים את {query} ברשת…`, rotating line every 2s from `['בודקים בגוגל', 'מחפשים באינסטגרם', 'בודקים בפייסבוק', 'מחפשים בגוגל מפות', 'מאמתים קישורים']`, 3 skeleton cards; poll `onRefresh` every 1.5s.
- done, 1 candidate → auto-call `selectBusinessCandidate` once (guard with a ref).
- done, 2–5 → title `איזה מהם אתם?`; card = name (bold), `category · city`, address, row of icons for asset types (reuse `SOCIAL_ICONS`; `Globe` for website, generic link icon otherwise); whole card is a button. Footer: `אף אחד מאלה` → reveals input `עיר או תחום` + `חפשו שוב` (calls `searchBusiness(query, hint)`), and link `או הדביקו לינק`.
- done 0 / failed → title `לא מצאנו את העסק`, subtitle per failure (`rate_limited`: the 429 message; else `אפשר להדביק לינק לאתר או לרשת, או לחפש שוב עם עיר`), link input + hint search.
- In the form after selection: assets from `business.extraAssets` with `confidence: 'medium'` render as a list with checkbox unchecked and label `מצאנו — זה שלכם?`; only checked ones are sent on continue (as `extraAssets`). `medium` socials matching a field are *not* prefilled into that field.
- `business-understanding-screen.tsx`: add an empty `<div data-slot="extended-report-cta" />` placeholder where project 2's button goes (no visible UI).

- [ ] **Step 1:** Implement api client + bootstrap (`businessName` param handled exactly like `websiteUrl`, including guest re-entry logout; logged-in non-guest → `api.searchBusiness`).
- [ ] **Step 2:** Implement panel and screen changes.
- [ ] **Step 3:** `npx nx lint app` and `npx nx build app` → success.
- [ ] **Step 4: Verify in browser** (preview: api + worker + app). Visit `http://localhost:3000/setup/business-discovery?businessName=קפה%20לנדוור`: see running state → candidates → pick → form prefilled. Also with an unconfigured provider (unset `AI_SEARCH_PROVIDER`): failed state with link input that leads to the existing flow. Screenshot both.
- [ ] **Step 5:** Commit `feat(app): business search and candidate choice in setup`.

---

### Task 8: Marketing hero — name input

**Files:**
- Create: `apps/marketing/src/lib/looks-like-link.ts`
- Modify: `apps/marketing/src/components/landing/BusinessLinkConnect.tsx`, `HeroConnectSlide.tsx`, `apps/marketing/src/components/pages/HowItWorksPage.tsx` (only if they pass `hint`/`placeholder` overrides)

**Interfaces:**
- `looksLikeLink(input: string): boolean` — true iff the trimmed input has no whitespace, does not start with `@`, and either has a scheme (`https://`) or contains a `.` followed by ≥2 Latin letters (`a.co.il`, `instagram.com/x`). Everything else is a business name.
- `buildDiscoveryUrl(value: string)` → `/setup/business-discovery` with `websiteUrl=` when `looksLikeLink`, else `businessName=`; `returnTo` as today.
- Defaults: `hint='כתבו את שם העסק — נמצא לבד את האתר והרשתות'`, `placeholder='שם העסק שלך'`, input `dir="auto"`, `inputMode="text"`, `autoComplete="organization"`, `name="business"`; `NetworkIcon` only when `looksLikeLink(value)`. `aria-label` of the form: `התחברות לפי שם העסק`.
- If `GET {appUrl}/api/workspace/setup/search/enabled` returns `enabled: false` (fetched once on mount; failure ⇒ assume enabled), revert to the old link hint/placeholder.

- [ ] **Step 1:** Quick check of `looksLikeLink` with a throwaway node script: `סושי ביי`→false, `פלאפל`→false, `@sushibay`→false, `sushibay.co.il`→true, `instagram.com/sushibay`→true, `https://x.com/a`→true.
- [ ] **Step 2:** Implement component changes.
- [ ] **Step 3:** `npx nx lint marketing` and `npx nx build marketing` → success.
- [ ] **Step 4: Verify in browser** at `http://localhost:4321`: type `קפה לנדוור` → lands on app search state; type `instagram.com/x` → old flow. Screenshot the hero.
- [ ] **Step 5:** Commit `feat(marketing): hero takes a business name`.

---

### Task 9: Docs

**Files:** `.cursor/rules/glossary.md` (add **Business Candidate**: a business the name search found, before the guest confirms it; not a Workspace or a Lead), `docs/01-product/` onboarding/wow-flow note if it describes the hero entry.

- [ ] **Step 1:** Edit; **Step 2:** commit `docs: business candidate in glossary`.

---

## Final verification

- `npx nx affected -t lint,test` → all pass.
- `npm run build` → four apps build.
- End-to-end in the browser: hero name → candidates → select → form → continue → `business_understanding` renders insights.
