# Kodem Glossary

Version: 1.1

---

# Purpose

This glossary defines the official language of the Kodem platform.

All code, documentation, prompts, comments, pull requests and architectural discussions should use these terms consistently.

Avoid introducing synonyms when an official term already exists.

This is the only glossary. What Kodem is, is defined in `docs/00-foundation/vision.md`.

---

# Agent

The AI agent that answers a business's customers in its Channels, on the business's behalf.

The Agent answers only from the Business Knowledge Model. Without a grounded answer it performs a Handoff.

In Hebrew: סוכן. Do not call it "bot" in product or docs.

The Agent Engine decides the reply. The Agent is what the customer meets.

---

# Billing Record

One charge to a Workspace, together with the document (invoice, receipt or credit note) issued for it.

A platform admin enters it by hand. It is a record only: it does not collect money or issue a document.

In Hebrew: חיוב.

---

# Handoff

Passing a conversation from the Agent to a person, because the Agent has no grounded answer, the customer asked for a person, or the message is not text.

---

# Conversation

A thread of messages with one customer in one Channel, or a submission of the public lead form. A Conversation may open a Lead.

---

# Lead

A person or organization that has expressed interest in the business.

Leads come from Conversations, the public form, imports, or manual entry. A Lead may later become a Customer.

---

# Contact

A person known by the business. A Contact may exist without becoming a Customer.

---

# Customer

A Contact who has completed at least one successful business transaction.

---

# Company

A business entity associated with one or more Leads, Contacts or Customers.

---

# Task

A unit of work assigned to a Member. Created manually or automatically.

---

# Activity

A meaningful interaction related to a business object, such as a call, a message, a meeting or a note.

---

# Platform

The global SaaS platform operated by Kodem.

The Platform owns:

- Authentication
- Subscription Management
- AI Gateway
- Module Catalog
- Integration Catalog
- Shared Infrastructure
- Global Configuration

The Platform is NOT a Workspace.

There is only one Platform.

---

# Workspace

A Workspace represents a single business.

Everything owned by a customer belongs to a Workspace.

Examples:

- Business Profile
- Members
- Events
- Assets
- Business Knowledge
- Modules
- AI Configuration

A Workspace is the primary tenant of the platform.

---

# Member

A Member is a user inside a Workspace.

A Member always belongs to a Workspace.

Examples:

- Owner
- Manager
- Employee
- Marketing Manager

Users may belong to multiple Workspaces.

Members do not.

---

# User

A User represents a person authenticated by the Platform.

Users can belong to multiple Workspaces.

Permissions are granted through Membership.

---

# Business Profile

The structured identity of the business.

Includes:

- Name
- Brand
- Industry
- Website
- Contact Details
- Locations
- Social Accounts

The Business Profile describes who the business is.

---

# Business Candidate

A business that the name search found, before the guest confirms it.

A Business Candidate is a suggestion only. It is not a Workspace and not a Lead.

It becomes a Business Profile only after the guest selects it.

---

# Site Source

A place Kodem reads a business's own content from: its website, or a single external page (such as a landing page) the business owns or may use.

A Site Source belongs to a Workspace. It is not a Connection: it needs no provider account.

---

# Site Crawl

One run that reads selected pages of a Site Source and stores their text as versioned raw data.

A Site Crawl does not change the active pages until it is published. What it finds enters the Business Knowledge Model as unverified knowledge only.

The first Site Crawl of a new customer's website starts by itself when the business is approved, up to what the plan allows.

In Hebrew: סריקת אתר. The program that reads the pages is KodemBot.

---

# Business Knowledge Model (BKM)

The most valuable asset in Kodem.

The Business Knowledge Model represents everything the platform knows about a business.

It evolves continuously.

It includes:

- Facts
- Relationships
- Goals
- Products
- Services
- Audience
- History
- Observations
- Patterns
- Hypotheses
- Insights
- Recommendations

Every interaction should enrich the BKM.

The BKM is always the source of truth.

---

# Event

An immutable record describing something that happened.

Examples:

Lead.Created

Campaign.Published

BusinessProfile.Updated

Recommendation.Accepted

Events drive the entire platform.

---

# Event Stream

The chronological history of all events inside a Workspace.

Engines consume Event Streams.

---

# Engine

An Engine analyzes Business Knowledge and Events.

Engines produce intelligence.

