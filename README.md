# Kodem Platform

Kodem is an AI agent that knows the business, answers every customer on its behalf, and turns conversations into leads. Nx integrated monorepo.

Structure follows [`.cursor/rules/nx.md`](.cursor/rules/nx.md).

## Applications

| App | Purpose | Dev |
|-----|---------|-----|
| `apps/app` | Next.js SaaS UI | `CI=true npx nx dev app` |
| `apps/marketing` | Astro marketing site | `CI=true npx nx dev marketing` |
| `apps/api` | NestJS backend | `CI=true npx nx serve api` |
| `apps/worker` | Engine runner | `CI=true npx nx serve worker` |

## Libraries

```
libs/contracts/      shared types and interfaces (events, engines, IDs)
libs/events/         event bus + event type constants
libs/platform/       auth, identity, workspace, permissions, subscription, billing, catalog,
                     feature-flags, notifications, usage, audit, ai (AI Gateway),
                     agent, connections, channels, legal, legal-consent
libs/workspace/      bkm (Business Knowledge Model)
libs/modules/        crm (+ feature-leads, feature-contacts, feature-tasks, feature-boards), conversations
libs/engines/        discovery, business-intelligence, insight, recommendation, rule, learning, agent, pipeline, shared
libs/integrations/   external provider adapters + OAuth
libs/database/       prisma + repositories
libs/design-system/  shadcn/ui components
libs/shared/         utils
```

Imports: `@kodem/workspace/bkm`, `@kodem/modules/crm`, `@kodem/engines/pipeline`, `@kodem/platform/ai`, etc. The full alias list is in `tsconfig.base.json`.

## Quick start

```bash
npm install
npm run db:push
CI=true npx nx serve api
CI=true npx nx serve worker
CI=true npx nx dev app
CI=true npx nx dev marketing
```

## Docs

| Topic | Doc |
|-------|-----|
| Vision (what Kodem is) | [`docs/00-foundation/vision.md`](docs/00-foundation/vision.md) |
| Capabilities (what exists today) | [`docs/01-product/capabilities.md`](docs/01-product/capabilities.md) |
| Product flow (have / missing per step) | [`docs/01-product/product-flow.md`](docs/01-product/product-flow.md) |
| Backlog | [`docs/01-product/backlog.md`](docs/01-product/backlog.md) |
| How the Agent knows the business | [`docs/02-architecture/agent-knowledge.md`](docs/02-architecture/agent-knowledge.md) |
| Connections & Channels (overview) | [`docs/01-product/connections-and-channels.md`](docs/01-product/connections-and-channels.md) |
| Per-connection docs | [`docs/01-product/connections/`](docs/01-product/connections/) |
| Per-channel docs | [`docs/01-product/channels/`](docs/01-product/channels/) |
| Azure deploy | [`deploy/azure/README.md`](deploy/azure/README.md) |
| Agent / monorepo notes | [`AGENTS.md`](AGENTS.md) |

## shadcn/ui

```bash
npx shadcn@latest add button
```

Components land in `libs/design-system` (see `components.json`). Export them from `libs/design-system/src/index.ts` — import via `@kodem/design-system` (`@kodem/shared/ui` is an alias to the same lib).
