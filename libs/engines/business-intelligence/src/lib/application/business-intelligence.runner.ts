import type {
  BusinessIntelligenceResult,
  BusinessReport,
  DiscoveryEventPublisher,
  DiscoveryRunResult,
  NormalizedDiscoveryContext,
} from '@kodem/contracts';
import type { BusinessIntelligenceInput, LLMProvider } from '@kodem/contracts';
import { discoveryRunner } from '@kodem/engines/discovery';
import { buildDiscoveryContext } from '../domain/discovery-context';
import { UnderstandingService } from '../ai/understanding.service';
import { buildKnowledgeDraft } from '../domain/knowledge-draft';

export class BusinessReportBuilder {
  build(
    discovery: DiscoveryRunResult,
    context: NormalizedDiscoveryContext,
    understanding: BusinessReport['understanding'],
    recommendations: BusinessReport['recommendations'],
    questions: BusinessReport['questions'],
    knowledge?: BusinessReport['knowledge'],
  ): BusinessReport {
    return {
      workspaceId: discovery.workspaceId,
      facts: discovery.facts,
      understanding,
      recommendations,
      questions,
      knowledge,
      confidence: understanding.confidence,
      generatedAt: new Date(),
    };
  }
}

export class BusinessIntelligenceRunner {
  private readonly understandingService: UnderstandingService;

  /** The platform layer passes the AI Gateway provider (metered per workspace). */
  constructor(
    llm: LLMProvider,
    private readonly reportBuilder = new BusinessReportBuilder(),
  ) {
    this.understandingService = new UnderstandingService(llm);
  }

  async run(
    input: BusinessIntelligenceInput,
    publisher?: DiscoveryEventPublisher,
    model?: string,
  ): Promise<BusinessIntelligenceResult> {
    const discovery = await discoveryRunner.run(input, publisher);
    const context = buildDiscoveryContext(discovery, input.businessName);

    const { understanding, recommendations, questions, aiOutput } =
      await this.understandingService.generate(context, model);
    const knowledge = buildKnowledgeDraft(discovery.facts, aiOutput);

    const report = this.reportBuilder.build(
      discovery,
      context,
      understanding,
      recommendations,
      questions,
      knowledge,
    );

    return { discovery, context, report };
  }
}
