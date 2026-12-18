import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import type { Transaction } from '../domain/model';
import { minor } from '../domain/money';
import { ONE_OFF_TAG } from '../domain/tags';
import { deleteSubcategory, setSubcategoryArchived } from './categories';
import { openMonarchyDb } from './db';
import { ensureHousehold, listCategoryTree, type Deps } from './households';
import { deleteRule, listRules, RuleChangeError, saveRule, type RuleInput } from './rules';
import type { MonarchyDb } from './schema';

let counter = 0;
const opened: MonarchyDb[] = [];

afterEach(() => {
  for (const db of opened.splice(0)) db.close();
});

function fakeDeps(): Deps {
  let n = 0;
  let minute = 0;
  return {
    // Each call is a minute later, so saved rules have distinct times.
    clock: { now: () => new Date(Date.UTC(2026, 11, 10, 12, minute++)) },
    ids: { newId: () => `id-${String(++n)}` },
  };
}

async function setup() {
  const deps = fakeDeps();
  const db = await openMonarchyDb(`rules-${String(++counter)}`);
  opened.push(db);
  const household = await ensureHousehold(db, deps);
  const tree = await listCategoryTree(db, household.id);
  const sub = (key: string) => {
    const found = tree.flatMap((t) => t.subcategories).find((s) => s.key === key);
    if (!found) throw new Error(`no ${key}`);
    return found.id;
  };
  return { db, household, deps, sub };
}

function input(text: string, subcategoryId: string, extra: Partial<RuleInput> = {}): RuleInput {
  return {
    field: 'merchant',
    match: 'contains',
    text,
    minAmount: null,
    maxAmount: null,
    fromDate: null,
    toDate: null,
    subcategoryId,
    ...extra,
  };
}

function transaction(id: string, householdId: string, merchant: string): Transaction {
  return {
    id,
    householdId,
    accountId: 'a1',
    importId: 'i1',
    date: '2026-12-01',
    amount: minor(-2500),
    currency: 'USD',
    description: merchant.toUpperCase(),
    merchant,
    bankCategory: null,
    subcategoryId: null,
    categorySource: null,
    tagIds: [],
    note: null,
    dedupKey: id,
    createdAt: '2026-12-01T00:00:00Z',
  };
}

describe('saveRule', () => {
  it('creates a rule and applies the chosen changes together', async () => {
    const { db, household, deps, sub } = await setup();
    await db.add('transactions', transaction('t1', household.id, 'Amazon'));
    const shopping = sub('shopping');

    const rule = await saveRule(
      db,
      household.id,
      input('  Amazon   Market ', shopping),
      [{ transactionId: 't1', subcategoryId: shopping, source: 'rule' }],
      deps,
    );

    expect(rule).toMatchObject({ householdId: household.id, text: 'Amazon Market' });
    expect(await listRules(db, household.id)).toEqual([rule]);
    expect(await db.get('transactions', 't1')).toMatchObject({
      subcategoryId: shopping,
      categorySource: 'rule',
    });
  });

  it('makes an edited rule the newest', async () => {
    const { db, household, deps, sub } = await setup();
    const first = await saveRule(db, household.id, input('amazon', sub('shopping')), [], deps);
    const second = await saveRule(db, household.id, input('costco', sub('groceries')), [], deps);
    expect((await listRules(db, household.id)).map((r) => r.id)).toEqual([second.id, first.id]);

    const edited = await saveRule(
      db,
      household.id,
      { ...input('amazon', sub('gifts')), id: first.id },
      [],
      deps,
    );
    expect(edited.id).toBe(first.id);
    expect((await listRules(db, household.id)).map((r) => r.id)).toEqual([first.id, second.id]);
  });

  it('keeps money in or out, and nothing for either', async () => {
    const { db, household, deps, sub } = await setup();
    const refunds = await saveRule(
      db,
      household.id,
      { ...input('amazon', sub('shopping')), direction: 'in' },
      [],
      deps,
    );
    const either = await saveRule(db, household.id, input('costco', sub('groceries')), [], deps);
    expect(await db.get('rules', refunds.id)).toMatchObject({ direction: 'in' });
    expect(await db.get('rules', either.id)).not.toHaveProperty('direction');
  });

  it('refuses invalid rules, archived targets and other households, changing nothing', async () => {
    const { db, household, deps, sub } = await setup();
    await db.add('transactions', transaction('theirs', 'other-household', 'Amazon'));
    await setSubcategoryArchived(db, household.id, sub('gifts'), true);

    await expect(saveRule(db, household.id, input(' ', sub('shopping')), [], deps)).rejects.toThrow(
      RuleChangeError,
    );
    await expect(saveRule(db, household.id, input('a', sub('gifts')), [], deps)).rejects.toThrow(
      /archived/,
    );
    await expect(saveRule(db, household.id, input('a', 'nope'), [], deps)).rejects.toThrow(
      RuleChangeError,
    );
    await expect(
      saveRule(
        db,
        household.id,
        input('amazon', sub('shopping')),
        [{ transactionId: 'theirs', subcategoryId: sub('shopping'), source: 'rule' }],
        deps,
      ),
    ).rejects.toThrow(RuleChangeError);
    await expect(
      saveRule(db, household.id, { ...input('a', sub('shopping')), id: 'missing' }, [], deps),
    ).rejects.toThrow(RuleChangeError);

    expect(await listRules(db, household.id)).toEqual([]);
    expect((await db.get('transactions', 'theirs'))?.subcategoryId).toBeNull();
  });
});