Engines never own data.

Current engines:

- Discovery
- Learning
- Insight
- Recommendation
- Rule
- Agent
- Business Intelligence

Future engines may be added.

---

# Module

A Module provides business capabilities.

Modules consume Business Knowledge.

Modules never become the source of truth.

Examples:

CRM

Conversations

Knowledge

Insights

Modules may be included in subscription plans or purchased separately.

---

# Digital Card

The public digital identity page of a business. It belongs to a Workspace and can open Conversations and Leads. Planned for launch.

---

# Insight

An explanation.

An Insight answers:

"What is happening?"

Examples:

Lead conversion decreased.

Traffic increased from Google.

Response time improved.

Insights explain reality.

---

# Recommendation

An action.

A Recommendation answers:

"What should the business do next?"

Every Recommendation should include:

- Reason
- Priority
- Expected Impact

---

# Observation

A detected fact.

Examples:

Traffic increased.

Sales decreased.

New visitors doubled.

Observations may later become Insights.

---

# Hypothesis

A possible explanation.

Hypotheses require validation.

They should never be presented as facts.

---

# Confidence

How certain the platform is about an Observation, Hypothesis or Insight. It may change as more information arrives.

---

# Automation terms

- **Trigger:** an occurrence that can start a Workflow
- **Workflow:** a sequence of Actions that runs after a Trigger
- **Action:** one step in a Workflow, such as creating a Task or sending a message

These name a planned capability. See `docs/01-product/capabilities.md`.

---

# Metric

A measurable business value, such as new Leads or response time. A **KPI** is a Metric measured against a goal.

---

# Dashboard

The main Workspace screen: business understanding, Insights, the primary Recommendation and Agent activity.

---

# Rule

A deterministic business rule.

Rules are not AI.

Examples:

Notify owner when lead value exceeds threshold.

Mark recommendation as stale after 30 days.

---

# AI Gateway

The platform abstraction responsible for AI providers.

The AI Gateway hides provider implementation details.

Supported providers may include:

- OpenAI
- Gemini
- Claude
- Azure OpenAI

Future providers can be added without changing business logic.

---

# AI Strategy

Defines how a Workspace consumes AI.

Possible strategies:

Platform Managed

Preferred Provider

Bring Your Own AI

Future strategies may be added.

---

# Connection

A configured integration between a Workspace and an external provider.

Examples:

Google Analytics

Google Ads

Meta

WhatsApp

Search Console

A Connection belongs to a Workspace.

Connections use Integrations (adapters). Settings and onboarding חיבורים share the same catalog.

---

# Channel

A communication medium through which a business talks to customers and contacts.

Examples:

WhatsApp

Email

Instagram

Facebook Messenger

SMS

Web Chat

A Channel is not a Connection. Email Channel ≠ Gmail Connection — a Channel may be backed by one or more Connections (e.g. Email ← Gmail / Outlook / SMTP).

Channels are used by CRM, Campaigns, and Conversations. They must not embed provider-specific logic.

---

# Integration

A reusable connector implemented by the Platform.

Integrations are shared across all Workspaces.

Connections use Integrations.

---

# Asset

A digital resource owned by a Workspace.

Examples:

Logo

Images

Documents

Videos

---

# Subscription

The commercial agreement between a Workspace and the Platform.

Subscriptions determine:

- Enabled Modules
- AI Strategy
- Usage Limits
- Feature Access

---

# Plan

A predefined subscription offering.

Examples:

Free

Starter

Growth

Pro

---

# Feature Flag

A platform-controlled capability toggle.

Feature Flags are managed globally.

---

# Workspace Configuration

Settings specific to a Workspace.

Examples:

Language

Timezone

Currency

Notifications

AI Settings

Brand Settings

---

# Source of Truth

The authoritative representation of business knowledge.

In Kodem:

Business Knowledge Model is always the Source of Truth.

Modules are never the Source of Truth.

---

# Golden Language Rules

Say:

Workspace

Never:

Customer Database

---

Say:

Business Knowledge Model

Never:

Internal Cache

---

Say:

Engine

Never:

Background Service

---

Say:

Module

Never:

Feature Group

---

Say:

Connection

Never:

OAuth Record

---

Say:

Platform

Never:

Backend

---

# Final Principle

If a new concept is introduced, add it to this glossary before implementing it.
