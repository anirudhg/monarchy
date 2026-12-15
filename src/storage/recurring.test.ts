import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { openMonarchyDb } from './db';
import {
  listRecurringAnswers,
  listRecurringNames,
  saveRecurringAnswer,
  saveRecurringName,
} from './recurring';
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

  it('keeps a name for one of several amounts at a merchant, through later answers', async () => {
    const db = await openMonarchyDb(`recurring-${String(++counter)}`);
    opened.push(db);
    await saveRecurringName(db, 'h1', 'apple#299', ' iCloud ');
    await saveRecurringName(db, 'h2', 'apple#299', 'Other');
    expect(await listRecurringNames(db, 'h1')).toEqual(new Map([['apple#299', 'iCloud']]));
    // Naming one says it's recurring; answering again keeps its name.
    expect(await listRecurringAnswers(db, 'h1')).toEqual(new Map([['apple#299', true]]));
    await saveRecurringAnswer(db, 'h1', 'apple#299', false);
    expect(await listRecurringNames(db, 'h1')).toEqual(new Map([['apple#299', 'iCloud']]));
    expect(await listRecurringAnswers(db, 'h1')).toEqual(new Map([['apple#299', false]]));
    // An empty name takes it off.
    await saveRecurringName(db, 'h1', 'apple#299', '  ');
    expect(await listRecurringNames(db, 'h1')).toEqual(new Map());
  });
});
