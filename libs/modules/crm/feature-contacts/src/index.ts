import {
  applyContactExtras,
  Contact,
  ContactListQuery,
  ContactListResult,
  crmPage,
  CreateContactInput,
  UpdateContactInput,
  WorkspaceId,
} from '@kodem/contracts';
import { EVENT_TYPES, KodemEventBus } from '@kodem/events';
import { CrmContactRepository, CrmSettingsRepository, PrismaEventStore } from '@kodem/database';

export type { Contact, CrmContact } from '@kodem/contracts';

/** Groups or custom field values that do not fit the workspace's settings. */
export class InvalidContactDataError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidContactDataError';
  }
}

/** A contact with conversations cannot be deleted: the history needs it. */
export class ContactHasConversationsError extends Error {
  constructor(readonly conversations: number) {
    super(
      conversations === 1
        ? 'לאיש הקשר יש שיחה, ולכן אי אפשר למחוק אותו.'
        : `לאיש הקשר יש ${conversations} שיחות, ולכן אי אפשר למחוק אותו.`,
    );
    this.name = 'ContactHasConversationsError';
  }
}

type ContactServiceDeps = {
  contacts: CrmContactRepository;
  settings: Pick<CrmSettingsRepository, 'find'>;
  eventBus: Pick<KodemEventBus, 'emit'>;
};

export class ContactService {
  private readonly contacts: CrmContactRepository;
  private readonly settings: ContactServiceDeps['settings'];
  private readonly eventBus: ContactServiceDeps['eventBus'];

  constructor(deps: Partial<ContactServiceDeps> = {}) {
    this.contacts = deps.contacts ?? new CrmContactRepository();
    this.settings = deps.settings ?? new CrmSettingsRepository();
    this.eventBus = deps.eventBus ?? new KodemEventBus(new PrismaEventStore());
  }

  create(
    workspaceId: WorkspaceId,
    input: CreateContactInput,
  ): Promise<Contact> {
    if (!input.name?.trim()) {
      throw new Error('Contact name is required');
    }
    return this.contacts.create(workspaceId, input);
  }

  list(workspaceId: WorkspaceId): Promise<Contact[]> {
    return this.contacts.findByWorkspace(workspaceId);
  }

  async search(workspaceId: WorkspaceId, query: ContactListQuery): Promise<ContactListResult> {
    const { page, pageSize } = crmPage(query.page, query.limit);
    const { contacts, total } = await this.contacts.search(workspaceId, {
      q: query.q,
      groupId: query.group,
      skip: (page - 1) * pageSize,
      take: pageSize,
    });
    return { contacts, total, page, pageSize };
  }

  get(workspaceId: WorkspaceId, id: string): Promise<Contact | null> {
    return this.contacts.findById(workspaceId, id);
  }

  async update(
    workspaceId: WorkspaceId,
    id: string,
    input: UpdateContactInput,
  ): Promise<Contact> {
    const existing = await this.contacts.findById(workspaceId, id);
    if (!existing) {
      throw new Error('Contact not found');
    }
    if (input.name !== undefined && !input.name.trim()) {
      throw new InvalidContactDataError('שם איש הקשר הוא שדה חובה');
    }
    const next: UpdateContactInput = { ...input };
    if (input.groupIds !== undefined || input.customFields !== undefined) {
      const settings = await this.settings.find(workspaceId);
      const extras = applyContactExtras(existing, input, {
        groups: settings?.groups ?? [],
        fields: settings?.fields ?? [],
      });
      if ('message' in extras) throw new InvalidContactDataError(extras.message);
      next.groupIds = extras.groupIds;
      next.customFields = extras.customFields;
    }
    const updated = await this.contacts.update(workspaceId, id, next);
    if (!updated) {
      throw new Error('Contact not found');
    }
    const changed = (['name', 'email', 'phone', 'notes', 'groupIds', 'customFields'] as const).filter(
      (key) => input[key] !== undefined && JSON.stringify(existing[key] ?? null) !== JSON.stringify(updated[key] ?? null),
    );
    if (changed.length) {
      await this.eventBus.emit({
        type: EVENT_TYPES.CONTACT_UPDATED,
        workspaceId,
        payload: { contactId: id, name: updated.name, changed },
      });
    }
    return updated;
  }

  async delete(workspaceId: WorkspaceId, id: string): Promise<void> {
    const existing = await this.contacts.findById(workspaceId, id);
    if (!existing) {
      throw new Error('Contact not found');
    }
    const conversations = await this.contacts.conversationCount(workspaceId, id);
    if (conversations > 0) {
      throw new ContactHasConversationsError(conversations);
    }
    if (!(await this.contacts.delete(workspaceId, id))) {
      throw new Error('Contact not found');
    }
    await this.eventBus.emit({
      type: EVENT_TYPES.CONTACT_DELETED,
      workspaceId,
      payload: { contactId: id, name: existing.name },
    });
  }

  count(workspaceId: WorkspaceId): Promise<number> {
    return this.contacts.countByWorkspace(workspaceId);
  }
}
