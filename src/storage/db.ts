import { openDB } from 'idb';
import {
  MIGRATIONS,
  SCHEMA_VERSION,
  type MonarchyDb,
  type MonarchySchema,
  type UpgradeTx,
} from './schema';

export const DEFAULT_DB_NAME = 'monarchy';

export class StorageUnavailableError extends Error {
  constructor(cause: unknown) {
    super('On-device storage is unavailable', { cause });
    this.name = 'StorageUnavailableError';
  }
}

/**
 * Run migrations in order inside the upgrade transaction. If one fails, the
 * whole upgrade is aborted, so the database stays at its old version.
 */
async function runMigrations(db: MonarchyDb, oldVersion: number, tx: UpgradeTx): Promise<void> {
  try {
    for (let version = oldVersion; version < SCHEMA_VERSION; version++) {
      const migrate = MIGRATIONS[version];
      if (!migrate) throw new Error(`Missing migration to v${String(version + 1)}`);
      await migrate(db, tx);
    }
  } catch (error) {
    console.error('Migration failed', error);
    tx.abort();
  }
}

/**
 * Open (and if needed, migrate) the on-device database.
 *
 * Never falls back to in-memory storage: if IndexedDB can't open, this throws,
 * and the app says so rather than letting the user enter data that would vanish.
 */
export async function openMonarchyDb(name: string = DEFAULT_DB_NAME): Promise<MonarchyDb> {
  if (typeof indexedDB === 'undefined') {
    throw new StorageUnavailableError(new Error('indexedDB is not defined'));
  }
  try {
    return await openDB<MonarchySchema>(name, SCHEMA_VERSION, {
      upgrade(db, oldVersion, _newVersion, tx) {
        void runMigrations(db, oldVersion, tx);
      },
      blocking() {
        // A newer version of the app (another tab) needs to upgrade: step aside.
        // Our own tab reloads into the new version via the update banner.
      },
    });
  } catch (error) {
    throw new StorageUnavailableError(error);
  }
}
