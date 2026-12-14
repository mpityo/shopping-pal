# 01 · Tests on every pull request

**Type:** tooling · **Size:** small

Shopping Pal had no tests and no checks, so a broken change was only found on a phone. Same setup as Pinload:

- `package.json` with `npm test` → `node --test test/*.test.mjs`. No dependencies.
- `.github/workflows/test.yml` runs it on every pull request and branch push.
- `deploy-pages.yml` runs the same tests before publishing.
- `test/store.test.mjs` installs a stand-in `localStorage` before importing the store, and sets `TZ=America/New_York` so date bugs show up in CI (which runs in UTC).
- `store._resetForTests()` swaps state without touching storage.

## Ground rules for this repo

Static site: no build step, no npm dependencies, plain ES modules.
