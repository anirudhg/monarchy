import 'fake-indexeddb/auto';
import { openDB } from 'idb';
import { afterEach, describe, expect, it } from 'vitest';
import type { Rule } from '../domain/model';
import { minor } from '../domain/money';
import type { StatementRow } from '../import/formats';
import { keyRows, planImport } from '../import/plan';
import {
  AccountChangeError,
  accountContents,
  createAccount,
  listAccounts,
  newAccount,
  removeAccount,
  renameAccount,
} from './accounts';
import { listCsvLayouts, saveCsvLayout } from './settings';
import { openMonarchyDb } from './db';
import { ensureHousehold, listCategoryTree, type Deps } from './households';
import { MIGRATIONS, SCHEMA_VERSION, type MonarchyDb, type MonarchySchema } from './schema';
import {
  commitImport,
  commitImports,
  importCoverage,
  listImports,
  listTransactions,
  transactionsNear,
  type ImportCommit,
} from './transactions';

let counter = 0;
const opened: MonarchyDb[] = [];

function fakeDeps(): Deps {
  let n = 0;
  return {
    clock: { now: () => new Date('2026-12-09T12:00:00Z') },
    ids: { newId: () => `id-${String(++n)}` },
  };
}

async function setup() {
  const deps = fakeDeps();
  const db = await openMonarchyDb(`imports-${String(++counter)}`);
  opened.push(db);
  const household = await ensureHousehold(db, deps);
  const account = await createAccount(
    db,
    {
      householdId: household.id,
      name: 'Chase card ••1234',
      institution: 'chase',
      kind: 'credit_card',
      last4: '1234',
      currency: 'USD',
    },
    deps,
  );
  return { db, household, account, deps };
}

function row(date: string, amount: number, description: string, extra: Partial<StatementRow> = {}) {
  return {
    line: 2,
    date,
    amount: minor(amount),
    description,
    bankCategory: null,
    bankType: null,
    ...extra,
  } satisfies StatementRow;
}

function commitFor(
  base: { householdId: string; accountId: string },
  rows: ReturnType<typeof keyRows>,
): ImportCommit {
  return {
    ...base,
    source: 'chase-card',
    fileName: 'Chase1234_Activity.CSV',
    currency: 'USD',
    coversFrom: '2026-11-01',
    coversTo: '2026-11-30',
    rowCount: rows.length,
    rows,
    skippedCount: 0,
    rules: [],
  };
}

afterEach(() => {
  for (const db of opened.splice(0)) db.close();
});

describe('migrations', () => {
  it('upgrades a v1 database to the current version without losing data', async () => {
    const name = `migrate-${String(++counter)}`;
    const v1 = await openDB<MonarchySchema>(name, 1, {
      upgrade(db, _old, _new, tx) {
        void MIGRATIONS[0]?.(db, tx);
      },
    });
    await v1.put('households', {
      id: 'h1',
      name: 'Our household',
      currency: 'USD',
      createdAt: '2026-12-08T00:00:00Z',
    });
    v1.close();

    const db = await openMonarchyDb(name);
    opened.push(db);
    expect(db.version).toBe(SCHEMA_VERSION);
    expect(await db.get('households', 'h1')).toMatchObject({ name: 'Our household' });
    const indexes = [...db.transaction('transactions').store.indexNames];
    expect(indexes).toContain('accountId_date');
    expect(indexes).toContain('accountId_dedupKey');
    expect(indexes).not.toContain('householdId_dedupKey');
  });
});

describe('accounts', () => {
  it('creates and lists accounts per household', async () => {
    const { db, household, account } = await setup();
    expect(await listAccounts(db, household.id)).toEqual([account]);
    expect(await listAccounts(db, 'other')).toEqual([]);
  });
});

