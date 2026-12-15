import { describe, expect, it } from 'vitest';
import type { CategoryTree } from './categories';
import type { Category, CategoryKind, Id, IsoDate, Subcategory } from './model';
import { minor } from './money';
import { last12Months, monthRanges, yearSummary } from './yearSummary';

function group(id: string, name: string, kind: CategoryKind, subs: string[]): CategoryTree {
  const base = { householdId: 'h', sortOrder: 0, archived: false };
  const category: Category = { ...base, id, key: null, name, kind };
  const subcategories = subs.map((sub): Subcategory => ({
    ...base,
    id: sub,
    key: sub === 'Taxes' ? 'taxes' : null,
    categoryId: id,
    name: sub,
  }));
  return { category, subcategories };
}

const tree: CategoryTree[] = [
  group('income', 'Income', 'income', ['Paychecks']),
  group('home', 'Housing', 'expense', ['Rent']),
  group('money', 'Financial', 'expense', ['Taxes']),
  group('save', 'Savings', 'saving', ['Brokerage']),
];

const tx = (date: IsoDate, subcategoryId: Id | null, dollars: number) => ({
  date,
  amount: minor(Math.round(dollars * 100)),
  subcategoryId,
});

/** A month of pay, taxes, rent and saving. */
const month = (m: string, rent = 2000) => [
  tx(`${m}-01`, 'Paychecks', 6000),
  tx(`${m}-02`, 'Taxes', -1000),
  tx(`${m}-03`, 'Rent', -rent),
  tx(`${m}-04`, 'Brokerage', -500),
];

const YEAR = { from: '2026-01-01', to: '2026-12-31' } as const;

describe('yearSummary', () => {
  it('adds up money in, taxes, spending and what was kept, as cash flow does', () => {
    const data = [...month('2026-01'), ...month('2026-02'), ...month('2026-03')];
    const s = yearSummary(data, tree, { ...YEAR, today: '2026-04-15' });
    expect(s.income).toBe(minor(1800000));
    expect(s.taxes).toBe(minor(300000));
    expect(s.spent).toBe(minor(600000));
    expect(s.kept).toBe(minor(900000));
    expect(s.keptRate).toBe(0.5);
  });

  it('averages spending over finished months with data, not the month in progress', () => {
    const data = [...month('2026-01'), ...month('2026-02', 3000), ...month('2026-04', 9000)];
    const s = yearSummary(data, tree, { ...YEAR, today: '2026-04-15' });
    expect(s.perMonth).toBe(minor(250000));
  });

  it('compares spending per month with the year before', () => {
    const before = [...month('2025-01'), ...month('2025-02')];
    const same = yearSummary([...before, ...month('2026-01', 2060)], tree, {
      ...YEAR,
      today: '2026-03-01',
    });
    expect(same.previousPerMonth).toBe(minor(200000));
    expect(same.change).toEqual({ direction: 'same', percent: 3 });

    const more = yearSummary([...before, ...month('2026-01', 2400)], tree, {
      ...YEAR,
      today: '2026-03-01',
    });
    expect(more.change).toEqual({ direction: 'more', percent: 20 });

    const less = yearSummary([...before, ...month('2026-01', 1500)], tree, {
      ...YEAR,
      today: '2026-03-01',
    });
    expect(less.change).toEqual({ direction: 'less', percent: 25 });

    // Nothing to compare with.
    const first = yearSummary(month('2026-01'), tree, { ...YEAR, today: '2026-03-01' });
    expect(first.previousPerMonth).toBeNull();
    expect(first.change).toBeNull();
  });

  it('lists months so far with nothing imported, as runs', () => {
    const data = [...month('2026-03'), ...month('2026-04'), ...month('2026-07')];
    const s = yearSummary(data, tree, { ...YEAR, today: '2026-08-10' });
    // August is in progress and has nothing yet; months ahead don't count.
    expect(s.missing).toEqual([
      ['2026-01', '2026-02'],
      ['2026-05', '2026-06'],
      ['2026-08', '2026-08'],
    ]);
  });
});

describe('last12Months', () => {
  it('runs from 11 months back to the end of this month', () => {
    expect(last12Months('2026-12-15')).toEqual({ from: '2026-01-01', to: '2026-12-31' });
    expect(last12Months('2026-03-02')).toEqual({ from: '2025-04-01', to: '2026-03-31' });
  });
});

describe('monthRanges', () => {
  it('joins consecutive months', () => {
    expect(monthRanges(['2025-11', '2025-12', '2026-01', '2026-03'])).toEqual([
      ['2025-11', '2026-01'],
      ['2026-03', '2026-03'],
    ]);
    expect(monthRanges([])).toEqual([]);
  });
});
