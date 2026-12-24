import type { ConnectionProviderAdapter } from '../types';

/** Telegram Bot API (https://core.telegram.org/bots/api). */
const TELEGRAM_API = 'https://api.telegram.org';
const BOT_TOKEN_PATTERN = /^\d{5,15}:[A-Za-z0-9_-]{30,64}$/;
/** setWebhook secret_token: 1-256 chars of A-Z, a-z, 0-9, _ and -. */
const SECRET_PATTERN = /^[A-Za-z0-9_-]{1,256}$/;

export class TelegramApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = 'TelegramApiError';
  }
}

export function isTelegramBotToken(token: string): boolean {
  return BOT_TOKEN_PATTERN.test(token.trim());
}

async function callTelegram<T>(
  token: string,
  method: string,
  body?: Record<string, unknown>,
  fetchImpl: typeof fetch = fetch,
): Promise<T> {
  const res = await fetchImpl(`${TELEGRAM_API}/bot${token.trim()}/${method}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body ?? {}),
    signal: AbortSignal.timeout(10_000),
  });
  const data = (await res.json().catch(() => null)) as
    | { ok: boolean; result?: T; description?: string }
    | null;
  if (!data?.ok || data.result === undefined) {
    // Never include the token in errors.
    throw new TelegramApiError(data?.description ?? `Telegram ${method} failed`, res.status);
  }
  return data.result;
}

export interface TelegramBotInfo {
  id: string;
  username: string;
  name: string;
}

export async function telegramGetMe(token: string, fetchImpl?: typeof fetch): Promise<TelegramBotInfo> {
  const me = await callTelegram<{ id: number; username?: string; first_name?: string; is_bot?: boolean }>(
    token,
    'getMe',
    undefined,
    fetchImpl,
  );
  if (!me.is_bot) throw new TelegramApiError('Token does not belong to a bot');
  return { id: String(me.id), username: me.username ?? '', name: me.first_name ?? me.username ?? 'Telegram bot' };
}

export async function telegramSetWebhook(
  token: string,
  url: string,
  secret: string,
  fetchImpl?: typeof fetch,
): Promise<void> {
  if (!SECRET_PATTERN.test(secret)) throw new TelegramApiError('Invalid webhook secret');
  await callTelegram<boolean>(
    token,
    'setWebhook',
    { url, secret_token: secret, allowed_updates: ['message'], drop_pending_updates: true },
    fetchImpl,
  );
}

/** The URL Telegram posts this bot's updates to; empty when none is set. */
export async function telegramGetWebhookUrl(token: string, fetchImpl?: typeof fetch): Promise<string> {
  const info = await callTelegram<{ url?: string }>(token, 'getWebhookInfo', {}, fetchImpl);
  return info.url ?? '';
}

export async function telegramDeleteWebhook(token: string, fetchImpl?: typeof fetch): Promise<void> {
  await callTelegram<boolean>(token, 'deleteWebhook', {}, fetchImpl);
}

/**
 * A message id that is unique in a workspace. Telegram numbers messages per
 * bot, so two bots (or a replaced one) repeat the same numbers.
 */
export function telegramExternalMessageId(botId: string, messageId: string): string {
  return `${botId}:${messageId}`;
}

export async function telegramSendText(
  token: string,
  chatId: string,
  text: string,
  fetchImpl?: typeof fetch,
): Promise<{ messageId: string }> {
  const sent = await callTelegram<{ message_id: number }>(
    token,
    'sendMessage',
    { chat_id: chatId, text: text.slice(0, 4096) },
    fetchImpl,
  );
  // A bot token is "<bot id>:<secret>".
  const botId = token.trim().split(':')[0] ?? '';
  return { messageId: telegramExternalMessageId(botId, String(sent.message_id)) };
}

export interface TelegramInboundMessage {
  /** Private chat id; the address replies go to. */
  chatId: string;
  messageId: string;
  /** Unix seconds. */
  date: number;
  body: string;
  messageType: 'text' | 'image' | 'audio' | 'video' | 'file';
  name?: string;
  username?: string;
}

type TelegramUpdate = {
  message?: {
    message_id?: number;
    date?: number;
    text?: string;
    caption?: string;
    photo?: unknown;
    voice?: unknown;
    audio?: unknown;
    video?: unknown;
    document?: unknown;
    chat?: { id?: number; type?: string };
    from?: { is_bot?: boolean; first_name?: string; last_name?: string; username?: string };
  };
};

/** A customer's message to the bot in a private chat, or null for anything else. */
export function parseTelegramUpdate(update: unknown): TelegramInboundMessage | null {
  if (typeof update !== 'object' || update === null) return null;
  const message = (update as TelegramUpdate).message;
  if (!message?.chat || message.chat.type !== 'private' || typeof message.chat.id !== 'number') return null;
  if (typeof message.message_id !== 'number' || message.from?.is_bot) return null;

  const messageType: TelegramInboundMessage['messageType'] | undefined =
    typeof message.text === 'string'
      ? 'text'
      : message.photo
        ? 'image'
        : message.voice || message.audio
          ? 'audio'
          : message.video
            ? 'video'
            : message.document
              ? 'file'
              : undefined;
  // Stickers, locations, polls and service messages are not conversation content.
  if (!messageType) return null;
  const name = [message.from?.first_name, message.from?.last_name].filter(Boolean).join(' ').trim();
  return {
    chatId: String(message.chat.id),
    messageId: String(message.message_id),
    date: typeof message.date === 'number' ? message.date : Math.floor(Date.now() / 1000),
    body: (message.text ?? message.caption ?? '').slice(0, 4096),
    messageType,
    name: name || undefined,
    username: message.from?.username,
  };
}

/** Telegram connects with a bot token, not OAuth: see ConnectionService.connectTelegramBot. */
export const telegramConnectionAdapter: ConnectionProviderAdapter = {
  provider: 'telegram',
  capabilities: ['messaging.telegram.send', 'messaging.telegram.receive'],
  async startConnect() {
    return { success: false, code: 'error', message: 'Telegram מתחבר עם טוקן של בוט מ-BotFather' };
  },
  async disconnect() {
    /* the webhook is removed by ProviderAccessService */
  },
};
