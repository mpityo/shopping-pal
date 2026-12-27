/**
 * Stores with their own aisle order (spec 10), without the DOM. Tested in Node.
 *
 * Everything lives in `deptOverrides`, the field that already syncs as 'd'
 * records, so no new record kind is needed (an older phone would delete a
 * kind it doesn't know). Three kinds of key share that field:
 *
 *   'produce'               the household's own department edits, as before.
 *                           Names apply to every store; aisle and order are
 *                           the Walmart store's, so old backups and older
 *                           phones keep working unchanged.
 *   '@store:<id>'           a store: { name, place?, lat?, lng?, at }
 *   '<storeId>/<deptId>'    one store's aisle sign and walking order
 *
 * Older phones read only plain department ids, so they ignore the rest.
 */

/** The store the existing route was set up for. Its route is the plain keys. */
export const HOME_STORE = Object.freeze({
  id: 'walmart-pinellas-park',
  name: 'Walmart Neighborhood Market',
  place: 'Pinellas Park',
});

const STORE_PREFIX = '@store:';

export const storeKey = (id) => `${STORE_PREFIX}${id}`;
export const routeKey = (storeId, deptId) => `${storeId}/${deptId}`;
export const isPlainDeptKey = (key) => !key.startsWith(STORE_PREFIX) && !key.includes('/');

/** Every store, the Walmart one first, then the rest in the order they were added. */
export function listStores(overrides = {}) {
  const added = [];
  let home = { ...HOME_STORE };
  for (const [key, value] of Object.entries(overrides)) {
    if (!key.startsWith(STORE_PREFIX) || !value || typeof value !== 'object') continue;
    const id = key.slice(STORE_PREFIX.length);
    if (id === HOME_STORE.id) home = { ...home, ...value, id };
    else if (value.name) added.push({ ...value, id });
  }
  added.sort((a, b) => (a.at ?? 0) - (b.at ?? 0) || a.id.localeCompare(b.id));
  return [home, ...added];
}

export function findStore(overrides, id) {
  const stores = listStores(overrides);
  return stores.find((s) => s.id === id) ?? stores[0];
}

/** "Walmart Neighborhood Market, Pinellas Park". */
export function storeLabel(store) {
  return store.place ? `${store.name}, ${store.place}` : store.name;
}

/** A short name for small spaces: "Walmart Neighborhood", "Publix". */
export function storeShort(store) {
  return store.name.replace(/\s+(Market|Supermarket|Store|Grocery)$/i, '') || store.name;
}

/**
 * Departments in one store's walking order. Names and signage come from the
 * plain keys (shared by every store). For the Walmart store, aisle and order do
 * too. Any other store starts from the default order with no aisle signs, and
 * keeps its own edits under '<storeId>/<deptId>'.
 */
export function storeDepartments(defaults, overrides = {}, storeId = HOME_STORE.id) {
  const home = storeId === HOME_STORE.id;
  return defaults
    .map((d) => {
      const shared = overrides[d.id] || {};
      const merged = { ...d, ...shared };
      if (home) return merged;
      const own = overrides[routeKey(storeId, d.id)] || {};
      return { ...merged, aisle: own.aisle ?? '—', order: own.order ?? d.order };
    })
    .sort((a, b) => a.order - b.order);
}

/**
 * Where an edit to a department goes: a name is shared by every store; an
 * aisle sign or a place in the walk belongs to the store.
 * Returns [[key, patch], ...].
 */
export function departmentWrites(storeId, deptId, patch) {
  const { name, ...rest } = patch;
  const out = [];
  if (storeId === HOME_STORE.id) return [[deptId, patch]];
  if (name !== undefined) out.push([deptId, { name }]);
  if (Object.keys(rest).length) out.push([routeKey(storeId, deptId), rest]);
  return out;
}

/** Keys that "Reset to Default" clears for one store. */
export function routeKeys(overrides, storeId) {
  return Object.keys(overrides).filter((k) =>
    storeId === HOME_STORE.id ? isPlainDeptKey(k) : k.startsWith(`${storeId}/`),
  );
}

