import { lookup as dnsLookup } from 'node:dns/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { isIP, type LookupFunction } from 'node:net';
import type { Readable } from 'node:stream';
import { createGunzip, createInflate } from 'node:zlib';

/**
 * The only way to read a URL that a customer typed or that a website points
 * to. It reaches public addresses only, and connects to the very address it
 * checked, so a DNS answer that changes in between cannot redirect it inside.
 */
export type SafeFetchFailure =
  | 'blocked_address'
  | 'too_many_redirects'
  | 'too_large'
  | 'timeout'
  | 'network'
  | 'unsupported_type';

export type SafeFetchResult =
  | {
      ok: true;
      status: number;
      /** After redirects. */
      url: string;
      contentType: string;
      body: string;
      /** Lower-case names. */
      headers: Record<string, string>;
    }
  | { ok: false; reason: SafeFetchFailure };

export interface SafeFetchOptions {
  /** For the whole call, redirects included. */
  timeoutMs: number;
  /** After decompression. */
  maxBytes: number;
  allowHttp?: boolean;
  headers?: Record<string, string>;
  /** Called before following a redirect; false stops with 'blocked_address'. */
  onRedirect?: (next: URL) => Promise<boolean>;
}

export interface PinnedAddress {
  address: string;
  family: number;
}

export interface PinnedResponse {
  status: number;
  headers: Record<string, string>;
  body: Readable;
}

export interface SafeFetchDeps {
  lookup: (host: string) => Promise<PinnedAddress[]>;
  send: (
    url: URL,
    address: PinnedAddress,
    headers: Record<string, string>,
    signal: AbortSignal,
  ) => Promise<PinnedResponse>;
}

const MAX_REDIRECTS = 3;
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308]);
const TEXT_TYPES = ['text/html', 'application/xhtml', 'application/xml', 'text/xml', 'text/plain'];

class SafeFetchError extends Error {
  constructor(readonly reason: SafeFetchFailure) {
    super(reason);
    this.name = 'SafeFetchError';
  }
}

function isPrivateIPv4(ip: string): boolean {
  const [a, b, c] = ip.split('.').map(Number);
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 192 && b === 0 && c === 0) || // 192.0.0.0/24 IETF protocol assignments
    (a === 198 && (b === 18 || b === 19)) || // 198.18.0.0/15 benchmarking
    (a === 100 && b >= 64 && b <= 127) ||
    // 224.0.0.0/4 multicast and 240.0.0.0/4 reserved (incl. broadcast).
    a >= 224
  );
}

/** The eight 16-bit groups of an IPv6 address, whatever way it is written. */
function ipv6Groups(ip: string): number[] | null {
  let host: string;
  try {
    // The URL parser gives one spelling: lower case, hex only, one "::".
    host = new URL(`http://[${ip}]/`).hostname.slice(1, -1);
  } catch {
    return null;
  }
  const parse = (part: string) => (part ? part.split(':').map((g) => parseInt(g, 16)) : []);
  const [head, tail] = host.split('::');
  const start = parse(head);
  const end = tail === undefined ? [] : parse(tail);
  return [...start, ...Array<number>(8 - start.length - end.length).fill(0), ...end];
}

/** True for anything that is not a public internet address, unreadable input included. */
export function isPrivateAddress(address: string): boolean {
  if (isIP(address) === 4) return isPrivateIPv4(address);
  const groups = isIP(address) === 6 ? ipv6Groups(address) : null;
  if (!groups) return true;
  if (groups.slice(0, 5).every((g) => g === 0) && groups[5] === 0xffff) {
    return isPrivateIPv4([groups[6] >> 8, groups[6] & 255, groups[7] >> 8, groups[7] & 255].join('.'));
  }
  // Only 2000::/3 is public. 6to4 (2002::/16) can wrap a private IPv4 address.
  return groups[0] >> 13 !== 1 || groups[0] === 0x2002;
}

/** A name that may exist on the public internet: no IP literals, no internal names. */
export function isPublicHostname(rawHost: string): boolean {
  const host = rawHost.toLowerCase().replace(/\.$/, '');
  return (
    host.includes('.') &&
    !host.startsWith('[') &&
    isIP(host) === 0 &&
    !/\.(internal|local|localhost)$/.test(host)
  );
}

function toHeaders(raw: NodeJS.Dict<string | string[]>): Record<string, string> {
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(raw)) {
    if (value !== undefined) headers[name.toLowerCase()] = Array.isArray(value) ? value.join(', ') : value;
  }
  return headers;
}

/** Sends a GET to `address`, while the Host header and TLS keep the name in `url`. */
export function sendPinned(
  url: URL,
  address: PinnedAddress,
  headers: Record<string, string>,
  signal: AbortSignal,
): Promise<PinnedResponse> {
  const lookup: LookupFunction = (_host, options, callback) => {
    if (options.all) callback(null, [address]);
    else callback(null, address.address, address.family);
  };
  return new Promise((resolve, reject) => {
    const send = url.protocol === 'https:' ? httpsRequest : httpRequest;
    const req = send(url, { headers, signal, lookup, agent: false }, (res) =>
      resolve({ status: res.statusCode ?? 0, headers: toHeaders(res.headers), body: res }),
    );
    req.on('error', reject);
    req.end();
  });
}

