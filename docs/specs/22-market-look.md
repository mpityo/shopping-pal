# 22 · The Market look, and sorting on the List

Matt found the app bland and picked the first of three looks from the design board: **Market**. He also asked for a way to see the whole list without aisle headers, and for sorting options on the List.

## What changes

- **Warm paper.** The page is a warm off-white (`--paper` #f6f1e8, cards `--surface` #fffdf8), dark mode a warm near-black (#16130f). Tomato red stays the brand color. `theme-color` and the manifest follow.
- **Serif large titles** on every tab (`--serif`: New York on iPhone, Noto Serif or Georgia elsewhere). The List has today's date above its title, in sentence case.
- **Aisle cards in their own colors.** Grouped by aisle, each aisle is a card with a small icon and its name in that aisle's color (Produce green with a leaf, Dairy blue, Frozen ice, and so on). Each row's check ring takes its aisle's color, and so does the fill when checked. Colors and icons are in `assets/js/aisle-look.js` (DOM-free, tested); an aisle with no look of its own gets a steady color from its id and a basket. Every tone is checked at 4.5:1 or better on its card, light and dark.
- **The Start Shopping card** is tomato with a cart icon and a white **Go** button (its accessible name stays Start Shopping).
- **A Sort button above the list** ("Sorted by Aisle", "Sorted A to Z", "Newest First") opens a sheet with By Aisle, By Section, By Person, A to Z and Newest First; the one in use has a check. It still writes `prefs.groupBy` (per phone). In-store mode uses the same button.
- **A to Z and Newest First show the whole list in one card with no headers.** Newest First (`recent`, new) sorts by when the item was added, newest on top. Picked-up items still fold away at the bottom.
- Tab bar: the active tab sits on a soft tomato tint. In-store mode keeps its dark rubber colors.

## Code

`assets/js/aisle-look.js` (`aisleLook`, `aisleIconSvg`); `list-logic.js` adds `recent` to `SORTS`, `FLAT_SORTS`, `sortButtonLabel`, and `orderFor(sort)` used by `groupEntries`, `shoppingOrder` and `inStorePlan`; `views/sheet.js` action sheet rows take `current`; `views/frame.js` `pageHead` takes an `eyebrow`; the look is one block at the end of `app.css`.

## The app icon

The red Cartload icon has shipped since spec 05 (manifest and `apple-touch-icon` at `assets/icon-180.png`). iOS keeps the icon it saved when the app was added to the Home Screen, so an older install shows the old one until it is removed and added again from Safari. Removing it clears that phone's copy of the list and settings; opening the household's invite link again brings the list back.

## Not changed

Storage keys, records, routes, invite links, sync, `data/bogos.json`.

## Tests (`test/market-look.test.mjs`)

Department looks and unknown aisles; every tone drawn in light and dark; tokens, manifest and theme color; flat sorts have no headers; Newest First order in the List and in store; the sort sheet marks the current choice; row and card tones; aisle-look.js in the offline shell.
