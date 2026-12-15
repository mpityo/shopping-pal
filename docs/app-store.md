# What the App Store would take

Cartload isn't planned for the App Store. This note is here so the decision
is quick if that changes.

## What it would get us

- Receipts from the iPhone share sheet. A Home Screen web app can't appear
  there; a native app with a share extension can.
- The nutrition hand-off (spec 17) opening the installed app directly,
  instead of Safari.
- A Home Screen widget, and "Add to list" from Siri.
- One install for both phones, with no "Add to Home Screen" step.

## What it would cost

- Apple Developer Program: a yearly fee, in Matt's name or a business's.
  Google Play has a one-time fee for the Android phone.
- A native wrapper around the web app, like Pinload's, plus at least one
  native feature (the share extension is the obvious one). Apple turns down
  apps that are only a website in a frame (guideline 4.2).
- A privacy page and App Store screenshots. Cartload keeps the list encrypted
  and collects nothing, which keeps the privacy answers short.
- Review on every update that changes native code. Web changes can still
  ship the usual way if the wrapper loads the hosted app.

## Before starting

1. Search the name. A Shopify app already uses "Cartload". Check the USPTO
   trademark search and the App Store, and pick another name if either shows
   a grocery or shopping app with it.
2. Reserve the name in App Store Connect, which holds it while the app is
   built.
3. Decide where the app is hosted. A wrapper can load the GitHub Pages
   address; moving to a pinloaded.com address first would mean moving each
   phone's data (spec 18 explains why).

Matt is the one to sign up, pay, accept Apple's terms and submit.
