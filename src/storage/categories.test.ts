import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { afterEach, describe, expect, it } from 'vitest';
import { minor } from '../domain/money';
import type { Transaction } from '../domain/model';
import {
  CategoryChangeError,
  countTransactions,
  createCategory,
  createSubcategory,
  deleteCategory,
  deleteSubcategory,
  renameCategory,
  renameSubcategory,
  setCategoryArchived,
  setSubcategoryArchived,
  setTransactionCategory,
} from './categories';
import { openMonarchyDb } from './db';
import { ensureHousehold, listCategoryTree, type Deps } from './households';
import { MIGRATIONS, type MonarchyDb, type MonarchySchema } from './schema';

let counter = 0;
const opened: MonarchyDb[] = [];

afterEach(() => {
  for (const db of opened.splice(0)) db.close();
});

function fakeDeps(): Deps {
  let n = 0;
  return {
    clock: { now: () => new Date('2026-12-10T12:00:00Z') },
    ids: { newId: () => `id-${String(++n)}` },
  };
}

async function setup() {
  const deps = fakeDeps();
  const db = await openMonarchyDb(`categories-${String(++counter)}`);
  opened.push(db);
  const household = await ensureHousehold(db, deps);
  const tree = await listCategoryTree(db, household.id);
  const find = (key: string) => {
    for (const { category, subcategories } of tree) {
      if (category.key === key) return category.id;
      const s = subcategories.find((x) => x.key === key);
      if (s) return s.id;
    }
    throw new Error(`no ${key}`);
  };
  return { db, household, deps, find };
}

function transaction(id: string, householdId: string, subcategoryId: string | null): Transaction {
  return {
    id,
    householdId,
    accountId: 'a1',
    importId: 'i1',
    date: '2026-12-01',
    amount: minor(-500),
    currency: 'USD',
    description: 'BLUE BOTTLE',
    merchant: 'Blue Bottle',
    bankCategory: null,
    subcategoryId,
    categorySource: subcategoryId ? 'bank' : null,
    oneOff: false,
    note: null,
    dedupKey: id,
    createdAt: '2026-12-10T12:00:00Z',
  };
}

describe('creating', () => {
  it('adds a category at the end and a sub-category inside it', async () => {
    const { db, household, deps } = await setup();
    const category = await createCategory(
      db,
      { householdId: household.id, name: ' Date  nights ', kind: 'expense' },
      deps,
    );
    const subcategory = await createSubcategory(
      db,
      { householdId: household.id, categoryId: category.id, name: 'Babysitter' },
      deps,
    );

    const tree = await listCategoryTree(db, household.id);
    const last = tree.at(-1);
    expect(last?.category).toMatchObject({ name: 'Date nights', key: null, archived: false });
    expect(last?.subcategories).toEqual([subcategory]);
    expect(subcategory).toMatchObject({ key: null, name: 'Babysitter', sortOrder: 0 });
  });

  it('refuses a duplicate name', async () => {
    const { db, household, deps, find } = await setup();
    await expect(
      createCategory(
        db,
        { householdId: household.id, name: 'food & dining', kind: 'expense' },
        deps,
      ),
    ).rejects.toThrow(CategoryChangeError);
    await expect(
      createSubcategory(
        db,
        { householdId: household.id, categoryId: find('food-dining'), name: 'GROCERIES' },
        deps,
      ),
    ).rejects.toThrow('A sub-category named “Groceries” already exists in Food & Dining');
  });
});

describe('renaming and archiving', () => {
  it('renames built-ins but keeps their key', async () => {
    const { db, household, find } = await setup();
    await renameSubcategory(db, household.id, find('groceries'), 'Grocery store');
    await renameCategory(db, household.id, find('food-dining'), 'Food');
    const food = (await listCategoryTree(db, household.id)).find(
      (t) => t.category.key === 'food-dining',
    );
    expect(food?.category.name).toBe('Food');
    expect(food?.subcategories.find((s) => s.key === 'groceries')?.name).toBe('Grocery store');
  });

  it('archives and restores', async () => {
    const { db, household, find } = await setup();
    await setCategoryArchived(db, household.id, find('food-dining'), true);
    await setSubcategoryArchived(db, household.id, find('hoa-fees'), true);
    let tree = await listCategoryTree(db, household.id);
    expect(tree.find((t) => t.category.key === 'food-dining')?.category.archived).toBe(true);
    expect(tree.flatMap((t) => t.subcategories).find((s) => s.key === 'hoa-fees')?.archived).toBe(
      true,
    );

    await setCategoryArchived(db, household.id, find('food-dining'), false);
    tree = await listCategoryTree(db, household.id);
    expect(tree.find((t) => t.category.key === 'food-dining')?.category.archived).toBe(false);
  });

  it("never touches another household's categories", async () => {
    const { db, find } = await setup();
    await expect(renameCategory(db, 'someone-else', find('food-dining'), 'Mine')).rejects.toThrow(
      CategoryChangeError,
    );
    await expect(
      setSubcategoryArchived(db, 'someone-else', find('hoa-fees'), true),
    ).rejects.toThrow(CategoryChangeError);
  });
});

