# Azure deploy

Kodem runs on **Azure Container Apps**, with images in **Azure Container Registry** and
data in **Azure Database for PostgreSQL Flexible Server**. There are no servers to patch,
no nginx, and no certbot: Container Apps terminates TLS and handles ingress.

## Environments and domains

There are two environments. Each one is a separate resource group with its own registry,
database and container apps.

| Environment | GitHub Environment | Resource group | App | API | Marketing |
|-------------|--------------------|----------------|-----|-----|-----------|
| `dev` | `development` | `kodem-dev-rg` | `app.dev.kodem.co.il` | `api.dev.kodem.co.il` | `dev.kodem.co.il` |
| `prod` | `production` | `kodem-prod-rg` | `app.kodem.co.il` | `api.kodem.co.il` | `kodem.co.il` |

`dev` and `prod` name the environment everywhere it matters — Azure resources, parameter
files, image tags. The GitHub Environments keep the names they were created with, because
GitHub has no way to rename one, and `deploy-dev.yml` and `deploy-prod.yml` map between
the two with the `github_environment` input. Creating GitHub Environments called `dev`
and `prod` instead is a matter of changing that input and re-running the bootstrap script
so the federated credential matches.

The hostnames live in `main.parameters.dev.json` and `main.parameters.prod.json`. Setting
the `APP_CUSTOM_DOMAIN`, `API_CUSTOM_DOMAIN` or `MARKETING_CUSTOM_DOMAIN` variable on a
GitHub Environment overrides the matching one.

## What gets created

`main.bicep` deploys everything except the resource group, the registry and the managed
identity, which the bootstrap script creates first so that CI has somewhere to push
images to and an identity that can already pull them.

| Resource | Name | Notes |
|----------|------|-------|
| Container Apps environment | `kodem-<env>-env` | Logs to the Log Analytics workspace |
| Container app | `kodem-app` | External ingress on port 3000, bound to the app domain |
| Container app | `kodem-api` | External ingress on port 3333, bound to the api domain |
| Container app | `kodem-marketing` | External ingress on port 80 (static nginx), bound to the marketing domain |
| Container app | `kodem-worker` | No ingress, pinned to one replica, `WORKER_JOBS=events`. Runs the agent, analyzes crawled pages and sends the crawl emails, so it gets the same `CONNECTION_CREDENTIALS_KEY`, AI and system mail settings as the api |
| Container app | `kodem-crawler` | No ingress. The worker image with `WORKER_JOBS=crawl`: reads customers' websites and stores their pages. Scales on CPU between `crawlerMinReplicas` and `crawlerMaxReplicas` (prod 1–4); more replicas serve more customers at once, and never read one website faster. Gets the database settings only |
| Container Apps Job | `kodem-migrate` | Manual trigger; runs `prisma migrate deploy` from the api image, started by the deploy |
| PostgreSQL flexible server | `kodem-<env>-pg-<hash>` | Public endpoint, TLS required, Azure services allowed |
| Log Analytics workspace | `kodem-<env>-logs` | |
| Managed certificate | one per custom domain | Free, issued by Container Apps, renewed automatically |
| User-assigned identity | `kodem-<env>-identity` | Created by the bootstrap script, granted `AcrPull` |
| Storage account | `kodem<env><hash>` | Only with `siteExportEnabled` (off by default). Private `site-pages` container: a copy of each customer's active website pages, for other services |

**Turning on the site export.** Set `siteExportEnabled` to `true` in the environment's
parameters file and deploy. Then grant the identity access, once per environment, as
someone who may create role assignments:

```bash
az role assignment create --role "Storage Blob Data Contributor" \
  --assignee-object-id "$(az identity show -g <resource-group> -n kodem-<env>-identity --query principalId -o tsv)" \
  --assignee-principal-type ServicePrincipal \
  --scope "$(az storage account list -g <resource-group> --query '[0].id' -o tsv)"
```

Until the role is granted the worker logs `Storage GET failed: 403` and tries again by
itself. A service that reads the files gets `Storage Blob Data Reader`, never a key.

The app domain remains the entrypoint for the authenticated SaaS UI: Next.js rewrites
`/api/*` to `http://kodem-api` over the environment's internal network, so a page load
never leaves the environment to reach the api. The api domain publishes the same api to
callers that are not the web app — integrations, webhooks, and anything talking to it
directly. The marketing domain serves the public Astro site (landings, pricing, knowledge).

