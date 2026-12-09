/**
 * The LLM port. Engines depend on this interface only; the AI Gateway
 * (@kodem/platform/ai) implements it and the platform layer injects it.
 */
export interface LLMMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

/** Route labels the gateway maps to a configured model. */
export type ModelRoute = 'fast' | 'balanced' | 'quality';

export interface LLMCompletionOptions {
  /** A ModelRoute label or a concrete model id. */
  model?: ModelRoute | string;
  temperature?: number;
  maxTokens?: number;
}

export interface LLMProvider {
  /** 'stub' means no AI is configured: callers must use their deterministic fallback. */
  readonly name: string;
  complete(
    messages: LLMMessage[],
    options?: LLMCompletionOptions,
  ): Promise<string>;
}

export const STUB_LLM_NAME = 'stub';

export function isStubLLM(llm: LLMProvider): boolean {
  return llm.name === STUB_LLM_NAME;
}

/**
 * Extract the JSON value from a model reply: strips markdown fences and any
 * prose around the outermost object. Returns null when nothing parses.
 */
export function extractJson(raw: string): unknown {
  const cleaned = raw.replace(/```(?:json)?\s*|```/g, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf('{');
    const end = cleaned.lastIndexOf('}');
    if (start < 0 || end <= start) return null;
    try {
      return JSON.parse(cleaned.slice(start, end + 1));
    } catch {
      return null;
    }
  }
}

/**
 * Parse a model reply and accept it only if it passes the given guard.
 * AI output is untrusted: never cast it, validate it.
 */
export function parseStructuredOutput<T>(
  raw: string,
  isValid: (value: unknown) => value is T,
): T | null {
  const value = extractJson(raw);
  return isValid(value) ? value : null;
}
