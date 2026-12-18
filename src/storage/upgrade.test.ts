import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CATEGORIES } from '../domain/defaultCategories';
import type { Transaction } from '../domain/model';
import { minor } from '../domain/money';
import { ONE_OFF_TAG } from '../domain/tags';
import { listAccounts } from './accounts';
import { openMonarchyDb } from './db';
import { ensureHousehold, listCategoryTree } from './households';
import { cleanUpMerchants } from './merchants';
import { listPaychecks } from './paychecks';
import { listRecurringAnswers } from './recurring';
import { listRules } from './rules';
import { MIGRATIONS, SCHEMA_VERSION } from './schema';
import { getSettingsSummary, listCsvLayouts, saveCsvLayout } from './settings';
import { listTags } from './tags';
import { listImports, listTransactions } from './transactions';

// A phone that last opened Monarchy at the first version, with data, opening it today: every
// migration runs in order, and everything the app reads on start works.
describe('upgrading from the first version', () => {
  it('keeps the household, accounts, imports and transactions, and reads like a new one', async () => {
    const name = 'upgrade-from-v1';
    const old = await openMonarchyDb(name, MIGRATIONS.slice(0, 1));
    const household = await ensureHousehold(old);
    await old.put('accounts', {
      id: 'a1',
      householdId: household.id,
      name: 'Chase card ••0001',
      institution: 'chase',
      kind: 'credit_card',
      last4: '0001',
      currency: 'USD',
      createdAt: '2026-01-02T00:00:00Z',
    });
    await old.put('imports', {
      id: 'i1',
      householdId: household.id,
      accountId: 'a1',
      source: 'chase-card',
      fileName: 'Chase0001_Activity.CSV',
      importedAt: '2026-01-02T00:00:00Z',
      coversFrom: '2025-12-01',
      coversTo: '2025-12-31',
      rowCount: 2,
      addedCount: 2,
      duplicateCount: 0,
    });
    // Written in the first version's shape (oneOff, no tags), cast where it's stored.
    const row = (id: string, description: string, cents: number) => ({
      id,
      householdId: household.id,
      accountId: 'a1',
      importId: 'i1',
      date: '2025-12-03',
      amount: minor(cents),
      currency: 'USD',
      description,
      // Names as the first version's clean-up left them.
      merchant: description,
      bankCategory: 'Food & Drink',
      subcategoryId: null,
      categorySource: null,
      oneOff: false,
      note: null,
      dedupKey: `k-${id}`,
      createdAt: '2026-01-02T00:00:00Z',
    });
    await old.put(
      'transactions',
      row('t1', 'SQ *BLUE BOTTLE COFFEE', -450) as unknown as Transaction,
    );
    await old.put(
      'transactions',
      row('t2', 'AUTOMATIC PAYMENT - THANK', 120000) as unknown as Transaction,
    );
    old.close();

    const db = await openMonarchyDb(name);
    expect(db.version).toBe(SCHEMA_VERSION);
    expect(await ensureHousehold(db)).toEqual(household);
    const id = household.id;

    expect((await listAccounts(db, id)).map((a) => a.name)).toEqual(['Chase card ••0001']);
    expect(await listImports(db, id)).toHaveLength(1);
    // Categories started fresh with today's list (v7, v10).
    const tree = await listCategoryTree(db, id);
    expect(tree.map((c) => c.category.name)).toEqual(DEFAULT_CATEGORIES.map((c) => c.name));
    expect(
      tree.flatMap((c) => c.subcategories).filter((s) => s.key === 'home-maintenance'),
    ).toHaveLength(1);

    // What the app does on start, then reads.
    await cleanUpMerchants(db, id);
    const transactions = await listTransactions(db, id);
    // Categories started fresh (v7), then the bank's category filled in (v15).
    const restaurants = tree
      .flatMap((c) => c.subcategories)
      .find((s) => s.key === 'restaurants-bars');
    expect(transactions.map((t) => [t.merchant, t.subcategoryId, t.categorySource])).toEqual(
      expect.arrayContaining([['Blue Bottle Coffee', restaurants?.id, 'bank']]),
    );
    expect(transactions.map((t) => t.tagIds)).toEqual([[], []]);
    expect(await listRules(db, id)).toEqual([]);
    expect((await listRecurringAnswers(db, id)).size).toBe(0);
    expect(await listPaychecks(db, id)).toEqual([]);
    expect(await getSettingsSummary(db, id)).toMatchObject({ aiEnabled: false, keyHint: null });

    // And the newest settings save.
    await saveCsvLayout(db, id, {
      key: 'columns:3',
      hasHeader: false,
      date: 0,
      description: 1,
      amount: { kind: 'one', column: 2, moneyOut: 'negative' },
      name: 'Credit union',
    });
    expect(await listCsvLayouts(db, id)).toHaveLength(1);
    db.close();
  });
});

