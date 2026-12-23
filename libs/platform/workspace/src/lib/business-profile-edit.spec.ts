import { emptyBusinessKnowledge, type BusinessProfile, type BusinessReport, type WorkspaceId } from '@kodem/contracts';
import {
  BusinessProfileChangedError,
  BusinessProfileEditService,
  BusinessProfileNotFoundError,
  InvalidBusinessDetailsError,
  applyOwnerDetails,
  detailsOf,
  parseBusinessDetails,
} from './business-profile-edit';
import { mergeProfileFacts } from './profile-merge';

const ws = 'ws_1' as WorkspaceId;

function profile(partial: Partial<BusinessProfile> = {}): BusinessProfile {
  return {
    workspaceId: ws,
    name: 'מספרת דנה',
    emails: [],
    phones: ['03-5555555'],
    addresses: ['הרצל 1'],
    socialProfiles: [],
    services: ['שירות ליבה'],
    products: [],
    communicationChannels: [],
    hypotheses: [],
    verifiedFields: [],
    knowledge: emptyBusinessKnowledge(),
    version: 3,
    createdAt: new Date('2026-12-01'),
    updatedAt: new Date('2026-12-20'),
    ...partial,
  };
}

describe('parseBusinessDetails', () => {
  const base = detailsOf(profile());

  it('trims, drops empty and repeated items', () => {
    const next = parseBusinessDetails({ ...base, name: ' דנה ', services: [' צבע ', '', 'צבע', 7] });
    expect(next.name).toBe('דנה');
    expect(next.services).toEqual(['צבע']);
  });

  it('requires a name', () => {
    expect(() => parseBusinessDetails({ ...base, name: ' ' })).toThrow(InvalidBusinessDetailsError);
    expect(() => parseBusinessDetails(null)).toThrow(InvalidBusinessDetailsError);
  });

  it('accepts only web addresses as the website', () => {
    expect(parseBusinessDetails({ ...base, website: 'dana.co.il' }).website).toBe('https://dana.co.il');
    expect(() => parseBusinessDetails({ ...base, website: 'javascript:alert(1)' })).toThrow(InvalidBusinessDetailsError);
  });
});

describe('applyOwnerDetails', () => {
  it('hides the placeholder service from the owner', () => {
    expect(detailsOf(profile()).services).toEqual([]);
  });

  it('is not overwritten by a later sync, including what was emptied', () => {
    const current = profile();
    const { profile: next, changed } = applyOwnerDetails(current, {
      ...detailsOf(current),
      phones: [],
      addresses: ['הרצל 2'],
    });
    expect(changed).toEqual(['phone', 'address']);
    const synced = mergeProfileFacts(next, [
      { field: 'phone', value: '03-5555555', source: 'GOOGLE_BUSINESS' },
      { field: 'address', value: 'הרצל 1', source: 'GOOGLE_BUSINESS' },
    ]).profile;
    expect(synced.phones).toEqual([]);
    expect(synced.addresses).toEqual(['הרצל 2']);
  });

  it('leaves empty details the owner did not touch open to a sync', () => {
    const current = profile();
    const next = applyOwnerDetails(current, detailsOf(current)).profile;
    const synced = mergeProfileFacts(next, [{ field: 'email', value: 'a@b.co', source: 'GOOGLE_BUSINESS' }]).profile;
    expect(synced.emails).toEqual(['a@b.co']);
  });
});

const report = {
  understanding: { agentPlan: { systemPrompt: 'אתה הנציג', overview: '', workflow: '', tools: [] } },
} as unknown as BusinessReport;

