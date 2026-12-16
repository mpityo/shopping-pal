// Spec 20: the check-off lands, Picked Up folds, the store crossfades,
// remote adds fade in quietly, and every toast stays four seconds.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { moves, HOLD_MS, SLIDE_MS, withTransition } = await import('../assets/js/motion.js');
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('FLIP: rows that moved slide from where they were; new and gone rows do not', () => {
  const before = new Map([['milk', 100], ['eggs', 160], ['bread', 220], ['gone', 280]]);
  const after = new Map([['milk', 100], ['eggs', 100], ['bread', 160], ['new', 220]]);
  assert.deepEqual(moves(before, after), [
    { id: 'eggs', dy: 60 },
    { id: 'bread', dy: 60 },
  ]);
  assert.deepEqual(moves(new Map([['a', 10]]), new Map([['a', 10.4]])), [], 'under a pixel is not a move');
});

test('the check-off holds about half a second, then slides in about 250 ms', () => {
  assert.ok(HOLD_MS >= 400 && HOLD_MS <= 600);
  assert.ok(SLIDE_MS >= 200 && SLIDE_MS <= 300);
  const list = read('assets/js/views/list.js');
  assert.match(list, /rowPositions\(\);\s*store\.toggleChecked\(entry\.id\);\s*flip\(before\);/);
  assert.match(list, /navigator\.vibrate\?\.\(10\)/, 'a short buzz on Android');
  assert.match(list, /reducedMotion\(\)/, 'reduced motion skips the hold');
});

test('checked rows leave their aisle for one Picked Up fold, folded by default', () => {
  const list = read('assets/js/views/list.js');
  assert.match(list, /const open = entries\.filter\(\(e\) => !e\.checked\)/);
  assert.match(list, /pickedFold\(picked, prefs\.pickedOpen, row(, sort)?\)/);
  assert.doesNotMatch(list, /Hide Picked Up/);
  assert.match(read('assets/js/store.js'), /pickedOpen: false/);
});

test('entering and leaving the store crossfade only where the phone can', () => {
  let drew = 0;
  withTransition(() => drew++, {});
  assert.equal(drew, 1, 'no View Transitions: it just draws');
  const doc = { startViewTransition: (fn) => fn() };
  withTransition(() => drew++, doc);
  assert.equal(drew, 2);
  const app = read('assets/js/app.js');
  assert.match(app, /if \(changed\) withTransition\(\(\) => draw\(opts\)\)/);
  assert.match(read('assets/css/app.css'), /::view-transition-old\(root\)/);
});

test('a row the other phone added fades in once, and a first sync stays still', () => {
  const presence = read('assets/js/presence.js');
  assert.match(presence, /added\.length <= 3/);
  assert.match(read('assets/js/views/list.js'), /takeArrival\(entry\.id\) \? ' is-arriving'/);
  assert.match(read('assets/css/app.css'), /@keyframes lrow-arrive/);
});

test('motion is in the offline shell', () => {
  assert.match(read('sw.js'), /'assets\/js\/motion\.js'/);
});

test('Remove stays hidden behind a row at rest', () => {
  const css = readFileSync(new URL('../assets/css/app.css', import.meta.url), 'utf8');
  const swipe = readFileSync(new URL('../assets/js/row-swipe.js', import.meta.url), 'utf8');
  assert.match(css, /\.lrow__remove \{[^}]*visibility: hidden;/);
  assert.match(css, /\.lrow\.is-moved \.lrow__remove \{\s*visibility: visible;/);
  assert.match(swipe, /classList\.add\('is-moved'\)/);
  assert.match(swipe, /classList\.remove\('is-moved'\)/);
});
