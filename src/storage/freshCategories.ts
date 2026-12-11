import type { Id } from '../domain/model';
import { defaultCategoryRecords, defaultDeps } from './households';
import type { UpgradeTx } from './schema';

/**
 * Migration v7 (decision 0013): start categories fresh with the approved default list.
 *
 * Deletes every category, sub-category and rule (user-made ones too), makes
 * every transaction uncategorized, and seeds the default list for each
 * household. Transactions are otherwise untouched. Runs inside the upgrade
 * transaction, so a failure leaves the data exactly as it was.
 */
export async function startCategoriesFresh(
  tx: UpgradeTx,
  newId: () => Id = () => defaultDeps.ids.newId(),
): Promise<void> {
  await tx.objectStore('rules').clear();
  await tx.objectStore('subcategories').clear();
  await tx.objectStore('categories').clear();

  let cursor = await tx.objectStore('transactions').openCursor();
  while (cursor) {
    const t = cursor.value;
    if (t.subcategoryId !== null || t.categorySource !== null) {
      await cursor.update({ ...t, subcategoryId: null, categorySource: null });
    }
    cursor = await cursor.continue();
  }

  for (const householdId of await tx.objectStore('households').getAllKeys()) {
    const seed = defaultCategoryRecords(householdId, newId);
    for (const c of seed.categories) await tx.objectStore('categories').add(c);
    for (const s of seed.subcategories) await tx.objectStore('subcategories').add(s);
  }
}
