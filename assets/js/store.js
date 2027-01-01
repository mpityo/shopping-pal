/**
 * All application state, persisted to localStorage.
 *
 * The seed catalog ships with the site and is never written to. User changes
 * are stored as a thin layer on top of it (overrides / customs / archived),
 * so a site update can add or fix seed items without clobbering edits.
 */
import { CATALOG, DEFAULT_PEOPLE } from './data/catalog.js';
import { DEPARTMENTS } from './data/departments.js';
import * as S from './stores.js';
import { normalize, localDate } from './util.js';
import * as L from './list-logic.js';

const KEY = 'shopping-pal.v1';
const listeners = new Set();

const defaultState = () => ({
  version: 1,
  /** id -> { qty, note, checked, addedAt, updatedAt, by?, checkedBy?, store? } (by: person ids, spec 13; store: a chain's name, '' for any, spec 24) */
  list: {},
  /** id -> timestamp, so a removal on one phone is not undone by another */
  listRemoved: {},
  /** trip ids deleted locally, for the same reason */
  tripsRemoved: [],
  /** id -> { name?, dept?, note?, favorite? } */
  overrides: {},
  /** user-created catalog items */
  customs: [],
  /** seed ids the user removed from the catalog */
  archived: [],
  /**
   * id -> { aisle?, name?, order? }. Also holds the stores and their own
   * routes since spec 10: '@store:<id>' and '<storeId>/<deptId>' keys
   * (see stores.js), so they sync with no new record kind.
   */
  deptOverrides: {},
  /** completed shopping trips, oldest first */
  trips: [],
  /** manually entered deals, for when the Publix feed is unavailable */
  manualDeals: [],
  /** receipt text -> catalog item id, taught once in the import review */
  aliases: {},
  /** fingerprint -> { date, store, at }, so the same receipt is not imported twice */
  importedReceipts: {},
  /**
   * Receipt lines left out of an import because nothing in the catalog was
   * them. Keyed by normalized wording -> { name, seen: [{ date, store,
   * priceCents, qty }] }. Kept because buying something three times in a month
   * that the catalog has never heard of is exactly the signal worth surfacing,
   * and the purchases can be backfilled once it is adopted.
   */
  unmatched: {},
  /** Keys explicitly dismissed, so "no thanks" is not asked again. */
  unmatchedIgnored: [],
  /** household members, named in the app rather than in code */
  people: DEFAULT_PEOPLE.map((p) => ({ ...p })),
  peopleUpdatedAt: 0,
  prefs: {
    groupBy: 'dept',
    hideChecked: false, // unused since spec 20: Picked Up is a fold (pickedOpen)
    /** The List's Picked Up fold is open (spec 20). Per phone. */
    pickedOpen: false,
    person: 'all',
    /**
     * Suggestions start folded away. They sat between the search box and the
     * list, so on a phone the list itself started below the fold — the one
     * thing the page exists to show. Opening them is one tap and the choice
     * sticks.
     */
    suggestionsOpen: false,
    theme: 'auto',
    lastSeenDeals: null,
    /** The store this phone is shopping (spec 10). Per phone: one of you can be at Publix, the other at Walmart. */
    storeId: S.HOME_STORE.id,
    /** The store chip in use on the List and in the store (spec 24): a chainKey, or 'all'. */
    storeFilter: 'all',
    /** In-store mode is open on this phone (spec 06): reopening the app goes back to it. */
    inStore: false,
    /** The ad whose "regulars are BOGO" row was dismissed on the List. */
    dealsSnoozed: null,
    /** Items' chip and sort (spec 12), per phone like the List's sort. */
    itemsFilter: 'all',
    itemsSort: 'aisle',
    /**
     * Which household person uses this phone (spec 13), so live sync can say
     * who added or checked something. Per phone, never shared. meAsked: the
     * one-time question was answered or put off.
     */
    me: null,
    meAsked: false,
    /**
     * Claude assistance, per device. Flat keys rather than a nested object so
     * they merge with the defaults on load. These only matter when a key has
     * been added in Setup; without one every feature is simply absent.
     */
    aiMatch: true,
    aiDept: true,
  },
});

let state = load();

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw);
    return {
      ...defaultState(),
      ...parsed,
      prefs: { ...defaultState().prefs, ...(parsed.prefs || {}) },
    };
  } catch {
    return defaultState();
  }
}

/** Set when the last save to this phone failed, so the app can say so. */
let saveError = null;

/** Returns false when the phone refused the save (usually: storage full). */
export function persist() {
  try {
    localStorage.setItem(KEY, JSON.stringify(state));
    saveError = null;
    return true;
  } catch (err) {
    saveError = { name: err?.name || 'Error', at: Date.now() };
    return false;
  }
}

export function saveStatus() {
  return { ok: !saveError, error: saveError };
}

/** `meta.remote` marks a change that came from another phone. */
function emit(meta = {}) {
  persist();
  for (const fn of listeners) fn(state, meta);
}

/** Test-only: swap state without touching storage or listeners. */
export function _resetForTests(next = defaultState()) {
  state = next;
}

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getState() {
  return state;
}

// ── Derived data ─────────────────────────────────────────────────────────

