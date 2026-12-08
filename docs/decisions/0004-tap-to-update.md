# 0004. Updates activate only when the user taps "Update"

**Status:** Accepted (2026-12-08)

## Context

By default, a PWA picks up a new deploy on its next launch without asking. We want a bad or
unexpected release not to reach the device silently.

## Decision

The service worker uses prompt mode (`registerType: 'prompt'`, `skipWaiting: false`,
`clientsClaim: false`). A new version downloads in the background and waits. The app shows
an "Update available" banner with the new version, commit and message (from `version.json`,
fetched uncached), and only activates it when the user taps.

## Consequences

- Protects against bad releases and accidental changes.
- **Known limit:** browsers always re-fetch the service worker script (at least every 24h)
  and this can't be disabled. An attacker controlling the GitHub account could deploy a
  service worker that activates itself. This is not full protection against account
  compromise; GitHub account security (0002) is the real control. The only full fix is a
  native app installed from Xcode, which was considered and declined.
