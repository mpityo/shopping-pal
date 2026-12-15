# Recommendations and open items

Collected from the Dec 14, 2026 audit ([doc](https://claude.ai/artifact/QMX7cvegDN9CAvCqdjPthh)) and the redesign reviews ([board](https://claude.ai/artifact/HWGnCsAKdfC8Md516Xk8Bw)), so the next session doesn't have to find them.

## Audit issues and where they stand

| # | Issue | Status |
| --- | --- | --- |
| 1 | Not live: 5 s batching, then 45 to 150 s polling, and every edit a git commit | Fixed by live sync (spec 04) |
| 2 | Edits made just before locking the phone never reached the other phone | Fixed (spec 02 E, then spec 04) |
| 3 | The other phone's catalog, aisle, receipt and trip edits got thrown away | Fixed by per-item records (spec 04) |
| 4 | Deletes came back | Fixed (spec 04: a delete is a record) |
| 5 | Phones without a token hit GitHub's 60 requests an hour | Fixed by spec 04; gone with the vault |
| 6 | Saves failed with "the list kept changing" (GitHub cache) | Fixed by spec 04 |
| 7 | Failed saves weren't retried | Fixed (spec 02, spec 04 outbox) |
| 8 | Deletes only lasted 30 days | Fixed (spec 04: deletes never expire) |
| 9 | A repo-write token lives in the encrypted file in a public repo, and commits show when the house shops | **Open:** goes away when the vault is removed |
| 10 | Dates in UTC (Finish trip after 7 pm filed as tomorrow) | Fixed (spec 02 A) |
| 11 | Failed save to the phone was silent | Fixed (spec 02 B) |
| 12 | Import a backup was unsafe | Fixed (spec 02 C) |
| 13 | App updates could half-load | Fixed (spec 02 D) |
| 14 | Whole-page redraw stole typing on remote changes | Fixed (spec 03) |
| 15 | Live sync must keep the invite-link encryption | Done (spec 04) |
| 16 | Two phones importing receipts for the same day make two trips | **Open:** check whether live sync merges them; if not, it needs a spec |
| 17 | Stale "saved only on this device" copy | Fixed (spec 02 F, then spec 05) |

## Next steps

1. **Remove the GitHub vault and token screens** once both phones show Live: the `sync.js` GitHub path, the token screens in `views/sharing.js`, and `data/vault.json` writes. This closes #9. Fix the em dashes left in the `live.js` and `sync.js` status text at the same time.
2. **Check #16** (same-day receipts from two phones).
3. **Move sync to `sync.pinloaded.com`** (a custom domain for the worker on the same Cloudflare account). Consider hosting the app at `list.pinloaded.com`.
4. **Receipts by email:** Publix and Walmart have no public purchase API. Forward their e-receipts to an address like `receipts@pinloaded.com`, using Cloudflare Email Routing and a Worker that feeds the existing review screen. Keep share-a-photo for paper receipts.
5. **Names on live presence:** "shopping too" and "added by" say "Someone" until live sync carries a device or person name.

## Questions for Matt (ask before building)

- **Pinload link:** the two apps share only the look and the domain today. The same sync server could also give Pinload cross-device sync. "Add to list" from Siri or a widget would fit if Cartload ever gets Pinload's iPhone wrapper.
- **Nutrition:** add it inside Cartload, or build a separate sibling app (working name "Nutrition Pal")? Receipts already record what the house buys, which argues for a shared data layer more than diet features inside the list.
- **App Store:** not planned. If that changes, reserve "Cartload" in App Store Connect and run a USPTO search, because a Shopify plugin uses the name.

## Design rules Matt set

The list comes first. Deals use yellow shelf tags, never the red accent. The current aisle is shown with an outline, not a pin or bar. No current feature gets dropped. The full direction is on the board above.
