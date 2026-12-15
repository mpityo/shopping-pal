// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';

// Eastern time, where the evening is already tomorrow in UTC.
process.env.TZ = 'America/New_York';

// A stand-in for the browser's storage, installed before the store loads.
const mem = new Map();
let failWrites = false;
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => {
    if (failWrites) {
      const err = new Error('quota');
      err.name = 'QuotaExceededError';
      throw err;
    }
    mem.set(k, String(v));
  },
  removeItem: (k) => mem.delete(k),
};

const store = await import('../assets/js/store.js');
const { localDate } = await import('../assets/js/util.js');
const { today } = await import('../assets/js/insights.js');

const fresh = () => {
  mem.clear();
  failWrites = false;
  store._resetForTests();
};

test('localDate uses the phone calendar, not UTC', () => {
  // 8:30 pm on Dec 14 local time is already Dec 15 in UTC west of Greenwich.
  const evening = new Date(2026, 11, 14, 20, 30);
  assert.equal(evening.toISOString().slice(0, 10), '2026-12-15', 'the test runs west of UTC');
  assert.equal(localDate(evening), '2026-12-14');
  assert.equal(localDate(new Date(2026, 0, 5, 0, 1)), '2026-01-05');
  assert.equal(today(), localDate());
});

test('finishing a trip in the evening files it under today', () => {
  fresh();
  const id = store.items()[0].id;
  store.addToList(id);
  store.toggleChecked(id);
  const evening = new Date(2026, 11, 14, 23, 45);
  const trip = store.finishTrip(evening);
  assert.equal(trip.date, '2026-12-14');
  assert.equal(store.listCount(), 0);
});

test('a failed save is reported, and clears once a save works', () => {
  fresh();
  failWrites = true;
  store.addToList(store.items()[0].id);
  assert.equal(store.saveStatus().ok, false);
  assert.equal(store.saveStatus().error.name, 'QuotaExceededError');
  failWrites = false;
  assert.equal(store.persist(), true);
  assert.equal(store.saveStatus().ok, true);
});

test('validateBackup rejects files that are not backups', () => {
  assert.equal(store.validateBackup('not json').ok, false);
  assert.equal(store.validateBackup('[]').ok, false);
  assert.equal(store.validateBackup('{"hello": 1}').ok, false);
});

test('validateBackup keeps good trips, drops damaged ones, ignores wrong shapes', () => {
  const file = JSON.stringify({
    exportedAt: '2026-12-01T10:00:00Z',
    trips: [
      { id: 't1', date: '2026-11-01', items: [] },
      { id: 't2', date: 'yesterday', items: [] },
      null,
      { id: 't3', date: '2026-11-20', items: [] },
    ],
    list: [],
    aliases: { 'gv mlk': 'cow-milk' },
  });
  const r = store.validateBackup(file);
  assert.equal(r.ok, true);
  assert.equal(r.summary.trips, 2);
  assert.equal(r.summary.dropped, 2);
  assert.equal(r.summary.lastTrip, '2026-11-20');
  assert.equal(r.summary.exportedAt, '2026-12-01T10:00:00Z');
  assert.ok(!('list' in r.state), 'an array where an object belongs is ignored');
  assert.ok(!('exportedAt' in r.state), 'export time does not leak into state');
});

test('merging a backup adds what is missing and overwrites nothing', () => {
  fresh();
  store.learnAliases({ 'gv shrd mozz': 'mine' });
  store.addTrip({ date: '2026-12-01', itemIds: [store.items()[0].id] });
  const people = store.people().map((p) => p.name);
  store.renamePerson(store.people()[0].id, 'Matt');

  const backup = {
    aliases: { 'gv shrd mozz': 'theirs', 'new wording': 'x' },
    trips: [{ id: 'old-trip', date: '2025-06-01', items: [] }],
    people: [{ id: 'p1', name: 'Someone else' }],
    peopleUpdatedAt: 1,
  };
  store.importData(JSON.stringify(backup), { merge: true });
  const s = store.getState();
  assert.equal(s.aliases['gv shrd mozz'], 'mine');
  assert.equal(s.aliases['new wording'], 'x');
  assert.equal(s.trips.length, 2);
  assert.equal(store.people()[0].name, 'Matt');
  assert.notDeepEqual(people, ['Someone else']);
});

test('replacing from a backup can be undone', () => {
  fresh();
  store.addTrip({ date: '2026-12-01', itemIds: [store.items()[0].id] });
  const { undoKept } = store.importData(JSON.stringify({ trips: [] }), { merge: false });
  assert.equal(undoKept, true);
  assert.equal(store.getState().trips.length, 0);
  assert.equal(store.restorePrevious(), true);
  assert.equal(store.getState().trips.length, 1);
  assert.equal(store.hasPrevious(), false);
});

