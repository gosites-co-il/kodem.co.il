import { STUB_LLM_NAME, emptyBusinessKnowledge, type BusinessProfile, type WorkspaceId } from '@kodem/contracts';
import {
  AgentNotReadyError,
  AgentTryService,
  InvalidAgentMessageError,
  sanitizeHistory,
} from './agent-try.service';

const ws = 'ws_agent' as WorkspaceId;
const stub = { name: STUB_LLM_NAME, complete: async () => '' };
const usage = { assertAndTrack: jest.fn() };
const settings = { markTried: async () => undefined };
const reports = { findByWorkspace: async () => null };

const profile = {
  workspaceId: ws,
  name: 'מספרת דנה',
  services: ['תספורת'],
  products: [],
  phones: ['03-5555555'],
  emails: [],
  addresses: [],
  knowledge: {
    ...emptyBusinessKnowledge(),
    openingHours: { value: { text: 'א׳–ה׳ 9–18' }, source: 'user', confidence: 1, verified: true },
  },
} as unknown as BusinessProfile;

describe('AgentTryService', () => {
  it('answers from the saved profile without metering the stub', async () => {
    const service = new AgentTryService(stub, usage, { findByWorkspace: async () => profile }, reports, settings);
    const res = await service.reply(ws, { message: 'מתי אתם פתוחים?' });
    expect(res.reply).toContain('9–18');
    expect(usage.assertAndTrack).not.toHaveBeenCalled();
  });

  it('rejects empty messages and workspaces without a profile', async () => {
    const service = new AgentTryService(stub, usage, { findByWorkspace: async () => null }, reports);
    await expect(service.reply(ws, { message: '  ' })).rejects.toBeInstanceOf(InvalidAgentMessageError);
    await expect(service.reply(ws, { message: 'שלום' })).rejects.toBeInstanceOf(AgentNotReadyError);
  });

  it('remembers that the owner tried the agent, only after it answered', async () => {
    const tried: string[] = [];
    const settings = { markTried: async (id: string) => void tried.push(id) };
    const notReady = new AgentTryService(stub, usage, { findByWorkspace: async () => null }, reports, settings);
    await expect(notReady.reply(ws, { message: 'שלום' })).rejects.toBeInstanceOf(AgentNotReadyError);
    expect(tried).toEqual([]);

    const service = new AgentTryService(stub, usage, { findByWorkspace: async () => profile }, reports, settings);
    await service.reply(ws, { message: 'מתי אתם פתוחים?' });
    expect(tried).toEqual([ws]);
  });

  it('drops malformed history turns', () => {
    expect(
      sanitizeHistory([{ role: 'customer', text: ' היי ' }, { role: 'system', text: 'x' }, 'bad', { role: 'agent', text: '' }]),
    ).toEqual([{ role: 'customer', text: 'היי' }]);
  });
});
