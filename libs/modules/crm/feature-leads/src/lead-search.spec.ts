import { crmPage, type CrmSettings, type WorkspaceId } from '@kodem/contracts';
import type { CrmLeadRepository, CrmSettingsRepository, LeadSearch } from '@kodem/database';
import { LeadService } from './index';

const ws = 'ws_1' as WorkspaceId;

function setup() {
  const calls: LeadSearch[] = [];
  const leads = {
    search: async (_w: WorkspaceId, search: LeadSearch) => {
      calls.push(search);
      return { leads: [], total: 120 };
    },
    sources: async () => ['form', 'whatsapp'],
  } as unknown as CrmLeadRepository;
  const settings = { find: async (): Promise<CrmSettings | null> => null } as unknown as CrmSettingsRepository;
  const unused = {} as never;
  return {
    service: new LeadService({ leads, settings, contacts: unused, members: unused, users: unused, mail: unused, eventBus: unused }),
    calls,
  };
}

describe('crmPage', () => {
  it('defaults and caps', () => {
    expect(crmPage(undefined, undefined)).toEqual({ page: 1, pageSize: 50 });
    expect(crmPage('3', '20')).toEqual({ page: 3, pageSize: 20 });
    expect(crmPage(-1, 10_000)).toEqual({ page: 1, pageSize: 200 });
    expect(crmPage('x', 'y')).toEqual({ page: 1, pageSize: 50 });
  });
});

describe('LeadService.search', () => {
  it('resolves "me", "none", the stage and the page', async () => {
    const t = setup();
    const res = await t.service.search(ws, { assignee: 'me', stage: 'stage_progress', page: 2 }, 'u_me');
    expect(t.calls[0]).toMatchObject({ assigneeId: 'u_me', skip: 50, take: 50, sort: 'created' });
    expect([...(t.calls[0].statuses ?? [])].sort()).toEqual(['contacted', 'qualified', 'stage_progress']);
    expect(res).toMatchObject({ total: 120, page: 2, pageSize: 50, sources: ['form', 'whatsapp'] });

    await t.service.search(ws, { assignee: 'none', sort: 'updated' }, 'u_me');
    expect(t.calls[1]).toMatchObject({ assigneeId: null, statuses: undefined, sort: 'updated' });

    await t.service.search(ws, {}, 'u_me');
    expect(t.calls[2].assigneeId).toBeUndefined();
  });
});
