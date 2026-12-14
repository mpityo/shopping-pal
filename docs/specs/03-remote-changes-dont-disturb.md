# 03 · Changes from another phone don't disturb this one

**Type:** groundwork for live sync · **Size:** small · Issue 14 of the audit.

Every store change redraws the whole page. That's fine for your own taps, but once sync is live the other phone's check-offs arrive while you are typing an item or scrolled halfway down the list.

## Fix

- `store` listeners get a second argument, `meta`. `mergeShared` emits `{ remote: true }`.
- `app.js`: a remote change while an input, select or textarea in the page has focus, or while a dialog is open, waits. It is drawn when focus leaves (on the next tick, so tabbing between fields doesn't count) or the dialog closes.
- Otherwise it redraws at once and keeps the scroll position.
- A local change clears anything waiting, since its own redraw includes it.

The proper per-row rendering can come later if needed; this keeps the page still, which is what matters in an aisle.
