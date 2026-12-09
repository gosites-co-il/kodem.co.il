// The LLM port lives in @kodem/contracts so engines can depend on it without
// importing the gateway. Re-exported here for existing gateway consumers.
export type {
  LLMMessage,
  LLMCompletionOptions,
  LLMProvider,
  ModelRoute,
} from '@kodem/contracts';
export {
  STUB_LLM_NAME,
  isStubLLM,
  extractJson,
  parseStructuredOutput,
} from '@kodem/contracts';

export interface StructuredOutputParser<T> {
  parse(raw: string): T;
}
