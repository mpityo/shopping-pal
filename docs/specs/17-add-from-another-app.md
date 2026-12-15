# 17 · Add from another app

The plan (Dec 14): the apps stay separate but talk to each other.
Pinload sends calories to a nutrition app, which recommends foods and meals
and can put the food those need onto the Cartload list. This spec is
Cartload's side of that hand-off.

## The link

The other app opens Cartload with a link:

```
https://mpityo.github.io/shopping-pal/#/list?add=<payload>
```

The payload is base64url JSON (no padding):

```json
{ "v": 1, "from": "Nutrition", "for": "Tuesday dinners",
  "items": [{ "name": "Chicken thighs", "qty": 2, "note": "2 lb" }] }
```

- `items` is required. Each is `{ name, qty?, note? }` or just a name.
- `from` names the app on the sheet ("Add from Nutrition"). `for` is an
  optional line under the title, such as the meal or the week.
- Cartload keeps at most 60 items, 80 characters per name or note and 40 for
  the labels. Quantity is a whole number from 1 to 99. Repeated names merge.
- `encodeHandoff()` in `assets/js/handoff.js` builds the payload, so the other
  app can copy it.

## What Cartload does

1. Takes `add` off the address straight away, so a reload doesn't ask again.
   An invite key (`k`) in the same link is kept and opens the shared list.
2. Matches each name the way receipt lines are matched: a taught receipt
   alias or a clear match uses the existing item, anything else becomes a new
   item with the name as given.
3. Shows "Add from Nutrition" with a row per item: ticked, except items
   already on the list, which say so and start unticked.
4. Adds the ticked items only when someone presses Add, then shows the List.

A link from anywhere can only offer items; nothing changes without a press.

## Phones

- Android: the link opens the installed app.
- iPhone: a link opens Safari, and a Home Screen app keeps its own storage
  apart from Safari. Items added in Safari still reach every phone as long as
  Safari has the shared list open (live sync), which the invite key in the
  link takes care of. A nutrition app built with an iPhone wrapper, or a
  future Cartload one, could open the Home Screen copy directly.

## Later

The nutrition app could write to the shared list through the live sync
server instead of a link. That needs the household's list key in the other
app, so it waits until the nutrition app exists.

## Check

- A link with three items, one already on the list, shows two ticked and one
  "Already on the list"; Add puts two on the list with their quantity and note.
- A broken payload shows "That link didn't have any items Cartload could read".
