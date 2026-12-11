import type { Id } from '../domain/model';
import type { UsageCounts, UsageEvent } from '../domain/usage';
import type { MonarchyDb } from './schema';

/** Add to a household's on-device usage counts. Never sent anywhere. */
export async function addUsage(
  db: MonarchyDb,
  householdId: Id,
  counts: UsageCounts,
): Promise<void> {
  const tx = db.transaction('usage', 'readwrite');
  // Object.entries widens keys to string; UsageCounts only has UsageEvent keys.
  for (const [event, n] of Object.entries(counts) as [UsageEvent, number][]) {
    const existing = await tx.store.get([householdId, event]);
    await tx.store.put({ householdId, event, count: (existing?.count ?? 0) + n });
  }
  await tx.done;
}

export async function listUsage(db: MonarchyDb, householdId: Id): Promise<UsageCounts> {
  const range = IDBKeyRange.bound([householdId, ''], [householdId, '￿']);
  const rows = await db.getAll('usage', range);
  return Object.fromEntries(rows.map((r) => [r.event, r.count]));
}
