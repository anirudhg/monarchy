# 0002. Static hosting on GitHub Pages from a public repo

**Status:** Accepted (2026-12-08)

## Context

The code runs on the device, but the phone still needs to download it over HTTPS:
service workers, installation and persistent storage all require a secure context. iOS
cannot run a local server or open a local HTML file as an app. Alternatives considered:
self-hosting over Tailscale, or a native app installed from Xcode.

## Decision

CI builds the site and deploys it to GitHub Pages at `https://anirudhg.github.io/monarchy/`.
The repo is public (Pages on private repos needs a paid plan). The code holds no data.

## Consequences

- Free, with no infrastructure to run.
- Whoever controls the GitHub account can ship code to the device (see 0004). The GitHub
  account's security, especially 2FA, is the main control.
- The site lives under the `/monarchy/` base path; Vite's `base` handles this.