const defaultDeps: SafeFetchDeps = {
  lookup: (host) => dnsLookup(host, { all: true }),
  send: sendPinned,
};

/** Rejects when the signal aborts, even if the work itself ignores it. */
function orAbort<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(new SafeFetchError('timeout'));
    if (signal.aborted) abort();
    signal.addEventListener('abort', abort, { once: true });
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', abort));
  });
}

async function publicAddress(url: URL, options: SafeFetchOptions, deps: SafeFetchDeps): Promise<PinnedAddress> {
  const allowed = url.protocol === 'https:' || (options.allowHttp === true && url.protocol === 'http:');
  // URL drops the default port, so any port left here is a different one.
  if (!allowed || url.port || url.username || url.password || !isPublicHostname(url.hostname)) {
    throw new SafeFetchError('blocked_address');
  }
  const addresses = await deps.lookup(url.hostname);
  if (addresses.length === 0) throw new SafeFetchError('network');
  if (addresses.some((a) => isPrivateAddress(a.address))) throw new SafeFetchError('blocked_address');
  // Our containers have no IPv6 route: prefer IPv4 when there is one.
  return addresses.find((a) => a.family === 4) ?? addresses[0];
}

/** Never Brotli: a hostile site could take over an unpatched decoder (CVE-2026-111497). */
function decompressed(response: PinnedResponse): Readable {
  const encoding = (response.headers['content-encoding'] ?? '').trim().toLowerCase();
  if (encoding === 'br') {
    response.body.destroy();
    throw new SafeFetchError('unsupported_type');
  }
  const decoder =
    encoding === 'gzip' || encoding === 'x-gzip'
      ? createGunzip()
      : encoding === 'deflate'
        ? createInflate()
        : null;
  if (!decoder) return response.body;
  response.body.on('error', (error) => decoder.destroy(error));
  return response.body.pipe(decoder);
}

async function readBody(response: PinnedResponse, maxBytes: number, signal: AbortSignal): Promise<Buffer> {
  const stream = decompressed(response);
  const stop = () => {
    stream.destroy();
    response.body.destroy();
  };
  signal.addEventListener('abort', stop, { once: true });
  const chunks: Buffer[] = [];
  let size = 0;
  try {
    for await (const chunk of stream) {
      const bytes = Buffer.from(chunk);
      size += bytes.length;
      if (size > maxBytes) throw new SafeFetchError('too_large');
      chunks.push(bytes);
    }
    return Buffer.concat(chunks);
  } finally {
    signal.removeEventListener('abort', stop);
    stop();
  }
}

function decode(body: Buffer, contentType: string): string {
  const declared =
    /charset=["']?([\w-]+)/i.exec(contentType)?.[1] ??
    /(?:charset|encoding)=["']?([\w-]+)/i.exec(body.subarray(0, 2048).toString('latin1'))?.[1];
  try {
    return new TextDecoder(declared ?? 'utf-8').decode(body);
  } catch {
    return new TextDecoder().decode(body);
  }
}

async function run(
  rawUrl: string,
  options: SafeFetchOptions,
  deps: SafeFetchDeps,
  signal: AbortSignal,
): Promise<SafeFetchResult> {
  if (!URL.canParse(rawUrl)) throw new SafeFetchError('blocked_address');
  let url = new URL(rawUrl);

  for (let redirects = 0; ; redirects += 1) {
    const address = await publicAddress(url, options, deps);
    signal.throwIfAborted();
    const response = await deps.send(
      url,
      address,
      { 'Accept-Encoding': 'gzip, deflate', ...options.headers },
      signal,
    );
    const { status, headers } = response;
    const location = headers['location'];

    if (REDIRECT_STATUSES.has(status) && location) {
      response.body.destroy();
      if (redirects === MAX_REDIRECTS) throw new SafeFetchError('too_many_redirects');
      if (!URL.canParse(location, url)) throw new SafeFetchError('blocked_address');
      url = new URL(location, url);
      if (options.onRedirect && !(await options.onRedirect(url))) throw new SafeFetchError('blocked_address');
      continue;
    }

    const contentType = headers['content-type'] ?? '';
    const isText = TEXT_TYPES.some((type) => contentType.toLowerCase().includes(type));
    if (!isText) {
      response.body.destroy();
      if (status >= 200 && status < 300) throw new SafeFetchError('unsupported_type');
      return { ok: true, status, url: url.toString(), contentType, body: '', headers };
    }
    const body = decode(await readBody(response, options.maxBytes, signal), contentType);
    return { ok: true, status, url: url.toString(), contentType, body, headers };
  }
}

export async function safeFetch(
  url: string,
  options: SafeFetchOptions,
  deps: SafeFetchDeps = defaultDeps,
): Promise<SafeFetchResult> {
  const signal = AbortSignal.timeout(options.timeoutMs);
  try {
    return await orAbort(run(url, options, deps, signal), signal);
  } catch (error) {
    if (error instanceof SafeFetchError) return { ok: false, reason: error.reason };
    return { ok: false, reason: signal.aborted ? 'timeout' : 'network' };
  }
}
