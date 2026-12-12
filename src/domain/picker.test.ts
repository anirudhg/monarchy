import { describe, expect, it } from 'vitest';
import type { CategoryTree } from './categories';
import { DEFAULT_CATEGORIES } from './defaultCategories';
import type { Category, Subcategory } from './model';
import {
  addRecentPick,
  guessSubcategories,
  newSubcategoryOffer,
  normalizeForSearch,
  searchSubcategories,
  usageForPick,
} from './picker';
import { RELATED_WORDS } from './relatedWords';

/** The built-in tree, with each sub-category's id set to its key so tests read easily. */
function defaultTree(): CategoryTree[] {
  return DEFAULT_CATEGORIES.map((c, i) => ({
    category: {
      id: c.key,
      householdId: 'h1',
      key: c.key,
      name: c.name,
      kind: c.kind,
      sortOrder: i,
      archived: false,
    } satisfies Category,
    subcategories: c.subcategories.map(([key, name], j): Subcategory => ({
      id: key,
      householdId: 'h1',
      categoryId: c.key,
      key,
      name,
      sortOrder: j,
      archived: false,
    })),
  }));
}

const ids = (options: readonly { id: string }[]) => options.map((o) => o.id);
const top = (query: string, tree = defaultTree()) => ids(searchSubcategories(query, tree))[0];

describe('normalizeForSearch', () => {
  it('lowercases, drops accents and apostrophes, and spells out &', () => {
    expect(normalizeForSearch("  Trader Joe's  Café & Bar ")).toBe('trader joes cafe and bar');
    expect(normalizeForSearch('PG&E / AT&T')).toBe('pg and e at and t');
  });
});

describe('searchSubcategories', () => {
  it('finds nothing for an empty search', () => {
    expect(searchSubcategories('   ', defaultTree())).toEqual([]);
  });

  it('matches the start of a name, then of any word in it', () => {
    expect(top('gro')).toBe('groceries');
    expect(top('ride')).toBe('taxi-ride-shares');
    expect(top('shops')).toBe('coffee-shops');
  });

  it('matches related words people type', () => {
    expect(top('daycare')).toBe('child-care');
    expect(top('nanny')).toBe('child-care');
    expect(top('lyft')).toBe('taxi-ride-shares');
    expect(top('401k')).toBe('retirement');
    expect(top('vet')).toBe('pets');
    expect(top('trader joes')).toBe('groceries');
  });

  it('matches merchants named in the definitions', () => {
    // "ADP" is only in the Paychecks definition, not its name or related words.
    expect(RELATED_WORDS['paychecks']).not.toContain('adp');
    expect(top('adp')).toBe('paychecks');
  });

  it('prefers an exact word over a longer one it starts', () => {
    // "uber" is a ride; "uber eats" is food.
    const uber = ids(searchSubcategories('uber', defaultTree()));
    expect(uber[0]).toBe('taxi-ride-shares');
    expect(uber).toContain('restaurants-bars');
    expect(top('uber eats')).toBe('restaurants-bars');
  });

  it('ranks names above related words, and those above category names', () => {
    // "food": Groceries and Restaurants list it; Coffee Shops is only in Food & Dining.
    const food = ids(searchSubcategories('food', defaultTree()));
    expect(food.slice(0, 2)).toEqual(['groceries', 'restaurants-bars']);
    expect(food).toContain('coffee-shops');
    expect(top('home')).toBe('home');
  });

  it('needs every word typed to match', () => {
    expect(ids(searchSubcategories('car loan', defaultTree()))).toEqual(['auto-payment']);
    expect(searchSubcategories('zzz', defaultTree())).toEqual([]);
  });

  it('finds sub-categories you made by name and category, and skips archived ones', () => {
    const tree = defaultTree();
    const food = tree.find((e) => e.category.key === 'food-dining');
    if (!food) throw new Error('missing Food & Dining');
    food.subcategories.push({
      id: 'mine',
      householdId: 'h1',
      categoryId: 'food-dining',
      key: null,
      name: 'Date Nights',
      sortOrder: 9,
      archived: false,
    });
    expect(top('date', tree)).toBe('mine');
    const groceries = food.subcategories.find((s) => s.key === 'groceries');
    if (!groceries) throw new Error('missing Groceries');
    groceries.archived = true;
    expect(ids(searchSubcategories('grocer', tree))).not.toContain('groceries');
  });

  it('gives each result its category', () => {
    expect(searchSubcategories('lyft', defaultTree())[0]).toEqual({
      id: 'taxi-ride-shares',
      name: 'Taxi & Ride Shares',
      categoryId: 'auto-transport',
      categoryName: 'Auto & Transport',
    });
  });
});

