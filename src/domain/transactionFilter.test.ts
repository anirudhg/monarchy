import { describe, expect, it } from 'vitest';
import { minor } from './money';
import {
  applyFilter,
  datePreset,
  sameFilter,
  withoutTags,
  filterCount,
  isFiltered,
  NO_FILTER,
  searchTransactions,
  sortTransactions,
  totalOf,
  type FilterTarget,
} from './transactionFilter';

const tx = (
  id: string,
  date: string,
  amount: number,
  subcategoryId: string | null,
  accountId = 'card',
  tagIds: string[] = [],
) => ({ id, date, amount: minor(amount), subcategoryId, accountId, tagIds }) satisfies FilterTarget;

// Newest first, as storage lists them.
const list = [
  tx('t1', '2026-12-10', -2500, 'groceries'),
  tx('t2', '2026-12-01', 120000, 'paychecks', 'checking'),
  tx('t3', '2026-11-20', -900, null),
  tx('t4', '2026-11-20', -50000, 'travel', 'card', ['kids', 'one-off']),
  tx('t5', '2026-10-31', 2500, 'groceries', 'card', ['kids']),
];
const ids = (ts: readonly { id: string }[]) => ts.map((t) => t.id);

describe('applyFilter', () => {
  it('keeps everything with no filter', () => {
    expect(isFiltered(NO_FILTER)).toBe(false);
    expect(ids(applyFilter(list, NO_FILTER))).toEqual(['t1', 't2', 't3', 't4', 't5']);
  });

  it('keeps the chosen sub-categories, with null for uncategorized', () => {
    const filter = { ...NO_FILTER, subcategories: ['groceries', null] };
    expect(isFiltered(filter)).toBe(true);
    expect(ids(applyFilter(list, filter))).toEqual(['t1', 't3', 't5']);
  });

  it('keeps nothing when no category is chosen', () => {
    expect(applyFilter(list, { ...NO_FILTER, subcategories: [] })).toEqual([]);
  });

  it('keeps the chosen accounts', () => {
    const filter = { ...NO_FILTER, accounts: ['checking'] };
    expect(isFiltered(filter)).toBe(true);
    expect(ids(applyFilter(list, filter))).toEqual(['t2']);
    expect(applyFilter(list, { ...NO_FILTER, accounts: [] })).toEqual([]);
  });

  it('keeps dates in the range, inclusive, and either end can be open', () => {
    expect(ids(applyFilter(list, { ...NO_FILTER, from: '2026-11-20', to: '2026-12-01' }))).toEqual([
      't2',
      't3',
      't4',
    ]);
    expect(ids(applyFilter(list, { ...NO_FILTER, from: '2026-12-01' }))).toEqual(['t1', 't2']);
    expect(ids(applyFilter(list, { ...NO_FILTER, to: '2026-10-31' }))).toEqual(['t5']);
  });

  it('combines categories and dates', () => {
    const filter = { ...NO_FILTER, subcategories: ['groceries'], from: '2026-11-01' };
    expect(ids(applyFilter(list, filter))).toEqual(['t1']);
  });

  it('keeps only transactions with any of the chosen tags', () => {
    const filter = { ...NO_FILTER, onlyTags: ['kids'] };
    expect(isFiltered(filter)).toBe(true);
    expect(ids(applyFilter(list, filter))).toEqual(['t4', 't5']);
    expect(ids(applyFilter(list, { ...NO_FILTER, onlyTags: ['one-off', 'kids'] }))).toEqual([
      't4',
      't5',
    ]);
  });

  it('leaves out transactions with any of the chosen tags', () => {
    const filter = { ...NO_FILTER, leaveOutTags: ['one-off'] };
    expect(isFiltered(filter)).toBe(true);
    expect(ids(applyFilter(list, filter))).toEqual(['t1', 't2', 't3', 't5']);
  });

  it('combines only with and leave out: kids, without the one-offs', () => {
    const filter = { ...NO_FILTER, onlyTags: ['kids'], leaveOutTags: ['one-off'] };
    expect(ids(applyFilter(list, filter))).toEqual(['t5']);
  });
});

