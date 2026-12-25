import type { SiteFailureReason } from '@kodem/contracts';
import type { PageState } from './build-page-tree';

export const BOT_PAGE_URL = 'https://kodem.co.il/bot';

export const STATE_LABELS: Record<PageState, string> = {
  active: 'פעיל',
  new: 'חדש',
  changed: 'השתנה',
  failed: 'נכשל',
  absent: 'לא קיים יותר',
};

export const FAILURE_LABELS: Record<SiteFailureReason, string> = {
  timeout: 'האתר לא ענה בזמן',
  server_error: 'שגיאה בשרת של האתר',
  forbidden: 'האתר חסם את הגישה לדף',
  too_large: 'הדף גדול מדי',
  empty: 'לא נמצא בדף טקסט לקריאה',
  blocked_address: 'אי אפשר לסרוק את הכתובת הזאת',
  unsupported_type: 'הכתובת מובילה לקובץ ולא לדף',
  network: 'לא הצלחנו להתחבר לאתר',
  not_found: 'הדף לא נמצא',
  robots_disallowed: 'האתר ביקש לא לסרוק את הדף (robots.txt)',
  rate_limited: 'האתר הגביל את קצב הסריקה',
  bot_challenge: 'האתר דרש אימות אנושי',
};

const BLOCKING: ReadonlySet<SiteFailureReason> = new Set(['forbidden', 'bot_challenge', 'rate_limited']);

export function isBlocked(failures: { reason: SiteFailureReason }[]): boolean {
  return failures.some(({ reason }) => BLOCKING.has(reason));
}

export function pageCountLabel(count: number): string {
  return count === 1 ? 'דף אחד' : `${count} דפים`;
}