/** The catalog the user actually sees: seed + customs, with overrides applied. */
export function items() {
  const archived = new Set(state.archived);
  const base = CATALOG.filter((i) => !archived.has(i.id));
  return [...base, ...state.customs].map((item) => ({
    ...item,
    ...(state.overrides[item.id] || {}),
  }));
}

export function itemById(id) {
  return items().find((i) => i.id === id) ?? null;
}

/** Departments in the walking order of a store, the current one by default (spec 10). */
export function departments(storeId = currentStoreId()) {
  return S.storeDepartments(DEPARTMENTS, state.deptOverrides, storeId);
}

// ── Stores (spec 10) ─────────────────────────────────────────────────────

export function stores() {
  return S.listStores(state.deptOverrides);
}

export function currentStoreId() {
  const id = state.prefs.storeId;
  return stores().some((s) => s.id === id) ? id : S.HOME_STORE.id;
}

export function currentStore() {
  return S.findStore(state.deptOverrides, currentStoreId());
}

export function setCurrentStore(id) {
  if (!stores().some((s) => s.id === id)) return;
  useStore(id);
  emit();
}

/** This phone shops `id`; if one store's items are showing, they follow it (spec 24). */
function useStore(id) {
  const filter = state.prefs.storeFilter;
  const follow = filter && filter !== 'all' ? S.chainKey(S.findStore(state.deptOverrides, id).name) : 'all';
  state.prefs = { ...state.prefs, storeId: id, storeFilter: follow };
}

/**
 * Show one store's items (spec 24), or 'all'. Picking a store also walks the
 * aisles in its order. A chain you have no store for yet (Publix, from its ad)
 * is added, with an id made from its name so two phones make the same one.
 */
export function setStoreFilter(key, name = '') {
  if (key === 'all') {
    setPref('storeFilter', 'all');
    return;
  }
  const same = (s) => S.chainKey(s.name) === key;
  let to = same(currentStore()) ? currentStore() : stores().find(same);
  if (!to) {
    const id = key.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'store';
    state.deptOverrides[S.storeKey(id)] = { name: name || key, at: Date.now() };
    to = { id };
  }
  state.prefs = { ...state.prefs, storeFilter: key, storeId: to.id };
  emit();
}

/** Adds a store and, unless `use` is false, makes it this phone's. Returns its id. */
export function addStore({ name, place = '', lat = null, lng = null, use = true }) {
  const clean = String(name ?? '').trim();
  if (!clean) return null;
  const id = S.newStoreId(clean);
  const record = { name: clean, at: Date.now() };
  if (place.trim()) record.place = place.trim();
  if (lat != null && lng != null) Object.assign(record, { lat, lng });
  state.deptOverrides[S.storeKey(id)] = record;
  if (use) useStore(id);
  emit();
  return id;
}

/** Rename a store, or save where it is ({ lat, lng }); null clears a field. */
export function updateStore(id, patch) {
  const key = S.storeKey(id);
  const before = state.deptOverrides[key] ?? (id === S.HOME_STORE.id ? {} : null);
  if (!before) return;
  const next = { ...before, ...patch };
  for (const [k, v] of Object.entries(next)) if (v == null || v === '') delete next[k];
  state.deptOverrides[key] = next;
  emit();
}

/** Forget a store and its route. The Walmart store holds the original route, so it stays. */
export function removeStore(id) {
  if (id === S.HOME_STORE.id) return;
  delete state.deptOverrides[S.storeKey(id)];
  for (const k of S.routeKeys(state.deptOverrides, id)) delete state.deptOverrides[k];
  if (state.prefs.storeId === id) state.prefs = { ...state.prefs, storeId: S.HOME_STORE.id, storeFilter: 'all' };
  emit();
}

/** Items currently on the shopping list, in the order the store is walked. */
export function listEntries() {
  const byId = new Map(items().map((i) => [i.id, i]));
  const order = new Map(departments().map((d, idx) => [d.id, idx]));
  return Object.entries(state.list)
    .map(([id, entry]) => {
      const item = byId.get(id);
      if (!item) return null;
      // The catalog note ("2 bunches") is the default until one is typed in
      // for this week, so it must not be clobbered by the entry's empty note.
      return { ...item, ...entry, id, note: entry.note || item.note || '' };
    })
    .filter(Boolean)
    .sort((a, b) => {
      const da = order.get(a.dept) ?? 999;
      const db = order.get(b.dept) ?? 999;
      if (da !== db) return da - db;
      return a.name.localeCompare(b.name);
    });
}

export function listCount() {
  return Object.keys(state.list).length;
}

export function checkedCount() {
  return Object.values(state.list).filter((e) => e.checked).length;
}

// ── List actions ─────────────────────────────────────────────────────────

export function addToList(id, patch = {}) {
  const now = Date.now();
  if (state.list[id]) {
    state.list[id] = { ...state.list[id], ...patch, updatedAt: now };
  } else {
    state.list[id] = {
      qty: 1,
      note: '',
      checked: false,
      addedAt: now,
      ...(me() ? { by: me() } : {}),
      ...patch,
      updatedAt: now,
    };
  }
  delete state.listRemoved[id];
  emit();
}

export function removeFromList(id) {
  delete state.list[id];
  state.listRemoved[id] = Date.now();
  emit();
}

export function toggleOnList(id) {
  if (state.list[id]) removeFromList(id);
  else addToList(id);
}

