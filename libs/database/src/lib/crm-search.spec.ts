import type { WorkspaceId } from '@kodem/contracts';
import { buildLeadWhere, crmTextFilter } from './crm-repositories';

const ws = 'ws_1' as WorkspaceId;

describe('lead search filter', () => {
  it('is always scoped to the workspace', () => {
    expect(buildLeadWhere(ws, {})).toEqual({ workspaceId: ws });
    expect(buildLeadWhere(ws, { q: 'דנה', source: 'whatsapp', assigneeId: null }).workspaceId).toBe(ws);
  });

  it('filters by stage values, source and assignee', () => {
    expect(buildLeadWhere(ws, { statuses: ['new', 'stage_new'], source: ' whatsapp ', assigneeId: 'u_1' })).toEqual({
      workspaceId: ws,
      status: { in: ['new', 'stage_new'] },
      source: 'whatsapp',
      assigneeId: 'u_1',
    });
    expect(buildLeadWhere(ws, { assigneeId: null }).assigneeId).toBeNull();
  });

  it('searches name and email case-insensitively', () => {
    expect(crmTextFilter('Dana')).toEqual([
      { name: { contains: 'Dana', mode: 'insensitive' } },
      { email: { contains: 'Dana', mode: 'insensitive' } },
      { phone: { contains: 'Dana' } },
    ]);
    expect(crmTextFilter('   ')).toEqual([]);
    expect(crmTextFilter(undefined)).toEqual([]);
  });

  it('finds a phone however it was typed', () => {
    const phones = crmTextFilter('050-123 4567')
      .map((f) => (f as { phone?: { contains: string } }).phone?.contains)
      .filter(Boolean);
    expect(phones).toEqual(expect.arrayContaining(['0501234567', '972501234567']));
    const intl = crmTextFilter('+972 50 1234567')
      .map((f) => (f as { phone?: { contains: string } }).phone?.contains)
      .filter(Boolean);
    expect(intl).toEqual(expect.arrayContaining(['972501234567', '0501234567']));
  });
});
