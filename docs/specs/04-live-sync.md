# 04 · Live sync

**Type:** feature / rewrite · **Size:** large · Issues 1–9 and 15 of the [audit](https://claude.ai/artifact/QMX7cvegDN9CAvCqdjPthh). Option A of the proposal.

## What changes for the household

A check-off, an added item or a finished trip shows on every other phone in about a fifth of a second (measured locally between two browsers). Offline edits are kept and sent when signal comes back. Invite links stay the same. No GitHub token any more.

## Pieces

| File | What it does |
| --- | --- |
| `worker/src/index.js` | Cloudflare Worker. Routes `/r/<room>` to that household's Durable Object; WebSocket for live, `POST` as a fallback. Refuses other sites' pages. |
| `worker/src/room-core.js` | The room's rules, without Cloudflare, so they are tested in Node: first phone claims the room, newest clock wins per record, catch-up in pages, size limits. |
| `assets/js/records.js` | The shared state as records (`l:<item>`, `t:<trip>`, `p:<person>`…), stable hashing, the clock, and "what changed locally". |
| `assets/js/live.js` | The phone's side: socket, outbox that survives closing the app, catch-up, applying the other phones' records, ping/pong to spot dead connections, backoff, HTTP polling if WebSockets are blocked. |
| `assets/js/crypto.js` `liveKeys` | HKDF from the list key: room id, auth proof, an HMAC key for record ids, an AES-GCM key for values (record id bound in as associated data). |
| `assets/js/config.js` | `LIVE_SYNC_URL`. Empty = live sync not deployed, GitHub file as before. |
| `.github/workflows/deploy-sync.yml` | Deploys `worker/` when it changes, once the Cloudflare secrets exist. |

## How a change travels

1. Any store change → `localChanges(known, toRecords(state))` finds the records that differ from what this phone last agreed with the room.
2. Each gets a new hybrid logical clock (milliseconds, counter, device) and goes in the outbox.
3. The outbox is sealed and sent as one `put`. The room keeps a record only if its clock is newer than the room's copy, gives it a sequence number, and passes it to every other phone. Refused records come back as `newer`, so the sender catches up.
4. A phone applies a record only if its clock is newer than its own. Applying happens in one synchronous step after decrypting, so a tap made at the same moment is never overwritten.
5. A delete is a record like any other, so it can't be undone by a stale copy and never expires.

## Moving from the GitHub file

- A phone that has the key and the GitHub setup pulls the file one last time, switches to `mode: 'live'`, and joins the room.
- First phone into an empty room uploads everything. Later phones take what the room has, and add only what the room lacks (tested: a stale quantity loses, an item only on the late phone is added).
- `data/vault.json` stays in the repo, untouched, until every phone has moved; removing it and the token screens is the next spec.

## Security

- The key never leaves the phone. The server sees a room id and an auth value derived from it one-way, record ids that are HMACs, and AES-GCM ciphertext.
- The room is claimed by the first phone that proves the key; nobody without the link can compute the room id to get there first.
- CORS and the WebSocket origin check allow the site's origin (`ALLOWED_ORIGINS`) and localhost only.
- Rotating the key moves the list to a new room. Old links still open the old room, which no longer changes.

## Limits

Cloudflare free plan: 100,000 requests a day (an incoming WebSocket message counts as 1/20 of one), 5 GB stored; idle sockets hibernate and cost nothing. Per room: 50,000 records, 64 KB each.

## Tests

`test/live.test.mjs`: records round-trip, hashing, clocks with a phone running behind, local changes, key separation and record binding, room claim, newest-wins in both orders, paging, malformed records. Two-phone runs against `wrangler dev` in Chromium: check-off both ways (~180 ms), delete, offline edits on both sides converging, reload, migration from the GitHub mode.
