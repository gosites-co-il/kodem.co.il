import { timingSafeEqual } from 'node:crypto';
import { telegramExternalMessageId, type TelegramInboundMessage } from '@kodem/integrations';
import type { TelegramWebhookTarget } from '@kodem/platform/connections';
import { ConversationIngestService } from '@kodem/modules/conversations';

/** Constant-time check of the X-Telegram-Bot-Api-Secret-Token header. */
export function telegramSecretMatches(expected: string, received: string | undefined): boolean {
  if (!expected || !received) return false;
  const a = Buffer.from(expected);
  const b = Buffer.from(received);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Store a customer's message to the bot as a conversation message. */
export async function ingestTelegramMessage(
  target: TelegramWebhookTarget,
  message: TelegramInboundMessage,
): Promise<void> {
  await new ConversationIngestService().ingest({
    workspaceId: target.workspaceId,
    channel: 'telegram',
    // "<bot>:<chat>": the agent replies to the part after the colon.
    externalThreadKey: `${target.botId}:${message.chatId}`,
    externalMessageId: telegramExternalMessageId(target.botId, message.messageId),
    direction: 'inbound',
    body: message.body,
    messageType: message.messageType,
    occurredAt: new Date(message.date * 1000),
    contact: {
      externalUserId: message.chatId,
      name: message.name ?? (message.username ? `@${message.username}` : undefined),
    },
    metadata: {
      botId: target.botId,
      username: message.username,
    },
  });
}
