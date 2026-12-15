// Run: node --test test/
//
// Cartload spec 06: swipe to go back on iPhone, ported from Pinload (its specs 36, 40, 42).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { axisLock, shouldFinish, velocity, standalone, EDGE } from '../assets/js/swipe-back.js';

const src = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('a mostly sideways drag locks to a swipe, a mostly vertical one to a scroll, a tiny one to neither', () => {
  assert.equal(axisLock(12, 3), 'x');
  assert.equal(axisLock(6, 2), 'x', 'a clearly sideways drag is decided before the page starts scrolling (~10 points)');
  assert.equal(axisLock(6, 5), null, 'a diagonal one waits');
  assert.equal(axisLock(11, 8), 'x');
  assert.equal(axisLock(4, 14), 'y');
  assert.equal(axisLock(4, -14), 'y');
  assert.equal(axisLock(4, 2), null);
  assert.equal(axisLock(-12, 1), null, 'dragging left is never a back swipe');
  assert.equal(axisLock(12, 12), 'y', 'a 45° tie is decided, as a scroll');
  assert.equal(axisLock(20, -20), 'y');
});

test('from the middle of the page (spec 40) only a clearly sideways drag is a swipe; steeper is a scroll', () => {
  const strict = (dx, dy) => axisLock(dx, dy, 6, true);
  assert.equal(strict(12, 3), 'x');
  assert.equal(strict(7, 3), 'x');
  assert.equal(strict(11, 8), 'y', 'about 36°: a scroll from mid-page (from the edge it would be a swipe)');
  assert.equal(axisLock(11, 8), 'x');
  assert.equal(strict(8, 5), 'y');
  assert.equal(strict(3, 6), 'y');
  assert.equal(strict(4, 2), null);
  assert.equal(strict(-12, 1), 'y', 'dragging left is never a back swipe: it is let go at once');
});

test('let go past 40% goes back, short of it slides back, a flick goes back early', () => {
  const width = 390;
  assert.equal(shouldFinish({ dx: 170, vx: 0, width }), true);
  assert.equal(shouldFinish({ dx: 120, vx: 0, width }), false);
  assert.equal(shouldFinish({ dx: 60, vx: 0.8, width }), true);
  assert.equal(shouldFinish({ dx: 20, vx: 0.8, width }), false, 'a flick still has to travel');
  assert.equal(shouldFinish({ dx: 300, vx: -0.5, width }), false, 'turning back left cancels, as in iOS');
  assert.equal(shouldFinish({ dx: 0, vx: 0, width }), false);
});

test('velocity uses the moves in the last 100 ms before the lift', () => {
  assert.equal(velocity([[0, 0]]), 0);
  assert.equal(velocity([[0, 0], [10, 500], [60, 550], [110, 600]]), 1);
  assert.equal(velocity([[0, 0], [10, 500], [60, 550], [110, 600]], 620), 1, 'a lift just after the last move keeps its speed');
  assert.equal(velocity([[0, 0], [10, 500], [60, 550], [110, 600]], 900), 0, 'held still, then lifted: no flick');
  assert.ok(velocity([[0, 0], [50, 50], [100, 100]], 140) > 0.3, 'slow frames (50 ms apart) still measure');
  assert.ok(velocity([[280, 180], [300, 200]], 290) < 0.3, 'a pause before the lift counts against it');
});

test('the edge is narrow enough to leave room for controls', () => {
  assert.ok(EDGE <= 30);
});

test('pages with Back or Done mark it for the swipe, and the app installs it on iPhone only', () => {
  assert.match(src('assets/js/views/in-store.js'), /'data-back': 'list', onClick: \(\) => ctx\.leaveShopping\(\)/);
  assert.match(src('assets/js/views/frame.js'), /'data-back': 'settings', onClick: \(\) => ctx\.closeSettings\(\)/);
  assert.match(
    src('assets/js/app.js'),
    /if \(standalone\(\) && !document\.documentElement\.classList\.contains\('android'\) && globalThis\.CSS\?\.supports\?\.\('overflow-x', 'clip'\)\)/,
    'nothing is installed in a Safari tab or on Android',
  );
});

test('on in an iPhone Home Screen web app only, not an Android or desktop install', () => {
  assert.equal(standalone({ navigator: { standalone: true } }), true);
  assert.equal(standalone({ navigator: {}, matchMedia: () => ({ matches: true }) }), false);
});

test('the swipe learns after each draw whether the page has a Back', () => {
  assert.match(src('assets/js/app.js'), /swipe\?\.sync\(\);/);
});

// ── The gesture itself, on a fake page ──────────────────────────────────
import { installEdgeSwipe } from '../assets/js/swipe-back.js';

