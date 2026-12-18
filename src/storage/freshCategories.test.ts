import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_CATEGORIES } from '../domain/defaultCategories';
import type { Category, Rule, Subcategory, Transaction } from '../domain/model';
import { minor } from '../domain/money';
import { MigrationFailedError, openMonarchyDb } from './db';
import { startCategoriesFresh } from './freshCategories';
import { listCategoryTree } from './households';
import { MIGRATIONS, type MonarchyDb, type MonarchySchema } from './schema';

let counter = 0;
const opened: MonarchyDb[] = [];

afterEach(() => {
  for (const db of opened.splice(0)) db.close();
});

const V6 = MIGRATIONS.slice(0, 6);

function category(id: string, householdId: string, name: string): Category {
  return { id, householdId, key: null, name, kind: 'expense', sortOrder: 0, archived: false };
}

function sub(id: string, householdId: string, categoryId: string, name: string): Subcategory {
  return { id, householdId, categoryId, key: null, name, sortOrder: 0, archived: false };
}

function rule(id: string, householdId: string, subcategoryId: string): Rule {
  return {
    id,
    householdId,
    subcategoryId,
    savedAt: '2026-12-01T00:00:00Z',
    field: 'merchant',
    match: 'contains',
    text: 'Costco',
    minAmount: null,
    maxAmount: null,
    fromDate: null,
    toDate: null,
  };
}

function txn(
  id: string,
  householdId: string,
  subcategoryId: string | null,
  categorySource: Transaction['categorySource'],
): Transaction {
  return {
    id,
    householdId,
    accountId: `a-${householdId}`,
    importId: `i-${householdId}`,
    date: '2026-12-01',
    amount: minor(-4250),
    currency: 'USD',
    description: 'COSTCO WHSE #0001 SPRINGFIELD',
    merchant: 'Costco Whse',
    bankCategory: 'Groceries',
    subcategoryId,
    categorySource,
    tagIds: ['one-off'],
    note: 'a note',
    dedupKey: id,
    createdAt: '2026-12-01T00:00:00Z',
  };
}

/** A v6 database with two households, each with its own categories, rules and filings. */
async function seedV6(name: string): Promise<void> {
  const v6 = await openMonarchyDb(name, V6);
  for (const h of ['h1', 'h2']) {
    await v6.put('households', {
      id: h,
      name: `Household ${h}`,
      currency: 'USD',
      createdAt: '2026-12-01T00:00:00Z',
    });
    await v6.put('categories', category(`c-${h}`, h, 'Food'));
    await v6.put('subcategories', sub(`s-${h}`, h, `c-${h}`, 'Groceries'));
    await v6.put('rules', rule(`r-${h}`, h, `s-${h}`));
    await v6.put('transactions', txn(`t-user-${h}`, h, `s-${h}`, 'user'));
    await v6.put('transactions', txn(`t-rule-${h}`, h, `s-${h}`, 'rule'));
    await v6.put('transactions', txn(`t-none-${h}`, h, null, null));
    await v6.put('usage', { householdId: h, event: 'rule.created', count: 3 });
  }
  v6.close();
}

describe('migration v7: start categories fresh', () => {
  it('replaces every household’s categories and rules with the default list', async () => {
    const name = `fresh-${String(++counter)}`;
    await seedV6(name);
    const db = await openMonarchyDb(name);
    opened.push(db);

    expect(await db.get('categories', 'c-h1')).toBeUndefined();
    expect(await db.get('subcategories', 's-h1')).toBeUndefined();
    expect(await db.count('rules')).toBe(0);

    const ids = new Set<string>();
    for (const h of ['h1', 'h2']) {
      const tree = await listCategoryTree(db, h);
      expect(tree.map((t) => t.category.key)).toEqual(DEFAULT_CATEGORIES.map((c) => c.key));
      expect(tree.map((t) => t.subcategories.map((s) => s.key))).toEqual(
        DEFAULT_CATEGORIES.map((c) => c.subcategories.map(([key]) => key)),
      );
      for (const t of tree) {
        expect(t.category.householdId).toBe(h);
        ids.add(t.category.id);
        for (const s of t.subcategories) {
          expect(s).toMatchObject({ householdId: h, categoryId: t.category.id });
          ids.add(s.id);
        }
      }
    }
    expect(ids.size).toBe(2 * (15 + 55));
  });

  it('leaves every transaction uncategorized and otherwise unchanged', async () => {
    const name = `fresh-${String(++counter)}`;
    await seedV6(name);
    // Up to v14: v15 then gives some the bank’s category (upgrade.test.ts).
    const db = await openMonarchyDb(name, MIGRATIONS.slice(0, 14));
    opened.push(db);

    const all = await db.getAll('transactions');
    expect(all).toHaveLength(6);
    // Every field as seeded, except the category is cleared.
    for (const t of all) expect(t).toEqual(txn(t.id, t.householdId, null, null));
  });

  it('keeps households and usage counts', async () => {
    const name = `fresh-${String(++counter)}`;
    await seedV6(name);
    const db = await openMonarchyDb(name);
    opened.push(db);

    expect(await db.get('households', 'h2')).toMatchObject({ name: 'Household h2' });
    expect(await db.get('usage', ['h1', 'rule.created'])).toMatchObject({ count: 3 });
  });

  it('changes nothing if it fails partway', async () => {
    const name = `fresh-${String(++counter)}`;
    await seedV6(name);
    let made = 0;
    const failing = [
      ...V6,
      (_db: MonarchyDb, tx: Parameters<typeof startCategoriesFresh>[0]) =>
        startCategoriesFresh(tx, () => {
          if (++made > 20) throw new Error('boom');
          return `new-${String(made)}`;
        }),
    ];
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(openMonarchyDb(name, failing)).rejects.toThrow(MigrationFailedError);

    const raw = await openDB<MonarchySchema>(name);
    expect(raw.version).toBe(6);
    expect(await raw.get('subcategories', 's-h1')).toMatchObject({ name: 'Groceries' });
    expect(await raw.count('rules')).toBe(2);
    expect(await raw.get('transactions', 't-user-h1')).toMatchObject({
      subcategoryId: 's-h1',
      categorySource: 'user',
    });
    expect(await raw.count('categories')).toBe(2);
    raw.close();
  });
});
