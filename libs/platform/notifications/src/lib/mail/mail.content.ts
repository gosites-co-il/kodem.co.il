import type { NotificationPayload } from '@kodem/contracts';

/** Address of a page in the app, for links in emails. */
export function appLink(
  path: string,
  query: Record<string, string> = {},
  env: NodeJS.ProcessEnv = process.env,
): string {
  const base = (env['APP_URL'] ?? 'http://localhost:3000').replace(/\/+$/, '');
  const search = new URLSearchParams(query).toString();
  return `${base}${path}${search ? `?${search}` : ''}`;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const withBreaks = (text: string) => escapeHtml(text).replace(/\r?\n/g, '<br>');

/**
 * The text and HTML of an email. Mail without `content` is internal and keeps
 * its raw fields. Everything is escaped: quotes come from customers.
 */
export function renderMail(payload: NotificationPayload): { text: string; html?: string } {
  const { content } = payload;
  if (!content) {
    const lines = Object.entries(payload.data).map(([key, value]) => `${key}: ${String(value ?? '')}`);
    return { text: lines.length > 0 ? lines.join('\n') : payload.type };
  }

  const { paragraphs, quote } = content;
  const action = content.action && /^https?:\/\//i.test(content.action.url) ? content.action : undefined;

  const text = [
    ...paragraphs,
    ...(quote ? [`"${quote}"`] : []),
    ...(action ? [`${action.label}:\n${action.url}`] : []),
  ].join('\n\n');

  const html = [
    '<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"></head>',
    '<body style="margin:0;padding:24px;background:#f5f5f7;font-family:Arial,sans-serif;color:#1a1a1a">',
    '<div dir="rtl" style="max-width:520px;margin:0 auto;padding:24px;background:#ffffff;border-radius:12px;text-align:right;font-size:16px;line-height:1.6">',
    ...paragraphs.map((p) => `<p style="margin:0 0 16px">${withBreaks(p)}</p>`),
    quote
      ? `<blockquote style="margin:0 0 16px;padding:12px 16px;background:#f5f5f7;border-radius:8px">${withBreaks(quote)}</blockquote>`
      : '',
    action
      ? `<p style="margin:24px 0 0"><a href="${escapeHtml(action.url)}" style="display:inline-block;padding:12px 24px;background:#c2255c;color:#ffffff;text-decoration:none;border-radius:8px;font-weight:bold">${escapeHtml(action.label)}</a></p>`
      : '',
    '</div></body></html>',
  ].join('');

  return { text, html };
}