test('erase everything can be undone', () => {
  fresh();
  store.addToList(store.items()[0].id);
  store.resetEverything();
  assert.equal(store.listCount(), 0);
  store.restorePrevious();
  assert.equal(store.listCount(), 1);
});

test('a damaged backup changes nothing', () => {
  fresh();
  store.addToList(store.items()[0].id);
  assert.throws(() => store.importData('{"trips": "nope"}', { merge: false }));
  assert.equal(store.listCount(), 1);
});

test('stores (spec 10): add, switch, edit routes per store, reset one, remove', () => {
  fresh();
  assert.equal(store.currentStore().name, 'Walmart Neighborhood Market');
  store.setDepartment('dairy', { order: 999 });
  const id = store.addStore({ name: 'Publix', place: 'Park Blvd', lat: 27.84, lng: -82.7 });
  assert.equal(store.currentStoreId(), id, 'a new store becomes this phone’s');
  assert.notEqual(store.departments().find((d) => d.id === 'dairy').order, 999, 'Publix has its own order');
  store.setDepartment('dairy', { order: 1, name: 'Milk & Eggs' });
  assert.equal(store.departments()[0].id, 'dairy');
  assert.equal(store.departments(store.stores()[0].id).find((d) => d.id === 'dairy').name, 'Milk & Eggs', 'names are shared');
  assert.equal(store.departments(store.stores()[0].id).find((d) => d.id === 'dairy').order, 999, 'Walmart keeps its order');
  store.resetDepartments();
  assert.notEqual(store.departments()[0].id, 'dairy', 'reset clears only Publix');
  assert.equal(store.departments(store.stores()[0].id).find((d) => d.id === 'dairy').order, 999);
  assert.ok(store.stores().some((s) => s.id === id), 'reset keeps the store');
  store.setCurrentStore(store.stores()[0].id);
  store.resetDepartments();
  assert.ok(store.stores().some((s) => s.id === id), 'resetting Walmart keeps other stores');
  store.removeStore(id);
  assert.equal(store.stores().length, 1);
  assert.equal(store.currentStoreId(), 'walmart-pinellas-park');
});

test('an old backup restores its route as the Walmart store', () => {
  fresh();
  const old = JSON.stringify({ version: 1, list: {}, deptOverrides: { produce: { aisle: 'Left', order: 5 } }, trips: [] });
  const checked = store.validateBackup(old);
  assert.ok(checked.ok);
  store.importData(old);
  assert.equal(store.currentStore().place, 'Pinellas Park');
  assert.equal(store.departments().find((d) => d.id === 'produce').aisle, 'Left');
});

test('names on live activity (spec 13): this phone\'s person marks adds and checks', async () => {
  fresh();
  const { toRecords, fromRecords } = await import('../assets/js/records.js');
  const sam = store.addPerson('Sam');
  // Nobody picked: nothing is marked, and the old shape is unchanged.
  store.addToList('milk');
  assert.equal(store.getState().list.milk.by, undefined);
  store.toggleChecked('milk');
  assert.equal(store.getState().list.milk.checkedBy, undefined);

  store.setMe(sam);
  assert.equal(store.me(), sam);
  assert.equal(store.getState().prefs.meAsked, true);
  store.addToList('eggs');
  assert.equal(store.getState().list.eggs.by, sam);
  store.toggleChecked('eggs');
  assert.equal(store.getState().list.eggs.checkedBy, sam);
  store.toggleChecked('eggs');
  assert.equal(store.getState().list.eggs.checkedBy, undefined, 'unchecking clears who checked it');
  // Re-adding something already on the list keeps who first added it.
  store.addToList('eggs', { qty: 2 });
  assert.equal(store.getState().list.eggs.by, sam);
  store.toggleChecked('eggs');
  store.uncheckAll();
  assert.equal(store.getState().list.eggs.checkedBy, undefined);

  // The marks ride in the existing list records, so older phones keep them.
  const back = fromRecords(toRecords(store.getState()));
  assert.equal(back.list.eggs.by, sam);
  assert.equal(toRecords({ prefs: store.getState().prefs }).size, 0, 'who uses this phone is never shared');

  // Placeholder names are not shown; a removed person stops being this phone's.
  assert.equal(store.shownName(sam), 'Sam');
  assert.equal(store.shownName('p1'), store.personName('p1') === 'Person 1' ? null : store.personName('p1'));
  store.removePerson(sam);
  assert.equal(store.me(), null);
  store.setMe(null);
  assert.equal(store.getState().prefs.meAsked, true, 'Not Now answers the question too');
});