describe('filterCount', () => {
  // Two categories: s1 and s2 in one, s3 in the other; and three accounts.
  const options = { categories: [['s1', 's2'], ['s3']], accounts: 3 };

  it('counts each tag, and dates once', () => {
    expect(filterCount(NO_FILTER, options)).toBe(0);
    expect(filterCount({ ...NO_FILTER, leaveOutTags: ['t1', 't2'] }, options)).toBe(2);
    expect(filterCount({ ...NO_FILTER, onlyTags: ['t1'], leaveOutTags: ['t2'] }, options)).toBe(2);
    // A start and an end are one date range.
    expect(filterCount({ ...NO_FILTER, from: '2026-01-01', to: '2026-01-31' }, options)).toBe(1);
    expect(filterCount({ ...NO_FILTER, to: '2026-01-31' }, options)).toBe(1);
  });

  it('counts accounts ticked, or left out where that’s fewer', () => {
    expect(filterCount({ ...NO_FILTER, accounts: ['a1'] }, options)).toBe(1);
    // Two of three ticked: one left out.
    expect(filterCount({ ...NO_FILTER, accounts: ['a1', 'a2'] }, options)).toBe(1);
  });

  it('counts categories ticked, or left out where that’s fewer: a whole one once', () => {
    // Food (s1, s2) only.
    expect(filterCount({ ...NO_FILTER, subcategories: ['s1', 's2'] }, options)).toBe(1);
    // Just s1: one sub-category ticked.
    expect(filterCount({ ...NO_FILTER, subcategories: ['s1'] }, options)).toBe(1);
    // All but Uncategorized: one left out.
    expect(filterCount({ ...NO_FILTER, subcategories: ['s1', 's2', 's3'] }, options)).toBe(1);
    // All but s2: one left out, not every other ticked.
    expect(filterCount({ ...NO_FILTER, subcategories: ['s1', 's3', null] }, options)).toBe(1);
    // s1 and s3 ticked, s2 and Uncategorized left out: two either way.
    expect(filterCount({ ...NO_FILTER, subcategories: ['s1', 's3'] }, options)).toBe(2);
  });

  it('counts a section with nothing ticked once, since it still filters', () => {
    expect(filterCount({ ...NO_FILTER, subcategories: [] }, options)).toBe(1);
    expect(filterCount({ ...NO_FILTER, accounts: [] }, options)).toBe(1);
  });

  it('adds them all up', () => {
    expect(
      filterCount(
        {
          subcategories: ['s1', 's2', 's3'],
          accounts: ['a1'],
          from: '2026-01-01',
          to: null,
          onlyTags: ['t1', 't2'],
          leaveOutTags: ['t3'],
        },
        options,
      ),
    ).toBe(1 + 1 + 1 + 2 + 1);
  });
});

describe('withoutTags', () => {
  it('drops tags that are gone, wherever they’re ticked', () => {
    const filter = { ...NO_FILTER, onlyTags: ['kids', 'gone'], leaveOutTags: ['gone'] };
    expect(withoutTags(filter, (id) => id === 'gone')).toEqual({
      ...NO_FILTER,
      onlyTags: ['kids'],
    });
  });
});

