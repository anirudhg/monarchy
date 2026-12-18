import type { CategoryTree } from './categories';
import type { Id } from './model';

/**
 * The bank's category → a built-in sub-category, for imports while AI is off
 * (decision 0011). Fixed and not shown in the app. Vague bank categories
 * ("Bills & Utilities", "Miscellaneous") are left out, so those transactions stay
 * uncategorized rather than filed wrong. Keys are compared ignoring case and spacing.
 */
export const BANK_CATEGORIES: Readonly<Record<string, string>> = {
  // Chase
  Groceries: 'groceries',
  'Food & Drink': 'restaurants-bars',
  Gas: 'gas',
  Automotive: 'auto-maintenance',
  Travel: 'travel-vacation',
  Entertainment: 'entertainment-recreation',
  Shopping: 'shopping',
  Personal: 'personal',
  Education: 'education',
  'Fees & Adjustments': 'financial-fees',

  // Amex (the extended export's "Group-Detail")
  'Merchandise & Supplies-Groceries': 'groceries',
  'Merchandise & Supplies-Clothing Stores': 'clothing',
  'Merchandise & Supplies-Electronics Stores': 'electronics',
  'Merchandise & Supplies-Department Stores': 'shopping',
  'Merchandise & Supplies-Hardware Supplies': 'home-improvement',
  'Merchandise & Supplies-Pharmacies': 'medical',
  'Restaurant-Restaurant': 'restaurants-bars',
  'Transportation-Taxis & Coach': 'taxi-ride-shares',
  'Transportation-Fuel': 'gas',
  'Transportation-Parking Charges': 'parking-tolls',
  'Transportation-Rail Services': 'public-transit',
  'Transportation-Auto Services': 'auto-maintenance',
  'Travel-Airline': 'travel-vacation',
  'Travel-Lodging': 'travel-vacation',
  'Travel-Travel Agencies': 'travel-vacation',
  'Travel-Vehicle Rental': 'car-rental',
  'Communications-Cable & Internet Comm': 'internet-cable',
  'Fees & Adjustments-Fees & Adjustments': 'financial-fees',
};

const comparable = (text: string) => text.trim().replace(/\s+/g, ' ').toLowerCase();

const BY_TEXT = new Map(
  Object.entries(BANK_CATEGORIES).map(([bank, key]) => [comparable(bank), key]),
);

/** The sub-category for a bank category, if the table has one and you haven't archived it. */
export function subcategoryForBank(
  bankCategory: string | null,
  tree: readonly CategoryTree[],
): Id | null {
  const key = bankCategory === null ? undefined : BY_TEXT.get(comparable(bankCategory));
  if (key === undefined) return null;
  for (const { category, subcategories } of tree) {
    if (category.archived) continue;
    const found = subcategories.find((s) => s.key === key && !s.archived);
    if (found) return found.id;
  }
  return null;
}

/**
 * The bank's sub-category for an uncategorized transaction AI won't categorize: AI is off, the
 * name can't be sent to it, or it was unsure (`answer` null). While AI is on and hasn't been asked
 * (`answer` undefined), it waits: AI decides first (decision 0011). null when the bank's category
 * has no clear match, or the transaction is already categorized.
 */
export function bankFallback(
  transaction: { bankCategory: string | null; subcategoryId: Id | null },
  ai: { on: boolean; askable: boolean; answer: Id | null | undefined },
  tree: readonly CategoryTree[],
): Id | null {
  if (transaction.subcategoryId !== null) return null;
  const aiWont = !ai.on || !ai.askable || ai.answer === null;
  return aiWont ? subcategoryForBank(transaction.bankCategory, tree) : null;
}