describe('renameAccount', () => {
  it('renames it, refusing an empty name or one another account has', async () => {
    const { db, household, account, deps } = await setup();
    await createAccount(
      db,
      {
        householdId: household.id,
        name: 'Amex card',
        institution: 'amex',
        kind: 'credit_card',
        last4: null,
        currency: 'USD',
      },
      deps,
    );
    await renameAccount(db, household.id, account.id, '  Sapphire  ');
    expect((await listAccounts(db, household.id)).map((a) => a.name)).toEqual([
      'Sapphire',
      'Amex card',
    ]);
    await expect(renameAccount(db, household.id, account.id, ' ')).rejects.toThrow(
      AccountChangeError,
    );
    await expect(renameAccount(db, household.id, account.id, 'amex CARD')).rejects.toThrow(
      'There’s already an account called Amex card.',
    );
    await expect(renameAccount(db, 'someone-else', account.id, 'X')).rejects.toThrow();
  });

  it('keeps another bank’s columns pointing at the account', async () => {
    const { db, household, deps } = await setup();
    const union = await createAccount(
      db,
      {
        householdId: household.id,
        name: 'Credit union',
        institution: 'other',
        kind: 'checking',
        last4: null,
        currency: 'USD',
      },
      deps,
    );
    await saveCsvLayout(db, household.id, {
      key: 'columns:3',
      hasHeader: false,
      date: 0,
      description: 1,
      amount: { kind: 'one', column: 2, moneyOut: 'negative' },
      name: 'credit union',
    });
    await renameAccount(db, household.id, union.id, 'Local CU');
    expect((await listCsvLayouts(db, household.id)).map((l) => l.name)).toEqual(['Local CU']);
  });
});

describe('removeAccount', () => {
  it('removes the account with its transactions and imports, and nothing else', async () => {
    const { db, household, account, deps } = await setup();
    const other = await createAccount(
      db,
      {
        householdId: household.id,
        name: 'Amex card',
        institution: 'amex',
        kind: 'credit_card',
        last4: null,
        currency: 'USD',
      },
      deps,
    );
    const rows = keyRows([row('2026-11-03', -625, 'COFFEE'), row('2026-11-04', -900, 'LUNCH')]);
    await commitImport(
      db,
      commitFor({ householdId: household.id, accountId: account.id }, rows),
      deps,
    );
    await commitImport(
      db,
      commitFor(
        { householdId: household.id, accountId: other.id },
        keyRows([row('2026-11-05', -100, 'TEA')]),
      ),
      deps,
    );

    expect(await accountContents(db, household.id, account.id)).toEqual({
      transactions: 2,
      imports: 1,
    });
    // Another household's id can't remove it.
    await expect(removeAccount(db, 'someone-else', account.id)).rejects.toThrow();

    await removeAccount(db, household.id, account.id);
    expect((await listAccounts(db, household.id)).map((a) => a.name)).toEqual(['Amex card']);
    expect((await listTransactions(db, household.id)).map((t) => t.description)).toEqual(['TEA']);
    expect((await listImports(db, household.id)).map((i) => i.accountId)).toEqual([other.id]);
    expect((await listCategoryTree(db, household.id)).length).toBeGreaterThan(0);
  });
});

