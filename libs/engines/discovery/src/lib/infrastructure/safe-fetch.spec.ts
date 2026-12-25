import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Readable } from 'node:stream';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import {
  isPrivateAddress,
  safeFetch,
  sendPinned,
  type PinnedAddress,
  type SafeFetchDeps,
} from './safe-fetch';

const PUBLIC: PinnedAddress = { address: '93.184.216.34', family: 4 };
const OPTIONS = { timeoutMs: 1000, maxBytes: 1000 };

interface FakeResponse {
  status?: number;
  headers?: Record<string, string>;
  body?: Buffer | string;
}

function deps(
  pages: Record<string, FakeResponse>,
  dns: Record<string, PinnedAddress[]> = {},
) {
  const lookup = jest.fn(async (host: string) => dns[host] ?? [PUBLIC]);
  const send = jest.fn(async (url: URL, _address: PinnedAddress) => {
    const page = pages[url.toString()];
    if (!page) throw new Error(`unexpected request ${url}`);
    return {
      status: page.status ?? 200,
      headers: { 'content-type': 'text/html; charset=utf-8', ...page.headers },
      body: Readable.from([Buffer.from(page.body ?? '')]),
    };
  });
  return { lookup, send } satisfies SafeFetchDeps;
}

describe('safeFetch', () => {
  it('returns the page, its final url and lower-case headers', async () => {
    const d = deps({ 'https://site.co.il/': { body: 'שלום', headers: { 'retry-after': '5' } } });
    expect(await safeFetch('https://site.co.il/', OPTIONS, d)).toEqual({
      ok: true,
      status: 200,
      url: 'https://site.co.il/',
      contentType: 'text/html; charset=utf-8',
      body: 'שלום',
      headers: expect.objectContaining({ 'retry-after': '5' }),
    });
  });

  it.each([
    'https://localhost/',
    'https://127.0.0.1/',
    'https://2130706433/',
    'https://[::1]/',
    'https://a.internal/',
    'https://a.internal./',
    'https://site.com:8443/',
    'http://site.com/',
    'ftp://site.com/',
    'https://user:pass@site.com/',
    'not a url',
  ])('blocks %s without a request', async (url) => {
    const d = deps({});
    expect(await safeFetch(url, OPTIONS, d)).toEqual({ ok: false, reason: 'blocked_address' });
    expect(d.send).not.toHaveBeenCalled();
  });

  it('reads http when allowed, on the default port only', async () => {
    const d = deps({ 'http://site.com/': { body: 'ok' } });
    expect(await safeFetch('http://site.com/', { ...OPTIONS, allowHttp: true }, d)).toMatchObject({ ok: true });
    expect(await safeFetch('http://site.com:8080/', { ...OPTIONS, allowHttp: true }, d)).toMatchObject({ ok: false });
  });

  it.each(['10.0.0.1', '169.254.169.254', '::ffff:127.0.0.1', '::ffff:7f00:1', 'fd00::1'])(
    'blocks a host when any address is %s',
    async (address) => {
      const d = deps({}, { 'site.com': [PUBLIC, { address, family: address.includes(':') ? 6 : 4 }] });
      expect(await safeFetch('https://site.com/', OPTIONS, d)).toEqual({ ok: false, reason: 'blocked_address' });
      expect(d.send).not.toHaveBeenCalled();
    },
  );

  it('does not follow a redirect to a private address', async () => {
    const d = deps({ 'https://site.com/': { status: 302, headers: { location: 'https://10.0.0.1/' } } });
    expect(await safeFetch('https://site.com/', OPTIONS, d)).toEqual({ ok: false, reason: 'blocked_address' });
    expect(d.send).toHaveBeenCalledTimes(1);
  });

  it('checks the dns of every redirect target', async () => {
    const d = deps(
      { 'https://site.com/': { status: 301, headers: { location: 'https://evil.com/' } } },
      { 'evil.com': [{ address: '192.168.1.1', family: 4 }] },
    );
    expect(await safeFetch('https://site.com/', OPTIONS, d)).toEqual({ ok: false, reason: 'blocked_address' });
  });

  it('follows 3 redirects and stops at the 4th', async () => {
    const hop = (to: string) => ({ status: 302, headers: { location: to } });
    const d = deps({
      'https://site.com/0': hop('/1'),
      'https://site.com/1': hop('/2'),
      'https://site.com/2': hop('/3'),
      'https://site.com/3': hop('/4'),
      'https://site.com/4': { body: 'end' },
    });
    expect(await safeFetch('https://site.com/1', OPTIONS, d)).toMatchObject({ ok: true, url: 'https://site.com/4' });
    expect(await safeFetch('https://site.com/0', OPTIONS, d)).toEqual({ ok: false, reason: 'too_many_redirects' });
  });

  it('lets the caller refuse a redirect', async () => {
    const d = deps({ 'https://site.com/': { status: 302, headers: { location: 'https://other.com/' } } });
    const onRedirect = jest.fn(async () => false);
    expect(await safeFetch('https://site.com/', { ...OPTIONS, onRedirect }, d)).toEqual({
      ok: false,
      reason: 'blocked_address',
    });
    expect(onRedirect).toHaveBeenCalledWith(new URL('https://other.com/'));
  });

  it('connects to the address it checked, resolving once per hop', async () => {
    const d = deps({ 'https://site.com/': { body: 'ok' } });
    d.lookup.mockResolvedValueOnce([PUBLIC]).mockResolvedValue([{ address: '127.0.0.1', family: 4 }]);
    await safeFetch('https://site.com/', OPTIONS, d);
    expect(d.lookup).toHaveBeenCalledTimes(1);
    expect(d.send.mock.calls[0][1]).toEqual(PUBLIC);
  });

  it('counts the size after decompression', async () => {
    const d = deps({
      'https://site.com/ok': { body: gzipSync('small'), headers: { 'content-encoding': 'gzip' } },
      'https://site.com/bomb': { body: gzipSync('a'.repeat(100_000)), headers: { 'content-encoding': 'gzip' } },
    });
    expect(await safeFetch('https://site.com/ok', OPTIONS, d)).toMatchObject({ ok: true, body: 'small' });
    expect(await safeFetch('https://site.com/bomb', OPTIONS, d)).toEqual({ ok: false, reason: 'too_large' });
  });

  it('neither asks for Brotli nor decodes it, because a site can attack the decoder', async () => {
    const d = deps({
      'https://site.com/': { body: brotliCompressSync('page'), headers: { 'content-encoding': 'BR' } },
    });
    expect(await safeFetch('https://site.com/', OPTIONS, d)).toEqual({ ok: false, reason: 'unsupported_type' });
    expect((await d.send.mock.results[0].value).body.destroyed).toBe(true);
    expect(d.send).toHaveBeenCalledWith(
      expect.anything(),
      PUBLIC,
      expect.objectContaining({ 'Accept-Encoding': 'gzip, deflate' }),
      expect.anything(),
    );
  });

  it('refuses other content types, but reports the status of an error page', async () => {
    const d = deps({
      'https://site.com/a.png': { headers: { 'content-type': 'image/png' } },
      'https://site.com/gone': { status: 404, body: 'missing' },
      'https://site.com/api': { status: 429, headers: { 'content-type': 'application/json' }, body: '{}' },
    });
    expect(await safeFetch('https://site.com/a.png', OPTIONS, d)).toEqual({ ok: false, reason: 'unsupported_type' });
    expect(await safeFetch('https://site.com/gone', OPTIONS, d)).toMatchObject({ ok: true, status: 404 });
    expect(await safeFetch('https://site.com/api', OPTIONS, d)).toMatchObject({ ok: true, status: 429, body: '' });
  });

  it('decodes old Hebrew encodings from the header or the page', async () => {
    const hebrew = Buffer.from([0xf9, 0xec, 0xe5, 0xed]); // שלום in windows-1255
    const d = deps({
      'https://site.com/h': { body: hebrew, headers: { 'content-type': 'text/html; charset=windows-1255' } },
      'https://site.com/m': {
        body: Buffer.concat([Buffer.from('<meta charset="windows-1255">'), hebrew]),
        headers: { 'content-type': 'text/html' },
      },
    });
    expect(await safeFetch('https://site.com/h', OPTIONS, d)).toMatchObject({ body: 'שלום' });
    expect(await safeFetch('https://site.com/m', OPTIONS, d)).toMatchObject({ body: expect.stringContaining('שלום') });
  });

  it('reports a timeout and a network failure', async () => {
    const d = deps({});
    d.send.mockImplementationOnce(() => new Promise(() => undefined));
    expect(await safeFetch('https://site.com/', { ...OPTIONS, timeoutMs: 20 }, d)).toEqual({
      ok: false,
      reason: 'timeout',
    });
    expect(await safeFetch('https://site.com/', OPTIONS, d)).toEqual({ ok: false, reason: 'network' });
  });

  it('times out when dns or the body hangs', async () => {
    const d = deps({ 'https://site.com/': {} });
    d.lookup.mockImplementationOnce(() => new Promise(() => undefined));
    const short = { ...OPTIONS, timeoutMs: 20 };
    expect(await safeFetch('https://site.com/', short, d)).toEqual({ ok: false, reason: 'timeout' });
    d.send.mockResolvedValueOnce({
      status: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
      body: new Readable({ read: () => undefined }),
    });
    expect(await safeFetch('https://site.com/', short, d)).toEqual({ ok: false, reason: 'timeout' });
  });
});

