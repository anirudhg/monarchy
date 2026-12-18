import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Household } from '../domain/model';
import type { MonarchyDb } from '../storage/schema';
import { useAiJob, type PageVisibility } from './useAiJob';

const categorizeWithAi = vi.fn();
vi.mock('../storage/ai', () => ({
  categorizeWithAi: (...args: unknown[]) => categorizeWithAi(...args) as unknown,
}));

const storage = { db: {} as MonarchyDb, household: { id: 'h1' } as Household };

/** A page whose visibility the test controls. */
function fakePage() {
  const listeners = new Set<() => void>();
  const page: PageVisibility & { set: (state: DocumentVisibilityState) => void } = {
    visibilityState: 'visible',
    addEventListener: (_type: 'visibilitychange', listener: () => void) => {
      listeners.add(listener);
    },
    removeEventListener: (_type: 'visibilitychange', listener: () => void) => {
      listeners.delete(listener);
    },
    set(state) {
      page.visibilityState = state;
      for (const listener of listeners) listener();
    },
  };
  return page;
}

beforeEach(() => {
  categorizeWithAi.mockReset();
});

describe('useAiJob', () => {
  it('names an unexpected error, so it can be reported', async () => {
    categorizeWithAi.mockRejectedValue(new DOMException('lost', 'UnknownError'));
    const { result } = renderHook(() => useAiJob(storage, () => undefined, fakePage()));
    act(() => {
      result.current.start();
    });
    await waitFor(() => {
      expect(result.current.job).toEqual({
        status: 'failed',
        message: 'Something went wrong (UnknownError). Try again.',
      });
    });
  });

  it('starts again by itself when you come back, if it failed while you were away', async () => {
    const page = fakePage();
    let fail = () => undefined as unknown;
    categorizeWithAi.mockImplementationOnce(
      () =>
        new Promise((_resolve, reject) => {
          fail = () => {
            reject(new TypeError('Load failed'));
          };
        }),
    );
    categorizeWithAi.mockResolvedValueOnce({ categorized: 3, fromBank: 0, unsure: 0 });
    const { result } = renderHook(() => useAiJob(storage, () => undefined, page));
    act(() => {
      result.current.start();
    });
    act(() => {
      page.set('hidden');
    });
    await act(async () => {
      fail();
      await Promise.resolve();
    });
    act(() => {
      page.set('visible');
    });
    await waitFor(() => {
      expect(result.current.job).toEqual({
        status: 'done',
        result: { categorized: 3, fromBank: 0, unsure: 0 },
      });
    });
    expect(categorizeWithAi).toHaveBeenCalledTimes(2);
  });

  it('doesn’t restart a failure that happened while you were watching', async () => {
    const page = fakePage();
    categorizeWithAi.mockRejectedValue(new TypeError('Load failed'));
    const { result } = renderHook(() => useAiJob(storage, () => undefined, page));
    act(() => {
      result.current.start();
    });
    await waitFor(() => {
      expect(result.current.job.status).toBe('failed');
    });
    act(() => {
      page.set('hidden');
      page.set('visible');
    });
    expect(categorizeWithAi).toHaveBeenCalledTimes(1);
  });
});
