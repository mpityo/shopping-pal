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
