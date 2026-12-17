import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { minor } from '../domain/money';
import { noParts, type PayVersion } from '../domain/paychecks';
import { openMonarchyDb } from './db';
import { ensureHousehold, type Deps } from './households';
import {
  deleteCheckIn,
  deletePaycheck,
  listPaychecks,
  PaycheckChangeError,
  savePaycheck,
  saveCheckIn,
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
  return { db, household, deps };
}

const version = (from = '2026-01-15', gross = 500000, takeHome = 350000): PayVersion => ({
  from,
  gross: minor(gross),
  takeHome: minor(takeHome),
  parts: { ...noParts(), taxes: [minor(80000), minor(20000)], retirement: [minor(30000)] },
});

const NEW = { id: null, name: 'Example Co', merchantKey: 'example co payroll' };

describe('paycheck templates', () => {
  it('saves a template for the household and lists it', async () => {
    const { db, household, deps } = await setup();
    const saved = await savePaycheck(
      db,
      household.id,
      { id: null, name: ' Example Co ', merchantKey: 'example co payroll', version: version() },
      deps,
    );
    expect(saved).toMatchObject({ householdId: household.id, name: 'Example Co' });
    expect(await listPaychecks(db, household.id)).toEqual([saved]);
    expect(await listPaychecks(db, 'other-household')).toEqual([]);
  });

  it('adds an update as a version from its date, replacing one from the same date', async () => {
    const { db, household, deps } = await setup();
    const first = await savePaycheck(
      db,
      household.id,
      { id: null, name: 'Example Co', merchantKey: 'example co payroll', version: version() },
      deps,
    );
    const input = { id: first.id, name: 'Example Co', merchantKey: first.merchantKey };
    await savePaycheck(
      db,
      household.id,
      { ...input, version: version('2026-11-15', 510000) },
      deps,
    );
    await savePaycheck(
      db,
      household.id,
      { ...input, version: version('2026-06-15', 505000) },
      deps,
    );
    await savePaycheck(
      db,
      household.id,
      { ...input, version: version('2026-11-15', 520000) },
      deps,
    );
    const [saved] = await listPaychecks(db, household.id);
    expect(saved?.versions.map((v) => [v.from, v.gross])).toEqual([
      ['2026-01-15', 500000],
      ['2026-06-15', 505000],
      ['2026-11-15', 520000],
    ]);
  });

  it('refuses a template without a name, or that doesn’t add up', async () => {
    const { db, household, deps } = await setup();
    const save = (name: string, v: PayVersion) =>
      savePaycheck(db, household.id, { ...NEW, name, version: v }, deps);
    await expect(save(' ', version())).rejects.toThrow(PaycheckChangeError);
    await expect(save('Example Co', version('2026-01-15', 0, 0))).rejects.toThrow(
      'Gross pay has to be more than $0.',
    );
    await expect(save('Example Co', version('2026-01-15', 500000, 0))).rejects.toThrow(
      'Take home has to be more than $0.',
    );
    // 1,300 out of 1,500 leaves 200, less than the 1,300 of totals.
    await expect(save('Example Co', version('2026-01-15', 150000, 130000))).rejects.toThrow(
      'These add up to more than gross pay.',
    );
    expect(await listPaychecks(db, household.id)).toEqual([]);
  });

  it('keeps check-ins, replaces one by id and deletes them', async () => {
    const { db, household, deps } = await setup();
    const p = await savePaycheck(db, household.id, { ...NEW, version: version() }, deps);
    const checkIn = await saveCheckIn(
      db,
      household.id,
      p.id,
      {
        id: null,
        date: '2026-06-30',
        ytd: { taxes: minor(1000000) },
        restrictive: minor(2000000),
        offset: minor(1200000),
      },
      deps,
    );
    await saveCheckIn(db, household.id, p.id, { ...checkIn, offset: minor(1300000) }, deps);
    let [saved] = await listPaychecks(db, household.id);
    expect(saved?.checkIns).toEqual([{ ...checkIn, offset: 1300000 }]);

    await deleteCheckIn(db, household.id, p.id, checkIn.id);
    [saved] = await listPaychecks(db, household.id);
    expect(saved?.checkIns).toEqual([]);

    await deletePaycheck(db, household.id, p.id);
    expect(await listPaychecks(db, household.id)).toEqual([]);
  });

  it('won’t change another household’s template', async () => {
    const { db, household, deps } = await setup();
    const p = await savePaycheck(
      db,
      household.id,
      { id: null, name: 'Example Co', merchantKey: 'example co payroll', version: version() },
      deps,
    );
    await expect(deletePaycheck(db, 'other-household', p.id)).rejects.toThrow(PaycheckChangeError);
    expect(await listPaychecks(db, household.id)).toHaveLength(1);
  });
});
