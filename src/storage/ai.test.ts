import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CategorySource, Transaction } from '../domain/model';
import { minor } from '../domain/money';
import {
  ACCURACY_SAMPLE,
  categorizeWithAi,
  checkAccuracy,
  countAskable,
  countCheckable,
  countUncategorized,
} from './ai';
import { openMonarchyDb } from './db';
import { ensureHousehold, listCategoryTree, type Deps } from './households';
import type { MonarchyDb } from './schema';
import { saveApiKey, SettingsError } from './settings';
import { listUsage } from './usage';

const KEY = 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123456789-WXYZ';
let counter = 0;
const opened: MonarchyDb[] = [];

afterEach(() => {
  for (const db of opened.splice(0)) db.close();
});

const noProgress = () => undefined;

const deps: Deps = {
  clock: { now: () => new Date('2026-12-12T10:00:00Z') },
  ids: {
    newId: (() => {
      let n = 0;
      return () => `id-${String(++n)}`;
    })(),
  },
};

async function setup({ key = true } = {}) {
  const db = await openMonarchyDb(`ai-${String(++counter)}`);
  opened.push(db);
  const household = await ensureHousehold(db, deps);
  if (key) await saveApiKey(db, household.id, KEY);
  const tree = await listCategoryTree(db, household.id);
  const sub = (key: string) => {
    const found = tree.flatMap((t) => t.subcategories).find((s) => s.key === key);
    if (!found) throw new Error(`no ${key}`);
    return found.id;
  };
  const add = (
    id: string,
    merchant: string,
    filed: { subcategoryId: string; source: CategorySource } | null = null,
  ) => {
    const t: Transaction = {
      id,
      householdId: household.id,
      accountId: 'a1',
      importId: 'i1',
      date: '2026-12-01',
      amount: minor(-2500),
      currency: 'USD',
      description: merchant.toUpperCase(),
      merchant,
      bankCategory: 'Merchandise',
      subcategoryId: filed?.subcategoryId ?? null,
      categorySource: filed?.source ?? null,
      oneOff: false,
      note: null,
      dedupKey: id,
      createdAt: `2026-12-01T00:00:0${id.slice(-1)}Z`,
    };
    return db.add('transactions', t);
  };
  return { db, household, sub, add };
}

/** A fake Claude that answers from a merchant → code table, and records what it was sent. */
function fakeClaude(table: Record<string, string>) {
  const sent: { merchants: { i: number; merchant: string }[]; examples: unknown[] }[] = [];
  const send = vi.fn((_key: string, body: string, onText: (text: string) => void) => {
    const request = JSON.parse(body) as { messages: { content: string }[] };
    const content = JSON.parse(request.messages[0]?.content ?? '{}') as (typeof sent)[number];
    sent.push(content);
    const answers = content.merchants.map(({ i, merchant }) => ({
      i,
      pick: table[merchant] ?? 'unsure',
    }));
    // The reply arrives in two parts: the first answer, then the rest.
    const text = JSON.stringify({ answers });
    onText(text.slice(0, text.indexOf('}') + 1));
    onText(text);
    return Promise.resolve({
      stop_reason: 'end_turn',
      content: [{ type: 'text', text: JSON.stringify({ answers }) }],
    });
  });
  return { send, sent };
}

