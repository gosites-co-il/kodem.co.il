import type { MemberListItem } from '../../../lib/api';

const dateFormat = new Intl.DateTimeFormat('he-IL', { day: 'numeric', month: 'short', year: 'numeric' });

export function formatLeadDate(value: Date | string | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '—' : dateFormat.format(date);
}

/** Display name of the lead's assignee, or null when unassigned. */
export function assigneeName(assigneeId: string | undefined, members: MemberListItem[]): string | null {
  if (!assigneeId) return null;
  const member = members.find((m) => m.userId === assigneeId);
  return member ? member.name || member.email : 'חבר צוות לשעבר';
}
