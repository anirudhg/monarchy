import type { Subcategory } from '../domain/model';
import type { UpgradeTx } from './schema';

export const ACCOUNT_TRANSFER_NAME = 'Account Transfer';

/**
 * Migration v4: one sub-category, Account Transfer, for every move between
 * your own accounts (card payments included), so it nets to about zero.
 *
 * Per household: Credit Card Payment's transactions move into Transfer and
 * Credit Card Payment is deleted (or, if Transfer was deleted, it becomes
 * Transfer). Transfer is renamed Account Transfer unless you renamed it or a
 * sibling already has that name.
 */
export async function mergeAccountTransfer(tx: UpgradeTx): Promise<void> {
  const subcategories = tx.objectStore('subcategories');
  const transactions = tx.objectStore('transactions');
  const all = await subcategories.getAll();
  const households = new Set(
    all
      .filter((s) => s.key === 'transfer' || s.key === 'credit-card-payment')
      .map((s) => s.householdId),
  );

  for (const householdId of households) {
    const mine = all.filter((s) => s.householdId === householdId);
    const transfer = mine.find((s) => s.key === 'transfer');
    const cardPayment = mine.find((s) => s.key === 'credit-card-payment');

    let target: Subcategory;
    let defaultName: string;
    if (transfer && cardPayment) {
      const moving = await transactions
        .index('householdId_subcategoryId')
        .getAll([householdId, cardPayment.id]);
      for (const t of moving) await transactions.put({ ...t, subcategoryId: transfer.id });
      await subcategories.delete(cardPayment.id);
      target = { ...transfer, archived: transfer.archived && cardPayment.archived };
      defaultName = 'Transfer';
    } else if (cardPayment) {
      target = { ...cardPayment, key: 'transfer' };
      defaultName = 'Credit Card Payment';
    } else if (transfer) {
      target = transfer;
      defaultName = 'Transfer';
    } else {
      continue;
    }

    const nameTaken = mine.some(
      (s) =>
        s.categoryId === target.categoryId &&
        s.id !== target.id &&
        s.id !== cardPayment?.id &&
        s.name.toLowerCase() === ACCOUNT_TRANSFER_NAME.toLowerCase(),
    );
    if (target.name === defaultName && !nameTaken)
      target = { ...target, name: ACCOUNT_TRANSFER_NAME };
    await subcategories.put(target);
  }
}