describe('categorizeWithAi', () => {
  it('asks once per merchant and marks its picks as AI’s', async () => {
    const { db, household, sub, add } = await setup();
    await add('t1', 'Costco');
    await add('t2', 'COSTCO ');
    await add('t3', 'Zelle');
    await add('t4', 'Safeway', { subcategoryId: sub('groceries'), source: 'user' });
    const claude = fakeClaude({ Costco: 'groceries' });

    expect(await countUncategorized(db, household.id)).toBe(3);
    const result = await categorizeWithAi(db, household.id, noProgress, {
      ...deps,
      send: claude.send,
    });

    expect(result).toEqual({ categorized: 2, unsure: 1 });
    expect(claude.sent[0]?.merchants.map((m) => m.merchant)).toEqual(['Costco', 'Zelle']);
    const t1 = await db.get('transactions', 't1');
    expect(t1).toMatchObject({ subcategoryId: sub('groceries'), categorySource: 'llm' });
    expect(await db.get('transactions', 't3')).toMatchObject({ subcategoryId: null });
    expect(await countUncategorized(db, household.id)).toBe(1);
  });

  it('never asks about a merchant again, even one it was unsure of', async () => {
    const { db, household, add } = await setup();
    await add('t1', 'Costco');
    await add('t2', 'Zelle');
    const claude = fakeClaude({ Costco: 'groceries' });
    await categorizeWithAi(db, household.id, noProgress, { ...deps, send: claude.send });

    await add('t3', 'Costco');
    await add('t4', 'Zelle');
    const result = await categorizeWithAi(db, household.id, noProgress, {
      ...deps,
      send: claude.send,
    });
    expect(claude.send).toHaveBeenCalledTimes(1);
    // Both Zelle payments stay uncategorized.
    expect(result).toEqual({ categorized: 1, unsure: 2 });
    expect(await db.get('transactions', 't3')).toMatchObject({ categorySource: 'llm' });
  });

  it('sends your own picks and your rules’ as examples, never AI’s', async () => {
    const { db, household, sub, add } = await setup();
    await add('t1', 'Safeway', { subcategoryId: sub('groceries'), source: 'user' });
    await add('t2', 'Amazon', { subcategoryId: sub('shopping'), source: 'rule' });
    await add('t3', 'Etsy', { subcategoryId: sub('shopping'), source: 'llm' });
    await add('t4', 'Costco');
    const claude = fakeClaude({});
    await categorizeWithAi(db, household.id, noProgress, { ...deps, send: claude.send });
    expect(claude.sent[0]?.examples).toEqual([
      { merchant: 'Amazon', pick: 'shopping' },
      { merchant: 'Safeway', pick: 'groceries' },
    ]);
  });

  it('doesn’t call Claude when there’s nothing new to ask', async () => {
    const { db, household, sub, add } = await setup();
    await add('t1', 'Safeway', { subcategoryId: sub('groceries'), source: 'user' });
    const claude = fakeClaude({});
    expect(
      await categorizeWithAi(db, household.id, noProgress, { ...deps, send: claude.send }),
    ).toEqual({
      categorized: 0,
      unsure: 0,
    });
    expect(claude.send).not.toHaveBeenCalled();
  });

  it('reports progress as answers arrive', async () => {
    const { db, household, add } = await setup();
    await add('t1', 'Costco');
    await add('t2', 'Zelle');
    await add('t3', 'Etsy');
    const progress: unknown[] = [];
    await categorizeWithAi(db, household.id, (p) => progress.push(p), {
      ...deps,
      send: fakeClaude({}).send,
    });
    expect(progress).toEqual([
      { done: 0, total: 3 },
      { done: 1, total: 3 },
      { done: 3, total: 3 },
      { done: 3, total: 3 },
    ]);
  });

  it('counts the uncategorized transactions AI hasn’t tried yet', async () => {
    const { db, household, sub, add } = await setup();
    await add('t1', 'Costco');
    await add('t2', 'Zelle');
    await add('t3', 'Safeway', { subcategoryId: sub('groceries'), source: 'user' });
    expect(await countAskable(db, household.id)).toBe(2);
    // Zelle comes back unsure: still uncategorized, but AI has tried it.
    await categorizeWithAi(db, household.id, noProgress, {
      ...deps,
      send: fakeClaude({ Costco: 'groceries' }).send,
    });
    expect(await countUncategorized(db, household.id)).toBe(1);
    expect(await countAskable(db, household.id)).toBe(0);
    await add('t4', 'Etsy');
    expect(await countAskable(db, household.id)).toBe(1);
  });

  it('needs a key', async () => {
    const { db, household, add } = await setup({ key: false });
    await add('t1', 'Costco');
    await expect(
      categorizeWithAi(db, household.id, noProgress, { ...deps, send: fakeClaude({}).send }),
    ).rejects.toThrow(SettingsError);
  });
});

