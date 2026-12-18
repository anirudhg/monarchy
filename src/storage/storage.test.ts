import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CATEGORIES } from '../domain/defaultCategories';
import { openDB } from 'idb';
import { MigrationFailedError, openMonarchyDb, StorageUnavailableError } from './db';
import { ensureHousehold, listCategoryTree, type Deps } from './households';
import { MIGRATIONS, SCHEMA_VERSION, type MonarchyDb } from './schema';

let counter = 0;
const opened: MonarchyDb[] = [];

async function freshDb(): Promise<MonarchyDb> {
  const db = await openMonarchyDb(`test-${String(++counter)}`);
  opened.push(db);
  return db;
}

function fakeDeps(): Deps {
  let n = 0;
  return {
    clock: { now: () => new Date('2026-12-09T12:00:00Z') },
    ids: { newId: () => `id-${String(++n)}` },
  };
}

afterEach(() => {
  for (const db of opened.splice(0)) db.close();
});

describe('openMonarchyDb', () => {
  it('reports a failed update and leaves the data at its old version', async () => {
    const name = `failed-update-${String(++counter)}`;
    const v1 = await openMonarchyDb(name, MIGRATIONS.slice(0, 1));
    await v1.put('households', {
      id: 'h1',
      name: 'Our household',
      currency: 'USD',
      createdAt: '2026-12-08T00:00:00Z',
    });
    v1.close();

    vi.spyOn(console, 'error').mockImplementation(() => {});
    const failing = [
      ...MIGRATIONS.slice(0, 1),
      () => {
        throw new Error('boom');
      },
    ];
    const attempt = openMonarchyDb(name, failing);
    await expect(attempt).rejects.toThrow(MigrationFailedError);
    await expect(attempt).rejects.toMatchObject({ fromVersion: 1 });

    const raw = await openDB(name);
    expect(raw.version).toBe(1);
    expect(await raw.get('households', 'h1')).toMatchObject({ name: 'Our household' });
    raw.close();
  });

  it('creates every store at the current schema version', async () => {
    const db = await freshDb();
    expect(db.version).toBe(SCHEMA_VERSION);
    expect([...db.objectStoreNames].sort()).toEqual(
      [
        'accounts',
        'aiAnswers',
        'categories',
        'households',
        'imports',
        'meta',
        'paychecks',
        'recurringAnswers',
        'rules',
        'settings',
        'subcategories',
        'tags',
        'transactions',
        'usage',
      ].sort(),
    );
    const tx = db.transaction('transactions');
    expect([...tx.store.indexNames].sort()).toEqual(
      [
        'accountId',
        'accountId_date',
        'accountId_dedupKey',
        'householdId_date',
        'householdId_subcategoryId',
        'importId',
      ].sort(),
    );
  });

  it('reopens an existing database without re-running migrations', async () => {
    const name = `test-reopen-${String(++counter)}`;
    const first = await openMonarchyDb(name);
    const household = await ensureHousehold(first, fakeDeps());
    first.close();

    const second = await openMonarchyDb(name);
    opened.push(second);
    expect(await ensureHousehold(second, fakeDeps())).toEqual(household);
  });

  it('fails loudly instead of falling back to memory', async () => {
    const original = globalThis.indexedDB;
    // @ts-expect-error simulating a browser without IndexedDB
    delete globalThis.indexedDB;
    try {
      await expect(openMonarchyDb('nope')).rejects.toBeInstanceOf(StorageUnavailableError);
    } finally {
      globalThis.indexedDB = original;
    }
  });
});

describe('ensureHousehold', () => {
  it('creates one household on first launch and returns it afterwards', async () => {
    const db = await freshDb();
    const first = await ensureHousehold(db, fakeDeps());
    const second = await ensureHousehold(db, fakeDeps());
    expect(second).toEqual(first);
    expect(await db.count('households')).toBe(1);
    expect(first).toMatchObject({ name: 'Our household', currency: 'USD' });
  });

  it('seeds the default categories in order, scoped to the household', async () => {
    const db = await freshDb();
    const household = await ensureHousehold(db, fakeDeps());
    const tree = await listCategoryTree(db, household.id);

    expect(tree.map((t) => t.category.key)).toEqual(DEFAULT_CATEGORIES.map((c) => c.key));
    const food = tree.find((t) => t.category.key === 'food-dining');
    expect(food?.subcategories.map((s) => s.name)).toEqual([
      'Groceries',
      'Restaurants & Bars',
      'Coffee Shops',
    ]);
    for (const { category, subcategories } of tree) {
      expect(category.householdId).toBe(household.id);
      for (const sub of subcategories) expect(sub.householdId).toBe(household.id);
    }
  });

  it('keeps households separate', async () => {
    const db = await freshDb();
    const household = await ensureHousehold(db, fakeDeps());
    expect(await listCategoryTree(db, 'someone-else')).toEqual([]);
    expect((await listCategoryTree(db, household.id)).length).toBe(DEFAULT_CATEGORIES.length);
  });
});