Container app names deliberately have no environment suffix. They double as internal DNS
names, and the app image bakes `API_ORIGIN=http://kodem-api` at build time, so the same
image has to work in every environment. That internal hop is plain HTTP, which is why
`kodem-api` keeps `allowInsecure` on: turning it off makes the environment's proxy answer
that hop with a redirect to a hostname no certificate covers. The cost is that the api
domain answers on plain HTTP too instead of redirecting, so point clients at `https://`
explicitly.

OAuth callbacks stay on the app domain (`https://app.kodem.co.il/api/auth/...`). The
session cookies are host-only, so moving the callbacks to the api domain would leave the
browser holding cookies it never sends back to the app.

### Database migrations

Migrations run once per deploy, not on container start. `main.bicep` defines a manual
Container Apps Job, `kodem-migrate`, that runs the api image as `/entrypoint.sh migrate`
(`prisma migrate deploy`, then exit). The **Run database migrations** step in `deploy.yml`
points the job at the new image, starts it and waits for it, before the template is
applied — so before any new api or worker revision exists. A failed migration fails the
deploy with nothing rolled out and the previous revisions still serving; the step prints
the job's console logs from Log Analytics.

The api containers run with `MIGRATE_ON_START=false`, so 2–6 replicas starting together
never each run `prisma migrate deploy`. The entrypoint defaults to migrating
(`MIGRATE_ON_START` unset or `true`), which is what `docker-compose.yml` relies on locally.

