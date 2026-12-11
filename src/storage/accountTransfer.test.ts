import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { afterEach, describe, expect, it } from 'vitest';
import type { Category, Subcategory, Transaction } from '../domain/model';
import { minor } from '../domain/money';
import { openMonarchyDb } from './db';
import { MIGRATIONS, type MonarchyDb, type MonarchySchema } from './schema';

let counter = 0;
const opened: MonarchyDb[] = [];

afterEach(() => {
  for (const db of opened.splice(0)) db.close();
});

function category(id: string, householdId: string): Category {
  return {
    id,
    householdId,
    key: 'transfers',
    name: 'Transfers',
    kind: 'transfer',
    sortOrder: 0,
    archived: false,
  };
}

function sub(
  id: string,
  householdId: string,
  key: string | null,
  name: string,
  extra: Partial<Subcategory> = {},
): Subcategory {
  return {
    id,
    householdId,
    categoryId: `cat-${householdId}`,
    key,
    name,
    sortOrder: 0,
    archived: false,
    ...extra,
  };
}

function txn(id: string, householdId: string, subcategoryId: string | null): Transaction {
  return {
    id,
    householdId,
    accountId: 'a1',
    importId: 'i1',
    date: '2026-12-01',
    amount: minor(125000),
    currency: 'USD',
    description: 'Payment Thank You - Web',
    merchant: 'Payment Thank You',
    bankCategory: null,
    subcategoryId,
    categorySource: subcategoryId ? 'system' : null,
    oneOff: false,
    note: null,
    dedupKey: id,
    createdAt: '2026-12-01T00:00:00Z',
  };
}

/** A database at v3 holding the given records, then migrated to v4. */
async function migrateFromV3(seed: {
  subcategories: Subcategory[];
  transactions?: Transaction[];
}): Promise<MonarchyDb> {
  const name = `account-transfer-${String(++counter)}`;
  const v3 = await openDB<MonarchySchema>(name, 3, {
    upgrade(db, oldVersion, _new, tx) {
      for (let v = oldVersion; v < 3; v++) void MIGRATIONS[v]?.(db, tx);
    },
  });
  const households = new Set(seed.subcategories.map((s) => s.householdId));
  for (const h of households) await v3.add('categories', category(`cat-${h}`, h));
  for (const s of seed.subcategories) await v3.add('subcategories', s);
  for (const t of seed.transactions ?? []) await v3.add('transactions', t);
  v3.close();

  // Stop at v4: later migrations (v7 starts categories fresh) would replace these records.
  const db = await openMonarchyDb(name, MIGRATIONS.slice(0, 4));
  opened.push(db);
  return db;
}

describe('migration v4: Account Transfer', () => {
  it('merges Credit Card Payment into Transfer and renames it Account Transfer', async () => {
    const db = await migrateFromV3({
      subcategories: [
        sub('s-transfer', 'h1', 'transfer', 'Transfer'),
        sub('s-ccp', 'h1', 'credit-card-payment', 'Credit Card Payment'),
      ],
      transactions: [
        txn('t1', 'h1', 's-ccp'),
        txn('t2', 'h1', 's-transfer'),
        txn('t3', 'h1', null),
      ],
    });

    expect(await db.get('subcategories', 's-ccp')).toBeUndefined();
    expect(await db.get('subcategories', 's-transfer')).toMatchObject({
      key: 'transfer',
      name: 'Account Transfer',
    });
    expect(await db.get('transactions', 't1')).toMatchObject({
      subcategoryId: 's-transfer',
      categorySource: 'system',
    });
    expect((await db.get('transactions', 't3'))?.subcategoryId).toBeNull();
  });

  it('keeps a name you gave Transfer', async () => {
    const db = await migrateFromV3({
      subcategories: [
        sub('s-transfer', 'h1', 'transfer', 'Moving money'),
        sub('s-ccp', 'h1', 'credit-card-payment', 'Credit Card Payment'),
      ],
    });
    expect((await db.get('subcategories', 's-transfer'))?.name).toBe('Moving money');
  });

  it('keeps Transfer’s name when a sibling is already called Account Transfer', async () => {
    const db = await migrateFromV3({
      subcategories: [
        sub('s-transfer', 'h1', 'transfer', 'Transfer'),
        sub('s-ccp', 'h1', 'credit-card-payment', 'Credit Card Payment'),
        sub('s-mine', 'h1', null, 'account transfer'),
      ],
    });
    expect((await db.get('subcategories', 's-transfer'))?.name).toBe('Transfer');
  });

  it('turns Credit Card Payment into Account Transfer when Transfer was deleted', async () => {
    const db = await migrateFromV3({
      subcategories: [sub('s-ccp', 'h1', 'credit-card-payment', 'Credit Card Payment')],
      transactions: [txn('t1', 'h1', 's-ccp')],
    });
    expect(await db.get('subcategories', 's-ccp')).toMatchObject({
      key: 'transfer',
      name: 'Account Transfer',
    });
    expect((await db.get('transactions', 't1'))?.subcategoryId).toBe('s-ccp');
  });

  it('restores an archived Transfer if Credit Card Payment was in use', async () => {
    const db = await migrateFromV3({
      subcategories: [
        sub('s-transfer', 'h1', 'transfer', 'Transfer', { archived: true }),
        sub('s-ccp', 'h1', 'credit-card-payment', 'Credit Card Payment'),
      ],
    });
    expect((await db.get('subcategories', 's-transfer'))?.archived).toBe(false);
  });

  it('migrates each household on its own', async () => {
    const db = await migrateFromV3({
      subcategories: [
        sub('h1-transfer', 'h1', 'transfer', 'Transfer'),
        sub('h1-ccp', 'h1', 'credit-card-payment', 'Credit Card Payment'),
        sub('h2-transfer', 'h2', 'transfer', 'Transfer'),
        sub('h2-ccp', 'h2', 'credit-card-payment', 'Credit Card Payment'),
      ],
      transactions: [txn('t1', 'h1', 'h1-ccp'), txn('t2', 'h2', 'h2-ccp')],
    });
    expect((await db.get('transactions', 't1'))?.subcategoryId).toBe('h1-transfer');
    expect((await db.get('transactions', 't2'))?.subcategoryId).toBe('h2-transfer');
  });

  it('leaves a household without either sub-category alone', async () => {
    const db = await migrateFromV3({
      subcategories: [sub('s-other', 'h1', 'groceries', 'Groceries')],
    });
    expect(await db.get('subcategories', 's-other')).toMatchObject({ name: 'Groceries' });
  });
});
