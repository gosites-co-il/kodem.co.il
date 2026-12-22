# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Primary:** small businesses in Israel whose customers contact them by message (WhatsApp, Instagram, Messenger)
- **Secondary:** agencies and account managers who handle leads for such businesses, one workspace per client

Situation: the owner is busy doing the work. Replies come late or not at all, and customers go elsewhere.

## Product Purpose

KODEM (Kodem) is an AI agent that knows the business, answers every customer on its behalf, and turns conversations into leads.

> Kodem הוא סוכן AI שמכיר את העסק שלך, עונה לכל לקוח בשמך, והופך שיחות ללידים.

The concept is defined in [`docs/00-foundation/vision.md`](docs/00-foundation/vision.md). This file follows it.

Success means customers get a right answer in time, conversations become leads, and the owner knows the one next step that would improve both.

## Positioning

The agent is the product. Understanding the business is what sets it apart from a generic bot. CRM and the conversations inbox are where the owner sees the results and continues the work; insights show what to improve.

Kodem is not a generic chatbot, a stand-alone CRM, a reporting tool or an all-in-one marketing suite.

## Operating Context

- Hebrew-first, RTL web product (`apps/app` SaaS UI and `apps/marketing` public site)
- Workspace-centric multi-user product with roles (owner, admin, member, viewer)
- Monorepo: marketing site, SaaS app, API, and worker share one product and one design system
- Typical flow: Kodem learns the business → the owner connects a channel → the agent answers customers → leads open in the CRM → insights show what to improve

## Capabilities and Constraints

What exists today, what is next and what is outside the core is listed in one place: [`docs/01-product/capabilities.md`](docs/01-product/capabilities.md).

- **Core:** agent in messaging channels, business understanding, conversations inbox, CRM and leads, insights, connections
- **At launch:** follow-ups, appointment booking, digital card, AI content creation
- **After launch:** ad measurement
- **Phase two:** white label, AI sales training
- **Outside the core:** product catalog, SEO, landing pages

**Technical / product facts from the codebase (preserve):**

- Apps: `apps/marketing` (Astro, public), `apps/app` (Next.js SaaS), `apps/api`, `apps/worker`
- Shared design system and shared design surface across apps; single root product authority
- Auth: email/password and OAuth; workspace setup / onboarding gates
- CRM domain concepts include Lead, Contact, Customer, Company, Task, Activity
- Do not invent shipping claims for modules or integrations that are still roadmap or `coming_soon` in catalog/UI
- Marketing pricing and comparison copy may differ from platform plan catalog — treat plan details as undecided unless confirmed in product/billing source of truth

**Undecided / open:**

- Exact English-market priority (product UI and marketing are Hebrew-first today)
- The order in which the launch capabilities are built
- How the price list presents what it includes but will not be ready at launch (see `capabilities.md`)

## Brand Commitments

- Name: **KODEM** / **Kodem** (domains include `kodem.co.il`, `app.kodem.co.il`)
- Voice (from existing product/marketing direction): direct, practical, Israeli SMB-facing; prefer honest capability claims over aspirational feature lists
- Visual identity and design tokens live in the shared design system — product truth here does not define palette/typography

## Evidence on Hand

- Real product surfaces and module scaffolding in `apps/app` and marketing module pages under `apps/marketing`
- Testimonials: intentionally empty in marketing — **do not fabricate**
- Case studies: absent — **do not fabricate**
- Product screenshots: placeholders in marketing — **do not fabricate** live product proof
- Privacy/terms pages exist as placeholders until legal copy is published

## Product Principles

1. **The agent comes first** — a right answer to a customer is worth more than another screen.
2. **Everything serves the conversation** — CRM, insights and connections exist to answer customers and turn conversations into leads and sales, not as separate products.
3. **Shared design system across apps** — marketing and SaaS share visual and interaction language; avoid one-off UI worlds per app.
4. **Do not invent proof** — no fake testimonials, metrics, screenshots, or “available now” claims for unshipped modules.
5. **Hebrew-first, RTL-correct** — copy and layout must work for Israeli SMB and agency users before assuming EN parity.
