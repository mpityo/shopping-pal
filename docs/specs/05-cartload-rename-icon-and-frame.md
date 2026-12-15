# 05 · Cartload, part 1: name, icon, tokens and frame

**Type:** redesign · **Size:** medium · Matt approved pass 2 of the [redesign board](https://claude.ai/artifact/HWGnCsAKdfC8Md516Xk8Bw) on Dec 15, 2026 ("Yep go ahead"). Part 1 of 3; specs 06 and 07 follow.

The main job does not change: a fast, shared list you add to and check off mid-shop. Every screen is the list or one tap from it. No feature is removed (see the table in spec 06).

## Name

- Shopping Pal becomes **Cartload**, a sibling of Pinload. Display name, `<title>`, manifest `name` and `short_name`, README, update banner ("A new version of Cartload is ready"), share-sheet name, backup file name (`cartload-backup-YYYY-MM-DD.json`).
- Kept the same on purpose so nothing breaks: the repo name, storage keys (`shopping-pal.v1`, `.prev`), the share cache name, the live sync record format and room ids, invite links, and backups made before the rename (they still import).

## Icon

- Pass 1 direction A's icon, Matt's pick: three rows of a list on a tomato `#D4401C` squircle, the first row checked, the next two fading. No letters.
- Drawn once in `tools/icon/make-icons.cjs` (as Pinload does it) and exported to `icon.svg`, `icon-180`, `192`, `512` and `icon-maskable` (art inside the safe zone). The service worker cache moves on so installed copies pick it up.
- `theme_color` `#D4401C`, `background_color` `#F2F2F7`.

## Tokens

`app.css` gets Pinload's token block, with Cartload's accent:

| Token | Light | Dark (and in-store) |
| --- | --- | --- |
| Accent: checks, buttons, current aisle | `#D4401C` | `#FF7656` |
| Deal tag (shelf tag shape, black text) | `#FFE14D` | `#FFE14D` |
| Background / surface | `#F2F2F7` / `#FFFFFF` | rubber `#151817` / `#232826` |
| Labels, separators, fills, radius, spacing | Pinload's values | Pinload's values |

- Text: system font (SF Pro on iPhone, Roboto on Android). Numbers use `ui-rounded` where the phone has it.
- Removed: the cream paper, Publix-like green, yellow focus colour (focus uses the system blue ring), monospace aisle codes, uppercase tracked labels, coloured left borders, dashed empty-state boxes, the "SP" tile.
- Deal accent is never the red accent, so "BOGO" doesn't read as an error.

## Frame

- Four tabs with one-word labels: **List**, **Items** (was Catalog), **Deals** (was BOGOs), **Trends**. Route ids stay `list`, `browse`, `deals`, `trends` so saved links work.
- iPhone: Pinload's floating glass tab bar. Android: a full-width bottom bar in Android's style (detected by user agent; the same markup with a class).
- Each tab has a large title, with a ⋯ button where the tab has actions and a round profile button that opens **Settings** (was Setup) as a pull-down sheet, as in Pinload spec 41. The Setup route id stays `settings`.
- The web header ("SP Shopping Pal / WEEKLY LIST & STORE ROUTE"), the black "saved on this device" strip and the footer essay are removed. Sync and save problems still show, as a banner, only when something is wrong.
- Back: every sheet and pushed page is a history entry, so Android's back gesture and button close it. Pinload's swipe-from-left-edge back is copied for iPhone only, in part 2 alongside in-store mode, and stays off on Android, where it would fight the system gesture.
- The BOGO toast that sat over the content is removed; the List shows one deals row instead (spec 06).

## Voice

Short and calm, as in Pinload. Title case for things you tap, sentence case for the rest.

- No em dashes in on-screen text (77 today).
- No grey paragraph under every heading; a footer under a group only where it says what a control does.
- Local, plain dates ("Ends Tuesday", "Dec 14"), never `2026-12-15`.
- Real household names in place of "Person 1" until named; unnamed people show as "Someone".
- The AI features are named by what they do ("Read Receipt", "Guessed: Dairy & Eggs"). Claude is named only on the sheet that asks before sending data, as in Pinload.

## Tests

- Store tests for the rename keep passing; a backup with the old file name and fields still imports.
- Browser check at 390 × 844 (iPhone) and 412 × 915 (Android user agent), light and dark: every tab, Settings sheet, back closes sheets on Android.
