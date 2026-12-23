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
  gemini: 'gemini-3.5-flash-lite',
};

export type WebSearchProviderErrorKind =
  | 'timeout'
  | 'http'
  | 'network'
  | 'invalid_response';

export class WebSearchProviderError extends Error {
  cause?: unknown;

  constructor(
    message: string,
    readonly kind: WebSearchProviderErrorKind,
    readonly status?: number,
    options?: { cause?: unknown },
  ) {
    super(message);
    this.name = 'WebSearchProviderError';
    if (options && 'cause' in options) this.cause = options.cause;
  }
}

function classify(name: string, error: unknown, body: boolean): WebSearchProviderError {
  // DOMException is not always an Error instance across realms; read by shape.
  const shape = (error ?? {}) as { name?: unknown; message?: unknown };
  const errorName = typeof shape.name === 'string' ? shape.name : '';
  const detail = typeof shape.message === 'string' ? shape.message : 'unknown error';
  if (errorName === 'TimeoutError' || errorName === 'AbortError') {
    return new WebSearchProviderError(
      `Web search provider ${name} timed out`,
      'timeout',
      undefined,
      { cause: error },
    );
  }
  if (body) {
    return new WebSearchProviderError(
      `Web search provider ${name} returned an unreadable response: ${detail}`,
      'invalid_response',
      undefined,
      { cause: error },
    );
  }
  return new WebSearchProviderError(
    `Web search provider ${name} request failed: ${detail}`,
    'network',
    undefined,
    { cause: error },
  );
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
    throw classify(name, error, false);
  }
  if (!response.ok) {
    throw new WebSearchProviderError(
      `Web search provider ${name} returned ${response.status}`,
      'http',
      response.status,
    );
  }
  try {
    return await response.json();
  } catch (error) {
    throw classify(name, error, true);
  }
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
