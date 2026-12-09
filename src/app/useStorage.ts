import { useEffect, useState } from 'react';
import type { Household } from '../domain/model';
import { openMonarchyDb } from '../storage/db';
import { ensureHousehold } from '../storage/households';
import type { MonarchyDb } from '../storage/schema';

export type StorageState =
  | { status: 'loading' }
  | { status: 'error'; error: unknown }
  | { status: 'ready'; db: MonarchyDb; household: Household };

/** Open the on-device database and load (or create) the household. */
export function useStorage(): StorageState {
  const [state, setState] = useState<StorageState>({ status: 'loading' });

  useEffect(() => {
    const run = { cancelled: false };
    let opened: MonarchyDb | undefined;
    void (async () => {
      try {
        opened = await openMonarchyDb();
        const household = await ensureHousehold(opened);
        if (!run.cancelled) setState({ status: 'ready', db: opened, household });
      } catch (error) {
        console.error(error);
        if (!run.cancelled) setState({ status: 'error', error });
      }
    })();
    return () => {
      run.cancelled = true;
      opened?.close();
    };
  }, []);

  return state;
}
