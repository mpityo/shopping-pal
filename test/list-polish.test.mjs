// Spec 09: check-off order, counts of what's left, Buy Again, type-ahead, Undo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

process.env.TZ = 'America/New_York';

const { groupEntries, shoppingOrder, listSummary, leftLabel, storeCount, rankSearch, buyAgainPicks } = await import(
  '../assets/js/list-logic.js'
);
const { itemStats, dueItems } = await import('../assets/js/insights.js');

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('a checked row sinks to the bottom of its group, the rest stay A to Z', () => {
  const entries = [
    { id: 'a', name: 'Apples', dept: 'produce', checked: true },
    { id: 'b', name: 'Bananas', dept: 'produce' },
    { id: 'c', name: 'Carrots', dept: 'produce' },
  ];
  const [g] = groupEntries(entries, 'dept', { departments: [{ id: 'produce', name: 'Produce' }] });
  assert.deepEqual(shoppingOrder(g.items).map((e) => e.id), ['b', 'c', 'a']);
  // The List draws its groups in shopping order (spec 09).
  assert.match(read('assets/js/views/list.js'), /shoppingOrder\(g\.items(, sort)?\)\.map/);
});

test('counts say what is left', () => {
  assert.equal(leftLabel({ left: 3 }), '3');
  assert.equal(leftLabel({ left: 0 }), 'Done');
  const s = listSummary([
    { id: 'a', dept: 'produce', checked: true },
    { id: 'b', dept: 'dairy' },
    { id: 'c', dept: 'dairy' },
  ]);
  assert.equal(s.left, 2);
  assert.equal(s.aislesLeft, 1);
  assert.equal(storeCount(7, 3), '7 left · 3 picked up');
  assert.equal(storeCount(4, 0), '4 items to get');
  assert.equal(storeCount(0, 5), 'All 5 items picked up');
});

test('type-ahead puts what you buy first: "mil" offers Milk before Mildew remover', () => {
  const items = [
    { id: 'mildew', name: 'Mildew remover' },
    { id: 'milk', name: 'Milk' },
    { id: 'millet', name: 'Millet' },
  ];
  const score = (item) => (item.name.toLowerCase().startsWith('mil') ? 160 : 0);
  const trips = [
    { date: '2026-11-01', items: [{ id: 'milk', name: 'Milk' }] },
    { date: '2026-11-08', items: [{ id: 'milk', name: 'Milk' }, { id: 'millet', name: 'Millet' }] },
  ];
  const ranked = rankSearch(items, score, itemStats(trips), 3).map((i) => i.id);
  assert.deepEqual(ranked, ['milk', 'millet', 'mildew']);
  // A better text match still wins over history.
  const exact = (item) => (item.name === 'Mildew remover' ? 200 : item.name.startsWith('Mil') ? 160 : 0);
  assert.equal(rankSearch(items, exact, itemStats(trips), 1)[0].id, 'mildew');
  // With no history, catalog order breaks ties.
  assert.equal(rankSearch(items, score, new Map(), 1)[0].id, 'mildew');
});

test('Buy Again picks items due by your own trips, not on the list, not archived', () => {
  const day = (n) => new Date(Date.UTC(2026, 10, n)).toISOString().slice(0, 10);
  const trips = [1, 8, 15].map((n) => ({
    date: day(n),
    items: [
      { id: 'milk', name: 'Milk' },
      { id: 'eggs', name: 'Eggs' },
      { id: 'old', name: 'Old thing' },
      { id: 'bread', name: 'Bread' },
    ],
  }));
  const items = [
    { id: 'milk', name: 'Milk' },
    { id: 'eggs', name: 'Eggs' },
    { id: 'old', name: 'Old thing', archived: true },
    { id: 'bread', name: 'Bread' },
  ];
  const due = dueItems(trips, new Set(['bread']), 20);
  const picks = buyAgainPicks(due, items, 6).map((i) => i.id);
  assert.ok(picks.includes('milk') && picks.includes('eggs'));
  assert.ok(!picks.includes('old'), 'archived items are left out');
  assert.ok(!picks.includes('bread'), 'items on the list are left out');
  assert.equal(buyAgainPicks(due, items, 1).length, 1);
});

test('every add says so the same way, with Undo for four seconds', () => {
  const util = read('assets/js/util.js');
  assert.match(util, /UNDO_MS = 4000/);
  // Spec 20: every toast stays the same four seconds, Undo or not.
  assert.match(util, /setTimeout\(\(\) => clear\(host\), UNDO_MS\)/);
  for (const f of ['add-box', 'browse', 'item-sheet', 'deals', 'trends']) {
    const src = read(`assets/js/views/${f}.js`);
    assert.doesNotMatch(src, /toast\(`Added [^`]*`\);/, `${f}.js: every add has Undo`);
  }
});

test('search boxes with their own clear button hide the browser one', () => {
  assert.match(read('assets/css/app.css'), /\.addbox__input::-webkit-search-cancel-button/);
});

test('a bought item that matches a word beats an unbought one that only starts the same', () => {
  const items = [
    { id: 'mildew', name: 'Mildew remover' },
    { id: 'almond', name: 'Almond milk' },
  ];
  const score = (item) => (item.name.startsWith('Mil') ? 160 : 120);
  const trips = [{ date: '2026-11-01', items: [{ id: 'almond', name: 'Almond milk' }] }];
  assert.deepEqual(rankSearch(items, score, itemStats(trips)).map((i) => i.id), ['almond', 'mildew']);
  // A weak, scattered match never jumps ahead just for being bought.
  const weak = (item) => (item.id === 'almond' ? 12 : 160);
  assert.equal(rankSearch(items, weak, itemStats(trips))[0].id, 'mildew');
});
