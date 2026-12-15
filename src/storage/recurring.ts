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

/** Names you gave to one of several amounts at a merchant, by key ("apple#299"). */
export async function listRecurringNames(
  db: MonarchyDb,
  householdId: Id,
): Promise<Map<string, string>> {
  const answers = await db.getAll(
    'recurringAnswers',
    IDBKeyRange.bound([householdId, ''], [householdId, '￿']),
  );
  return new Map(answers.flatMap((a) => (a.name ? [[a.merchantKey, a.name] as const] : [])));
}

/** Keeps your answer for a merchant, replacing any earlier one but keeping its name. */
export async function saveRecurringAnswer(
  db: MonarchyDb,
  householdId: Id,
  merchant: string,
  recurring: boolean,
  now: Date = new Date(),
): Promise<void> {
  const key = merchantKey(merchant);
  const tx = db.transaction('recurringAnswers', 'readwrite');
  const before = await tx.store.get([householdId, key]);
  await tx.store.put({
    ...before,
    householdId,
    merchantKey: key,
    recurring,
    answeredAt: now.toISOString(),
  });
  await tx.done;
}

/**
 * Names one of several amounts at a merchant, which says it's recurring; an empty name takes
 * the name off.
 */
export async function saveRecurringName(
  db: MonarchyDb,
  householdId: Id,
  key: string,
  name: string,
  now: Date = new Date(),
): Promise<void> {
  const tx = db.transaction('recurringAnswers', 'readwrite');
  const before = await tx.store.get([householdId, key]);
  const kept = before ?? {
    householdId,
    merchantKey: key,
    recurring: true,
    answeredAt: now.toISOString(),
  };
  const trimmed = name.trim();
  const next = { ...kept, recurring: trimmed === '' ? kept.recurring : true };
  if (trimmed === '') delete next.name;
  else next.name = trimmed;
  await tx.store.put(next);
  await tx.done;
}
