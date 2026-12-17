import type { CategoryKind } from './model';

/**
 * Built-in categories seeded into every new household.
 *
 * The list approved in the "trimming the default categories" doc (Dec 2026):
 * started from Monarch Money's defaults (docs/research/categories.md), trimmed
 * and sized for AI filing. Schema v7 replaced every household's categories
 * with this list (decision 0013).
 *
 * Added since (schema v10, Dec 2026): Cash & Cash Equivalents and Home
 * Maintenance, both last in their categories.
 *
 * Keys are stable identifiers: never change or reuse one, including retired
 * keys (credit-card-payment, mortgage, rent, furniture-housewares, check,
 * balance-adjustments and others from before v7). Rename via `name`.
 */
export interface DefaultCategory {
  key: string;
  name: string;
  kind: CategoryKind;
  subcategories: readonly (readonly [key: string, name: string])[];
}

export const DEFAULT_CATEGORIES: readonly DefaultCategory[] = [
  {
    key: 'income',
    name: 'Income',
    kind: 'income',
    subcategories: [
      ['paychecks', 'Paychecks'],
      ['interest', 'Interest'],
      ['business-income', 'Business Income'],
      ['other-income', 'Other Income'],
      ['rsu-income', 'Equity'],
      ['rental-income', 'Rental Income'],
    ],
  },
  {
    key: 'housing',
    name: 'Housing',
    kind: 'expense',
    subcategories: [
      ['mortgage-rent', 'Mortgage & Rent'],
      ['home-improvement', 'Home Improvement'],
      ['hoa-fees', 'HOA Fees'],
      ['home-maintenance', 'Home Maintenance'],
    ],
  },
  {
    key: 'bills-utilities',
    name: 'Bills & Utilities',
    kind: 'expense',
    subcategories: [
      ['garbage', 'Garbage'],
      ['water', 'Water'],
      ['gas-electric', 'Gas & Electric'],
      ['internet-cable', 'Internet & Cable'],
      ['phone', 'Phone'],
    ],
  },
  {
    key: 'food-dining',
    name: 'Food & Dining',
    kind: 'expense',
    subcategories: [
      ['groceries', 'Groceries'],
      ['restaurants-bars', 'Restaurants & Bars'],
      ['coffee-shops', 'Coffee Shops'],
    ],
  },
  {
    key: 'auto-transport',
    name: 'Auto & Transport',
    kind: 'expense',
    subcategories: [
      ['auto-payment', 'Auto Payment'],
      ['gas', 'Gas'],
      ['auto-maintenance', 'Auto Maintenance'],
      ['parking-tolls', 'Parking & Tolls'],
      ['public-transit', 'Public Transit'],
      ['taxi-ride-shares', 'Taxi & Ride Shares'],
      ['car-rental', 'Car Rental'],
    ],
  },
  {
    key: 'children',
    name: 'Children',
    kind: 'expense',
    subcategories: [
      ['child-care', 'Child Care'],
      ['child-activities', 'Child Activities'],
    ],
  },
  {
    key: 'health-wellness',
    name: 'Health & Wellness',
    kind: 'expense',
    subcategories: [
      ['medical', 'Medical'],
      ['fitness', 'Fitness'],
      ['pregnancy-birth', 'Pregnancy & Birth'],
    ],
  },
  {
    key: 'shopping',
    name: 'Shopping',
    kind: 'expense',
    subcategories: [
      ['shopping', 'Shopping'],
      ['clothing', 'Clothing'],
      ['home', 'Home'],
      ['electronics', 'Electronics'],
    ],
  },
  {
    key: 'travel-lifestyle',
    name: 'Travel & Lifestyle',
    kind: 'expense',
    subcategories: [
      ['travel-vacation', 'Travel & Vacation'],
      ['entertainment-recreation', 'Entertainment & Recreation'],
      ['personal', 'Personal'],
      ['pets', 'Pets'],
    ],
  },
  {
    key: 'education',
    name: 'Education',
    kind: 'expense',
    subcategories: [['education', 'Education']],
  },
  {
    key: 'gifts-donations',
    name: 'Gifts & Donations',
    kind: 'expense',
    subcategories: [
      ['gifts', 'Gifts'],
      ['charity', 'Charity'],
    ],
  },
  {
    key: 'financial',
    name: 'Financial',
    kind: 'expense',
    subcategories: [
      ['loan-repayment', 'Loan Repayment'],
      ['financial-legal-services', 'Financial & Legal Services'],
      ['financial-fees', 'Financial Fees'],
      ['cash-atm', 'Cash & ATM'],
      ['insurance', 'Insurance'],
      ['taxes', 'Taxes'],
    ],
  },
  {
    key: 'other',
    name: 'Other',
    kind: 'expense',
    subcategories: [
      ['miscellaneous', 'Miscellaneous'],
      ['business-expenses', 'Business Expenses'],
    ],
  },
  {
    key: 'transfers',
    name: 'Transfers',
    kind: 'transfer',
    subcategories: [
      // Every move between your own accounts, card payments included: nets to about zero.
      ['transfer', 'Account Transfer'],
    ],
  },
  {
    key: 'savings',
    name: 'Savings',
    kind: 'saving',
    subcategories: [
      ['college-savings-529', 'College Savings (529)'],
      ['retirement', 'Retirement'],
      ['health-savings', 'Health Savings'],
      ['brokerage', 'Brokerage'],
      ['cash-equivalents', 'Cash & Cash Equivalents'],
    ],
  },
];
