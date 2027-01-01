# 23 · Pull the ad again

Matt, Dec 25: "Is there a way to have the deals list repull if it was unsuccessful? Right now it's saying it didn't work and we can add deals by hand."

There never was a refresh in the app. The ad came only from a daily GitHub job. On Dec 24 the ad's source stopped listing Publix's weekly ad (the old one was over, the next starts Dec 26), so the job published 4 digital coupons in place of 154 deals, and nothing in the app could ask again.

## What changes

- **Try Again** on the notice in Deals, whenever the ad is missing, over, old or partial. It says Checking… while it works, then a toast says how many deals came in, that the ad isn't posted yet, or that it couldn't be reached.
- **Refresh the Ad** under ⋯ in Deals, any time.
- **By itself:** when Cartload opens or comes back to the front with no current ad, it tries again quietly, at most every 30 minutes. It waits if someone is typing.
- The notice says what's true: "This week's ad isn't in yet", with the number of digital coupons, instead of "Only part of this week's ad came through".
- **A bad pull can't wipe a good ad.** If the daily job gets only coupons while the ad it has is still running, it keeps that ad. Once the ad has ended it doesn't, so old deals are never shown as this week's.
- The end date comes from the ad itself when it's given, not from a guess.

## Follow-up (Dec 27)

Matt's phone still showed the old ad after the new one was live. The app read the ad only when it started, and an installed app can stay open for days.

- The ad is read again whenever Cartload comes back to the front (at most every 10 minutes).
- A new version of Cartload that is waiting swaps in when the app is put away or next opened, unless someone is typing or a sheet is open. The four-second Reload offer stays for the rest.

## Code

- `worker/src/publix-ad.js`: the fetching, moved out of `scripts/fetch-publix-bogos.mjs` and shared by the daily job and the sync server.
- `GET https://sync.pinloaded.com/ad` pulls the ad now. The answer is shared for an hour once the weekly ad is in, a minute while it isn't. The deploy passes `PUBLIX_POSTAL_CODE` and `PUBLIX_STORE_NUMBER` from the repository's variables, and checks `/ad` afterwards.
- `assets/js/deals-data.js`: `hasCurrentAd`, `betterFeed`, `pulledAd`, `pullAdNow`. A pulled ad is kept on the phone in `shopping-pal.pulledAd`, outside backups and sync, so it's there in a store with no signal.
- Discovery in the Refresh Publix BOGOs workflow is its own read-only job, so it can run from a branch, and it now lists the area's flyers.

## Not changed

Existing storage keys, records, routes, live sync, deals added by hand.

## Tests (`test/pull-ad.test.mjs`)

Pulling with and without the weekly ad, the end date, keeping a running ad and dropping an ended one, which feed wins, and what Try Again reports when the server or the ad can't be reached.
