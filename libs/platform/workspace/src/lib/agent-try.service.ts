import {
  AGENT_MAX_HISTORY,
  AGENT_MAX_MESSAGE_LENGTH,
  type AgentMessage,
  type AgentTurnResult,
  type LLMProvider,
  type WorkspaceId,
} from '@kodem/contracts';
import { AgentSettingsRepository, BusinessProfileRepository } from '@kodem/database';
import { AgentEngine } from '@kodem/engines/agent';
import { defaultLLMProvider, withUsageMeter } from '@kodem/platform/ai';
import { UsageService } from '@kodem/platform/usage';
import { RateLimitService } from '@kodem/shared/utils';
import { agentKnowledge, pendingFacts } from '@kodem/workspace/bkm';

export class AgentNotReadyError extends Error {
  constructor() {
    super('The business profile is not ready yet');
    this.name = 'AgentNotReadyError';
  }
}

export class AgentTryRateLimitError extends Error {
  constructor(readonly resetAt: number) {
    super('Too many agent test messages');
    this.name = 'AgentTryRateLimitError';
  }
}

export class InvalidAgentMessageError extends Error {
  constructor() {
    super('Message is required');
    this.name = 'InvalidAgentMessageError';
  }
}

/** Keep only well-formed turns, trimmed and capped. */
export function sanitizeHistory(raw: unknown): AgentMessage[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(
      (m): m is AgentMessage =>
        typeof m === 'object' &&
        m !== null &&
        (m.role === 'customer' || m.role === 'agent') &&
        typeof m.text === 'string' &&
        m.text.trim().length > 0,
    )
    .slice(-AGENT_MAX_HISTORY)
    .map((m) => ({ role: m.role, text: m.text.trim().slice(0, AGENT_MAX_MESSAGE_LENGTH * 2) }));
}

/**
 * "Try your agent": the owner chats as a customer with the agent, which
 * answers from the saved profile and knowledge. The chat is not saved, only the
 * fact that the owner tried: it is required before turning the agent on.
 */
export class AgentTryService {
  // Shared across instances: one process-wide budget per workspace.
  private static readonly limiter = new RateLimitService(30, 10 * 60 * 1000);

  constructor(
    private readonly llm: LLMProvider = defaultLLMProvider,
    private readonly usage: Pick<UsageService, 'assertAndTrack'> = new UsageService(),
    private readonly profiles: Pick<BusinessProfileRepository, 'findByWorkspace'> = new BusinessProfileRepository(),
    private readonly settings: Pick<AgentSettingsRepository, 'find' | 'markTried'> = new AgentSettingsRepository(),
  ) {}

  async reply(
    workspaceId: WorkspaceId,
    body: { message?: unknown; history?: unknown },
  ): Promise<AgentTurnResult> {
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    if (!message || message.length > AGENT_MAX_MESSAGE_LENGTH) {
      throw new InvalidAgentMessageError();
    }

    const limit = AgentTryService.limiter.check(`agent-try:${workspaceId}`);
    if (!limit.allowed) throw new AgentTryRateLimitError(limit.resetAt);

    const profile = await this.profiles.findByWorkspace(workspaceId);
    if (!profile) throw new AgentNotReadyError();
    const { approvedOnly = true } = await this.settings.find(workspaceId);

    // Over the plan's ai_requests limit the meter throws and the agent
    // answers with its keyword fallback instead.
    const llm = withUsageMeter(this.llm, async () => {
      await this.usage.assertAndTrack({
        workspaceId,
        metric: 'ai_requests',
        metadata: { feature: 'agent_try' },
      });
    });

    const engine = new AgentEngine(llm);
    const turn = { history: sanitizeHistory(body.history), message };
    const result = await engine.reply({ ...agentKnowledge(profile, { approvedOnly }), ...turn });

    // Show the owner an answer that only waits for their approval.
    const pending = approvedOnly && !result.grounded ? pendingFacts(profile) : [];
    if (pending.length) {
      const full = await engine.reply({ ...agentKnowledge(profile, { approvedOnly: false }), ...turn });
      const used = new Set(full.sources);
      const facts = pending.filter((fact) => used.has(fact.topic === 'products' ? 'services' : fact.topic));
      if (full.grounded && facts.length) result.unapproved = { reply: full.reply, facts };
    }
    await this.settings.markTried(workspaceId);
    return result;
  }
}
