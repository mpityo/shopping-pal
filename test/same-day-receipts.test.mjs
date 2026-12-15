// Spec 16: same-day receipts imported on two phones become one trip.
import test from 'node:test';
import assert from 'node:assert/strict';

const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
};

const store = await import('../assets/js/store.js');
const { toRecords, fromRecords } = await import('../assets/js/records.js');

const publix = {
  id: 'trip-2026-12-10-aaaaa',
  date: '2026-12-10',
  items: [{ id: 'milk', name: 'Milk', qty: 1, dept: 'dairy', priceCents: 399, store: 'Publix' }],
  stores: ['Publix'],
  totalsByStore: { Publix: 2000 },
  totalCents: 2000,
  savingsByStore: { Publix: 350 },
  savingsCents: 350,
};
const walmart = {
  id: 'trip-2026-12-10-zzzzz',
  date: '2026-12-10',
  items: [{ id: 'eggs', name: 'Eggs', qty: 1, dept: 'dairy', priceCents: 299, store: 'Walmart' }],
  stores: ['Walmart'],
  totalsByStore: { Walmart: 1000 },
  totalCents: 1000,
};

test('spec 16: two imports for one day fold into one trip', () => {
  const out = store.foldSameDayReceipts([walmart, publix]);
  assert.equal(out.length, 1);
  const [trip] = out;
  assert.equal(trip.id, publix.id);
  assert.deepEqual(trip.items.map((i) => i.id), ['milk', 'eggs']);
  assert.deepEqual(trip.stores, ['Publix', 'Walmart']);
  assert.equal(trip.totalCents, 3000);
  assert.equal(trip.savingsCents, 350);
});

test('spec 16: both phones reach the same trip, whatever order they heard in', () => {
  const a = store.foldSameDayReceipts([publix, walmart]);
  const b = store.foldSameDayReceipts([walmart, publix]);
  assert.deepEqual(a, b);
});

test('spec 16: the same receipt imported on both phones is not counted twice', () => {
  const twin = { ...publix, id: 'trip-2026-12-10-mmmmm' };
  const [trip] = store.foldSameDayReceipts([publix, twin]);
  assert.equal(trip.items.length, 1);
  assert.equal(trip.totalCents, 2000);
});

test('spec 16: a receipt fills in prices on a trip shopped from the list', () => {
  const listTrip = { id: 'trip-1797000000000', date: '2026-12-10', items: [{ id: 'milk', name: 'Milk', qty: 1, dept: 'dairy' }] };
  const [trip] = store.foldSameDayReceipts([listTrip, publix]);
  assert.equal(trip.items.length, 1);
  assert.equal(trip.items[0].priceCents, 399);
  assert.equal(trip.totalCents, 2000);
});

test('spec 16: trips shopped from the list and past trips stay separate', () => {
  const one = { id: 'trip-1797000000000', date: '2026-12-10', items: [{ id: 'milk', qty: 1 }] };
  const two = { id: 'trip-1797000999999', date: '2026-12-10', items: [{ id: 'eggs', qty: 1 }] };
  const past = { id: 'trip-2026-12-10-qqqqq', date: '2026-12-10', items: [{ id: 'bread', qty: 1 }] };
  const trips = [one, two, past];
  assert.equal(store.foldSameDayReceipts(trips), trips);
});

test('spec 16: live sync folds them and sends the result as this phone’s change', () => {
  const seen = [];
  const stop = store.subscribe((_, meta = {}) => seen.push(Boolean(meta.remote)));
  const shared = fromRecords(toRecords({ ...store.sharedSnapshot(), trips: [publix, walmart] }));
  store.replaceShared(shared);
  stop?.();
  const day = store.getState().trips.filter((t) => t.date === '2026-12-10');
  assert.equal(day.length, 1);
  assert.equal(day[0].totalCents, 3000);
  assert.deepEqual(seen, [true, false]);
});
