# How the Agent Knows the Business

**Checked against the code:** 2026-12-23

What the Agent knows, where it is stored, and how it reaches a reply. Product view: [`product-flow.md`](../01-product/product-flow.md). Engine rules: [`engines.md`](engines.md).

## In one paragraph

The Agent has no memory of its own. For every customer message the worker loads the business profile from the database, writes it as text into the prompt together with the last messages of that conversation, and asks the model for one structured answer. A change to the profile therefore applies from the next message: there is no training, index or cache to refresh.

## The path

```
LEARNING (onboarding, connection sync)

  website, socials ──▶ Discovery + Business Intelligence ──▶ report (draft)
                                                              │ owner reviews
                                                              ▼
  Google Business, Facebook, ──▶ mergeKnowledge ──▶ BusinessProfile + BusinessReport
  Instagram sync                                              │
                                                              │ read on every message
ANSWERING                                                     ▼
  customer ─▶ webhook ─▶ ingest ─▶ message.received ─▶ worker: ChannelAgentService
                                                              │ gate, facts, history
                                                              ▼
                                                        AgentEngine ─▶ AI Gateway
                                                              │ certainty rule
                                                              ▼
                                       send ─▶ save message ─▶ lead ─▶ owner email
```

## What is stored

| Layer | Where | Content | Used by the Agent |
|-------|-------|---------|-------------------|
| Business facts | `BusinessProfile` columns | Name, industry, description, services, products, phones, emails, addresses, website | Yes |
| Business knowledge | `BusinessProfile.knowledge` (JSON) | Opening hours, prices, price range, FAQ, policies, service areas, payment methods, target audience, advantages, tone | Yes |
| Lead fields | `BusinessProfile.knowledge.leadFields` | Which details to collect | **No.** Name, phone and need are fixed in the prompt |
| Agent instructions | `BusinessReport.understanding.agentPlan.systemPrompt` | Text the model wrote during onboarding | Yes |
| Conversation history | `ConversationMessage` | Up to 12 earlier messages of the same conversation | Yes |
| Customer details | `CrmContact`, `CrmLead` | Name, phone, notes, stage, custom fields | **No** |
| Agent settings | `AgentSettings` | On/off, per-Channel mode, handoff message | Gate and handoff only |

One profile per Workspace. There is no vector store, document upload or search step: the whole profile goes into every prompt. The brief is capped at 20 services, 30 prices and 20 FAQs, and anything beyond that is dropped without notice.

Every knowledge item carries `value`, `source`, `confidence`, `verified` and `updatedAt`.

## Who wins when sources disagree

`mergeKnowledge` (`libs/workspace/bkm/src/lib/knowledge-merge.ts`):

1. A value the owner verified is never replaced by an unverified one.
2. Otherwise by source: owner, Google Business, schema.org, Facebook and Instagram, website, AI.
3. Same source: the newer value, unless it is less certain.
4. What the owner removed or renamed is kept as a key in `knowledge.removed`, and an unverified value with that key is ignored.

## Owner edits

`PUT /api/workspace/business` (`workspace.settings.update`) saves the details, the knowledge, or both through `BusinessProfileEditService`, and emits `business_profile.field.updated`.

- `applyOwnerEdit` takes sources from what is stored, not from the client: a changed value becomes the owner's, an untouched one stays as it was.
- The body carries the `revision` that was read. If the profile was saved since, the answer is 409 and nothing is written.
- Connection sync merges into the profile as it is at save time, and the worker writes a profile only when it discovered a new one, so neither undoes an edit.

## Answering one message

1. **Ingest.** The webhook stores the message and emits `message.received` (`libs/modules/conversations/src/ingest.service.ts`).
2. **Skip checks.** A newer message exists, a person already replied, or this message was already answered.
3. **Gate** (`agent-gate.ts`). Global switch, Workspace, Channel, then the conversation. The Workspace switch starts off and can be turned on only after the owner got a reply in "try your agent" (`AgentSettings.triedAt`); connecting a channel never turns it on.
4. **Straight to a person.** Non-text messages, more than 20 Agent replies in an hour, or no profile.
5. **Facts** (`business-facts.ts`). `agentBusinessFacts(profile, report)` builds `business` and `knowledge`.
6. **Model** (`agent.engine.ts`). Returns JSON: `kind`, `reply`, `sources`, `missingTopics`, `lead`.
7. **Certainty rule.** A factual answer must cite at least one source the business has. Otherwise the customer gets the handoff message.
8. **Send, then record.** The reply is saved with its sources and missing topics, `message.sent` is emitted, and the lead is created or completed.

