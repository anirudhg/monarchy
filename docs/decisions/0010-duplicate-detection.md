# 0010. Duplicate detection on import

**Status:** Accepted (2026-12-09)

## Context

Statements are uploaded monthly and often overlap. Bank CSVs have no transaction IDs, and two
real purchases can be identical (two $5 coffees on one day). Banks also shift a transaction's date
or description between exports (pending → posted).

## Decision

1. **Exact key per account:** `date | amount | DESCRIPTION#n`, where `n` counts identical rows
   within one file. Re-importing a file, or an overlapping one, skips those rows. Two identical
   coffees in one file stay two transactions. Keys don't include the account id, so a new account
   chosen at preview time works; the store index is `[accountId, dedupKey]`.
2. **Near matches go to review, never silently dropped or added:** a stored transaction inside the
   file's date range that the file no longer contains is an "orphan". A new row with the same
   amount within 3 days of an orphan is shown as a possible duplicate (skipped unless the user says
   it's separate). Each orphan pairs with at most one new row.
3. **Date range:** the export's requested range from the Chase file name (capped at its download
   date) when present, else the first and last transaction dates.
4. **Batch:** files picked together are planned in order, so overlapping files in one batch don't
   double-count. The commit re-checks keys inside one IndexedDB transaction.

## Consequences

- A bank changing an amount (tips, currency conversion) isn't caught; it shows as a new row.
- Amex exports carry no range in the file name, so a near match just outside the first or last
  transaction date of the file isn't offered for review. Rare; the user can delete it once editing ships.
- A row whose description changes and also moves more than 3 days becomes a new transaction.
