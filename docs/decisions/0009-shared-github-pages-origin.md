# 0009. The app shares an origin with every Pages site on the account

**Status:** Accepted with a warning (2026-12-09)

## Context

Browsers isolate storage by origin (scheme + host + port), not by path. Every GitHub Pages
project site on this account is served from `https://anirudhg.github.io/<repo>/`, so they all
share **one origin, one IndexedDB and one storage area**.

## Decision

Stay on `https://anirudhg.github.io/monarchy/` for now. The user isn't sure whether other Pages
sites will be published.

## ⚠️ Rule while this holds

**Do not publish any other GitHub Pages site from the `anirudhg` account** (including a user
site at `anirudhg.github.io`). Its scripts could read Monarchy's data and the stored API key.

## Way out

Move to a custom domain (e.g. `monarchy.example.com`) to get an isolated origin. Data does not
move with it automatically: the new origin starts empty, so moving needs an export and import,
or a fresh import of the CSVs. Prefer moving before years of categorization work accumulate.
