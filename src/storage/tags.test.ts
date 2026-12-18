import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import type { Transaction } from '../domain/model';
import { minor } from '../domain/money';
import { ONE_OFF_TAG } from '../domain/tags';
import { NO_FILTER } from '../domain/transactionFilter';
import { openMonarchyDb } from './db';
import { ensureHousehold, listCategoryTree, type Deps } from './households';
import { listRules, saveRule, type RuleInput } from './rules';
import { getSavedReports, saveReport } from './settings';
import type { MonarchyDb } from './schema';
import {
  createTag,
  deleteTag,
  listTags,
  renameTag,
  setTagOnAll,
  setTransactionTags,
  TagChangeError,
} from './tags';

let counter = 0;
const opened: MonarchyDb[] = [];

afterEach(() => {
  for (const db of opened.splice(0)) db.close();
});

function fakeDeps(): Deps {
  let n = 0;
  let minute = 0;
  return {
    clock: { now: () => new Date(Date.UTC(2026, 11, 10, 12, minute++)) },
    ids: { newId: () => `id-${String(++n)}` },
  };
}

async function setup() {
  const deps = fakeDeps();
  const db = await openMonarchyDb(`tags-${String(++counter)}`);
  opened.push(db);
  const household = await ensureHousehold(db, deps);
  const tree = await listCategoryTree(db, household.id);
  const sub = (key: string) => {
    const found = tree.flatMap((t) => t.subcategories).find((s) => s.key === key);
    if (!found) throw new Error(`no ${key}`);
    return found.id;
  };
  return { db, household, deps, sub };
}

function transaction(id: string, householdId: string, merchant: string): Transaction {
  return {
    id,
    householdId,
    accountId: 'a1',
    importId: 'i1',
    date: '2026-12-01',
    amount: minor(-2500),
    currency: 'USD',
    description: merchant.toUpperCase(),
    merchant,
    bankCategory: null,
    subcategoryId: null,
    categorySource: null,
    tagIds: [],
    note: null,
    dedupKey: id,
    createdAt: '2026-12-01T00:00:00Z',
  };
}

function input(
  text: string,
  subcategoryId: string | null,
  extra: Partial<RuleInput> = {},
): RuleInput {
  return {
    field: 'merchant',
    match: 'contains',
    text,
    minAmount: null,
    maxAmount: null,
    fromDate: null,
    toDate: null,
    subcategoryId,
    ...extra,
  };
}

const names = async (db: MonarchyDb, householdId: string) =>
  (await listTags(db, householdId)).map((t) => t.name);

describe('tags', () => {
  it('starts with One-off, built in', async () => {
    const { db, household } = await setup();
    expect(await listTags(db, household.id)).toEqual([
      { id: ONE_OFF_TAG, householdId: household.id, name: 'One-off', key: 'one-off' },
    ]);
  });

  it('makes tags with tidy, unique names, sorted after One-off', async () => {
    const { db, household, deps } = await setup();
    const kids = await createTag(db, household.id, '  Kids   stuff ', deps);
    expect(kids).toEqual({ id: kids.id, householdId: household.id, name: 'Kids stuff' });
    expect(kids).not.toHaveProperty('key');
    await createTag(db, household.id, 'Japan trip', deps);
    expect(await names(db, household.id)).toEqual(['One-off', 'Japan trip', 'Kids stuff']);

    await expect(createTag(db, household.id, 'kids STUFF', deps)).rejects.toThrow(
      'You already have a tag called Kids stuff.',
    );
    await expect(createTag(db, household.id, 'one-off', deps)).rejects.toThrow(TagChangeError);
    await expect(createTag(db, household.id, '   ', deps)).rejects.toThrow('Enter a name.');
    await expect(createTag(db, household.id, 'x'.repeat(41), deps)).rejects.toThrow(
      'Keep the name to 40 characters or fewer.',
    );
  });

  it('renames any tag, One-off too', async () => {
    const { db, household, deps } = await setup();
    const kids = await createTag(db, household.id, 'Kids', deps);
    await renameTag(db, household.id, ONE_OFF_TAG, 'Unusual');
    await renameTag(db, household.id, kids.id, 'Children');
    expect(await names(db, household.id)).toEqual(['Unusual', 'Children']);
    await expect(renameTag(db, household.id, kids.id, 'unusual')).rejects.toThrow(
      'You already have a tag called Unusual.',
    );
    // The same tag may keep its name in another case.
    await renameTag(db, household.id, kids.id, 'children');
    await expect(renameTag(db, household.id, 'nope', 'X')).rejects.toThrow(
      'That tag no longer exists.',
    );
  });

  it('deletes a tag from transactions and rules, and a rule left with nothing to do', async () => {
    const { db, household, deps, sub } = await setup();
    const kids = await createTag(db, household.id, 'Kids', deps);
    const toys = await createTag(db, household.id, 'Toys', deps);
    await db.add('transactions', {
      ...transaction('t1', household.id, 'Lego'),
      tagIds: [kids.id, toys.id],
    });
    const both = await saveRule(
      db,
      household.id,
      input('lego', null, { tagIds: [kids.id, toys.id] }),
      [],
      deps,
    );
    const filing = await saveRule(
      db,
      household.id,
      input('crib', sub('shopping'), { tagIds: [kids.id] }),
      [],
      deps,
    );
    const onlyKids = await saveRule(
      db,
      household.id,
      input('daycare', null, { tagIds: [kids.id] }),
      [],
      deps,
    );

    await deleteTag(db, household.id, kids.id);

    expect(await names(db, household.id)).toEqual(['One-off', 'Toys']);
    expect((await db.get('transactions', 't1'))?.tagIds).toEqual([toys.id]);
    const rules = await listRules(db, household.id);
    expect(rules.map((r) => r.id).sort()).toEqual([both.id, filing.id].sort());
    expect(rules.find((r) => r.id === both.id)?.tagIds).toEqual([toys.id]);
    expect(rules.find((r) => r.id === filing.id)).not.toHaveProperty('tagIds');
    expect(onlyKids.id).not.toBe(both.id);

    await expect(deleteTag(db, household.id, ONE_OFF_TAG)).rejects.toThrow(
      'One-off is built in, so it can’t be deleted.',
    );
  });

  it('takes a deleted tag out of saved report filters', async () => {
    const { db, household, deps } = await setup();
    const kids = await createTag(db, household.id, 'Kids', deps);
    await saveReport(db, household.id, 'trends', {
      filter: { ...NO_FILTER, onlyTags: [kids.id], leaveOutTags: [ONE_OFF_TAG, kids.id] },
    });
    await deleteTag(db, household.id, kids.id);
    expect((await getSavedReports(db, household.id)).trends?.filter).toEqual({
      ...NO_FILTER,
      leaveOutTags: [ONE_OFF_TAG],
    });
  });

  it('sets a transaction’s tags, only to tags that exist, in its own household', async () => {
    const { db, household, deps } = await setup();
    const kids = await createTag(db, household.id, 'Kids', deps);
    await db.add('transactions', transaction('t1', household.id, 'Lego'));
    await setTransactionTags(db, household.id, 't1', [kids.id, ONE_OFF_TAG, kids.id]);
    expect((await db.get('transactions', 't1'))?.tagIds).toEqual([kids.id, ONE_OFF_TAG]);

    await expect(setTransactionTags(db, household.id, 't1', ['gone'])).rejects.toThrow(
      'That tag no longer exists.',
    );
    await expect(setTransactionTags(db, 'other', 't1', [])).rejects.toThrow(
      'That transaction no longer exists.',
    );
    expect((await db.get('transactions', 't1'))?.tagIds).toEqual([kids.id, ONE_OFF_TAG]);
  });

  it('keeps each household’s tags apart', async () => {
    const { db, household, deps } = await setup();
    await createTag(db, household.id, 'Kids', deps);
    expect(await names(db, 'other')).toEqual(['One-off']);
  });
});