The job is created by the template itself, so it does not exist on a new environment or
on the first deploy after this change. The migrate step then skips with a notice and the
deploy passes `apiMigrateOnStart=true`, which makes that one rollout migrate on api start
the old way (Prisma's advisory lock keeps it safe). Every later deploy uses the job.

To run migrations by hand (for example after restoring a backup):

```bash
az containerapp job start -n kodem-migrate -g kodem-dev-rg
az containerapp job execution list -n kodem-migrate -g kodem-dev-rg -o table
```

The job runs whatever image it was last pointed at, which is the last deployed SHA.

## One-time bootstrap

Run once per environment, with the Azure CLI logged in to the target subscription. There
are two equivalent scripts, `bootstrap-azure.sh` for bash and `bootstrap-azure.ps1` for
PowerShell; both derive the same registry name, so switching between them is safe.

```bash
az login
az account set --subscription <subscription-id>

ENVIRONMENT=dev GITHUB_REPO=<owner>/<repo> bash deploy/azure/bootstrap-azure.sh
ENVIRONMENT=prod GITHUB_REPO=<owner>/<repo> bash deploy/azure/bootstrap-azure.sh
```

Override `LOCATION`, `RESOURCE_GROUP` or `ACR_NAME` as environment variables if the
defaults (`northeurope`, `kodem-<env>-rg`, a derived globally unique registry name) don't
suit. The script is idempotent.

Before creating anything it checks that the region can host all three components for this
subscription — Container Apps, the container registry and a PostgreSQL flexible server —
and stops with the regions nearby that can if it cannot. `SKIP_REGION_CHECK=1`
(`-SkipRegionCheck`) bypasses it. The default is North Europe rather than West Europe
because West Europe has been capacity constrained for years and subscriptions are
routinely barred from creating flexible servers there.

Changing `LOCATION` for an environment that already exists means recreating it, since a
resource group cannot move; the script stops and prints the `az group delete` command
rather than half-moving anything.

On Windows, use the PowerShell port instead — it needs no bash and creates exactly the
same resources under the same names, so the two scripts are interchangeable:

```powershell
./deploy/azure/bootstrap-azure.ps1 -Environment dev  -GithubRepo <owner>/<repo>
./deploy/azure/bootstrap-azure.ps1 -Environment prod -GithubRepo <owner>/<repo>
```

Its optional parameters mirror the shell script's environment variables: `-Location`,
`-ResourceGroup`, `-AcrName`, `-GithubEnvironment`, `-AppRegistrationName`,
`-ManagedIdentityName`, `-SkipRegionCheck`.

It creates the resource group, the registry, the pull identity, and an Entra ID
application with a federated credential so GitHub Actions authenticates over OIDC — there
are no Azure passwords or publish profiles stored in GitHub. It then prints the exact
variables and secrets to add to the matching GitHub Environment (`development` for dev,
`production` for prod).

The federated credential is scoped to the GitHub Environment name. Set
`GITHUB_ENVIRONMENT` when running the script if that name ever changes, and pass the same
value as `github_environment` in the caller workflow — OIDC login fails until the subject
on both sides agrees.

### GitHub Environment configuration

Variables:

| Name | Purpose |
|------|---------|
| `AZURE_CLIENT_ID`, `AZURE_TENANT_ID`, `AZURE_SUBSCRIPTION_ID` | OIDC login |
| `AZURE_RESOURCE_GROUP` | Deployment target |
| `AZURE_CONTAINER_REGISTRY` | Registry name, without `.azurecr.io` |
| `APP_CUSTOM_DOMAIN`, `API_CUSTOM_DOMAIN`, `MARKETING_CUSTOM_DOMAIN` | Optional, override the hostnames in the parameter file |
| `PUBLIC_WHATSAPP_PHONE`, `PUBLIC_GA_MEASUREMENT_ID`, `PUBLIC_META_PIXEL_ID` | Optional, baked into the marketing image at build time |
| `POSTGRES_LOCATION` | Optional, puts the database in another region than the rest — see below |
| `POSTGRES_VERSION` | Optional, overrides the PostgreSQL major version (`16`) |
| `OAUTH_GOOGLE_CLIENT_ID`, `OAUTH_GITHUB_CLIENT_ID`, `OAUTH_FACEBOOK_CLIENT_ID` | Optional (login OAuth) |
| `OAUTH_GOOGLE_SHEETS_CLIENT_ID` | Optional; Google Sheets Connection OAuth client id |
| `OAUTH_GOOGLE_ANALYTICS_CLIENT_ID` | Optional; Google Analytics Connection OAuth client id |
| `OAUTH_GOOGLE_BUSINESS_CLIENT_ID` | Optional; Google Business Profile Connection OAuth client id |
| `OAUTH_GOOGLE_WORKSPACE_CLIENT_ID` | Optional; Google Workspace Connection OAuth client id |
| `OAUTH_META_FACEBOOK_CLIENT_ID` | Optional; Meta Facebook Connection (not login) |
| `OAUTH_META_INSTAGRAM_CLIENT_ID` | Optional; Meta Instagram Connection |
| `OAUTH_META_WHATSAPP_CLIENT_ID` | Optional; Meta WhatsApp Connection |
| `META_WHATSAPP_EMBEDDED_SIGNUP_CONFIG_ID` | Optional; Facebook Login for Business Embedded Signup config id |
| `AI_PROVIDER` | Optional (`openai`, `gemini`, `grok`, or `nvidia`). Empty keeps fact-based understanding |
| `AI_SEARCH_PROVIDER` | Set to `openai` or `gemini` for business name search in the hero/setup. If unset, setup reports that search is unavailable. `ollama` (with `OLLAMA_API_KEY`) works locally only: the deployment does not pass that key |
| `AI_SEARCH_MODEL` | Optional; model for `AI_SEARCH_PROVIDER`. Empty uses the provider default |
| `SYSTEM_MAIL_PROVIDER` | Optional (`stub` default, set `resend` for system/transactional mail) |
| `MAIL_FROM` | System From address (must be verified on Resend when using `resend`) |
| `AUDIT_MAIL_PROVIDER` | Optional (`stub` default, set `gmail` for ops/audit mail via Google Workspace) |
| `AUDIT_MAIL_FROM` | Ops From address (default `admin@kodem.co.il`) |
| `AUDIT_SMTP_USER` | Google Workspace mailbox for audit SMTP |
| `SIGNUP_ADMIN_EMAIL` | Optional; prod signup alerts (default `admin@kodem.co.il`) |
| `SUPER_ADMIN_EMAIL` | Optional; platform super-admin login (default `dev@kodem.co.il`) |

Secrets:

| Name | Purpose |
|------|---------|
| `POSTGRES_ADMIN_PASSWORD` | Flexible server administrator password |
| `JWT_SECRET` | API token signing key |
| `OAUTH_GOOGLE_CLIENT_SECRET`, `OAUTH_GITHUB_CLIENT_SECRET`, `OAUTH_FACEBOOK_CLIENT_SECRET` | Optional (login OAuth) |
| `OAUTH_GOOGLE_SHEETS_CLIENT_SECRET` | Optional; Google Sheets Connection OAuth client secret |
| `OAUTH_GOOGLE_ANALYTICS_CLIENT_SECRET` | Optional; Google Analytics Connection OAuth client secret |
| `OAUTH_GOOGLE_BUSINESS_CLIENT_SECRET` | Optional; Google Business Profile Connection OAuth client secret |
| `OAUTH_GOOGLE_WORKSPACE_CLIENT_SECRET` | Optional; Google Workspace Connection OAuth client secret |
| `OAUTH_META_FACEBOOK_CLIENT_SECRET` | Optional; Meta Facebook Connection secret |
| `OAUTH_META_INSTAGRAM_CLIENT_SECRET` | Optional; Meta Instagram Connection secret |
| `OAUTH_META_WHATSAPP_CLIENT_SECRET` | Optional; Meta WhatsApp Connection secret |
| `META_APP_SECRET` | Optional; Meta webhook signature (`X-Hub-Signature-256`) |
| `META_WEBHOOK_VERIFY_TOKEN` | Optional; Meta webhook hub.verify_token |
| `CONNECTION_CREDENTIALS_KEY` | Optional but required before using Connections in cloud; encrypts stored OAuth tokens |
| `RESEND_API_KEY` | Optional; required when `SYSTEM_MAIL_PROVIDER=resend` |
| `AI_API_KEY` | Optional; key for `AI_PROVIDER`. Empty still boots the API |
| `AI_SEARCH_API_KEY` | Optional; key for `AI_SEARCH_PROVIDER`. Empty reuses `AI_API_KEY` when `AI_SEARCH_PROVIDER` equals `AI_PROVIDER`; otherwise name search stays disabled |
| `AUDIT_SMTP_PASS` | Optional; Google app password when `AUDIT_MAIL_PROVIDER=gmail` |

OAuth values left unset fall back to placeholders so the api still boots. Connection OAuth (`OAUTH_GOOGLE_SHEETS_*`, `OAUTH_GOOGLE_ANALYTICS_*`, `OAUTH_GOOGLE_BUSINESS_*`, `OAUTH_GOOGLE_WORKSPACE_*`) stays disabled until set. Secrets cannot
be named with a `GITHUB_` prefix, which is why the OAuth ones use `OAUTH_`.

For each environment, register this redirect URI on the **Sheets** OAuth client (not login):

`https://<APP_CUSTOM_DOMAIN>/api/connections/oauth/google/google_sheets/callback`

Full Connections / Channels setup: [`docs/01-product/connections-and-channels.md`](../../docs/01-product/connections-and-channels.md).

## Deploying

| Trigger | Workflow | Environment |
|---------|----------|-------------|
| Push to `dev` | `deploy-dev.yml` | `dev`, running image is the git SHA (also tagged `dev`) |
| Tag `v-*` on `main` | `deploy-prod.yml` | `prod`, image tag `v-x.y.z` |
| Manual run | either, from the Actions tab | as above |

A production release is a tag on `main`, which needs nothing but git:

```bash
git checkout main && git pull
git tag v-1.0.0
git push origin v-1.0.0
```

Both workflows can also be started by hand from **Actions → Deploy Dev / Deploy
Production → Run workflow**, picking the branch or tag to deploy; the production one then
asks for the image tag to build. GitHub only shows that button for a workflow that is on
the repository's default branch, and it runs the workflow file as it exists at whichever
ref is picked, so both branches have to be up to date before a manual run does what the
current code says.

A tag push is refused unless it points at a commit on `main`. A manual run is not, since
it is a deliberate act by someone who already has access to the production environment,
and it is the only way to bring an environment up before its code has reached `main`.

Both call `deploy.yml`, which lints the product apps, runs every project's unit tests,
builds marketing, builds and pushes the four images (`kodem-app`, `kodem-api`,
`kodem-worker`, `kodem-marketing`) to ACR, runs database migrations through the
`kodem-migrate` job, applies the Bicep template, and then polls health on the app, api and marketing containers
until they pass. The running Container Apps revision is the git SHA, not the `dev` /
`prod` alias — reusing those tags does not make Azure pull a new image. A custom domain
that does not answer yet is reported as a warning rather
than a failed deploy, since the revision itself is fine.

Because the whole environment is described by the template, the first run provisions it
and every later run is an in-place update.

## Custom domains

Container Apps issues a free managed certificate per hostname and validates ownership
against DNS records that name the container app. Those records cannot exist before the
app does, so a new environment reaches its domains on the second deploy:

1. Deploy. The domains are skipped, because their `asuid` records do not resolve yet, and
   the job summary prints the DNS and `asuid` TXT records to create for each hostname.
   The environment is live on the generated `*.azurecontainerapps.io` FQDNs meanwhile.
2. Create those records at the DNS provider. Subdomains (`app…`, `api…`, `dev.kodem.co.il`)
   use a CNAME straight at the Container Apps FQDN — an intermediate CNAME (Cloudflare
   proxying, a traffic manager) blocks certificate issuance and every later renewal.
   The apex marketing domain (`kodem.co.il`) cannot be a CNAME; use an ALIAS/ANAME (or A)
   record instead. The TXT `asuid` record has to stay in place for as long as the domain
   is bound, not just at issuance.
3. Deploy again. The apps register the hostnames without a certificate (`Disabled`),
   the template issues named certificates (`app-kodem-co-il`, `api-kodem-co-il`, and the
   marketing host), and a second apply binds each one (`SniEnabled`). Apex marketing
   certificates use HTTP domain validation; subdomains use CNAME validation.

Nothing has to be passed for that first pass: the deploy looks up `asuid.<hostname>` and
leaves a domain off when it does not resolve, because asking for a hostname that cannot
be validated fails the whole deployment. A hostname already bound to an app stays bound
whatever the lookup says, so a resolver hiccup cannot take a live domain down.

`bindingType: 'Auto'` is not used. Auto issues its own certificate under
`<hostname>-kodem-pr-…`, and Azure allows only one managed certificate per hostname in
the environment, so declaring the named certificates at the same time fails with
`DuplicateManagedCertificateInEnvironment` or
`ExistingManagedCertificateOperationInProgress`. The named certificates stay; leftover
Auto certificates from an earlier attempt are unbound and deleted before those are
issued.

The `custom_domains` input on a manual run turns the domains off outright, which is a way
back to the generated FQDNs if a certificate goes wrong. The template owns the ingress
configuration, so running with it unchecked unbinds domains that are already live.

## PostgreSQL is not available in this region

Subscriptions are not allowed to provision flexible servers in every region, and the one
they are pointed at can also run out of capacity for a compute tier. The deployment then
fails with

```
ParameterOutOfRange: The value of the 'Version' should be in: []
```

which is Azure saying it has no server versions to offer for that subscription, region and
SKU, not that the version is wrong. Nothing in the template can be corrected to fix it.

The bootstrap script asks this before it creates anything and prints the regions that do
work, because it runs under your credentials. The deploy job cannot: the CI principal is
only a Contributor on the resource group, and the capability API answers at subscription
scope. It settles for recognising the ARM message and saying what it means. Either way the
question is the same one command:

```bash
az postgres flexible-server list-skus --location <region> -o table
```

An empty answer means the region is unavailable. Either ask Azure support to enable
flexible servers for the subscription there, or set the `POSTGRES_LOCATION` variable on
the GitHub Environment to a region that does answer. The container apps reach the database
over its public endpoint, so a different region costs latency per query rather than
connectivity — keep it in the same geography.

A non-empty answer that does not include `Standard_B1ms` means the tier is the problem
rather than the region; pick a SKU from that output and change `postgresSkuName` in
`main.parameters.<env>.json`.

## Operations

```bash
# Live logs
az containerapp logs show -n kodem-api -g kodem-dev-rg --follow

# Revisions and rollback (no rebuild, no secrets needed)
az containerapp revision list -n kodem-app -g kodem-dev-rg -o table
az containerapp ingress traffic set -n kodem-app -g kodem-dev-rg --revision-weight <previous-revision>=100

# Shell into a running replica
az containerapp exec -n kodem-api -g kodem-dev-rg --command sh

# Custom domain bindings — a bound domain has a certificateId next to its name
az containerapp show -n kodem-api -g kodem-dev-rg \
  --query properties.configuration.ingress.customDomains -o json
az containerapp env certificate list -n kodem-dev-env -g kodem-dev-rg -o table

# Connect to the database (add your IP to the firewall first)
az postgres flexible-server firewall-rule create -g kodem-dev-rg -n <server> \
  --rule-name my-ip --start-ip-address <ip> --end-ip-address <ip>
```

Rolling traffic back to an older revision is the fast path for an incident. Re-running the
deploy workflow at an older tag is the durable fix, since the next deploy overwrites
traffic weights.

## Costs

The dev defaults are the cheapest usable tier: a `Standard_B1ms` burstable PostgreSQL
server, a Basic registry, and consumption-plan container apps. The apps keep at least one
replica each, so they do not scale to zero and do not cold start. Drop `apiMinReplicas`
and `appMinReplicas` to `0` in `main.parameters.dev.json` to trade latency for cost.
