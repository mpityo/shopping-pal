// Run: npm test
// Items, Deals and Trends helpers, without the DOM (spec 07).
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.TZ = 'America/New_York';

const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
};

const { updatedOn, adLine, dealSummary } = await import('../assets/js/list-logic.js');
const { monthSummary, departmentShares, roundDollars } = await import('../assets/js/insights.js');
const store = await import('../assets/js/store.js');

// Tuesday, Dec 15, 2026, in the evening.
const now = new Date(2026, 11, 15, 20, 30);

test('ad updated dates read as plain local days', () => {
  assert.equal(updatedOn('2026-12-15T09:00:00', now), 'today');
  assert.equal(updatedOn('2026-12-14', now), 'yesterday');
  assert.equal(updatedOn('2026-12-11', now), 'Friday');
  assert.equal(updatedOn('2026-12-01', now), 'Dec 1');
  assert.equal(updatedOn('', now), null);
});

test('the Deals subtitle names the store, the end day and the update day', () => {
  const feed = { status: 'ok', store: 'Publix #1234', validThrough: '2026-12-22', updated: '2026-12-14' };
  assert.equal(adLine(feed, now), 'Publix · ends Dec 22 · updated yesterday');
  assert.equal(adLine({ ...feed, validThrough: '2026-12-17' }, now), 'Publix · ends Thursday · updated yesterday');
  assert.equal(adLine({ status: 'unavailable' }, now), '');
  assert.equal(adLine(null, now), '');
});

test('the Deals summary counts each item once and skips what is on the list', () => {
  const matches = [
    { item: { id: 'a' } },
    { item: { id: 'a' } },
    { item: { id: 'b' } },
    { item: { id: 'c' } },
  ];
  const summary = dealSummary(matches, new Set(['b']));
  assert.equal(summary.count, 3);
  assert.equal(summary.onList, 1);
  assert.deepEqual(summary.toAdd, ['a', 'c']);
});

test('this month counts trips, spend and savings, and says when there is none', () => {
  const trips = [
    { date: '2026-11-30', totalCents: 9000, items: [{ id: 'x', dept: 'dairy', priceCents: 300 }] },
    { date: '2026-12-02', totalCents: 12345, savingsCents: 450, items: [{ id: 'x', dept: 'dairy', priceCents: 300 }] },
    { date: '2026-12-09', totalCents: 6000, items: [{ id: 'y', dept: 'produce', priceCents: 200 }] },
  ];
  const month = monthSummary(trips, now);
  assert.equal(month.trips, 2);
  assert.equal(month.spendCents, 18345);
  assert.equal(month.savingsCents, 450);

  const unpriced = monthSummary([{ date: '2026-12-03', items: [{ id: 'x', dept: 'dairy' }] }], now);
  assert.deepEqual(unpriced, { trips: 1, spendCents: null, savingsCents: null });
});

test('where it goes: each section as a share of everything bought, largest first', () => {
  const trips = [
    { date: '2026-12-02', items: [{ dept: 'dairy' }, { dept: 'dairy' }, { dept: 'produce' }] },
    { date: '2026-12-09', items: [{ dept: 'dairy' }] },
  ];
  assert.deepEqual(departmentShares(trips), [
    { dept: 'dairy', count: 3, percent: 75 },
    { dept: 'produce', count: 1, percent: 25 },
  ]);
  assert.deepEqual(departmentShares([]), []);
});

test('tile dollars are whole', () => {
  assert.equal(roundDollars(41249), '$412');
  assert.equal(roundDollars(123456), '$1,235');
  assert.equal(roundDollars(0), '$0');
});

test('a receipt keeps what it saved, per store, for the Saved tile', () => {
  store._resetForTests();
  const id = store.items()[0].id;
  const lines = [{ itemId: id, qty: 1, priceCents: 399 }];
  store.importReceipt({ date: '2026-12-10', store: 'Publix', lines, totalCents: 2000, savingsCents: 350 });
  store.importReceipt({ date: '2026-12-10', store: 'Walmart', lines, totalCents: 1000, savingsCents: 100 });
  const trip = store.getState().trips.find((t) => t.date === '2026-12-10');
  assert.equal(trip.savingsCents, 450);
  assert.deepEqual(trip.savingsByStore, { Publix: 350, Walmart: 100 });

  store.importReceipt({ date: '2026-12-11', store: 'Publix', lines, totalCents: 500 });
  assert.equal(store.getState().trips.find((t) => t.date === '2026-12-11').savingsCents, undefined);
});
