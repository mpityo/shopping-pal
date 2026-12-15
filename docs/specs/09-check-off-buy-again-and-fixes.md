# 09 · Check-off, Buy Again and small fixes

**Type:** polish · **Size:** small to medium · From the Dec 15 review, approved by Matt ("Yes those suggestions are good"). The List keeps its job: a fast shared list to add to and check off. Nothing here adds a section to it.

## Check-off

- Tapping the check ticks it and strikes the name at once; the row fades a little, then moves to the bottom of its group. A second tap before it moves takes it back. Reduced motion skips the fade.
- Group heads on the List count what's left ("3", or "Done" in green when a group is finished).
- The Start Shopping card counts what's left: "5 left · 2 aisles", with "1 picked up" in the line below, or "All picked up".
- In store mode, rows are taller (60 pt), the check and the names are bigger, and the header reads "7 left · 3 picked up". The current aisle says "4 left".

## Buy Again

- When the add box is focused and empty, up to six chips show under it (above it in store mode): things due again by your own trips (`insights.dueItems`), not on the list and not archived. Tapping one adds it with Undo and keeps the box focused. The List looks the same until you go to add something.
- Finish in store mode already logs checked items as a trip (`store.finishTrip`), which is what Buy Again and Trends learn from. Unchanged.

## Small fixes

- **Type-ahead:** an exact name first, then things you buy that match a word, most bought first, then the rest. "mil" now offers Milk before Mildew remover (`rankSearch` in `list-logic.js`).
- **Undo:** every add says "Added X" with Undo, from the add box, a new item, Items, Deals, Trends, the item sheet and Buy Again, and it stays four seconds (`addedToast`, `UNDO_MS`).
- **BOGO count:** names the store the ad is for, from the feed (done in spec 08 via `dealStore()`), so it will read right when other stores have ads.
- **Search boxes** with their own clear button hide the browser's (`::-webkit-search-cancel-button` and friends).
- **Settings:** each page's note is one short line instead of a paragraph.

## Not changed

The review's other ideas and its "leave out" list. Storage keys, records, routes, backups.

## Tests (`test/list-polish.test.mjs`)

Check-off order, counts of what's left, type-ahead order with and without history, Buy Again picks, Undo on every add, and the hidden clear button.
