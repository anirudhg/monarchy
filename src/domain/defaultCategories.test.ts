import { describe, expect, it } from 'vitest';
import { DEFAULT_CATEGORIES } from './defaultCategories';

describe('DEFAULT_CATEGORIES', () => {
  const categoryKeys = DEFAULT_CATEGORIES.map((c) => c.key);
  const subKeys = DEFAULT_CATEGORIES.flatMap((c) => c.subcategories.map(([key]) => key));

  it('has unique, slug-shaped keys', () => {
    expect(new Set(categoryKeys).size).toBe(categoryKeys.length);
    expect(new Set(subKeys).size).toBe(subKeys.length);
    for (const key of [...categoryKeys, ...subKeys])
      expect(key).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
  });

  it('matches the spec: 13 expense groups, plus income and transfers', () => {
    const kinds = DEFAULT_CATEGORIES.map((c) => c.kind);
    expect(kinds.filter((k) => k === 'expense')).toHaveLength(13);
    expect(kinds.filter((k) => k === 'income')).toHaveLength(1);
    expect(kinds.filter((k) => k === 'transfer')).toHaveLength(1);
  });

  it('files college savings and account transfers as transfers, not spending', () => {
    const transfers = DEFAULT_CATEGORIES.find((c) => c.kind === 'transfer');
    expect(transfers?.subcategories).toContainEqual(['transfer', 'Account Transfer']);
    expect(transfers?.subcategories.map(([key]) => key)).toContain('college-savings-529');
    expect(subKeys).not.toContain('credit-card-payment');
  });

  it('includes the spec’s Children additions', () => {
    const children = DEFAULT_CATEGORIES.find((c) => c.key === 'children');
    expect(children?.subcategories.map(([, name]) => name)).toEqual(
      expect.arrayContaining([
        'Child Care',
        'Child Activities',
        'Diapers & Baby Supplies',
        'Formula & Baby Food',
        'Baby Gear & Nursery',
        'Kids’ Clothing',
        'Toys & Books',
        'Kids’ Medical',
        'Pregnancy & Birth',
      ]),
    );
  });
});
