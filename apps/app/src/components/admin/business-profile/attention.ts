import { ADMIN_PROFILE_DAYS, type AdminBusinessProfile } from '@kodem/contracts';
import { formatAgorot, formatNumber } from '../format';
import { INTEGRATION_LABELS } from '../labels';

/** What the platform team should look at for this customer, most urgent first. */
export function attentionItems(profile: AdminBusinessProfile): string[] {
  const { stats, billing, subscription, connections, customer } = profile;
  const period = `ב-${ADMIN_PROFILE_DAYS} הימים האחרונים`;
  const broken = connections.filter((c) => c.status === 'error' || c.status === 'expired');
  const ai = subscription.usage.find((item) => item.metric === 'ai_requests');

  const items: (string | false)[] = [
    broken.length > 0 &&
      `חיבורים לא תקינים: ${broken.map((c) => INTEGRATION_LABELS[c.integrationId] ?? c.integrationId).join(', ')}`,
    Boolean(ai && ai.limit !== null && ai.used >= ai.limit) && 'מכסת בקשות ה-AI של התקופה מלאה',
    billing.openTotal > 0 && `פתוח לתשלום: ${formatAgorot(billing.openTotal)}`,
    stats.openHandoffs > 0 && `שיחות שממתינות למענה אנושי: ${formatNumber(stats.openHandoffs)}`,
    stats.failedEventsRecent > 0 &&
      `אירועי מערכת שנכשלו ${period}: ${formatNumber(stats.failedEventsRecent)}`,
    stats.failedNotificationsRecent > 0 &&
      `הודעות מערכת שלא נשלחו ללקוח ${period}: ${formatNumber(stats.failedNotificationsRecent)}`,
    !customer.emailVerified && 'האימייל של הלקוח לא אומת',
  ];
  return items.filter((item): item is string => item !== false);
}