export function toggleChecked(id) {
  const entry = state.list[id];
  if (!entry) return;
  entry.checked = !entry.checked;
  if (entry.checked && me()) entry.checkedBy = me();
  else delete entry.checkedBy;
  entry.updatedAt = Date.now();
  emit();
}

export function setQty(id, qty) {
  const entry = state.list[id];
  if (!entry) return;
  entry.qty = Math.max(1, Math.min(99, qty));
  entry.updatedAt = Date.now();
  emit();
}

export function setEntryNote(id, note) {
  const entry = state.list[id];
  if (!entry) return;
  entry.note = note;
  entry.updatedAt = Date.now();
  emit();
}

/** Who this week's entry is for; null is everyone. Overrides the catalog's default. */
export function setEntryPerson(id, person) {
  const entry = state.list[id];
  if (!entry) return;
  entry.person = person || null;
  entry.updatedAt = Date.now();
  emit();
}

/**
 * The store something is for (spec 24), '' for any. Like its aisle, it sticks
 * to the item for next time; a BOGO still sends that week's to the ad's store.
 */
export function setEntryStore(id, name) {
  const entry = state.list[id];
  if (entry) {
    entry.store = name || '';
    entry.updatedAt = Date.now();
  }
  updateItem(id, { store: name || null });
}

export function uncheckAll() {
  const now = Date.now();
  for (const entry of Object.values(state.list)) {
    entry.checked = false;
    delete entry.checkedBy;
    entry.updatedAt = now;
  }
  emit();
}

export function clearList() {
  const now = Date.now();
  for (const id of Object.keys(state.list)) state.listRemoved[id] = now;
  state.list = {};
  emit();
}

/**
 * Archive the checked items as a completed trip. That history is the only
 * source for every trend in Insights, so unchecked items are left on the list
 * rather than silently recorded as bought. Spec 19: the trip says which store
 * it was, and Finish can be undone. Spec 24: `storeOf(entry)` names the store
 * an item was for, so one trip can cover two; the rest came from the store
 * this phone was shopping.
 */
let lastFinish = null; // { tripId, entries: { id: list entry } }

export function finishTrip(date = new Date(), storeOf = (e) => e.store) {
  const bought = listEntries().filter((e) => e.checked);
  if (!bought.length) return null;
  const here = currentStore()?.name || null;
  const boughtAt = (e) => {
    const key = S.chainKey(storeOf(e));
    if (!key || key === S.chainKey(here)) return here;
    return stores().find((s) => S.chainKey(s.name) === key)?.name ?? storeOf(e);
  };
  const where = [...new Set(bought.map(boughtAt).filter(Boolean))];
  const trip = {
    id: `trip-${date.getTime()}`,
    date: localDate(date),
    items: bought.map((e) => ({
      id: e.id,
      name: e.name,
      qty: e.qty ?? 1,
      dept: e.dept,
      ...(boughtAt(e) ? { store: boughtAt(e) } : {}),
    })),
    ...(where.length ? { stores: where } : {}),
  };
  state.trips.push(trip);
  state.trips.sort((a, b) => a.date.localeCompare(b.date));
  const now = Date.now();
  lastFinish = { tripId: trip.id, entries: {} };
  for (const e of bought) {
    lastFinish.entries[e.id] = state.list[e.id];
    delete state.list[e.id];
    state.listRemoved[e.id] = now;
  }
  emit();
  return trip;
}

/** Undo on Finish's toast: the trip goes, and its items are back on the list, checked. */
export function undoFinish(tripId) {
  if (!lastFinish || lastFinish.tripId !== tripId) return false;
  const now = Date.now();
  state.trips = state.trips.filter((t) => t.id !== tripId);
  if (!state.tripsRemoved.includes(tripId)) state.tripsRemoved.push(tripId);
  for (const [id, entry] of Object.entries(lastFinish.entries)) {
    if (state.list[id]) continue; // added again since: leave the newer entry alone
    state.list[id] = { ...entry, checked: true, updatedAt: now };
    delete state.listRemoved[id];
  }
  lastFinish = null;
  emit();
  return true;
}

// ── Heading out (spec 19) ────────────────────────────────────────────────

const PHONE_KEY = 'shopping-pal.phone';
let phone = null;

/** A random id for this phone, kept out of backups so a restore can't copy it. */
export function phoneId() {
  if (phone) return phone;
  try {
    phone = localStorage.getItem(PHONE_KEY);
    if (!phone) {
      phone = Math.random().toString(36).slice(2, 10);
      localStorage.setItem(PHONE_KEY, phone);
    }
  } catch {
    phone ||= Math.random().toString(36).slice(2, 10);
  }
  return phone;
}

/** Start Shopping says so to the other phones; Done and Finish take it back. */
export function setShopping(on) {
  const key = L.shopKey(phoneId());
  if (on) state.deptOverrides[key] = { by: me() || null, at: Date.now() };
  else if (state.deptOverrides[key]) delete state.deptOverrides[key];
  else return;
  emit();
}

/** The other phones shopping right now, newest first. */
export function othersShopping(now = Date.now()) {
  return L.othersShopping(state.deptOverrides, phoneId(), now);
}

