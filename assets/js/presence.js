/**
 * "Shopping too" in in-store mode (spec 06): what the other phone just
 * checked off, worked out from the changes live sync brings in. Since spec 13
 * a checked entry carries checkedBy, the person that phone picked, so the bar
 * can name them; without it they are "Someone".
 */
import * as store from './store.js';
import { newRemoteChecks } from './list-logic.js';

/** How long after the other phone's last check the bar stays up. */
export const SHOW_FOR_MS = 15 * 60_000;

let before = snapshot();
let last = null; // { id, name, at, by }
/** Items the other phone just added, by id -> when (spec 20), for a quiet fade. */
const arrivals = new Map();

function snapshot() {
  return Object.fromEntries(
    Object.entries(store.getState().list).map(([id, e]) => [id, { checked: e.checked, updatedAt: e.updatedAt }]),
  );
}

store.subscribe((state, meta = {}) => {
  const after = state.list;
  if (meta.remote) {
    const now = Date.now();
    // A few at a time is someone adding; dozens is a first sync, which stays still.
    const added = Object.keys(after).filter((id) => !before[id]);
    if (added.length <= 3) for (const id of added) arrivals.set(id, now);
    const [newest] = newRemoteChecks(before, after);
    if (newest && (!last || newest.at >= last.at)) {
      last = { ...newest, name: store.itemById(newest.id)?.name ?? 'something' };
    }
  }
  before = snapshot();
});

/** The other phone's latest check, if it was recent enough to show. */
export function lastRemoteCheck(now = Date.now()) {
  if (!last || now - last.at > SHOW_FOR_MS) return null;
  return last;
}

/**
 * True once for a row the other phone added in the last few seconds, so its
 * first draw fades in from a pale accent (spec 20). Never slides or reorders.
 */
export function takeArrival(id, now = Date.now()) {
  const at = arrivals.get(id);
  if (at == null) return false;
  arrivals.delete(id);
  return now - at < 5_000;
}
