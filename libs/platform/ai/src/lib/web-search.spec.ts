import type { WebSearchRequest } from '@kodem/contracts';
import { withSearchUsageMeter } from './metered-llm';
import { businessSearchPrompt } from './prompts';
import {
  GeminiWebSearchProvider,
  OllamaWebSearchProvider,
  OpenAiWebSearchProvider,
  WebSearchProviderError,
  createWebSearchProvider,
  resolveWebSearchConfig,
} from './web-search';

const request: WebSearchRequest = { system: 'sys', user: 'usr', timeoutMs: 5000 };

function fakeFetch(body: unknown, status = 200) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const impl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Response(JSON.stringify(body), { status });
  }) as typeof fetch;
  return { impl, calls };
}

describe('resolveWebSearchConfig', () => {
  it('returns null without provider', () => {
    expect(resolveWebSearchConfig({})).toBeNull();
    expect(resolveWebSearchConfig({ AI_SEARCH_PROVIDER: 'openai' })).toBeNull();
  });

  it('falls back to AI_API_KEY when providers match', () => {
    const config = resolveWebSearchConfig({
      AI_PROVIDER: 'gemini',
      AI_SEARCH_PROVIDER: 'gemini',
      AI_API_KEY: 'k1',
    });
    expect(config).toEqual({ id: 'gemini', apiKey: 'k1', model: 'gemini-3.5-flash-lite' });
  });

  it('does not reuse AI_API_KEY for a different provider', () => {
    expect(
      resolveWebSearchConfig({
        AI_PROVIDER: 'openai',
        AI_SEARCH_PROVIDER: 'gemini',
        AI_API_KEY: 'k1',
      }),
    ).toBeNull();
  });

  it('prefers AI_SEARCH_API_KEY and AI_SEARCH_MODEL', () => {
    expect(
      resolveWebSearchConfig({
        AI_SEARCH_PROVIDER: 'openai',
        AI_SEARCH_API_KEY: 's',
        AI_SEARCH_MODEL: 'm',
      }),
    ).toEqual({ id: 'openai', apiKey: 's', model: 'm' });
  });
});

describe('OpenAiWebSearchProvider', () => {
  it('openai sends web_search tool and reads citations', async () => {
    const { impl, calls } = fakeFetch({
      output: [
        {
          content: [
            {
              type: 'output_text',
              text: '{"candidates":[]}',
              annotations: [
                { type: 'url_citation', url: 'https://a.example' },
                { type: 'file_citation', url: 'https://ignored.example' },
              ],
            },
          ],
        },
      ],
    });
    const provider = new OpenAiWebSearchProvider(
      { id: 'openai', apiKey: 'k', model: 'gpt-4.1-mini' },
      impl,
    );
    const result = await provider.search(request);
    const body = JSON.parse(String(calls[0].init.body));
    expect(calls[0].url).toBe('https://api.openai.com/v1/responses');
    expect(body.tools[0].type).toBe('web_search');
    expect(result.text).toBe('{"candidates":[]}');
    expect(result.citations).toEqual(['https://a.example']);
  });

  it('throws WebSearchProviderError on 500', async () => {
    const { impl } = fakeFetch({}, 500);
    const provider = new OpenAiWebSearchProvider(
      { id: 'openai', apiKey: 'k', model: 'm' },
      impl,
    );
    await expect(provider.search(request)).rejects.toBeInstanceOf(WebSearchProviderError);
  });
});

