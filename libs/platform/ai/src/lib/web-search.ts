import type {
  WebSearchProvider,
  WebSearchRequest,
  WebSearchResult,
} from '@kodem/contracts';

export type WebSearchProviderId = 'openai' | 'gemini';

export interface WebSearchConfig {
  id: WebSearchProviderId;
  apiKey: string;
  model: string;
}

const DEFAULT_MODELS: Record<WebSearchProviderId, string> = {
  openai: 'gpt-4.1-mini',
  gemini: 'gemini-2.5-flash',
};

export class WebSearchProviderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'WebSearchProviderError';
  }
}

export function resolveWebSearchConfig(
  env: NodeJS.ProcessEnv = process.env,
): WebSearchConfig | null {
  const id = env['AI_SEARCH_PROVIDER']?.trim().toLowerCase();
  if (id !== 'openai' && id !== 'gemini') return null;

  const sameAsChat = env['AI_PROVIDER']?.trim().toLowerCase() === id;
  const apiKey =
    env['AI_SEARCH_API_KEY']?.trim() ||
    (sameAsChat ? env['AI_API_KEY']?.trim() : '') ||
    '';
  if (!apiKey) return null;

  return {
    id,
    apiKey,
    model: env['AI_SEARCH_MODEL']?.trim() || DEFAULT_MODELS[id],
  };
}

async function postJson(
  name: string,
  fetchImpl: typeof fetch,
  url: string,
  headers: Record<string, string>,
  body: unknown,
  timeoutMs: number,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    throw new WebSearchProviderError(
      `Web search provider ${name} request failed: ${
        error instanceof Error ? error.message : 'unknown error'
      }`,
    );
  }
  if (!response.ok) {
    throw new WebSearchProviderError(
      `Web search provider ${name} returned ${response.status}`,
    );
  }
  return response.json();
}

interface OpenAiResponse {
  output_text?: string;
  output?: Array<{
    content?: Array<{
      type?: string;
      text?: string;
      annotations?: Array<{ type?: string; url?: string }>;
    }>;
  }>;
}

export class OpenAiWebSearchProvider implements WebSearchProvider {
  readonly name = 'openai';

  constructor(
    private readonly config: WebSearchConfig,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async search(request: WebSearchRequest): Promise<WebSearchResult> {
    const json = (await postJson(
      this.name,
      this.fetchImpl,
      'https://api.openai.com/v1/responses',
      { Authorization: `Bearer ${this.config.apiKey}` },
      {
        model: this.config.model,
        instructions: request.system,
        input: request.user,
        tools: [{ type: 'web_search' }],
      },
      request.timeoutMs,
    )) as OpenAiResponse;

    const parts = (json.output ?? []).flatMap((item) => item.content ?? []);
    const text =
      json.output_text ??
      parts
        .filter((part) => part.type === 'output_text')
        .map((part) => part.text ?? '')
        .join('');
    const citations = parts
      .flatMap((part) => part.annotations ?? [])
      .filter((a) => a.type === 'url_citation' && !!a.url)
      .map((a) => a.url as string);

    return { text, citations: [...new Set(citations)] };
  }
}

interface GeminiResponse {
  candidates?: Array<{
    content?: { parts?: Array<{ text?: string }> };
    groundingMetadata?: {
      groundingChunks?: Array<{ web?: { uri?: string } }>;
    };
  }>;
}

export class GeminiWebSearchProvider implements WebSearchProvider {
  readonly name = 'gemini';

  constructor(
    private readonly config: WebSearchConfig,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async search(request: WebSearchRequest): Promise<WebSearchResult> {
    const model = encodeURIComponent(this.config.model);
    const json = (await postJson(
      this.name,
      this.fetchImpl,
      `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
      { 'x-goog-api-key': this.config.apiKey },
      {
        systemInstruction: { parts: [{ text: request.system }] },
        contents: [{ role: 'user', parts: [{ text: request.user }] }],
        tools: [{ google_search: {} }],
      },
      request.timeoutMs,
    )) as GeminiResponse;

    const candidate = json.candidates?.[0];
    const text = (candidate?.content?.parts ?? [])
      .map((part) => part.text ?? '')
      .join('');
    const citations = (candidate?.groundingMetadata?.groundingChunks ?? [])
      .map((chunk) => chunk.web?.uri)
      .filter((uri): uri is string => !!uri);

    return { text, citations: [...new Set(citations)] };
  }
}

export function createWebSearchProvider(
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl: typeof fetch = fetch,
): WebSearchProvider | null {
  const config = resolveWebSearchConfig(env);
  if (!config) return null;
  return config.id === 'openai'
    ? new OpenAiWebSearchProvider(config, fetchImpl)
    : new GeminiWebSearchProvider(config, fetchImpl);
}
