# Kodem Architecture - Engines Model

**Version:** 1.2.0  
**Status:** Draft  
**Source of Truth:** Constitution + Product Principles

---

# 0. Core Idea

Kodem is not a monolithic system.

It is a set of independent engines that continuously build understanding of a business and convert it into action.

Each engine has a single responsibility.

All engines operate on the same underlying data model: the Workspace.

---

# 1. High-Level Architecture

## Engines Pipeline

```
Data Sources → Discovery Engine → Business Knowledge → Intelligence Engines → Actions
```

---

## Engines

Every engine is an Nx library under `libs/engines/<name>` (alias `@kodem/engines/<name>`) and implements the `Engine<Input, Output>` contract from `@kodem/contracts`, returning an `EngineResult`.

| Engine | Library | Status |
|--------|---------|--------|
| Discovery | `libs/engines/discovery` | Implemented: website + social/business-profile providers, fact merging, profile assembly |
| Business Intelligence | `libs/engines/business-intelligence` | Implemented: discovery + AI understanding → business report |
| Insight | `libs/engines/insight` | v0: deterministic insights from the profile and event count |
| Recommendation | `libs/engines/recommendation` | v0: one primary action + alternatives |
| Agent | `libs/engines/agent` | Implemented: grounded customer replies, handoff, lead details |
| Rule | `libs/engines/rule` | Stub |
| Learning | `libs/engines/learning` | Stub |
| Pipeline | `libs/engines/pipeline` | Orchestrates discovery → insight → recommendation for the worker |

`libs/engines/shared` re-exports the engine contracts.

Events and the Business Knowledge Model are **not** engines — see sections 3 and 4.

---

# 2. Discovery Engine

## Responsibility

The Discovery Engine is responsible for understanding a business from external and internal sources.

---

## Inputs

- Website
- Public social pages (Facebook, Instagram, LinkedIn, TikTok, X)
- Google Business Profile
- User input
- Initial onboarding answers

---

## Outputs

- Initial Business Profile (v0)
- Extracted services
- Business classification
- Communication channels
- Hypotheses about the business

---

## Implementation

Source providers live in `providers/`. Their facts are merged (`domain/merge-engine.ts`) and assembled into a profile (`domain/profile-assembler.ts`). `application/discovery-runner.ts` runs a full discovery and publishes discovery events through a `DiscoveryEventPublisher`.

---

## Key Principle

> The system must understand the business before asking the user questions.

---

# 2a. Business Intelligence Engine

## Responsibility

Turns a discovery run into a business report used during workspace setup.

---

## Flow

1. Runs the Discovery Engine.
2. Normalizes the result into a discovery context.
3. Asks the AI Gateway (`@kodem/platform/ai`) for a structured understanding, recommendations and follow-up questions. Invalid or missing AI output falls back to a fact-based understanding.
4. Builds a `BusinessReport` (facts, understanding, recommendations, questions, confidence).

---

## Callers

`libs/platform/workspace` (business intelligence / discovery services), reached from the API during setup.

---

# 2b. Agent Engine

## Responsibility

Answers a customer message from what Kodem knows about the business, says when it does not know, and picks up lead details. This is the engine customers meet.

---

## Flow

1. An inbound message is stored and `message.received` is emitted.
2. The worker calls `ChannelAgentService` (`libs/platform/agent`), which checks the owner's settings and the conversation status.
3. The engine gets the business facts, the knowledge, recent history and the message, and returns a reply with its sources, or a handoff.
4. The service sends the reply, records it, emits an Event, and creates or updates the Lead.

If a reply cannot be sent, the worker tries again after 10 seconds, 1 minute and 5 minutes (`REPLY_RETRY_DELAYS_MS`). When the last retry fails, the owner gets an email and `message.failed` is emitted. A reply that was delivered but could not be saved is never sent again, and a retry stops if a person answered in the meantime.

Images, voice notes, files and conversations with too many replies in an hour go to a person.

---

## Callers

- `libs/platform/agent`: customers in WhatsApp, Instagram, Messenger and Telegram, from the worker
- `libs/platform/workspace` (`agent-try.service.ts`): the owner trying the Agent, from the API

---

## Key Principle

> Grounded or handed off. The Agent never guesses.

---

# 3. Events (system backbone, not an engine)

## Responsibility

Events capture everything that happens in the system.

---

## Implementation

