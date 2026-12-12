import { openDB } from 'idb';
import { abortQuietly } from './abort';
import { MIGRATIONS, type MonarchyDb, type MonarchySchema, type UpgradeTx } from './schema';

export const DEFAULT_DB_NAME = 'monarchy';

export class StorageUnavailableError extends Error {
  constructor(cause: unknown) {
    super('On-device storage is unavailable', { cause });
    this.name = 'StorageUnavailableError';
  }
}

/** Updating stored data to this version failed. The upgrade was rolled back: the data is unchanged. */
export class MigrationFailedError extends Error {
  constructor(
    readonly fromVersion: number,
    cause: unknown,
  ) {
    super(`Couldn’t update on-device data from schema v${String(fromVersion)}`, { cause });
    this.name = 'MigrationFailedError';
  }
}

type Migrations = typeof MIGRATIONS;

/**
 * Run migrations in order inside the upgrade transaction. If one fails, the
 * whole upgrade is aborted, so the database stays at its old version.
 * Resolves to the failure, if any.
 */
async function runMigrations(
  db: MonarchyDb,
  oldVersion: number,
  tx: UpgradeTx,
  migrations: Migrations,
): Promise<{ error: unknown } | null> {
  try {
    for (let version = oldVersion; version < migrations.length; version++) {
      const migrate = migrations[version];
      if (!migrate) throw new Error(`Missing migration to v${String(version + 1)}`);
      await migrate(db, tx);
    }
    return null;
  } catch (error) {
    console.error('Migration failed', error);
    abortQuietly(tx);
    return { error };
  }
}

/**
 * Open (and if needed, migrate) the on-device database.
 *
 * Never falls back to in-memory storage: if IndexedDB can't open, this throws,
 * and the app says so rather than letting the user enter data that would vanish.
 * `migrations` is for tests; the app always uses MIGRATIONS.
 */
export async function openMonarchyDb(
  name: string = DEFAULT_DB_NAME,
  migrations: Migrations = MIGRATIONS,
  { onTerminated }: { onTerminated?: () => void } = {},
): Promise<MonarchyDb> {
  if (typeof indexedDB === 'undefined') {
    throw new StorageUnavailableError(new Error('indexedDB is not defined'));
  }
  let fromVersion = 0;
  let migrating: Promise<{ error: unknown } | null> = Promise.resolve(null);
  try {
    return await openDB<MonarchySchema>(name, migrations.length, {
      upgrade(db, oldVersion, _newVersion, tx) {
        fromVersion = oldVersion;
        migrating = runMigrations(db, oldVersion, tx, migrations);
      },
      blocking() {
        // A newer version of the app (another tab) needs to upgrade: step aside.
        // Our own tab reloads into the new version via the update banner.
      },
      terminated() {
        // The browser closed the connection (iOS can, while the app is in the background).
        onTerminated?.();
      },
    });
  } catch (error) {
    const failed = await migrating;
    if (failed) throw new MigrationFailedError(fromVersion, failed.error);
    throw new StorageUnavailableError(error);
  }
}
