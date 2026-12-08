# Plan

Status of the work. Update this in the same commit as the work.

## Done

- [x] Project setup: Vite, React, strict TypeScript, ESLint, Prettier, Vitest, Playwright (iPhone)
- [x] Content Security Policy blocking all off-origin requests, with unit and e2e tripwires
- [x] PWA: installable, works offline, tap-to-update banner showing the pending version
- [x] Requests persistent storage on launch and shows the status
- [x] CI on every push; deploys to GitHub Pages from `main`

## Next

- [ ] Gather requirements (see open questions in `docs/requirements.md`)
- [ ] Collect scrambled sample statements (one per bank or card) as test fixtures
- [ ] Storage engine: decide SQLite (WASM, OPFS, in a worker) vs IndexedDB, then write a decision record
- [ ] Data model and migrations: accounts, transactions, categories
- [ ] Money type (integer minor units), with parsing and formatting
- [ ] CSV import (per-bank column mapping) and OFX import
- [ ] Duplicate detection: FITID when present, plus a content key and occurrence counter; uncertain matches go to user review
- [ ] Encrypted backup export and restore
- [ ] First views (TBD by requirements)

## Later / maybe

- [ ] Encrypted sync between devices (decision record first)
- [ ] Dropbox app-folder auto-import

## Known issues

- `npm audit` reports moderate advisories in `glob`/`minimatch`, pulled in by
  `vite-plugin-pwa` → `workbox-build`. Build-time only; nothing ships to the device.
  Revisit when `workbox-build` updates. CI audits runtime dependencies only.