describe('isPrivateAddress', () => {
  it.each(['64:ff9b::a00:1', '2002:7f00:1::', '::127.0.0.1', 'fe80::1%eth0', 'fec0::1', 'ff02::1', 'garbage'])(
    'treats %s as private',
    (address) => expect(isPrivateAddress(address)).toBe(true),
  );
  it.each(['93.184.216.34', '2606:2800:220:1:248:1893:25c8:1946', '::ffff:93.184.216.34'])(
    'treats %s as public',
    (address) => expect(isPrivateAddress(address)).toBe(false),
  );
});

describe('sendPinned', () => {
  let server: Server;
  afterEach(() => new Promise((done) => server.close(done)));

  it('connects to the given address and keeps the host name', async () => {
    server = createServer((req, res) => res.end(req.headers.host));
    await new Promise<void>((ready) => server.listen(0, '127.0.0.1', ready));
    const { port } = server.address() as AddressInfo;
    const res = await sendPinned(
      new URL(`http://name.invalid:${port}/`),
      { address: '127.0.0.1', family: 4 },
      {},
      AbortSignal.timeout(2000),
    );
    const chunks: Buffer[] = [];
    for await (const chunk of res.body) chunks.push(chunk as Buffer);
    expect(Buffer.concat(chunks).toString()).toBe(`name.invalid:${port}`);
  });
});
