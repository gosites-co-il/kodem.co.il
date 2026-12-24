import { BlobPageStore, createPageStore } from './blob-page-store';

const CONTAINER = 'https://acc.blob.core.windows.net/site-pages';
const ENV = { SITE_EXPORT_CONTAINER_URL: CONTAINER, IDENTITY_ENDPOINT: 'http://identity/token', IDENTITY_HEADER: 'secret', AZURE_CLIENT_ID: 'client' };

function setup(answer: (url: URL, init: RequestInit) => Response) {
  const calls: { url: URL; init: RequestInit }[] = [];
  const store = createPageStore(ENV, async (input, init = {}) => {
    const url = new URL(String(input));
    calls.push({ url, init });
    if (url.host === 'identity') {
      return Response.json({ access_token: 'tok', expires_on: String(Math.floor(Date.now() / 1000) + 3600) });
    }
    return answer(url, init);
  }) as BlobPageStore;
  return { store, calls, sent: () => calls.filter((call) => call.url.host !== 'identity') };
}
const header = (init: RequestInit, name: string) => new Headers(init.headers).get(name);

describe('BlobPageStore', () => {
  it('is off without a container', () => {
    expect(createPageStore({})).toBeNull();
  });

  it('writes with a token of the managed identity, asked for once', async () => {
    const t = setup(() => new Response(null, { status: 201 }));
    await t.store.put('sites/ws/s/a.md', 'שלום');
    await t.store.put('sites/ws/s/index.json', '{}');
    const [identity] = t.calls;
    expect(identity.url.searchParams.get('resource')).toBe('https://storage.azure.com/');
    expect(identity.url.searchParams.get('client_id')).toBe('client');
    expect(header(identity.init, 'x-identity-header')).toBe('secret');
    expect(t.calls).toHaveLength(3);
    const [page, index] = t.sent();
    expect(page.url.href).toBe(`${CONTAINER}/sites/ws/s/a.md`);
    expect(page.init.method).toBe('PUT');
    expect(header(page.init, 'authorization')).toBe('Bearer tok');
    expect(header(page.init, 'x-ms-blob-type')).toBe('BlockBlob');
    expect(header(page.init, 'content-type')).toBe('text/markdown; charset=utf-8');
    expect(header(index.init, 'content-type')).toBe('application/json; charset=utf-8');
  });

  it('lists every page of a long folder', async () => {
    const t = setup((url) =>
      new Response(
        url.searchParams.get('marker')
          ? '<EnumerationResults><Blobs><Blob><Name>sites/b.md</Name></Blob></Blobs><NextMarker /></EnumerationResults>'
          : '<EnumerationResults><Blobs><Blob><Name>sites/a.md</Name></Blob></Blobs><NextMarker>n&amp;1</NextMarker></EnumerationResults>',
      ));
    expect(await t.store.list('sites/')).toEqual(['sites/a.md', 'sites/b.md']);
    expect(t.sent()[1].url.searchParams.get('marker')).toBe('n&1');
    expect(t.sent()[0].url.searchParams.get('prefix')).toBe('sites/');
  });

  it('accepts a file that is already gone, and reports any other failure', async () => {
    await expect(setup(() => new Response(null, { status: 404 })).store.remove('a.md')).resolves.toBeUndefined();
    await expect(setup(() => new Response('secret detail', { status: 403 })).store.remove('a.md')).rejects.toThrow('Storage DELETE failed: 403');
    await expect(setup(() => new Response(null, { status: 500 })).store.list('a/')).rejects.toThrow('Storage GET failed: 500');
  });
});