describe('rules that rename', () => {
  it('renames every transaction it matches, and puts the name back when it changes or goes', async () => {
    const { db, household, deps, sub } = await setup();
    const uber = (id: string, cents: number) => ({
      ...transaction(id, household.id, 'Uber'),
      description: 'UBER *TRIP HELP.UBER.COM',
      amount: minor(-cents),
      categorySource: 'user' as const, // filed by hand: renamed all the same
    });
    await db.add('transactions', uber('t1', 999));
    await db.add('transactions', uber('t2', 2340));
    const names = async () =>
      (await Promise.all(['t1', 't2'].map((id) => db.get('transactions', id)))).map(
        (t) => t?.merchant,
      );
    const noRename = input('uber', sub('entertainment-recreation'), {
      minAmount: minor(999),
      maxAmount: minor(999),
    });
    const one = { ...noRename, rename: '  Uber   One ' };

    const rule = await saveRule(db, household.id, one, [], deps);
    expect(rule.rename).toBe('Uber One');
    expect(await names()).toEqual(['Uber One', 'Uber']);

    await saveRule(db, household.id, { ...noRename, id: rule.id }, [], deps);
    expect(await names()).toEqual(['Uber', 'Uber']);
    expect((await listRules(db, household.id))[0]).not.toHaveProperty('rename');

    await saveRule(db, household.id, { ...one, id: rule.id }, [], deps);
    await deleteRule(db, household.id, rule.id);
    expect(await names()).toEqual(['Uber', 'Uber']);
  });
});

describe('deleteRule', () => {
  it('deletes the rule and leaves its transactions where they are', async () => {
    const { db, household, deps, sub } = await setup();
    await db.add('transactions', transaction('t1', household.id, 'Amazon'));
    const rule = await saveRule(
      db,
      household.id,
      input('amazon', sub('shopping')),
      [{ transactionId: 't1', subcategoryId: sub('shopping'), source: 'rule' }],
      deps,
    );

    await deleteRule(db, 'other-household', rule.id);
    expect(await listRules(db, household.id)).toHaveLength(1);
    await deleteRule(db, household.id, rule.id);
    expect(await listRules(db, household.id)).toEqual([]);
    expect((await db.get('transactions', 't1'))?.subcategoryId).toBe(sub('shopping'));
  });
});

describe('deleting a sub-category with rules', () => {
  it('points its rules at the sub-category you move to, or deletes them', async () => {
    const { db, household, deps, sub } = await setup();
    const kept = await saveRule(db, household.id, input('amazon', sub('shopping')), [], deps);
    const dropped = await saveRule(db, household.id, input('etsy', sub('gifts')), [], deps);

    await deleteSubcategory(db, household.id, sub('shopping'), sub('electronics'));
    await deleteSubcategory(db, household.id, sub('gifts'), null);

    const rules = await listRules(db, household.id);
    expect(rules.map((r) => r.id)).toEqual([kept.id]);
    expect(rules[0]?.subcategoryId).toBe(sub('electronics'));
    expect(dropped.id).not.toBe(kept.id);
  });

  it('keeps a rule that also tags, now only tagging', async () => {
    const { db, household, deps, sub } = await setup();
    const rule = await saveRule(
      db,
      household.id,
      input('lego', sub('gifts'), { tagIds: [ONE_OFF_TAG] }),
      [],
      deps,
    );
    await deleteSubcategory(db, household.id, sub('gifts'), null);
    expect(await listRules(db, household.id)).toEqual([{ ...rule, subcategoryId: null }]);
  });
});