describe('guessSubcategories', () => {
  it('puts how you filed the merchant first (most often), then AI, then recent picks', () => {
    const guesses = guessSubcategories(defaultTree(), {
      current: null,
      merchantFilings: ['restaurants-bars', 'coffee-shops', 'coffee-shops'],
      aiAnswer: 'groceries',
      recent: ['gas', 'coffee-shops'],
    });
    expect(ids(guesses)).toEqual(['coffee-shops', 'restaurants-bars', 'groceries']);
  });

  it('fills up with recent picks, skipping the current one, repeats and archived ones', () => {
    const tree = defaultTree();
    const gas = tree.flatMap((e) => e.subcategories).find((s) => s.id === 'gas');
    if (!gas) throw new Error('missing Gas');
    gas.archived = true;
    const guesses = guessSubcategories(tree, {
      current: 'groceries',
      merchantFilings: ['groceries'],
      aiAnswer: null,
      recent: ['groceries', 'gas', 'pets', 'pets', 'medical', 'fitness'],
    });
    expect(ids(guesses)).toEqual(['pets', 'medical', 'fitness']);
  });

  it('can have no guesses', () => {
    expect(
      guessSubcategories(defaultTree(), {
        current: null,
        merchantFilings: [],
        aiAnswer: null,
        recent: [],
      }),
    ).toEqual([]);
  });
});

describe('addRecentPick', () => {
  it('puts the pick first, once, and keeps the latest 10', () => {
    expect(addRecentPick(['a', 'b', 'c'], 'b')).toEqual(['b', 'a', 'c']);
    const many = Array.from({ length: 10 }, (_, i) => `s${String(i)}`);
    expect(addRecentPick(many, 'new')).toEqual(['new', ...many.slice(0, 9)]);
  });
});

describe('usageForPick', () => {
  it('counts where the pick came from, and the rank of a search pick', () => {
    expect(usageForPick({ from: 'guess' })).toEqual({ 'picker.fromGuess': 1 });
    expect(usageForPick({ from: 'search', rank: 1 })).toEqual({
      'picker.fromSearch': 1,
      'picker.rank1': 1,
    });
    expect(usageForPick({ from: 'search', rank: 7 })).toEqual({
      'picker.fromSearch': 1,
      'picker.rank4plus': 1,
    });
    expect(usageForPick({ from: 'list', searched: true })).toEqual({
      'picker.listAfterSearch': 1,
    });
    expect(usageForPick({ from: 'list', searched: false })).toEqual({ 'picker.listOnly': 1 });
    expect(usageForPick({ from: 'new' })).toEqual({ 'picker.newSubcategory': 1 });
  });
});

describe('newSubcategoryOffer', () => {
  it('names it from the search and guesses the top result’s category', () => {
    expect(top('dog')).toBe('pets');
    expect(newSubcategoryOffer('  dog   walker ', defaultTree())).toEqual({
      name: 'Dog walker',
      categoryId: 'travel-lifestyle',
    });
  });

  it('has no guess when nothing matches', () => {
    expect(newSubcategoryOffer('zqx', defaultTree())).toEqual({ name: 'Zqx', categoryId: null });
  });

  it('isn’t offered for an empty search, or a name that already exists', () => {
    expect(newSubcategoryOffer('  ', defaultTree())).toBeNull();
    expect(newSubcategoryOffer('coffee   SHOPS', defaultTree())).toBeNull();
    expect(newSubcategoryOffer('taxi and ride shares', defaultTree())).toBeNull();
  });
});
