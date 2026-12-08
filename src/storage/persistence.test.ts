import { describe, expect, it, vi } from 'vitest';
import { requestPersistentStorage } from './persistence';

describe('requestPersistentStorage', () => {
  it('reports unsupported when the Storage API is missing', async () => {
    expect(await requestPersistentStorage(null)).toBe('unsupported');
    expect(await requestPersistentStorage({})).toBe('unsupported');
  });

  it('does not re-request when storage is already persisted', async () => {
    const persist = vi.fn(async () => true);
    const status = await requestPersistentStorage({ persisted: async () => true, persist });
    expect(status).toBe('persisted');
    expect(persist).not.toHaveBeenCalled();
  });

  it('requests persistence and reports the browser’s answer', async () => {
    expect(
      await requestPersistentStorage({ persisted: async () => false, persist: async () => true }),
    ).toBe('persisted');
    expect(
      await requestPersistentStorage({ persisted: async () => false, persist: async () => false }),
    ).toBe('not-persisted');
  });

  it('treats a throwing browser as not persisted', async () => {
    const status = await requestPersistentStorage({
      persist: async () => {
        throw new Error('nope');
      },
    });
    expect(status).toBe('not-persisted');
  });
});
