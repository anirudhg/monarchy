import type { Id, Tag } from '../domain/model';
import { REPORTS } from '../domain/savedReports';
import { checkTagName, ONE_OFF_TAG, oneOffTag, sortTags, tidyTagName } from '../domain/tags';
import { withoutTags } from '../domain/transactionFilter';
import { abortQuietly } from './abort';
import { defaultDeps, type Deps } from './households';
import type { MonarchyDb } from './schema';

/** A tag change that can't be made. The message is safe to show. */
export class TagChangeError extends Error {
  override name = 'TagChangeError';
}

const inHousehold = (householdId: Id) =>
  IDBKeyRange.bound([householdId, ''], [householdId, '\uffff']);

type Store = {
  getAll: (range: IDBKeyRange) => Promise<Tag[]>;
};

/** The household's tags with One-off, which is only stored once renamed. */
async function tagsIn(store: Store, householdId: Id): Promise<Tag[]> {
  const stored = await store.getAll(inHousehold(householdId));
  const builtIn = stored.some((t) => t.id === ONE_OFF_TAG) ? [] : [oneOffTag(householdId)];
  return sortTags([...builtIn, ...stored]);
}

/** One-off first, then yours by name. */
export async function listTags(db: MonarchyDb, householdId: Id): Promise<Tag[]> {
  return tagsIn(db.transaction('tags').store, householdId);
}

export async function createTag(
  db: MonarchyDb,
  householdId: Id,
  name: string,
  deps: Deps = defaultDeps,
): Promise<Tag> {
  const tx = db.transaction('tags', 'readwrite');
  try {
    const problem = checkTagName(name, await tagsIn(tx.store, householdId));
    if (problem) throw new TagChangeError(problem);
    const tag: Tag = { id: deps.ids.newId(), householdId, name: tidyTagName(name) };
    await tx.store.add(tag);
    await tx.done;
    return tag;
  } catch (error) {
    abortQuietly(tx);
    throw error;
  }
}

export async function renameTag(
  db: MonarchyDb,
  householdId: Id,
  id: Id,
  name: string,
): Promise<void> {
  const tx = db.transaction('tags', 'readwrite');
  try {
    const tags = await tagsIn(tx.store, householdId);
    const tag = tags.find((t) => t.id === id);
    if (!tag) throw new TagChangeError('That tag no longer exists.');
    const problem = checkTagName(
      name,
      tags.filter((t) => t.id !== id),
    );
    if (problem) throw new TagChangeError(problem);
    await tx.store.put({ ...tag, name: tidyTagName(name) });
    await tx.done;
  } catch (error) {
    abortQuietly(tx);
    throw error;
  }
}

/**
 * Delete a tag you made: it comes off every transaction and rule, and a rule left with no
 * category and no tag goes too.
 */
export async function deleteTag(db: MonarchyDb, householdId: Id, id: Id): Promise<void> {
  if (id === ONE_OFF_TAG) {
    throw new TagChangeError('One-off is built in, so it can’t be deleted.');
  }
  const tx = db.transaction(['tags', 'transactions', 'rules', 'settings'], 'readwrite');
  try {
    await tx.objectStore('tags').delete([householdId, id]);
    const transactions = tx.objectStore('transactions');
    const range = IDBKeyRange.bound([householdId, ''], [householdId, '\uffff']);
    for (const t of await transactions.index('householdId_date').getAll(range)) {
      if (t.tagIds.includes(id)) {
        await transactions.put({ ...t, tagIds: t.tagIds.filter((x) => x !== id) });
      }
    }
    const rules = tx.objectStore('rules');
    for (const rule of await rules.index('householdId').getAll(householdId)) {
      if (!rule.tagIds?.includes(id)) continue;
      const { tagIds, ...rest } = rule;
      const left = tagIds.filter((x) => x !== id);
      if (left.length > 0) await rules.put({ ...rest, tagIds: left });
      else if (rule.subcategoryId !== null) await rules.put(rest);
      else await rules.delete(rule.id);
    }
    const settings = await tx.objectStore('settings').get(householdId);
    if (settings?.savedReports) {
      const savedReports = { ...settings.savedReports };
      for (const report of REPORTS) {
        const one = savedReports[report];
        if (one)
          savedReports[report] = { ...one, filter: withoutTags(one.filter, (x) => x === id) };
      }
      await tx.objectStore('settings').put({ ...settings, savedReports });
    }
    await tx.done;
  } catch (error) {
    abortQuietly(tx);
    throw error;
  }
}

/** Throws unless every id is one of the household's tags. */
export async function checkTags(store: Store, householdId: Id, ids: readonly Id[]): Promise<void> {
  const known = new Set((await tagsIn(store, householdId)).map((t) => t.id));
  if (ids.some((id) => !known.has(id))) throw new TagChangeError('That tag no longer exists.');
}

/** Give a transaction these tags, in this order, each once. */
export async function setTransactionTags(
  db: MonarchyDb,
  householdId: Id,
  transactionId: Id,
  tagIds: readonly Id[],
): Promise<void> {
  const tx = db.transaction(['tags', 'transactions'], 'readwrite');
  try {
    const transaction = await tx.objectStore('transactions').get(transactionId);
    if (transaction?.householdId !== householdId) {
      throw new TagChangeError('That transaction no longer exists.');
    }
    await checkTags(tx.objectStore('tags'), householdId, tagIds);
    await tx.objectStore('transactions').put({ ...transaction, tagIds: [...new Set(tagIds)] });
    await tx.done;
  } catch (error) {
    abortQuietly(tx);
    throw error;
  }
}

/** Adds a tag to each of these transactions that lacks it, or takes it off them all; all or none. */
export async function setTagOnAll(
  db: MonarchyDb,
  householdId: Id,
  transactionIds: readonly Id[],
  tagId: Id,
  on: boolean,
): Promise<void> {
  const tx = db.transaction(['tags', 'transactions'], 'readwrite');
  try {
    await checkTags(tx.objectStore('tags'), householdId, [tagId]);
    const store = tx.objectStore('transactions');
    for (const id of new Set(transactionIds)) {
      const transaction = await store.get(id);
      if (transaction?.householdId !== householdId) {
        throw new TagChangeError(
          'Some of these transactions no longer exist. Nothing was changed.',
        );
      }
      const others = transaction.tagIds.filter((t) => t !== tagId);
      const tagIds = on
        ? transaction.tagIds.includes(tagId)
          ? transaction.tagIds
          : [...others, tagId]
        : others;
      await store.put({ ...transaction, tagIds });
    }
    await tx.done;
  } catch (error) {
    abortQuietly(tx);
    throw error;
  }
}
