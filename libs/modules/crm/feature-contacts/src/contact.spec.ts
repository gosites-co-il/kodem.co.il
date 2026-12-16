import { applyContactExtras, type Contact, type CrmSettings, type WorkspaceId } from '@kodem/contracts';
import type { CrmContactRepository } from '@kodem/database';
import { ContactHasConversationsError, ContactService, InvalidContactDataError } from './index';

const ws = 'ws_1' as WorkspaceId;
const settings: CrmSettings = {
  stages: [],
  groups: [
    { id: 'g_vip', name: 'VIP', color: '#f00' },
    { id: 'g_tlv', name: 'תל אביב', color: '#00f' },
  ],
  fields: [
    { id: 'f_city', name: 'עיר', type: 'text', aiOnly: false, active: true },
    { id: 'f_budget', name: 'תקציב', type: 'number', aiOnly: false, active: true },
    { id: 'f_ai', name: 'סיכום לסוכן', type: 'text', aiOnly: true, active: true },
    { id: 'f_old', name: 'ישן', type: 'text', aiOnly: false, active: false },
  ],
};
const empty = { groupIds: [], customFields: {} };

describe('applyContactExtras', () => {
  it('sets known groups, deduped', () => {
    expect(applyContactExtras(empty, { groupIds: ['g_vip', 'g_vip', 'g_tlv'] }, settings)).toMatchObject({
      ok: true,
      groupIds: ['g_vip', 'g_tlv'],
    });
    expect(applyContactExtras(empty, { groupIds: ['g_nope'] }, settings).ok).toBe(false);
  });

  it('validates and clears fields, keeping AI-only and removed values', () => {
    const current = { groupIds: [], customFields: { f_ai: 'מעוניין בטיפול', f_old: 'x', f_city: 'חיפה' } };
    const res = applyContactExtras(current, { customFields: { f_city: ' ', f_budget: '1500' } }, settings);
    expect(res).toEqual({
      ok: true,
      groupIds: [],
      customFields: { f_ai: 'מעוניין בטיפול', f_old: 'x', f_budget: 1500 },
    });
    expect(applyContactExtras(empty, { customFields: { f_budget: 'הרבה' } }, settings)).toEqual({
      ok: false,
      message: 'בשדה "תקציב" צריך להיות מספר',
    });
    expect(applyContactExtras(empty, { customFields: { f_ai: 'x' } }, settings).ok).toBe(false);
    expect(applyContactExtras(empty, { customFields: { f_old: 'x' } }, settings).ok).toBe(false);
    expect(applyContactExtras(empty, { customFields: { f_city: 'א'.repeat(501) } }, settings).ok).toBe(false);
  });
});

describe('ContactService', () => {
  function setup(conversations = 0) {
    let contact: Contact = {
      id: 'ctc_1',
      workspaceId: ws,
      name: 'דנה',
      groupIds: [],
      customFields: {},
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    const events: { type: string; payload: Record<string, unknown> }[] = [];
    let deleted = false;
    const contacts = {
      findById: async () => contact,
      update: async (_w: WorkspaceId, _id: string, input: Partial<Contact>) => {
        contact = { ...contact, ...input } as Contact;
        return contact;
      },
      conversationCount: async () => conversations,
      delete: async () => {
        deleted = true;
        return true;
      },
    } as unknown as CrmContactRepository;
    const service = new ContactService({
      contacts,
      settings: { find: async () => settings },
      eventBus: {
        emit: async (event) => {
          events.push({ type: event.type, payload: event.payload as Record<string, unknown> });
          return event as never;
        },
      },
    });
    return { service, events, wasDeleted: () => deleted };
  }

  it('saves groups and fields and emits contact.updated with what changed', async () => {
    const t = setup();
    const contact = await t.service.update(ws, 'ctc_1', { groupIds: ['g_vip'], customFields: { f_city: 'חיפה' } });
    expect(contact.groupIds).toEqual(['g_vip']);
    expect(contact.customFields).toEqual({ f_city: 'חיפה' });
    expect(t.events).toEqual([
      { type: 'contact.updated', payload: { contactId: 'ctc_1', name: 'דנה', changed: ['groupIds', 'customFields'] } },
    ]);
  });

  it('rejects unknown groups without saving', async () => {
    const t = setup();
    await expect(t.service.update(ws, 'ctc_1', { groupIds: ['g_nope'] })).rejects.toBeInstanceOf(InvalidContactDataError);
    expect(t.events).toEqual([]);
  });

  it('does not delete a contact with conversations', async () => {
    const t = setup(2);
    await expect(t.service.delete(ws, 'ctc_1')).rejects.toBeInstanceOf(ContactHasConversationsError);
    expect(t.wasDeleted()).toBe(false);
  });

  it('deletes a contact without conversations and emits contact.deleted', async () => {
    const t = setup(0);
    await t.service.delete(ws, 'ctc_1');
    expect(t.wasDeleted()).toBe(true);
    expect(t.events[0]).toEqual({ type: 'contact.deleted', payload: { contactId: 'ctc_1', name: 'דנה' } });
  });
});
