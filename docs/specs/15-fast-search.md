# 15 · Fast search

Matt: typing in the Items search is slow.

## Why it was slow

Every key redrew the whole app: the tab bar, the page head, the chips, and
every item row (171 of them), and swapped out the search box itself. On a
phone that took long enough that keys landed late. The add box on the List
and in the store did the same.

## What changes

- Typing in Items search or the add box changes only the text in the box (and
  the × to clear it). Nothing else is redrawn per key.
- The results under the box update once typing pauses for 120 ms, and only
  that part is redrawn. Enter, ×, and Escape update them at once.
- Item names are normalized once and remembered, so matching is cheaper.
- Results, order, and wording are unchanged.

## Check

- Type quickly in Items search on both phones: every letter shows as typed,
  and the list narrows right after.
- × clears and shows everything again. A search with no match still offers
  Add Item.
- The add box on the List: matches appear after a pause; Enter adds the top
  match even if you press it before they appear.
