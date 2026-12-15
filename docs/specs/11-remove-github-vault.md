# 11 · Remove the GitHub vault

**Type:** cleanup · **Size:** small · Matt: "The GitHub sync can be removed." Both phones show Live. Closes audit issue 9 (a repo-write token inside an encrypted file in a public repo, and commits that show when the house shops).

## What changes for the household

Nothing on the List. Settings → Shared List shows only live sync: Invite Link, Sync Now, Rotate Key, Forget Device, or Create the Shared List and Open With a Link on a phone that isn't set up. The GitHub token screens, Save Now, the repo settings and the "Read only" state are gone.

## What goes

- `assets/js/sync.js`: the GitHub path (reading and committing `data/vault.json`, the token, polling, the 5 s commit batching, the passphrase upgrade, rotating the file's key). What's left is which list this phone is in (the key, invite links) and starting live sync.
- `assets/js/views/sharing.js`: Create with a token, Open with a token or old passphrase, the Access Token dialog and the repo fields.
- `assets/js/crypto.js`: `seal`/`open` for the file and the old passphrase key. Key generation, `isValidKey` and `liveKeys` stay.
- `data/vault.json`, and the Pages workflow's exception for it.
- `app.js` no longer calls `schedulePush` (live sync already watches the store).

## What stays

- Storage keys: `shopping-pal.sync` keeps its name. On load it's cleaned to `{ enabled, remember, key, mode: 'live' }`, so any GitHub token saved on a phone is deleted from it.
- Invite links (`#/list?k=`) and pasted keys, unchanged. A phone still set up for the GitHub file joins live sync with its key, bringing what it has; the room keeps the newest edit of each record.
- Old backups: Export and Import a Backup never touched the vault and are unchanged.
- The BOGO bot (`refresh-bogos.yml`) commits only `data/bogos.json` and never used the vault.

## For Matt

The file is gone from the repo, but earlier versions stay in its history. The token that was inside it should be revoked on GitHub (Settings → Developer settings → Fine-grained tokens) if it hasn't been.

## Tests

`test/sync.test.mjs`: a phone set up for the GitHub file loads with its key and no token or repo settings, counts as live and keeps its invite link; the GitHub functions are gone; Forget Device clears the setup; invite links and pasted keys still open a list.
