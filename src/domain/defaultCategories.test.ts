import { describe, expect, it } from 'vitest';
import { DEFAULT_CATEGORIES } from './defaultCategories';

describe('DEFAULT_CATEGORIES', () => {
  const categoryKeys = DEFAULT_CATEGORIES.map((c) => c.key);
  const subKeys = DEFAULT_CATEGORIES.flatMap((c) => c.subcategories.map(([key]) => key));
  const subNames = DEFAULT_CATEGORIES.flatMap((c) => c.subcategories.map(([, name]) => name));

  it('has unique, slug-shaped keys and unique sub-category names', () => {
    expect(new Set(categoryKeys).size).toBe(categoryKeys.length);
    expect(new Set(subKeys).size).toBe(subKeys.length);
    expect(new Set(subNames).size).toBe(subNames.length);
    for (const key of [...categoryKeys, ...subKeys])
      expect(key).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it('is the approved list: 15 categories, 55 sub-categories', () => {
    expect(DEFAULT_CATEGORIES).toHaveLength(15);
    expect(subKeys).toHaveLength(55);
  });

  it('has one Income, one Saving and one Other category; the rest are Spending', () => {
    const byKind = (kind: string) =>
      DEFAULT_CATEGORIES.filter((c) => c.kind === kind).map((c) => c.name);
    expect(byKind('income')).toEqual(['Income']);
    expect(byKind('saving')).toEqual(['Savings']);
    expect(byKind('transfer')).toEqual(['Transfers']);
    expect(byKind('expense')).toHaveLength(12);
  });

  it('keeps the Account Transfer key, and never reuses retired keys', () => {
    const transfers = DEFAULT_CATEGORIES.find((c) => c.kind === 'transfer');
    expect(transfers?.subcategories).toEqual([['transfer', 'Account Transfer']]);
    for (const retired of [
      'credit-card-payment',
      'mortgage',
      'rent',
      'furniture-housewares',
      'check',
      'balance-adjustments',
    ])
      expect(subKeys).not.toContain(retired);
  });

  it('files college, retirement, health savings, brokerage and cash equivalents as saving', () => {
    const savings = DEFAULT_CATEGORIES.find((c) => c.kind === 'saving');
    expect(savings?.subcategories.map(([, name]) => name)).toEqual([
      'College Savings (529)',
      'Retirement',
      'Health Savings',
      'Brokerage',
      'Cash & Cash Equivalents',
    ]);
  });

  it('keeps upkeep apart from improvements', () => {
    const housing = DEFAULT_CATEGORIES.find((c) => c.key === 'housing');
    expect(housing?.subcategories.map(([, name]) => name)).toEqual([
      'Mortgage & Rent',
      'Home Improvement',
      'HOA Fees',
      'Home Maintenance',
    ]);
  });
});
