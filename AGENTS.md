# AGENTS.md

## Cursor Cloud specific instructions

Nx (v23) integrated monorepo for **Kodem**. See `.cursor/rules/nx.md` for structure standards.

### Applications

| App | Path | Stack | Dev command | URL |
|-----|------|-------|-------------|-----|
| **app** | `apps/app` | Next.js SaaS UI | `CI=true npx nx dev app` | http://localhost:3000 |
| **marketing** | `apps/marketing` | Astro marketing site | `CI=true npx nx dev marketing` | http://localhost:4321 |
| **api** | `apps/api` | NestJS backend | `CI=true npx nx serve api` | http://localhost:3333/api |
| **worker** | `apps/worker` | NestJS engine runner | `CI=true npx nx serve worker` | http://localhost:3334/worker |

The worker also crawls customers' websites. `WORKER_JOBS` chooses what an instance runs: `events`, `crawl`, or both when it is empty (local and Docker Compose). On Azure `kodem-worker` runs `events` and `kodem-crawler`, the same image, runs `crawl`. Pages are analyzed with AI by `events`, never by the crawler. With `SITE_EXPORT_CONTAINER_URL` (`siteExportEnabled` in Bicep, off by default) it also copies active pages to private Blob Storage.

### Library layout (`libs/`)

```
contracts/      shared types and interfaces (events, engines, IDs)
events/         event bus + event type constants
platform/       auth, identity, workspace, permissions, subscription, billing, catalog,
                feature-flags, notifications, usage, audit, ai (AI Gateway),
                agent, connections, channels, legal, legal-consent
workspace/      bkm (Business Knowledge Model)
modules/        crm (+ feature-leads/contacts/tasks/boards), conversations
engines/        discovery, business-intelligence, insight, recommendation, rule, learning, agent, pipeline, shared
integrations/   external adapters + OAuth
database/       prisma + repositories
design-system/  shadcn/ui components (alias also `@kodem/shared/ui`)
shared/         utils
```

Import via `@kodem/<category>/<lib>` (e.g. `@kodem/workspace/bkm`, `@kodem/modules/crm`); the full list is in `tsconfig.base.json`.

Nx tags: `scope:contracts|events|platform|workspace|module|engine|integration|database|design-system|shared` for libs, `scope:api|worker|web|marketing` for apps. Allowed dependencies between scopes are enforced by `@nx/enforce-module-boundaries` in `eslint.config.mjs`.

### Execution flow

```
Module/API → Event → Worker → Engines → BKM artifacts → Module/UI
```

### Commands

- Lint: `CI=true npx nx run-many -t lint`
- Build all: `npm run build`
- DB: `npm run db:generate` / `npm run db:migrate` / `npm run db:migrate:deploy`

### Database

- PostgreSQL via `DATABASE_URL` (Docker Compose provides Postgres locally; Azure Database for PostgreSQL Flexible Server in deployed environments).
- Optional local SQLite fallback when `DATABASE_URL` starts with `file:`.

### Docker (local smoke test)

```bash
cp .env.example .env   # edit POSTGRES_PASSWORD and JWT_SECRET
docker compose up -d --build
curl http://localhost:3000/api/health
curl http://localhost:4321/health
```

### Deploy (CI/CD)

Target is **Azure Container Apps**, images in **Azure Container Registry**, data in **Azure Database for PostgreSQL Flexible Server**. Full runbook: [`deploy/azure/README.md`](deploy/azure/README.md).

| Trigger | Workflow | Environment | GitHub Environment | App | API | Marketing |
|---------|----------|-------------|--------------------|-----|-----|-----------|
| Push to `dev` | `deploy-dev.yml` | `dev` | `development` | `app.dev.kodem.co.il` | `api.dev.kodem.co.il` | `dev.kodem.co.il` |
| Tag `v-*` on `main` | `deploy-prod.yml` | `prod` | `production` | `app.kodem.co.il` | `api.kodem.co.il` | `kodem.co.il` |

Both call `deploy.yml`: lint + marketing build → build/push four images to ACR → `az deployment group create` with `deploy/azure/main.bicep` → health check. `dev` / `prod` name the Azure resource suffix and the Bicep parameter file; the GitHub Environment holding the credentials is passed separately as `github_environment`, since GitHub Environments cannot be renamed. The hostnames live in `deploy/azure/main.parameters.<env>.json`.

