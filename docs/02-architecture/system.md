# Kodem System Architecture

Version: 1.0

---

# Purpose

This document defines the architecture of the Kodem platform.

It is the single source of truth for architectural decisions.

Every major implementation should align with the principles defined here.

When architecture and implementation diverge, architecture must be reviewed before code is changed.

---

# Vision

Kodem is an AI agent that knows the business, answers every customer on its behalf, and turns conversations into leads. The concept is defined in [`../00-foundation/vision.md`](../00-foundation/vision.md).

Unlike a generic bot or a traditional CRM, Kodem builds a continuously evolving understanding of each business, and the Agent answers from it.

This understanding is represented by the Business Knowledge Model (BKM).

Everything in the platform exists to improve that understanding.

---

# Core Design Principles

## Platform First

Kodem is a multi-tenant SaaS platform.

The Platform provides shared capabilities.

Businesses operate inside isolated Workspaces.

---

## Workspace Centric

Everything belongs to a Workspace.

The Workspace represents a single business.

Modules, Events, Members, Assets and Business Knowledge all belong to the Workspace.

---

## Business Knowledge First

Business Knowledge is the core asset of Kodem.

Data is temporary.

Knowledge compounds.

Every interaction should improve the Business Knowledge Model.

---

## Intelligence Before Interfaces

Users do not interact directly with Engines.

Users interact with Modules.

Modules consume intelligence produced by Engines.

---

## Event Driven

Every meaningful business action generates an Event.

Events drive platform intelligence.

Events are immutable.

---

## AI is Infrastructure

AI providers are implementation details.

Business logic must never depend on a specific AI model.

All AI interactions happen through the AI Gateway.

---

# High Level Architecture

```mermaid
flowchart TD

Platform

Platform --> Workspace

Workspace --> BusinessKnowledge

BusinessKnowledge --> Engines

Engines --> Modules

Modules --> Users

Platform --> AI Gateway

Platform --> Integrations

AI Gateway --> Engines

Integrations --> BusinessKnowledge
```

---

# Platform Layer

The Platform is responsible for global services shared by every Workspace.

Responsibilities:

- Authentication
- Authorization
- Subscription Management
- Module Catalog
- Integration Catalog
- AI Gateway
- Feature Flags
- Usage Tracking
- Logging
- Monitoring
- Notifications
- Global Configuration

The Platform never stores business-specific logic.

---

## Platform Rules

There is exactly one Platform.

The Platform owns infrastructure.

The Platform never owns business data.

---

# Workspace Layer

A Workspace represents one business.

Everything owned by a customer belongs to exactly one Workspace.

A Workspace contains:

- Business Profile
- Members
- Permissions
- Business Knowledge
- Events
- Assets
- Module Configuration
- AI Configuration

---

## Workspace Rules

Everything belongs to a Workspace.

Workspace isolation is mandatory.

No Workspace may access another Workspace's data.

---

# Business Knowledge Model (BKM)

The Business Knowledge Model is the intelligence layer of Kodem.

It represents everything the platform knows about a business.

Examples:

- Facts
- Relationships
- Goals
- Products
- Services
- Customers
- Audience
- Observations
- Hypotheses
- Insights
- Recommendations

The BKM continuously evolves.

It is never considered complete.

---

## BKM Rules

Business Knowledge is always the source of truth.

Modules never own business knowledge.

Engines continuously enrich Business Knowledge.

---

# Engines

Engines continuously analyze Business Knowledge and Events.

Current Engines:

- Discovery Engine
- Learning Engine
- Insight Engine
- Recommendation Engine
- Rule Engine

Future engines may be added without changing platform architecture.

---

## Engine Responsibilities

Read Business Knowledge.

Analyze Events.

Generate Observations.

Generate Insights.

Generate Recommendations.

Update Business Knowledge.

---

## Engine Rules

Engines never know UI.

Engines never know HTTP.

Engines never know React.

Engines never depend on Nest Controllers.

Engines must remain reusable.

---

# Modules

Modules provide business capabilities.

Examples:

- CRM
- Conversations
- Knowledge
- Insights

What exists and what is next: [`../01-product/capabilities.md`](../01-product/capabilities.md).

Modules expose capabilities.

Modules never own business knowledge.

---

## Module Rules

Modules consume Business Knowledge.

Modules create Events.

Modules never duplicate platform intelligence.

---

# Event Architecture

Events are immutable records describing business activity.

Examples:

Lead.Created

Lead.Qualified

Campaign.Published

Recommendation.Accepted

BusinessProfile.Updated

Events become the historical memory of the Workspace.

---

## Event Flow

```mermaid
sequenceDiagram

User->>Module: Action

Module->>API: Request

API->>Event Store: Create Event

Event Store->>Worker: Dispatch

Worker->>Engine: Process

Engine->>Business Knowledge: Update

Business Knowledge->>Module: Refresh View
```

---

# AI Architecture

AI is accessed only through the AI Gateway.

The Gateway selects providers according to Workspace strategy.

Strategies:

- Platform Managed
- Preferred Provider
- Bring Your Own AI

Future strategies can be added without affecting Engines.

---

## AI Rules

AI never defines business rules.

AI produces structured outputs.

Business logic remains deterministic.

---

# Data Ownership

Platform owns:

- Infrastructure
- AI
- Integrations
- Authentication

Workspace owns:

- Business Data
- Events
- Business Knowledge
- Assets
- Configuration

Modules own:

Nothing.

Modules expose functionality.

Business Knowledge remains the source of truth.

---

# Request Lifecycle

User

↓

Module

↓

API

↓

Event

↓

Worker

↓

Engine

↓

Business Knowledge

↓

Module Refresh

---

# Nx Mapping

```text
apps/
  app/            Next.js SaaS UI (proxies /api/* to the API)
  marketing/      Astro marketing site
  api/            NestJS API
  worker/         NestJS event processor; the only place the engine pipeline runs
  *-e2e/          end-to-end test projects

libs/
  contracts/      shared types and interfaces (events, engines, IDs)
  events/         event bus + event type constants
  platform/       auth, identity, workspace, permissions, subscription, billing,
                  catalog, feature-flags, notifications, usage, audit,
                  ai (AI Gateway), agent, connections, channels, legal, legal-consent
  workspace/
    bkm/          Business Knowledge Model mapping and prioritization
  modules/
    crm/          CRM (+ feature-leads, feature-contacts, feature-tasks, feature-boards)
    conversations/
  engines/        discovery, business-intelligence, insight, recommendation,
                  rule, learning, agent, pipeline, shared
  integrations/   external provider adapters and OAuth
  database/       Prisma schema, client and repositories
  design-system/  shadcn/ui components (also aliased as @kodem/shared/ui)
  shared/
    utils/
```

Import aliases are defined in `tsconfig.base.json` (`@kodem/<category>/<lib>`). Dependency rules between these groups are enforced by `@nx/enforce-module-boundaries` in `eslint.config.mjs`.

---

# Architecture Constraints

The following are forbidden:

- Business logic inside UI
- Engine logic inside Controllers
- Direct Engine calls from UI
- Business logic inside AI prompts
- Modules owning business knowledge
- Workspace-to-Workspace communication

---

# Guiding Question

Before implementing any feature ask:

Does this improve the platform's understanding of the business?

If not, reconsider the implementation.