# 08 · Deal matching that makes sense

**Type:** fix · **Size:** medium · From the Dec 15 review of Deals. Matt: "So not just cheese but sliced cheese. Some things we buy for the brand and other is for the name, but it should make sense ... esp if bought before."

## Problem

The old matcher paired a deal with an item when they shared one content word. That gave smoked paprika and smoked salmon for Eckrich kielbasa, sour cream and cream cheese for Ben & Jerry's, shredded carrots for Kraft shredded cheese, sea salt for caramels and Pacific whiting for Pacific Foods. Add All took every one of them.

## Matching (`assets/js/deal-match.js`, no DOM)

- Each item and deal is read as a **head** (what it is: cheese, bread, ice cream) and **modifiers** (sliced, light, a brand). The head is the last grocery noun, or a compound like sour cream, cream cheese, sea salt, olive oil, lunch meat.
- A match needs the same head. A generic deal head (cheese, meat, fish, fruit, vegetable) can match a one-word item that names it ("Mozzarella").
- **Kind and form decide:** if the deal says turkey, wheat, shredded, sliced, ground or smoked and the item doesn't (or the item says it and the deal doesn't), it isn't a match. Sliced turkey is not ground turkey.
- **Brand and flavor only narrow:** a different brand or flavor makes a **close** match, not a strong one.
- **Brand items:** an item with no grocery noun (La Croix, Jello) matches when its whole name is in the deal.
- **Spanish twins:** the ad lists some deals twice, once in Spanish. The Spanish copy is dropped; Spanish-only lines are read in English.
- **History:** items bought before rank first and the reason says how often.

## Deals screen

- Each match shows the deal, then "For {item}" and one line on why: "Both are shredded cheese", "Same name: La Croix", "Close: yours is light vanilla", "· bought 6 times".
- Groups: **For Things You Buy** (strong), **Close Matches**, **Everything Else**.
- **Add All** and the summary count strong matches only. The summary names the store from the feed: "12 things you buy are BOGO at Publix".
- **Not This** on each match: the deal stops matching that item, with Undo. It sticks across weeks (keyed by deal title) and syncs, because it lives on the item's override (`dealsDeclined`), not a new record kind. ⋯ **Matches Turned Down** lists them with Restore.

## List

The BOGO tag on rows and the card's "N on BOGO at Publix" use strong matches only, so the List stays as it was apart from fewer wrong tags.

## Tests (`test/deal-match.test.mjs`)

- Every pairing named above does not match, including against the real `data/bogos.json`.
- Right pairings are strong with a reason; close matches say what differs; brand items match by name.
- History ranks first; Spanish twins drop; Not This sticks and restores; Add All takes strong only.

## Not changed

`data/bogos.json` (bot-owned), storage keys, record kinds, routes.
