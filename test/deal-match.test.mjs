// Run: npm test
// Deal matching (spec 08): deals pair with the things you buy only when it
// makes sense, and say why.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
};

const { matchDeals, readDeal, dropTwins, declineKey, stem } = await import('../assets/js/deal-match.js');
const { matchDealsToCatalog, strongMatches } = await import('../assets/js/deals-data.js');
const { dealSummary } = await import('../assets/js/list-logic.js');
const { CATALOG } = await import('../assets/js/data/catalog.js');
const store = await import('../assets/js/store.js');

let n = 0;
const item = (name) => ({ id: `i${++n}`, name });
const deal = (title) => ({ id: `d-${title}`, title });
const pair = (items, deals, opts) =>
  Object.fromEntries(matchDeals(deals, items, opts).map((m) => [m.item.name, m]));

test('the review\'s wrong pairings no longer match', () => {
  const items = [
    'Smoked paprika', 'Smoked salmon', 'Sour cream', 'Cream cheese', 'Shredded carrots', 'Sea salt',
    'Pacific whiting', 'Turkey sausage', 'Chicken sausage', 'Chicken salad', 'Grilled chicken strips',
    'Wheat tortillas', 'Corn tortillas', 'Blue corn tortilla chips', 'Bacon bits', 'Filet mignon',
    'Olive oil spray', 'Sliced turkey', 'Low sodium turkey', 'Nuggets', 'Parm crisps', 'Salsa', 'Snacks',
    'Cannellini beans', 'Rice',
  ].map(item);
  const deals = [
    'Eckrich Polska Kielbasa or Smoked Sausage', "Ben & Jerry's Ice Cream", 'Kraft Shredded Cheese',
    'Sanders Chocolate Sea Salt Caramels', 'Caldo Orgánico Pacific Foods',
    'GreenWise Boneless Skinless Chicken Breast', "Tortillas de Huevo Eggland's Best",
    'Tostaditas de Tortilla Late July Snacks', 'Oscar Mayer Bacon', 'Hormel Marinated Pork Loin Tenderloin Or Filet',
    'Graza Olive Oil', 'Jennie-O Ground Turkey', 'Publix Young Turkey Breast', 'Fiorucci Salami Nuggets',
    'Pringles Potato Crisps', "Salsa de Tomate Hunt's", 'Merenditas Tostitos o Ruffles', 'Westbrae Beans',
    'Rice-A-Roni Rice',
  ].map(deal);
  const got = pair(items, deals);
  assert.deepEqual(Object.keys(got), [], JSON.stringify(Object.values(got).map((m) => [m.item.name, m.deal.title])));
});

test('the right pairings match strongly and say why', () => {
  const items = ['Shredded cheese', 'Ground turkey', 'Chicken breast', 'Ice cream', 'Olive oil', 'Pre-cooked bacon',
    'Various lunch meat', 'Jello / pudding', 'Toilet paper', 'Mozzarella', 'Almond milk', 'Mayo'].map(item);
  const deals = ['Kraft Shredded Cheese', 'Jennie-O Ground Turkey', 'GreenWise Boneless Skinless Chicken Breast',
    "Ben & Jerry's Ice Cream", 'Graza Olive Oil', 'Hormel Natural Choice Lunch Meats Or Fully Cooked Bacon',
    'Jell-O Family Size Instant Pudding', 'Charmin Bathroom Tissue', 'Queso Mozzarella Fresco Belgioioso',
    'Leche de Almendra Califia Farms', "Duke's Mayonnaise"].map(deal);
  const got = pair(items, deals);
  for (const m of Object.values(got)) assert.equal(m.strength, 'strong', m.item.name);
  assert.equal(Object.keys(got).length, items.length);
  assert.equal(got['Shredded cheese'].reason, 'Both are shredded cheese');
  assert.equal(got['Pre-cooked bacon'].deal.title, 'Hormel Natural Choice Lunch Meats Or Fully Cooked Bacon');
  assert.equal(got['Toilet paper'].reason, 'Both are toilet paper');
});

