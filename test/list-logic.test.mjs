// Run: npm test
// The List and in-store mode, without the DOM (spec 06).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

process.env.TZ = 'America/New_York';

const {
  SORTS,
  sortKey,
  groupEntries,
  shoppingOrder,
  inStorePlan,
  listSummary,
  plural,
  endsOn,
  ago,
  storeShortName,
  adKey,
  newRemoteChecks,
} = await import('../assets/js/list-logic.js');
const { decide } = await import('../assets/js/row-swipe.js');

const departments = [
  { id: 'produce', name: 'Produce' },
  { id: 'dairy', name: 'Dairy & Eggs' },
  { id: 'pantry', name: 'Pantry' },
  { id: 'other', name: 'Other' },
];
const people = [
  { id: 'p1', name: 'Matt' },
  { id: 'p2', name: 'Person 2' },
];
const sections = ['Fruit', 'Dairy', 'Snacks'];

const entries = [
  { id: 'milk', name: 'Milk', dept: 'dairy', section: 'Dairy', person: 'p1' },
  { id: 'apples', name: 'Apples', dept: 'produce', section: 'Fruit', checked: true },
  { id: 'bananas', name: 'Bananas', dept: 'produce', section: 'Fruit', person: 'p2' },
  { id: 'eggs', name: 'Eggs', dept: 'dairy', section: 'Dairy' },
  { id: 'chips', name: 'Chips', dept: 'snacks-unknown', section: 'Snacks' },
  { id: 'odd', name: 'Odd Thing', dept: 'pantry', section: 'Custom' },
];
const ctx = { departments, sections, people };
const shape = (groups) => groups.map((g) => [g.key, g.label, g.items.map((i) => i.id), g.picked, g.left]);

test('the sorts keep the old groupBy values (plus Newest First), and an unknown value falls back to Aisle', () => {
  assert.deepEqual(
    SORTS.map(([k]) => k),
    ['dept', 'section', 'person', 'none', 'recent'],
  );
  assert.deepEqual(
    SORTS.map(([, label]) => label),
    ['Aisle', 'Section', 'Person', 'A to Z', 'Newest First'],
  );
  assert.equal(sortKey('person'), 'person');
  assert.equal(sortKey('nonsense'), 'dept');
  assert.equal(sortKey(undefined), 'dept');
});

test('Aisle groups walk the store in order, A to Z inside, unknown aisles under Other', () => {
  assert.deepEqual(shape(groupEntries(entries, 'dept', ctx)), [
    ['produce', 'Produce', ['apples', 'bananas'], 1, 1],
    ['dairy', 'Dairy & Eggs', ['eggs', 'milk'], 0, 2],
    ['pantry', 'Pantry', ['odd'], 0, 1],
    ['other', 'Other', ['chips'], 0, 1],
  ]);
});

test('Section groups follow the catalog, with new sections after', () => {
  assert.deepEqual(
    groupEntries(entries, 'section', ctx).map((g) => g.label),
    ['Fruit', 'Dairy', 'Snacks', 'Custom'],
  );
});

test('Person groups follow the household, unnamed people read Someone, Everyone last', () => {
  assert.deepEqual(shape(groupEntries(entries, 'person', ctx)), [
    ['p:p1', 'Matt', ['milk'], 0, 1],
    ['p:p2', 'Someone', ['bananas'], 0, 1],
    ['everyone', 'Everyone', ['apples', 'chips', 'eggs', 'odd'], 1, 3],
  ]);
});

test('A to Z is one group', () => {
  const [all, ...rest] = groupEntries(entries, 'none', ctx);
  assert.equal(rest.length, 0);
  assert.equal(all.label, 'All Items');
  assert.deepEqual(
    all.items.map((i) => i.name),
    ['Apples', 'Bananas', 'Chips', 'Eggs', 'Milk', 'Odd Thing'],
  );
});

test('an empty list has no groups', () => {
  assert.deepEqual(groupEntries([], 'dept', ctx), []);
});

test('shopping order puts what is left first', () => {
  assert.deepEqual(
    shoppingOrder([
      { name: 'A', checked: true },
      { name: 'C' },
      { name: 'B' },
    ]).map((i) => i.name),
    ['B', 'C', 'A'],
  );
});

test('in store, the current group is the first with something left, done groups fold', () => {
  const plan = inStorePlan(
    groupEntries(
      entries.map((e) => (e.dept === 'produce' ? { ...e, checked: true } : e)),
      'dept',
      ctx,
    ),
  );
  assert.equal(plan.current.key, 'dairy');
  assert.deepEqual(
    plan.rest.map((g) => g.key),
    ['pantry', 'other'],
  );
  assert.deepEqual(
    plan.done.map((g) => [g.key, g.picked]),
    [['produce', 2]],
  );
});

