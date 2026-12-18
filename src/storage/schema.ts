import type { DBSchema, IDBPDatabase, IDBPTransaction, StoreNames } from 'idb';
import type { PaycheckTemplate } from '../domain/paychecks';
import type { UsageEvent } from '../domain/usage';
import { mergeAccountTransfer } from './accountTransfer';
import { fillFromBank } from './bankFill';
import { startCategoriesFresh } from './freshCategories';
import { addNewDefaults } from './newDefaults';
import { convertPaychecks, renameEquity } from './paycheckUpgrade';
import { oneOffToTag } from './tagsUpgrade';
import type {
  Account,
  Category,
  Household,
  Id,
  Import,
  IsoDate,
  Rule,
  Settings,
  Subcategory,
  Tag,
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
      householdId_subcategoryId: [Id, Id];
      accountId_date: [Id, IsoDate];
      accountId_dedupKey: [Id, string];
      accountId: Id;
      importId: Id;
    };
  };
  imports: { key: Id; value: Import; indexes: { householdId: Id; accountId: Id } };
  rules: { key: Id; value: Rule; indexes: { householdId: Id } };
  usage: { key: [Id, UsageEvent]; value: UsageCount };
  settings: { key: Id; value: Settings };
  aiAnswers: { key: [Id, string]; value: AiAnswer };
  recurringAnswers: { key: [Id, string]; value: RecurringAnswer };
  paychecks: { key: Id; value: PaycheckTemplate; indexes: { householdId: Id } };
  tags: { key: [Id, Id]; value: Tag };
}

/** Whether you said a merchant's charges are recurring (decision 0021). */
export interface RecurringAnswer {
  householdId: Id;
  /** See domain/merchantKey.ts. */
  merchantKey: string;
  recurring: boolean;
  answeredAt: string;
  /** What you call one of several amounts at a merchant, like "iCloud". */
  name?: string;
}

/** AI's answer for one merchant, so each merchant is asked once (decision 0008). */
export interface AiAnswer {
  householdId: Id;
  /** See ai/categorize.ts merchantKey. */
  merchantKey: string;
  /** null when AI was unsure. */
  subcategoryId: Id | null;
  answeredAt: string;
}

/** One on-device usage counter (see domain/usage.ts). */
export interface UsageCount {
  householdId: Id;
  event: UsageEvent;
  count: number;
}

export type MonarchyDb = IDBPDatabase<MonarchySchema>;
export type UpgradeTx = IDBPTransaction<
  MonarchySchema,
  StoreNames<MonarchySchema>[],
  'versionchange'
>;

/**
 * Schema migrations, applied in order. Migration N upgrades the database to
 * version N + 1.
 *
 * Rules: never edit or reorder a shipped migration (users' phones already ran
 * it); append a new one instead. Each migration must work from the previous
 * version's exact shape. Add a test for each one.
 *
 * A migration that moves data returns a promise; it may only await requests on
 * `tx` (awaiting anything else lets the upgrade transaction commit early).
 */
export const MIGRATIONS: readonly ((db: MonarchyDb, tx: UpgradeTx) => void | Promise<void>)[] = [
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
    // Shipped in v1 and replaced in v2. idb's types only know the current schema.
    (transactions as unknown as IDBObjectStore).createIndex('householdId_dedupKey', [
      'householdId',
      'dedupKey',
    ]);
    transactions.createIndex('accountId', 'accountId');
    transactions.createIndex('importId', 'importId');

    const imports = db.createObjectStore('imports', { keyPath: 'id' });
    imports.createIndex('householdId', 'householdId');
    imports.createIndex('accountId', 'accountId');
  },

  // v2: duplicate detection at import looks up an account's transactions by date range,
  // and dedup keys are unique per account (not per household).
  (_db, tx) => {
    const transactions = tx.objectStore('transactions');
    transactions.createIndex('accountId_date', ['accountId', 'date']);
    transactions.createIndex('accountId_dedupKey', ['accountId', 'dedupKey']);
    // idb's types only know the current schema; this index existed in v1.
    (transactions as unknown as IDBObjectStore).deleteIndex('householdId_dedupKey');
  },

  // v3: moving a sub-category's transactions when it's deleted (and, later, reports by category).
  // Uncategorized transactions (subcategoryId null) aren't in this index.
  (_db, tx) => {
    tx.objectStore('transactions').createIndex('householdId_subcategoryId', [
      'householdId',
      'subcategoryId',
    ]);
  },

  // v4: one Account Transfer sub-category replaces Transfer and Credit Card Payment.
  (_db, tx) => mergeAccountTransfer(tx),

  // v5: rules.
  (db) => {
    db.createObjectStore('rules', { keyPath: 'id' }).createIndex('householdId', 'householdId');
  },

  // v6: on-device usage counts.
  (db) => {
    db.createObjectStore('usage', { keyPath: ['householdId', 'event'] });
  },

  // v7: start categories fresh with the approved default list; every transaction uncategorized.
  (_db, tx) => startCategoriesFresh(tx),

  // v8: per-household settings (AI on/off, API key).
  (db) => {
    db.createObjectStore('settings', { keyPath: 'householdId' });
  },

  // v9: AI's answer per merchant, including "unsure", so each merchant is asked once.
  (db) => {
    db.createObjectStore('aiAnswers', { keyPath: ['householdId', 'merchantKey'] });
  },

  // v10: new built-in sub-categories (Dec 2026).
  (_db, tx) => addNewDefaults(tx, ['cash-equivalents', 'home-maintenance']),

  // v11: whether a merchant is recurring, as you answered (decision 0021).
  (db) => {
    db.createObjectStore('recurringAnswers', { keyPath: ['householdId', 'merchantKey'] });
  },

  // v12: paycheck templates, with their share vests and check-ins (decision 0029).
  (db) => {
    db.createObjectStore('paychecks', { keyPath: 'id' }).createIndex('householdId', 'householdId');
  },

  // v13: RSU Income is Equity, HSA gets Health Savings, and paycheck templates keep fixed
  // totals instead of lines (decision 0029).
  async (_db, tx) => {
    await renameEquity(tx);
    await addNewDefaults(tx, ['health-savings']);
    await convertPaychecks(tx);
  },

  // v14: tags, with the one-off mark as the built-in One-off tag (decision 0031).
  async (db, tx) => {
    db.createObjectStore('tags', { keyPath: ['householdId', 'id'] });
    await oneOffToTag(tx);
  },

  // v15: the bank's category fills what AI won't categorize, once for what's stored (decision 0011).
  (_db, tx) => fillFromBank(tx),
];

export const SCHEMA_VERSION = MIGRATIONS.length;
