# 10 · Stores with their own aisle order

**Type:** feature · **Size:** medium · Matt: "we shop multiple stores. So Publix first for the bogos and then Walmart ... the aisles should be per store not just one. Pinload has a location that can be selected ... And finds it based on location." Also: "make sure you don't overcrowd the lists and keep the main idea there."

## What changes

- **Stores:** the existing route becomes the store **Walmart Neighborhood Market, Pinellas Park**. Add more with **Add a Store**: a name (Publix, Aldi and others are offered), where it is, then **Use Current Location** or **Save Without Location**.
- **Own aisle order:** each store has its own walking order and aisle signs. Department names stay shared, so renaming "Dairy & Eggs" renames it everywhere. A new store starts from the default order with no aisle signs.
- **One small control:** the store's name on the Start Shopping card (and under In Store) is a chip, "Walmart Neighborhood ⌄". Tap it for **Which Store?**: a row per store and Add a Store. Nothing else is added to the List.
- **Found by location, as in Pinload:** a store saved with your location is picked on Start Shopping when you're within 400 m of it ("At Publix, so aisles are in its order", Undo). The app asks for location only when a store has one saved, and the location stays on the phone.
- **Settings:** Store Route becomes **Stores**: the stores (tap to shop it, Edit to rename, set or forget its location, or remove it), Add a Store, then the route of the store you're shopping. Reset to Default resets that store only.
- **Per phone:** the store in use is a phone setting, so one of you can be at Publix while the other is at Walmart. The stores and their routes are shared.

## Storage

No new keys and no new record kind (an older phone would delete records of a kind it doesn't know). Everything is in `deptOverrides`, which already syncs as 'd' records:

- plain department ids: the household's edits and the Walmart route, exactly as before, so old backups and older phones keep working
- `@store:<id>`: a store `{ name, place?, lat?, lng?, at }`
- `<storeId>/<deptId>`: that store's `{ aisle?, order? }`

An older phone reads only the plain ids. One gap until both phones update: Reset to Default on an older phone clears all of `deptOverrides`, other stores included.

## Where the aisle data came from

`data/departments.js` is a typical Neighborhood Market layout written by hand when the app was made ("a sensible default layout, not live store data"). It was never checked against the Pinellas Park store. Walmart's site could not be opened from here to check per-store aisle locations, so it stays unverified; Settings now says so.

## Tests (`test/stores.test.mjs`, `test/store.test.mjs`)

The Walmart store needs no migration; another store keeps its own order with shared names; edits land on the right keys; stores sync as 'd' records and an older phone ignores them; nearest store within 400 m; add, switch, reset one store, remove; an old backup restores as the Walmart route.
