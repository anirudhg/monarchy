# Category research: Monarch defaults → Monarchy

**Status: needs verification.** Monarch's help site (help.monarch.com, "Default Categories") was
unreachable from the build environment. The list was rebuilt from memory of Monarch's defaults,
cross-checked against partial search results (Income: Paychecks, Interest, Business Income;
groups including Auto & Transport, Housing, Bills & Utilities, Food & Dining, Travel & Lifestyle,
Shopping, Health & Wellness; Utilities split into Gas & Electric, Water, Garbage, Internet & Cable,
Phone; Food & Dining = Groceries, Restaurants & Bars, Coffee Shops; Gifts & Donations = Charity, Gifts).
**To verify:** compare against Monarch → Settings → Categories, or the help article, and fix
`src/domain/defaultCategories.ts`. Keys must not change once real data exists.

## Mapping

Monarch **group** → Monarchy **category**. Monarch **category** → Monarchy **sub-category**.

| Monarchy category  | Kind     | Sub-categories                                                                                                                                                                                                                 |
| ------------------ | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Income             | income   | Paychecks, Interest, Business Income, Other Income                                                                                                                                                                             |
| Housing            | expense  | Mortgage, Rent, Home Improvement                                                                                                                                                                                               |
| Bills & Utilities  | expense  | Garbage, Water, Gas & Electric, Internet & Cable, Phone                                                                                                                                                                        |
| Food & Dining      | expense  | Groceries, Restaurants & Bars, Coffee Shops                                                                                                                                                                                    |
| Auto & Transport   | expense  | Auto Payment, Public Transit, Gas, Auto Maintenance, Parking & Tolls, Taxi & Ride Shares                                                                                                                                       |
| Children           | expense  | Child Care, Child Activities, **+ Diapers & Baby Supplies, Formula & Baby Food, Baby Gear & Nursery, Kids' Clothing, Toys & Books, Kids' Medical, Pregnancy & Birth**                                                          |
| Health & Wellness  | expense  | Medical, Dentist, Fitness                                                                                                                                                                                                      |
| Shopping           | expense  | Shopping, Clothing, Furniture & Housewares, Electronics                                                                                                                                                                        |
| Travel & Lifestyle | expense  | Travel & Vacation, Entertainment & Recreation, Personal, Pets, Fun Money                                                                                                                                                       |
| Education          | expense  | Student Loans, Education                                                                                                                                                                                                       |
| Gifts & Donations  | expense  | Gifts, Charity                                                                                                                                                                                                                 |
| Financial          | expense  | Loan Repayment, Financial & Legal Services, Financial Fees, Cash & ATM, Insurance, Taxes                                                                                                                                       |
| Business           | expense  | Advertising & Promotion, Business Utilities & Communication, Employee Wages & Contract Labor, Business Travel & Meals, Business Auto Expenses, Business Insurance, Office Supplies & Expenses, Office Rent, Postage & Shipping |
| Other              | expense  | Check, Miscellaneous                                                                                                                                                                                                           |
| Transfers          | transfer | Transfer, Credit Card Payment, Balance Adjustments, **+ College Savings (529)**                                                                                                                                                |

Bold = Monarchy additions from the product spec. 13 expense categories, 53 Monarch sub-categories.

## Notes

- Monarch's "Uncategorized" isn't a category here: an uncategorized transaction has `subcategoryId: null`.
- Monarch excludes Transfer and Credit Card Payment from budgets and cash flow. Here, the whole
  Transfers category (`kind: 'transfer'`) is excluded from income and spending.
- College Savings (529) is a transfer, so it shows up as saved, not spent (spec).
- Open question: does the user want the Business category? It can be archived.