/** Record a trip that already happened, entered from memory. */
export function addTrip({ date, itemIds }) {
  const byId = new Map(items().map((i) => [i.id, i]));
  const lines = itemIds
    .map((id) => byId.get(id))
    .filter(Boolean)
    .map((item) => ({ id: item.id, name: item.name, qty: 1, dept: item.dept }));
  if (!lines.length) return null;

  const trip = {
    id: `trip-${date}-${Math.random().toString(36).slice(2, 7)}`,
    date,
    items: lines,
  };
  state.trips.push(trip);
  state.trips.sort((a, b) => a.date.localeCompare(b.date));
  emit();
  return trip;
}

/**
 * Fold a parsed receipt into the trip history.
 *
 * Trips are keyed by date rather than by receipt, because a single shopping
 * trip routinely spans two stores — the Publix receipt and the Walmart one
 * belong to the same outing. Importing a second receipt for a date that
 * already has a trip merges into it and records both stores, rather than
 * inventing a second trip that would halve the apparent trip size.
 */
/** The lines already recorded for a date, so an import can spot repeats. */
export function tripLinesOn(date) {
  return state.trips.find((t) => t.date === date)?.items ?? [];
}

export function receiptAlreadyImported(fingerprint) {
  return state.importedReceipts[fingerprint] ?? null;
}

export function importReceipt({ date, store, lines, totalCents = null, savingsCents = null, fingerprint = null }) {
  if (!date || !lines?.length) return null;
  const byId = new Map(items().map((i) => [i.id, i]));

  const bought = lines
    .map((line) => {
      const item = byId.get(line.itemId);
      if (!item) return null;
      return {
        id: item.id,
        name: item.name,
        qty: line.qty ?? 1,
        dept: item.dept,
        priceCents: line.priceCents ?? null,
        store: store || null,
      };
    })
    .filter(Boolean);
  if (!bought.length) return null;

  let trip = state.trips.find((t) => t.date === date);
  if (!trip) {
    trip = { id: `trip-${date}-${Math.random().toString(36).slice(2, 7)}`, date, items: [] };
    state.trips.push(trip);
  }

  for (const line of bought) {
    // An item checked off the list carries no price. The receipt is telling us
    // what that same purchase cost, so fill it in rather than recording the
    // thing twice — this is the shop-with-the-list-then-share-the-receipt path.
    const unpriced = trip.items.find((i) => i.id === line.id && i.priceCents == null);
    if (unpriced) {
      unpriced.priceCents = line.priceCents;
      unpriced.store = line.store;
      // The receipt is the authoritative record of how many were bought.
      unpriced.qty = line.qty;
    } else {
      trip.items.push(line);
    }
  }

  trip.stores = [...new Set(trip.items.map((i) => i.store).filter(Boolean))];
  if (totalCents != null) {
    trip.totalsByStore = { ...(trip.totalsByStore || {}), [store || 'Unknown']: totalCents };
    trip.totalCents = Object.values(trip.totalsByStore).reduce((a, b) => a + b, 0);
  }
  // What the receipt says was saved (BOGO and other discounts), for Trends' tile.
  if (savingsCents) {
    trip.savingsByStore = { ...(trip.savingsByStore || {}), [store || 'Unknown']: savingsCents };
    trip.savingsCents = Object.values(trip.savingsByStore).reduce((a, b) => a + b, 0);
  }

  if (fingerprint) {
    state.importedReceipts[fingerprint] = {
      date,
      store: store || null,
      at: new Date().toISOString(),
    };
  }

  state.trips.sort((a, b) => a.date.localeCompare(b.date));
  emit();
  return trip;
}

/** An import's trip: made by importReceipt, which always records its stores. */
const IMPORT_ID = /^trip-\d{4}-\d{2}-\d{2}-/;

/**
 * Spec 16: two phones importing receipts for the same day each made a trip
 * before hearing about the other's, so one outing showed as two. Imports fold
 * into the day's first trip, just as importReceipt does on one phone. Every
 * phone works this out the same way from the same trips, so they agree.
 * Returns the same array when there is nothing to fold.
 */
export function foldSameDayReceipts(trips) {
  const sorted = [...trips].sort(
    (a, b) => String(a.date).localeCompare(String(b.date)) || String(a.id).localeCompare(String(b.id)),
  );
  const first = new Map();
  const folded = new Set();
  const out = [];
  for (const trip of sorted) {
    const target = first.get(trip.date);
    if (!target) {
      const copy = { ...trip, items: [...(trip.items ?? [])] };
      first.set(trip.date, copy);
      out.push(copy);
      continue;
    }
    if (!IMPORT_ID.test(String(trip.id)) || !Array.isArray(trip.stores)) {
      out.push(trip);
      continue;
    }
    foldTrip(target, trip);
    folded.add(trip.id);
  }
  return folded.size ? out : trips;
}

function foldTrip(target, source) {
  for (const line of source.items ?? []) {
    const unpriced = target.items.findIndex((i) => i.id === line.id && i.priceCents == null);
    if (unpriced >= 0 && line.priceCents != null) {
      target.items[unpriced] = { ...target.items[unpriced], priceCents: line.priceCents, store: line.store, qty: line.qty };
      continue;
    }
    const same = target.items.some(
      (i) => i.id === line.id && i.store === line.store && i.priceCents === line.priceCents && i.qty === line.qty,
    );
    if (!same) target.items.push(line);
  }
  target.stores = [...new Set(target.items.map((i) => i.store).filter(Boolean))];
  for (const [field, total] of [
    ['totalsByStore', 'totalCents'],
    ['savingsByStore', 'savingsCents'],
  ]) {
    if (!source[field]) continue;
    target[field] = { ...(target[field] || {}), ...source[field] };
    target[total] = Object.values(target[field]).reduce((a, b) => a + b, 0);
  }
}