describe('deleting', () => {
  it('moves a sub-category’s transactions, then deletes it', async () => {
    const { db, household, find } = await setup();
    await db.add('transactions', transaction('t1', household.id, find('coffee-shops')));
    await db.add('transactions', transaction('t2', household.id, find('groceries')));
    expect(await countTransactions(db, household.id, [find('coffee-shops')])).toBe(1);

    const moved = await deleteSubcategory(
      db,
      household.id,
      find('coffee-shops'),
      find('restaurants-bars'),
    );

    expect(moved).toBe(1);
    expect(await db.get('transactions', 't1')).toMatchObject({
      subcategoryId: find('restaurants-bars'),
      categorySource: 'user',
    });
    expect((await db.get('transactions', 't2'))?.subcategoryId).toBe(find('groceries'));
    expect(await db.get('subcategories', find('coffee-shops'))).toBeUndefined();
  });

  it('deletes a category with all its sub-categories, moving their transactions', async () => {
    const { db, household, find } = await setup();
    await db.add('transactions', transaction('t1', household.id, find('groceries')));
    await db.add('transactions', transaction('t2', household.id, find('coffee-shops')));

    const moved = await deleteCategory(
      db,
      household.id,
      find('food-dining'),
      find('miscellaneous'),
    );

    expect(moved).toBe(2);
    expect((await db.get('transactions', 't1'))?.subcategoryId).toBe(find('miscellaneous'));
    expect(await db.get('categories', find('food-dining'))).toBeUndefined();
    expect(await db.get('subcategories', find('groceries'))).toBeUndefined();
  });

  it('needs no destination when nothing is filed there', async () => {
    const { db, household, find } = await setup();
    expect(await deleteSubcategory(db, household.id, find('hoa-fees'), null)).toBe(0);
  });

  it('leaves transactions uncategorized when no destination is chosen', async () => {
    const { db, household, find } = await setup();
    await db.add('transactions', transaction('t1', household.id, find('hoa-fees')));
    expect(await deleteSubcategory(db, household.id, find('hoa-fees'), null)).toBe(1);
    expect(await db.get('transactions', 't1')).toMatchObject({
      subcategoryId: null,
      categorySource: null,
    });
    expect(await db.get('subcategories', find('hoa-fees'))).toBeUndefined();
  });

  it('refuses a destination that is being deleted, archived or unknown', async () => {
    const { db, household, find } = await setup();
    await db.add('transactions', transaction('t1', household.id, find('groceries')));
    await expect(
      deleteCategory(db, household.id, find('food-dining'), find('coffee-shops')),
    ).rejects.toThrow(CategoryChangeError);

    await setSubcategoryArchived(db, household.id, find('hoa-fees'), true);
    await expect(
      deleteSubcategory(db, household.id, find('groceries'), find('hoa-fees')),
    ).rejects.toThrow(CategoryChangeError);

    await expect(deleteSubcategory(db, household.id, find('groceries'), 'nope')).rejects.toThrow(
      CategoryChangeError,
    );
    // Nothing changed.
    expect((await db.get('transactions', 't1'))?.subcategoryId).toBe(find('groceries'));
  });

  it("never moves another household's transactions", async () => {
    const { db, household, find } = await setup();
    await db.add('transactions', transaction('mine', household.id, find('groceries')));
    await db.add('transactions', transaction('theirs', 'h-other', find('groceries')));
    await deleteSubcategory(db, household.id, find('groceries'), find('restaurants-bars'));
    expect((await db.get('transactions', 'theirs'))?.subcategoryId).toBe(find('groceries'));
  });
});

describe('setTransactionCategory', () => {
  it('files a transaction as the user’s choice, or clears it', async () => {
    const { db, household, find } = await setup();
    await db.add('transactions', transaction('t1', household.id, null));

    await setTransactionCategory(db, household.id, 't1', find('groceries'));
    expect(await db.get('transactions', 't1')).toMatchObject({
      subcategoryId: find('groceries'),
      categorySource: 'user',
    });

    await setTransactionCategory(db, household.id, 't1', null);
    expect(await db.get('transactions', 't1')).toMatchObject({
      subcategoryId: null,
      categorySource: null,
    });
  });

  it('refuses unknown or foreign records', async () => {
    const { db, household, find } = await setup();
    await db.add('transactions', transaction('theirs', 'h-other', null));
    await expect(
      setTransactionCategory(db, household.id, 'theirs', find('groceries')),
    ).rejects.toThrow(CategoryChangeError);
    await db.add('transactions', transaction('t1', household.id, null));
    await expect(setTransactionCategory(db, household.id, 't1', 'nope')).rejects.toThrow(
      CategoryChangeError,
    );
  });
});

describe('migration v3', () => {
  it('indexes existing transactions by sub-category', async () => {
    const name = `migrate-v3-${String(++counter)}`;
    const v2 = await openDB<MonarchySchema>(name, 2, {
      upgrade(db, oldVersion, _new, tx) {
        for (let v = oldVersion; v < 2; v++) void MIGRATIONS[v]?.(db, tx);
      },
    });
    await v2.add('transactions', transaction('t1', 'h1', 's1'));
    await v2.add('transactions', transaction('t2', 'h1', null));
    v2.close();

    // Stop at v3: v7 starts categories fresh, uncategorizing every transaction.
    const db = await openMonarchyDb(name, MIGRATIONS.slice(0, 3));
    opened.push(db);
    expect(await countTransactions(db, 'h1', ['s1'])).toBe(1);
  });
});