describe('WebSearchProviderError kinds', () => {
  const config = { id: 'openai' as const, apiKey: 'k', model: 'm' };

  it('classifies 500 as http with status', async () => {
    const provider = new OpenAiWebSearchProvider(config, fakeFetch({}, 500).impl);
    await expect(provider.search(request)).rejects.toMatchObject({ kind: 'http', status: 500 });
  });

  it('classifies a fetch TimeoutError as timeout', async () => {
    const impl = (async () => {
      throw new DOMException('x', 'TimeoutError');
    }) as typeof fetch;
    await expect(new OpenAiWebSearchProvider(config, impl).search(request)).rejects.toMatchObject({
      kind: 'timeout',
    });
  });

  it('classifies other fetch failures as network', async () => {
    const impl = (async () => {
      throw new TypeError('fetch failed');
    }) as typeof fetch;
    await expect(new OpenAiWebSearchProvider(config, impl).search(request)).rejects.toMatchObject({
      kind: 'network',
    });
  });

  it('classifies a malformed body as invalid_response', async () => {
    const impl = (async () => ({
      ok: true,
      status: 200,
      json: async () => {
        throw new SyntaxError('bad json');
      },
    })) as unknown as typeof fetch;
    const error = await new OpenAiWebSearchProvider(config, impl)
      .search(request)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(WebSearchProviderError);
    expect(error).toMatchObject({ kind: 'invalid_response' });
  });

  it('classifies a body-read timeout as timeout', async () => {
    const impl = (async () => ({
      ok: true,
      status: 200,
      json: async () => {
        throw new DOMException('x', 'TimeoutError');
      },
    })) as unknown as typeof fetch;
    await expect(new OpenAiWebSearchProvider(config, impl).search(request)).rejects.toMatchObject({
      kind: 'timeout',
    });
  });

  it('throws WebSearchProviderError on gemini non-2xx', async () => {
    const provider = new GeminiWebSearchProvider(
      { id: 'gemini', apiKey: 'k', model: 'm' },
      fakeFetch({}, 429).impl,
    );
    await expect(provider.search(request)).rejects.toMatchObject({ kind: 'http', status: 429 });
  });
});

describe('GeminiWebSearchProvider', () => {
  it('gemini sends google_search tool and reads grounding uris', async () => {
    const { impl, calls } = fakeFetch({
      candidates: [
        {
          content: { parts: [{ text: '{"candidates":' }, { text: '[]}' }] },
          groundingMetadata: {
            groundingChunks: [{ web: { uri: 'https://g.example' } }, {}],
          },
        },
      ],
    });
    const provider = new GeminiWebSearchProvider(
      { id: 'gemini', apiKey: 'secret', model: 'gemini-3.5-flash-lite' },
      impl,
    );
    const result = await provider.search(request);
    const body = JSON.parse(String(calls[0].init.body));
    expect(calls[0].url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',
    );
    expect(calls[0].url).not.toContain('secret');
    expect(new Headers(calls[0].init.headers).get('x-goog-api-key')).toBe('secret');
    expect(body.tools[0]).toEqual({ google_search: {} });
    expect(result.text).toBe('{"candidates":[]}');
    expect(result.citations).toEqual(['https://g.example']);
  });
});

describe('createWebSearchProvider', () => {
  it('returns null when unconfigured and a provider otherwise', () => {
    expect(createWebSearchProvider({})).toBeNull();
    const provider = createWebSearchProvider({
      AI_SEARCH_PROVIDER: 'openai',
      AI_SEARCH_API_KEY: 'k',
    });
    expect(provider?.name).toBe('openai');
  });
});

describe('withSearchUsageMeter', () => {
  it('withSearchUsageMeter calls meter before search', async () => {
    const order: string[] = [];
    const inner = {
      name: 'x',
      search: async () => {
        order.push('search');
        return { text: '', citations: [] };
      },
    };
    const wrapped = withSearchUsageMeter(inner, async () => {
      order.push('meter');
    });
    await wrapped.search(request);
    expect(order).toEqual(['meter', 'search']);
    expect(wrapped.name).toBe('x');
  });

  it('does not search when the meter refuses', async () => {
    const search = jest.fn();
    const wrapped = withSearchUsageMeter({ name: 'x', search }, async () => {
      throw new Error('limit');
    });
    await expect(wrapped.search(request)).rejects.toThrow('limit');
    expect(search).not.toHaveBeenCalled();
  });
});

