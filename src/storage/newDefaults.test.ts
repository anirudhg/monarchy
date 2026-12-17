import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { openMonarchyDb } from './db';
import { defaultCategoryRecords, listCategoryTree } from './households';
import { MIGRATIONS, type MonarchyDb } from './schema';

let counter = 0;
const opened: MonarchyDb[] = [];

afterEach(() => {
  for (const db of opened.splice(0)) db.close();
});

const V9 = MIGRATIONS.slice(0, 9);
const ADDED = ['cash-equivalents', 'home-maintenance'];
/** Added later, by v13. */
const LATER = ['health-savings'];

/**
 * A v9 database with three households seeded with the defaults of that time: h2 made its own
 * "Cash & cash equivalents" under Savings, and h3 deleted Housing.
 */
async function seedV9(name: string): Promise<void> {
  const v9 = await openMonarchyDb(name, V9);
  let id = 0;
  for (const h of ['h1', 'h2', 'h3']) {
    await v9.put('households', {
      id: h,
      name: `Household ${h}`,
      currency: 'USD',
      createdAt: '2026-12-01T00:00:00Z',
    });
    const seed = defaultCategoryRecords(h, () => `${h}-${String(++id)}`);
    const housing = seed.categories.find((c) => c.key === 'housing');
    for (const c of seed.categories) {
      if (h === 'h3' && c === housing) continue;
      await v9.put('categories', c);
    }
    for (const s of seed.subcategories) {
      if ([...ADDED, ...LATER].includes(s.key ?? '')) continue;
      if (h === 'h3' && s.categoryId === housing?.id) continue;
      await v9.put('subcategories', s);
    }
    if (h === 'h2') {
      const savings = seed.categories.find((c) => c.key === 'savings');
      await v9.put('subcategories', {
        id: 'h2-mine',
        householdId: h,
        categoryId: savings?.id ?? '',
        key: null,
        name: 'Cash & cash equivalents',
        sortOrder: 9,
        archived: false,
      });
    }
  }
  v9.close();
}

const names = async (db: MonarchyDb, h: string, key: string) =>
  (await listCategoryTree(db, h))
    .find((t) => t.category.key === key)
    ?.subcategories.map((s) => [s.key, s.name]);

describe('migration v10: new default sub-categories', () => {
  it('adds Cash & Cash Equivalents and Home Maintenance at the end of their categories', async () => {
    const name = `defaults-${String(++counter)}`;
    await seedV9(name);
    const db = await openMonarchyDb(name);
    opened.push(db);

    expect(await names(db, 'h1', 'savings')).toEqual([
      ['college-savings-529', 'College Savings (529)'],
      ['retirement', 'Retirement'],
      ['brokerage', 'Brokerage'],
      ['cash-equivalents', 'Cash & Cash Equivalents'],
      ['health-savings', 'Health Savings'],
    ]);
    expect((await names(db, 'h1', 'housing'))?.at(-1)).toEqual([
      'home-maintenance',
      'Home Maintenance',
    ]);
    const added = (await db.getAll('subcategories')).filter((s) => ADDED.includes(s.key ?? ''));
    expect(new Set(added.map((s) => s.id)).size).toBe(added.length);
    for (const s of added) expect(s.archived).toBe(false);
  });

  it('skips a name you already have, and a category you deleted', async () => {
    const name = `defaults-${String(++counter)}`;
    await seedV9(name);
    const db = await openMonarchyDb(name);
    opened.push(db);

    expect((await names(db, 'h2', 'savings'))?.slice(3)).toEqual([
      [null, 'Cash & cash equivalents'],
      ['health-savings', 'Health Savings'],
    ]);
    expect((await names(db, 'h2', 'housing'))?.at(-1)?.[0]).toBe('home-maintenance');
    expect(await names(db, 'h3', 'housing')).toBeUndefined();
    expect((await names(db, 'h3', 'savings'))?.at(-2)?.[0]).toBe('cash-equivalents');
  });
});
