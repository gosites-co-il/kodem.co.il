# Automatic First Crawl — Implementation Plan

**Goal:** The website of a new customer is crawled once by itself, up to what the plan allows.

**Spec:** `docs/superpowers/specs/2026-12-25-automatic-first-crawl-design.md`

Constraints of `2026-12-24-site-crawl.md` apply. Each task: failing test, code, passing test.

- [x] **1. Page order** (`libs/engines/site-crawl/src/lib/page-url.ts`): `pagePriority(url): 0 | 1 | 2` (business, other, blog and legal) and `byPriority(urls): string[]`. `isSuggestedPage` is priority 0. `DiscoveredPage.suggested` becomes `priority`.
- [x] **2. Request** (`SiteCrawlRepository.requestFirstCrawl({ workspaceId, baseUrl, host }, at): Promise<boolean>`): once per address; clears an unstarted request for another address. `claimDueSource` also takes `every = 'off'` with a date; `createCrawl` clears the request; `moveSchedule` accepts null.
- [x] **3. Scheduler** (`SiteCrawlScheduler`): a source with `every = 'off'` runs on every plan, takes `firstCrawlUrls`, and is never planned again. No page found: the home page alone, so that the owner sees why it failed.
- [x] **4. Trigger** (`FirstCrawl.request(workspace)` in `libs/platform/site-crawl`): skips guests, unapproved businesses and addresses with a path. Called by the worker on `workspace.created`, and on `workspace.updated` with `claimed: true`, which `claimGuestWorkspace` emits. A failure is logged and does not fail the event.
- [x] **5. Screen:** `SiteCrawlView.automatic`; a waiting and a started-by-itself message; the page is polled while waiting; preselection up to the quota.
- [x] **6. Docs:** capabilities, glossary, the crawl design.
