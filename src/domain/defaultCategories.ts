import type { CategoryKind } from './model';

/**
 * Built-in categories seeded into every new household.
 *
 * Based on Monarch Money's default categories (Monarch's groups become our
 * categories, Monarch's categories become our sub-categories), plus the
 * Children additions from the product spec. Research and mapping notes:
 * docs/research/categories.md.
 *
 * Keys are stable identifiers: never change or reuse one. Rename via `name`.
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
    ],
  },
  {
    key: 'housing',
    name: 'Housing',
    kind: 'expense',
    subcategories: [
      ['mortgage', 'Mortgage'],
      ['rent', 'Rent'],
      ['home-improvement', 'Home Improvement'],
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
      ['public-transit', 'Public Transit'],
      ['gas', 'Gas'],
      ['auto-maintenance', 'Auto Maintenance'],
      ['parking-tolls', 'Parking & Tolls'],
      ['taxi-ride-shares', 'Taxi & Ride Shares'],
    ],
  },
  {
    key: 'children',
    name: 'Children',
    kind: 'expense',
    subcategories: [
      ['child-care', 'Child Care'],
      ['child-activities', 'Child Activities'],
      // Monarchy additions (product spec v1):
      ['diapers-baby-supplies', 'Diapers & Baby Supplies'],
      ['formula-baby-food', 'Formula & Baby Food'],
      ['baby-gear-nursery', 'Baby Gear & Nursery'],
      ['kids-clothing', 'Kids’ Clothing'],
      ['toys-books', 'Toys & Books'],
      ['kids-medical', 'Kids’ Medical'],
      ['pregnancy-birth', 'Pregnancy & Birth'],
    ],
  },
  {
    key: 'health-wellness',
    name: 'Health & Wellness',
    kind: 'expense',
    subcategories: [
      ['medical', 'Medical'],
      ['dentist', 'Dentist'],
      ['fitness', 'Fitness'],
    ],
  },
  {
    key: 'shopping',
    name: 'Shopping',
    kind: 'expense',
    subcategories: [
      ['shopping', 'Shopping'],
      ['clothing', 'Clothing'],
      ['furniture-housewares', 'Furniture & Housewares'],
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
      ['fun-money', 'Fun Money'],
    ],
  },
  {
    key: 'education',
    name: 'Education',
    kind: 'expense',
    subcategories: [
      ['student-loans', 'Student Loans'],
      ['education', 'Education'],
    ],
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
    key: 'business',
    name: 'Business',
    kind: 'expense',
    subcategories: [
      ['advertising-promotion', 'Advertising & Promotion'],
      ['business-utilities-communication', 'Business Utilities & Communication'],
      ['employee-wages-contract-labor', 'Employee Wages & Contract Labor'],
      ['business-travel-meals', 'Business Travel & Meals'],
      ['business-auto-expenses', 'Business Auto Expenses'],
      ['business-insurance', 'Business Insurance'],
      ['office-supplies-expenses', 'Office Supplies & Expenses'],
      ['office-rent', 'Office Rent'],
      ['postage-shipping', 'Postage & Shipping'],
    ],
  },
  {
    key: 'other',
    name: 'Other',
    kind: 'expense',
    subcategories: [
      ['check', 'Check'],
      ['miscellaneous', 'Miscellaneous'],
    ],
  },
  {
    key: 'transfers',
    name: 'Transfers',
    kind: 'transfer',
    subcategories: [
      // Every move between your own accounts, card payments included: nets to about zero.
      // ("credit-card-payment" was merged into it in schema v4; never reuse that key.)
      ['transfer', 'Account Transfer'],
      ['balance-adjustments', 'Balance Adjustments'],
      // Monarchy addition: counts as saving, not spending (product spec v1).
      ['college-savings-529', 'College Savings (529)'],
    ],
  },
];
