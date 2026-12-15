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
| 9 | A repo-write token lives in the encrypted file in a public repo, and commits show when the house shops | Fixed by spec 11 (vault removed); revoke the old token on GitHub |
| 10 | Dates in UTC (Finish trip after 7 pm filed as tomorrow) | Fixed (spec 02 A) |
| 11 | Failed save to the phone was silent | Fixed (spec 02 B) |
| 12 | Import a backup was unsafe | Fixed (spec 02 C) |
| 13 | App updates could half-load | Fixed (spec 02 D) |
| 14 | Whole-page redraw stole typing on remote changes | Fixed (spec 03) |
| 15 | Live sync must keep the invite-link encryption | Done (spec 04) |
| 16 | Two phones importing receipts for the same day make two trips | Fixed by spec 16: imports fold into the day's first trip after live sync |
| 17 | Stale "saved only on this device" copy | Fixed (spec 02 F, then spec 05) |

## Next steps

1. ~~Remove the GitHub vault and token screens~~ Done in spec 11, with the em dashes in the sync status text.
2. ~~Check #16~~ Live sync kept both trips; fixed in spec 16.
3. **Move sync to `sync.pinloaded.com`** (in progress, spec 18; the app stays at github.io, see the spec) (a custom domain for the worker on the same Cloudflare account). Consider hosting the app at `list.pinloaded.com`.
4. ~~Receipts by email~~ Dropped (Matt, Dec 15): no email address with Pinload in it. Receipts come in by upload or the phone's share sheet. Done in spec 14.
5. **Names on live presence:** done in spec 13. Each phone picks its person once; "shopping too" and "Added by" use that name.

## Questions for Matt (ask before building)

- **Pinload link:** answered (Dec 15): the apps stay separate but connected. Pinload feeds calories to a nutrition app, which recommends meals and can add the food to the Cartload list. Earlier notes: the two apps share only the look and the domain today. The same sync server could also give Pinload cross-device sync. "Add to list" from Siri or a widget would fit if Cartload ever gets Pinload's iPhone wrapper.
- **Nutrition:** answered (Dec 15): a separate sibling app. Earlier question: add it inside Cartload, or build a separate sibling app (working name "Nutrition Pal")? Receipts already record what the house buys, which argues for a shared data layer more than diet features inside the list. Cartload's side of the hand-off is spec 17 (`#/list?add=`).
- **App Store:** not planned. If that changes, reserve "Cartload" in App Store Connect and run a USPTO search, because a Shopify plugin uses the name.

## Design rules Matt set

The list comes first. Deals use yellow shelf tags, never the red accent. The current aisle is shown with an outline, not a pin or bar. No current feature gets dropped. The full direction is on the board above.
