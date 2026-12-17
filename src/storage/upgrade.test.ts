import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CATEGORIES } from '../domain/defaultCategories';
import type { Transaction } from '../domain/model';
import { minor } from '../domain/money';
import { listAccounts } from './accounts';
import { openMonarchyDb } from './db';
import { ensureHousehold, listCategoryTree } from './households';
import { cleanUpMerchants } from './merchants';
import { listPaychecks } from './paychecks';
import { listRecurringAnswers } from './recurring';
import { listRules } from './rules';
import { MIGRATIONS, SCHEMA_VERSION } from './schema';
import { getSettingsSummary, listCsvLayouts, saveCsvLayout } from './settings';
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
    const row = (id: string, description: string, cents: number): Transaction => ({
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
    await old.put('transactions', row('t1', 'SQ *BLUE BOTTLE COFFEE', -450));
    await old.put('transactions', row('t2', 'AUTOMATIC PAYMENT - THANK', 120000));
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
    expect(transactions.map((t) => [t.merchant, t.subcategoryId])).toEqual(
      expect.arrayContaining([['Blue Bottle Coffee', null]]),
    );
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
