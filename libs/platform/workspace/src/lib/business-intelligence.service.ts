import type {
  BusinessIntelligenceResult,
  BusinessReportDraft,
  DiscoveryEventPublisher,
  LLMProvider,
  WorkspaceId,
} from '@kodem/contracts';
import { defaultLLMProvider, withUsageMeter } from '@kodem/platform/ai';
import { UsageService } from '@kodem/platform/usage';
import { BusinessIntelligenceRunner } from '@kodem/engines/business-intelligence';

export class BusinessIntelligenceService {
  constructor(
    private readonly llm: LLMProvider = defaultLLMProvider,
    private readonly usage: Pick<UsageService, 'assertAndTrack'> = new UsageService(),
  ) {}

  async analyze(
    websiteUrl: string,
    businessName: string,
    workspaceId: WorkspaceId,
    publisher?: DiscoveryEventPublisher,
    model?: string,
    seedUrls: string[] = [],
  ): Promise<BusinessIntelligenceResult & { draft: BusinessReportDraft }> {
    // Each model call counts as one ai_requests unit for this workspace. Over the
    // limit the meter throws, and the engine falls back to its fact-based reading.
    const llm = withUsageMeter(this.llm, async () => {
      await this.usage.assertAndTrack({
        workspaceId,
        metric: 'ai_requests',
        metadata: { feature: 'business_understanding' },
      });
    });

    const result = await new BusinessIntelligenceRunner(llm).run(
      {
        workspaceId,
        businessName: businessName.trim() || websiteUrl,
        websiteUrl: websiteUrl.trim(),
        seedUrls,
      },
      publisher,
      model,
    );

    const draft: BusinessReportDraft = {
      ...result.report,
      status: result.discovery.partial ? 'partial' : 'completed',
    };

    return { ...result, draft };
  }
}
