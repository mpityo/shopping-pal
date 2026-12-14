# 02 · Fixes that don't depend on the new sync

**Type:** bug fix · **Size:** medium · Issues 2, 7, 10, 11, 12, 13 and 17 of the [audit](https://claude.ai/artifact/QMX7cvegDN9CAvCqdjPthh).

## A. Dates were UTC

`toISOString().slice(0, 10)` is the UTC date. After 7 pm Eastern that is tomorrow, so **Finish trip** filed the trip under the next day, and the receipt importer's default date, **Log a past trip**'s default and maximum, Trends' "today", manual deals' date and the backup file name were all a day ahead every evening.

**Fix:** `localDate()` in `util.js` formats the phone's calendar date; every use above goes through it.

## B. A failed save was silent

`store.persist()` swallowed the error, so with full storage the app kept working from memory and lost everything when closed.

**Fix:** `persist()` returns `false` and records the error; `saveStatus()` reports it. `app.js` shows a sticky banner above the page until a save works, with **Go to backups** and **Try again**.

## C. Import a backup was unsafe

- "Merge" spread the whole file over the current state, so it overwrote people, aisle edits, receipt wordings, imported-receipt fingerprints and more. It also copied `exportedAt` into state.
- "Replace" took any JSON object, with no check and no undo.
- Picking the same file twice after an error did nothing.

**Fix:**

- `validateBackup(text)` (DOM-free) parses first, keeps only known fields of the right shape, drops trips without an id, a `YYYY-MM-DD` date and an items array, and counts what it dropped. Nothing usable → a clear error and no change.
- Merge goes through the household merge (`mergeShared`), which adds what is missing and keeps what is on the phone.
- Replace asks first, naming both sides: "Replace what is on this phone (41 trips, last on …, 12 items on the list) with this backup (exported …) (38 trips, …)?"
- Replace and **Erase everything** keep the old state in `shopping-pal.v1.prev` and the toast offers **Undo**.
- The file picker is cleared after each attempt.

## D. App updates could half-load

The service worker refreshed each file separately in the background, so after a deploy a phone could run the new `app.js` with the old `store.js`.

**Fix:**

- The cache is named after the last commit that changed the app (`__BUILD__` in `sw.js`, stamped by both Pages workflows; `data/` changes don't count, so the daily BOGO refresh doesn't trigger an update).
- Files are served only from that deploy's cache. A new deploy installs alongside and waits.
- The page shows "A new version of Shopping Pal is ready" with **Reload**, and checks for a deploy each time the app is reopened. It never reloads by itself, so nothing being typed is lost.
- Unstamped (local development) always fetches fresh files.

## E. Edits made just before locking the phone never synced

The shared list saves 5 seconds after the last edit. A phone locked in that window never ran the save, and on reopen the app pulled but deliberately didn't push, so the edit stayed on that phone until the next one.

**Fix (stopgap until the new sync, spec 04):** a `dirty` flag in the sync config survives the app closing. Going to the background saves at once instead of waiting; any successful pull (open, reopen, back online) pushes leftovers.

## F. Copy

The header bar, the footer and Setup → Your data said everything was only on this device even with the shared list on. They now say which.
