# 0001. Financial data stays on the device; no backend

**Status:** Accepted (2026-12-08)

## Context

This is a single-user personal finance tracker holding sensitive data. Options were
on-device storage, a self-hosted backend, or a managed cloud backend (Supabase/Firebase).

## Decision

All data lives in the browser's on-device storage. There is no server-side code, database or account.

## Consequences

- No server to secure, run or pay for, and no third party holds the data.
- Data lives on one device (the phone). Cross-device sync would be a separate, end-to-end
  encrypted feature; see the "Later" section of PLAN.md.
- Browsers can evict data, so we request persistent storage. Backups are out of scope for v1
  (product spec, 2026-12-09); losing data with a lost phone is accepted for now.
- Exception: optional AI categorization may send merchant names and bank categories to the
  Anthropic API (0008).
