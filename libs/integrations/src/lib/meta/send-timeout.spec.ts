import { instagramSendText } from './instagram';
import { messengerSendText } from './pages';
import { whatsappSendText } from './whatsapp';

/** A send that never returns would hold every other customer in the queue. */
describe('Meta sends have a time limit', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
  });

  it.each([
    ['WhatsApp', whatsappSendText],
    ['Messenger', messengerSendText],
    ['Instagram', instagramSendText],
  ])('%s', async (_name, send) => {
    const fetchMock = jest.fn(async (_url: string, _init?: RequestInit) => {
      return new Response(JSON.stringify({ message_id: 'm1', messages: [{ id: 'm1' }] }));
    });
    global.fetch = fetchMock as unknown as typeof fetch;
    await send('token', 'account', '972500000000', 'שלום');
    expect(fetchMock.mock.calls[0]?.[1]?.signal).toBeInstanceOf(AbortSignal);
  });
});
