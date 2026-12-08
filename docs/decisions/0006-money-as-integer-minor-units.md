# 0006. Money is stored as integer minor units

**Status:** Accepted (2026-12-08)

## Context

Binary floating point can't represent most decimal amounts exactly (0.1 + 0.2 !== 0.3).

## Decision

Amounts are integers in the currency's minor unit (cents for USD), together with an
ISO 4217 currency code. Conversion happens only when parsing imported or typed input and when
displaying. Plain `number` is enough: `Number.MAX_SAFE_INTEGER` cents is about $90 trillion.
Any division (splits, averages) needs an explicit rounding rule, documented where it's used.

## Consequences

- Exact sums and comparisons, and simple storage as SQL `INTEGER`.
- Currencies with 0 or 3 decimal places need the minor-unit exponent per currency.
