# Capabilities: What Exists Today

**Checked against the code:** 2026-12-24

The one place that says what Kodem can do now. Do not describe a capability as available anywhere else unless it is **Available** here. Update this file in the same change that ships or drops a capability.

Concept: [`vision.md`](../00-foundation/vision.md). Gaps per step of the flow: [`product-flow.md`](product-flow.md). What to build next: [`backlog.md`](backlog.md).

| Status | Meaning |
|--------|---------|
| **Available** | Implemented in the product |
| **At launch** | Committed for launch, not implemented yet |
| **Next** | Part of the direction, not implemented. Not part of the launch |
| **Phase two** | Planned after launch |
| **Outside the core** | Not planned as part of the product definition |

"Available" means the code exists. It does not mean every provider approval is done; see [`connections-and-channels.md`](connections-and-channels.md) for open items such as Meta App Review.

## Available

| Capability | Notes |
|------------|-------|
| Business discovery | By business name or link; the owner confirms and edits during onboarding |
| AI Agent in WhatsApp, Instagram, Messenger, Telegram | Grounded answers, handoff to a person, lead capture. Failed sends are retried, then the owner is emailed. Connecting WhatsApp or Telegram also configures the Channel; Instagram and Messenger need it configured separately, or replies fail |
| Website pages | When a new customer approves the business, the website is crawled once by itself, up to what the plan allows. The owner can also pick pages by the site map, add missing or external pages, and see what was read at `/workspace/business/pages`. Crawls run in the background and email the members when they end. Paid plans can merge and crawl on a schedule. AI suggests facts from the pages; the owner approves them. Pages built only by JavaScript are not read. Quotas are temporary |
| Business knowledge | Owner and Admin confirm, correct, add and remove the facts the Agent answers from, on the business profile page |
| Agent controls | Off until the owner tries the agent and turns it on; then on/off per Workspace, Channel and conversation; custom handoff message |
| Try your Agent | Chat with the Agent before connecting a Channel |
| Conversations inbox | All channels, plus a public lead form (`/f/<slug>`) |
| CRM | Leads with the Workspace's own stages, contacts, groups, custom fields, boards, CSV import. Tasks have a title and status only in the UI |
| Insights and Recommendations | Rule-based: business understanding, knowledge gaps, weekly Agent activity; one primary Recommendation |
| Email Channel | Send and receive. The Agent does not answer email |
| Connections | Google Workspace, Sheets, Analytics, Business Profile; Facebook, Instagram, WhatsApp; Telegram |

## At launch

| Capability | What exists now |
|------------|-----------------|
| Automatic follow-ups | Nothing |
| Appointment booking | Calendar permissions are declared on the Google connection; there is no booking |
| Digital card | Module id in the catalog and a "בקרוב" menu item |
| AI content creation | Nothing |

## Next

| Capability | What exists now |
|------------|-----------------|
| Ad measurement (ROAS) | UTM source is stored on conversations and leads. No ad spend: Google Ads is `coming_soon` |
| Automation rules | The Rule Engine is a stub |
| Learning from outcomes | The Learning Engine is a stub |
| Web Chat, SMS and Phone Channels | `coming_soon` in the catalog |
| Microsoft 365, Slack, Zoom Connections | `coming_soon` in the catalog |

## Phase two

| Capability | What exists now |
|------------|-----------------|
| White label for agencies | Nothing |
| AI sales training | Nothing |

## Outside the core

| Capability | What exists now |
|------------|-----------------|
| Product catalog | Nothing |
| SEO tools | Nothing |
| Landing pages, brochure sites | Nothing |
| Campaign management | Module id, contract type and a "בקרוב" menu item |

## Known gaps between marketing and product

The marketing site and the price list (`libs/contracts/src/lib/pricing.ts`) were not changed together with this document. They present capabilities that do not exist yet as included. Decision (2026-12-23): leave the site and the price list as they are for now.

| Plan | Ready at launch | Listed in the plan, not ready at launch |
|------|-----------------|------------------------------------------|
| Starter | Follow-ups, appointments, digital card | Landing page |
| Growth | AI content creation | ROAS dashboard, landing pages |
| Pro | | White label and AI sales training (phase two), landing pages and brochure site, full site analytics |

Site copy also promises ROAS and campaigns to old leads, which are not in the launch, and calendar sync, whose place in appointment booking is not designed yet.

Before launch, everything in the last column needs to be marked as coming soon or removed.
