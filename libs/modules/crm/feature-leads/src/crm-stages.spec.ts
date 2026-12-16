import {
  DEFAULT_CRM_STAGES,
  crmStagesOrDefault,
  groupLeadsByStage,
  leadStatusesForStage,
  resolveLeadStage,
  type CrmSettings,
  type CrmStage,
  type WorkspaceId,
} from '@kodem/contracts';
import { CrmSettingsService, StageHasLeadsError } from './crm-settings.service';

const ws = 'ws_1' as WorkspaceId;
const stage = (id: string, position: number): CrmStage => ({ id, label: id, color: '#000000', position });
const custom = [stage('lead', 0), stage('meeting', 1), stage('won', 2)];

describe('lead stages', () => {
  it('falls back to the default stages, in order', () => {
    expect(crmStagesOrDefault([]).map((s) => s.id)).toEqual(DEFAULT_CRM_STAGES.map((s) => s.id));
    expect(crmStagesOrDefault([stage('b', 1), stage('a', 0)]).map((s) => s.id)).toEqual(['a', 'b']);
  });

  it('maps legacy statuses onto the default stages', () => {
    const stages = crmStagesOrDefault(null);
    expect(resolveLeadStage('new', stages).id).toBe('stage_new');
    expect(resolveLeadStage('contacted', stages).id).toBe('stage_progress');
    expect(resolveLeadStage('qualified', stages).id).toBe('stage_progress');
    expect(resolveLeadStage('lost', stages).id).toBe('stage_irrelevant');
    expect(resolveLeadStage('stage_customer', stages).id).toBe('stage_customer');
  });

  it('puts unknown and legacy statuses in the first custom stage', () => {
    expect(resolveLeadStage('lost', custom).id).toBe('lead');
    expect(resolveLeadStage('gone', custom).id).toBe('lead');
    expect(resolveLeadStage('won', custom).id).toBe('won');
  });

  it('lists every stored value that belongs to a stage', () => {
    const stages = crmStagesOrDefault(null);
    expect(leadStatusesForStage('stage_progress', stages).sort()).toEqual(['contacted', 'qualified', 'stage_progress']);
    expect(leadStatusesForStage('lead', custom).sort()).toEqual(['contacted', 'lead', 'lost', 'new', 'qualified']);
    expect(leadStatusesForStage('won', custom)).toEqual(['won']);
  });
});

describe('CrmSettingsService.save', () => {
  function setup(byStatus: Record<string, number>, current: CrmStage[] = crmStagesOrDefault(null)) {
    const moves: { from: string[]; to: string }[] = [];
    let saved: CrmSettings | null = null;
    const events: Record<string, unknown>[] = [];
    const service = new CrmSettingsService({
      settings: {
        find: async () => ({ stages: current, groups: [], fields: [] }),
        save: async (_w, next) => {
          saved = next;
          return next;
        },
      },
      leads: {
        countByStatus: async () => byStatus,
        moveStatuses: async (_w, from, to) => {
          moves.push({ from, to });
          return from.reduce((sum, s) => sum + (byStatus[s] ?? 0), 0);
        },
      },
      emit: async (event) => {
        events.push(event.payload);
      },
    });
    return { service, moves, events, saved: () => saved };
  }

  const without = (id: string): CrmSettings => ({
    stages: crmStagesOrDefault(null).filter((s) => s.id !== id),
    groups: [],
    fields: [],
  });

  it('refuses to remove a stage that has leads without a target', async () => {
    const t = setup({ contacted: 2, stage_progress: 1 });
    const err = await t.service.save(ws, without('stage_progress')).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(StageHasLeadsError);
    expect((err as StageHasLeadsError).stages).toEqual([{ id: 'stage_progress', label: 'בתהליך', count: 3 }]);
    expect(t.saved()).toBeNull();
  });

  it('moves the leads, legacy ones included, then saves', async () => {
    const t = setup({ contacted: 2, qualified: 1, stage_progress: 1, new: 5 });
    await t.service.save(ws, without('stage_progress'), { stage_progress: 'stage_customer' });
    expect(t.moves).toHaveLength(1);
    expect(t.moves[0].to).toBe('stage_customer');
    expect([...t.moves[0].from].sort()).toEqual(['contacted', 'qualified', 'stage_progress']);
    expect(t.events[0]).toMatchObject({ from: 'stage_progress', to: 'stage_customer', count: 4 });
    expect(t.saved()?.stages.map((s) => s.id)).not.toContain('stage_progress');
  });

  it('removes an empty stage without asking', async () => {
    const t = setup({ new: 3 });
    await t.service.save(ws, without('stage_irrelevant'));
    expect(t.moves).toEqual([]);
    expect(t.saved()).not.toBeNull();
  });
});

describe('groupLeadsByStage', () => {
  it('puts every lead in its resolved stage, keeping empty stages', () => {
    const groups = groupLeadsByStage(
      [{ status: 'new' }, { status: 'contacted' }, { status: 'stage_customer' }, { status: 'gone' }],
      crmStagesOrDefault(null),
    );
    expect([...groups.keys()]).toEqual(['stage_new', 'stage_progress', 'stage_customer', 'stage_irrelevant']);
    expect(groups.get('stage_new')).toHaveLength(2);
    expect(groups.get('stage_progress')).toHaveLength(1);
    expect(groups.get('stage_customer')).toHaveLength(1);
    expect(groups.get('stage_irrelevant')).toEqual([]);
  });
});