test('in store, the current group lists what is left before what is picked up', () => {
  const plan = inStorePlan(groupEntries(entries, 'dept', ctx));
  assert.equal(plan.current.key, 'produce');
  assert.deepEqual(
    plan.current.items.map((i) => i.id),
    ['bananas', 'apples'],
  );
});

test('with everything picked up there is no current group', () => {
  const plan = inStorePlan(groupEntries(entries.map((e) => ({ ...e, checked: true })), 'dept', ctx));
  assert.equal(plan.current, null);
  assert.equal(plan.rest.length, 0);
  assert.equal(plan.done.length, 4);
});

test('the Start Shopping card counts items, aisles, deals and picked', () => {
  const summary = listSummary(entries, new Set(['milk']));
  assert.deepEqual(summary, { count: 6, aisles: 4, left: 5, aislesLeft: 4, onDeal: 1, picked: 1 });
  assert.equal(listSummary([{ id: 'x', note: 'BOGO at Publix' }]).onDeal, 1);
});

test('plural words', () => {
  assert.equal(plural(1, 'item'), '1 item');
  assert.equal(plural(13, 'item'), '13 items');
  assert.equal(plural(2, 'aisle'), '2 aisles');
});

test('deal end dates read as plain local days', () => {
  const now = new Date(2026, 11, 15, 21, 30); // Tuesday evening, already Wednesday in UTC
  assert.equal(endsOn('2026-12-15', now), 'today');
  assert.equal(endsOn('2026-12-16', now), 'tomorrow');
  assert.equal(endsOn('2026-12-21', now), 'Monday');
  assert.equal(endsOn('2026-12-22', now), 'Dec 22');
  assert.equal(endsOn('2026-12-14', now), null);
  assert.equal(endsOn('soon', now), null);
});

test('how long ago', () => {
  const now = 1_000_000_000;
  assert.equal(ago(now - 20_000, now), 'just now');
  assert.equal(ago(now - 4 * 60_000, now), '4 min ago');
  assert.equal(ago(now - 130 * 60_000, now), '2 hr ago');
});

test('store names lose their store number', () => {
  assert.equal(storeShortName('Publix store #111'), 'Publix');
  assert.equal(storeShortName('Publix #1234'), 'Publix');
  assert.equal(storeShortName(''), 'Publix');
  assert.equal(storeShortName('Aldi'), 'Aldi');
});

test('a new ad brings a snoozed deals row back', () => {
  assert.equal(adKey({ validThrough: '2026-12-15', updated: '2026-12-09' }), '2026-12-15');
  assert.equal(adKey({ updated: '2026-12-09' }), '2026-12-09');
  assert.equal(adKey(null), null);
});

test('only fresh checks from another phone count as shopping too', () => {
  const now = 10_000_000;
  const before = { a: { checked: false }, b: { checked: true, updatedAt: now - 1000 }, c: {} };
  const after = {
    a: { checked: true, updatedAt: now - 60_000 },
    b: { checked: true, updatedAt: now - 1000 },
    c: { checked: true, updatedAt: now - 60 * 60_000 },
    d: { checked: true, updatedAt: now - 5000, checkedBy: 'p2' },
  };
  assert.deepEqual(newRemoteChecks(before, after, now), [
    { id: 'd', at: now - 5000, by: 'p2' },
    { id: 'a', at: now - 60_000, by: null },
  ]);
  assert.deepEqual(newRemoteChecks(after, after, now), []);
});

test('a row swipe removes past half the row or on a flick, and otherwise reveals or closes', () => {
  assert.equal(decide({ dx: -220, width: 390 }), 'remove');
  assert.equal(decide({ dx: -60, vx: -1, width: 390 }), 'remove');
  assert.equal(decide({ dx: -70, width: 390 }), 'reveal');
  assert.equal(decide({ dx: -20, width: 390 }), 'close');
  assert.equal(decide({ dx: 40, vx: 0.5, width: 390, wasOpen: true }), 'close');
  assert.equal(decide({ dx: -120, width: 390, wasOpen: true }), 'remove');
});

test('every script is in the offline shell', () => {
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  const walk = (dir) =>
    readdirSync(new URL(`../${dir}`, import.meta.url), { withFileTypes: true }).flatMap((d) =>
      d.isDirectory() ? walk(`${dir}/${d.name}`) : d.name.endsWith('.js') ? [`${dir}/${d.name}`] : [],
    );
  for (const file of walk('assets/js')) assert.ok(sw.includes(`'${file}'`), `${file} is missing from sw.js`);
});

test('a new version installs fresh files, not the HTTP cache', () => {
  const sw = readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  const install = sw.slice(sw.indexOf("addEventListener('install'"), sw.indexOf("addEventListener('activate'"));
  assert.match(install, /cache: 'reload'/);
});
