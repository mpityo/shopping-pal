# 20 · Polish: the check-off lands, Picked Up folds, quiet motion

**Type:** polish · **Size:** small to medium · From the Dec 15 review's Design, Motion and Copy sections. Matt asked to polish the app more and to keep the List calm.

## Already in before this spec

Bigger in-store rows (60 pt), one clear button in search, quiet Items rows (no "never recorded", one round +), one-line Settings notes, "regulars" only where true, Wake Lock taken again on `visibilitychange`, and a note like "2 bunches" already shows in place of ×1.

## The check-off

- The circle fills (0.12 s) and the name strikes and dims (0.15 s) at once. The row holds for about half a second (`HOLD_MS`, 520 ms): a second tap in that time takes it back. Then the rows slide to their new places in 250 ms with a FLIP transform (`assets/js/motion.js`), so the rows below close the gap instead of jumping.
- A short `navigator.vibrate(10)` on the tick on Android. iPhone has no web haptics; the visual tick carries it.
- Reduced motion: no hold, no slide.

## Picked Up folds

- On the List, a checked row leaves its aisle for one quiet **Picked Up · 3** fold at the end, folded by default. Tapping it opens the picked-up rows (to uncheck one); the choice is kept per phone (`prefs.pickedOpen`). The ⋯ menu's Hide/Show Picked Up is gone, since the fold does that job.
- In store mode, nothing changes: a checked row goes to the bottom of its aisle and finished aisles fold into a line.

## Quiet motion

- Entering and leaving the store crossfade (0.25 s) with same-document View Transitions where the phone has them; otherwise it just switches.
- A row the other phone adds fades from a pale accent to nothing over a second, once. It never slides or reorders the list. A first sync (more than three at once) stays still.
- Left out, as the review says: confetti, number tickers, parallax, animated empty states.

- The red Remove button behind a row is hidden until the row moves, so no red tint shows at a group's rounded corners at rest. It shows as soon as a swipe starts and goes after the row has slid back.

## Copy

- Every toast stays the same four seconds, Undo or not.
- Trends' empty state is one line: "Trends fill in as you finish trips."

## Not changed

Storage keys, records, routes, backups. `prefs.hideChecked` stays in saved prefs but is no longer read.

## Tests (`test/polish.test.mjs`)

FLIP moves, the hold and slide timings, the Picked Up fold, View Transitions only where supported, the remote-add fade, and motion.js in the offline shell.
