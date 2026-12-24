import express from 'express';
import { createServer, get, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { compressResponses } from './compress-responses';

const pages = Array.from({ length: 5000 }, (_, i) => ({ url: `https://site.co.il/jobs/${i}`, suggested: false }));
let server: Server;

beforeAll(async () => {
  const app = express();
  app.use(compressResponses());
  app.get('/pages', (_req, res) => res.json({ pages }));
  server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
});
afterAll(() => new Promise((resolve) => server.close(resolve)));

function read(encoding: string): Promise<{ encoding: string | undefined; body: Buffer }> {
  const { port } = server.address() as AddressInfo;
  return new Promise((resolve, reject) => {
    get({ port, host: '127.0.0.1', path: '/pages', headers: { 'accept-encoding': encoding } }, (res: IncomingMessage) => {
      const parts: Buffer[] = [];
      res.on('data', (part: Buffer) => parts.push(part));
      res.on('end', () => resolve({ encoding: res.headers['content-encoding'], body: Buffer.concat(parts) }));
    }).on('error', reject);
  });
}

describe('compressResponses', () => {
  it.each([
    ['br', 'gzip, deflate, br, zstd', brotliDecompressSync],
    ['gzip', 'gzip', gunzipSync],
  ])('sends a long list of pages in less than 64 KB, as %s', async (expected, accepted, decompress) => {
    const { encoding, body } = await read(accepted);
    expect(encoding).toBe(expected);
    expect(body.length).toBeLessThan(64 * 1024);
    expect(JSON.parse(decompress(body).toString())).toEqual({ pages });
  });

  it('leaves the answer as it is for a client that reads no compression', async () => {
    const { encoding, body } = await read('identity');
    expect(encoding).toBeUndefined();
    expect(JSON.parse(body.toString())).toEqual({ pages });
  });
});
