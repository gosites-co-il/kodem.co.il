import {
  ConvertLeadInput,
  CreateLeadInput,
  CrmStage,
  Lead,
  LeadStatus,
  UpdateLeadInput,
  UserId,
  LeadListQuery,
  LeadListResult,
  crmPage,
  leadStatusesForStage,
  WorkspaceId,
  crmStagesOrDefault,
  resolveLeadStage,
} from '@kodem/contracts';
import {
  CrmContactRepository,
  CrmLeadRepository,
  CrmSettingsRepository,
  MemberRepository,
  PrismaEventStore,
  UserRepository,
} from '@kodem/database';
import { MailRouter, appLink } from '@kodem/platform/notifications';
import { EVENT_TYPES, KodemEventBus } from '@kodem/events';

export type { Lead, CrmLead } from '@kodem/contracts';
export type { LeadStatus } from '@kodem/contracts';
export * from './crm-settings.service';
export * from './crm-import.service';

/** The stage is not one of the workspace's CRM stages. */
export class InvalidLeadStageError extends Error {
  constructor() {
    super('השלב לא קיים בהגדרות ה-CRM');
    this.name = 'InvalidLeadStageError';
  }
}

/** The assignee is not a member of the workspace. */
export class InvalidLeadAssigneeError extends Error {
  constructor() {
    super('אפשר לשייך ליד רק לחבר צוות בסביבה');
    this.name = 'InvalidLeadAssigneeError';
  }
}

/** The workspace's stages, in order (defaults until it edits them). */
export async function workspaceCrmStages(
  workspaceId: WorkspaceId,
  settings: Pick<CrmSettingsRepository, 'find'> = new CrmSettingsRepository(),
): Promise<CrmStage[]> {
  return crmStagesOrDefault((await settings.find(workspaceId))?.stages);
}

type LeadServiceDeps = {
  leads: CrmLeadRepository;
  contacts: CrmContactRepository;
  settings: CrmSettingsRepository;
  members: Pick<MemberRepository, 'findByUserAndWorkspace'>;
  users: Pick<UserRepository, 'findById'>;
  mail: Pick<MailRouter, 'deliver'>;
  eventBus: Pick<KodemEventBus, 'emit'>;
};

export class LeadService {
  private readonly leads: CrmLeadRepository;
  private readonly contacts: CrmContactRepository;
  private readonly settings: CrmSettingsRepository;
  private readonly members: LeadServiceDeps['members'];
  private readonly users: LeadServiceDeps['users'];
  private readonly mail: LeadServiceDeps['mail'];
  private readonly eventBus: LeadServiceDeps['eventBus'];

  constructor(deps: Partial<LeadServiceDeps> = {}) {
    this.leads = deps.leads ?? new CrmLeadRepository();
    this.contacts = deps.contacts ?? new CrmContactRepository();
    this.settings = deps.settings ?? new CrmSettingsRepository();
    this.members = deps.members ?? new MemberRepository();
    this.users = deps.users ?? new UserRepository();
    this.mail = deps.mail ?? new MailRouter();
    this.eventBus = deps.eventBus ?? new KodemEventBus(new PrismaEventStore());
  }

  create(workspaceId: WorkspaceId, input: CreateLeadInput): Promise<Lead> {
    return this.createLead(workspaceId, input);
  }

  async createLead(
    workspaceId: WorkspaceId,
    input: CreateLeadInput,
  ): Promise<Lead> {
    if (!input.name?.trim()) {
      throw new Error('Lead name is required');
    }
    const stages = await workspaceCrmStages(workspaceId, this.settings);
    const status = input.status ?? stages[0].id;
    if (!stages.some((stage) => stage.id === status)) throw new InvalidLeadStageError();

    const lead = await this.leads.create(workspaceId, { ...input, status });
    await this.eventBus.emit({
      type: EVENT_TYPES.LEAD_CREATED,
      workspaceId,
      payload: {
        leadId: lead.id,
        name: lead.name,
        status: lead.status,
        source: lead.source ?? null,
      },
    });
    return lead;
  }

  list(workspaceId: WorkspaceId): Promise<Lead[]> {
    return this.leads.findByWorkspace(workspaceId);
  }

  /**
   * One page of leads. `stage` covers the legacy statuses that resolve to it;
   * `assignee` is a user id, "me" (the caller) or "none" (unassigned).
   */
  async search(workspaceId: WorkspaceId, query: LeadListQuery, actorId: string): Promise<LeadListResult> {
    const { page, pageSize } = crmPage(query.page, query.limit);
    const stage = query.stage?.trim();
    const statuses = stage
      ? leadStatusesForStage(stage, await workspaceCrmStages(workspaceId, this.settings))
      : undefined;
    const assignee = query.assignee?.trim();
    const assigneeId = !assignee ? undefined : assignee === 'me' ? actorId : assignee === 'none' ? null : assignee;
    const [{ leads, total }, sources] = await Promise.all([
      this.leads.search(workspaceId, {
        q: query.q,
        statuses,
        source: query.source,
        assigneeId,
        sort: query.sort === 'updated' ? 'updated' : 'created',
        skip: (page - 1) * pageSize,
        take: pageSize,
      }),
      this.leads.sources(workspaceId),
    ]);
    return { leads, total, page, pageSize, sources };
  }

  get(workspaceId: WorkspaceId, id: string): Promise<Lead | null> {
    return this.leads.findById(workspaceId, id);
  }

