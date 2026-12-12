import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Household } from '../domain/model';
import type { MonarchyDb } from '../storage/schema';
import { useStorage, type OpenStorage } from './useStorage';

// Stand-ins: the hook only passes these through.
const fakeDb = (n: number) => ({ n, close: vi.fn() }) as unknown as MonarchyDb;
const household = { id: 'h1' } as Household;

describe('useStorage', () => {
  it('reopens the database when the browser closes it', async () => {
    let terminate = () => undefined as unknown;
    let opens = 0;
    const open: OpenStorage = (onTerminated) => {
      terminate = onTerminated;
      return Promise.resolve({ db: fakeDb(++opens), household });
    };
    const { result } = renderHook(() => useStorage(open));
    await waitFor(() => {
      expect(result.current).toMatchObject({ status: 'ready', db: { n: 1 } });
    });
    act(() => {
      terminate();
    });
    await waitFor(() => {
      expect(result.current).toMatchObject({ status: 'ready', db: { n: 2 } });
    });
  });
});
