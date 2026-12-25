# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Kodem is an AI agent for small businesses: it learns the business, answers its customers in messaging channels, and turns conversations into leads (PLG SaaS, Hebrew/RTL UI, Nx 23 integrated monorepo). The concept is defined in [docs/00-foundation/vision.md](docs/00-foundation/vision.md); what exists today is in [docs/01-product/capabilities.md](docs/01-product/capabilities.md). [AGENTS.md](AGENTS.md) holds the deployment runbook (Azure Container Apps, GitHub Environments, required variables/secrets, release tagging) — read it before touching `deploy/`, Dockerfiles or CI workflows; it is not repeated here.

## Commands

Prefix Nx with `CI=true` for non-interactive runs. If `npx nx` fails (missing `.nx/nxw.js`), use `npm run nx -- <args>` (runs `node node_modules/nx/dist/bin/nx.js`). On PowerShell set `$env:CI='true'` instead of the `CI=true` prefix.

| Task | Command |
|------|---------|
| All dev servers (app + api + marketing) | `npm run dev` |
| One app | `npx nx dev app` (:3000) · `npx nx serve api` (:3333/api) · `npx nx serve worker` (:3334/worker) · `npx nx dev marketing` (:4321) |
| Build the four apps | `npm run build` |
| Lint all / one project | `npx nx run-many -t lint` · `npx nx lint <project>` |
| Test one project | `npx nx test <project>` (e.g. `platform-ai`, `engines-discovery`, `database`) |
| Single test file / name | `npx nx test <project> --testFile=chat-llm.spec.ts` · `npx nx test <project> -t "<test name>"` |
| Affected only | `npx nx affected -t lint,test` (base branch is `dev`) |
| Prisma | `npm run db:generate` · `npm run db:push` · `npm run db:migrate` · `npm run db:migrate:deploy` |

Nx project names are dash-joined paths (`libs/platform/ai` → `platform-ai`); check `name` in the lib's `project.json`. Only some libs have a Jest `test` target (Jest + ts-jest, `node` env); e2e projects (`api-e2e`, `worker-e2e`, `app-e2e` with Playwright) exist but are mostly scaffolding.

Local stack: `npm install && npm run db:push`, then start api, worker, app. The Prisma schema is `libs/database/prisma/schema.prisma` (Prisma pinned to v6). `DATABASE_URL` is PostgreSQL normally; a `file:` URL falls back to local SQLite (`libs/database/prisma/kodem.db`). Docker Compose smoke test: see AGENTS.md.

## Architecture

### Runtime flow

```
app (Next.js) ──/api/* rewrite──▶ api (NestJS) ──emit──▶ Event table (status: pending)
                                                              │ polled every WORKER_POLL_MS (2s)
                                                              ▼
                                   worker: EventProcessorService → runEnginePipeline()
                                     discovery → insight → recommendation  (pure, return drafts)
                                                              ▼
                                   worker maps drafts via @kodem/workspace/bkm, persists
                                   Insights/Recommendations through @kodem/database repositories
```

- **apps/app** never calls the API host directly from the browser: `next.config.js` rewrites `/api/*` to `API_ORIGIN` (default `http://localhost:3333`, baked at build time).
- **apps/api** controllers live by feature under `apps/api/src/app/<feature>/`; they orchestrate, call platform/module services and emit events. Global prefix `api`.
- **apps/worker** is the only place engines run (`apps/worker/src/app/event-processor.service.ts`). Engines return drafts; the worker does persistence. `SETUP_PREPARATION_REQUESTED` events are special-cased to `WorkspaceSetupService`. `WORKER_JOBS` picks what an instance runs: `events` (with site analysis and export) or `crawl` (a separate, scalable service in production).
- **Events**: `KodemEventBus` (`libs/events`) saves via an `EventStore` (Prisma-backed `PrismaEventStore` in `libs/database`) then runs in-process subscribers. Event type constants are `EVENT_TYPES` in `libs/events/src/lib/constants.ts`. Shared types/IDs (`KodemEvent`, `WorkspaceId`, `createId`) are in `@kodem/contracts`.
- **apps/marketing** is a static-first Astro site; it may only import shared/platform/design-system/contracts libs.

### Libraries (actual layout — some docs list libs that don't exist yet)

