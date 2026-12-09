import { isStubLLM } from '@kodem/contracts';
import type {
  WebSearchProvider,
  WebSearchRequest,
} from '@kodem/contracts';
import type { LLMCompletionOptions, LLMMessage, LLMProvider } from './llm';

/**
 * Called once before every real model call. Throw to refuse the call (for
 * example when the workspace is over its ai_requests limit); callers treat a
 * refused call like a failed one and use their fallback.
 */
export type LLMUsageMeter = () => Promise<void>;

/**
 * Wraps a provider so every call is counted against the workspace. The stub
 * provider is passed through: it costs nothing and is never metered.
 */
export function withUsageMeter(
  inner: LLMProvider,
  meter: LLMUsageMeter,
): LLMProvider {
  if (isStubLLM(inner)) return inner;
  return {
    name: inner.name,
    async complete(messages: LLMMessage[], options?: LLMCompletionOptions) {
      await meter();
      return inner.complete(messages, options);
    },
  };
}

/** Counts every web search against the workspace, like withUsageMeter. */
export function withSearchUsageMeter(
  inner: WebSearchProvider,
  meter: LLMUsageMeter,
): WebSearchProvider {
  return {
    name: inner.name,
    async search(request: WebSearchRequest) {
      await meter();
      return inner.search(request);
    },
  };
}
