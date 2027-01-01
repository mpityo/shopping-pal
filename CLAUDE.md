# Cartload (repo: shopping-pal)

The household grocery list, shared live between two phones: Matt's iPhone and an Android phone. It's a sibling of Pinload (mpityo/gym-pal, pinloaded.com). It isn't published to the App Store. It runs as a web app on GitHub Pages, added to the Home Screen.

**The main job:** a fast, shared list that you add to and check off mid-shop. Don't let deals or trends crowd it out.

## Conventions

- Static site with no build step and no npm dependencies in the app. It uses plain ES modules in `assets/js/`, one stylesheet `assets/css/app.css` (tokens at the top, Cartload frame rules at the end), and views in `assets/js/views/`.
- Tests: `npm test` (`node --test test/*.test.mjs`). The Tests workflow runs them on every pull request. Keep logic DOM-free where you can so it can be tested.
- Work is written as numbered specs in `docs/specs/NN-*.md`, with one pull request per spec. Matt approves each direction before it's built.
- Before a pull request, check the app in a browser at iPhone (390×844) and Android (412×915, Android user agent) sizes, in light and dark, with no console errors.
- Copy: short and calm. Title case for things you tap, sentence case for everything else. No em dashes on screen. Use local, plain dates. Name AI features by what they do; Claude is named only on the key and consent card in Settings.
- Android: use the system back (every sheet and page is a history entry), Roboto, and a full-width tab bar. The `html.android` class is set in `index.html`. Edge-swipe back is for iPhone only.

## Don't break

- Storage keys `shopping-pal.*`, the `shopping-pal-shared` cache, route ids (`list`, `browse`, `deals`, `trends`, `settings`), invite links (`#/list?k=`), and old backups.
- Live sync: `worker/` (a Cloudflare Worker plus a Durable Object), `assets/js/live.js`, `records.js`, `crypto.js` and `config.js` (`LIVE_SYNC_URL`, now `https://sync.pinloaded.com`; the workers.dev address stays on for older copies). It deploys from `.github/workflows/deploy-sync.yml` using the `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` secrets on Matt's Pinload Cloudflare account. Spec 04 has the design.
- `data/bogos.json` is updated by a bot ("chore:" commits from `refresh-bogos.yml`). Don't edit it by hand.

## Status (Dec 27, 2026)