**GitHub Environment variables**: `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID`, `AZURE_RESOURCE_GROUP`, `AZURE_CONTAINER_REGISTRY`, optional `APP_CUSTOM_DOMAIN`, `API_CUSTOM_DOMAIN`, `MARKETING_CUSTOM_DOMAIN`, `PUBLIC_WHATSAPP_PHONE`, `PUBLIC_GA_MEASUREMENT_ID`, `PUBLIC_META_PIXEL_ID`, `POSTGRES_LOCATION`, `POSTGRES_VERSION`, `OAUTH_*_CLIENT_ID`, `OAUTH_GOOGLE_SHEETS_CLIENT_ID`, `OAUTH_GOOGLE_ANALYTICS_CLIENT_ID`, `OAUTH_GOOGLE_BUSINESS_CLIENT_ID`, `OAUTH_GOOGLE_WORKSPACE_CLIENT_ID`, `OAUTH_META_FACEBOOK_CLIENT_ID`, `OAUTH_META_INSTAGRAM_CLIENT_ID`, `OAUTH_META_WHATSAPP_CLIENT_ID`, `META_WHATSAPP_EMBEDDED_SIGNUP_CONFIG_ID`, `SYSTEM_MAIL_PROVIDER`, `MAIL_FROM`, `AUDIT_MAIL_PROVIDER`, `AUDIT_MAIL_FROM`, `AUDIT_SMTP_USER`, `SIGNUP_ADMIN_EMAIL`, `SUPER_ADMIN_EMAIL`, optional `AI_PROVIDER` (`openai`, `gemini`, `grok`, or `nvidia`), and optional `AI_SEARCH_PROVIDER` (`openai` or `gemini`; empty disables business name search; `ollama` also exists but is local only, since deployments do not pass its `OLLAMA_API_KEY`) and `AI_SEARCH_MODEL`.

`POSTGRES_LOCATION` exists because a subscription is not allowed to provision flexible servers in every region; when it cannot, ARM reports `The value of the 'Version' should be in: []`. The deploy job recognises that message and prints what to do about it.

**GitHub Environment secrets**: `POSTGRES_ADMIN_PASSWORD`, `JWT_SECRET`, optional `OAUTH_*_CLIENT_SECRET`, `OAUTH_GOOGLE_SHEETS_CLIENT_SECRET`, `OAUTH_GOOGLE_ANALYTICS_CLIENT_SECRET`, `OAUTH_GOOGLE_BUSINESS_CLIENT_SECRET`, `OAUTH_GOOGLE_WORKSPACE_CLIENT_SECRET`, `OAUTH_META_FACEBOOK_CLIENT_SECRET`, `OAUTH_META_INSTAGRAM_CLIENT_SECRET`, `OAUTH_META_WHATSAPP_CLIENT_SECRET`, `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN`, `CONNECTION_CREDENTIALS_KEY`, `RESEND_API_KEY`, `AUDIT_SMTP_PASS`, optional `AI_API_KEY`, and optional `AI_SEARCH_API_KEY` (empty reuses `AI_API_KEY` when the search provider equals `AI_PROVIDER`).

Authentication is OIDC federated credentials — no Azure passwords in GitHub. Images are built as **linux/amd64**, which Container Apps runs natively.

**Azure bootstrap** (once per environment): `ENVIRONMENT=dev GITHUB_REPO=<owner>/<repo> bash deploy/azure/bootstrap-azure.sh`, or `./deploy/azure/bootstrap-azure.ps1 -Environment dev -GithubRepo <owner>/<repo>` on Windows — creates the resource group, registry, pull identity and OIDC app registration, then prints the GitHub configuration to apply. Keep the two scripts in sync. Default region is `northeurope`; before creating anything the script checks the subscription can provision Container Apps, the registry and PostgreSQL there, and stops with nearby regions that work if it cannot.

**Release to production:**

```bash
git checkout main && git pull
git tag v-1.0.0
git push origin v-1.0.0
```

### Caveats

- Prefix Nx with `CI=true` for non-interactive runs.
- Within `libs/design-system`, use **relative** imports between files in the same project.
- Prisma pinned to v6.
- If `npx nx` fails (missing `.nx/nxw.js`), use `node node_modules/nx/dist/bin/nx.js`.
- Next.js app image bakes `API_ORIGIN` at Docker build time: `http://api:3333` for Compose, `http://kodem-api` for Container Apps (the api container app name is its internal DNS name). The public api domain is for direct callers; the web app keeps proxying `/api/*` internally.
- Marketing image bakes `PUBLIC_SITE_URL` / `PUBLIC_API_URL` / `PUBLIC_APP_URL` / `PUBLIC_APP_SIGNUP_URL` (and optional WhatsApp / analytics IDs) at Docker build time from the environment hostnames.
- A new Azure environment reaches its custom domains on the second deploy: the first one skips a hostname whose `asuid` DNS record does not resolve yet, since those records have to name a container app that does not exist before it. See [`deploy/azure/README.md`](deploy/azure/README.md).