// A phone on v0.58.0 (schema v12), with a paycheck template saved as deduction lines.
describe('upgrading from v12', () => {
  it('renames RSU Income to Equity, adds Health Savings and converts templates', async () => {
    const name = 'upgrade-from-v12';
    const old = await openMonarchyDb(name, MIGRATIONS.slice(0, 12));
    const household = await ensureHousehold(old);
    // Set the categories back to how v12 seeded them.
    const subs = await old.getAll('subcategories');
    const byKey = (key: string) => {
      const found = subs.find((s) => s.key === key);
      if (!found) throw new Error(`no ${key}`);
      return found;
    };
    await old.put('subcategories', { ...byKey('rsu-income'), name: 'RSU Income' });
    await old.delete('subcategories', byKey('health-savings').id);
    const v12 = {
      id: 'p1',
      householdId: household.id,
      name: 'Acme',
      merchantKey: 'acme corp payroll',
      createdAt: '2026-12-01T00:00:00Z',
      versions: [
        {
          from: '2026-11-30',
          gross: 600000,
          lines: [
            { name: 'Federal', amount: 90000, subcategoryId: byKey('taxes').id },
            { name: 'State', amount: 30000, subcategoryId: byKey('taxes').id },
            { name: '401k', amount: 50000, subcategoryId: byKey('retirement').id },
            { name: 'ESPP', amount: 25000, subcategoryId: byKey('brokerage').id },
            { name: 'Medical', amount: 15000, subcategoryId: byKey('insurance').id },
            { name: 'Other', amount: 5000, subcategoryId: null },
          ],
        },
      ],
      vests: [{ id: 'v1', date: '2026-11-15', lines: [] }],
      checkIns: [{ id: 'c1', date: '2026-11-30', ytd: [] }],
    };
    // Written in the v12 shape, which today's type no longer describes.
    await old.put('paychecks', v12 as unknown as Awaited<ReturnType<typeof listPaychecks>>[number]);
    old.close();

    const db = await openMonarchyDb(name);
    const tree = await listCategoryTree(db, household.id);
    const names = tree.flatMap((c) => c.subcategories.map((s) => [s.key, s.name]));
    expect(names).toContainEqual(['rsu-income', 'Equity']);
    expect(names.filter(([key]) => key === 'health-savings')).toEqual([
      ['health-savings', 'Health Savings'],
    ]);
    expect(await listPaychecks(db, household.id)).toEqual([
      {
        id: 'p1',
        householdId: household.id,
        name: 'Acme',
        merchantKey: 'acme corp payroll',
        createdAt: '2026-12-01T00:00:00Z',
        checkIns: [],
        versions: [
          {
            from: '2026-11-30',
            gross: 600000,
            takeHome: 385000,
            parts: { taxes: [90000, 30000], retirement: [50000], healthSavings: [], espp: [25000] },
          },
        ],
      },
    ]);
    db.close();
  });

  it('keeps Equity’s name if you renamed it', async () => {
    const name = 'upgrade-from-v12-renamed';
    const old = await openMonarchyDb(name, MIGRATIONS.slice(0, 12));
    const household = await ensureHousehold(old);
    const equity = (await old.getAll('subcategories')).find((s) => s.key === 'rsu-income');
    if (!equity) throw new Error('no equity');
    await old.put('subcategories', { ...equity, name: 'Stock sales' });
    old.close();
    const db = await openMonarchyDb(name);
    const tree = await listCategoryTree(db, household.id);
    const found = tree.flatMap((c) => c.subcategories).find((s) => s.key === 'rsu-income');
    expect(found?.name).toBe('Stock sales');
    db.close();
  });
});

