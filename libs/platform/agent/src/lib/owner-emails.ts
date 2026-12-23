import type { AgentChannel, NotificationPayload, WorkspaceId } from '@kodem/contracts';
import { appLink } from '@kodem/platform/notifications';

/*
 * Emails that tell the owner a customer needs them. Each one links to the
 * conversation, in its own workspace.
 */

const CHANNEL_NAMES: Record<AgentChannel, string> = {
  whatsapp: 'WhatsApp',
  instagram: 'Instagram',
  facebook_messenger: 'Messenger',
  telegram: 'Telegram',
};

const MAX_QUOTE = 300;

interface About {
  workspaceId: WorkspaceId;
  conversationId: string;
  channel?: AgentChannel;
  env?: NodeJS.ProcessEnv;
}

function email(
  to: string,
  subject: string,
  about: About,
  paragraphs: string[],
  quote?: string,
): NotificationPayload {
  const { workspaceId, conversationId, channel } = about;
  return {
    type: 'system.notification',
    to,
    subject,
    workspaceId,
    data: { channel, conversationId },
    content: {
      paragraphs,
      quote: quote?.trim().slice(0, MAX_QUOTE) || undefined,
      action: {
        label: 'מעבר לשיחה',
        url: appLink('/conversations', { conversationId, workspaceId }, about.env),
      },
    },
  };
}

const from = ({ channel }: About) => (channel ? ` ב־${CHANNEL_NAMES[channel]}` : '');

const NO_TEXT = 'ההודעה היא הקלטה, תמונה או קובץ, ואפשר לראות את הפרטים בשיחה.';

/** The agent passed the conversation to a person. */
export function handoffEmail(to: string, about: About & { message: string }): NotificationPayload {
  return email(
    to,
    'לקוח מחכה לתשובה ממך',
    about,
    [
      `לקוח כתב לך${from(about)}, והסוכן העביר את השיחה אליך.`,
      about.message.trim() ? 'זו ההודעה שלו:' : NO_TEXT,
    ],
    about.message,
  );
}

/**
 * The agent's reply did not reach the customer. `interrupted` when the system
 * stopped in the middle, so it is not known whether the reply went out.
 */
export function unansweredEmail(
  to: string,
  about: About & { message: string; interrupted?: boolean },
): NotificationPayload {
  if (about.interrupted) {
    return email(
      to,
      'ייתכן שלקוח לא קיבל תשובה',
      about,
      [
        `לקוח כתב לך${from(about)}. המערכת נעצרה באמצע הטיפול בהודעה, ולא ידוע אם התשובה הגיעה אליו. כדאי לענות לו ישירות.`,
        about.message.trim() ? 'זו ההודעה שלו:' : NO_TEXT,
      ],
      about.message,
    );
  }
  return email(
    to,
    'לקוח לא קיבל תשובה: השליחה נכשלה',
    about,
    [
      `לקוח כתב לך${from(about)}. ניסינו לשלוח לו תשובה כמה פעמים, והשליחה נכשלה. כדאי לענות לו ישירות ולבדוק שהערוץ מחובר.`,
      about.message.trim() ? 'זו ההודעה שלו:' : NO_TEXT,
    ],
    about.message,
  );
}

/** After a handoff the customer left the details the owner needs to call back. */
export function customerDetailsEmail(
  to: string,
  about: About & { name: string; phone?: string; email?: string },
): NotificationPayload {
  const details = [`שם: ${about.name}`, about.phone && `טלפון: ${about.phone}`, about.email && `אימייל: ${about.email}`];
  return email(to, `הלקוח השאיר פרטים: ${about.name}`, about, [
    `לקוח שמחכה לתשובה ממך${from(about)} השאיר פרטים, ואפשר לחזור אליו.`,
    details.filter(Boolean).join('\n'),
  ]);
}

/** The agent opened a lead. `waiting` when the customer also needs a person. */
export function newLeadEmail(
  to: string,
  about: About & { name: string; need?: string; phone?: string; email?: string; waiting: boolean },
): NotificationPayload {
  const { name, need, phone, email: customerEmail, waiting } = about;
  const details = [`שם: ${name}`, need && `מה הלקוח צריך: ${need}`, phone && `טלפון: ${phone}`, customerEmail && `אימייל: ${customerEmail}`];
  return email(to, waiting ? `ליד חדש מחכה לך: ${name}` : `ליד חדש מהסוכן: ${name}`, about, [
    waiting
      ? `הסוכן פתח ליד חדש משיחה${from(about)}. הלקוח מחכה לתשובה ממך.`
      : `הסוכן פתח ליד חדש משיחה${from(about)}.`,
    details.filter(Boolean).join('\n'),
  ]);
}
