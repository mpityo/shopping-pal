// Spec 24: items carry the store they're for, the list filters and sorts by
// it, and in-store mode keeps every group open and can remove an item.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

process.env.TZ = 'America/New_York';

const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
};

const store = await import('../assets/js/store.js');
const L = await import('../assets/js/list-logic.js');
const S = await import('../assets/js/stores.js');
const { markedEntries } = await import('../assets/js/views/store-marks.js');
const { dealPatch } = await import('../assets/js/views/deal-info.js');
const { toRecords, fromRecords } = await import('../assets/js/records.js');

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const fresh = () => {
  mem.clear();
  store._resetForTests();
  // A clean default state, whatever an earlier test left in the defaults.
  store.getState().prefs.storeFilter = 'all';
};
const feed = { status: 'ok', store: 'Publix store #111', updated: '2026-12-26', validThrough: '2099-01-01', deals: [] };
const ids = (list) => list.map((e) => e.id);

test('a chain is one store, however its name is written', () => {
  assert.equal(S.chainKey('Publix Super Market'), 'publix');
  assert.equal(S.chainKey('Publix'), 'publix');
  assert.equal(S.chainKey('Walmart Neighborhood Market'), S.chainKey('Walmart Supercenter'));
  assert.equal(S.chainKey("Trader Joe's"), S.chainKey('Trader Joe’s'));
  assert.notEqual(S.chainKey('Fresh Market'), S.chainKey('Fresh Thyme'));
  assert.equal(S.chainKey(''), '');
  assert.equal(S.chainLabel(S.listStores({}), 'Walmart Neighborhood Market'), 'Walmart');
  assert.equal(S.chainLabel([{ id: 'x', name: 'Rollin’ Oats Market' }], 'rollin’ oats'), 'Rollin’ Oats');
  assert.equal(S.chainLabel(S.listStores({}), 'Publix'), 'Publix');
});

test('an item is for the store set on it, then its BOGO note, then the deal it matches', () => {
  const ad = { dealAt: 'Publix', adAt: 'Publix' };
  assert.equal(S.entryStoreName({ store: 'Walmart', note: 'BOGO at Publix' }, ad), 'Walmart');
  assert.equal(S.entryStoreName({ store: '' }, ad), '', 'Any Store on purpose stays any');
  assert.equal(S.entryStoreName({ store: null }, ad), 'Publix', 'nothing set on the item');
  assert.equal(S.entryStoreName({ note: 'BOGO at Publix' }), 'Publix', 'the list from before this spec');
  assert.equal(S.entryStoreName({ note: 'BOGO' }, { adAt: 'Publix' }), 'Publix');
  assert.equal(S.entryStoreName({ note: '2 bunches' }), '');
});

test('a BOGO added from Deals is marked with the ad’s store and counted as a deal', () => {
  fresh();
  const [a, b] = store.items().slice(0, 2).map((i) => i.id);
  store.addToList(a, dealPatch({ title: 'x' }, feed));
  store.addToList(b);
  const marked = new Map(markedEntries({ deals: feed }).map((e) => [e.id, e]));
  assert.deepEqual([marked.get(a).at, marked.get(a).onDeal], ['Publix', true]);
  assert.deepEqual([marked.get(b).at, marked.get(b).onDeal], ['', false]);
  // Bought at Walmart instead: no BOGO there.
  store.setEntryStore(a, 'Walmart');
  assert.equal(markedEntries({ deals: feed }).find((e) => e.id === a).onDeal, false);
});

const entries = [
  { id: 'milk', name: 'Milk', dept: 'dairy', at: 'Walmart', atKey: 'walmart' },
  { id: 'soap', name: 'Soap', dept: 'home', at: 'Publix', atKey: 'publix' },
  { id: 'eggs', name: 'Eggs', dept: 'dairy', at: 'Publix', atKey: 'publix', checked: true },
  { id: 'rice', name: 'Rice', dept: 'pantry', at: '', atKey: '' },
];

test('a store chip shows its items, then any-store ones, and counts the rest', () => {
  const view = S.forStore(entries, 'publix');
  assert.deepEqual(view.blocks.map((b) => [b.label, ids(b.entries)]), [[null, ['soap', 'eggs']], ['Any Store', ['rice']]]);
  assert.equal(view.elsewhere, 1);
  assert.deepEqual(ids(S.forStore(entries, 'all').shown), ids(entries));
  assert.equal(S.forStore(entries, 'publix', { oneBlock: true }).blocks.length, 1);
  assert.deepEqual(S.storesOnList(entries), [
    { key: 'publix', label: 'Publix', left: 1 },
    { key: 'walmart', label: 'Walmart', left: 1 },
  ]);
});

test('By Store groups by store, Any Store last, in the walking order it is given', () => {
  assert.deepEqual(
    L.groupEntries(entries, 'store').map((g) => [g.label, ids(g.items), g.left]),
    [['Publix', ['soap', 'eggs'], 1], ['Walmart', ['milk'], 1], ['Any Store', ['rice'], 1]],
  );
  assert.equal(L.sortButtonLabel('store'), 'Sorted by Store');
});

test('picking a chip walks that store, adding Publix once with a steady id', () => {
  fresh();
  store.setStoreFilter('publix', 'Publix');
  assert.equal(store.currentStoreId(), 'publix');
  assert.equal(store.currentStore().name, 'Publix');
  store.setStoreFilter('all');
  assert.equal(store.currentStoreId(), 'publix', 'the aisle order stays');
  store.setStoreFilter('publix', 'Publix');
  assert.equal(store.stores().length, 2);
  store.setCurrentStore(S.HOME_STORE.id);
  assert.equal(store.getState().prefs.storeFilter, 'walmart', 'changing store moves the chip with it');
});

test('a store set by hand sticks to the item, syncs, and survives Remove and Undo', () => {
  fresh();
  const id = store.items()[0].id;
  store.addToList(id);
  store.setEntryStore(id, 'Aldi');
  const back = fromRecords(toRecords(store.sharedSnapshot()));
  assert.equal(back.list[id].store, 'Aldi');
  assert.equal(back.overrides[id].store, 'Aldi');
  store.removeFromList(id);
  store.addToList(id);
  assert.equal(store.listEntries()[0].store, 'Aldi');
  store.setEntryStore(id, '');
  assert.equal(store.listEntries()[0].store, '');
});

test('one trip can cover two stores', () => {
  fresh();
  const [a, b, c] = store.items().slice(0, 3).map((i) => i.id);
  for (const id of [a, b, c]) {
    store.addToList(id);
    store.toggleChecked(id);
  }
  store.setEntryStore(a, 'Publix');
  store.setEntryStore(b, 'Walmart');
  const trip = store.finishTrip();
  const at = Object.fromEntries(trip.items.map((i) => [i.id, i.store]));
  assert.deepEqual(at, { [a]: 'Publix', [b]: S.HOME_STORE.name, [c]: S.HOME_STORE.name });
  assert.deepEqual([...trip.stores].sort(), ['Publix', S.HOME_STORE.name]);
});

test('in the store every group is drawn open and a row can be removed', () => {
  const src = read('assets/js/views/in-store.js');
  assert.match(src, /b\.plan\.groups\.map\(group\)/);
  assert.doesNotMatch(src, /Still to Get'|opened\.has/);
  assert.match(src, /label: 'Remove from List', danger: true, onSelect: \(\) => removeWithUndo\(item\.id\)/);
  assert.match(src, /swipe: true/);
  assert.match(read('sw.js'), /'assets\/js\/views\/store-marks\.js'/);
});
