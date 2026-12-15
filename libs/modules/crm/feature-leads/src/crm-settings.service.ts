import {
  type CrmSettings,
  type CrmStage,
  type WorkspaceId,
  DEFAULT_CRM_STAGES,
  crmStagesOrDefault,
  leadStatusesForStage,
} from '@kodem/contracts';
import { CrmLeadRepository, CrmSettingsRepository, PrismaEventStore } from '@kodem/database';
import { EVENT_TYPES, KodemEventBus } from '@kodem/events';

/** Stages being removed still hold leads; the owner must say where they go. */
export class StageHasLeadsError extends Error {
  constructor(readonly stages: { id: string; label: string; count: number }[]) {
    super('יש לידים בשלבים שנמחקו. בחרו לאן להעביר אותם');
    this.name = 'StageHasLeadsError';
  }
}

export class InvalidStageMoveError extends Error {
  constructor() {
    super('שלב היעד לא קיים');
    this.name = 'InvalidStageMoveError';
  }
}

type Deps = {
  settings: Pick<CrmSettingsRepository, 'find' | 'save'>;
  leads: Pick<CrmLeadRepository, 'countByStatus' | 'moveStatuses'>;
  emit: (event: { type: typeof EVENT_TYPES.LEAD_STAGE_CHANGED; workspaceId: WorkspaceId; payload: Record<string, unknown> }) => Promise<unknown>;
};

/** CRM settings, where removing a stage moves its leads instead of orphaning them. */
export class CrmSettingsService {
  private readonly deps: Deps;

  constructor(deps: Partial<Deps> = {}) {
    const bus = new KodemEventBus(new PrismaEventStore());
    this.deps = {
      settings: new CrmSettingsRepository(),
      leads: new CrmLeadRepository(),
      emit: (event) => bus.emit(event),
      ...deps,
    };
  }

  /** Saved settings, or the defaults (saved on first read). */
  async get(workspaceId: WorkspaceId): Promise<CrmSettings> {
    const existing = await this.deps.settings.find(workspaceId);
    if (existing) return { ...existing, stages: crmStagesOrDefault(existing.stages) };
    return this.deps.settings.save(workspaceId, { stages: [...DEFAULT_CRM_STAGES], groups: [], fields: [] });
  }

  /**
   * Save new settings. `moveLeads` maps each removed stage that has leads to
   * a stage in `next`; without it the save is refused with the counts.
   */
  async save(
    workspaceId: WorkspaceId,
    next: CrmSettings,
    moveLeads: Record<string, string> = {},
  ): Promise<CrmSettings> {
    const current = await this.get(workspaceId);
    const oldStages = crmStagesOrDefault(current.stages);
    const nextIds = new Set(next.stages.map((stage) => stage.id));
    const removed = oldStages.filter((stage) => !nextIds.has(stage.id));

    const byStatus = removed.length ? await this.deps.leads.countByStatus(workspaceId) : {};
    const moves: { stage: CrmStage; statuses: string[]; count: number }[] = removed
      .map((stage) => {
        const statuses = leadStatusesForStage(stage.id, oldStages);
        const count = statuses.reduce((sum, status) => sum + (byStatus[status] ?? 0), 0);
        return { stage, statuses, count };
      })
      .filter((move) => move.count > 0);

    const missing = moves.filter((move) => !moveLeads[move.stage.id]);
    if (missing.length) {
      throw new StageHasLeadsError(missing.map((m) => ({ id: m.stage.id, label: m.stage.label, count: m.count })));
    }
    if (moves.some((move) => !nextIds.has(moveLeads[move.stage.id]))) throw new InvalidStageMoveError();

    for (const move of moves) {
      const to = moveLeads[move.stage.id];
      // Only the stored values that resolved to the removed stage change.
      const moved = await this.deps.leads.moveStatuses(workspaceId, move.statuses, to);
      await this.deps.emit({
        type: EVENT_TYPES.LEAD_STAGE_CHANGED,
        workspaceId,
        payload: { from: move.stage.id, to, count: moved, reason: 'stage_removed' },
      });
    }
    return this.deps.settings.save(workspaceId, next);
  }
}
