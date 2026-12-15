# 21 · App icon badge on iPhone

Spec 19 put what's left on the app icon with `navigator.setAppBadge`. An iPhone Home Screen web app may only badge its icon once notifications are allowed, and Cartload never asked, so the iPhone icon stayed plain. Matt said yes to asking.

## What changes

- **One quiet offer on the List.** On an iPhone, in the Home Screen app, when notifications haven't been asked yet and the list has something on it: one line under the Start Shopping card, "Show what's left on the app icon?" with **Turn On** and ×. Either answer hides it for good on that phone (`shopping-pal.badgeAsked` in localStorage, outside backups and sync, since permission is per phone).
- **Turn On** asks the iPhone for notification permission (it must come from a tap), then sets the badge right away. If the answer is no, a toast says the icon stays plain.
- **Settings › App Icon Badge**, shown only where a badge is possible. It says what the badge does and where it stands: On, Off with Turn On, turned off in the iPhone's Settings (with where to turn it back on), or "add to the Home Screen first" in Safari.
- Cartload never sends a notification. The permission is only what lets the icon show the count.
- Elsewhere nothing is asked: where a web app can badge its icon without permission it just does, and where it can't, the row and the offer don't show.

## Code

`assets/js/badge.js`: `badgeState` (DOM-free), `currentBadgeState`, `shouldOffer`, `markAsked`, `askForBadge`, and `showBadge` (moved from app.js; it forgets the last count after permission changes so the next draw sets it).

## Not changed

Storage keys, records, routes, backups, the count itself (spec 19's `badgeCount`).

## Tests (`test/app-badge.test.mjs`)

The states for iPhone in Safari, iPhone installed (asked, allowed, turned down), and other phones; the offer only when unasked; badge.js in the offline shell; Settings hides the row where no badge is possible.