// ── Bought, but not in the catalog ───────────────────────────────────────

/**
 * Remember a receipt line that was left out because nothing matched it.
 *
 * Dropping these silently is how "we've started buying Gatorade Zero" stays
 * invisible: the purchase never reaches a trip, so no trend can ever notice
 * it. Recording the sighting costs nothing and makes the pattern visible after
 * the second or third receipt.
 */
export function noteUnmatched(entries) {
  let changed = 0;
  for (const entry of entries) {
    const key = normalize(entry.name);
    if (!key || state.unmatchedIgnored.includes(key)) continue;
    const record = state.unmatched[key] ?? { name: entry.name, seen: [] };
    // One sighting per receipt date and store, so re-importing the same
    // receipt cannot inflate the count into a false pattern.
    const already = record.seen.some(
      (s) => s.date === entry.date && (s.store ?? null) === (entry.store ?? null),
    );
    if (already) continue;
    record.name = entry.name;
    record.seen.push({
      date: entry.date,
      store: entry.store ?? null,
      priceCents: entry.priceCents ?? null,
      qty: entry.qty ?? 1,
    });
    record.seen.sort((a, b) => a.date.localeCompare(b.date));
    state.unmatched[key] = record;
    changed++;
  }
  if (changed) emit();
  return changed;
}

/** What has been bought more than once without ever being in the catalog. */
export function unmatchedRepeats(minTimes = 2) {
  return Object.entries(state.unmatched)
    .map(([key, record]) => ({
      key,
      name: record.name,
      count: record.seen.length,
      first: record.seen[0]?.date,
      last: record.seen[record.seen.length - 1]?.date,
      seen: record.seen,
    }))
    .filter((r) => r.count >= minTimes)
    .sort((a, b) => b.count - a.count || b.last.localeCompare(a.last));
}

export function ignoreUnmatched(key) {
  delete state.unmatched[key];
  if (!state.unmatchedIgnored.includes(key)) state.unmatchedIgnored.push(key);
  emit();
}

/**
 * Take an uncatalogued purchase into the catalog, and give it its history.
 *
 * Adding the item alone would only fix the future. The past sightings are
 * already known — date, store, price — and the trips they belong to already
 * exist, so backfilling them is what makes "bought three times this month"
 * true in the trends rather than merely remembered here. Without this, a newly
 * adopted item looks brand new and its cadence starts from nothing.
 */
export function adoptUnmatched(key, itemId) {
  const record = state.unmatched[key];
  const item = items().find((i) => i.id === itemId);
  if (!record || !item) return 0;

  let backfilled = 0;
  for (const sighting of record.seen) {
    const trip = state.trips.find((t) => t.date === sighting.date);
    if (!trip) continue;
    // The trip may already have it if the user matched a later receipt by
    // hand before adopting this one.
    const duplicate = trip.items.some(
      (i) =>
        i.id === itemId &&
        i.priceCents === sighting.priceCents &&
        (i.store ?? null) === (sighting.store ?? null),
    );
    if (duplicate) continue;
    trip.items.push({
      id: item.id,
      name: item.name,
      qty: sighting.qty ?? 1,
      dept: item.dept,
      priceCents: sighting.priceCents ?? null,
      store: sighting.store ?? null,
    });
    backfilled++;
  }

  state.aliases[key] = itemId;
  delete state.unmatched[key];
  emit();
  return backfilled;
}

/** Remember what a receipt's wording maps to, so the next one is automatic. */
export function learnAliases(map) {
  let learned = 0;
  for (const [key, itemId] of Object.entries(map)) {
    if (!key || !itemId) continue;
    if (state.aliases[key] === itemId) continue;
    state.aliases[key] = itemId;
    learned++;
  }
  if (learned) emit();
  return learned;
}

export function forgetAlias(key) {
  delete state.aliases[key];
  emit();
}

export function deleteTrip(id) {
  state.trips = state.trips.filter((t) => t.id !== id);
  if (!state.tripsRemoved.includes(id)) state.tripsRemoved.push(id);
  emit();
}

// ── Catalog actions ──────────────────────────────────────────────────────

export function addCustomItem({ name, dept, section, sub, note, person }) {
  const base = name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  let id = base || `item-${Date.now()}`;
  const existing = new Set(items().map((i) => i.id));
  let n = 2;
  while (existing.has(id)) id = `${base}-${n++}`;

  state.customs.push({
    id,
    name: name.trim(),
    section: section || 'Added by us',
    sub: sub || 'Added by us',
    dept: dept || 'other',
    note: note || '',
    person: person || null,
    seed: false,
  });
  emit();
  return id;
}

export function updateItem(id, patch) {
  const custom = state.customs.find((c) => c.id === id);
  if (custom) Object.assign(custom, patch);
  else state.overrides[id] = { ...(state.overrides[id] || {}), ...patch };
  emit();
}

