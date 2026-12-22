# Channel: Telegram

| Field | Value |
|-------|--------|
| **Type** | `telegram` |
| **Name** | Telegram |
| **Status** | **available** |
| **Allowed providers** | `telegram` |

Telegram messaging through the business's own bot. The Agent can answer here.

## Notes

- Backed by the `telegram` Connection, which holds the bot token.
- Inbound: `POST /api/channels/telegram/:connectionId/webhook`, protected by a per-bot secret.
