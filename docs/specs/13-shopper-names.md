# 13 · Names on live activity

**Type:** feature · **Size:** small · Matt said yes to named shoppers (Dec 14 and 15). Live sync said "Someone" because it carried no name.

## What changes

- **Each phone picks once who uses it.** On a shared list with two or more people, the List shows a small card: "Who uses this phone?" with a chip per person and Not Now. Picking, or Not Now, puts the card away for good. If the household still has placeholder names (Person 1, Person 2), the card asks to name the household instead, with Name Household and Not Now.
- **Settings, Household, This Phone** shows the pick and changes it, with No One to stop.
- **"Sam is shopping too"** in in-store mode when the other phone picked Sam. It stays "Someone is shopping too" when that phone picked no one, picked a placeholder, or picked the same person as this phone.
- **"Added by Sam"** on a List row's second line, on a shared list, when another phone's person added it. Nothing shows for this phone's own adds, or when the list isn't shared.

## How it travels

- Who uses this phone is a per-phone pref, `prefs.me` (a person id), with `prefs.meAsked` for the one-time card. Prefs never sync.
- A new list entry gets `by` (this phone's person), and checking it sets `checkedBy`; unchecking and Uncheck All clear `checkedBy`. Both are fields inside the existing `l:` list records, so there's no new record kind, and an older phone keeps the fields when it edits an entry. Nothing is added when the phone has no pick, so the old shape is unchanged.
- Names come from the shared household (`people`), so renaming Sam renames them everywhere. A removed person stops being anyone's pick.

## Code

`store.js` (`me`, `setMe`, `shownName`, marks in `addToList` and `toggleChecked`), `list-logic.newRemoteChecks` (carries `by`), `presence.js`, `views/in-store.js`, `views/list.js` (`whoCard`, `addedBy`), `views/settings.js` (`thisPhone`), styles at the end of `app.css`.

## Tests

`test/store.test.mjs`: no marks without a pick; adds and checks marked with a pick; unchecking clears; re-adding keeps the first adder; the marks survive a trip through records; prefs never become records; placeholders aren't shown; removing the person clears the pick; Not Now answers the question. `test/list-logic.test.mjs`: shopping too carries who checked.
