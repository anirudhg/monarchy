import type { Id } from '../domain/model';
import { merchantKey } from '../domain/merchantKey';
import type { MonarchyDb } from './schema';

/** What you said about each merchant, by merchant key: true is recurring, false is not. */
export async function listRecurringAnswers(
  db: MonarchyDb,
  householdId: Id,
): Promise<Map<string, boolean>> {
  const answers = await db.getAll(
    'recurringAnswers',
    IDBKeyRange.bound([householdId, ''], [householdId, '￿']),
  );
  return new Map(answers.map((a) => [a.merchantKey, a.recurring]));
}

/** Keeps your answer for a merchant, replacing any earlier one. */
export async function saveRecurringAnswer(
  db: MonarchyDb,
  householdId: Id,
  merchant: string,
  recurring: boolean,
  now: Date = new Date(),
): Promise<void> {
  await db.put('recurringAnswers', {
    householdId,
    merchantKey: merchantKey(merchant),
    recurring,
    answeredAt: now.toISOString(),
  });
}
