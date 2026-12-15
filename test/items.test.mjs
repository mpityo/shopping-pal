// Run: npm test
// Spec 12: Items chips (All, Due Soon, On Deal, Bought Before) and sorts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

process.env.TZ = 'America/New_York';

const L = await import('../assets/js/items-logic.js');
const { itemStats } = await import('../assets/js/insights.js');
const { localDate } = await import('../assets/js/util.js');

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

const dayOffset = (n) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return localDate(d);
};

const items = [
  { id: 'milk', name: 'Milk', dept: 'dairy' },
  { id: 'eggs', name: 'Eggs', dept: 'dairy' },
  { id: 'apples', name: 'Apples', dept: 'produce' },
  { id: 'tahini', name: 'Tahini', dept: 'mystery' },
  { id: 'chips', name: 'Chips', dept: 'snacks' },
];
const departments = [
  { id: 'produce', name: 'Produce' },
  { id: 'dairy', name: 'Dairy & Eggs' },
  { id: 'snacks', name: 'Snacks' },
  { id: 'other', name: 'Other' },
];

// Milk every 7 days, last 8 days ago: overdue. Eggs every 14 days, last 2
// days ago: not due. Apples once, 30 days ago: bought, never due.
const trips = [
  { id: 't1', date: dayOffset(22), items: [{ id: 'milk', name: 'Milk' }] },
  { id: 't2', date: dayOffset(16), items: [{ id: 'eggs', name: 'Eggs' }] },
  { id: 't3', date: dayOffset(15), items: [{ id: 'milk', name: 'Milk' }] },
  { id: 't4', date: dayOffset(30), items: [{ id: 'apples', name: 'Apples' }] },
  { id: 't5', date: dayOffset(8), items: [{ id: 'milk', name: 'Milk' }] },
  { id: 't6', date: dayOffset(2), items: [{ id: 'eggs', name: 'Eggs' }] },
];
const stats = itemStats(trips);
const data = { stats, dealIds: new Set(['chips', 'eggs']) };

test('each chip keeps the right items', () => {
  const ids = (f) => L.filterItems(items, f, data).map((i) => i.id).sort();
  assert.deepEqual(ids('all'), ['apples', 'chips', 'eggs', 'milk', 'tahini']);
  assert.deepEqual(ids('due'), ['milk']);
  assert.deepEqual(ids('deal'), ['chips', 'eggs']);
  assert.deepEqual(ids('bought'), ['apples', 'eggs', 'milk']);
  assert.deepEqual(L.filterCounts(items, data), { all: 5, due: 1, deal: 2, bought: 3 });
});

test('Due Soon uses the same threshold as Buy Again', () => {
  assert.equal(L.isDueSoon({ cadence: 10, dueRatio: 0.85 }), true);
  assert.equal(L.isDueSoon({ cadence: 10, dueRatio: 0.84 }), false);
  assert.equal(L.isDueSoon({ cadence: null, dueRatio: null }), false);
  assert.equal(L.isDueSoon(undefined), false);
});

test('Aisle groups by the walking order, unknown departments under Other', () => {
  const groups = L.sortItems(items, 'aisle', { stats, departments });
  assert.deepEqual(
    groups.map((g) => [g.label, g.items.map((i) => i.name)]),
    [
      ['Produce', ['Apples']],
      ['Dairy & Eggs', ['Eggs', 'Milk']],
      ['Snacks', ['Chips']],
      ['Other', ['Tahini']],
    ],
  );
});

test('A to Z is one group; Last Bought puts the newest first and never-bought last', () => {
  assert.deepEqual(
    L.sortItems(items, 'name', { stats, departments })[0].items.map((i) => i.id),
    ['apples', 'chips', 'eggs', 'milk', 'tahini'],
  );
  assert.deepEqual(
    L.sortItems(items, 'last', { stats, departments })[0].items.map((i) => i.id),
    ['eggs', 'milk', 'apples', 'chips', 'tahini'],
  );
  assert.deepEqual(L.sortItems([], 'name', { stats, departments }), []);
});

test('on Due Soon, Last Bought sorts the most overdue first', () => {
  const extra = new Map(stats);
  extra.set('eggs', { ...stats.get('eggs'), cadence: 2, dueRatio: 3, dueInDays: -4 });
  const due = L.filterItems(items, 'due', { ...data, stats: extra });
  assert.deepEqual(
    L.sortItems(due, 'last', { stats: extra, departments, filter: 'due' })[0].items.map((i) => i.id),
    ['eggs', 'milk'],
  );
});

test('second lines say when, only where the chip or sort is about time', () => {
  assert.equal(L.dueLine(stats.get('milk')), 'Due 1 day ago');
  assert.equal(L.dueLine({ cadence: 10, dueRatio: 0.9, dueInDays: 1 }), 'Due in 1 day');
  assert.equal(L.dueLine({ cadence: 10, dueRatio: 1, dueInDays: 0 }), 'Due today');
  assert.equal(L.dueLine(stats.get('eggs')), null);
  assert.equal(L.boughtLine(stats.get('eggs')), 'Bought 2 days ago');
  assert.equal(L.boughtLine(undefined), 'Never bought');
  assert.equal(L.timingLine(stats.get('milk'), { filter: 'all', sort: 'aisle' }), null);
  assert.equal(L.timingLine(stats.get('milk'), { filter: 'due', sort: 'aisle' }), 'Due 1 day ago');
  assert.equal(L.timingLine(stats.get('milk'), { filter: 'all', sort: 'last' }), 'Bought last week');
  assert.equal(L.timingLine(stats.get('apples'), { filter: 'bought', sort: 'name' }), 'Bought 4 weeks ago');
});

test('unknown saved values fall back to All and Aisle', () => {
  assert.equal(L.itemFilterKey('nope'), 'all');
  assert.equal(L.itemSortKey(undefined), 'aisle');
  assert.equal(L.itemSortKey('last'), 'last');
});

test('Items shows the chips and sort, kept per phone in prefs', () => {
  const browse = read('assets/js/views/browse.js');
  assert.match(browse, /setPref\('itemsFilter'/);
  assert.match(browse, /setPref\('itemsSort'/);
  const store = read('assets/js/store.js');
  assert.match(store, /itemsFilter: 'all'/);
  assert.match(store, /itemsSort: 'aisle'/);
  for (const text of Object.values({ e: L.emptyLine('due'), d: L.emptyLine('deal'), b: L.emptyLine('bought') })) {
    assert.doesNotMatch(text, /—/);
  }
});
