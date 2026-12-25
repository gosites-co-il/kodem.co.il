import { BeforeApplicationShutdown, Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { KodemEvent, type Workspace } from '@kodem/contracts';
import { EVENT_TYPES } from '@kodem/events';
import {
  PrismaEventStore,
  WorkspaceRepository,
  BusinessProfileRepository,
  InsightRepository,
  RecommendationRepository,
  WorkspaceChannelRepository,
  AgentActivityRepository,
  getPrismaClient,
} from '@kodem/database';
import { runEnginePipeline } from '@kodem/engines/pipeline';
import { ChannelAgentService, MAX_INTERRUPTIONS } from '@kodem/platform/agent';
import { CrawlMailer, FirstCrawl } from '@kodem/platform/site-crawl';
import { WorkspaceSetupService } from '@kodem/platform/workspace';
import {
  toInsight,
  toRecommendation,
  prioritize,
} from '@kodem/workspace/bkm';
import { runsJob } from './worker-jobs';

/** Sign of life for the event in work; well inside the store's lease. */
const CLAIM_RENEW_MS = 30_000;
/** How often to look for events whose worker stopped. */
const RECOVERY_CHECK_MS = 30_000;

const EVENTS_WITHOUT_INSIGHTS = new Set<string>([
  EVENT_TYPES.MESSAGE_SENT,
  EVENT_TYPES.MESSAGE_FAILED,
  EVENT_TYPES.CONVERSATION_CREATED,
  EVENT_TYPES.CONVERSATION_UPDATED,
  // A crawl changes what we know only once it is analyzed: SITE_ANALYSIS_COMPLETED.
  EVENT_TYPES.SITE_CRAWL_STARTED,
  EVENT_TYPES.SITE_CRAWL_COMPLETED,
  EVENT_TYPES.SITE_CRAWL_AWAITING_APPROVAL,
  EVENT_TYPES.SITE_CRAWL_FAILED,
  EVENT_TYPES.SITE_CRAWL_CANCELED,
  EVENT_TYPES.SITE_PAGE_DELETED,
]);

function payloadString(payload: unknown, key: string): string | undefined {
  if (typeof payload !== 'object' || payload === null) return undefined;
  const value = (payload as Record<string, unknown>)[key];
  return typeof value === 'string' && value ? value : undefined;
}

/** A business was approved, or the guest who approved it signed up. */
export function opensWorkspace({ type, payload }: Pick<KodemEvent, 'type' | 'payload'>): boolean {
  if (type === EVENT_TYPES.WORKSPACE_CREATED) return true;
  return type === EVENT_TYPES.WORKSPACE_UPDATED && (payload as { claimed?: unknown } | null)?.claimed === true;
}

@Injectable()
export class EventProcessorService implements OnModuleInit, BeforeApplicationShutdown {
  private readonly logger = new Logger(EventProcessorService.name);
  private readonly eventStore = new PrismaEventStore();
  private readonly workspaceRepo = new WorkspaceRepository();
  private readonly profileRepo = new BusinessProfileRepository();
  private readonly insightRepo = new InsightRepository();
  private readonly recommendationRepo = new RecommendationRepository();
  private readonly channelRepo = new WorkspaceChannelRepository();
  private readonly setupService = new WorkspaceSetupService();
  private readonly channelAgent = new ChannelAgentService();
  private readonly crawlMailer = new CrawlMailer();
  private readonly firstCrawl = new FirstCrawl();
  private readonly agentActivity = new AgentActivityRepository();
  private interval?: ReturnType<typeof setInterval>;
  private current: Promise<number> | null = null;
  private stopping = false;
  private lastRecoveryCheck = 0;

  onModuleInit() {
    if (!runsJob('events')) return;
    const pollMs = Number(process.env.WORKER_POLL_MS ?? 2000);
    this.logger.log(`Event processor started (poll every ${pollMs}ms)`);
    this.interval = setInterval(() => void this.poll(), pollMs);
  }

  /** On a deploy or restart: take nothing new, and finish the event in work. */
  async beforeApplicationShutdown(): Promise<void> {
    this.stopping = true;
    if (this.interval) clearInterval(this.interval);
    await this.current?.catch(() => undefined);
  }

  /** A failed pass (e.g. the database is away) must not take the worker down. */
  private async poll(): Promise<void> {
    try {
      await this.processPending();
    } catch (error) {
      this.logger.error(`Processing pass failed: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  async processPending(): Promise<number> {
    if (this.current || this.stopping || !runsJob('events')) return 0;
    this.current = this.runPass();
    try {
      return await this.current;
    } finally {
      this.current = null;
    }
  }

  private async runPass(): Promise<number> {
    await this.recoverInterrupted();
    const events = await this.eventStore.findPending(5);
    let processed = 0;
    for (const event of events) {
      if (this.stopping) break;
      if (!(await this.eventStore.claim(event.id))) continue;
      const alive = setInterval(() => {
        this.eventStore.renewClaim(event.id).catch(() => undefined);
      }, CLAIM_RENEW_MS);
      try {
        await this.processEvent(event);
        processed += 1;
      } finally {
        clearInterval(alive);
      }
    }
    return processed;
  }

  private async recoverInterrupted(): Promise<void> {
    if (Date.now() - this.lastRecoveryCheck < RECOVERY_CHECK_MS) return;
    const count = await this.eventStore.requeueInterrupted();
    this.lastRecoveryCheck = Date.now();
    if (count > 0) this.logger.warn(`${count} interrupted event(s) went back to the queue`);
  }

  /** The channel agent answers a new customer message (when it is on), and settles the event. */
  private async answerInbound(event: KodemEvent): Promise<void> {
    const conversationId = payloadString(event.payload, 'conversationId');
    const messageId = payloadString(event.payload, 'messageId');
    if (!conversationId || !messageId) {
      await this.eventStore.markCompleted(event.id);
      return;
    }
    const outcome = await this.channelAgent.processInbound(
      { workspaceId: event.workspaceId, conversationId, messageId },
      event.failedAttempts ?? 0,
      {
        interruptions: event.interruptions,
        sendStarted: event.sendStarted,
        onSending: () => this.eventStore.markSending(event.id),
      },
    );
    if (outcome.status === 'retry') {
      await this.eventStore.scheduleRetry(event.id, outcome.error, new Date(Date.now() + outcome.delayMs));
      this.logger.warn(`Reply in ${conversationId} failed, retrying in ${outcome.delayMs / 1000}s: ${outcome.error}`);
      return;
    }
    if (outcome.status === 'failed') {
      await this.eventStore.markFailed(event.id, outcome.error);
      this.logger.error(`Reply in ${conversationId} failed: ${outcome.error}`);
      return;
    }
    await this.eventStore.markCompleted(event.id);
    if (outcome.status === 'skipped') {
      this.logger.log(`Agent did not answer in ${conversationId}: ${outcome.reason}`);
    }
    if (outcome.status === 'replied') {
      this.logger.log(
        `Agent replied in ${conversationId} (handoff=${outcome.handoff}, grounded=${outcome.grounded})`,
      );
    }
  }

  /** Only asks for it: the crawler finds the pages. Setup goes on without it. */
  private async requestFirstCrawl(workspace: Workspace): Promise<void> {
    try {
      if (await this.firstCrawl.request(workspace)) this.logger.log(`First crawl requested for workspace ${workspace.id}`);
    } catch (error) {
      this.logger.error(`First crawl not requested for ${workspace.id}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  private async processEvent(event: KodemEvent): Promise<void> {
    try {
      const workspace = await this.workspaceRepo.findById(event.workspaceId);
      if (!workspace) {
        throw new Error(`Workspace ${event.workspaceId} not found`);
      }

      // The agent handles this case itself, by telling the owner.
      if (event.type !== EVENT_TYPES.MESSAGE_RECEIVED && (event.interruptions ?? 0) > MAX_INTERRUPTIONS) {
        throw new Error(`Stopped the worker ${event.interruptions} times`);
      }

      if (event.type === EVENT_TYPES.SETUP_PREPARATION_REQUESTED) {
        await this.setupService.processPreparationJob(event.workspaceId);
        await this.eventStore.markCompleted(event.id);
        this.logger.log(
          `Processed ${event.type} for workspace ${event.workspaceId}`,
        );
        return;
      }

      if (event.type === EVENT_TYPES.MESSAGE_RECEIVED) {
        await this.answerInbound(event);
        return;
      }

      // Messages and crawls do not change the business picture by themselves:
      // skip the insight pipeline for them.
      if (EVENTS_WITHOUT_INSIGHTS.has(event.type)) {
        await this.crawlMailer.notify(event);
        await this.eventStore.markCompleted(event.id);
        return;
      }

      if (opensWorkspace(event)) await this.requestFirstCrawl(workspace);

      const db = getPrismaClient();
      const eventCount = await db.event.count({
        where: { workspaceId: event.workspaceId },
      });

      const existingProfile = await this.profileRepo.findByWorkspace(
        event.workspaceId,
      );

      const connectedChannels = (
        await this.channelRepo.findByWorkspace(event.workspaceId)
      )
        .filter(({ channel }) => channel.status === 'connected')
        .map(({ channel }) => channel.type);

      const result = await runEnginePipeline(event, {
        workspaceName: workspace.name,
        websiteUrl: workspace.websiteUrl,
        existingProfile,
        eventCount,
        connectedChannels,
        agentActivity: await this.agentActivity.summary(event.workspaceId),
      });

      // Only a profile discovered here is saved. Writing back the one that was
      // read could undo an edit the owner made in the meantime.
      if (result.profile && !existingProfile) {
        await this.profileRepo.upsert(result.profile);
      }

      if (result.insightDrafts.length > 0) {
        const insights = result.insightDrafts.map((draft) =>
          toInsight(event.workspaceId, draft),
        );
        await this.insightRepo.replaceForWorkspace(event.workspaceId, insights);
      }

      if (result.recommendationDrafts.length > 0) {
        const recommendations = prioritize(result.recommendationDrafts).map(
          (draft) => toRecommendation(event.workspaceId, draft),
        );
        await this.recommendationRepo.replaceForWorkspace(
          event.workspaceId,
          recommendations,
        );
      }

      if (event.type === EVENT_TYPES.WORKSPACE_CREATED) {
        await db.workspace.update({
          where: { id: event.workspaceId },
          data: { status: 'active' },
        });
      }

      await this.eventStore.markCompleted(event.id);
      this.logger.log(
        `Processed ${event.type} for workspace ${event.workspaceId}`,
      );
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Unknown error';
      await this.eventStore.markFailed(event.id, message);
      this.logger.error(`Failed event ${event.id}: ${message}`);
    }
  }
}
