// Spec 19: Finish saves the trip with Undo, counts and badge, deals tied to
// the store, Move to This Aisle, and the heading-out line.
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
const { toRecords, fromRecords } = await import('../assets/js/records.js');
const { DEPARTMENTS } = await import('../assets/js/data/departments.js');

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const fresh = () => {
  mem.clear();
  store._resetForTests();
};

test('Finish says what happened, plainly', () => {
  assert.equal(L.finishLine(13, 13), '13 of 13 picked up');
  assert.equal(L.finishLine(11, 13), '11 of 13 picked up. 2 stay on the list.');
  assert.equal(L.finishLine(4, 5), '4 of 5 picked up. 1 stays on the list.');
});

test('Finish saves the store, and Undo puts the trip back on the list', () => {
  fresh();
  const [a, b, c] = store.items().slice(0, 3).map((i) => i.id);
  for (const id of [a, b, c]) store.addToList(id);
  store.toggleChecked(a);
  store.toggleChecked(b);
  const trip = store.finishTrip(new Date(2026, 11, 15, 10));
  assert.equal(trip.items.length, 2);
  assert.deepEqual(trip.stores, [S.HOME_STORE.name]);
  assert.equal(trip.items[0].store, S.HOME_STORE.name);
  assert.equal(store.listCount(), 1);
  assert.equal(store.getState().trips.length, 1);

  assert.equal(store.undoFinish(trip.id), true);
  assert.equal(store.getState().trips.length, 0);
  assert.ok(store.getState().tripsRemoved.includes(trip.id));
  const list = store.getState().list;
  assert.equal(list[a].checked, true);
  assert.equal(list[b].checked, true);
  assert.equal(list[c].checked, false);
  assert.equal(store.getState().listRemoved[a], undefined);
  // Only once, and only for the last Finish.
  assert.equal(store.undoFinish(trip.id), false);
});

test('Finish asks nothing: no confirm sheet in store mode', () => {
  const src = read('assets/js/views/in-store.js');
  assert.doesNotMatch(src, /confirmSheet/);
  assert.match(src, /finishLine\(trip\.items\.length, entries\.length\)/);
  assert.match(src, /undoFinish\(trip\.id\)/);
});

test('the badge counts every item before a shop, then what is left', () => {
  const entries = [{ checked: false }, { checked: false }, { checked: true }];
  assert.equal(L.badgeCount(entries.slice(0, 2)), 2);
  assert.equal(L.badgeCount(entries.slice(0, 2), true), 2);
  assert.equal(L.badgeCount(entries), 2);
  assert.equal(L.badgeCount([{ checked: true }]), 0);
  assert.match(read('assets/js/badge.js'), /setAppBadge/);
  assert.match(read('assets/js/app.js'), /showBadge\(listCount\)/);
});

test('deals are tied to the store you shop', () => {
  assert.equal(L.dealsAtStore('Publix', 'Publix'), true);
  assert.equal(L.dealsAtStore('Publix Super Market', 'Publix'), true);
  assert.equal(L.dealsAtStore('Walmart Neighborhood Market', 'Publix'), false);
  assert.equal(L.dealsAtStore('Walmart Neighborhood Market', ''), true, 'no store on the deal: everywhere');
  assert.equal(L.dealsAtStore('', 'Publix'), false);
  assert.equal(L.dealsAtStore('Target', 'target'), true);
});

test('heading out: the note syncs as a d record and only other phones see it', () => {
  fresh();
  const now = Date.now();
  const overrides = {
    produce: { aisle: '1' },
    [L.shopKey('them')]: { by: 'p1', at: now - 60_000 },
    [L.shopKey('me')]: { by: 'p2', at: now },
    [L.shopKey('old')]: { by: 'p1', at: now - L.SHOP_FOR_MS - 1 },
  };
  assert.deepEqual(L.othersShopping(overrides, 'me', now), [{ phone: 'them', by: 'p1', at: now - 60_000 }]);
  assert.equal(L.headingOutLine('Matt'), 'Matt is shopping. Add anything now.');
  assert.equal(L.headingOutLine(null), 'Someone is shopping. Add anything now.');

  // Stores and routes ignore it, so the aisle order is unchanged.
  assert.equal(S.isPlainDeptKey(L.shopKey('them')), false);
  assert.equal(S.listStores(overrides).length, 1);
  assert.deepEqual(S.routeKeys(overrides, S.HOME_STORE.id), ['produce']);
  const depts = S.storeDepartments(DEPARTMENTS, overrides);
  assert.equal(depts.length, DEPARTMENTS.length);

  // It rides on the existing 'd' records, so no new record kind.
  const back = fromRecords(toRecords({ deptOverrides: overrides }));
  assert.deepEqual(back.deptOverrides[L.shopKey('them')], overrides[L.shopKey('them')]);
  assert.ok([...toRecords({ deptOverrides: overrides }).keys()].every((k) => k.startsWith('d:')));

  // On this phone: Start Shopping adds it, Done takes it away.
  store.setShopping(true);
  const mine = L.shopKey(store.phoneId());
  assert.ok(store.getState().deptOverrides[mine]);
  assert.deepEqual(store.othersShopping(), [], 'this phone never sees its own');
  store.setShopping(false);
  assert.equal(store.getState().deptOverrides[mine], undefined);
});

test('Move to This Aisle changes the item for good, like the item sheet', () => {
  fresh();
  const item = store.items().find((i) => i.dept === 'produce');
  store.updateItem(item.id, { dept: 'dairy', deptSet: true });
  assert.equal(store.itemById(item.id).dept, 'dairy');
  const src = read('assets/js/views/in-store.js');
  assert.match(src, /Move to This Aisle/);
  assert.match(src, /onHold: hold\(g\)/);
});

test('the deals row says the store and when the ad ends', () => {
  const src = read('assets/js/views/list.js');
  assert.match(src, /deals-row__sub/);
  assert.match(src, /ends \$\{ends\}/);
});

test('a BOGO note goes by the store it names, ad or not', async () => {
  const { noteDealHere, listSummary } = await import('../assets/js/list-logic.js');
  assert.equal(noteDealHere('BOGO at Publix', 'Walmart Neighborhood Market'), false);
  assert.equal(noteDealHere('BOGO at Publix', 'Publix Super Market', false), true);
  assert.equal(noteDealHere('BOGO', 'Walmart', true), true);
  assert.equal(noteDealHere('BOGO', 'Walmart', false), false);
  assert.equal(noteDealHere('small', 'Publix'), false);
  const entries = [{ id: 'a', note: 'BOGO at Publix' }, { id: 'b', note: 'BOGO' }, { id: 'c' }];
  assert.equal(listSummary(entries).onDeal, 2);
  assert.equal(listSummary(entries, new Set(), (n) => noteDealHere(n, 'Walmart', true)).onDeal, 1);
});
