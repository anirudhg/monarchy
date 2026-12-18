# Requirements

The source of truth is the product spec, **Monarchy product spec v1.1 (2026-12-09)**:
https://claude.ai/artifact/UvNkPeo1wQ2PGhdFVpENzC. This file summarizes it for day-to-day work,
plus the technical requirements agreed in chat. If they disagree, the spec wins; then update this file.

## Goal

Produce a reliable baseline of **what a year of life costs and where the money goes**, calmly
and without shame. Simulation (retirement, college, job changes) comes later.

## Users

- v1: one user. Later: a partner in the same household; friends in separate households.
- Every record belongs to a household from day one.

## Privacy

- P1. No financial data goes over the internet or into any server database. Everything lives on the device.
- P2. **The one exception:** optional AI categorization may send _only what the README's
  [What AI sees](../README.md#what-ai-sees) lists_ (merchant names, the bank's category, and past
  filings as examples) to the Anthropic API. Off until you add a key. See decisions
  [0008](decisions/0008-ai-categorization-privacy-exception.md) and
  [0012](decisions/0012-ai-past-filings-as-examples.md).
- P3. Backups are out of scope for now. Losing data with a lost phone is accepted.
- P4. The app's address is shared with any other GitHub Pages site on the account. See
  [decision 0009](decisions/0009-shared-github-pages-origin.md).

## Getting data in

- D1. Manual CSV upload only, from Chase checking, Chase credit cards and Amex credit cards. One parser each.
- D2. The first import covers about 2 years; after that, roughly monthly and irregular.
- D3. Overlapping files never double-count. Duplicate detection is a core requirement.
- D4. Coverage gaps show calmly as "not uploaded yet", never as an error.
- D5. Income, spending and saving are tracked (for savings rate). Card payments and transfers between
  your own accounts are excluded from all three.
- D6. RSU sale proceeds land in Chase checking and count as income (sub-category Equity, renamed
  from RSU Income). Shares withheld for taxes count as Equity and Taxes of the same amount, read from
  a year-to-date check-in (decision 0029).

## Paycheck breakdown (spec v1.2)

- P1. A paycheck set up once from a pay stub, a step at a time (decision 0029): gross pay, then Taxes,
  401(k), HSA and ESPP, each typed as the stub's lines and added up; Benefits (premiums, FSA) is the rest.
  Offered after an import, on Cash flow and on the deposit. Each matched payroll deposit shows as gross
  income minus deductions, never double-counted.
- P2. A deposit more than 1% off the template prompts a calm "update?" note; smaller differences go into
  gross pay.
- P3. Year-to-date check-in: the user types YTD totals from the latest stub; differences are spread over the
  paychecks since the last check-in, so the year is exact at each check-in. The app never calculates tax.
- P4. 401(k) counts as saving (Retirement), HSA as saving (Health Savings), ESPP against Equity; taxes,
  premiums and FSA as costs.

## Categorization

- C1. Two levels: categories and sub-categories. The default list (`src/domain/defaultCategories.ts`)
  started from Monarch's and was trimmed to 15 categories and 52 sub-categories (decision 0013); 55 since
  Cash & Cash Equivalents, Home Maintenance and Health Savings were added.
  Each category has a type: Income, Spending, Saving or Other.
- C1a. Users can create their own categories and sub-categories, and rename, archive or delete any
  category or sub-category, built-ins included. Archiving hides it from pickers but keeps its
  history in reports. Deleting asks where to move its transactions first (spec v1.1).
- C2. College Savings (529) is saving, under Savings. No per-child tracking in v1.
- C3. Order: (1) user rules: merchant, amount range, date range; (2) proposal: AI if enabled,
  otherwise the bank's category; (3) user correction, optionally saved as a rule; (4) a new or edited rule
  offers to re-apply to existing transactions.
- C4. If the AI can't be reached, the transaction stays uncategorized, the app says so calmly, and retries later.

## Reports: describe, don't grade

- R1. Annual by default (calendar year; last 12 months one tap away). Monthly only when chosen.
- R2. Whole months can be excluded from analysis, and are clearly marked.
- R3. No red/green, no "over budget", no scores. Color means category only.
- R4. Compare only to your own normal range. Lead with what's steady.
- R5. No nagging, no push notifications.
- R6. Every report is interactive: time range, include/exclude categories, accounts, months and
  tags, and drill down to transactions. Each report keeps its own filter, saved to open that way
  (the user's choice, Dec 2026; decision 0031), not one carried across reports.
- R7. One-off purchases can be tagged (the built-in One-off tag) and left out of any report.
- MVP reports: ~~Your year~~ (dropped by the user, Dec 2026; decision 0020), **Inflow and outflow** (flow diagram), **Category breakdown**,
  **Recurring and subscriptions**, **Trends** (smoothed line plus a "your normal" band).
- MVP gentle flags (calm notes on open, each toggleable in Settings): double charges, free trials
  turned paid, upcoming annual charges, category drift, untagged large one-offs.

## Settings

- S1. Flag on/off toggles, AI on/off, API key (stored only on the device).

## Design

- Easy to read, quick to grok, delightful. iPhone home-screen web app.

## Technical (agreed in chat)

- T1. Static PWA on GitHub Pages; works offline; installable.
- T2. Strict CSP. The only allowed outside address is `https://api.anthropic.com`, used only
  when AI is on (decision 0008).
- T3. Updates activate only on tap (decision 0004).
- T4. Persistent storage is requested on launch.

## Success

- After importing, the user can quickly state the year's income and expenses.
- The inflow and outflow view makes spending shares clear at a glance.
- The user never feels worse after opening the app.
