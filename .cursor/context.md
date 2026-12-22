# Kodem System Context

Version: 1.0

---

# Purpose

This file defines the current state of the Kodem project.

It provides working context for AI agents (Cursor) during development.

Unlike architecture or rules, this file is dynamic.

It should be updated as the system evolves.

---

# System Overview

Kodem is an AI agent that knows the business, answers every customer on its behalf, and turns conversations into leads.

- Concept: `docs/00-foundation/vision.md`
- What exists today: `docs/01-product/capabilities.md`

---

# Core System Model

The system is based on five runtime concepts:

```
Modules → Events → Engines → Business Knowledge Model (BKM) → Insights
```

---

# Current System State

Implemented: Workspace and setup, business discovery, Event store and worker, engine pipeline, AI Gateway, Agent in messaging Channels, conversations inbox, CRM, Connections, plans and usage limits.

Stubs: Rule Engine, Learning Engine.

For the full status by capability, see `docs/01-product/capabilities.md`. Do not keep a second list here.

---

# Active Architecture Boundaries

## Must be respected at all times:

- Modules own UI + user interactions
- Events represent system truth
- Engines produce intelligence only
- BKM is system memory
- AI is a supporting layer only

---

# What Cursor Should Optimize For

When generating code, prioritize:

✔ Working vertical slices  
✔ Event-driven correctness  
✔ Clear module ownership  
✔ Minimal abstractions  
✔ Reusability aligned with Nx structure  

---

# What Cursor Should Avoid

Never:

✘ Over-engineer missing features  
✘ Create unnecessary libraries  
✘ Add AI without validation layer  
✘ Bypass Event system  
✘ Mix UI and business logic  
✘ Implement Engines inside Modules  

---

# Core Loop

```
Visitor enters a business name
→ Kodem learns the business, the owner confirms
→ Owner tries the Agent and connects a Channel
→ Agent answers customers, or hands off
→ Leads open in the CRM
→ Insights show what to improve, with one primary Recommendation
```

Work that makes this loop more reliable comes before new surfaces.

---

# System Health Indicators

The system is considered healthy if:

- Events are consistently generated
- BKM is continuously updated
- Modules remain simple and isolated
- Engines operate independently
- AI does not control system behavior

---

# Architecture Drift Warning

If any of the following happens:

- Business logic appears in UI
- Events are skipped
- Engines become tightly coupled to Modules
- Database is accessed directly outside repository layer

→ The architecture is drifting and must be corrected immediately.

---

# Development Priority Rules

Always prioritize:

1. Correct system behavior
2. Event integrity
3. Business Knowledge accuracy
4. Module clarity
5. Simplicity of implementation

Never prioritize:

- Premature optimization
- Generic abstractions
- AI complexity
- Over-engineering

---

# Golden Rule

The system is not defined by what exists in code.

It is defined by how Events, Engines, Modules, and Business Knowledge interact.

---

# Final Principle

Kodem is a living system.

This context reflects its current state.

When the system evolves, this file must evolve with it.