// A phone on v0.61.0 (schema v13), with transactions marked one-off the old way.
describe('upgrading from v13', () => {
  it('turns the one-off mark into the One-off tag', async () => {
    const name = 'upgrade-from-v13';
    const old = await openMonarchyDb(name, MIGRATIONS.slice(0, 13));
    const household = await ensureHousehold(old);
    const v13 = (id: string, oneOff: boolean) => ({
      id,
      householdId: household.id,
      accountId: 'a1',
      importId: 'i1',
      date: '2026-12-01',
      amount: minor(-2500),
      currency: 'USD',
      description: 'CRIB SHOP',
      merchant: 'Crib Shop',
      bankCategory: null,
      subcategoryId: null,
      categorySource: null,
      oneOff,
      note: null,
      dedupKey: `k-${id}`,
      createdAt: '2026-12-01T00:00:00Z',
    });
    // Written in the v13 shape, which today's type no longer describes.
    await old.put('transactions', v13('t1', true) as unknown as Transaction);
    await old.put('transactions', v13('t2', false) as unknown as Transaction);
    old.close();

    const db = await openMonarchyDb(name);
    const after = await listTransactions(db, household.id);
    expect(after.map((t) => [t.id, t.tagIds])).toEqual(
      expect.arrayContaining([
        ['t1', [ONE_OFF_TAG]],
        ['t2', []],
      ]),
    );
    for (const t of after) expect(t).not.toHaveProperty('oneOff');
    expect((await listTags(db, household.id)).map((t) => t.name)).toEqual(['One-off']);
    db.close();
  });
});

describe('upgrading from v14', () => {
  const v14 = (householdId: string, id: string, merchant: string, bankCategory: string) =>
    ({
      id,
      householdId,
      accountId: 'a1',
      importId: 'i1',
      date: '2026-12-01',
      amount: minor(-2500),
      currency: 'USD',
      description: merchant.toUpperCase(),
      merchant,
      bankCategory,
      subcategoryId: null,
      categorySource: null,
      tagIds: [],
      note: null,
      dedupKey: `k-${id}`,
      createdAt: '2026-12-01T00:00:00Z',
    }) satisfies Transaction;

  it('with AI off, gives uncategorized transactions the bank’s category once', async () => {
    const name = 'upgrade-from-v14-ai-off';
    const old = await openMonarchyDb(name, MIGRATIONS.slice(0, 14));
    const household = await ensureHousehold(old);
    const groceries = (await old.getAll('subcategories')).find((s) => s.key === 'groceries');
    await old.put('transactions', v14(household.id, 't1', 'Corner Market', 'Groceries'));
    await old.put('transactions', v14(household.id, 't2', 'Odds and Ends', 'Miscellaneous'));
    await old.put('transactions', {
      ...v14(household.id, 't3', 'Trail Coffee', 'Groceries'),
      subcategoryId: 'sub-coffee',
      categorySource: 'user',
    });
    old.close();

    const db = await openMonarchyDb(name);
    const filed = Object.fromEntries(
      (await listTransactions(db, household.id)).map((t) => [
        t.id,
        [t.subcategoryId, t.categorySource],
      ]),
    );
    expect(filed).toEqual({
      t1: [groceries?.id, 'bank'],
      t2: [null, null],
      t3: ['sub-coffee', 'user'],
    });
    db.close();
  });

  it('with AI on, fills only what AI was unsure of or can’t be asked about', async () => {
    const name = 'upgrade-from-v14-ai-on';
    const old = await openMonarchyDb(name, MIGRATIONS.slice(0, 14));
    const household = await ensureHousehold(old);
    const groceries = (await old.getAll('subcategories')).find((s) => s.key === 'groceries');
    await old.put('settings', { householdId: household.id, aiEnabled: true, apiKey: 'sk-ant-x' });
    await old.put('aiAnswers', {
      householdId: household.id,
      merchantKey: 'corner market',
      subcategoryId: null,
      answeredAt: '2026-12-01T00:00:00Z',
    });
    await old.put('transactions', v14(household.id, 't1', 'Corner Market', 'Groceries'));
    await old.put('transactions', v14(household.id, 't2', '4417', 'Groceries'));
    await old.put('transactions', v14(household.id, 't3', 'New Market', 'Groceries'));
    old.close();

    const db = await openMonarchyDb(name);
    const filed = Object.fromEntries(
      (await listTransactions(db, household.id)).map((t) => [t.id, t.subcategoryId]),
    );
    expect(filed).toEqual({ t1: groceries?.id, t2: groceries?.id, t3: null });
    db.close();
  });
});
