// Spec 10: stores with their own aisle order, kept in deptOverrides.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const S = await import('../assets/js/stores.js');
const { DEPARTMENTS } = await import('../assets/js/data/departments.js');
const { toRecords, fromRecords } = await import('../assets/js/records.js');

test('the existing route is the Walmart store in Pinellas Park, with nothing to migrate', () => {
  const overrides = { produce: { aisle: 'Left wall', order: 15 }, dairy: { name: 'Dairy' } };
  const stores = S.listStores(overrides);
  assert.equal(stores.length, 1);
  assert.equal(S.storeLabel(stores[0]), 'Walmart Neighborhood Market, Pinellas Park');
  assert.equal(S.storeShort(stores[0]), 'Walmart Neighborhood');
  const depts = S.storeDepartments(DEPARTMENTS, overrides, S.HOME_STORE.id);
  const produce = depts.find((d) => d.id === 'produce');
  assert.equal(produce.aisle, 'Left wall');
  assert.equal(produce.order, 15);
  assert.equal(depts.find((d) => d.id === 'dairy').name, 'Dairy');
});

test('another store shares names but keeps its own aisle order', () => {
  const overrides = {
    dairy: { name: 'Dairy', aisle: 'Back wall', order: 50 },
    '@store:publix-ab12': { name: 'Publix', at: 2 },
    'publix-ab12/dairy': { order: 5, aisle: '12' },
  };
  const depts = S.storeDepartments(DEPARTMENTS, overrides, 'publix-ab12');
  assert.equal(depts[0].id, 'dairy', 'Publix walks dairy first');
  assert.equal(depts[0].name, 'Dairy', 'the household name carries over');
  assert.equal(depts[0].aisle, '12');
  const produce = depts.find((d) => d.id === 'produce');
  assert.equal(produce.aisle, '—', 'no Walmart aisle signs at Publix');
  // The Walmart order is untouched.
  const walmart = S.storeDepartments(DEPARTMENTS, overrides);
  assert.equal(walmart.find((d) => d.id === 'dairy').order, 50);
});

test('edits go to the right place: names are shared, aisles belong to the store', () => {
  assert.deepEqual(S.departmentWrites(S.HOME_STORE.id, 'dairy', { order: 20, name: 'Dairy' }), [['dairy', { order: 20, name: 'Dairy' }]]);
  assert.deepEqual(S.departmentWrites('publix-ab12', 'dairy', { order: 20, name: 'Dairy' }), [
    ['dairy', { name: 'Dairy' }],
    ['publix-ab12/dairy', { order: 20 }],
  ]);
  const overrides = { dairy: {}, '@store:publix-ab12': { name: 'Publix' }, 'publix-ab12/dairy': {}, 'aldi-x/dairy': {} };
  assert.deepEqual(S.routeKeys(overrides, S.HOME_STORE.id), ['dairy']);
  assert.deepEqual(S.routeKeys(overrides, 'publix-ab12'), ['publix-ab12/dairy']);
});

test('stores sync as ordinary d records, and an older phone sees only plain departments', () => {
  const shared = {
    deptOverrides: { dairy: { order: 50 }, '@store:publix-ab12': { name: 'Publix' }, 'publix-ab12/dairy': { order: 5 } },
  };
  const records = toRecords(shared);
  assert.ok([...records.keys()].every((k) => k.startsWith('d:')));
  assert.deepEqual(fromRecords(records).deptOverrides, shared.deptOverrides);
  // What spec-07 departments() did: only ids in DEPARTMENTS are read.
  const old = DEPARTMENTS.map((d) => ({ ...d, ...(shared.deptOverrides[d.id] || {}) }));
  assert.equal(old.find((d) => d.id === 'dairy').order, 50);
  assert.ok(old.every((d) => typeof d.order === 'number'));
});

test('a saved store is found within 400 m, as in Pinload', () => {
  const stores = [
    { id: 'a', name: 'Publix', lat: 27.8428, lng: -82.6995 },
    { id: 'b', name: 'Walmart', lat: 27.85, lng: -82.71 },
    { id: 'c', name: 'No location' },
  ];
  assert.equal(S.nearestStore(stores, { lat: 27.8429, lng: -82.6996 })?.id, 'a');
  assert.equal(S.nearestStore(stores, { lat: 27.9, lng: -82.6 }), null);
  assert.ok(S.distanceM({ lat: 0, lng: 0 }, { lat: 0, lng: 1 }) > 111000);
});

test('new store ids never contain a slash', () => {
  assert.doesNotMatch(S.newStoreId('Publix / Sunset Point', 1734300000000), /\//);
  assert.match(S.newStoreId('Publix', 1734300000000), /^publix-/);
});

test('the store is per phone and old backups keep their route', async () => {
  const src = readFileSync(new URL('../assets/js/store.js', import.meta.url), 'utf8');
  assert.match(src, /storeId: S\.HOME_STORE\.id/);
  // No new record kind: records.js still lists the same kinds.
  const rec = readFileSync(new URL('../assets/js/records.js', import.meta.url), 'utf8');
  assert.doesNotMatch(rec, /kind: 's'/);
});
