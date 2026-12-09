import type { ModelRoute } from '@kodem/contracts';
import { extractJson } from '@kodem/contracts';
import { StructuredOutputParser } from './llm';

/** @deprecated Casts without validation. Use parseStructuredOutput with a guard. */
export function createJsonParser<T>(): StructuredOutputParser<T> {
  return {
    parse(raw: string): T {
      const value = extractJson(raw);
      if (value === null) throw new Error('AI reply is not valid JSON');
      return value as T;
    },
  };
}

export function routeModel(task: 'discovery' | 'insight' | 'recommendation'): ModelRoute {
  if (task === 'discovery') return 'fast';
  if (task === 'recommendation') return 'balanced';
  return 'quality';
}
