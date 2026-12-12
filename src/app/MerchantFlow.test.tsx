import 'fake-indexeddb/auto';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Rule, Transaction } from '../domain/model';
import { minor } from '../domain/money';
import { openMonarchyDb } from '../storage/db';
import { ensureHousehold, listCategoryTree } from '../storage/households';
import { App } from './App';

vi.mock('virtual:pwa-register/react', () => ({
  useRegisterSW: () => ({ needRefresh: [false, () => {}], updateServiceWorker: vi.fn() }),
}));

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
});

/** Made-up data as an older version left it: the bank's spellings, and rules written for them. */
async function olderData() {
  const db = await openMonarchyDb();
  const household = await ensureHousehold(db);
  const tree = await listCategoryTree(db, household.id);
  const sub = tree.flatMap((t) => t.subcategories)[0];
  if (!sub) throw new Error('no sub-categories');
  const rows: [string, string, string][] = [
    ['t1', 'AMZN Mktp US*AB1CD2EF3', 'Amzn Mktp US'],
    ['t2', 'AMAZON PRIME*AB1CD2EF3', 'Amazon Prime'],
    ['t3', 'WHOLE FOODS MARKET #10234', 'Whole Foods Market'],
  ];
  for (const [id, description, merchant] of rows) {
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
    await db.add('transactions', t);
  }
  for (const [id, text] of [
    ['r1', 'Amzn Mktp'],
    ['r2', 'Whole Foods Market'],
  ] as const) {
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
      subcategoryId: sub.id,
      savedAt: '2026-12-01T00:00:00Z',
    };
    await db.add('rules', rule);
  }
  db.close();
}

describe('merchant names', () => {
  it('cleans up older names, shows the bank’s text, and says what happened to rules', async () => {
    await olderData();
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: 'Transactions' }));
    await user.click(await screen.findByRole('button', { name: /^Amazon(?! Prime)/ }));
    const sheet = screen.getByRole('dialog', { name: 'Amazon' });
    expect(within(sheet).getByText('Bank text: AMZN Mktp US*AB1CD2EF3')).toBeVisible();
    await user.click(within(sheet).getByRole('button', { name: 'Close' }));

    await user.click(screen.getByRole('button', { name: 'Settings' }));
    const notice = await screen.findByRole('region', { name: 'Cleaner merchant names' });
    expect(within(notice).getByText('Merchant contains “Whole Foods”')).toBeVisible();
    // "Amazon" would also catch Amazon Prime, so that rule is left for you to check.
    expect(within(notice).getByText('Merchant contains “Amzn Mktp”')).toBeVisible();
    await user.click(within(notice).getByRole('button', { name: 'OK' }));
    await vi.waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Cleaner merchant names' })).toBeNull();
    });
  });
});
