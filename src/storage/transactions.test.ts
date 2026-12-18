import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import type { Transaction } from '../domain/model';
import { minor } from '../domain/money';
import { openMonarchyDb } from './db';
import type { MonarchyDb } from './schema';
import { getTransaction } from './transactions';

let counter = 0;
const opened: MonarchyDb[] = [];

afterEach(() => {
  for (const db of opened.splice(0)) db.close();
});

function transaction(id: string, householdId: string): Transaction {
  return {
    id,
    householdId,
    accountId: 'a1',
    importId: 'i1',
    date: '2026-12-01',
    amount: minor(-2500),
    currency: 'USD',
    description: 'CORNER SHOP',
    merchant: 'Corner Shop',
    bankCategory: null,
    subcategoryId: null,
    categorySource: null,
    tagIds: [],
    note: null,
    dedupKey: id,
    createdAt: '2026-12-01T00:00:00Z',
  };
}

describe('getTransaction', () => {
  it('reads one of the household’s transactions, and nothing of another household’s', async () => {
    const db = await openMonarchyDb(`transactions-${String(++counter)}`);
    opened.push(db);
    await db.put('transactions', transaction('t1', 'h1'));
    await db.put('transactions', transaction('t2', 'h2'));

    expect(await getTransaction(db, 'h1', 't1')).toMatchObject({
      id: 't1',
      merchant: 'Corner Shop',
    });
    expect(await getTransaction(db, 'h1', 't2')).toBeUndefined();
    expect(await getTransaction(db, 'h1', 'missing')).toBeUndefined();
  });
});