  async update(
    workspaceId: WorkspaceId,
    id: string,
    input: UpdateLeadInput,
  ): Promise<Lead> {
    const existing = await this.leads.findById(workspaceId, id);
    if (!existing) {
      throw new Error('Lead not found');
    }

    let stageChange: { from: string; to: string } | null = null;
    if (input.status !== undefined) {
      const stages = await workspaceCrmStages(workspaceId, this.settings);
      if (!stages.some((stage) => stage.id === input.status)) throw new InvalidLeadStageError();
      const from = resolveLeadStage(existing.status, stages).id;
      if (from !== input.status) stageChange = { from, to: input.status };
    }

    const updated = await this.leads.update(workspaceId, id, input);
    if (!updated) {
      throw new Error('Lead not found');
    }
    if (stageChange) {
      await this.eventBus.emit({
        type: EVENT_TYPES.LEAD_STAGE_CHANGED,
        workspaceId,
        payload: { leadId: id, name: updated.name, ...stageChange },
      });
    }
    return updated;
  }

  async changeStatus(
    workspaceId: WorkspaceId,
    id: string,
    status: LeadStatus,
  ): Promise<Lead> {
    return this.update(workspaceId, id, { status });
  }

  async convertToContact(
    workspaceId: WorkspaceId,
    id: string,
    input: ConvertLeadInput = {},
  ): Promise<{ lead: Lead; contactId: string }> {
    const lead = await this.leads.findById(workspaceId, id);
    if (!lead) {
      throw new Error('Lead not found');
    }
    if (lead.contactId) {
      throw new Error('Lead already converted');
    }

    const contact = await this.contacts.create(workspaceId, {
      name: input.name?.trim() || lead.name,
      email: input.email ?? lead.email,
      phone: input.phone ?? lead.phone,
      notes: input.notes ?? lead.notes,
    });

    const converted = await this.leads.markConverted(
      workspaceId,
      id,
      contact.id,
    );
    if (!converted) {
      throw new Error('Lead not found');
    }

    await this.eventBus.emit({
      type: EVENT_TYPES.LEAD_CONVERTED,
      workspaceId,
      payload: {
        leadId: converted.id,
        contactId: contact.id,
        name: converted.name,
      },
    });

    return { lead: converted, contactId: contact.id };
  }

  async delete(workspaceId: WorkspaceId, id: string): Promise<void> {
    const existing = await this.leads.findById(workspaceId, id);
    const deleted = existing ? await this.leads.delete(workspaceId, id) : false;
    if (!existing || !deleted) {
      throw new Error('Lead not found');
    }
    await this.eventBus.emit({
      type: EVENT_TYPES.LEAD_DELETED,
      workspaceId,
      payload: { leadId: id, name: existing.name },
    });
  }

  /**
   * Make a team member responsible for the lead (or clear it with null).
   * The new assignee gets an email unless they assigned it to themselves.
   */
  async assign(
    workspaceId: WorkspaceId,
    id: string,
    assigneeId: string | null,
    actorId: string,
  ): Promise<Lead> {
    const existing = await this.leads.findById(workspaceId, id);
    if (!existing) {
      throw new Error('Lead not found');
    }
    if (assigneeId && !(await this.members.findByUserAndWorkspace(assigneeId as UserId, workspaceId))) {
      throw new InvalidLeadAssigneeError();
    }
    if ((existing.assigneeId ?? null) === assigneeId) return existing;

    const lead = await this.leads.assign(workspaceId, id, assigneeId);
    if (!lead) {
      throw new Error('Lead not found');
    }
    await this.eventBus.emit({
      type: EVENT_TYPES.LEAD_ASSIGNED,
      workspaceId,
      payload: {
        leadId: id,
        name: lead.name,
        assigneeId,
        previousAssigneeId: existing.assigneeId ?? null,
        by: actorId,
      },
    });

    if (assigneeId && assigneeId !== actorId) {
      try {
        const [assignee, actor] = await Promise.all([
          this.users.findById(assigneeId as UserId),
          this.users.findById(actorId as UserId),
        ]);
        if (assignee?.email) {
          await this.mail.deliver({
            type: 'system.notification',
            to: assignee.email,
            subject: `ליד שויך אליך: ${lead.name}`,
            workspaceId,
            userId: assigneeId,
            data: { leadId: id, name: lead.name, phone: lead.phone ?? '', assignedBy: actor?.name ?? '' },
            content: {
              paragraphs: [
                `הליד ${lead.name} שויך אליך${actor?.name ? ` על ידי ${actor.name}` : ''}.`,
                ...(lead.phone ? [`טלפון: ${lead.phone}`] : []),
              ],
              action: { label: 'מעבר לליד', url: appLink(`/crm/leads/${id}`, { workspaceId }) },
            },
          });
        }
      } catch (err) {
        console.error('[crm] assignment email failed', err);
      }
    }
    return lead;
  }

  /** How many leads are in each stage (legacy statuses counted in their stage). */
  async stageCounts(workspaceId: WorkspaceId): Promise<Record<string, number>> {
    const [stages, byStatus] = await Promise.all([
      workspaceCrmStages(workspaceId, this.settings),
      this.leads.countByStatus(workspaceId),
    ]);
    const counts: Record<string, number> = Object.fromEntries(stages.map((stage) => [stage.id, 0]));
    for (const [status, count] of Object.entries(byStatus)) {
      const stage = resolveLeadStage(status, stages);
      counts[stage.id] = (counts[stage.id] ?? 0) + count;
    }
    return counts;
  }

  count(workspaceId: WorkspaceId): Promise<number> {
    return this.leads.countByWorkspace(workspaceId);
  }
}