/**
 * "Not This" on a deal (spec 08): this item won't be matched to that deal
 * again. Kept on the item, keyed by the deal's wording so it holds when the
 * same deal comes back in a later ad, and shared like an aisle fix.
 */
export function declineDeal(itemId, dealKey) {
  const item = itemById(itemId);
  if (!item || !dealKey) return;
  const declined = new Set(item.dealsDeclined ?? []);
  declined.add(dealKey);
  updateItem(itemId, { dealsDeclined: [...declined] });
}

export function restoreDeal(itemId, dealKey) {
  const item = itemById(itemId);
  if (!item) return;
  updateItem(itemId, { dealsDeclined: (item.dealsDeclined ?? []).filter((k) => k !== dealKey) });
}

/** Every "Not This", as { item, key }. */
export function declinedDeals() {
  return items().flatMap((item) => (item.dealsDeclined ?? []).map((key) => ({ item, key })));
}

export function archiveItem(id) {
  const idx = state.customs.findIndex((c) => c.id === id);
  if (idx >= 0) state.customs.splice(idx, 1);
  else if (!state.archived.includes(id)) state.archived.push(id);
  delete state.list[id];
  emit();
}

export function restoreArchived() {
  state.archived = [];
  emit();
}

export function toggleFavorite(id) {
  const item = itemById(id);
  if (!item) return;
  updateItem(id, { favorite: !item.favorite });
}

/** A name is shared by every store; an aisle sign or a place in the walk is the store's (spec 10). */
export function setDepartment(deptId, patch, storeId = currentStoreId()) {
  for (const [key, part] of S.departmentWrites(storeId, deptId, patch)) {
    state.deptOverrides[key] = { ...(state.deptOverrides[key] || {}), ...part };
  }
  emit();
}

/** Back to the default route for one store. Other stores, and the stores themselves, stay. */
export function resetDepartments(storeId = currentStoreId()) {
  for (const k of S.routeKeys(state.deptOverrides, storeId)) delete state.deptOverrides[k];
  emit();
}

// ── Household ────────────────────────────────────────────────────────────

export function people() {
  return state.people;
}

export function personName(id) {
  return state.people.find((p) => p.id === id)?.name ?? null;
}

/** The person who uses this phone (spec 13), or null if not picked or since removed. */
export function me() {
  const id = state.prefs.me;
  return id && state.people.some((p) => p.id === id) ? id : null;
}

/** Pick who uses this phone; null to stop saying. Either way the question is answered. */
export function setMe(id) {
  state.prefs = { ...state.prefs, me: id || null, meAsked: true };
  emit();
}

/** A person's name to show to someone else, or null for a placeholder ("Person 2") or no one. */
export function shownName(id) {
  const name = personName(id);
  return name && !/^Person \d+$/.test(name) ? name : null;
}

/** True once the placeholder names have been replaced with real ones. */
export function householdNamed() {
  return !state.people.some((p) => /^Person \d+$/.test(p.name));
}

export function addPerson(name) {
  const trimmed = name.trim();
  if (!trimmed) return null;
  let n = state.people.length + 1;
  let id = `p${n}`;
  const taken = new Set(state.people.map((p) => p.id));
  while (taken.has(id)) id = `p${++n}`;
  state.people.push({ id, name: trimmed });
  state.peopleUpdatedAt = Date.now();
  emit();
  return id;
}

export function renamePerson(id, name) {
  const person = state.people.find((p) => p.id === id);
  if (!person || !name.trim()) return;
  person.name = name.trim();
  state.peopleUpdatedAt = Date.now();
  emit();
}

/** Removing someone untags their items rather than deleting them. */
export function removePerson(id) {
  state.people = state.people.filter((p) => p.id !== id);
  for (const custom of state.customs) {
    if (custom.person === id) custom.person = null;
  }
  for (const item of CATALOG) {
    const current = state.overrides[item.id]?.person ?? item.person;
    if (current === id) {
      state.overrides[item.id] = { ...(state.overrides[item.id] || {}), person: null };
    }
  }
  if (state.prefs.person === id) state.prefs.person = 'all';
  state.peopleUpdatedAt = Date.now();
  emit();
}

// ── Deals ────────────────────────────────────────────────────────────────

export function addManualDeal(deal) {
  state.manualDeals.push({
    id: `manual-${Date.now()}`,
    added: localDate(),
    ...deal,
  });
  emit();
}

export function removeManualDeal(id) {
  state.manualDeals = state.manualDeals.filter((d) => d.id !== id);
  emit();
}

// ── Prefs & data management ──────────────────────────────────────────────

export function setPref(key, value) {
  state.prefs[key] = value;
  emit();
}

export function exportData() {
  return JSON.stringify({ ...state, exportedAt: new Date().toISOString() }, null, 2);
}

const PREV_KEY = 'shopping-pal.v1.prev';

/**
 * Check a backup before anything is replaced. Returns the cleaned state, or
 * an error a person can act on. Malformed trips are dropped and counted
 * rather than failing the whole file, since trips are the history.
 */
