# 12 · Items: chips and sort

**Type:** feature · **Size:** small · Matt asked for Due Soon, On Deal and Bought Before on Items (Dec 15). The List stays as it is.

## What changes

- Under the search on Items, one row of chips: **All**, **Due Soon**, **On Deal**, **Bought Before**. The narrowing chips show how many items they'd show. The row scrolls sideways on a narrow screen rather than wrapping.
- Under the chips, the same kind of sort control as the List: **Aisle**, **A to Z**, **Last Bought**.
- A search looks inside whatever the chip shows.
- Rows get a short timing line only where the chip or sort is about time: "Due in 2 days" or "Due 3 days ago" on Due Soon, "Bought last week" or "Never bought" on Bought Before and Last Bought. All by Aisle looks exactly as before.
- Add Item stays at the end of All.

## Where the numbers come from

- **Due Soon:** bought on at least two trips, and the usual gap is 85% or more used up. It's the same rule as Buy Again and Trends' Due Again (`insights.dueItems`), so the three never disagree. Items already on the List still show here, with On List.
- **On Deal:** this week's strong deal matches (spec 08, `dealsByItem`), the same ones that put a shelf tag on a row.
- **Bought Before:** on at least one finished trip or imported receipt.
- **Last Bought:** newest first, never bought last. On Due Soon, A to Z stays A to Z but Last Bought puts the most overdue first.

## Storage

Two per-phone prefs, `prefs.itemsFilter` and `prefs.itemsSort`, like the List's sort. Prefs never sync, so there's no new record kind and nothing changes for an older phone or an old backup.

## Code

`assets/js/items-logic.js` (DOM-free) and `views/browse.js`; styles at the end of `app.css`.

## Tests (`test/items.test.mjs`)

Each chip's items and counts; Due Soon's threshold matches Buy Again; Aisle groups in walking order with unknown departments under Other; A to Z; Last Bought with never-bought last; most overdue first on Due Soon; the timing lines; unknown saved values fall back to All and Aisle.
