// Spec 22: the Market look, and a List you can see without headers or newest first.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { aisleLook, aisleIconSvg, TONES, ICONS } = await import('../assets/js/aisle-look.js');
const { DEPARTMENTS } = await import('../assets/js/data/departments.js');
const { SORTS, FLAT_SORTS, sortKey, sortButtonLabel, groupEntries, shoppingOrder, inStorePlan } = await import(
  '../assets/js/list-logic.js'
);
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const css = read('assets/css/app.css');
const market = css.slice(css.indexOf('Spec 22 · the Market look'));

test('every built-in aisle has its own tone and drawing', () => {
  for (const d of DEPARTMENTS) {
    const look = aisleLook(d.id);
    assert.ok(TONES.includes(look.tone), `${d.id} has a known tone`);
    assert.ok(ICONS[look.icon], `${d.id} has a drawing`);
  }
  assert.deepEqual(aisleLook('produce'), { tone: 'green', icon: 'leaf' });
  assert.deepEqual(aisleLook('dairy'), { tone: 'blue', icon: 'milk' });
  assert.equal(aisleLook('bakery').tone, 'wheat');
});

test("a store's own aisle gets a steady tone and the basket", () => {
  const a = aisleLook('aisle-12-hardware');
  assert.deepEqual(aisleLook('aisle-12-hardware'), a);
  assert.ok(TONES.includes(a.tone));
  assert.equal(a.icon, 'basket');
  assert.ok(TONES.includes(aisleLook(undefined).tone));
  assert.match(aisleIconSvg('produce'), /^<svg [^>]*aria-hidden="true">.*<\/svg>$/);
});

test('every tone is drawn in light and dark', () => {
  const dark = market.slice(market.indexOf('@media (prefers-color-scheme: dark) {\n  .tone-'));
  for (const tone of TONES) {
    assert.match(market, new RegExp(`\\.tone-${tone} \\{ --tone: #[0-9a-f]{6}; --tone-tint: #[0-9a-f]{6}; \\}`), `${tone} light`);
    assert.match(dark, new RegExp(`\\.tone-${tone} \\{ --tone: #[0-9a-f]{6};`), `${tone} dark`);
  }
});

test('warm paper and a serif title, in the app, the manifest and the status bar', () => {
  assert.match(market, /--paper: #f6f1e8;/);
  assert.match(market, /--paper: #16130f;/);
  assert.match(market, /--serif: ui-serif, "New York"/);
  assert.match(market, /\.page-head h2 \{\s*font-family: var\(--serif\);/);
  const manifest = JSON.parse(read('manifest.webmanifest'));
  assert.equal(manifest.theme_color, '#f6f1e8');
  assert.equal(manifest.background_color, '#f6f1e8');
  assert.match(read('index.html'), /theme-color" content="#f6f1e8"/);
  // In the store the dark rubber tokens still win.
  assert.match(css, /body\.in-store \{\s*color-scheme: dark;\s*--paper: #151817;/);
});

test('Newest First joins the sorts; A to Z and Newest First have no headers', () => {
  assert.deepEqual([...FLAT_SORTS], ['none', 'recent']);
  assert.equal(sortKey('recent'), 'recent');
  assert.equal(SORTS.length, 5);
  assert.equal(sortButtonLabel('dept'), 'Sorted by Aisle');
  assert.equal(sortButtonLabel('person'), 'Sorted by Person');
  assert.equal(sortButtonLabel('none'), 'Sorted A to Z');
  assert.equal(sortButtonLabel('recent'), 'Newest First');
  assert.equal(sortButtonLabel('nonsense'), 'Sorted by Aisle');
  const list = read('assets/js/views/list.js');
  assert.match(list, /const flat = FLAT_SORTS\.has\(sort\);/);
  assert.match(list, /flat\s*\? null\s*: h\(\s*'h3'/, 'a flat sort draws no header');
});

test('Newest First puts the last thing added at the top', () => {
  const entries = [
    { id: 'a', name: 'Apples', dept: 'produce', addedAt: 100 },
    { id: 'm', name: 'Milk', dept: 'dairy', addedAt: 300 },
    { id: 'b', name: 'Bread', dept: 'bakery', addedAt: 200 },
    { id: 'z', name: 'Zucchini', dept: 'produce' },
    { id: 'c', name: 'Cheese', dept: 'dairy', addedAt: 400, checked: true },
  ];
  const [g] = groupEntries(entries, 'recent', {});
  assert.equal(g.label, 'Newest First');
  assert.deepEqual(g.items.map((e) => e.id), ['c', 'm', 'b', 'a', 'z']);
  assert.deepEqual(shoppingOrder(g.items, 'recent').map((e) => e.id), ['m', 'b', 'a', 'z', 'c']);
  assert.deepEqual(shoppingOrder(g.items).map((e) => e.id), ['a', 'b', 'm', 'z', 'c'], 'A to Z without the sort');
  assert.deepEqual(inStorePlan([g], 'recent').current.items.map((e) => e.id), ['m', 'b', 'a', 'z', 'c']);
});

test('the sort button opens the choices, with the one in use checked', () => {
  const list = read('assets/js/views/list.js');
  assert.match(list, /label: FLAT_SORTS\.has\(value\) \? label : `By \$\{label\}`/);
  assert.match(list, /current: sort === value/);
  assert.match(read('assets/js/views/sheet.js'), /a\.current \? h\('span', \{ class: 'ios-row__check'/);
});

test('rows and aisle cards carry their aisle tone; the shop card says Go', () => {
  const list = read('assets/js/views/list.js');
  assert.match(list, /class: `lrow tone-\$\{aisleLook\(entry\.dept\)\.tone\}/);
  assert.match(list, /const tone = sort === 'dept' \? aisleLook\(g\.key\)\.tone : null;/);
  assert.match(list, /'aria-label': 'Start Shopping', onClick: \(\) => ctx\.startShopping\(\) \},\s*'Go',/);
  assert.match(market, /\.list-page \.lrow \.check \{\s*border-color: var\(--tone, var\(--line-strong\)\);/);
  assert.match(read('sw.js'), /'assets\/js\/aisle-look\.js'/);
});
