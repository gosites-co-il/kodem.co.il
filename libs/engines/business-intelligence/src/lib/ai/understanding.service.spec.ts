import type {
  LLMProvider,
  NormalizedDiscoveryContext,
} from '@kodem/contracts';
import { sanitizeAiOutput } from './understanding.mapper';
import { UnderstandingService } from './understanding.service';

const context: NormalizedDiscoveryContext = {
  businessName: 'מספרת דנה',
  websiteUrl: 'https://dana.example',
  factsByField: {
    description: [
      { value: 'מספרה לנשים בתל אביב', source: 'website', confidence: 0.8 },
    ],
  },
  assetsProcessed: [{ type: 'WEBSITE', url: 'https://dana.example' }],
  pageSignals: [],
};

function fakeLLM(name: string, reply: string | Error): LLMProvider & {
  calls: number;
} {
  return {
    name,
    calls: 0,
    async complete() {
      this.calls += 1;
      if (reply instanceof Error) throw reply;
      return reply;
    },
  };
}

const validReply = {
  businessSummary: 'מספרה לנשים',
  industry: 'יופי',
  businessModel: 'שירותים',
  mainServices: ['תספורת', 'צבע'],
  questionsForBusinessOwner: [
    { question: 'מה שעות הפעילות?', reason: 'חסר', priority: 'high' },
  ],
};

describe('sanitizeAiOutput', () => {
  it('rejects output without the three core strings', () => {
    expect(sanitizeAiOutput({ businessSummary: 'x', industry: 'y' })).toBeNull();
    expect(sanitizeAiOutput('not an object')).toBeNull();
    expect(sanitizeAiOutput(null)).toBeNull();
  });

  it('coerces malformed optional fields instead of passing them through', () => {
    const out = sanitizeAiOutput({
      ...validReply,
      mainServices: 'תספורת',
      keywords: ['a', 3, '', ' b '],
      confidence: 7,
      questionsForBusinessOwner: [{ reason: 'no question' }, 'junk'],
      agentPlan: 'not an object',
    });
    expect(out).not.toBeNull();
    expect(out?.mainServices).toEqual([]);
    expect(out?.keywords).toEqual(['a', 'b']);
    expect(out?.confidence).toBe(1);
    expect(out?.questionsForBusinessOwner).toEqual([]);
    expect(out?.agentPlan).toBeUndefined();
  });
});

describe('UnderstandingService', () => {
  it('never calls the stub provider and uses the fact-based reading', async () => {
    const llm = fakeLLM('stub', JSON.stringify(validReply));
    const result = await new UnderstandingService(llm).generate(context);
    expect(llm.calls).toBe(0);
    expect(result.aiOutput).toBeNull();
    expect(result.understanding).toBeDefined();
  });

  it('uses a valid fenced AI reply', async () => {
    const llm = fakeLLM(
      'openai',
      'Here you go:\n```json\n' + JSON.stringify(validReply) + '\n```',
    );
    const result = await new UnderstandingService(llm).generate(context);
    expect(llm.calls).toBe(1);
    expect(result.aiOutput?.mainServices).toEqual(['תספורת', 'צבע']);
  });

  it('falls back when the call is refused (for example over the usage limit)', async () => {
    const llm = fakeLLM('openai', new Error('Usage limit exceeded'));
    const result = await new UnderstandingService(llm).generate(context);
    expect(result.aiOutput).toBeNull();
    expect(result.understanding).toBeDefined();
  });

  it('falls back on an invalid reply', async () => {
    const llm = fakeLLM('openai', '{"businessSummary": 1}');
    const result = await new UnderstandingService(llm).generate(context);
    expect(result.aiOutput).toBeNull();
  });
});
