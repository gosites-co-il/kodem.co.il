import {
  isTelegramBotToken,
  parseTelegramUpdate,
  telegramExternalMessageId,
  telegramGetMe,
  telegramSendText,
  telegramSetWebhook,
  TelegramApiError,
} from './bot';

const TOKEN = '123456789:AAHdqTcvCH1vGWJxfSeofSAs0K5PALDsawQ';

function fakeFetch(result: unknown, ok = true) {
  const calls: { url: string; body: Record<string, unknown> }[] = [];
  const impl = (async (url: string, init?: RequestInit) => {
    calls.push({ url, body: JSON.parse(String(init?.body ?? '{}')) });
    return { status: ok ? 200 : 401, json: async () => (ok ? { ok: true, result } : { ok: false, description: 'Unauthorized' }) };
  }) as unknown as typeof fetch;
  return { impl, calls };
}

describe('telegram bot api', () => {
  it('recognises bot tokens', () => {
    expect(isTelegramBotToken(TOKEN)).toBe(true);
    expect(isTelegramBotToken(' ' + TOKEN + ' ')).toBe(true);
    expect(isTelegramBotToken('hello')).toBe(false);
  });

  it('reads the bot and hides the token in errors', async () => {
    const ok = fakeFetch({ id: 42, is_bot: true, username: 'dana_bot', first_name: 'Dana' });
    await expect(telegramGetMe(TOKEN, ok.impl)).resolves.toEqual({ id: '42', username: 'dana_bot', name: 'Dana' });
    const bad = fakeFetch(null, false);
    const err = await telegramGetMe(TOKEN, bad.impl).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(TelegramApiError);
    expect(String((err as Error).message)).not.toContain(TOKEN);
  });

  it('sets the webhook with the secret and only message updates', async () => {
    const f = fakeFetch(true);
    await telegramSetWebhook(TOKEN, 'https://app.example/api/channels/telegram/c1/webhook', 'abc_123', f.impl);
    expect(f.calls[0].url).toContain('/setWebhook');
    expect(f.calls[0].body).toMatchObject({ secret_token: 'abc_123', allowed_updates: ['message'] });
    await expect(telegramSetWebhook(TOKEN, 'https://x', 'bad secret!', f.impl)).rejects.toThrow(TelegramApiError);
  });

  it('sends text to a chat', async () => {
    const f = fakeFetch({ message_id: 7 });
    await expect(telegramSendText(TOKEN, '555', 'שלום', f.impl)).resolves.toEqual({ messageId: '123456789:7' });
    expect(f.calls[0].body).toEqual({ chat_id: '555', text: 'שלום' });
  });
});

describe('parseTelegramUpdate', () => {
  const base = { message_id: 3, date: 1700000000, chat: { id: 555, type: 'private' }, from: { first_name: 'יוסי', last_name: 'כהן', username: 'yossi' } };

  it('reads a private text message', () => {
    expect(parseTelegramUpdate({ message: { ...base, text: 'מתי אתם פתוחים?' } })).toEqual({
      chatId: '555',
      messageId: '3',
      date: 1700000000,
      body: 'מתי אתם פתוחים?',
      messageType: 'text',
      name: 'יוסי כהן',
      username: 'yossi',
    });
  });

  it('marks voice notes and photos', () => {
    expect(parseTelegramUpdate({ message: { ...base, voice: {} } })?.messageType).toBe('audio');
    expect(parseTelegramUpdate({ message: { ...base, photo: [{}], caption: 'זה' } })).toMatchObject({ messageType: 'image', body: 'זה' });
  });

  it('ignores groups, bots, stickers and other updates', () => {
    expect(parseTelegramUpdate({ message: { ...base, chat: { id: -1, type: 'group' }, text: 'x' } })).toBeNull();
    expect(parseTelegramUpdate({ message: { ...base, from: { is_bot: true }, text: 'x' } })).toBeNull();
    expect(parseTelegramUpdate({ message: { ...base, sticker: {} } })).toBeNull();
    expect(parseTelegramUpdate({ edited_message: {} })).toBeNull();
    expect(parseTelegramUpdate(null)).toBeNull();
  });
});

describe('telegramExternalMessageId', () => {
  it('keeps messages of two bots apart: each bot numbers its messages from 1', () => {
    expect(telegramExternalMessageId('111', '5')).not.toBe(telegramExternalMessageId('222', '5'));
  });

  it('gives sent and received messages of one bot the same kind of id', async () => {
    const sent = await telegramSendText(TOKEN, '555', 'שלום', fakeFetch({ message_id: 7 }).impl);
    expect(sent.messageId).toBe(telegramExternalMessageId('123456789', '7'));
  });
});