function page({ reduced = true, hash = '#/setup/profile', under = null } = {}) {
  const on = (map) => ({
    add: (k, f) => (map[k] ??= new Set()).add(f),
    remove: (k, f) => map[k]?.delete(f),
    fire: (k, e = {}) => [...(map[k] ?? [])].forEach((f) => f(e)),
  });
  const dl = on({});
  const wl = on({});
  const timers = [];
  const classes = new Set();
  const win = {
    innerWidth: 400,
    location: { hash },
    matchMedia: () => ({ matches: reduced }),
    setTimeout: (f) => timers.push(f),
    addEventListener: wl.add,
    removeEventListener: wl.remove,
    dispatchEvent: (e) => wl.fire(e.type, e),
  };
  const doc = {
    body: { classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c) } },
    querySelector: () => null,
    activeElement: null,
    addEventListener: dl.add,
    removeEventListener: dl.remove,
  };
  const root = { style: {}, addEventListener() {}, removeEventListener() {}, getBoundingClientRect: () => ({ width: 400 }) };
  const p = { win, doc, root, classes, clicks: 0, hasBack: true, target: '#/setup', timers };
  p.back = { disabled: false, click: () => {
    p.clicks++;
    if (p.target == null) return win.dispatchEvent({ type: 'cartload-back-stay' });
    win.location.hash = p.target;
    wl.fire('hashchange');
  } };
  p.swipe = installEdgeSwipe({ root, win, doc, under, findBack: () => (p.hasBack ? p.back : null) });
  const el = { nodeType: 1, scrollLeft: 0, parentElement: null, closest: () => null };
  let t = 0;
  const ev = (x, y, extra = {}) => ({ touches: [{ clientX: x, clientY: y }], changedTouches: [{ clientX: x, clientY: y }], timeStamp: (t += 16), target: el, cancelable: true, preventDefault() {}, ...extra });
  p.start = (x = 8, y = 300) => { p.x0 = x; dl.fire('touchstart', ev(x, y)); };
  p.move = (x, y = 300, extra) => dl.fire('touchmove', ev(x, y, extra));
  p.end = (x, y = 300) => dl.fire('touchend', { ...ev(x, y), touches: [] });
  p.flush = () => { while (timers.length) timers.shift()(); };
  return p;
}
const drag = (p, to, steps = 10, from = 8) => { p.start(from); for (let i = 1; i <= steps; i++) p.move(from + ((to - from) * i) / steps); };

test('a full swipe presses Back once and leaves the new page in place', () => {
  const p = page();
  drag(p, 300);
  assert.match(p.root.style.transform, /300px|292px/);
  p.end(300);
  p.flush();
  assert.equal(p.clicks, 1);
  assert.equal(p.root.style.transform, '');
  assert.equal(p.classes.has('is-edge-swiping'), false);
});

test('a short swipe slides back and presses nothing', () => {
  const p = page();
  drag(p, 100);
  for (let i = 0; i < 8; i++) p.move(100); // held there, no flick
  p.end(100);
  p.flush();
  assert.equal(p.clicks, 0);
  assert.equal(p.root.style.transform, '');
});

test('a route change mid-swipe puts the page back, and the release presses nothing', () => {
  const p = page();
  drag(p, 200);
  p.win.location.hash = '#/machine/x';
  p.swipe.sync();
  p.end(300);
  p.flush();
  assert.equal(p.clicks, 0);
  assert.equal(p.root.style.transform, '');
});

test('a page that loses its Back mid-swipe is put back', () => {
  const p = page();
  drag(p, 200);
  p.hasBack = false;
  p.swipe.sync();
  p.flush();
  assert.equal(p.root.style.transform, '');
  assert.equal(p.classes.has('is-edge-swiping'), false);
});

test('a sideways lock on a move the system already scrolls is dropped', () => {
  const p = page();
  p.start();
  p.move(30, 302, { cancelable: false });
  p.move(200, 302);
  p.end(200);
  p.flush();
  assert.equal(p.clicks, 0);
  assert.equal(p.root.style.transform ?? '', '');
});

test('Back with nowhere to go slides the page back at once', () => {
  const p = page();
  p.target = null;
  drag(p, 300);
  p.end(300);
  assert.equal(p.clicks, 1);
  p.flush();
  assert.equal(p.root.style.transform, '');
});

test('a route change while the page slides off is left alone: Back is not pressed', () => {
  const p = page({ reduced: false });
  drag(p, 300);
  p.end(300);
  p.win.location.hash = '#/machine/x'; // e.g. a link from Siri
  p.flush();
  assert.equal(p.clicks, 0);
  assert.equal(p.root.style.transform, '');
});

test('Reduce Motion: the page never slides off, so nothing is blank while Back loads', () => {
  const p = page({ reduced: true });
  p.target = '#/setup';
  const seen = [];
  const click = p.back.click;
  p.back.click = () => { seen.push(p.root.style.transform); click(); };
  drag(p, 300);
  p.end(300);
  assert.deepEqual(seen, ['']);
});

test('spec 40: a swipe from the middle of the page goes back too', () => {
  const p = page();
  drag(p, 380, 10, 180);
  p.end(380);
  p.flush();
  assert.equal(p.clicks, 1);
  assert.equal(p.root.style.transform, '');
});

