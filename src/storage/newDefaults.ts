import { DEFAULT_CATEGORIES } from '../domain/defaultCategories';
import type { Id } from '../domain/model';
import { defaultDeps } from './households';
import type { UpgradeTx } from './schema';

/**
 * Adds built-in sub-categories that came after a household was set up, last in their
 * category. Skips a household that deleted the category, or already has the sub-category
 * (by key) or one with the same name there (yours wins).
 */
export async function addNewDefaults(
  tx: UpgradeTx,
  keys: readonly string[],
  newId: () => Id = () => defaultDeps.ids.newId(),
): Promise<void> {
  const categories = await tx.objectStore('categories').getAll();
  const subcategories = tx.objectStore('subcategories');
  const subs = await subcategories.getAll();
  for (const key of keys) {
    const seed = DEFAULT_CATEGORIES.find((c) => c.subcategories.some(([k]) => k === key));
    const name = seed?.subcategories.find(([k]) => k === key)?.[1];
    if (!seed || name === undefined) continue;
    for (const category of categories.filter((c) => c.key === seed.key)) {
      const siblings = subs.filter((s) => s.categoryId === category.id);
      const taken = siblings.some(
        (s) => s.key === key || s.name.trim().toLowerCase() === name.toLowerCase(),
      );
      if (taken) continue;
      const added = {
        id: newId(),
        householdId: category.householdId,
        categoryId: category.id,
        key,
        name,
        sortOrder: Math.max(-1, ...siblings.map((s) => s.sortOrder)) + 1,
        archived: false,
      };
      await subcategories.add(added);
      subs.push(added);
    }
  }
}