- `libs/events`: `KodemEventBus` and the `EVENT_TYPES` constants.
- `libs/database`: `PrismaEventStore` persists events with a processing status.
- `apps/worker`: polls pending events and runs the engine pipeline.

---

## Events Include

- Workspace created / updated
- Lead created / converted
- Task completed
- Connection connected / disconnected
- Message sent / received
- Insight / recommendation generated

---

## Key Principle

> Everything meaningful becomes an Event.

---

# 4. Business Knowledge Model (library, not an engine)

## Responsibility

The Business Knowledge Model maintains the evolving understanding of the Workspace.

---

## It Aggregates

- Business Profile
- Events
- Observations
- Hypotheses
- Insights

---

## Implementation

`libs/workspace/bkm` (`@kodem/workspace/bkm`) currently maps engine drafts into stored insights and recommendations (`toInsight`, `toRecommendation`) and prioritizes them (`prioritize`). The worker persists the result through `@kodem/database` repositories.

---

## Output

- Business Knowledge (logical model, not necessarily a graph DB)
- Context for all AI systems

---

## Key Principle

> The system does not store data — it builds understanding.

---

# 5. Insight Engine

## Responsibility

Transforms Business Knowledge into meaningful insights.

---

## Inputs

- Business Profile
- Event count / Events
- Rules
- AI analysis

---

## Outputs

- Insights (3–5 in WOW stage)
- Explanations
- Confidence score

---

## Insight Structure

Each Insight MUST include:

- What is happening (`what`)
- Why it matters (`why`)
- Supporting data (`supportingData`)
- Optional confidence (`confidence`)

---

## Key Principle

> Insights explain reality.

---

# 6. Recommendation Engine

## Responsibility

Transforms Insights into actionable next steps.

---

## Inputs

- Insights
- Business context
- Rules

---

## Outputs

- Single primary recommendation (WOW stage)
- Alternatives (not shown during the WOW stage)
- Expected impact

---

## Key Principle

> Recommendations define what to do next.

---

# 7. Rule Engine

## Responsibility

Evaluates deterministic business logic.

---

## Examples

- If response time > X → trigger insight
- If no CTA detected → generate recommendation
- If lead created → create task

---

## Key Principle

> Rules are deterministic; insights are interpretative.

---

# 8. Learning Engine

## Responsibility

Continuously improves Business Knowledge over time.

---

## Learns from:

- User behavior
- Event patterns
- Integration data
- Outcomes of recommendations

---

## Output

- Updated hypotheses
- Improved confidence scores
- Better recommendations over time

---

## Key Principle

> The system becomes smarter with usage.

---

# 9. Engine Interaction Model

## Runtime flow (as implemented)

```
API emits Event ──▶ Event Store (pending)
                         │  worker polls
                         ▼
          runEnginePipeline()  (@kodem/engines/pipeline)
            workspace.created → Discovery (unless setup already built the profile)
            profile exists    → Insight → Recommendation
                         ▼
          drafts → @kodem/workspace/bkm → @kodem/database
```

The worker (`apps/worker/src/app/event-processor.service.ts`) runs the pipeline; engines return drafts and never persist.

## Target flow

1. Discovery Engine builds initial understanding
2. Events capture activity
3. Business Knowledge aggregates everything
4. Insight Engine interprets reality
5. Recommendation Engine suggests action
6. Learning Engine improves future cycles

---

# 10. Critical Architectural Rules

## 10.1 No Engine Overlap

Each engine MUST have a single responsibility.

---

## 10.2 No Direct UI Logic

Engines MUST NOT know about UI.

They only produce structured outputs.

---

## 10.3 Event-Driven System

All engines react to Events, not direct function calls.

---

## 10.4 Business Knowledge is Central

All engines read from and write to Business Knowledge.

---

## 10.5 No Hard Dependency on AI

AI is a tool inside engines, not an engine itself. Access goes through the AI Gateway, and every AI step needs a deterministic fallback.

---

# 11. WOW Flow Dependency

The WOW experience depends on:

- Discovery Engine → understanding
- Insight Engine → interpretation
- Recommendation Engine → action

If any of these fail → WOW fails.

---

# 12. Minimum Viable Engine Set (MVP)

To launch Kodem, only these are required:

- Discovery Engine
- Event system
- Agent Engine
- Insight Engine (v0 rules)
- Recommendation Engine (single action logic)

Optional later:

- Learning Engine (advanced)
- Rule Engine (full system automation)