describe('commitImport', () => {
  it('stores transactions and the import record together', async () => {
    const { db, household, account, deps } = await setup();
    const rows = keyRows([
      row('2026-11-03', -625, 'SQ *BLUE BOTTLE COFFEE', { bankCategory: 'Food & Drink' }),
      row('2026-11-28', 125000, 'AUTOMATIC PAYMENT - THANK'),
      row('2026-11-29', -50000, 'Online Transfer to SAV'),
    ]);
    const result = await commitImport(
      db,
      commitFor({ householdId: household.id, accountId: account.id }, rows),
      deps,
    );

    expect(result.added).toBe(3);
    const stored = await listTransactions(db, household.id);
    expect(stored.map((t) => t.date)).toEqual(['2026-11-29', '2026-11-28', '2026-11-03']);
    expect(stored[2]).toMatchObject({
      merchant: 'Blue Bottle Coffee',
      bankCategory: 'Food & Drink',
      // AI is off, so the bank's category files it.
      categorySource: 'bank',
      importId: result.importRecord.id,
      householdId: household.id,
    });

    const imports = await listImports(db, household.id);
    expect(imports).toEqual([result.importRecord]);
    expect(result.importRecord).toMatchObject({
      addedCount: 3,
      duplicateCount: 0,
      source: 'chase-card',
    });
  });

  it('files new transactions with the newest matching rule', async () => {
    const { db, household, account, deps } = await setup();
    const rule = (id: string, text: string, subcategoryId: string, savedAt: string): Rule => ({
      id,
      householdId: household.id,
      field: 'description',
      match: 'startsWith',
      text,
      minAmount: null,
      maxAmount: null,
      fromDate: null,
      toDate: null,
      subcategoryId,
      savedAt,
    });
    const rows = keyRows([
      row('2026-11-28', 125000, 'Payment Thank You - Web'),
      row('2026-11-03', -625, 'SQ *BLUE BOTTLE COFFEE'),
    ]);
    await commitImport(
      db,
      {
        ...commitFor({ householdId: household.id, accountId: account.id }, rows),
        rules: [
          rule('old', 'payment', 'sub-old', '2026-12-01T00:00:00Z'),
          rule('new', 'payment thank you', 'sub-transfer', '2026-12-05T00:00:00Z'),
        ],
      },
      deps,
    );

    const [coffee, payment] = await listTransactions(db, household.id).then((ts) =>
      [...ts].sort((a, b) => a.date.localeCompare(b.date)),
    );
    expect(payment).toMatchObject({ subcategoryId: 'sub-transfer', categorySource: 'rule' });
    expect(coffee).toMatchObject({ subcategoryId: null, categorySource: null });
  });

  it('names new transactions as a rule that renames says', async () => {
    const { db, household, account, deps } = await setup();
    const rows = keyRows([row('2026-11-03', -625, 'SQ *BLUE BOTTLE COFFEE')]);
    await commitImport(
      db,
      {
        ...commitFor({ householdId: household.id, accountId: account.id }, rows),
        rules: [
          {
            id: 'r1',
            householdId: household.id,
            field: 'description',
            match: 'contains',
            text: 'blue bottle',
            minAmount: null,
            maxAmount: null,
            fromDate: null,
            toDate: null,
            subcategoryId: 'sub-coffee',
            rename: 'Morning coffee',
            savedAt: '2026-12-01T00:00:00Z',
          },
        ],
      },
      deps,
    );
    expect((await listTransactions(db, household.id))[0]).toMatchObject({
      merchant: 'Morning coffee',
      subcategoryId: 'sub-coffee',
    });
  });

  it('tags new transactions with every matching rule’s tags', async () => {
    const { db, household, account, deps } = await setup();
    const rows = keyRows([row('2026-11-03', -625, 'SQ *BLUE BOTTLE COFFEE')]);
    const base = {
      householdId: household.id,
      field: 'description',
      match: 'contains',
      minAmount: null,
      maxAmount: null,
      fromDate: null,
      toDate: null,
      savedAt: '2026-12-01T00:00:00Z',
    } as const;
    await commitImport(
      db,
      {
        ...commitFor({ householdId: household.id, accountId: account.id }, rows),
        rules: [
          {
            ...base,
            id: 'r1',
            text: 'blue',
            subcategoryId: 'sub-coffee',
            tagIds: ['treats'],
            // The newest rule's tags come first.
            savedAt: '2026-12-02T00:00:00Z',
          },
          { ...base, id: 'r2', text: 'bottle', subcategoryId: null, tagIds: ['kids', 'treats'] },
        ],
      },
      deps,
    );
    expect((await listTransactions(db, household.id))[0]).toMatchObject({
      subcategoryId: 'sub-coffee',
      tagIds: ['treats', 'kids'],
    });
  });

  it('with AI off, files the rest by the bank’s category, after rules', async () => {
    const { db, household, account, deps } = await setup();
    const groceries = (await listCategoryTree(db, household.id))
      .flatMap((t) => t.subcategories)
      .find((s) => s.key === 'groceries');
    const rows = keyRows([
      row('2026-11-01', -2000, 'CORNER MARKET', { bankCategory: 'Groceries' }),
      row('2026-11-02', -3000, 'TRAIL COFFEE', { bankCategory: 'Food & Drink' }),
      row('2026-11-03', -4000, 'ODDS AND ENDS', { bankCategory: 'Miscellaneous' }),
    ]);
    const rule: Rule = {
      id: 'r1',
      householdId: household.id,
      field: 'merchant',
      match: 'contains',
      text: 'trail coffee',
      minAmount: null,
      maxAmount: null,
      fromDate: null,
      toDate: null,
      subcategoryId: 'sub-coffee',
      savedAt: '2026-12-01T00:00:00Z',
    };
    await commitImport(
      db,
      { ...commitFor({ householdId: household.id, accountId: account.id }, rows), rules: [rule] },
      deps,
    );

    const filed = Object.fromEntries(
      (await listTransactions(db, household.id)).map((t) => [
        t.merchant,
        [t.subcategoryId, t.categorySource],
      ]),
    );
    expect(filed).toEqual({
      'Corner Market': [groceries?.id, 'bank'],
      'Trail Coffee': ['sub-coffee', 'rule'],
      'Odds and Ends': [null, null],
    });
  });

  it('with AI on, leaves the bank’s category for AI', async () => {
    const { db, household, account, deps } = await setup();
    await db.put('settings', { householdId: household.id, aiEnabled: true, apiKey: 'sk-ant-x' });
    const rows = keyRows([
      row('2026-11-01', -2000, 'CORNER MARKET', { bankCategory: 'Groceries' }),
    ]);
    await commitImport(
      db,
      commitFor({ householdId: household.id, accountId: account.id }, rows),
      deps,
    );
    expect((await listTransactions(db, household.id))[0]).toMatchObject({
      subcategoryId: null,
      categorySource: null,
    });
  });

  it('with AI on, the bank’s category fills what AI won’t: it was unsure, or the name can’t be sent', async () => {
    const { db, household, account, deps } = await setup();
    await db.put('settings', { householdId: household.id, aiEnabled: true, apiKey: 'sk-ant-x' });
    await db.put('aiAnswers', {
      householdId: household.id,
      merchantKey: 'corner market',
      subcategoryId: null,
      answeredAt: '2026-11-01T00:00:00Z',
    });
    const groceries = (await listCategoryTree(db, household.id))
      .flatMap((t) => t.subcategories)
      .find((s) => s.key === 'groceries');
    const rows = keyRows([
      row('2026-11-01', -2000, 'CORNER MARKET', { bankCategory: 'Groceries' }),
      row('2026-11-02', -3000, '4417 0093', { bankCategory: 'Groceries' }),
      row('2026-11-03', -4000, 'NEW MARKET', { bankCategory: 'Groceries' }),
    ]);
    await commitImport(
      db,
      commitFor({ householdId: household.id, accountId: account.id }, rows),
      deps,
    );
    const filed = Object.fromEntries(
      (await listTransactions(db, household.id)).map((t) => [
        t.merchant,
        [t.subcategoryId, t.categorySource],
      ]),
    );
    expect(filed).toEqual({
      'Corner Market': [groceries?.id, 'bank'],
      '4417': [groceries?.id, 'bank'],
      // Not asked yet: AI decides first.
      'New Market': [null, null],
    });
  });

  it('never stores the same dedup key twice, even if asked to', async () => {
    const { db, household, account, deps } = await setup();
    const rows = keyRows([row('2026-11-03', -625, 'COFFEE')]);
    const base = { householdId: household.id, accountId: account.id };
    await commitImport(db, commitFor(base, rows), deps);
    const second = await commitImport(db, commitFor(base, rows), deps);
    expect(second.added).toBe(0);
    expect(second.alreadyStored).toBe(1);
    expect(second.importRecord.duplicateCount).toBe(1);
    expect(await listTransactions(db, household.id)).toHaveLength(1);
  });

  it('scopes dedup keys to the account: the same row in two accounts is stored twice', async () => {
    const { db, household, account, deps } = await setup();
    const other = await createAccount(
      db,
      {
        householdId: household.id,
        name: 'Chase checking',
        institution: 'chase',
        kind: 'checking',
        last4: null,
        currency: 'USD',
      },
      deps,
    );
    const rows = keyRows([row('2026-11-03', -500, 'TRANSFER')]);
    await commitImport(
      db,
      commitFor({ householdId: household.id, accountId: account.id }, rows),
      deps,
    );
    const second = await commitImport(
      db,
      commitFor({ householdId: household.id, accountId: other.id }, rows),
      deps,
    );
    expect(second.added).toBe(1);
    expect(await listTransactions(db, household.id)).toHaveLength(2);
  });

  it('round-trips with the planner: importing an overlapping file adds only new rows', async () => {
    const { db, household, account, deps } = await setup();
    const base = { householdId: household.id, accountId: account.id };
    const november = [row('2026-11-01', -500, 'COFFEE'), row('2026-11-15', -8410, 'GROCERIES')];
    const first = planImport(
      account.id,
      { rows: november, firstDate: '2026-11-01', lastDate: '2026-11-15' },
      [],
    );
    await commitImport(db, commitFor(base, first.added), deps);

    const overlap = [row('2026-11-15', -8410, 'GROCERIES'), row('2026-12-02', -1549, 'NETFLIX')];
    const existing = await transactionsNear(
      db,
      household.id,
      account.id,
      '2026-11-15',
      '2026-12-02',
    );
    const second = planImport(
      account.id,
      { rows: overlap, firstDate: '2026-11-15', lastDate: '2026-12-02' },
      existing,
    );
    expect(second.duplicates).toHaveLength(1);
    expect(second.added.map((r) => r.description)).toEqual(['NETFLIX']);
  });
});

