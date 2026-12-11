import { DEFAULT_CATEGORIES } from '../domain/defaultCategories';
import type { CategoryTree } from '../domain/categories';
import type { Category, Household, Id, Subcategory } from '../domain/model';
import type { MonarchyDb } from './schema';

export interface Clock {
  now(): Date;
}
export interface IdSource {
  newId(): Id;
}

export interface Deps {
  clock: Clock;
  ids: IdSource;
}

export const defaultDeps: Deps = {
  clock: { now: () => new Date() },
  ids: { newId: () => crypto.randomUUID() },
};

/** The default categories and sub-categories as records for one household, in order. */
export function defaultCategoryRecords(
  householdId: Id,
  newId: () => Id,
): { categories: Category[]; subcategories: Subcategory[] } {
  const categories: Category[] = [];
  const subcategories: Subcategory[] = [];
  DEFAULT_CATEGORIES.forEach((seed, categoryIndex) => {
    const category: Category = {
      id: newId(),
      householdId,
      key: seed.key,
      name: seed.name,
      kind: seed.kind,
      sortOrder: categoryIndex,
      archived: false,
    };
    categories.push(category);
    seed.subcategories.forEach(([key, name], subIndex) => {
      subcategories.push({
        id: newId(),
        householdId,
        categoryId: category.id,
        key,
        name,
        sortOrder: subIndex,
        archived: false,
      });
    });
  });
  return { categories, subcategories };
}

/**
 * Return the current household, creating it (with the default categories) on
 * first launch. Runs in one transaction, so a crash can't leave a household
 * without its categories.
 */
export async function ensureHousehold(
  db: MonarchyDb,
  deps: Deps = defaultDeps,
): Promise<Household> {
  const tx = db.transaction(['meta', 'households', 'categories', 'subcategories'], 'readwrite');
  const meta = await tx.objectStore('meta').get('currentHouseholdId');
  if (meta) {
    const existing = await tx.objectStore('households').get(meta.value);
    if (existing) {
      await tx.done;
      return existing;
    }
  }

  const household: Household = {
    id: deps.ids.newId(),
    name: 'Our household',
    currency: 'USD',
    createdAt: deps.clock.now().toISOString(),
  };
  void tx.objectStore('households').add(household);
  void tx.objectStore('meta').put({ key: 'currentHouseholdId', value: household.id });

  const seed = defaultCategoryRecords(household.id, () => deps.ids.newId());
  for (const category of seed.categories) void tx.objectStore('categories').add(category);
  for (const subcategory of seed.subcategories)
    void tx.objectStore('subcategories').add(subcategory);

  await tx.done;
  return household;
}

export type { CategoryTree };

/** All categories for a household, in display order, with their sub-categories. */
export async function listCategoryTree(db: MonarchyDb, householdId: Id): Promise<CategoryTree[]> {
  const tx = db.transaction(['categories', 'subcategories'], 'readonly');
  const [categories, subcategories] = await Promise.all([
    tx.objectStore('categories').index('householdId').getAll(householdId),
    tx.objectStore('subcategories').index('householdId').getAll(householdId),
  ]);
  await tx.done;

  const byOrder = (a: { sortOrder: number }, b: { sortOrder: number }) => a.sortOrder - b.sortOrder;
  return categories.sort(byOrder).map((category) => ({
    category,
    subcategories: subcategories.filter((s) => s.categoryId === category.id).sort(byOrder),
  }));
}