export function validateBackup(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: 'That file isn’t a Cartload backup (it isn’t valid JSON).' };
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, error: 'That file isn’t a Cartload backup.' };
  }
  const known = Object.keys(defaultState());
  if (!known.some((k) => k !== 'version' && k !== 'prefs' && k in data)) {
    return { ok: false, error: 'That file does not contain a shopping list, catalog or trips.' };
  }
  const { exportedAt = null, ...rest } = data;
  const cleaned = {};
  const base = defaultState();
  for (const key of known) {
    if (!(key in rest)) continue;
    const want = base[key];
    const got = rest[key];
    const sameShape = Array.isArray(want)
      ? Array.isArray(got)
      : typeof want === 'object' && want !== null
        ? got && typeof got === 'object' && !Array.isArray(got)
        : typeof got === typeof want;
    if (sameShape) cleaned[key] = got;
  }
  if (!Object.keys(cleaned).some((k) => k !== 'version' && k !== 'prefs')) {
    return { ok: false, error: 'That backup is damaged: nothing in it could be read.' };
  }
  let dropped = 0;
  if (cleaned.trips) {
    const before = cleaned.trips.length;
    cleaned.trips = cleaned.trips.filter(
      (t) =>
        t && typeof t.id === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(t.date ?? '') && Array.isArray(t.items),
    );
    dropped = before - cleaned.trips.length;
  }
  const trips = cleaned.trips ?? [];
  return {
    ok: true,
    state: cleaned,
    summary: {
      trips: trips.length,
      lastTrip: trips.map((t) => t.date).sort().at(-1) ?? null,
      listItems: Object.keys(cleaned.list ?? {}).length,
      exportedAt,
      dropped,
    },
  };
}

/** What is on this phone now, in the same terms as a backup summary. */
export function currentSummary() {
  return {
    trips: state.trips.length,
    lastTrip: state.trips.at(-1)?.date ?? null,
    listItems: Object.keys(state.list).length,
  };
}

/** Keep the state about to be replaced, so the replace can be undone. */
function keepPrevious() {
  try {
    localStorage.setItem(PREV_KEY, JSON.stringify(state));
    return true;
  } catch {
    return false;
  }
}

export function hasPrevious() {
  try {
    return Boolean(localStorage.getItem(PREV_KEY));
  } catch {
    return false;
  }
}

export function restorePrevious() {
  let prev;
  try {
    prev = JSON.parse(localStorage.getItem(PREV_KEY) || 'null');
  } catch {
    prev = null;
  }
  if (!prev) return false;
  state = { ...defaultState(), ...prev, prefs: { ...defaultState().prefs, ...(prev.prefs || {}) } };
  try {
    localStorage.removeItem(PREV_KEY);
  } catch {
    /* nothing to clean up */
  }
  emit();
  return true;
}

/**
 * Apply a backup. "Merge" adds what the backup has and this phone does not,
 * and never overwrites anything here; "replace" swaps everything, keeping
 * the old state for one undo. Returns whether the undo copy was kept.
 */
export function importData(text, { merge = false } = {}) {
  const result = validateBackup(text);
  if (!result.ok) throw new Error(result.error);
  const incoming = result.state;
  const undoKept = keepPrevious();
  if (merge) {
    mergeShared(
      Object.fromEntries(SHARED_FIELDS.filter((k) => k in incoming).map((k) => [k, incoming[k]])),
    );
  } else {
    state = {
      ...defaultState(),
      ...incoming,
      prefs: { ...defaultState().prefs, ...(incoming.prefs || {}) },
    };
    emit();
  }
  return { undoKept, summary: result.summary };
}

export function resetEverything() {
  const undoKept = keepPrevious();
  state = defaultState();
  emit();
  return { undoKept };
}

// ── Shared state ─────────────────────────────────────────────────────────

/** The fields that belong to the household rather than to this device. */
const SHARED_FIELDS = [
  'list',
  'listRemoved',
  'tripsRemoved',
  'overrides',
  'customs',
  'archived',
  'deptOverrides',
  'trips',
  'manualDeals',
  'aliases',
  'importedReceipts',
  'unmatched',
  'unmatchedIgnored',
  'people',
  'peopleUpdatedAt',
];

export function sharedSnapshot() {
  return Object.fromEntries(SHARED_FIELDS.map((key) => [key, state[key]]));
}

/**
 * Merge a shared snapshot (from a backup) into local state.
 *
 * Two people can be adding to the list in different aisles, so this is not a
 * blind overwrite in either direction:
 *   - list entries: whichever side touched an item most recently wins
 *   - removals: a tombstone newer than the entry keeps the item deleted
 *   - trips / customs: unioned by id, since they are append-only in practice
 *   - people: whole array from whichever side edited it last
 *   - overrides: shallow-merged, local winning on a genuine conflict
 * `prefs` is deliberately excluded — group-by and filters stay per device.
 */
