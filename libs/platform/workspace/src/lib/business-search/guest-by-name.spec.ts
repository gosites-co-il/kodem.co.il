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
    assertIpAllowed: jest.fn(async () => {
      calls.push('assert');
    }),
    provision: jest.fn(async () => {
      calls.push('provision');
      return { workspaceId: WS, result: 'guest' };
    }),
    startSearch: jest.fn(async () => {
      calls.push('start');
    }),
    ...overrides,
  };
  return { deps, calls };
}

describe('resolveGuestInput', () => {
  it('requires exactly one of websiteUrl or businessName', () => {
    expect(() => resolveGuestInput({})).toThrow();
    expect(() => resolveGuestInput({ websiteUrl: ' ', businessName: '  ' })).toThrow();
    expect(() => resolveGuestInput({ websiteUrl: 'a.com', businessName: 'x' })).toThrow();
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
  it('checks the ip limit before creating anything, then starts the search', async () => {
    const { deps, calls } = build();
    const result = await createGuestByName(deps, { businessName: ' סושי ביי ', ipHash: 'h' });
    expect(result).toBe('guest');
    expect(calls).toEqual(['assert', 'provision', 'start']);
    expect(deps.provision).toHaveBeenCalledWith('סושי ביי');
    expect(deps.startSearch).toHaveBeenCalledWith(WS, { query: 'סושי ביי', ipHash: 'h' });
  });

  it('creates no workspace when the ip is rate limited', async () => {
    const { deps } = build({
      assertIpAllowed: jest.fn(async () => {
        throw new BusinessSearchRateLimitedError();
      }),
    });
    await expect(createGuestByName(deps, { businessName: 'x', ipHash: 'h' })).rejects.toBeInstanceOf(
      BusinessSearchRateLimitedError,
    );
    expect(deps.provision).not.toHaveBeenCalled();
  });

  it('rejects an empty name or missing ip hash before any work', async () => {
    const { deps } = build();
    await expect(createGuestByName(deps, { businessName: '  ', ipHash: 'h' })).rejects.toThrow();
    await expect(createGuestByName(deps, { businessName: 'x' })).rejects.toThrow();
    expect(deps.assertIpAllowed).not.toHaveBeenCalled();
  });
});