describe('BusinessProfileEditService', () => {
  function setup(stored: BusinessProfile | null, saves = true) {
    const saved: BusinessProfile[] = [];
    const events: { type: string; payload: unknown }[] = [];
    const required: string[] = [];
    const service = new BusinessProfileEditService(
      {
        findByWorkspace: async () => stored,
        updateIfUnchanged: async (next: BusinessProfile) => {
          if (saves) saved.push(next);
          return saves;
        },
      },
      { emit: async (event: { type: string; payload: unknown }) => void events.push(event) },
      { findByWorkspace: async () => report },
      { requireApprovedFacts: async (id: string) => void required.push(id) },
    );
    return { service, saved, events, required };
  }
  const revision = new Date('2026-12-20').toISOString();
  const knowledge = {
    ...emptyBusinessKnowledge(),
    tone: { value: 'חם', source: 'user', confidence: 1, verified: true },
  };

  it('saves the knowledge and records the change', async () => {
    const t = setup(profile());
    await t.service.save(ws, 'u1', { revision, knowledge });
    expect(t.saved[0].knowledge?.tone?.value).toBe('חם');
    expect(t.saved[0].phones).toEqual(['03-5555555']);
    expect(t.events).toEqual([
      { type: 'business_profile.field.updated', workspaceId: ws, payload: { workspaceId: ws, by: 'u1', fields: ['knowledge'] } },
    ]);
  });

  it('does not approve the suggested instructions unless the owner did', async () => {
    const suggestion = { value: 'אתה הנציג', source: 'ai', confidence: 0.5, verified: false };
    const untouched = setup(profile());
    await untouched.service.save(ws, 'u1', { revision, knowledge: { ...knowledge, instructions: suggestion } });
    expect(untouched.saved[0].knowledge?.instructions?.verified).toBe(false);
    const edited = setup(profile());
    await edited.service.save(ws, 'u1', { revision, knowledge: { ...knowledge, instructions: { ...suggestion, value: 'דבר בקצרה' } } });
    expect(edited.saved[0].knowledge?.instructions).toMatchObject({ value: 'דבר בקצרה', source: 'user', verified: true });
    const deleted = setup(profile());
    await deleted.service.save(ws, 'u1', { revision, knowledge });
    expect(deleted.saved[0].knowledge?.removed).toContain('instructions');
  });

  it('approves the facts the owner saw, and applies the rule once nothing waits', async () => {
    const some = setup(profile());
    await some.service.save(ws, 'u1', { approve: [{ id: 'details:phones', text: '03-5555555' }] });
    expect(some.events[0].payload).toMatchObject({ fields: ['details:phones'] });
    expect(some.required).toEqual([]);

    const all = setup(profile());
    await all.service.save(ws, 'u1', {
      approve: [{ id: 'details:phones', text: '03-5555555' }, { id: 'details:addresses', text: 'הרצל 1' }],
    });
    expect(all.required).toEqual([ws]);
    await expect(all.service.save(ws, 'u1', { approve: [{ id: 'details:phones', text: 'אחר' }] })).rejects.toBeInstanceOf(BusinessProfileChangedError);
  });

  it('refuses an edit made on an old copy', async () => {
    const old = setup(profile());
    await expect(old.service.save(ws, 'u1', { revision: '2026-12-19T00:00:00.000Z', knowledge })).rejects.toBeInstanceOf(BusinessProfileChangedError);
    const raced = setup(profile(), false);
    await expect(raced.service.save(ws, 'u1', { revision, knowledge })).rejects.toBeInstanceOf(BusinessProfileChangedError);
    expect(raced.events).toEqual([]);
  });

  it('refuses when there is no profile yet', async () => {
    await expect(setup(null).service.save(ws, 'u1', { revision, knowledge })).rejects.toBeInstanceOf(BusinessProfileNotFoundError);
  });

  it('ignores malformed knowledge instead of wiping what is stored', async () => {
    const t = setup(profile({ knowledge: { ...emptyBusinessKnowledge(), tone: { value: 'חם', source: 'user', confidence: 1, verified: true } } }));
    await t.service.save(ws, 'u1', { revision, knowledge: 'oops' });
    expect(t.saved).toEqual([]);
  });
});
