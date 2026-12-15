import { test } from 'node:test';
import assert from 'node:assert/strict';
import { encodeHandoff, decodeHandoff, planHandoff, MAX_ITEMS } from '../assets/js/handoff.js';

const catalog = [
  { id: 'eggs', name: 'Eggs' },
  { id: 'chicken-thighs', name: 'Chicken thighs' },
  { id: 'spinach', name: 'Baby spinach' },
  { id: 'milk', name: 'Milk' },
];

test('a payload round-trips, with accents and emoji intact', () => {
  const code = encodeHandoff({ from: 'Nutrition', for: 'Tuesday dinners', items: [{ name: 'Jalapeño', qty: 2, note: 'fresh 🌶' }] });
  assert.match(code, /^[A-Za-z0-9_-]+$/);
  const offer = decodeHandoff(code);
  assert.deepEqual(offer, { from: 'Nutrition', for: 'Tuesday dinners', items: [{ name: 'Jalapeño', qty: 2, note: 'fresh 🌶' }] });
});

test('bad payloads are refused', () => {
  assert.equal(decodeHandoff('not base64 !!'), null);
  assert.equal(decodeHandoff(encodeHandoff({ items: [] })), null);
  assert.equal(decodeHandoff(Buffer.from('{"items":"eggs"}').toString('base64url')), null);
});

test('text is cleaned and capped, quantities kept sane', () => {
  const long = 'x'.repeat(500);
  const offer = decodeHandoff(
    encodeHandoff({ from: long, items: [{ name: ` Eggs\n\t`, qty: -3 }, { name: long, qty: 1e9 }, { name: '   ' }, 'Milk'] }),
  );
  assert.equal(offer.from.length, 40);
  assert.deepEqual(offer.items[0], { name: 'Eggs', qty: 1, note: '' });
  assert.equal(offer.items[1].name.length, 80);
  assert.equal(offer.items[1].qty, 99);
  assert.deepEqual(offer.items[2], { name: 'Milk', qty: 1, note: '' });
  assert.equal(offer.items.length, 3);
});

test('no label means Another App, and repeats merge', () => {
  const offer = decodeHandoff(encodeHandoff({ items: [{ name: 'Eggs', qty: 1 }, { name: 'eggs', qty: 2, note: 'large' }] }));
  assert.equal(offer.from, 'Another App');
  assert.deepEqual(offer.items, [{ name: 'Eggs', qty: 3, note: 'large' }]);
});

test(`at most ${MAX_ITEMS} items`, () => {
  const items = Array.from({ length: 100 }, (_, i) => ({ name: `Thing ${i}` }));
  assert.equal(decodeHandoff(encodeHandoff({ items })).items.length, MAX_ITEMS);
});

test('offered items match the catalog; unknown ones become new items; listed ones start unticked', () => {
  const offer = decodeHandoff(
    encodeHandoff({ items: [{ name: 'Chicken thighs', qty: 2 }, { name: 'Eggs' }, { name: 'Harissa paste' }] }),
  );
  const rows = planHandoff(offer.items, catalog, { onList: new Set(['eggs']) });
  assert.deepEqual(
    rows.map((r) => [r.name, r.itemId, r.onList, r.include, r.qty]),
    [
      ['Chicken thighs', 'chicken-thighs', false, true, 2],
      ['Eggs', 'eggs', true, false, 1],
      ['Harissa paste', null, false, true, 1],
    ],
  );
});

test('a taught receipt alias is used', () => {
  const rows = planHandoff([{ name: 'Spinach', qty: 1, note: '' }], catalog, { aliases: { spinach: 'spinach' } });
  assert.equal(rows[0].itemId, 'spinach');
  assert.equal(rows[0].itemName, 'Baby spinach');
});