- Done: specs 01 to 04 (tests, fixes, live sync, PR 10 and 11) and specs 05 to 07 (written, PR 12).
- Done: spec 05, Cartload part 1 (name, red list icon, tokens, four tabs, Settings sheet, Android frame, copy pass), PR 13.
- Done: spec 06, Cartload part 2 (the List, in-store mode, the item sheet, iPhone swipe-back), PR 14. List logic is in `assets/js/list-logic.js` (tested); sheets go through `views/sheet.js` so each one is a history entry; in-store mode is `#/list?shop` and is remembered in `prefs.inStore`. "Shopping too" is read from checks that arrive over live sync and says "Someone" unless the other phone picked its person (spec 13).
- Done: spec 07, Cartload part 3 (Items, Deals, Trends and Settings in the new look), PR 15. Items and Deals rows use the round + from `views/round-add.js`; Trends' deeper views open as page sheets; Settings rows each open `#/settings?p=<id>`, a history step of its own. Receipts now store what they saved (`trip.savingsCents`, `savingsByStore`) for Trends' Saved tile, so older trips show none.
- Done: spec 08, deal matching, PR 16: `assets/js/deal-match.js` (DOM-free, tested) reads a head and modifiers for each item and deal; kind and form must agree, brand and flavor only make a match close. Strong matches drive Add All, the List's BOGO tag and counts; close ones show in their own group. Not This is stored on the item override as `dealsDeclined` (deal titles, normalized), so it syncs with no new record kind. The store in "BOGO at Publix" comes from the feed via `dealStore()` in `views/deal-info.js`.
- Done: spec 09, PR 17: check-off, Buy Again and small fixes: a checked row strikes, fades and sinks after 320 ms (`checkOff` in `views/list.js`); counts say what's left (`leftLabel`, `storeCount`, `listSummary().left`); Buy Again chips live in the add box and show only on `:focus-within` with nothing typed; type-ahead uses `rankSearch` (exact, then bought, then text); every add goes through `addedToast` with Undo for `UNDO_MS` (4 s).
- Done: spec 10, stores, PR 18: `assets/js/stores.js` (DOM-free, tested) and `views/store-picker.js`. Stores and their routes live in `deptOverrides` so they sync as 'd' records with no new kind: plain keys are the household's department edits and the Walmart Neighborhood Market, Pinellas Park route (old backups and older phones unchanged); `@store:<id>` is a store; `<storeId>/<deptId>` is that store's aisle and order. Names are shared by every store. The store in use is per phone (`prefs.storeId`). Like Pinload, a store saved with Use Current Location is picked on Start Shopping when you're within 400 m. The route has never been checked against the real store.
- Done: spec 11, removed the GitHub vault, PR 20: `sync.js` is live only (which list this phone is in, invite links, starting live sync); the token screens, `data/vault.json` and the file's `seal`/`open` in `crypto.js` are gone. `shopping-pal.sync` is cleaned on load to `{ enabled, remember, key, mode }`, so an old GitHub token is deleted from the phone, and an old GitHub phone joins live sync with its key. Closes audit issue 9.
- Done: spec 12, Items chips and sort (PR 21): All, Due Soon, On Deal, Bought Before, and Aisle, A to Z, Last Bought, in `assets/js/items-logic.js` (DOM-free, tested). Due Soon uses the same 0.85 rule as Buy Again; On Deal uses `dealsByItem`. Kept per phone in `prefs.itemsFilter` and `prefs.itemsSort`.
- Fix (PR 22): `sw.js` installs a new version with `cache: 'reload'`, so it never caches the old files that GitHub Pages leaves in the browser's HTTP cache for ten minutes.
- Fix (PR 25): the Choose a PDF or Photo button in Import a Receipt is full size and centered, and Paste the Text Instead shows an arrow.
- Done: spec 13, names on live activity (PR 23): each phone picks its person once (`prefs.me`, per phone); new list entries carry `by` and checks carry `checkedBy`, inside the existing `l:` records, so "shopping too" and "Added by" use real names. Placeholder names still show as "Someone".
- Done: spec 14, receipts by upload and the share sheet (PR 24): Import a Receipt leads with Choose a PDF or Photo, pasting is folded away, and one line says how to share in: Android's share sheet (already worked), or on iPhone Save to Files first, because iOS has no share target for Home Screen web apps. No email import.
- Done: spec 15, fast search (PR 26): typing in Items search and the add box redraws only the results, after a 120 ms pause, never the whole page; normalized names are remembered.
- Done: spec 16, same-day receipts from two phones (PR 27): after live sync brings in trips, receipt imports fold into the day's first trip, the same rule one phone uses, so every phone agrees. List trips and past trips are never folded.
- Done: spec 17, add from another app (PR 28): `#/list?add=<base64url JSON>` opens a confirm sheet; nothing is added without a press. Format in the spec; builder in assets/js/handoff.js.
- Done: spec 18, live sync at sync.pinloaded.com (PRs 29, 30). The app itself stays at mpityo.github.io; moving it would lose each phone's storage.
- Done: spec 19, trip moments (PR 31): Finish asks nothing, saves the store on the trip and has Undo (`store.undoFinish`); the List tab and app icon badge (`setAppBadge`) count what's left once a shop starts (`badgeCount`); deals count only at the ad's store (`dealsAtStore`, `dealHere` in `views/deal-info.js`) and the deals row says "Publix · ends Tuesday"; a long press in store mode offers Move to This Aisle; "Matt is shopping. Add anything now." on the other phone from a `@shop/<phone>` key in `deptOverrides` (a 'd' record, ignored by stores).
- Done: spec 20, polish (PR 32): the check-off holds 520 ms then rows slide by FLIP (`assets/js/motion.js`); checked rows on the List go to one Picked Up fold (`prefs.pickedOpen`); store mode crossfades with View Transitions; rows the other phone adds fade in once (`takeArrival` in `presence.js`); every toast is four seconds.
- Done: spec 21, app icon badge on iPhone (PR 35): `assets/js/badge.js`; a one-time List offer and Settings › App Icon Badge ask for notification permission from a tap, only on an installed iPhone app. Cartload sends no notifications.
- Fix (Dec 16): the large title no longer sits under the iPhone status bar. Both banners are always in the page, so the old `#status-banner + #save-banner + main` rule always won and main never got `env(safe-area-inset-top)`; the rules now ask which banner shows. On the iPhone Home Screen app (`display-mode: standalone`) a strip of `--paper` sits behind the status bar and the title starts 1.25rem below it, clear of iOS's frosted top edge.
- Fix (Dec 16): Open the Publix Ad (Deals ⋯) did nothing: `window.open` ran after the sheet's history step, when the tap no longer counted. Action sheet rows can now be real links (`href`); `assets/js/publix-ad.js` gives the weekly ad page, or on Android an intent link to the Publix app (`com.publix.main`) with the page as fallback.
- Done: spec 22, the Market look (PR 37): warm paper, serif large titles, the date over the List's title, aisle cards and check rings in each aisle's color (`assets/js/aisle-look.js`), a tomato Start Shopping card with Go. A Sort button above the list opens By Aisle, By Section, By Person, A to Z and Newest First (`recent`); A to Z and Newest First show the whole list with no headers (`FLAT_SORTS`). Still `prefs.groupBy`, per phone.
- Done: spec 23, pull the ad again: `worker/src/publix-ad.js` (tested) is the one place the Publix ad is fetched, shared by the daily job and the sync server's `GET /ad`. The app calls `/ad` by itself when the feed has no current weekly ad (`hasCurrentAd`, at most every 30 min) and from Try Again and Refresh the Ad in Deals; an ad it pulls is kept in `shopping-pal.pulledAd`. A pull with only coupons never replaces an ad that still runs (`keepGoodAd`). The ad has turned over on Thursdays, but holidays shift it (Dec 2026: nothing from Dec 24 until the ad starting Dec 26).
- Done: spec 24, stores on the list: entries and items carry `store` (a chain name, matched by `chainKey` in `stores.js`); a BOGO is marked with the ad's store and tagged by that, not by the store this phone shops (replaces spec 19's rule). Store chips on the List and in store mode (`views/store-marks.js`, `prefs.storeFilter`, `forStore`), By Store in Sort, every store mode section stays open, a ⋯ on each store mode row with Remove from List, and one trip can cover two stores.
- Fix (Dec 27): the ad was read only at startup, so an app left open for days kept the old one. `rereadAd` in `app.js` reads it again when the app comes to the front (at most every 10 min), and a waiting new version swaps in when the app is put away or next opened (`swapQuietly`), unless `busy()`.
- Note (Dec 16): the red Cartload icon has shipped since spec 05. iOS keeps the icon saved when the app was added to the Home Screen; to see the new one, remove the app and add it again from Safari. That clears the phone's copy, so open the invite link again to get the list back.
- Design board (pass 1 and the approved pass 2): https://claude.ai/artifact/HWGnCsAKdfC8Md516Xk8Bw

## Next

Matt's directions (Dec 15, 2026):

- **Receipts come in by upload or the phone's share sheet, with no email address.** He doesn't want an address with Pinload in it, so drop the receipts-by-email idea. The share target (`/share-receipt` in `sw.js`) and Import a Receipt are the way in.
- **The apps stay separate but talk to each other.** Pinload (mpityo/gym-pal) feeds calories to a separate nutrition app, which recommends foods and meals and can put the food they need onto the Cartload list. Cartload needs a way for a sibling app to add items; that needs its own spec.

Nothing else queued in the task. The sibling-app hand-off above needs its own spec when Matt is ready.

## Recommendations

The audit issues (with status), next steps and open questions are in [docs/recommendations.md](docs/recommendations.md). Read it before planning new work.