/** Metres between two lat/lng points (haversine), as in Pinload. */
export function distanceM(a, b) {
  const R = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

/** The saved store you are standing in, if one is within `maxM` (Pinload uses 400 m). */
export function nearestStore(stores, pos, maxM = 400) {
  let best = null;
  for (const s of stores) {
    if (s.lat == null || s.lng == null) continue;
    const d = distanceM(pos, s);
    if (d <= maxM && (!best || d < best.d)) best = { store: s, d };
  }
  return best?.store ?? null;
}

/** A new store id from its name: "publix-k3x9". */
export function newStoreId(name, now = Date.now()) {
  const slug = String(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 24);
  return `${slug || 'store'}-${now.toString(36).slice(-4)}`;
}

// ── Which store an item is for (spec 24) ─────────────────────────────────

/** Chains whose shops go by several names, so "Publix Super Market" is Publix. */
const BIG_CHAINS = ['Publix', 'Walmart', 'Target', 'Aldi', 'Costco', 'Sprouts', 'Winn-Dixie', 'Whole Foods', 'Sam’s Club', 'Trader Joe’s'];

const bigChain = (text) => BIG_CHAINS.find((c) => `${text} `.startsWith(`${c.toLowerCase()} `));

/**
 * One key for a chain, however its name is written. Items are marked with a
 * chain, not one shop: a Publix BOGO is good at any Publix. '' for no store.
 */
export function chainKey(name) {
  const text = String(name ?? '').trim().toLowerCase().replace(/'/g, '’').replace(/\s+/g, ' ');
  if (!text) return '';
  return bigChain(text)?.toLowerCase() ?? storeShort({ name: text }).toLowerCase();
}

/** The words for a chain: "Walmart", or your own store's short name, or the name given. */
export function chainLabel(stores, name) {
  const key = chainKey(name);
  if (!key) return '';
  const big = bigChain(key);
  if (big) return big;
  return storeShort(stores.find((s) => chainKey(s.name) === key) ?? { name: String(name).trim() });
}

/**
 * The store a list entry is for, as a name, or '' for any store:
 *   1. the entry's own `store` ('' is a deliberate "Any Store") or the item's
 *   2. a "BOGO at Publix" note, or a bare "BOGO", which is the ad's store
 *   3. the store of a deal it matches this week
 */
export function entryStoreName(entry, { dealAt = '', adAt = '' } = {}) {
  if (entry.store != null) return entry.store;
  const note = String(entry.note || '');
  const at = note.match(/\bbogo\s+at\s+(.+)$/i);
  if (at) return at[1].trim();
  if (/\bbogo\b/i.test(note) && adAt) return adAt;
  return dealAt || '';
}

/** The stores on a list, A to Z: [{ key, label, left }]. Entries carry `at` and `atKey`. */
export function storesOnList(entries) {
  const out = new Map();
  for (const e of entries) {
    if (!e.atKey) continue;
    if (!out.has(e.atKey)) out.set(e.atKey, { key: e.atKey, label: e.at, left: 0 });
    if (!e.checked) out.get(e.atKey).left += 1;
  }
  return [...out.values()].sort((a, b) => a.label.localeCompare(b.label));
}

/**
 * The list for one store: its own items, then the ones that can come from
 * anywhere, so nothing you could get here is missed. Items for other stores
 * are only counted. 'all' is everything in one block, and so is By Store,
 * which already puts Any Store last.
 * Returns { blocks: [{ label, entries }], shown, elsewhere } (elsewhere: left to get).
 */
export function forStore(entries, filter = 'all', { oneBlock = false } = {}) {
  if (filter === 'all') return { blocks: [{ label: null, entries }], shown: entries, elsewhere: 0 };
  const own = entries.filter((e) => e.atKey === filter);
  const any = entries.filter((e) => !e.atKey);
  const shown = [...own, ...any];
  const blocks = oneBlock
    ? [{ label: null, entries: shown }]
    : [
        { label: null, entries: own },
        { label: 'Any Store', entries: any },
      ].filter((b) => b.entries.length);
  return { blocks, shown, elsewhere: entries.filter((e) => e.atKey && e.atKey !== filter && !e.checked).length };
}
