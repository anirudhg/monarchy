import type { DBSchema, IDBPDatabase, IDBPTransaction, StoreNames } from 'idb';
import type {
  Account,
  Category,
  Household,
  Id,
  Import,
  IsoDate,
  Subcategory,
  Transaction,
} from '../domain/model';

export interface MetaEntry {
  key: 'currentHouseholdId';
  value: Id;
}

export interface MonarchySchema extends DBSchema {
  meta: { key: string; value: MetaEntry };
  households: { key: Id; value: Household };
  accounts: { key: Id; value: Account; indexes: { householdId: Id } };
  categories: { key: Id; value: Category; indexes: { householdId: Id } };
  subcategories: {
    key: Id;
    value: Subcategory;
    indexes: { householdId: Id; categoryId: Id };
  };
  transactions: {
    key: Id;
    value: Transaction;
    indexes: {
      householdId_date: [Id, IsoDate];
      householdId_dedupKey: [Id, string];
      accountId: Id;
      importId: Id;
    };
  };
  imports: { key: Id; value: Import; indexes: { householdId: Id; accountId: Id } };
}

export type MonarchyDb = IDBPDatabase<MonarchySchema>;
type UpgradeTx = IDBPTransaction<MonarchySchema, StoreNames<MonarchySchema>[], 'versionchange'>;

/**
 * Schema migrations, applied in order. Migration N upgrades the database to
 * version N + 1.
 *
 * Rules: never edit or reorder a shipped migration (users' phones already ran
 * it); append a new one instead. Each migration must work from the previous
 * version's exact shape. Add a test in schema.test.ts for each one.
 */
export const MIGRATIONS: readonly ((db: MonarchyDb, tx: UpgradeTx) => void)[] = [
  // v1: initial schema
  (db) => {
    db.createObjectStore('meta', { keyPath: 'key' });
    db.createObjectStore('households', { keyPath: 'id' });

    db.createObjectStore('accounts', { keyPath: 'id' }).createIndex('householdId', 'householdId');
    db.createObjectStore('categories', { keyPath: 'id' }).createIndex('householdId', 'householdId');

    const subcategories = db.createObjectStore('subcategories', { keyPath: 'id' });
    subcategories.createIndex('householdId', 'householdId');
    subcategories.createIndex('categoryId', 'categoryId');

    const transactions = db.createObjectStore('transactions', { keyPath: 'id' });
    transactions.createIndex('householdId_date', ['householdId', 'date']);
    transactions.createIndex('householdId_dedupKey', ['householdId', 'dedupKey']);
    transactions.createIndex('accountId', 'accountId');
    transactions.createIndex('importId', 'importId');

    const imports = db.createObjectStore('imports', { keyPath: 'id' });
    imports.createIndex('householdId', 'householdId');
    imports.createIndex('accountId', 'accountId');
  },
];

export const SCHEMA_VERSION = MIGRATIONS.length;
