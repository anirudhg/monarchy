import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { minor } from '../domain/money';
import type { PayVersion } from '../domain/paychecks';
import { deleteSubcategory } from './categories';
import { openMonarchyDb } from './db';
import { ensureHousehold, listCategoryTree, type Deps } from './households';
import {
  deleteCheckIn,
  deletePaycheck,
  deleteVest,
  listPaychecks,
  PaycheckChangeError,
  savePaycheck,
  saveCheckIn,
  saveVest,
} from './paychecks';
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
    clock: { now: () => new Date(Date.UTC(2026, 11, 10, 12, minute++)) },
    ids: { newId: () => `id-${String(++n)}` },
  };
}

async function setup() {
  const deps = fakeDeps();
  const db = await openMonarchyDb(`paychecks-${String(++counter)}`);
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

const version = (
  sub: (key: string) => string,
  from = '2026-01-15',
  gross = 500000,
): PayVersion => ({
  from,
  gross: minor(gross),
  lines: [
    { name: 'Federal tax', amount: minor(80000), subcategoryId: sub('taxes') },
    { name: '401k', amount: minor(30000), subcategoryId: sub('retirement') },
  ],
});

describe('paycheck templates', () => {
  it('saves a template for the household and lists it', async () => {
    const { db, household, deps, sub } = await setup();
    const saved = await savePaycheck(
      db,
      household.id,
      { id: null, name: ' Example Co ', merchantKey: 'example co payroll', version: version(sub) },
      deps,
    );
    expect(saved).toMatchObject({ householdId: household.id, name: 'Example Co' });
    expect(await listPaychecks(db, household.id)).toEqual([saved]);
    expect(await listPaychecks(db, 'other-household')).toEqual([]);
  });

  it('adds an update as a version from its date, replacing one from the same date', async () => {
    const { db, household, deps, sub } = await setup();
    const first = await savePaycheck(
      db,
      household.id,
      { id: null, name: 'Example Co', merchantKey: 'example co payroll', version: version(sub) },
      deps,
    );
    const input = { id: first.id, name: 'Example Co', merchantKey: first.merchantKey };
    await savePaycheck(
      db,
      household.id,
      { ...input, version: version(sub, '2026-11-15', 510000) },
      deps,
    );
    await savePaycheck(
      db,
      household.id,
      { ...input, version: version(sub, '2026-06-15', 505000) },
      deps,
    );
    await savePaycheck(
      db,
      household.id,
      { ...input, version: version(sub, '2026-11-15', 520000) },
      deps,
    );
    const [saved] = await listPaychecks(db, household.id);
    expect(saved?.versions.map((v) => [v.from, v.gross])).toEqual([
      ['2026-01-15', 500000],
      ['2026-06-15', 505000],
      ['2026-11-15', 520000],
    ]);
  });

  it('refuses a template without a name, or with a sub-category from elsewhere', async () => {
    const { db, household, deps, sub } = await setup();
    const base = { id: null, merchantKey: 'example co payroll', version: version(sub) };
    await expect(savePaycheck(db, household.id, { ...base, name: ' ' }, deps)).rejects.toThrow(
      PaycheckChangeError,
    );
    const stray = {
      ...version(sub),
      lines: [{ name: 'Tax', amount: minor(1), subcategoryId: 'not-ours' }],
    };
    await expect(
      savePaycheck(db, household.id, { ...base, name: 'Example Co', version: stray }, deps),
    ).rejects.toThrow('That sub-category no longer exists.');
    expect(await listPaychecks(db, household.id)).toEqual([]);
  });

  it('keeps share vests and check-ins, and deletes them', async () => {
    const { db, household, deps, sub } = await setup();
    const p = await savePaycheck(
      db,
      household.id,
      { id: null, name: 'Example Co', merchantKey: 'example co payroll', version: version(sub) },
      deps,
    );
    const lines = [{ name: 'Federal tax', amount: minor(220000), subcategoryId: sub('taxes') }];
    const vest = await saveVest(
      db,
      household.id,
      p.id,
      { id: null, date: '2026-03-01', lines },
      deps,
    );
    await saveVest(db, household.id, p.id, { ...vest, date: '2026-03-02' }, deps);
    const checkIn = await saveCheckIn(
      db,
      household.id,
      p.id,
      { id: null, date: '2026-06-30', ytd: [{ name: 'Federal tax', amount: minor(1000000) }] },
      deps,
    );
    let [saved] = await listPaychecks(db, household.id);
    expect(saved?.vests).toEqual([{ ...vest, date: '2026-03-02' }]);
    expect(saved?.checkIns).toEqual([checkIn]);

    await deleteVest(db, household.id, p.id, vest.id);
    await deleteCheckIn(db, household.id, p.id, checkIn.id);
    [saved] = await listPaychecks(db, household.id);
    expect(saved?.vests).toEqual([]);
    expect(saved?.checkIns).toEqual([]);

    await deletePaycheck(db, household.id, p.id);
    expect(await listPaychecks(db, household.id)).toEqual([]);
  });

  it('won’t change another household’s template', async () => {
    const { db, household, deps, sub } = await setup();
    const p = await savePaycheck(
      db,
      household.id,
      { id: null, name: 'Example Co', merchantKey: 'example co payroll', version: version(sub) },
      deps,
    );
    await expect(deletePaycheck(db, 'other-household', p.id)).rejects.toThrow(PaycheckChangeError);
    expect(await listPaychecks(db, household.id)).toHaveLength(1);
  });

  it('moves deductions when their sub-category is deleted', async () => {
    const { db, household, deps, sub } = await setup();
    await savePaycheck(
      db,
      household.id,
      { id: null, name: 'Example Co', merchantKey: 'example co payroll', version: version(sub) },
      deps,
    );
    await deleteSubcategory(db, household.id, sub('retirement'), sub('brokerage'));
    await deleteSubcategory(db, household.id, sub('taxes'), null);
    const [saved] = await listPaychecks(db, household.id);
    expect(saved?.versions[0]?.lines.map((l) => l.subcategoryId)).toEqual([null, sub('brokerage')]);
  });
});