describe('businessSearchPrompt', () => {
  it('includes the name and hint', () => {
    const { system, user } = businessSearchPrompt({ businessName: 'קפה נחמה', hint: 'חיפה' });
    expect(user).toBe('שם שהוקלד: קפה נחמה\nרמז: חיפה');
    expect(system).toContain('candidates');
    expect(system).not.toContain('{{');
  });

  it('omits the hint line when no hint is given', () => {
    expect(businessSearchPrompt({ businessName: 'x' }).user).toBe('שם שהוקלד: x');
  });
});

describe('ollama web search', () => {
  const ollamaConfig = {
    id: 'ollama' as const,
    apiKey: 'ollama-key',
    model: 'gpt-oss:20b',
    baseUrl: 'http://127.0.0.1:11434/v1',
    chatApiKey: 'ollama',
  };

  it('resolves the config from OLLAMA_API_KEY and the local base URL', () => {
    expect(resolveWebSearchConfig({ AI_SEARCH_PROVIDER: 'ollama' })).toBeNull();
    expect(
      resolveWebSearchConfig({ AI_SEARCH_PROVIDER: 'ollama', OLLAMA_API_KEY: 'k', AI_MODEL: 'm1' }),
    ).toEqual({
      id: 'ollama',
      apiKey: 'k',
      model: 'm1',
      baseUrl: 'http://127.0.0.1:11434/v1',
      chatApiKey: 'ollama',
    });
    expect(
      createWebSearchProvider({ AI_SEARCH_PROVIDER: 'ollama', OLLAMA_API_KEY: 'k' })?.name,
    ).toBe('ollama');
  });

  it('searches with the Ollama API, then has the local model answer from the results only', async () => {
    const webResults = {
      results: [
        { title: 'Cafe', url: 'https://cafe.example/', content: 'Cafe in Tel Aviv' },
        { title: 'Insta', url: 'https://www.instagram.com/cafe/', content: '' },
      ],
    };
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const impl = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      const body = String(url).includes('web_search')
        ? webResults
        : { choices: [{ message: { content: '{"candidates":[]}' } }] };
      return new Response(JSON.stringify(body), { status: 200 });
    }) as typeof fetch;

    const provider = new OllamaWebSearchProvider(ollamaConfig, impl);
    const result = await provider.search({
      ...request,
      query: 'Cafe Landwer',
    });

    expect(calls[0].url).toBe('https://ollama.com/api/web_search');
    expect(new Headers(calls[0].init.headers).get('Authorization')).toBe('Bearer ollama-key');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({
      query: 'Cafe Landwer',
      max_results: 5,
    });
    expect(calls[1].url).toBe('http://127.0.0.1:11434/v1/chat/completions');
    const chatBody = JSON.parse(String(calls[1].init.body));
    expect(chatBody.model).toBe('gpt-oss:20b');
    expect(chatBody.messages[1].content).toContain('URL: https://cafe.example/');
    expect(result.text).toBe('{"candidates":[]}');
    expect(result.citations).toEqual(['https://cafe.example/', 'https://www.instagram.com/cafe/']);
  });

  it('returns an empty answer without calling the model when nothing is found', async () => {
    const { impl, calls } = fakeFetch({ results: null });
    const provider = new OllamaWebSearchProvider(ollamaConfig, impl);
    const result = await provider.search({ ...request, query: 'nothing' });
    expect(calls).toHaveLength(1);
    expect(result).toEqual({ text: '{"candidates":[]}', citations: [] });
  });

  it('drops results that are not https', async () => {
    const { impl, calls } = fakeFetch({
      results: [{ title: 'x', url: 'http://plain.example/', content: '' }],
    });
    const provider = new OllamaWebSearchProvider(ollamaConfig, impl);
    const result = await provider.search({ ...request, query: 'x' });
    expect(calls).toHaveLength(1);
    expect(result.citations).toEqual([]);
  });
});
