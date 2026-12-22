# Kodem Vision

**Version:** 1.0.0
**Status:** Approved (2026-12-23)
**Role:** Source of truth for what Kodem is. Every other document follows this one. If they disagree, this one wins and the other gets fixed.

---

# What Kodem Is

> Kodem is an AI agent that knows your business, answers every customer on your behalf, and turns conversations into leads.

> **בעברית:** Kodem הוא סוכן AI שמכיר את העסק שלך, עונה לכל לקוח בשמך, והופך שיחות ללידים.

---

# The Problem

Small businesses get their customers through messages: WhatsApp, Instagram, Messenger. The owner is busy doing the work, so replies come late or not at all, and the customer moves on.

A generic bot does not fix this, because it does not know the business. A CRM does not fix it either, because it only starts working after someone has replied and typed the details in.

---

# Who It Is For

1. **Primary:** small businesses in Israel whose customers contact them by message.
2. **Secondary:** agencies that manage leads for such businesses. They use the same product, with one Workspace per client. Nothing is built for agencies only unless it is listed in [`capabilities.md`](../01-product/capabilities.md).

---

# How It Works

```
Understand  →  Answer  →  Capture  →  Improve
```

1. **Understand.** From a business name or a link, Kodem finds the business online and learns its services, prices, hours, policies and tone. The owner reviews and corrects it.
2. **Answer.** The Agent replies to customers in the connected Channels, using only what it knows about the business. When it does not know, it says so and hands the conversation to a person.
3. **Capture.** When a customer says what they want and can be reached, the Agent opens a Lead with the details it collected.
4. **Improve.** Insights show what is stopping the Agent from answering or the business from selling, and one primary Recommendation says what to do about it.

---

# What Each Part Is For

| Part | Role |
|------|------|
| **Agent** | The product. What the customer meets and what the owner pays for |
| **Business understanding (BKM)** | The engine and the advantage. It is what makes the Agent's answers right. It is not sold as a product of its own |
| **CRM and conversations inbox** | Where the owner sees what the Agent did and continues from there |
| **Insights and Recommendations** | How the Agent and the business get better: what is missing, what to do next |
| **Connections and Channels** | How the Agent reaches customers and learns about the business |

---

# What Kodem Is Not

- **Not a generic chatbot.** It answers from the business's own knowledge or hands off. It never makes up an answer.
- **Not a stand-alone CRM.** The CRM serves the conversations; it does not compete on CRM features.
- **Not a reporting tool.** Numbers appear when they explain something or lead to an action.
- **Not an all-in-one marketing suite.**

---

# Promises We Keep

1. **Grounded or handed off.** The Agent does not invent prices, hours or policies.
2. **The owner is in control.** The Agent starts answering when the first messaging Channel is connected. It can be switched off for the Workspace, for a Channel or for one conversation, and a person can take over at any time.
3. **Value before setup.** The owner sees their business understood, and can try the Agent, before connecting anything.
4. **We only claim what exists.** [`capabilities.md`](../01-product/capabilities.md) says what is available today.

---

# Direction

**At launch:** automatic follow-ups, appointment booking, digital card and AI content creation, alongside what exists today. The Agent stays the product: follow-ups and booking carry a conversation toward a sale, the card gives customers one more place to start a conversation, and content brings more of them.

**After launch:** measuring which ads brought which leads and sales.

**Phase two:** white label for agencies and AI sales training.

**Outside the core:** product catalog, SEO, landing pages. They are not part of the product definition. Bringing one in requires changing this document first.

---

# The Feature Test

A feature belongs in Kodem if it does at least one of these:

1. Helps the Agent answer more customers correctly.
2. Turns more conversations into leads, or more leads into sales.
3. Shows the owner what to do next to improve 1 or 2.

If it does none of them, it does not belong.

---

# How We Know It Works

- Share of conversations the Agent handled without a handoff
- Leads opened from conversations
- Time to first reply
- Time from signup to the first connected Channel
