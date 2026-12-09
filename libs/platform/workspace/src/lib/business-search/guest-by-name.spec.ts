import type { WorkspaceId } from '@kodem/contracts';
import {
  createGuestByName,
  normalizeGuestBusinessName,
  resolveGuestInput,
  type GuestByNameDeps,
} from './guest-by-name';
import { BusinessSearchRateLimitedError } from './errors';

const WS = 'ws_1' as WorkspaceId;

function build(overrides: Partial<GuestByNameDeps<string>> = {}) {
  const calls: string[] = [];
  const deps: GuestByNameDeps<string> = {
    reserveIp: jest.fn(async () => {
      calls.push('reserve');
      return 'bsl_1';
    }),
    provision: jest.fn(async () => {
      calls.push('provision');
      return { workspaceId: WS, result: 'guest' };
    }),
    startSearch: jest.fn(async () => {
      calls.push('start');
    }),
    markRateLimited: jest.fn(async () => undefined),
    ...overrides,
  };
  return { deps, calls };
}

describe('resolveGuestInput', () => {
  it('requires one of websiteUrl or businessName (websiteUrl wins)', () => {
    expect(() => resolveGuestInput({})).toThrow();
    expect(() => resolveGuestInput({ websiteUrl: ' ', businessName: '  ' })).toThrow();
    expect(resolveGuestInput({ websiteUrl: 'a.com', businessName: 'x' })).toEqual({
      kind: 'website',
      websiteUrl: 'a.com',
    });
    expect(resolveGuestInput({ websiteUrl: 'a.com' })).toEqual({ kind: 'website', websiteUrl: 'a.com' });
    expect(resolveGuestInput({ businessName: ' סושי ביי ' })).toEqual({ kind: 'name', businessName: 'סושי ביי' });
  });
});

describe('normalizeGuestBusinessName', () => {
  it('trims and caps at 80 characters', () => {
    expect(normalizeGuestBusinessName('  סושי ביי  ')).toBe('סושי ביי');
    expect(normalizeGuestBusinessName('a'.repeat(120))).toHaveLength(80);
  });
});

describe('createGuestByName', () => {
  it('reserves the ip slot before creating anything and hands the reservation to the search', async () => {
    const { deps, calls } = build();
    const result = await createGuestByName(deps, { businessName: ' סושי ביי ', ipHash: 'h' });
    expect(result).toBe('guest');
    expect(calls).toEqual(['reserve', 'provision', 'start']);
    expect(deps.reserveIp).toHaveBeenCalledWith('h', 'סושי ביי');
    expect(deps.provision).toHaveBeenCalledWith('סושי ביי');
    expect(deps.startSearch).toHaveBeenCalledWith(WS, {
      query: 'סושי ביי',
      ipHash: 'h',
      reservationId: 'bsl_1',
    });
  });

  it('starts without a reservation when search is not configured', async () => {
    const { deps } = build({ reserveIp: jest.fn(async () => null) });
    await createGuestByName(deps, { businessName: 'x', ipHash: 'h' });
    expect(deps.startSearch).toHaveBeenCalledWith(WS, { query: 'x', ipHash: 'h' });
  });

  it('creates no workspace when the ip is rate limited', async () => {
    const { deps } = build({
      reserveIp: jest.fn(async (): Promise<string | null> => {
        throw new BusinessSearchRateLimitedError();
      }),
    });
    await expect(createGuestByName(deps, { businessName: 'x', ipHash: 'h' })).rejects.toBeInstanceOf(
      BusinessSearchRateLimitedError,
    );
    expect(deps.provision).not.toHaveBeenCalled();
  });

  it('keeps the guest and records rate_limited when the limit is hit after provisioning', async () => {
    const { deps } = build({
      startSearch: jest.fn(async () => {
        throw new BusinessSearchRateLimitedError();
      }),
    });
    await expect(createGuestByName(deps, { businessName: 'x', ipHash: 'h' })).resolves.toBe('guest');
    expect(deps.markRateLimited).toHaveBeenCalledWith(WS, 'x');
  });

  it('propagates other start errors', async () => {
    const { deps } = build({
      startSearch: jest.fn(async () => {
        throw new Error('db down');
      }),
    });
    await expect(createGuestByName(deps, { businessName: 'x', ipHash: 'h' })).rejects.toThrow('db down');
    expect(deps.markRateLimited).not.toHaveBeenCalled();
  });

  it('rejects an empty name or missing ip hash before any work', async () => {
    const { deps } = build();
    await expect(createGuestByName(deps, { businessName: '  ', ipHash: 'h' })).rejects.toThrow();
    await expect(createGuestByName(deps, { businessName: 'x' })).rejects.toThrow();
    expect(deps.reserveIp).not.toHaveBeenCalled();
  });
});
