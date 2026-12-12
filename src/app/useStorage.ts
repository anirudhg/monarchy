import { useEffect, useState } from 'react';
import type { Household } from '../domain/model';
import { MIGRATIONS } from '../storage/schema';
import { openMonarchyDb } from '../storage/db';
import { ensureHousehold } from '../storage/households';
import { cleanUpMerchants } from '../storage/merchants';
import type { MonarchyDb } from '../storage/schema';

export type StorageState =
  | { status: 'loading' }
  | { status: 'error'; error: unknown }
  | { status: 'ready'; db: MonarchyDb; household: Household };

/** Opens the database and loads (or creates) the household. Injected for tests. */
export type OpenStorage = (
  onTerminated: () => void,
) => Promise<{ db: MonarchyDb; household: Household }>;

const openStorage: OpenStorage = async (onTerminated) => {
  const db = await openMonarchyDb(undefined, MIGRATIONS, { onTerminated });
  const household = await ensureHousehold(db);
  // Names from an older cleanup get the current one. If this fails, the old names stay.
  await cleanUpMerchants(db, household.id).catch((error: unknown) => {
    console.error(error);
  });
  return { db, household };
};

/**
 * Open the on-device database and load (or create) the household. If the browser
 * closes the connection (iOS can, while the app is in the background), it opens a new one.
 */
export function useStorage(open: OpenStorage = openStorage): StorageState {
  const [state, setState] = useState<StorageState>({ status: 'loading' });
  // Bumped to open a new connection after the browser closed the old one.
  const [connection, setConnection] = useState(0);

  useEffect(() => {
    const run = { cancelled: false };
    let opened: MonarchyDb | undefined;
    void (async () => {
      try {
        const { db, household } = await open(() => {
          if (!run.cancelled) setConnection((n) => n + 1);
        });
        opened = db;
        if (run.cancelled) db.close();
        else setState({ status: 'ready', db, household });
      } catch (error) {
        console.error(error);
        if (!run.cancelled) setState({ status: 'error', error });
      }
    })();
    return () => {
      run.cancelled = true;
      opened?.close();
    };
  }, [open, connection]);

  return state;
}
