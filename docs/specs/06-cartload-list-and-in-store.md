# 06 · Cartload, part 2: the List and in-store mode

**Type:** redesign · **Size:** large · Part 2 of the approved [redesign](https://claude.ai/artifact/HWGnCsAKdfC8Md516Xk8Bw). Matt's notes: keep the current functionality, adding items mid-shop, easy to navigate, sorting by different things; "don't lose sight of the main focus of the app".

## List (planning)

Top to bottom:

1. Large title **List**, ⋯ (Share, Print, Uncheck All, Clear List) and the profile button.
2. **Add an item** box, first on the screen. Same type-ahead as today (catalog matches, then "Add 'x' as a new item"). Return adds and keeps the box focused for the next item.
3. A rubber-black card: "13 items · 6 aisles", the store, "3 on BOGO", and **Start Shopping**. With an empty list it says "Nothing on the list" and the button is hidden.
4. One deals row when regulars are on BOGO: "9 of your regulars are BOGO", opening Deals. Snoozed per ad, as the toast was.
5. **Sort**: a segmented control, Aisle · Section · Person · A to Z (today's Store route, Notes sections, Who it's for, Flat list; same `groupBy` pref values). Hide Picked Up moves to the ⋯ menu.
6. Groups: inset rounded groups headed by the department name with the count at the right. Aisle sort uses each item's department, the same guess as today.
7. Rows: a round check, the name, an optional second line (note, who it's for, "Alex added"), the quantity when it isn't 1 (`×2`), and a yellow BOGO shelf tag when it's on deal. Tap the row for its sheet; tap the check to check it. Swipe left to remove, with Undo.

## In-store mode

**Start Shopping** opens it full screen (route `#/list?shop`), dark rubber surface, like Pinload's workout screen. It is the List with everything but checking and adding stripped away.

- Header: **Done** (back to the List, the shop continues), "In Store · 5 of 13 picked up", **Finish** (today's Finish trip, same rules).
- Sort is there too, the same four options.
- The current group is the first group with something unchecked, shown open with an accent outline and "1 of 3". There is no pin or bar.
- Below it, **Still to Get**: the other groups with "2 left", each tap-to-open. Finished groups fold into one line ("Produce done · 4 picked up"), tap to reopen.
- Checked items fall to the bottom of their group, struck through, so the next one is always at the top.
- **Add an item** sits at the bottom, above the home indicator, always in thumb reach; added items land in their group at once.
- When another phone is live in the same household, a bar above the add box says "Alex is shopping too · Checked Milk · just now" (from live sync presence; no change to sync code beyond reading what `live.js` already exposes, or hidden if it doesn't).
- The screen stays awake while in-store mode is open where the browser allows it (Wake Lock), and lets go on Done or Finish.
- Leaving the app and coming back returns to in-store mode until Done or Finish.

## Item sheet

Tap any row (List or in store):

- Name, a BOGO line when it's on deal ("The Greek Gods · Publix, ends Tuesday").
- Quantity stepper, **For** (Everyone or a person), **Note**.
- **Aisle**: the department, marked "Guessed from the item. Change it once and it sticks." when it came from the seed or the AI hint; changing it edits the item (today's `updateItem`), not just this week's entry.
- **Remove from List**.

## Nothing lost

| Today | In Cartload |
| --- | --- |
| Type to add, with catalog suggestions | Add box on List and at the bottom of in-store mode |
| Group by Store route, Notes sections, Who it's for, Flat list | Sort: Aisle, Section, Person, A to Z, on List and in store |
| Show: Hide picked up, person filter | Hide Picked Up in ⋯; By Person sort |
| − 1 + stepper, note and × on every row | Item sheet; swipe left to remove |
| Department guessed per item | Shown on the item sheet as guessed, fixable |
| Share, Print, Uncheck all, Finish trip | ⋯ menu; Finish in the in-store header |
| Suggestions (regulars on BOGO) | One deals row on List |
| Live sync | Unchanged, plus "shopping too" in store |

## Tests

- DOM-free helpers for the grouping (`groupEntries(entries, sort)`), the current group and the folded groups, with tests.
- Browser check on iPhone and Android sizes: add mid-shop, check off, sort change in store, Done/Finish, item sheet edits sync to a second browser.