If there is no AI key, the `ai_requests` quota is used up, or the model fails, a keyword answerer replies from the same facts.

"Try your Agent" (`agent-try.service.ts`) uses the same profile, knowledge and engine, so its answers represent the real ones. It saves only that the owner tried.

## Example

A salon has one price: haircut, 120 ₪, read from its website and not confirmed.

| Customer writes | What the model returns | What the customer gets |
|-----------------|------------------------|------------------------|
| "כמה עולה תספורת?" | `answer`, sources `pricing` | The price. The Agent does not say it was never confirmed (F4) |
| "כמה עולה צבע?" | `unknown`, missing topic `pricing` | The handoff message. The owner gets an email. The gap is saved in the message only (B2) |
| "רוצה לקבוע תספורת, אני דנה" | `social` or `answer`, lead name and need | A reply, and on WhatsApp a lead, because the phone is known |
| A voice note asking the price | The model is not called | The handoff message (B5) |

## What the three kinds of memory mean

| Memory | Today | Planned |
|--------|-------|---------|
| About the business | The profile, shared by all conversations | Editable by the owner. Next: completed from real questions (B2) |
| About this conversation | The last 12 messages | No change planned |
| About this customer | None. Contact and lead exist in the CRM, but the Agent does not read them | Name, open lead, last need and a summary of earlier conversations (B6) |

## Where to change what

| To change | File |
|-----------|------|
| Which facts reach the Agent | `libs/platform/agent/src/lib/business-facts.ts`, and the same mapping repeated in `libs/platform/workspace/src/lib/agent-try.service.ts` |
| How facts are written into the prompt | `knowledgeBrief` and `systemPrompt` in `libs/engines/agent/src/lib/agent.engine.ts` |
| The shape of the knowledge | `libs/contracts/src/lib/business-knowledge.ts` |
| Merge order between sources | `libs/workspace/bkm/src/lib/knowledge-merge.ts` |
| What comes back when the owner returns to the approval screen | `libs/platform/workspace/src/lib/approved-business.ts` |
| When the Agent may answer | `libs/platform/agent/src/lib/agent-gate.ts` |

The mapping exists twice. A new fact must be added in both places, or "Try your Agent" stops matching the real Agent. F4 should merge them.

## Known weaknesses

| Weakness | Effect | Task |
|----------|--------|------|
| Instructions are written by the model but labelled in the prompt as additional instructions from the owner. The onboarding review does not show them, and `instructions` is accepted as a cited source | An invented sentence can pass the certainty rule | F4 |
| `verified` and `confidence` are not passed to the model | A misread price is stated as confidently as a confirmed one | F4 |
| The certainty rule checks that a source exists, not that the reply matches it | A wrong number that cites `pricing` passes | F4 |
| `missingTopics` is saved per message and never aggregated | The Agent does not improve from real questions | B2 |
| No customer context | A returning customer is a stranger | B6 |

Task ids refer to [`backlog.md`](../01-product/backlog.md).

## Where it should go

The single structured profile is the right base for small businesses: cheap, inspectable, and correctable by the owner. Extend it in this order, and keep the rule that only the owner or an official source confirms a fact.

1. **Editable (done).** One screen and one write path that emits an event and marks values as owner-verified.
2. **Trustworthy.** Only owner-approved facts reach the Agent (decided 2026-12-23), and the owner sees and edits the instructions.
3. **Self-improving.** Unanswered questions become a list. One answer from the owner becomes an FAQ item.
4. **Aware of the customer.** Add the contact's name, open lead, last need and a summary of earlier conversations (decided 2026-12-23), only from the same Workspace and the same contact. The summary is context, never a source for facts about the business. The owner can see and delete it.
5. **Documents.** Add retrieval only when real businesses exceed what fits in the prompt.
