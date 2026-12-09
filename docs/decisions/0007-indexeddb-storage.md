# 0007. On-device storage: IndexedDB via `idb`

**Status:** Accepted (2026-12-09)

## Context

The options were IndexedDB, or SQLite compiled to WebAssembly and saved to the browser's private
file system (OPFS). Expected data is a few thousand transactions per year, and reports
aggregate in memory comfortably at that size.

## Decision

Use IndexedDB with the tiny `idb` promise wrapper (about 1 KB, ISC license, widely used).
Schema changes are append-only numbered migrations in `src/storage/schema.ts`. If storage
can't open, the app shows an error; it never falls back to in-memory storage.

## Consequences

- No CSP change needed (SQLite WASM would need `'wasm-unsafe-eval'`), and a smaller bundle.
- Queries are index lookups plus in-memory aggregation, not SQL. Revisit if data grows past
  the low hundreds of thousands of rows.
- Tests use `fake-indexeddb`; e2e tests use the real browser IndexedDB.