`tsconfig.base.json` `paths` is the source of truth for import aliases. Main groups:

- `@kodem/contracts` — cross-cutting types and interfaces (engines, events, pipeline). `@kodem/events` — event bus + type constants.
- `@kodem/platform/*` — auth, identity, workspace, permissions, subscription, billing, catalog, feature-flags, notifications, usage, audit, ai (AI Gateway), agent (channel agent service), connections, channels, legal, legal/consent, site-crawl (crawling, analysis and export of a customer's website).
- `@kodem/workspace/bkm` — Business Knowledge Model mapping/prioritization (`toInsight`, `toRecommendation`, `prioritize`).
- `@kodem/modules/crm` (+ `crm/feature-leads|contacts|tasks|boards`), `@kodem/modules/conversations`.
- `@kodem/engines/*` — discovery, insight, recommendation, rule, learning, agent, business-intelligence, site-crawl (page extraction, robots, sitemap, publish plan), pipeline, shared.
- `@kodem/integrations`, `@kodem/database` (Prisma client + all repositories), `@kodem/shared/utils`.
- `@kodem/design-system` — shadcn/ui components; `@kodem/shared/ui` is an alias to the same lib. Add components with `npx shadcn@latest add <name>` and export from the lib's `src/index.ts`. Inside this lib use **relative** imports between its own files.

### Enforced boundaries

`@nx/enforce-module-boundaries` in `eslint.config.mjs` enforces `scope:*` tags; lint fails on violations. Key constraints:

- `scope:engine` may import only contracts, events and other engines — no database, platform, integrations or HTTP. Engines must be stateless and return structured results.
- `scope:web` (apps/app) may not import engines or database.
- `scope:module` may not import engines; it persists through `@kodem/database` and communicates with engines via events/contracts.
- `scope:platform` may use `@kodem/integrations` (connections and channels are built on the adapters).
- Engines that need an LLM take `LLMProvider` from `@kodem/contracts` by injection; the platform layer passes the gateway provider wrapped in `withUsageMeter` (counts `ai_requests`).
- `scope:worker` may not import modules.
- Libs never import from apps. Import libs only through their alias/public `index.ts`, never deep relative paths.

New projects need a `scope:*` tag (and `type:*`) in `project.json` or the boundary rule cannot place them.

## Project rules (from `.cursor/rules/`)

The `.cursor/rules/*.md` files (architecture, nx, coding-standards, ai, glossary, product, review) are the team's binding conventions; read the relevant one before structural changes. The essentials:

- **Every meaningful business state change emits an Event** (e.g. `Lead.Created`); events are immutable and append-only. No silent business-state mutations.
- **Business logic lives in engines/domain libs** — never in controllers, React components, DTOs or Prisma models. Controllers validate, authorize, delegate.
- **Workspace is the tenant boundary**: every query must be scoped by `workspaceId`; no cross-workspace access.
- **AI only through the AI Gateway** (`@kodem/platform/ai`), never direct provider calls. AI output must be structured, validated, have fallbacks, and is advisory — it never mutates BKM or emits events directly. Provider chosen by `AI_PROVIDER` (`openai`, `gemini`, `grok`, `nvidia`).
- **WOW flow** (`docs/00-foundation/wow-flow.md`): onboarding must yield business understanding in minutes, 3–5 insights and exactly one primary recommendation. Don't break it.
- Prisma models are persistence only; map them before returning to the UI. Tables carry `id`, `workspaceId` (when applicable), `createdAt`, `updatedAt`.
- Use domain-specific errors (`LeadNotFoundError`), strict TypeScript (no `any`/`@ts-ignore`), organize code by feature rather than `controllers/`/`services/` folders.
- Use glossary terms (`.cursor/rules/glossary.md`): Workspace, Member, Connection (external provider link) vs Channel (communication medium — Email Channel ≠ Gmail Connection), Engine, Module, BKM. New concepts get added to the glossary first.

## Other references

- `DESIGN.md` — design tokens and visual system (brand colors, Assistant font, RTL). `PRODUCT.md` — audiences and product purpose.
- `docs/00-foundation` (vision, constitution, wow-flow), `docs/01-product` (capabilities, per-connection and per-channel specs), `docs/02-architecture` (engines, system).
- `deploy/azure/README.md` — full deploy runbook.
