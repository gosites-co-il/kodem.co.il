import type { WorkspaceId } from '@kodem/contracts';
import { handoffEmail, newLeadEmail, unansweredEmail } from './owner-emails';

const about = {
  workspaceId: 'ws_1' as WorkspaceId,
  conversationId: 'cnv_1',
  channel: 'whatsapp' as const,
  env: { APP_URL: 'https://app.example.test' },
};
const url = 'https://app.example.test/conversations?conversationId=cnv_1&workspaceId=ws_1';

describe('emails to the owner', () => {
  it('says a customer is waiting, quotes the question and links to the conversation', () => {
    const mail = handoffEmail('owner@example.test', { ...about, message: 'יש לכם חניה?' });
    expect(mail).toMatchObject({
      to: 'owner@example.test',
      subject: 'לקוח מחכה לתשובה ממך',
      content: { quote: 'יש לכם חניה?', action: { label: 'מעבר לשיחה', url } },
    });
    expect(mail.content?.paragraphs.join(' ')).toContain('WhatsApp');
  });

  it('explains a message without text', () => {
    const mail = handoffEmail('owner@example.test', { ...about, message: '' });
    expect(mail.content?.quote).toBeUndefined();
    expect(mail.content?.paragraphs.join(' ')).toContain('הקלטה, תמונה או קובץ');
  });

  it('says the reply was not sent', () => {
    const mail = unansweredEmail('owner@example.test', { ...about, message: 'מתי פתוח?' });
    expect(mail.subject).toBe('לקוח לא קיבל תשובה: השליחה נכשלה');
    expect(mail.content?.action?.url).toBe(url);
  });

  it('describes a new lead', () => {
    const mail = newLeadEmail('owner@example.test', { ...about, name: 'יוסי', need: 'תור לתספורת', phone: '0521234567', waiting: true });
    expect(mail.subject).toBe('ליד חדש מחכה לך: יוסי');
    const text = mail.content?.paragraphs.join('\n');
    expect(text).toContain('תור לתספורת');
    expect(text).toContain('0521234567');
    expect(newLeadEmail('o@example.test', { ...about, name: 'יוסי', waiting: false }).subject).toBe('ליד חדש מהסוכן: יוסי');
  });
});