describe('rules that tag', () => {
  it('saves a rule that only tags, and adds its tags to the past matches you chose', async () => {
    const { db, household, deps } = await setup();
    const kids = await createTag(db, household.id, 'Kids', deps);
    await db.add('transactions', {
      ...transaction('t1', household.id, 'Lego'),
      tagIds: [ONE_OFF_TAG],
    });
    const rule = await saveRule(
      db,
      household.id,
      input('lego', null, { tagIds: [kids.id] }),
      [{ transactionId: 't1', add: [kids.id] }],
      deps,
    );
    expect(rule).toMatchObject({ subcategoryId: null, tagIds: [kids.id] });
    expect(await db.get('transactions', 't1')).toMatchObject({
      tagIds: [ONE_OFF_TAG, kids.id],
      subcategoryId: null,
    });
  });

  it('refuses a rule with no category and no tag, or a tag that’s gone', async () => {
    const { db, household, deps } = await setup();
    await expect(saveRule(db, household.id, input('lego', null), [], deps)).rejects.toThrow(
      'Choose a category or a tag.',
    );
    await expect(
      saveRule(db, household.id, input('lego', null, { tagIds: ['gone'] }), [], deps),
    ).rejects.toThrow('That tag no longer exists.');
    expect(await listRules(db, household.id)).toEqual([]);
  });
});

describe('setTagOnAll', () => {
  it('adds a tag to every one that lacks it, or takes it off all of them', async () => {
    const { db, household } = await setup();
    const kids = await createTag(db, household.id, 'Kids');
    await db.add('transactions', {
      ...transaction('t1', household.id, 'Target'),
      tagIds: [kids.id],
    });
    await db.add('transactions', transaction('t2', household.id, 'Lyft'));
    await db.add('transactions', transaction('t3', household.id, 'Chewy'));

    await setTagOnAll(db, household.id, ['t1', 't2'], ONE_OFF_TAG, true);
    await setTagOnAll(db, household.id, ['t1', 't2'], kids.id, true);
    expect((await db.get('transactions', 't1'))?.tagIds).toEqual([kids.id, ONE_OFF_TAG]);
    expect((await db.get('transactions', 't2'))?.tagIds).toEqual([ONE_OFF_TAG, kids.id]);

    await setTagOnAll(db, household.id, ['t1', 't2'], kids.id, false);
    expect((await db.get('transactions', 't1'))?.tagIds).toEqual([ONE_OFF_TAG]);
    expect((await db.get('transactions', 't2'))?.tagIds).toEqual([ONE_OFF_TAG]);
    // Only those picked.
    expect((await db.get('transactions', 't3'))?.tagIds).toEqual([]);
  });

  it('changes nothing for a tag or transaction that’s gone', async () => {
    const { db, household } = await setup();
    await db.add('transactions', transaction('t1', household.id, 'Target'));
    await expect(setTagOnAll(db, household.id, ['t1'], 'gone', true)).rejects.toThrow(
      'That tag no longer exists.',
    );
    await expect(setTagOnAll(db, household.id, ['t1', 'gone'], ONE_OFF_TAG, true)).rejects.toThrow(
      'Some of these transactions no longer exist. Nothing was changed.',
    );
    expect((await db.get('transactions', 't1'))?.tagIds).toEqual([]);
  });
});