export function mergeShared(remote) {
  if (!remote || typeof remote !== 'object') return;

  const listRemoved = { ...(remote.listRemoved || {}), ...state.listRemoved };
  for (const [id, ts] of Object.entries(remote.listRemoved || {})) {
    listRemoved[id] = Math.max(ts, state.listRemoved[id] ?? 0);
  }

  const list = {};
  const ids = new Set([...Object.keys(state.list), ...Object.keys(remote.list || {})]);
  for (const id of ids) {
    const mine = state.list[id];
    const theirs = remote.list?.[id];
    const winner =
      !mine ? theirs
      : !theirs ? mine
      : (theirs.updatedAt ?? theirs.addedAt ?? 0) > (mine.updatedAt ?? mine.addedAt ?? 0)
        ? theirs
        : mine;
    if (!winner) continue;
    // A removal only sticks if it happened after the surviving edit.
    const removedAt = listRemoved[id] ?? 0;
    if (removedAt > (winner.updatedAt ?? winner.addedAt ?? 0)) continue;
    list[id] = winner;
  }

  const tripsRemoved = [...new Set([...state.tripsRemoved, ...(remote.tripsRemoved || [])])];
  const tripsById = new Map();
  for (const trip of [...(remote.trips || []), ...state.trips]) tripsById.set(trip.id, trip);
  const trips = [...tripsById.values()]
    .filter((t) => !tripsRemoved.includes(t.id))
    .sort((a, b) => a.date.localeCompare(b.date));

  const customsById = new Map();
  for (const c of [...(remote.customs || []), ...state.customs]) customsById.set(c.id, c);

  const dealsById = new Map();
  for (const d of [...(remote.manualDeals || []), ...state.manualDeals]) dealsById.set(d.id, d);

  const remotePeopleNewer = (remote.peopleUpdatedAt ?? 0) > (state.peopleUpdatedAt ?? 0);

  // Uncatalogued sightings are per-purchase facts, so both phones' lists are
  // kept and the sightings unioned by date and store — two people importing
  // the two halves of one trip should add up, not overwrite each other. A
  // dismissal on either phone wins, and adoption on either removes the entry.
  const unmatchedIgnored = [
    ...new Set([...(remote.unmatchedIgnored || []), ...state.unmatchedIgnored]),
  ];
  const adopted = new Set(Object.keys({ ...(remote.aliases || {}), ...state.aliases }));
  const unmatched = {};
  for (const key of new Set([
    ...Object.keys(remote.unmatched || {}),
    ...Object.keys(state.unmatched),
  ])) {
    if (unmatchedIgnored.includes(key) || adopted.has(key)) continue;
    const merged = new Map();
    for (const sighting of [
      ...(remote.unmatched?.[key]?.seen ?? []),
      ...(state.unmatched[key]?.seen ?? []),
    ]) {
      merged.set(`${sighting.date}|${sighting.store ?? ''}`, sighting);
    }
    unmatched[key] = {
      name: state.unmatched[key]?.name ?? remote.unmatched[key].name,
      seen: [...merged.values()].sort((a, b) => a.date.localeCompare(b.date)),
    };
  }

  state = {
    ...state,
    list,
    listRemoved: pruneTombstones(listRemoved),
    tripsRemoved,
    trips,
    customs: [...customsById.values()],
    aliases: { ...(remote.aliases || {}), ...state.aliases },
    importedReceipts: { ...(remote.importedReceipts || {}), ...state.importedReceipts },
    unmatched,
    unmatchedIgnored,
    manualDeals: [...dealsById.values()],
    archived: [...new Set([...(remote.archived || []), ...state.archived])],
    overrides: { ...(remote.overrides || {}), ...state.overrides },
    deptOverrides: { ...(remote.deptOverrides || {}), ...state.deptOverrides },
    people: remotePeopleNewer ? remote.people : state.people,
    peopleUpdatedAt: Math.max(remote.peopleUpdatedAt ?? 0, state.peopleUpdatedAt ?? 0),
  };
  emit({ remote: true });
}

/**
 * Take the household's state from live sync. Live sync has already decided,
 * record by record, which edit wins, so this simply replaces those fields.
 */
export function replaceShared(fields) {
  state = { ...state };
  for (const [key, value] of Object.entries(fields)) {
    if (key in state && key !== 'prefs') state[key] = value;
  }
  // A person this phone was filtering by may have been removed elsewhere.
  if (state.prefs.person !== 'all' && !state.people.some((p) => p.id === state.prefs.person)) {
    state.prefs = { ...state.prefs, person: 'all' };
  }
  emit({ remote: true });
  // Spec 16: same-day imports from two phones become one trip. This is a
  // change of this phone's own, so live sync sends it on.
  const trips = foldSameDayReceipts(state.trips);
  if (trips !== state.trips) {
    state = { ...state, trips };
    emit();
  }
}

/** Tombstones only need to outlive the sync window; 30 days is generous. */
function pruneTombstones(removed) {
  const cutoff = Date.now() - 30 * 86_400_000;
  return Object.fromEntries(Object.entries(removed).filter(([, ts]) => ts > cutoff));
}

// ── Sharing ──────────────────────────────────────────────────────────────

/** Pack the current list into a URL-safe string so it can be texted over. */
export function encodeList() {
  const payload = listEntries().map((e) => [e.id, e.qty ?? 1, e.note || '', ...(e.store ? [e.store] : [])]);
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodeAndApplyList(encoded) {
  const b64 = encoded.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(b64);
  const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
  const payload = JSON.parse(new TextDecoder().decode(bytes));
  const known = new Set(items().map((i) => i.id));
  let applied = 0;
  for (const [id, qty, note, at] of payload) {
    if (!known.has(id)) continue;
    state.list[id] = {
      qty: qty || 1,
      note: note || '',
      checked: false,
      addedAt: Date.now(),
      ...(at ? { store: String(at) } : {}),
    };
    applied++;
  }
  emit();
  return { applied, total: payload.length };
}
