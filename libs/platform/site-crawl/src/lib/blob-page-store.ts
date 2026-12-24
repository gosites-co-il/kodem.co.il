export interface PageStore {
  list(prefix: string): Promise<string[]>;
  put(path: string, body: string): Promise<void>;
  remove(path: string): Promise<void>;
}

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

const API_VERSION = '2023-11-03';
const TIMEOUT_MS = 30_000;
/** A token is replaced this long before it expires. */
const TOKEN_MARGIN_MS = 5 * 60_000;

/** A private Azure Blob Storage container, reached with the managed identity: no keys. */
export class BlobPageStore implements PageStore {
  constructor(
    private readonly containerUrl: string,
    private readonly token: () => Promise<string>,
    private readonly fetchImpl: Fetch = fetch,
  ) {}

  async list(prefix: string): Promise<string[]> {
    const names: string[] = [];
    let marker = '';
    do {
      const query = new URLSearchParams({ restype: 'container', comp: 'list', prefix, ...(marker ? { marker } : {}) });
      const xml = await (await this.send('GET', `?${query}`)).text();
      names.push(...[...xml.matchAll(/<Name>([^<]*)<\/Name>/g)].map((match) => unescapeXml(match[1])));
      marker = unescapeXml(/<NextMarker>([^<]*)<\/NextMarker>/.exec(xml)?.[1] ?? '');
    } while (marker);
    return names;
  }

  async put(path: string, body: string): Promise<void> {
    const type = path.endsWith('.json') ? 'application/json' : 'text/markdown';
    await this.send('PUT', pathOf(path), {
      body,
      headers: { 'content-type': `${type}; charset=utf-8`, 'x-ms-blob-type': 'BlockBlob' },
    });
  }

  async remove(path: string): Promise<void> {
    await this.send('DELETE', pathOf(path), {}, [404]);
  }

  private async send(
    method: string,
    target: string,
    { body, headers }: { body?: string; headers?: Record<string, string> } = {},
    accepted: number[] = [],
  ): Promise<Response> {
    const response = await this.fetchImpl(this.containerUrl + target, {
      method,
      body,
      headers: { ...headers, authorization: `Bearer ${await this.token()}`, 'x-ms-version': API_VERSION },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok && !accepted.includes(response.status)) {
      throw new Error(`Storage ${method} failed: ${response.status}`);
    }
    return response;
  }
}

/** Null when no storage is configured: the export is off. */
export function createPageStore(
  env: Record<string, string | undefined> = process.env,
  fetchImpl: Fetch = fetch,
): PageStore | null {
  const container = env['SITE_EXPORT_CONTAINER_URL']?.trim().replace(/\/+$/, '');
  if (!container) return null;
  return new BlobPageStore(container, managedIdentityToken(env, fetchImpl), fetchImpl);
}

/** Azure Container Apps gives each app a local address that hands out tokens of its identity. */
function managedIdentityToken(env: Record<string, string | undefined>, fetchImpl: Fetch): () => Promise<string> {
  let cached: { value: string; expiresAt: number } | null = null;
  return async () => {
    if (cached && cached.expiresAt - TOKEN_MARGIN_MS > Date.now()) return cached.value;
    const endpoint = env['IDENTITY_ENDPOINT'];
    if (!endpoint) throw new Error('No managed identity here: IDENTITY_ENDPOINT is not set');
    const query = new URLSearchParams({ resource: 'https://storage.azure.com/', 'api-version': '2019-08-01' });
    if (env['AZURE_CLIENT_ID']) query.set('client_id', env['AZURE_CLIENT_ID']);
    const response = await fetchImpl(`${endpoint}?${query}`, {
      headers: { 'x-identity-header': env['IDENTITY_HEADER'] ?? '' },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new Error(`Managed identity token failed: ${response.status}`);
    const { access_token, expires_on } = (await response.json()) as { access_token: string; expires_on: string };
    cached = { value: access_token, expiresAt: Number(expires_on) * 1000 };
    return access_token;
  };
}

function pathOf(path: string): string {
  return `/${path.split('/').map(encodeURIComponent).join('/')}`;
}

const XML: Record<string, string> = { lt: '<', gt: '>', quot: '"', apos: "'", amp: '&' };

function unescapeXml(value: string): string {
  return value.replace(/&(lt|gt|quot|apos|amp);/g, (_, name: string) => XML[name]);
}
