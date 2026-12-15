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

function snapshot() {
  return Object.fromEntries(
    Object.entries(store.getState().list).map(([id, e]) => [id, { checked: e.checked, updatedAt: e.updatedAt }]),
  );
}

store.subscribe((state, meta = {}) => {
  const after = state.list;
  if (meta.remote) {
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