test('spec 40: a steep drag from the middle scrolls and never moves the page', () => {
  const p = page();
  p.start(180, 300);
  p.move(186, 306);
  p.move(200, 330);
  p.end(200, 330);
  p.flush();
  assert.equal(p.clicks, 0);
  assert.equal(p.root.style.transform ?? '', '');
});

test('spec 40: a control that owns its sideways drag keeps it', () => {
  assert.match(src('assets/js/swipe-back.js'), /\[data-no-swipe-back\]/);
});

// Spec 42: the page Back returns to is drawn under the swiped page.
function underLayer(drawn = true) {
  const cls = new Set();
  const u = { draws: 0, clears: 0, el: { style: {}, classList: { add: (c) => cls.add(c), remove: (c) => cls.delete(c) } }, cls };
  u.draw = () => { u.draws++; return drawn; };
  u.clear = () => { u.clears++; };
  return u;
}

test('spec 42: a swipe draws the page Back returns to under it, which comes forward as the page goes', () => {
  const u = underLayer();
  const p = page({ under: u });
  p.start(8); p.move(20); p.move(200);
  assert.equal(u.draws, 1);
  assert.equal(u.cls.has('is-on'), true);
  // Halfway (192 of 400 px): about half of its 30% head start left.
  const x = Number(/translate3d\((-?\d+)px/.exec(u.el.style.transform)[1]);
  assert.ok(x < 0 && x > -400 * 0.3, x);
  assert.match(u.el.style.filter, /brightness/);
  p.end(380);
  p.flush();
  assert.equal(p.clicks, 1);
  assert.equal(u.cls.has('is-on'), false, 'gone once the new page is in place');
  assert.equal(u.el.style.transform, '');
});

test('spec 42: a swipe let go early takes the page under it away again', () => {
  const u = underLayer();
  const p = page({ under: u });
  p.start(8); p.move(20); p.move(60);
  for (let i = 0; i < 8; i++) p.move(60); // held still: no flick
  p.end(60);
  p.flush();
  assert.equal(p.clicks, 0);
  assert.equal(u.cls.has('is-on'), false);
  assert.equal(u.el.style.transform, '');
  // The next swipe from the same page shows it again (asking the app, which
  // keeps what it drew when nothing changed).
  p.start(8); p.move(20); p.move(200);
  assert.equal(u.cls.has('is-on'), true);
});

test('spec 42: the page under a swipe is drawn ahead, after the page is drawn', () => {
  const u = underLayer();
  const p = page({ under: u });
  p.flush(); // the quiet moment after install (a draw)
  assert.equal(u.draws, 1, 'drawn ahead, before any swipe');
  p.start(8); p.move(20); p.move(200);
  assert.equal(u.draws, 2, 'asked again as the swipe starts, in case anything changed');
  assert.equal(u.cls.has('is-on'), true);
  p.end(380);
  p.flush();
  // Went back: drawn ahead again for the page it landed on.
  assert.equal(u.draws, 3);
});

test('spec 42: with nothing to draw under it (closing the sheet), the layer stays off', () => {
  const u = underLayer(false);
  const p = page({ under: u });
  p.start(8); p.move(20); p.move(200);
  assert.equal(u.cls.has('is-on'), false);
  assert.equal(u.el.style.transform, undefined);
  p.end(380);
  p.flush();
  // Nothing old is left in it either.
  assert.ok(u.clears >= 1);
  assert.equal(u.cls.has('is-on'), false);
});

test('spec 42: a field still being edited is saved before the slide, and the page under is drawn again with it', () => {
  const u = underLayer();
  const p = page({ under: u });
  let blurred = 0;
  p.doc.activeElement = { matches: () => true, blur: () => { blurred++; p.doc.activeElement = null; } };
  p.start(8); p.move(20); p.move(200);
  assert.equal(u.draws, 1);
  p.end(380);
  assert.equal(blurred, 1);
  assert.equal(u.draws, 2, 'drawn again after the save, before the slide');
  p.flush();
  assert.equal(p.clicks, 1);
});

test('spec 42: a focused heading or button (not a field) costs no redraw on release', () => {
  const u = underLayer();
  const p = page({ under: u });
  p.doc.activeElement = { matches: () => false, blur() {} };
  p.start(8); p.move(20); p.move(200);
  p.end(380);
  assert.equal(u.draws, 1);
});

test('spec 42: a page that fails to draw under a swipe never breaks the swipe', () => {
  const u = underLayer();
  u.draw = () => { throw new Error('bad data'); };
  const p = page({ under: u });
  p.start(8); p.move(20); p.move(200);
  assert.equal(u.cls.has('is-on'), false);
  p.end(380);
  p.flush();
  assert.equal(p.clicks, 1);
  assert.equal(p.classes.has('is-edge-swiping'), false);
});
