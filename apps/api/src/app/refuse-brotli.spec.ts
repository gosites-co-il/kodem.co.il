import express from 'express';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { brotliCompressSync, gzipSync } from 'node:zlib';
import { refuseBrotli } from './refuse-brotli';

const body = Buffer.from('{"name":"דנה"}');
let server: Server;

beforeAll(async () => {
  const app = express();
  app.use(refuseBrotli());
  app.post('/', (_req, res) => res.sendStatus(200));
  server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
});
afterAll(() => new Promise((resolve) => server.close(resolve)));

function post(data: Buffer, encoding?: string): Promise<number | undefined> {
  const { port } = server.address() as AddressInfo;
  const headers = encoding === undefined ? {} : { 'content-encoding': encoding };
  return new Promise((resolve, reject) => {
    request({ port, host: '127.0.0.1', method: 'POST', headers }, (res) => {
      res.resume();
      resolve(res.statusCode);
    })
      .on('error', reject)
      .end(data);
  });
}

describe('refuseBrotli', () => {
  it.each(['br', 'BR', ' br ', 'gzip, br'])('refuses a body sent as "%s"', async (encoding) => {
    expect(await post(brotliCompressSync(body), encoding)).toBe(415);
  });

  it('lets other bodies through', async () => {
    expect(await post(body)).toBe(200);
    expect(await post(gzipSync(body), 'gzip')).toBe(200);
  });
});
