import { agorotToIls } from '@kodem/contracts';

const TIME_ZONE = 'Asia/Jerusalem';
const money = new Intl.NumberFormat('he-IL', { style: 'currency', currency: 'ILS' });
const date = new Intl.DateTimeFormat('he-IL', { dateStyle: 'medium', timeZone: TIME_ZONE });
const dateTime = new Intl.DateTimeFormat('he-IL', {
  dateStyle: 'medium',
  timeStyle: 'short',
  timeZone: TIME_ZONE,
});
const dayMonth = new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'numeric', timeZone: 'UTC' });

export const formatAgorot = (agorot: number) => money.format(agorotToIls(agorot));
export const formatNumber = (value: number) => value.toLocaleString('he-IL');
export const formatDate = (iso: string) => date.format(new Date(iso));
export const formatDateTime = (iso: string) => dateTime.format(new Date(iso));
/** For a plain YYYY-MM-DD day, which has no time zone. */
export const formatDayMonth = (day: string) => dayMonth.format(new Date(day));
