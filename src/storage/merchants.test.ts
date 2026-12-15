import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Rule, Transaction } from '../domain/model';
import { minor } from '../domain/money';
import { MERCHANT_CLEANUP_VERSION } from '../import/merchant';
import { openMonarchyDb } from './db';
import { ensureHousehold, type Deps } from './households';
import { cleanUpMerchants } from './merchants';
import type { MonarchyDb } from './schema';
import { dismissCleanupRules, getSettingsSummary } from './settings';
import { listTransactions } from './transactions';

const opened: MonarchyDb[] = [];

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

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

// Made-up transactions, stored with the names an older version gave them.
async function setup() {
  const db = await openMonarchyDb('merchants');
  opened.push(db);
  const household = await ensureHousehold(db, deps);
  const add = (id: string, description: string, merchant: string) => {
    const t: Transaction = {
      id,
      householdId: household.id,
      accountId: 'a1',
      importId: 'i1',
      date: '2026-12-01',
      amount: minor(-2500),
      currency: 'USD',
      description,
      merchant,
      bankCategory: null,
      subcategoryId: null,
      categorySource: null,
      oneOff: false,
      note: null,
      dedupKey: `${id}|key`,
      createdAt: '2026-12-01T00:00:00Z',
    };
    return db.add('transactions', t);
  };
  const addRule = async (id: string, text: string) => {
    const rule: Rule = {
      id,
      householdId: household.id,
      field: 'merchant',
      match: 'contains',
      text,
      minAmount: null,
      maxAmount: null,
      fromDate: null,
      toDate: null,
      subcategoryId: 'sub-1',
      savedAt: '2026-12-01T00:00:00Z',
    };
    await db.add('rules', rule);
    return rule;
  };
  const merchants = async () =>
    Object.fromEntries(
      (await listTransactions(db, household.id)).map((t) => [t.id, t.merchant] as const),
    );
  return { db, household, add, addRule, merchants };
}

describe('cleanUpMerchants', () => {
  it('cleans up stored names once, updates rules it safely can, and lists the rest', async () => {
    const { db, household, add, addRule, merchants } = await setup();
    await add('t1', 'AMZN Mktp US*AB1CD2EF3', 'Amzn Mktp US');
    await add('t2', 'AMAZON PRIME*AB1CD2EF3', 'Amazon Prime');
    await add('t3', 'WHOLE FOODS MARKET #10234', 'Whole Foods Market');
    await add('t4', 'Zelle payment to Jane Doe 12345678', 'Zelle Payment to Jane Doe');
    const amazon = await addRule('r1', 'Amzn Mktp');
    const wholeFoods = await addRule('r2', 'Whole Foods Market');
    await db.put('aiAnswers', {
      householdId: household.id,
      merchantKey: 'amzn mktp us',
      subcategoryId: 'sub-9',
      answeredAt: '2026-12-01T00:00:00Z',
    });
    await db.put('recurringAnswers', {
      householdId: household.id,
      merchantKey: 'whole foods market',
      recurring: false,
      answeredAt: '2026-12-01T00:00:00Z',
    });
    await db.put('recurringAnswers', {
      householdId: household.id,
      merchantKey: 'amzn mktp us#1499',
      recurring: true,
      answeredAt: '2026-12-01T00:00:00Z',
    });

    await cleanUpMerchants(db, household.id);

    expect(await merchants()).toEqual({
      t1: 'Amazon',
      t2: 'Amazon Prime',
      t3: 'Whole Foods',
      t4: 'Zelle Payment to Jane Doe',
    });
    // AI's answer follows the new name, so the merchant isn't asked again.
    expect(await db.get('aiAnswers', [household.id, 'amazon'])).toMatchObject({
      subcategoryId: 'sub-9',
    });
    // So does whether it's recurring.
    expect(await db.get('recurringAnswers', [household.id, 'whole foods'])).toMatchObject({
      recurring: false,
    });
    expect(await db.get('recurringAnswers', [household.id, 'amazon#1499'])).toMatchObject({
      recurring: true,
    });
    // "Whole Foods" matches the same transaction; "Amazon" would also match Amazon Prime.
    const updated = { ...wholeFoods, text: 'Whole Foods' };
    expect(await db.get('rules', 'r2')).toEqual(updated);
    expect(await db.get('rules', 'r1')).toEqual(amazon);
    expect((await getSettingsSummary(db, household.id)).cleanupRules).toEqual({
      updated: [updated],
      check: [amazon],
    });
    expect((await db.get('settings', household.id))?.merchantCleanup).toBe(
      MERCHANT_CLEANUP_VERSION,
    );

    // Done once per version.
    const t1 = await db.get('transactions', 't1');
    if (!t1) throw new Error('t1 is gone');
    await db.put('transactions', { ...t1, merchant: 'Amzn Mktp US' });
    await cleanUpMerchants(db, household.id);
    expect((await merchants())['t1']).toBe('Amzn Mktp US');

    await dismissCleanupRules(db, household.id);
    expect((await getSettingsSummary(db, household.id)).cleanupRules).toEqual({
      updated: [],
      check: [],
    });
  });

  it('keeps names your rules gave', async () => {
    const { db, household, add } = await setup();
    await add('t1', 'UBER *TRIP HELP.UBER.COM', 'Uber Pool');
    await db.put('rules', {
      id: 'r1',
      householdId: household.id,
      field: 'merchant',
      match: 'contains',
      text: 'uber',
      minAmount: minor(2500),
      maxAmount: minor(2500),
      fromDate: null,
      toDate: null,
      subcategoryId: 'sub-1',
      rename: 'Commute',
      savedAt: '2026-12-01T00:00:00Z',
    });
    await cleanUpMerchants(db, household.id);
    expect((await listTransactions(db, household.id))[0]?.merchant).toBe('Commute');
  });

  it('doesn’t list a rule you deleted since', async () => {
    const { db, household, add, addRule } = await setup();
    await add('t1', 'AMZN Mktp US*AB1CD2EF3', 'Amzn Mktp US');
    await add('t2', 'AMAZON PRIME*AB1CD2EF3', 'Amazon Prime');
    await addRule('r1', 'amzn mktp');
    await cleanUpMerchants(db, household.id);
    await db.delete('rules', 'r1');
    expect((await getSettingsSummary(db, household.id)).cleanupRules.check).toEqual([]);
  });
});
