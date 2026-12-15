import type { Lead, WorkspaceId } from '@kodem/contracts';
import type { CrmLeadRepository } from '@kodem/database';
import { InvalidLeadAssigneeError, LeadService } from './index';

const ws = 'ws_1' as WorkspaceId;
const baseLead = { id: 'lead_1', workspaceId: ws, name: 'יוסי', status: 'stage_new', createdAt: new Date(), updatedAt: new Date() } as Lead;

function setup(opts: { current?: string; members?: string[] } = {}) {
  let lead: Lead = { ...baseLead, assigneeId: opts.current };
  const events: { type: string; payload: Record<string, unknown> }[] = [];
  const mails: { to: string; subject?: string }[] = [];
  const leads = {
    findById: async () => lead,
    assign: async (_w: WorkspaceId, _id: string, assigneeId: string | null) => {
      lead = { ...lead, assigneeId: assigneeId ?? undefined };
      return lead;
    },
  } as unknown as CrmLeadRepository;
  const service = new LeadService({
    leads,
    members: {
      findByUserAndWorkspace: async (userId) =>
        (opts.members ?? ['u_owner', 'u_dana']).includes(userId) ? ({ userId } as never) : null,
    },
    users: {
      findById: async (id) => ({ id, email: `${id}@example.test`, name: id === 'u_owner' ? 'בעלים' : 'דנה' }) as never,
    },
    mail: {
      deliver: async (payload) => {
        mails.push({ to: payload.to, subject: payload.subject });
      },
    },
    eventBus: {
      emit: async (event) => {
        events.push({ type: event.type, payload: event.payload as Record<string, unknown> });
        return event as never;
      },
    },
  });
  return { service, events, mails };
}

describe('LeadService.assign', () => {
  it('assigns, emits lead.assigned and emails the new assignee', async () => {
    const t = setup();
    const lead = await t.service.assign(ws, 'lead_1', 'u_dana', 'u_owner');
    expect(lead.assigneeId).toBe('u_dana');
    expect(t.events).toEqual([
      { type: 'lead.assigned', payload: expect.objectContaining({ assigneeId: 'u_dana', previousAssigneeId: null, by: 'u_owner' }) },
    ]);
    expect(t.mails).toEqual([{ to: 'u_dana@example.test', subject: 'ליד שויך אליך: יוסי' }]);
  });

  it('does not email someone who took the lead themselves', async () => {
    const t = setup();
    await t.service.assign(ws, 'lead_1', 'u_dana', 'u_dana');
    expect(t.mails).toEqual([]);
    expect(t.events).toHaveLength(1);
  });

  it('refuses users outside the workspace', async () => {
    const t = setup();
    await expect(t.service.assign(ws, 'lead_1', 'u_stranger', 'u_owner')).rejects.toBeInstanceOf(InvalidLeadAssigneeError);
    expect(t.events).toEqual([]);
  });

  it('clears the assignee, and does nothing when nothing changes', async () => {
    const t = setup({ current: 'u_dana' });
    expect((await t.service.assign(ws, 'lead_1', 'u_dana', 'u_owner')).assigneeId).toBe('u_dana');
    expect(t.events).toEqual([]);
    expect((await t.service.assign(ws, 'lead_1', null, 'u_owner')).assigneeId).toBeUndefined();
    expect(t.events[0].payload).toMatchObject({ assigneeId: null, previousAssigneeId: 'u_dana' });
    expect(t.mails).toEqual([]);
  });
});