test('a describing word the deal lacks makes a close match, with the difference', () => {
  const items = ['Greek light vanilla yogurt', 'Sliced whole wheat bread', 'Publix fresh bread'].map(item);
  const deals = ['The Greek Gods Greek Style Yogurt', 'Sara Lee Honey Wheat Bread', 'Fresh Bread'].map(deal);
  const got = pair(items, deals);
  assert.equal(got['Greek light vanilla yogurt'].strength, 'close');
  assert.equal(got['Greek light vanilla yogurt'].reason, 'Close: yours is light vanilla');
  assert.equal(got['Sliced whole wheat bread'].reason, 'Close: yours is sliced whole wheat, this is honey wheat');
  assert.equal(got['Publix fresh bread'].reason, 'Close: yours is Publix, this is another brand');
});

test('items bought by brand match the brand, wherever it is', () => {
  const items = ['La Croix', 'Lime Away', 'Celsius'].map(item);
  const deals = ['La Croix Sparkling Water', 'Lime Away Bathroom Cleaner', 'Bubly Sparkling Water'].map(deal);
  const got = pair(items, deals);
  assert.equal(got['La Croix'].reason, 'Same name: La Croix');
  assert.equal(got['Lime Away'].strength, 'strong');
  assert.equal(got.Celsius, undefined);
});

test('things bought before come first and say so', () => {
  const a = item('Bagels');
  const b = item('Cereal');
  const stats = new Map([[b.id, { count: 6 }]]);
  const got = matchDeals([deal("Thomas' Bagels"), deal('General Mills Chex Cereal')], [a, b], { stats });
  assert.equal(got[0].item.name, 'Cereal');
  assert.equal(got[0].reason, 'Both are cereal · bought 6 times');
  assert.equal(got[1].reason, 'Both are bagels');
});

test('a Spanish line is dropped when its English twin is in the ad, and read in English when not', () => {
  const read = dropTwins(['Graza Olive Oil', 'Aceite de Oliva Graza', 'Leche de Almendra Califia Farms'].map(deal).map(readDeal));
  assert.deepEqual(read.map((d) => d.deal.title), ['Graza Olive Oil', 'Leche de Almendra Califia Farms']);
  assert.equal(read[1].offers[0].head.phrase, 'almond milk');
});

test('Not This sticks to the item, by the deal\'s wording', () => {
  store._resetForTests();
  const id = store.items().find((i) => i.name === 'Shredded cheese').id;
  const kraft = deal('Kraft Shredded Cheese');
  const before = matchDealsToCatalog({ deals: [kraft] }, store.items());
  assert.ok(before.some((m) => m.item.id === id));
  store.declineDeal(id, declineKey(kraft));
  // Next week's ad has a new id for the same deal.
  const after = matchDealsToCatalog({ deals: [{ ...kraft, id: 'next-week' }] }, store.items());
  assert.ok(!after.some((m) => m.item.id === id));
  assert.equal(store.declinedDeals().length, 1);
  store.restoreDeal(id, declineKey(kraft));
  assert.equal(store.declinedDeals().length, 0);
});

test('Add All takes strong matches only', () => {
  const items = ['Shredded cheese', 'Greek light vanilla yogurt'].map(item);
  const matches = matchDeals(['Kraft Shredded Cheese', 'The Greek Gods Greek Style Yogurt'].map(deal), items);
  const summary = dealSummary(strongMatches(matches), new Set());
  assert.deepEqual(summary.toAdd, [items[0].id]);
});

test('today\'s ad against the starting catalog: nothing from the review\'s wrong list', () => {
  const feed = JSON.parse(readFileSync(new URL('../data/bogos.json', import.meta.url), 'utf8'));
  // The ad file changes weekly; this only checks the bad pairings stay gone.
  const got = matchDealsToCatalog(feed, CATALOG);
  const bad = ['Smoked paprika', 'Smoked salmon', 'Sour cream', 'Cream cheese', 'Shredded carrots', 'Sea salt', 'Pacific whiting'];
  for (const m of got) assert.ok(!bad.includes(m.item.name), `${m.item.name} <- ${m.deal.title}`);
});

test('plurals compare as one word', () => {
  assert.equal(stem('tortillas'), 'tortilla');
  assert.equal(stem('cherries'), 'cherry');
  assert.equal(stem('tomatoes'), 'tomato');
  assert.equal(stem('hummus'), 'hummus');
});
