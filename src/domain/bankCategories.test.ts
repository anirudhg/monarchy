import { describe, expect, it } from 'vitest';
import { BANK_CATEGORIES, subcategoryForBank } from './bankCategories';
import type { CategoryTree } from './categories';
import { DEFAULT_CATEGORIES } from './defaultCategories';

/** The built-in tree, with each id set to its key so tests read easily. */
function defaultTree(archived: readonly string[] = []): CategoryTree[] {
  return DEFAULT_CATEGORIES.map((c, i) => ({
    category: {
      id: c.key,
      householdId: 'h1',
      key: c.key,
      name: c.name,
      kind: c.kind,
      sortOrder: i,
      archived: archived.includes(c.key),
    },
    subcategories: c.subcategories.map(([key, name], j) => ({
      id: key,
      householdId: 'h1',
      categoryId: c.key,
      key,
      name,
      sortOrder: j,
      archived: archived.includes(key),
    })),
  }));
}

describe('subcategoryForBank', () => {
  it.each([
    ['Groceries', 'groceries'],
    ['Food & Drink', 'restaurants-bars'],
    ['Gas', 'gas'],
    ['Travel', 'travel-vacation'],
    ['Entertainment', 'entertainment-recreation'],
    ['Transportation-Taxis & Coach', 'taxi-ride-shares'],
    ['Merchandise & Supplies-Groceries', 'groceries'],
    ['Travel-Airline', 'travel-vacation'],
    ['  food &   DRINK ', 'restaurants-bars'],
  ])('%j → %j', (bank, key) => {
    expect(subcategoryForBank(bank, defaultTree())).toBe(key);
  });

  it('leaves vague or unknown bank categories, and none, uncategorized', () => {
    for (const bank of ['Miscellaneous', 'Bills & Utilities', 'Something New', '', null]) {
      expect(subcategoryForBank(bank, defaultTree())).toBeNull();
    }
  });

  it('skips a sub-category you archived, or one in an archived category', () => {
    expect(subcategoryForBank('Groceries', defaultTree(['groceries']))).toBeNull();
    expect(subcategoryForBank('Gas', defaultTree(['auto-transport']))).toBeNull();
  });

  it('only points at built-in sub-categories', () => {
    const keys = new Set(DEFAULT_CATEGORIES.flatMap((c) => c.subcategories.map(([key]) => key)));
    expect(Object.values(BANK_CATEGORIES).filter((key) => !keys.has(key))).toEqual([]);
  });
});
