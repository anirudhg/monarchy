import type { Id, Rule, RuleCriteria } from '../domain/model';
import { checkCriteria, type CategoryChange } from '../domain/rules';
import { abortQuietly } from './abort';
import { defaultDeps, type Deps } from './households';
import type { MonarchyDb } from './schema';

/** A rule change that can't be made. The message is safe to show. */
export class RuleChangeError extends Error {
  override name = 'RuleChangeError';
}

export interface RuleInput extends RuleCriteria {
  subcategoryId: Id;
}

function begin(db: MonarchyDb) {
  return db.transaction(['rules', 'categories', 'subcategories', 'transactions'], 'readwrite');
}
type Tx = ReturnType<typeof begin>;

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
 * Create a rule (no `id`) or save an edit, and apply the category changes you
 * chose from its summary, all in one transaction. Saving makes it the newest
 * rule, so it wins over any other rule that matches the same transaction.
 */
export async function saveRule(
  db: MonarchyDb,
  householdId: Id,
  input: RuleInput & { id?: Id },
  changes: readonly CategoryChange[],
  deps: Deps = defaultDeps,
): Promise<Rule> {
  const problem = checkCriteria(input);
  if (problem) throw new RuleChangeError(problem);

  const tx = begin(db);
  try {
    if (input.id !== undefined) {
      const existing = await tx.objectStore('rules').get(input.id);
      if (existing?.householdId !== householdId) {
        throw new RuleChangeError('That rule no longer exists.');
      }
    }
    await checkSubcategory(tx, householdId, input.subcategoryId, { allowArchived: false });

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
      savedAt: deps.clock.now().toISOString(),
    };
    await tx.objectStore('rules').put(rule);

    const transactions = tx.objectStore('transactions');
    for (const change of changes) {
      const transaction = await transactions.get(change.transactionId);
      if (transaction?.householdId !== householdId) {
        throw new RuleChangeError('Some of those transactions no longer exist.');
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
    await tx.done;
    return rule;
  } catch (error) {
    abortQuietly(tx);
    throw error;
  }
}

/** Delete a rule. Transactions it filed keep their category. */
export async function deleteRule(db: MonarchyDb, householdId: Id, id: Id): Promise<void> {
  const tx = db.transaction('rules', 'readwrite');
  const rule = await tx.store.get(id);
  if (rule?.householdId === householdId) await tx.store.delete(id);
  await tx.done;
}
