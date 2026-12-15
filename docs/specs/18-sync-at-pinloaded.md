# 18 · Live sync at sync.pinloaded.com

Audit step 3: give the live sync server an address on the family domain.

## Plan

1. Add `sync.pinloaded.com` as a Cloudflare custom domain on the
   `shopping-pal-sync` worker, next to the workers.dev address, which stays
   on (`workers_dev = true`). The deploy checks that both answer `/health`.
2. Once the new address answers, point `LIVE_SYNC_URL` in config.js at it.
   It is the same worker and the same rooms, so the list carries on. Phones
   still on an older copy keep using workers.dev until they update, which is
   why that address is never turned off.

The custom domain needs pinloaded.com to be a zone on the same Cloudflare
account as the worker, and the deploy token must be allowed to add it. If
the deploy can't, step 1 is undone and the domain is added once by hand in
Cloudflare: Workers & Pages, shopping-pal-sync, Settings, Domains & Routes.

## Not moving the app

Hosting the app itself at `list.pinloaded.com` would change its origin. Each
phone's list, items, trips and the shared-list key live in storage tied to
the origin, and an iPhone Home Screen app would have to be added again. That
needs its own plan (export from the old address, import at the new one), so
the app stays at mpityo.github.io for now and only sync moves.

## Check

- `https://sync.pinloaded.com/health` and the workers.dev address both say
  the sync is running.
- After step 2, a change on one phone shows on the other.