describe('transactionsNear', () => {
  it('returns only this account’s transactions within 3 days of the range', async () => {
    const { db, household, account, deps } = await setup();
    const rows = keyRows([
      row('2026-10-28', -1, 'too early'),
      row('2026-10-29', -1, 'edge early'),
      row('2026-11-15', -1, 'inside'),
      row('2026-12-03', -1, 'edge late'),
      row('2026-12-04', -1, 'too late'),
    ]);
    await commitImport(
      db,
      commitFor({ householdId: household.id, accountId: account.id }, rows),
      deps,
    );
    const near = await transactionsNear(db, household.id, account.id, '2026-11-01', '2026-11-30');
    expect(near.map((t) => t.description)).toEqual(['edge early', 'inside', 'edge late']);
    expect(
      await transactionsNear(db, household.id, 'other-account', '2026-11-01', '2026-11-30'),
    ).toEqual([]);
    // Another household's view of this account finds nothing (audit F7).
    expect(
      await transactionsNear(db, 'other-household', account.id, '2026-11-01', '2026-11-30'),
    ).toEqual([]);
  });
});

describe('commitImports (audit F7, F8)', () => {
  it('refuses to import into another household’s account, and saves nothing', async () => {
    const { db, account, deps } = await setup();
    const rows = keyRows([row('2026-11-15', -1, 'x')]);
    await expect(
      commitImports(
        db,
        [],
        [commitFor({ householdId: 'other-household', accountId: account.id }, rows)],
        deps,
      ),
    ).rejects.toThrow();
    expect(await listTransactions(db, 'other-household')).toEqual([]);
  });

  it('saves new accounts and every file together, or nothing when one fails', async () => {
    const { db, household, account, deps } = await setup();
    const fresh = newAccount(
      {
        householdId: household.id,
        name: 'Wells Fargo',
        institution: 'wells-fargo',
        kind: 'checking',
        last4: null,
        currency: 'USD',
      },
      deps,
    );
    const good = commitFor(
      { householdId: household.id, accountId: fresh.id },
      keyRows([row('2026-11-15', -1, 'good')]),
    );
    const bad = commitFor(
      { householdId: household.id, accountId: 'missing-account' },
      keyRows([row('2026-11-16', -1, 'bad')]),
    );
    await expect(commitImports(db, [fresh], [good, bad], deps)).rejects.toThrow();
    expect(await listAccounts(db, household.id)).toEqual([account]);
    expect(await listTransactions(db, household.id)).toEqual([]);
    expect(await listImports(db, household.id)).toEqual([]);

    const results = await commitImports(db, [fresh], [good], deps);
    expect(results.map((r) => r.added)).toEqual([1]);
    expect((await listAccounts(db, household.id)).map((a) => a.name)).toEqual([
      'Chase card ••1234',
      'Wells Fargo',
    ]);
  });
});

describe('importCoverage', () => {
  it('uses the wider of the file name range and the transactions’ range', () => {
    expect(
      importCoverage('2026-11-03', '2026-11-28', { from: '2026-11-01', to: '2026-11-30' }),
    ).toEqual({
      coversFrom: '2026-11-01',
      coversTo: '2026-11-30',
    });
    expect(importCoverage('2026-11-03', '2026-11-28', { from: null, to: null })).toEqual({
      coversFrom: '2026-11-03',
      coversTo: '2026-11-28',
    });
    expect(importCoverage(null, null, { from: null, to: null })).toBeNull();
  });
});
