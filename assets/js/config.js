/**
 * Where the live sync server runs (worker/ in this repo). Empty means live
 * sync is off and the list stays on this phone.
 *
 * The same server also answers at shopping-pal-sync.mpityo.workers.dev, which
 * stays on for phones still running an older copy (spec 18).
 */
export const LIVE_SYNC_URL = 'https://sync.pinloaded.com';
