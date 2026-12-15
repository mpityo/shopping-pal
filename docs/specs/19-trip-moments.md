# 19 · Trip moments: Finish, badge, deals by store, fix an aisle, heading out

**Type:** feature · **Size:** medium · From the Dec 15 review ("Cartload: what it's for and what would elevate it"), ideas 5, 6, 7, 9 and 11. Matt asked to check what's already built and start (Dec 15). The List keeps its job; nothing here adds a section to it.

## Already in before this spec

- Finish already logged checked items as a trip (`store.finishTrip`), which Trends, Due Again and Buy Again learn from (spec 09).
- Counts already said what's left on the List, the group heads and the in-store header (spec 09).
- Wake Lock is already taken again on `visibilitychange` (spec 06).

## Finish

- Finish asks nothing. It saves the trip (date, the store this phone is shopping, the checked items), leaves the store and says "13 of 13 picked up", or "11 of 13 picked up. 2 stay on the list.", with Undo for four seconds.
- The store goes on each line (`item.store`) and on `trip.stores`, the same shape a receipt import uses, so a receipt shared later fills in prices on the same lines as before.
- Undo (`store.undoFinish`) removes the trip (a tombstone, so it stays removed on the other phone) and puts its items back on the list, checked. An item added again since is left alone.

## Counts and the badge

- The List tab's number is every item before a shop starts, then what's left once something is checked or the phone is in the store (`badgeCount`).
- The app icon shows the same number with `navigator.setAppBadge` where the phone allows it (Android; iPhone only after notification permission, which Cartload doesn't ask for yet). 0 clears it.

## Deals tied to the store

- A BOGO counts as a deal only when the store this phone is shopping is the ad's store (`dealsAtStore`): the shelf tag on rows, the Start Shopping card's "on BOGO" count, and in store mode. A deal added by hand carries its own store; one with no store counts everywhere. A "BOGO" note shows as the note, not the tag, at another store. A note that names its store ("BOGO at Publix") goes by that store even before the ad loads (`noteDealHere`); a bare "BOGO" follows the ad.
- The List's deals row keeps its count ("3 things you buy are BOGO") and now says the store and end date under it: "Publix · ends Tuesday".

## Fix an aisle from the store

- In store mode, sorted by Aisle, a long press on a row in a group you're not standing in offers **Move to This Aisle · Dairy** (and Details). It sets the item's aisle for good, like the item sheet's Aisle, with Undo. iPhone has no long-press event for a button, so a 500 ms hold does it; Android's long press is used too. The tap that ends a hold doesn't open the item sheet.

## Heading out

- When a phone on a shared list taps Start Shopping, the other phone's List shows a calm line under the add box: "Matt is shopping. Add anything now." ("Someone" when that phone hasn't picked its person). It goes away on Done, Finish or leaving the store by Back, and after three hours in case a phone never says so.
- The note rides on `deptOverrides` as `@shop/<phone>`: `{ by, at }`, so it syncs as an existing 'd' record with no new record kind. Stores and routes ignore it (it has a slash, so it isn't a plain department key, and no store has the id `@shop`). The phone id is random and kept in `shopping-pal.phone`, outside backups, so a restore can't copy it.
- Push to the other phone stays for later, as the review says.

## Not changed

Storage keys, records, routes, backups. Leaving the store by the system Back now ends the shop like Done (it used to leave `prefs.inStore` on).

## Tests (`test/trip-moments.test.mjs`)

Finish's line, the trip's store, Undo, no confirm sheet, badge counts, store matching for deals, the heading-out note (other phones only, ignored by stores and routes, synced as 'd' records), Move to This Aisle, and the deals row's second line.
