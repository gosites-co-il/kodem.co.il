import {
  emptyBusinessKnowledge,
  type BusinessProfile,
  type KodemEvent,
  type WorkspaceId,
} from '@kodem/contracts';
import { insightEngine, MAX_INSIGHTS } from '@kodem/engines/insight';
import { recommendationEngine } from '@kodem/engines/recommendation';
import { runEnginePipeline } from './pipeline';

const workspaceId = 'ws_1' as WorkspaceId;

function profile(overrides: Partial<BusinessProfile> = {}): BusinessProfile {
  const now = new Date();
  return {
    workspaceId,
    name: 'מספרת דנה',
    industry: 'טיפוח',
    emails: [],
    phones: ['03-5555555'],
    addresses: [],
    socialProfiles: [],
    services: ['תספורת', 'צבע'],
    products: [],
    communicationChannels: [],
    hypotheses: [],
    verifiedFields: [],
    knowledge: emptyBusinessKnowledge(),
    version: 1,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

const keys = (insights: { key?: string }[]) => insights.map((i) => i.key);

describe('insight engine', () => {
  it('opens with what Kodem understood, in Hebrew, and caps at 5', async () => {
    const res = await insightEngine.run({ workspaceId, profile: profile({ phones: [] }), eventCount: 0 });
    const insights = res.data?.insights ?? [];
    expect(insights[0]).toMatchObject({ key: 'profile_understood', title: 'הבנו את מספרת דנה' });
    expect(insights[0]?.what).toContain('תספורת');
    expect(insights.length).toBeGreaterThanOrEqual(3);
    expect(insights.length).toBeLessThanOrEqual(MAX_INSIGHTS);
  });

  it('flags a missing messaging channel only when none is connected', async () => {
    const none = await insightEngine.run({ workspaceId, profile: profile(), eventCount: 0 });
    const wa = await insightEngine.run({
      workspaceId,
      profile: profile(),
      eventCount: 0,
      connectedChannels: ['whatsapp'],
    });
    expect(keys(none.data?.insights ?? [])).toContain('no_messaging_channel');
    expect(keys(wa.data?.insights ?? [])).not.toContain('no_messaging_channel');
  });

  it('does not flag hours when the knowledge has them', async () => {
    const knowledge = {
      ...emptyBusinessKnowledge(),
      openingHours: { value: { text: 'א׳–ה׳ 9–18' }, source: 'user' as const, confidence: 1, verified: true },
    };
    const res = await insightEngine.run({ workspaceId, profile: profile({ knowledge }), eventCount: 0 });
    expect(keys(res.data?.insights ?? [])).not.toContain('missing_hours');
  });
});

describe('recommendation engine', () => {
  it('makes connecting WhatsApp the single primary when no channel is connected', async () => {
    const insights = (await insightEngine.run({ workspaceId, profile: profile(), eventCount: 0 })).data?.insights ?? [];
    const res = await recommendationEngine.run({ workspaceId, insights });
    expect(res.data?.primary.action).toContain('WhatsApp');
    expect(res.data?.alternatives.every((a) => !a.isPrimary)).toBe(true);
    expect(res.data?.alternatives.length).toBeLessThanOrEqual(2);
  });

  it('falls back to trying the agent when nothing is missing', async () => {
    const res = await recommendationEngine.run({ workspaceId, insights: [] });
    expect(res.data?.primary.action).toContain('הסוכן');
    expect(res.data?.alternatives).toEqual([]);
  });
});

describe('agent activity insight', () => {
  it('reports what the agent did this week, second after the profile', async () => {
    const res = await insightEngine.run({
      workspaceId,
      profile: profile(),
      eventCount: 0,
      connectedChannels: ['whatsapp'],
      agentActivity: { days: 7, conversations: 12, replies: 30, handoffs: 2, leads: 4 },
    });
    const insights = res.data?.insights ?? [];
    expect(keys(insights)[1]).toBe('agent_activity');
    expect(insights[1].title).toBe('הסוכן ענה ל-12 לקוחות השבוע');
    expect(insights[1].what).toContain('נפתחו 4 לידים');
  });

  it('stays silent when the agent did nothing', async () => {
    const res = await insightEngine.run({
      workspaceId,
      profile: profile(),
      eventCount: 0,
      agentActivity: { days: 7, conversations: 0, replies: 0, handoffs: 0, leads: 0 },
    });
    expect(keys(res.data?.insights ?? [])).not.toContain('agent_activity');
  });
});

describe('runEnginePipeline', () => {
  it('returns exactly one primary recommendation', async () => {
    const event = { id: 'e1', type: 'lead.created', workspaceId, payload: {}, createdAt: new Date() } as unknown as KodemEvent;
    const result = await runEnginePipeline(event, {
      workspaceName: 'מספרת דנה',
      existingProfile: profile(),
      eventCount: 3,
    });
    expect(result.recommendationDrafts.filter((r) => r.isPrimary)).toHaveLength(1);
    expect(result.insightDrafts.length).toBeGreaterThanOrEqual(3);
  });
});
