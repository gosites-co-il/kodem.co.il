import type { NotificationPayload } from '@kodem/contracts';
import { appLink, renderMail } from './mail.content';

const payload = (content: NotificationPayload['content']): NotificationPayload => ({
  type: 'system.notification',
  to: 'owner@example.test',
  subject: 'לקוח מחכה לתשובה ממך',
  data: { conversationId: 'cnv_1', channel: 'whatsapp' },
  content,
});

describe('renderMail', () => {
  const mail = renderMail(
    payload({
      paragraphs: ['לקוח כתב ב־WhatsApp.'],
      quote: 'כמה זה <b>עולה</b>?',
      action: { label: 'לשיחה', url: 'https://app.example.test/conversations?conversationId=cnv_1&workspaceId=ws_1' },
    }),
  );

  it('shows people text and a link, never field names', () => {
    expect(mail.text).toBe(
      'לקוח כתב ב־WhatsApp.\n\n"כמה זה <b>עולה</b>?"\n\nלשיחה:\nhttps://app.example.test/conversations?conversationId=cnv_1&workspaceId=ws_1',
    );
    expect(mail.html).toContain('dir="rtl"');
    expect(mail.html).toContain('href="https://app.example.test/conversations?conversationId=cnv_1&amp;workspaceId=ws_1"');
    expect(mail.html).not.toContain('channel');
  });

  it('never lets a customer message add markup', () => {
    expect(mail.html).toContain('&lt;b&gt;עולה&lt;/b&gt;');
    expect(mail.html).not.toContain('<b>');
  });

  it('leaves out a link that is not a web address', () => {
    const { html, text } = renderMail(payload({ paragraphs: ['x'], action: { label: 'לשיחה', url: 'javascript:alert(1)' } }));
    expect(html).not.toContain('javascript:');
    expect(text).toBe('x');
  });

  it('keeps the raw fields for internal mail without content', () => {
    expect(renderMail(payload(undefined))).toEqual({ text: 'conversationId: cnv_1\nchannel: whatsapp' });
  });
});

describe('appLink', () => {
  it('builds an address inside the app', () => {
    expect(appLink('/conversations', { conversationId: 'cnv 1' }, { APP_URL: 'https://app.example.test/' })).toBe(
      'https://app.example.test/conversations?conversationId=cnv+1',
    );
    expect(appLink('/x', {}, {})).toBe('http://localhost:3000/x');
  });
});
