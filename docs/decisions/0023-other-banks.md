# 0023. Wells Fargo, and any other bank's CSV

**Status:** Accepted (2026-12-16). The user asked for Wells Fargo specifically, and also any
bank, for the MVP to share with a friend.

## Context

Import knew three exports by their column names: Chase card, Chase checking and Amex.
Wells Fargo's "Comma delimited" download has no column names. Third-party guides describe it
as date, amount, `*`, a blank and description, with money out negative
([Beancount's Wells Fargo converter](https://beancount.io/tools/csv-to-beancount/wells-fargo)).
Other banks name their columns every which way. Some have one amount column, with money out
negative or positive, and some have separate money out and money in columns.

## Decision

- **Wells Fargo** is read as a known format: 5 columns, a US date first, an amount, then `*`.
  Money out stays negative. The file is rejected as reversed if every card purchase
  ("PURCHASE AUTHORIZED ON …") is positive. Its account is "Wells Fargo", of any type: the file
  doesn't say which. Merchant clean-up drops the card reference at the end ("S386… CARD 0001"),
  as version 4.
- **Any other bank: "Which column is which?"** A file Monarchy doesn't recognize, but that has
  a column of dates and a column of amounts, gets a card on Import instead of an error. It's
  filled in with a guess:
  - Date: the first column of dates (US or YYYY-MM-DD).
  - Amounts: separate money out and money in columns when they're named like that. Otherwise
    one column, with money out positive if most amounts are positive (as on cards).
  - Description: the column named like one, or the one with the longest text.
  - Whether the first row is column names.

  Each choice is a select, labelled with the first transaction's value, and the first 2
  transactions are shown read that way. It needs an account name ("Like Citi card"), which
  becomes the new account's name.

- **Kept for next time** in settings (`csvLayouts`), by the file's column names, or by its
  number of columns if it has none. That bank's later files go straight to the usual preview
  and into the account with that name. No schema change: the field is optional.
- A file with no dates or no amounts is still an error. It now says "This doesn't look like a
  bank statement" instead of naming Chase and Amex.

## Consequences

- A friend at any bank can import, if the bank exports a CSV.
- Columns chosen wrongly can't be changed yet; choosing again only happens for a file with
  different columns. If that comes up, Settings gets a list of the banks' columns to remove.
- Files without column names are matched by their number of columns alone. 2 such banks with
  the same count would share columns. That's unlikely with Wells Fargo recognized.