describe('sameFilter', () => {
  it('ignores the order things were ticked in', () => {
    expect(sameFilter(NO_FILTER, { ...NO_FILTER })).toBe(true);
    expect(
      sameFilter(
        { ...NO_FILTER, subcategories: ['a', null], onlyTags: ['x', 'y'] },
        { ...NO_FILTER, subcategories: [null, 'a'], onlyTags: ['y', 'x'] },
      ),
    ).toBe(true);
  });

  it('tells every part apart', () => {
    const some = { ...NO_FILTER, accounts: ['card'] };
    expect(sameFilter(NO_FILTER, some)).toBe(false);
    expect(sameFilter(some, { ...NO_FILTER, accounts: [] })).toBe(false);
    expect(sameFilter(NO_FILTER, { ...NO_FILTER, subcategories: [] })).toBe(false);
    expect(sameFilter(NO_FILTER, { ...NO_FILTER, leaveOutTags: ['x'] })).toBe(false);
    expect(sameFilter(NO_FILTER, { ...NO_FILTER, onlyTags: ['x'] })).toBe(false);
    expect(sameFilter(NO_FILTER, { ...NO_FILTER, from: '2026-01-01' })).toBe(false);
    expect(sameFilter(NO_FILTER, { ...NO_FILTER, to: '2026-01-01' })).toBe(false);
  });
});

describe('searchTransactions', () => {
  const rows = [
    { id: 'a', merchant: 'Whole Foods', description: 'WHOLE FOODS MARKET #10234 SAN FRANCISCO CA' },
    { id: 'b', merchant: 'Blue Bottle Coffee', description: 'SQ *BLUE BOTTLE COFFEE' },
    { id: 'c', merchant: 'Rent', description: 'ZELLE TO PARKSIDE APTS' },
  ];
  const ids = (query: string) => searchTransactions(rows, query).map((r) => r.id);

  it('finds the cleaned merchant or the bank’s description, ignoring case and spaces', () => {
    expect(ids('whole')).toEqual(['a']);
    expect(ids('  BLUE   bottle ')).toEqual(['b']);
    expect(ids('parkside')).toEqual(['c']);
    expect(ids('#10234')).toEqual(['a']);
    // The iPhone keyboard types curly quotes.
    expect(
      searchTransactions([{ merchant: "Trader Joe's", description: '' }], 'joe’s'),
    ).toHaveLength(1);
    expect(ids('ee')).toEqual(['b']);
  });

  it('keeps everything for an empty search, and nothing for no match', () => {
    expect(ids('')).toEqual(['a', 'b', 'c']);
    expect(ids('   ')).toEqual(['a', 'b', 'c']);
    expect(ids('costco')).toEqual([]);
  });
});

describe('sortTransactions', () => {
  it('sorts by date, newest or oldest first', () => {
    expect(ids(sortTransactions(list, 'newest'))).toEqual(['t1', 't2', 't3', 't4', 't5']);
    expect(ids(sortTransactions(list, 'oldest'))).toEqual(['t5', 't3', 't4', 't2', 't1']);
  });

  it('sorts by the amount’s size, newest first on a tie', () => {
    expect(ids(sortTransactions(list, 'largest'))).toEqual(['t2', 't4', 't1', 't5', 't3']);
    expect(ids(sortTransactions(list, 'smallest'))).toEqual(['t3', 't1', 't5', 't4', 't2']);
  });

  it('doesn’t change the list it was given', () => {
    const copy = [...list];
    sortTransactions(list, 'largest');
    expect(list).toEqual(copy);
  });
});

describe('totalOf', () => {
  it('adds up money in and out', () => {
    expect(totalOf(list)).toBe(minor(-2500 + 120000 - 900 - 50000 + 2500));
    expect(totalOf([])).toBe(minor(0));
  });
});

describe('datePreset', () => {
  it('gives this month, last month and this year', () => {
    expect(datePreset('thisMonth', '2026-03-15')).toEqual({ from: '2026-03-01', to: '2026-03-31' });
    expect(datePreset('lastMonth', '2026-03-15')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(datePreset('lastMonth', '2026-01-05')).toEqual({ from: '2025-12-01', to: '2025-12-31' });
    expect(datePreset('thisYear', '2028-02-29')).toEqual({ from: '2028-01-01', to: '2028-12-31' });
    expect(datePreset('thisMonth', '2028-02-10')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
  });
});
