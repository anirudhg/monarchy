# 0005. Tech stack

**Status:** Accepted (2026-12-08)

## Decision

- **TypeScript** in strict mode, plus `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`.
  (TypeScript 6.0: typescript-eslint doesn't support 7.x yet.)
- **React 19 + Vite 8**; **vite-plugin-pwa** (Workbox) generates the service worker.
- **Vitest + Testing Library** for unit and component tests.
- **Playwright** for e2e on an emulated iPhone viewport, run against the production build.
- **ESLint** (typescript-eslint `strictTypeChecked`) and **Prettier**.
- **GitHub Actions** for CI and deploy; actions pinned to commit SHAs; Dependabot for updates.
- Exact dependency versions plus a lockfile.

## Consequences

- Playwright runs Chromium with an iPhone viewport and user agent, not real Safari/WebKit.
  Check Safari-specific behavior on the real device.
- Few runtime dependencies (React only so far). Each new one needs a reason (see CLAUDE.md).
