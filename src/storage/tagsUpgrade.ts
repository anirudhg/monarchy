import { ONE_OFF_TAG } from '../domain/tags';
import type { UpgradeTx } from './schema';

/** v14: the old one-off mark becomes the One-off tag (decision 0031). */
export async function oneOffToTag(tx: UpgradeTx): Promise<void> {
  const transactions = tx.objectStore('transactions');
  for (const stored of await transactions.getAll()) {
    // Read in the v13 shape, which today's type no longer describes.
    const { oneOff, ...rest } = stored as Omit<typeof stored, 'tagIds'> & {
      oneOff?: boolean;
      tagIds?: string[];
    };
    const tagIds = new Set(rest.tagIds ?? []);
    if (oneOff === true) tagIds.add(ONE_OFF_TAG);
    await transactions.put({ ...rest, tagIds: [...tagIds] });
  }
}
