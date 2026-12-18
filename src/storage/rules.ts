import type { Id, Rule, RuleCriteria } from '../domain/model';
import { checkCriteria, renameFor, type CategoryChange, type TagChange } from '../domain/rules';
import { normalizeMerchant } from '../import/merchant';
import { abortQuietly } from './abort';
import { defaultDeps, type Deps } from './households';
import type { MonarchyDb } from './schema';
import { checkTags } from './tags';

/** A rule change that can't be made. The message is safe to show. */
export class RuleChangeError extends Error {
  override name = 'RuleChangeError';
}

export interface RuleInput extends RuleCriteria {
  /** Null: the rule only tags. */
  subcategoryId: Id | null;
  /** Tags to add to what it matches. Empty or absent: none. */
  tagIds?: Id[];
  /** A merchant name to give what it matches. Empty or absent: none. */
  rename?: string;
}

function begin(db: MonarchyDb) {
  return db.transaction(
    ['rules', 'categories', 'subcategories', 'transactions', 'tags'],
    'readwrite',
  );
}
type Tx = ReturnType<typeof begin>;

/**
 * Gives every transaction the name its rules say, or its cleaned-up name: after a rule that
 * renames is saved, changed or deleted.
 */
async function applyRenames(
  tx: { objectStore: Tx['objectStore'] },
  householdId: Id,
): Promise<void> {
  const rules = await tx.objectStore('rules').index('householdId').getAll(householdId);
  const transactions = tx.objectStore('transactions');
  const range = IDBKeyRange.bound([householdId, ''], [householdId, '\uffff']);
  for (const t of await transactions.index('householdId_date').getAll(range)) {
    const cleaned = normalizeMerchant(t.description);
    const merchant = renameFor(rules, { ...t, merchant: cleaned }) ?? cleaned;
    if (merchant !== t.merchant) await transactions.put({ ...t, merchant });
  }
}

/** A household's rules, newest first (the order in which they win). */
export async function listRules(db: MonarchyDb, householdId: Id): Promise<Rule[]> {
  const rules = await db.getAllFromIndex('rules', 'householdId', householdId);
  return rules.sort((a, b) =>
    a.savedAt === b.savedAt ? b.id.localeCompare(a.id) : b.savedAt.localeCompare(a.savedAt),
  );
}

async function checkSubcategory(
  tx: Tx,
  householdId: Id,
  id: Id,
  { allowArchived }: { allowArchived: boolean },
): Promise<void> {
  const subcategory = await tx.objectStore('subcategories').get(id);
  if (subcategory?.householdId !== householdId) {
    throw new RuleChangeError('That sub-category no longer exists.');
  }
  if (allowArchived) return;
  const category = await tx.objectStore('categories').get(subcategory.categoryId);
  if (subcategory.archived || category?.archived) {
    throw new RuleChangeError('Choose a sub-category that isn’t archived.');
  }
}

/**
 * Create a rule (no `id`) or save an edit, and apply the category and tag changes you
 * chose from its summary, all in one transaction. Saving makes it the newest
 * rule, so it wins over any other rule that matches the same transaction.
 */
export async function saveRule(
  db: MonarchyDb,
  householdId: Id,
  input: RuleInput & { id?: Id },
  changes: readonly (CategoryChange | TagChange)[],
  deps: Deps = defaultDeps,
): Promise<Rule> {
  const problem = checkCriteria(input);
  if (problem) throw new RuleChangeError(problem);
  const rename = input.rename?.trim().replace(/\s+/g, ' ') ?? '';
  const tagIds = [...new Set(input.tagIds ?? [])];
  if (input.subcategoryId === null && tagIds.length === 0) {
    throw new RuleChangeError('Choose a category or a tag.');
  }

  const tx = begin(db);
  try {
    if (input.id !== undefined) {
      const existing = await tx.objectStore('rules').get(input.id);
      if (existing?.householdId !== householdId) {
        throw new RuleChangeError('That rule no longer exists.');
      }
    }
    if (input.subcategoryId !== null) {
      await checkSubcategory(tx, householdId, input.subcategoryId, { allowArchived: false });
    }
    await checkTags(tx.objectStore('tags'), householdId, tagIds);

    const before = input.id === undefined ? undefined : await tx.objectStore('rules').get(input.id);
    const rule: Rule = {
      id: input.id ?? deps.ids.newId(),
      householdId,
      field: input.field,
      match: input.match,
      text: input.text.trim().replace(/\s+/g, ' '),
      minAmount: input.minAmount,
      maxAmount: input.maxAmount,
      fromDate: input.fromDate,
      toDate: input.toDate,
      ...(input.direction && { direction: input.direction }),
      subcategoryId: input.subcategoryId,
      ...(tagIds.length > 0 && { tagIds }),
      ...(rename && { rename }),
      savedAt: deps.clock.now().toISOString(),
    };
    await tx.objectStore('rules').put(rule);

    const transactions = tx.objectStore('transactions');
    for (const change of changes) {
      const transaction = await transactions.get(change.transactionId);
      if (transaction?.householdId !== householdId) {
        throw new RuleChangeError('Some of those transactions no longer exist.');
      }
      if ('add' in change) {
        await checkTags(tx.objectStore('tags'), householdId, change.add);
        const added = [...new Set([...transaction.tagIds, ...change.add])];
        await transactions.put({ ...transaction, tagIds: added });
        continue;
      }
      if (change.subcategoryId !== null) {
        // Re-filing through another rule may land in an archived sub-category; that's its rule's choice.
        await checkSubcategory(tx, householdId, change.subcategoryId, { allowArchived: true });
      }
      await transactions.put({
        ...transaction,
        subcategoryId: change.subcategoryId,
        categorySource: change.source,
      });
    }
    if (rule.rename !== undefined || before?.rename !== undefined) {
      await applyRenames(tx, householdId);
    }
    await tx.done;
    return rule;
  } catch (error) {
    abortQuietly(tx);
    throw error;
  }
}

/**
 * Delete a rule. Transactions it filed keep their category; ones it renamed get their
 * cleaned-up name back, or another rule's.
 */
export async function deleteRule(db: MonarchyDb, householdId: Id, id: Id): Promise<void> {
  const tx = db.transaction(['rules', 'transactions'], 'readwrite');
  const rules = tx.objectStore('rules');
  const rule = await rules.get(id);
  if (rule?.householdId === householdId) {
    await rules.delete(id);
    if (rule.rename !== undefined) await applyRenames(tx, householdId);
  }
  await tx.done;
}
