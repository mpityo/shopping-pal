# 24 · Stores on the list, and a store mode that shows everything

Matt, Dec 27: "When shopping I can only select one store but the list can be for multiple stores. The sections auto hide themselves but I need to see all of them. There is no way to remove an item when in shop mode. There should be a way to filter or sort by specific store items. Like bogos at Publix should be marked Publix."

## What changes

- **Items carry their store.** It shows under the name ("Publix · 2 bunches"). It's worked out in this order (`entryStoreName`): the store set on it, a "BOGO at Publix" note, then the store of a BOGO it matches this week. No store means any store.
- **Adding from Deals marks the ad's store.** BOGOs already on the list are marked too, through their note or their match. A BOGO tag shows when the item is for the ad's store, whichever store this phone is shopping (this replaces spec 19's rule).
- **Set it by hand** in the item's sheet, under For. Like the aisle, it sticks to the item. Adding it from Deals still sends that week's to the ad's store.
- **Store chips** on the List and in store mode: All Stores, Publix 16, Walmart 3. A store shows its own items first, then Any Store under a heading, and "3 more for other stores · Show All" at the end, so nothing is hidden without saying so. No chips until something has a store.
- **A chip also walks that store's aisles.** Publix is added to your stores the first time you pick it, in the starting aisle order. The chip is per phone (`prefs.storeFilter`).
- **By Store** joins Sort: a card for each store, Any Store last, each in walking order.
- **Store mode keeps every section open and in its place.** Finished ones say Done and keep their checked rows. The one you're in still has the outline.
- **Remove while shopping.** Each row has a ⋯ with Remove from List (with Undo), Details and Move to This Aisle. A swipe left or a long press works too.
- **One trip can cover two stores.** Finish saves each item under the store it was for; the rest go to the store this phone is shopping.

## Data

- `list[id].store`, inside the existing `l:` record: a chain's name, `''` for Any Store on purpose, absent when nobody set it. The item's usual store is `store` on its override. No new record kind. Older phones keep the field and ignore it.
- Items are marked with a chain, not one shop (`chainKey`): any Publix is Publix, and Walmart Supercenter and Neighborhood Market are both Walmart.
- A store added by a chip gets its id from the chain (`publix`), so two phones make the same one.

## Not changed

The Picked Up fold on the List, how the ad is pulled, storage keys, routes and backups.

## Tests (`test/list-stores.test.mjs`)

Chains, where a store comes from, deal marks, the chips' view, By Store, picking a chip, syncing, Undo, two-store trips, and store mode's open sections and Remove.