describe('AI usage counts', () => {
  it('counts what AI categorized and what it was unsure of', async () => {
    const { db, household, add } = await setup();
    await add('t1', 'Costco');
    await add('t2', 'Zelle');
    await categorizeWithAi(db, household.id, noProgress, {
      ...deps,
      send: fakeClaude({ Costco: 'groceries' }).send,
    });
    expect(await listUsage(db, household.id)).toMatchObject({
      'ai.categorized': 1,
      'ai.unsure': 1,
    });
  });
});

describe('checkAccuracy', () => {
  it('asks about merchants you filed, never shows AI their own answer, and changes nothing', async () => {
    const { db, household, sub, add } = await setup();
    await add('t1', 'Safeway', { subcategoryId: sub('groceries'), source: 'user' });
    await add('t2', 'Amazon', { subcategoryId: sub('shopping'), source: 'rule' });
    // Your answer for a merchant is the one you used most.
    await add('t3', 'Target', { subcategoryId: sub('shopping'), source: 'user' });
    await add('t4', 'TARGET', { subcategoryId: sub('shopping'), source: 'user' });
    await add('t5', 'Target', { subcategoryId: sub('home'), source: 'user' });
    // Not checked: AI's own picks, and uncategorized ones.
    await add('t6', 'Etsy', { subcategoryId: sub('shopping'), source: 'llm' });
    await add('t7', 'Costco');
    const before = await db.getAll('transactions');
    const claude = fakeClaude({ Safeway: 'groceries', Amazon: 'electronics' });

    expect(await countCheckable(db, household.id)).toBe(3);
    const progress: unknown[] = [];
    const result = await checkAccuracy(db, household.id, (p) => progress.push(p), {
      ...deps,
      send: claude.send,
    });

    expect(result).toEqual({
      total: 3,
      agreed: 1,
      unsure: 1,
      misses: [{ merchant: 'Amazon', yours: sub('shopping'), ai: sub('electronics') }],
    });
    const asked = claude.sent[0]?.merchants.map((m) => m.merchant) ?? [];
    expect([...asked].sort()).toEqual(['Amazon', 'Safeway', 'Target']);
    // Its examples never include a merchant it's being asked about.
    expect(claude.sent[0]?.examples).toEqual([]);
    expect(progress.at(-1)).toEqual({ done: 3, total: 3 });
    expect(await db.getAll('transactions')).toEqual(before);
    expect(await db.getAll('aiAnswers')).toEqual([]);
  });

  it('checks up to 200 merchants, with examples from outside each request', async () => {
    const { db, household, sub, add } = await setup();
    for (let n = 0; n < 250; n++) {
      await add(`m${String(n).padStart(3, '0')}`, `Shop ${String(n)}`, {
        subcategoryId: sub('shopping'),
        source: 'user',
      });
    }
    const claude = fakeClaude({});
    expect(await countCheckable(db, household.id)).toBe(ACCURACY_SAMPLE);
    const result = await checkAccuracy(db, household.id, noProgress, {
      ...deps,
      send: claude.send,
    });
    expect(result.total).toBe(200);
    expect(claude.send).toHaveBeenCalledTimes(2);
    for (const request of claude.sent) {
      const asked = new Set(request.merchants.map((m) => m.merchant));
      const examples = request.examples as { merchant: string }[];
      expect(examples.length).toBeGreaterThan(0);
      expect(examples.some((e) => asked.has(e.merchant))).toBe(false);
    }
  });

  it('needs a key', async () => {
    const { db, household } = await setup({ key: false });
    await expect(checkAccuracy(db, household.id)).rejects.toBeInstanceOf(SettingsError);
  });
});
