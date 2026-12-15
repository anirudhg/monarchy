import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { openMonarchyDb } from './db';
import { listRecurringAnswers, saveRecurringAnswer } from './recurring';
import type { MonarchyDb } from './schema';

let counter = 0;
const opened: MonarchyDb[] = [];

afterEach(() => {
  for (const db of opened.splice(0)) db.close();
});

describe('recurring answers', () => {
  it('keeps whether a merchant is recurring, per household, by merchant key', async () => {
    const db = await openMonarchyDb(`recurring-${String(++counter)}`);
    opened.push(db);
    await saveRecurringAnswer(db, 'h1', 'Netflix', true);
    await saveRecurringAnswer(db, 'h1', 'CORNER  Shop', false);
    await saveRecurringAnswer(db, 'h2', 'Netflix', false);
    // A later answer replaces the earlier one.
    await saveRecurringAnswer(db, 'h1', 'corner shop', true);

    expect(await listRecurringAnswers(db, 'h1')).toEqual(
      new Map([
        ['corner shop', true],
        ['netflix', true],
      ]),
    );
    expect(await listRecurringAnswers(db, 'h2')).toEqual(new Map([['netflix', false]]));
  });
});
