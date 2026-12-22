# Kodem Product Definition

Version: 1.1

The concept is defined in `docs/00-foundation/vision.md`. If this file disagrees with it, the vision wins.

---

# Mission

Kodem is an AI agent that knows the business, answers every customer on its behalf, and turns conversations into leads.

It learns the business over time, builds a Business Knowledge Model (BKM), and uses it to answer correctly and to show the owner what to improve.

---

# Vision

Every small business should be able to answer every customer, right away and correctly.

Not a generic chatbot.

Not a reporting tool.

Not a stand-alone CRM.

An agent that understands the business, does the answering, and hands over to a person when it should.

---

# Product Philosophy

The Agent is the product. Business Knowledge is what makes it good.

Every action performed inside the platform should increase the platform's understanding of the business.

The longer a business uses Kodem, the more customers the Agent can answer on its own.

---

# Core Principles

## Business First

Everything revolves around the business.

Not around users.

Not around modules.

Not around databases.

The Workspace represents the business.

---

## Business Knowledge is the Core Asset

Business Knowledge is more valuable than raw data.

Raw data is temporary.

Knowledge becomes part of the business memory.

Every module contributes to Business Knowledge.

Every engine consumes and enriches Business Knowledge.

---

## AI Assists, It Does Not Decide

AI generates observations, insights and recommendations, and the Agent answers customers from Business Knowledge.

The Agent does not decide for the business: without a grounded answer it hands off to a person.

Business rules always remain deterministic.

The user always has the final decision.

---

## Event Driven

Everything meaningful generates an Event.

Events become the timeline of the business.

Events feed the Engines.

Events improve the Business Knowledge Model.

---

## Progressive Intelligence

The first day Kodem knows very little.

Every interaction improves the Business Knowledge Model.

Every connected integration improves understanding.

Every recommendation improves future recommendations.

---

## Self-Service First

The product is PLG.

Users should discover value with minimal setup.

The onboarding experience should generate the first Business Knowledge automatically.

---

## Modular Platform

Capabilities are delivered through Modules.

Core modules are always available.

Premium modules extend the platform.

Modules never own the business.

They provide capabilities to the Workspace.

---

# Product Structure

Kodem consists of four layers.

Platform

↓

Workspace

↓

Business Knowledge

↓

Modules

The user interacts with modules.

Modules interact with Business Knowledge.

Business Knowledge is maintained by Engines.

---

# Platform

The Platform provides shared capabilities.

Examples:

- Authentication
- Subscription Management
- AI Gateway
- Module Catalog
- Integration Catalog
- Feature Flags
- Logging
- Monitoring
- Usage Tracking

---

# Workspace

A Workspace represents a business.

Everything inside Kodem belongs to a Workspace.

A Workspace owns:

- Business Profile
- Members
- Permissions
- Business Knowledge
- Events
- Assets
- Module Configuration
- AI Configuration

---

# Modules

Modules provide business capabilities.

Examples:

Core Modules

- CRM
- Conversations
- Knowledge
- Insights

At launch

- Automation (follow-ups)
- Booking
- Digital Card
- AI content creation

After launch

- Ad measurement

What exists today is listed in `docs/01-product/capabilities.md`.

Modules never become the source of truth.

Business Knowledge is always the source of truth.

---

# Business Knowledge Model (BKM)

The Business Knowledge Model represents Kodem's understanding of a business.

It evolves continuously.

It stores:

- Facts
- Relationships
- Goals
- Audience
- Products
- Services
- Observations
- Patterns
- Hypotheses
- Insights
- Recommendations

The BKM is the intelligence layer of the platform.

---

# Engines

Engines continuously improve the Business Knowledge Model.

Current Engines:

- Discovery Engine
- Learning Engine
- Insight Engine
- Recommendation Engine
- Rule Engine
- Agent Engine
- Business Intelligence Engine

Future engines can be added without changing the platform architecture.

---

# Success Metric

The success of Kodem is NOT measured by:

- Number of features
- Number of reports
- Number of dashboards

The success of Kodem is measured by:

- Customers answered correctly without a handoff
- Conversations that became leads
- Better business outcomes

---

# Golden Rule

Whenever implementing a new feature ask:

"Does this help the Agent answer, help the business sell, or show the owner what to do next?"

If the answer is no, reconsider the implementation.