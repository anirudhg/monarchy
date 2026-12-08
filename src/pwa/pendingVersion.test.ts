import { describe, expect, it, vi } from 'vitest';
import { fetchPendingVersion } from './pendingVersion';

function jsonResponse(body: unknown, ok = true): Response {
  return { ok, json: async () => body } as Response;
}

describe('fetchPendingVersion', () => {
  it('fetches version.json from the app base, bypassing the cache', async () => {
    const fetchFn = vi.fn(async () =>
      jsonResponse({
        version: '0.2.0',
        commit: 'def5678',
        message: 'Add CSV import',
        builtAt: 'x',
      }),
    );
    const result = await fetchPendingVersion('/monarchy/', fetchFn);
    expect(fetchFn).toHaveBeenCalledWith('/monarchy/version.json', { cache: 'no-store' });
    expect(result).toEqual({ version: '0.2.0', commit: 'def5678', message: 'Add CSV import' });
  });

  it('returns null on HTTP errors, network errors and malformed bodies', async () => {
    expect(await fetchPendingVersion('/', async () => jsonResponse({}, false))).toBeNull();
    expect(
      await fetchPendingVersion('/', async () => {
        throw new TypeError('offline');
      }),
    ).toBeNull();
    expect(await fetchPendingVersion('/', async () => jsonResponse({ version: 1 }))).toBeNull();
    expect(await fetchPendingVersion('/', async () => jsonResponse(null))).toBeNull();
  });
});
