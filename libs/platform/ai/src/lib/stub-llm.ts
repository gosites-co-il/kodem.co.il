import { STUB_LLM_NAME } from '@kodem/contracts';
import { LLMProvider, LLMMessage, LLMCompletionOptions } from './llm';

export class StubLLMProvider implements LLMProvider {
  readonly name = STUB_LLM_NAME;

  async complete(
    messages: LLMMessage[],
    _options?: LLMCompletionOptions,
  ): Promise<string> {
    const lastUser = [...messages].reverse().find((m) => m.role === 'user');
    return JSON.stringify({
      summary: `Stub response for: ${lastUser?.content ?? 'empty'}`,
      confidence: 0.5,
    });
  }
}
