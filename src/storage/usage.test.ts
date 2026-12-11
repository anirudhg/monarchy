import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { openMonarchyDb } from './db';
import type { MonarchyDb } from './schema';
import { addUsage, listUsage } from './usage';

let counter = 0;
const opened: MonarchyDb[] = [];

afterEach(() => {
  for (const db of opened.splice(0)) db.close();
});

describe('usage counts', () => {
  it('adds up counts per household', async () => {
    const db = await openMonarchyDb(`usage-${String(++counter)}`);
    opened.push(db);
    await addUsage(db, 'h1', { 'rule.created': 1, 'rule.choice.all': 1 });
    await addUsage(db, 'h1', { 'rule.created': 1, 'rule.edit.moved': 4 });
    await addUsage(db, 'h2', { 'rule.created': 1 });

    expect(await listUsage(db, 'h1')).toEqual({
      'rule.created': 2,
      'rule.choice.all': 1,
      'rule.edit.moved': 4,
    });
    expect(await listUsage(db, 'h2')).toEqual({ 'rule.created': 1 });
  });
});
