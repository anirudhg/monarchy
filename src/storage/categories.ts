import { checkName, type NameContext } from '../domain/categories';
import type { Category, CategoryKind, Id, Subcategory } from '../domain/model';
import { abortQuietly } from './abort';
import { defaultDeps, type Deps } from './households';
import type { MonarchyDb } from './schema';

/**
 * Creating, renaming, archiving and deleting categories and sub-categories,
 * and filing a transaction by hand. Every operation is scoped to one
 * household and runs in a single IndexedDB transaction.
 */

/** A change the user asked for that can't be made. The message is safe to show. */
export class CategoryChangeError extends Error {
  override name = 'CategoryChangeError';
}

/** Every change here uses one readwrite transaction over these stores, so helpers share a type. */
function begin(db: MonarchyDb) {
  return db.transaction(
    ['categories', 'subcategories', 'transactions', 'rules', 'paychecks'],
    'readwrite',
  );
}
type Tx = ReturnType<typeof begin>;

function nameOrThrow(
  input: string,
  siblings: { id: Id; name: string }[],
  context: NameContext,
): string {
  const result = checkName(input, siblings, context);
  if (!result.ok) throw new CategoryChangeError(result.message);
  return result.name;
}

async function categoryIn(tx: Tx, householdId: Id, id: Id): Promise<Category> {
  const category = await tx.objectStore('categories').get(id);
  if (category?.householdId !== householdId) {
    throw new CategoryChangeError('That category no longer exists.');
  }
  return category;
}

async function subcategoryIn(tx: Tx, householdId: Id, id: Id): Promise<Subcategory> {
  const subcategory = await tx.objectStore('subcategories').get(id);
  if (subcategory?.householdId !== householdId) {
    throw new CategoryChangeError('That sub-category no longer exists.');
  }
  return subcategory;
}

async function siblingCategories(tx: Tx, householdId: Id): Promise<Category[]> {
  return tx.objectStore('categories').index('householdId').getAll(householdId);
}

async function siblingSubcategories(tx: Tx, categoryId: Id): Promise<Subcategory[]> {
  return tx.objectStore('subcategories').index('categoryId').getAll(categoryId);
}

const nextOrder = (items: { sortOrder: number }[]) =>
  items.reduce((max, item) => Math.max(max, item.sortOrder + 1), 0);

export async function createCategory(
  db: MonarchyDb,
  input: { householdId: Id; name: string; kind: CategoryKind },
  deps: Deps = defaultDeps,
): Promise<Category> {
  const tx = begin(db);
  const siblings = await siblingCategories(tx, input.householdId);
  const category: Category = {
    id: deps.ids.newId(),
    householdId: input.householdId,
    key: null,
    name: nameOrThrow(input.name, siblings, { what: 'category' }),
    kind: input.kind,
    sortOrder: nextOrder(siblings),
    archived: false,
  };
  await tx.objectStore('categories').add(category);
  await tx.done;
  return category;
}

export async function createSubcategory(
  db: MonarchyDb,
  input: { householdId: Id; categoryId: Id; name: string },
  deps: Deps = defaultDeps,
): Promise<Subcategory> {
  const tx = begin(db);
  const parent = await categoryIn(tx, input.householdId, input.categoryId);
  const siblings = await siblingSubcategories(tx, input.categoryId);
  const subcategory: Subcategory = {
    id: deps.ids.newId(),
    householdId: input.householdId,
    categoryId: input.categoryId,
    key: null,
    name: nameOrThrow(input.name, siblings, { what: 'sub-category', where: parent.name }),
    sortOrder: nextOrder(siblings),
    archived: false,
  };
  await tx.objectStore('subcategories').add(subcategory);
  await tx.done;
  return subcategory;
}

/** Built-ins keep their key when renamed, so built-in detection still finds them. */
export async function renameCategory(
  db: MonarchyDb,
  householdId: Id,
  id: Id,
  name: string,
): Promise<void> {
  const tx = begin(db);
  const category = await categoryIn(tx, householdId, id);
  const siblings = await siblingCategories(tx, householdId);
  await tx
    .objectStore('categories')
    .put({ ...category, name: nameOrThrow(name, siblings, { selfId: id, what: 'category' }) });
  await tx.done;
}

export async function renameSubcategory(
  db: MonarchyDb,
  householdId: Id,
  id: Id,
  name: string,
): Promise<void> {
  const tx = begin(db);
  const subcategory = await subcategoryIn(tx, householdId, id);
  const parent = await categoryIn(tx, householdId, subcategory.categoryId);
  const siblings = await siblingSubcategories(tx, subcategory.categoryId);
  const context = { selfId: id, what: 'sub-category', where: parent.name } as const;
  await tx
    .objectStore('subcategories')
    .put({ ...subcategory, name: nameOrThrow(name, siblings, context) });
  await tx.done;
}

/** Archived items are hidden from pickers; their transactions keep them, and reports still count them. */
export async function setCategoryArchived(
  db: MonarchyDb,
  householdId: Id,
  id: Id,
  archived: boolean,
): Promise<void> {
  const tx = begin(db);
  const category = await categoryIn(tx, householdId, id);
  await tx.objectStore('categories').put({ ...category, archived });
  await tx.done;
}

