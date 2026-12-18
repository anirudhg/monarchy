import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import type { CategorySource, Transaction } from '../domain/model';
import { minor } from '../domain/money';
import { openMonarchyDb } from './db';
import { ensureHousehold, listCategoryTree, type Deps } from './households';
import { loadGuesses, pickCategory, pickCategoryForAll } from './picker';
import type { MonarchyDb } from './schema';
import { getSettingsSummary } from './settings';

let counter = 0;
const opened: MonarchyDb[] = [];

afterEach(() => {
  for (const db of opened.splice(0)) db.close();
});

const deps: Deps = {
  clock: { now: () => new Date('2026-12-12T10:00:00Z') },
  ids: {
    newId: (() => {
      let n = 0;
      return () => `id-${String(++n)}`;
    })(),
  },
};

async function setup() {
  const db = await openMonarchyDb(`picker-${String(++counter)}`);
  opened.push(db);
  const household = await ensureHousehold(db, deps);
  const tree = await listCategoryTree(db, household.id);
  const sub = (key: string) => {
    const found = tree.flatMap((t) => t.subcategories).find((s) => s.key === key);
    if (!found) throw new Error(`no ${key}`);
    return found.id;
  };
  const add = async (
    id: string,
    merchant: string,
    filed: { key: string; source: CategorySource } | null = null,
  ) => {
    const t: Transaction = {
      id,
      householdId: household.id,
      accountId: 'a1',
      importId: 'i1',
      date: '2026-12-01',
      amount: minor(-2500),
      currency: 'USD',
      description: merchant.toUpperCase(),
      merchant,
      bankCategory: null,
      subcategoryId: filed ? sub(filed.key) : null,
      categorySource: filed?.source ?? null,
      tagIds: [],
      note: null,
      dedupKey: id,
      createdAt: '2026-12-01T00:00:00Z',
    };
    await db.add('transactions', t);
    return t;
  };
  const names = async (t: Transaction) =>
    (await loadGuesses(db, household.id, t, await listCategoryTree(db, household.id))).map(
      (g) => g.name,
    );
  return { db, household, sub, add, names };
}

describe('loadGuesses', () => {
  it('uses how you and your rules filed the same merchant, then AI’s answer', async () => {
    const { db, household, sub, add, names } = await setup();
    await add('t1', 'Blue Bottle', { key: 'coffee-shops', source: 'user' });
    await add('t2', 'blue  bottle', { key: 'coffee-shops', source: 'rule' });
    await add('t3', 'Blue Bottle', { key: 'restaurants-bars', source: 'user' });
    // AI's own picks aren't "how you filed it"; other merchants don't count.
    await add('t4', 'Blue Bottle', { key: 'groceries', source: 'llm' });
    await add('t5', 'Safeway', { key: 'groceries', source: 'user' });
    await db.put('aiAnswers', {
      householdId: household.id,
      merchantKey: 'blue bottle',
      subcategoryId: sub('shopping'),
      answeredAt: '2026-12-01T00:00:00Z',
    });
    const t = await add('t6', 'Blue Bottle');
    expect(await names(t)).toEqual(['Coffee Shops', 'Restaurants & Bars', 'Shopping']);
  });

  it('fills up with recent picks, newest first', async () => {
    const { db, household, sub, add, names } = await setup();
    const a = await add('t1', 'Target');
    const b = await add('t2', 'Chewy');
    const c = await add('t3', 'Walgreens');
    await pickCategory(db, household.id, a.id, sub('shopping'));
    await pickCategory(db, household.id, b.id, sub('pets'));
    await pickCategory(db, household.id, c.id, sub('medical'));
    await pickCategory(db, household.id, a.id, sub('shopping'));
    const t = await add('t4', 'Something New');
    expect(await names(t)).toEqual(['Shopping', 'Medical', 'Pets']);
  });
});

describe('pickCategory', () => {
  it('files the transaction by hand, and leaving it uncategorized adds no recent pick', async () => {
    const { db, household, sub, add, names } = await setup();
    const t = await add('t1', 'Target');
    await pickCategory(db, household.id, t.id, sub('shopping'));
    expect(await db.get('transactions', t.id)).toMatchObject({
      subcategoryId: sub('shopping'),
      categorySource: 'user',
    });
    await pickCategory(db, household.id, t.id, null);
    expect(await db.get('transactions', t.id)).toMatchObject({
      subcategoryId: null,
      categorySource: null,
    });
    expect(await names(await add('t2', 'Other'))).toEqual(['Shopping']);
  });
});

describe('the AI log', () => {
  it('counts AI picks you moved, in the month you move them', async () => {
    const { db, household, sub, add } = await setup();
    const ai = await add('t1', 'Costco', { key: 'groceries', source: 'llm' });
    const yours = await add('t2', 'Target', { key: 'shopping', source: 'user' });
    const kept = await add('t3', 'Safeway', { key: 'groceries', source: 'llm' });
    const jan = () => new Date(2027, 0, 15);
    await pickCategory(db, household.id, ai.id, sub('shopping'), jan);
    // Not counted: your own pick changed, or an AI pick picked again as it was.
    await pickCategory(db, household.id, yours.id, sub('home'), jan);
    await pickCategory(db, household.id, kept.id, sub('groceries'), jan);
    expect((await getSettingsSummary(db, household.id)).aiLog).toEqual([
      { month: '2027-01', categorized: 0, changed: 1, percent: null },
    ]);
  });
});

describe('pickCategoryForAll', () => {
  it('files them all by hand, as one pick, and counts the AI picks it moved', async () => {
    const { db, household, sub, add, names } = await setup();
    const ai = await add('t1', 'Costco', { key: 'groceries', source: 'llm' });
    const rule = await add('t2', 'Target', { key: 'shopping', source: 'rule' });
    const none = await add('t3', 'Lyft');
    const jan = () => new Date(2027, 0, 15);
    await pickCategoryForAll(db, household.id, [ai.id, rule.id, none.id], sub('home'), jan);
    for (const id of [ai.id, rule.id, none.id]) {
      expect(await db.get('transactions', id)).toMatchObject({
        subcategoryId: sub('home'),
        categorySource: 'user',
      });
    }
    expect(await names(await add('t4', 'Other'))).toEqual(['Home']);
    expect((await getSettingsSummary(db, household.id)).aiLog).toEqual([
      { month: '2027-01', categorized: 0, changed: 1, percent: null },
    ]);

    // Uncategorized takes them back, and isn't a pick.
    await pickCategoryForAll(db, household.id, [ai.id, rule.id], null, jan);
    expect(await db.get('transactions', ai.id)).toMatchObject({
      subcategoryId: null,
      categorySource: null,
    });
    expect(await names(await add('t5', 'Other'))).toEqual(['Home']);
  });

  it('changes nothing if one of them is gone or another household’s', async () => {
    const { db, household, sub, add } = await setup();
    const t = await add('t1', 'Target');
    await expect(pickCategoryForAll(db, household.id, [t.id, 'gone'], sub('home'))).rejects.toThrow(
      'Some of these transactions no longer exist. Nothing was changed.',
    );
    // Another household sees none of this one's categories.
    await expect(pickCategoryForAll(db, 'other', [t.id], sub('home'))).rejects.toThrow(
      'That sub-category no longer exists.',
    );
    expect(await db.get('transactions', t.id)).toMatchObject({ subcategoryId: null });
  });
});