export async function setSubcategoryArchived(
  db: MonarchyDb,
  householdId: Id,
  id: Id,
  archived: boolean,
): Promise<void> {
  const tx = begin(db);
  const subcategory = await subcategoryIn(tx, householdId, id);
  await tx.objectStore('subcategories').put({ ...subcategory, archived });
  await tx.done;
}

/** How many of the household's transactions are filed under any of these sub-categories. */
export async function countTransactions(
  db: MonarchyDb,
  householdId: Id,
  subcategoryIds: readonly Id[],
): Promise<number> {
  const tx = db.transaction('transactions');
  const index = tx.store.index('householdId_subcategoryId');
  const counts = await Promise.all(subcategoryIds.map((id) => index.count([householdId, id])));
  await tx.done;
  return counts.reduce((a, b) => a + b, 0);
}

/**
 * Re-file every transaction filed under `from` to `moveTo`, or leave them
 * uncategorized when `moveTo` is null, then delete the sub-categories. Rules
 * that filed into them file into `moveTo` instead, or are deleted.
 */
async function deleteAndMove(
  tx: Tx,
  householdId: Id,
  from: readonly Subcategory[],
  moveTo: Id | null,
): Promise<number> {
  const deleting = new Set(from.map((s) => s.id));
  if (moveTo !== null) {
    if (deleting.has(moveTo)) {
      throw new CategoryChangeError('Choose a sub-category that isn’t being deleted.');
    }
    const target = await subcategoryIn(tx, householdId, moveTo);
    const targetCategory = await categoryIn(tx, householdId, target.categoryId);
    if (target.archived || targetCategory.archived) {
      throw new CategoryChangeError('Choose a sub-category that isn’t archived.');
    }
  }

  const transactions = tx.objectStore('transactions');
  const index = transactions.index('householdId_subcategoryId');
  let moved = 0;
  for (const subcategory of from) {
    for (const transaction of await index.getAll([householdId, subcategory.id])) {
      await transactions.put({
        ...transaction,
        subcategoryId: moveTo,
        // A destination you picked counts as filed by you.
        categorySource: moveTo === null ? null : 'user',
      });
      moved++;
    }
    await tx.objectStore('subcategories').delete(subcategory.id);
  }

  const rules = tx.objectStore('rules');
  for (const rule of await rules.index('householdId').getAll(householdId)) {
    if (!deleting.has(rule.subcategoryId)) continue;
    if (moveTo === null) await rules.delete(rule.id);
    else await rules.put({ ...rule, subcategoryId: moveTo });
  }

  // Paycheck deductions move with their transactions.
  const paychecks = tx.objectStore('paychecks');
  const move = <T extends { subcategoryId: Id | null }>(line: T): T =>
    line.subcategoryId !== null && deleting.has(line.subcategoryId)
      ? { ...line, subcategoryId: moveTo }
      : line;
  for (const template of await paychecks.index('householdId').getAll(householdId)) {
    await paychecks.put({
      ...template,
      versions: template.versions.map((v) => ({ ...v, lines: v.lines.map(move) })),
      vests: template.vests.map((v) => ({ ...v, lines: v.lines.map(move) })),
    });
  }
  return moved;
}

/**
 * Delete a sub-category. Its transactions move to `moveTo`, or become
 * uncategorized if it's null. Returns how many transactions changed.
 */
export async function deleteSubcategory(
  db: MonarchyDb,
  householdId: Id,
  id: Id,
  moveTo: Id | null,
): Promise<number> {
  const tx = begin(db);
  try {
    const subcategory = await subcategoryIn(tx, householdId, id);
    const moved = await deleteAndMove(tx, householdId, [subcategory], moveTo);
    await tx.done;
    return moved;
  } catch (error) {
    abortQuietly(tx);
    throw error;
  }
}

/** Delete a category and all its sub-categories; their transactions go as in deleteSubcategory. */
export async function deleteCategory(
  db: MonarchyDb,
  householdId: Id,
  id: Id,
  moveTo: Id | null,
): Promise<number> {
  const tx = begin(db);
  try {
    await categoryIn(tx, householdId, id);
    const subcategories = await siblingSubcategories(tx, id);
    const moved = await deleteAndMove(tx, householdId, subcategories, moveTo);
    await tx.objectStore('categories').delete(id);
    await tx.done;
    return moved;
  } catch (error) {
    abortQuietly(tx);
    throw error;
  }
}

/** File a transaction by hand (or clear it). Rules re-file it only if you choose that when saving one. */
export async function setTransactionCategory(
  db: MonarchyDb,
  householdId: Id,
  transactionId: Id,
  subcategoryId: Id | null,
): Promise<void> {
  const tx = begin(db);
  try {
    const transaction = await tx.objectStore('transactions').get(transactionId);
    if (transaction?.householdId !== householdId) {
      throw new CategoryChangeError('That transaction no longer exists.');
    }
    if (subcategoryId !== null) await subcategoryIn(tx, householdId, subcategoryId);
    await tx.objectStore('transactions').put({
      ...transaction,
      subcategoryId,
      categorySource: subcategoryId === null ? null : 'user',
    });
    await tx.done;
  } catch (error) {
    abortQuietly(tx);
    throw error;
  }
}
