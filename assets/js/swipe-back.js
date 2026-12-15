// Swipe right to go back on iPhone (Cartload spec 06), ported from Pinload
// (mpityo/gym-pal, assets/js/swipe-back.js, its specs 36, 40 and 42).
//
// The page follows your finger. Let go past about 40% of the screen, or
// flick, and it slides away and the page's own Back (or Done) runs, so a
// swipe always goes exactly where that button goes. Let go early and it
// slides back. Only pages with a back control marked `data-back` take part:
// in-store mode and Settings. The tabs do not. The swipe can start anywhere
// on the page; one from the left edge locks a little more readily.
//
// On for the iPhone Home Screen app only. Android has its own back gesture on
// the same edge, and in a Safari tab Safari's own swipe does this.

/** How far behind the page under a swipe starts (share of the width), and how much dimmer (spec 42). */
export const PARALLAX = 0.3;
export const DIM = 0.12;

/**
 * The left-edge strip, in CSS pixels. A swipe may start anywhere (spec 40),
 * but one that starts here locks a little more readily, as it can only mean Back.
 */
export const EDGE = 24;
/**
 * How far a finger moves before we decide it is a swipe or a scroll: under
 * the ~10 points at which the page's own scrolling starts, so the swipe is
 * decided (and its moves held) first.
 */
export const SLOP = 6;

/**
 * 'x' once the finger is going right, 'y' once it is a scroll, else null.
 * From the edge: early (under 10 points) only a clearly sideways drag locks;
 * after that, whichever way leans more. From anywhere else (`strict`), only
 * a clearly sideways drag (under about 27°) is a swipe; anything steeper is
 * a scroll, so scrolling a page never turns into Back.
 */
export function axisLock(dx, dy, slop = SLOP, strict = false) {
  const ady = Math.abs(dy);
  if (strict) {
    if (dx >= slop && dx > 2 * ady) return 'x';
    if (dx <= -slop) return 'y'; // going left: never Back, let the page have it
    if (ady >= slop || (dx >= slop && 2 * ady >= dx)) return 'y';
    return null;
  }
  if (ady >= slop && ady >= dx) return 'y'; // a 45° tie is a scroll
  if (dx >= slop && dx > 2 * ady) return 'x';
  if (dx >= 10 && dx > ady) return 'x';
  return null;
}

/**
 * On release: go back, or slide the page back into place?
 * dx: pixels dragged right; vx: px/ms at release (+ is rightward); width: page width.
 */
export function shouldFinish({ dx, vx, width }) {
  if (!(dx > 0)) return false;
  if (vx < -0.1) return false; // heading back left when let go: cancel, as iOS does
  if (vx > 0.3 && dx > 30) return true; // a flick
  return dx > width * 0.4;
}

// A gap this long (ms) between the last move and the lift is a stop, not a flick.
const PAUSE = 60;

/**
 * Velocity (px/ms) at the lift (`now`), over about the last 100 ms of [x, t]
 * move samples, anchored on the sample before when only one falls in it, so
 * slow frames still measure. A finger that stopped before lifting has none.
 */
export function velocity(samples, now = samples.at(-1)?.[1]) {
  const last = samples.at(-1);
  // Stopped before letting go: no flick.
  if (!last || now - last[1] > PAUSE) return 0;
  let i = samples.findIndex((s) => now - s[1] <= 100);
  // One sample in the window: measure from the one before.
  if (i === samples.length - 1 && i > 0) i -= 1;
  const first = samples[i];
  const dt = last[1] - first[1];
  return dt > 0 ? (last[0] - first[0]) / dt : 0;
}

const FIELD = 'input, textarea, select, [contenteditable=""], [contenteditable="true"]';
/** Mark any future sideways control (a slider, a swipe-to-delete row) with this so it keeps its drag. */
const OWN_DRAG = '[data-no-swipe-back]';
/** The tab bar and in-store mode's dock stay put, so a swipe can't start on them. */
const FIXED = '.tabbar, .store-dock, #save-banner, dialog';
/** How long to wait for Back to change the page before putting the old one back. */
const SETTLE_MS = 2000;

/** A sideways scroller under the finger (a row that scrolls left and right): the drag is its own. */
function inScrolledRow(el, win, root) {
  // Up to the page container, not including it (the Settings card itself
  // scrolls). Only a row that can still scroll back to its start: a drag to
  // the right scrolls it. At its start it can't move that way, so the swipe
  // goes back, as in iOS.
  for (let n = el; n && n !== root && n.nodeType === 1; n = n.parentElement) {
    if (n.scrollLeft > 0) return true;
  }
  return false;
}

/**
 * Listen for edge swipes anywhere on the page (a short page leaves empty
 * space below `root`), and slide `root`, the page container.
 *   findBack():  the visible page's back control, or null
 * Install it only where it should be on: the listeners are on the document.
 */
export function installEdgeSwipe({ root, findBack = () => root.querySelector('[data-back]'), under = null, win = globalThis.window, doc = globalThis.document }) {
  // The gesture under way, and whether the last one is still sliding to rest
  // (no new swipe starts until it has, so two can't act on one page).
  let s = null;
  let busy = false;
  const reduced = () => !!win.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  // Spec 42: the page Back returns to, drawn under the one being swiped (as
  // in iOS), so what shows is where the swipe lands, never what's behind it.
  // `under`: { el, draw() → true once drawn, clear() }.
  let underOn = false;
  // Drawn ahead, in a quiet moment after each draw of a page with Back, so a
  // swipe never waits on drawing a whole page. (Hidden until a swipe.)
  let prepared = false;
  let preparedFor = null;
  // A redraw came while a swipe was under way: draw it again once it's over.
  let stale = false;
  // The page's width, read once a swipe starts (not on every move).
  let underW = 0;
  let prepToken = 0;
  const drawUnder = () => {
    stale = false;
    // A page that fails to draw is nothing to show, never a broken swipe.
    try {
      prepared = !!under.draw();
    } catch {
      prepared = false;
    }
    preparedFor = win.location?.hash;
    // Nothing to draw for this page: nothing old left in the layer either.
    if (!prepared) under.clear?.();
  };
  const prepare = () => {
    const token = ++prepToken;
    const later = () => {
      if (win.requestIdleCallback) win.requestIdleCallback(run, { timeout: 500 });
      else win.setTimeout(run, 60);
    };
    const run = () => {
      if (token !== prepToken) return;
      // A finger down or a slide under way: try again once it's over.
      if (s || underOn || busy) return later();
      drawUnder();
    };
    later();
  };
  // (What's drawn stays: drawing again keeps it when nothing it shows changed.)
  const unprepare = () => {
    prepToken++;
    prepared = false;
  };
  const placeUnder = (x, animate) => {
    if (!underOn) return;
    const w = underW || 1;
    const p = Math.min(1, Math.max(0, x / w));
    under.el.style.transition = animate && !reduced() ? 'transform 0.25s cubic-bezier(0.2, 0.8, 0.2, 1), filter 0.25s cubic-bezier(0.2, 0.8, 0.2, 1)' : 'none';
    // A little behind and a little dimmer, coming forward as the page goes.
    under.el.style.transform = p < 1 ? `translate3d(${Math.round(-(1 - p) * w * PARALLAX)}px, 0, 0)` : '';
    under.el.style.filter = p < 1 ? `brightness(${1 - (1 - p) * DIM})` : '';
  };
  const showUnder = () => {
    if (!under) return;
    // Drawn again as it starts: the app keeps what it drew ahead when nothing
    // has changed since, so this costs nothing then, and never shows old values.
    prepToken++;
    drawUnder();
    underOn = prepared;
    if (!underOn) return;
    // (The page's own width: on a wide screen it is narrower than the window.)
    underW = root.getBoundingClientRect?.().width || win.innerWidth || 1;
    under.el.classList.add('is-on');
    placeUnder(0, false);
  };
  const hideUnder = () => {
    if (!underOn) return;
    underOn = false;
    under.el.classList.remove('is-on');
    under.el.style.transition = '';
    under.el.style.transform = '';
    under.el.style.filter = '';
    // (Its page stays drawn, hidden, for the next swipe from this page; the
    // next draw of a page draws it again.)
  };
  const place = (x, animate) => {
    root.style.transition = animate && !reduced() ? 'transform 0.25s cubic-bezier(0.2, 0.8, 0.2, 1)' : 'none';
    root.style.transform = x ? `translate3d(${x}px, 0, 0)` : '';
    placeUnder(x, animate);
  };
  const clear = () => {
    hideUnder();
    // Went back: what was drawn ahead is for the page it left. Draw for this
    // one. (Or the page was redrawn meanwhile: draw it again.)
    if (under && (stale || preparedFor !== win.location?.hash)) {
      unprepare();
      if (findBack()) prepare();
      else under.clear?.();
    }
    // The sheet is sliding away (Done, spec 41): that slide owns the transform.
    if (root.dataset?.closing !== 'true') {
      root.style.transition = '';
      root.style.transform = '';
    }
    if (root.dataset) delete root.dataset.swiped;
    doc.body.classList.remove('is-edge-swiping');
    busy = false;
  };
  // Run `fn` when the slide ends (or straight away when there is no animation).
  const after = (fn) => {
    if (reduced()) return fn();
    let done = false;
    const once = (e) => {
      // A transition inside the page bubbles up here too: wait for the page's own.
      if (done || (e && e.target !== root)) return;
      done = true;
      root.removeEventListener('transitionend', once);
      fn();
    };
    root.addEventListener('transitionend', once);
    win.setTimeout(() => once(), 320);
  };

  // Slide back into place. `s` is already the gesture being dropped.
  const snapBack = () => {
    busy = true;
    place(0, true);
    after(clear);
  };
  const drop = () => {
    s = null;
  };
  const cancel = () => {
    const moved = s?.lock === 'x';
    drop();
    if (moved) snapBack();
  };

  const finish = (width) => {
    busy = true;
    // A field being edited saves on change, which a tap on Back fires by
    // taking focus; a swipe doesn't, so let go of it first. Before the slide:
    // the save may change what the page under shows (Profile's weight on the
    // Settings list), so that is drawn again, and nothing changes on landing.
    // Where the swipe started: if a field's save navigates, it isn't this
    // page's Back any more, and the slide ends without pressing one.
    const from = win.location?.hash;
    const focused = !!doc.activeElement?.matches?.(FIELD);
    doc.activeElement?.blur?.();
    if (focused && underOn) {
      drawUnder();
      if (!prepared) hideUnder();
    }
    // Reduce Motion: no slide; the page stays until the one behind is drawn.
    place(reduced() ? 0 : width, true);
    after(() => {
      // Something else navigated while it slid: that page stays, untouched.
      if (win.location?.hash !== from) return clear();
      // The old page is off screen. The route changes and the new page is
      // drawn in place (app.js redraws on hashchange before this listener
      // runs), then the slide is cleared. If nothing navigates, put it back.
      // A route change ends it at once, even mid slide-back.
      let settled = false;
      let stayed = false;
      const end = () => {
        if (settled) return;
        settled = true;
        win.removeEventListener('hashchange', end);
        win.removeEventListener('cartload-back-stay', stay);
        clear();
      };
      // Back had nowhere to go: slide the page back in rather than wait.
      const stay = () => {
        if (settled || stayed) return;
        stayed = true;
        win.removeEventListener('cartload-back-stay', stay);
        place(0, true);
        after(end);
      };
      win.addEventListener('hashchange', end);
      win.addEventListener('cartload-back-stay', stay);
      // Backstop only: a Back with nowhere to go says so at once, and a
      // route change that comes late still ends the slide-back at once.
      win.setTimeout(stay, SETTLE_MS);
      // Looked up now, not at touchstart: the page may have been redrawn mid-swipe.
      const back = findBack();
      // Tells the Settings sheet (spec 41) its Done came from a finished swipe.
      if (root.dataset) root.dataset.swiped = 'true';
      if (back && !back.disabled) back.click();
      else stay();
    });
  };

  doc.addEventListener('touchstart', (e) => {
    // A second finger ends a swipe under way, and puts the page back.
    if (s) return cancel();
    if (busy || !listening || e.touches.length !== 1) return;
    // Not while a sheet is being pulled down or is closing (spec 41).
    if (doc.body.classList.contains('is-sheet-pulling') || doc.body.classList.contains('is-sheet-closing') || root.dataset?.closing === 'true') return;
    const t = e.touches[0];
    if (doc.querySelector('dialog[open]')) return;
    const el = e.target;
    // On the Settings sheet, only on the card (not the black strip above it).
    // Elsewhere a short page leaves the touch on the body: that swipes too.
    if (doc.body.classList.contains('is-sheet') && root.contains && !root.contains(el)) return;
    // A tap on Back itself (it sits in the edge zone) stays a tap.
    if (el?.closest?.(FIELD) || el?.closest?.(OWN_DRAG) || el?.closest?.(FIXED) || el?.closest?.('[data-back]') || inScrolledRow(el, win, root)) return;
    const back = findBack();
    if (!back || back.disabled) return;
    // A field saved only by its own button (the Coach key) holds the sheet
    // open, against a swipe that would press its Done as against a pull.
    if (back.textContent?.trim() === 'Done' && [...(root.querySelectorAll?.('[data-keep-open]') ?? [])].some((f) => f.value)) return;
    s = { target: el, x0: t.clientX, y0: t.clientY, edge: t.clientX <= EDGE, hash: win.location?.hash, lock: null, samples: [[t.clientX, e.timeStamp]] };
  }, { passive: true });

  // The touchmove listener must be there, and not passive, before a touch
  // starts: WebKit decides then whether that touch's moves can be cancelled.
  // It is only there while the page has a Back, so scrolling on the tabs and
  // the workout screen never waits on it. Call sync() after each render.
  let listening = false;
  const sync = () => {
    // Something else changed the page mid-swipe, or took its Back away: put
    // it back, so the swipe never presses another page's Back.
    const on = !!findBack();
    // (Or took the touched element away: its moves now go to the removed node.)
    if (s && (!on || win.location?.hash !== s.hash || s.target?.isConnected === false)) cancel();
    // The page drawn under a swipe is for this page: draw it again, ahead.
    if (under && !underOn && !busy) {
      unprepare();
      if (on) prepare();
      else under.clear?.();
    } else if (under) {
      // A redraw mid-swipe (not the swipe's own landing): the page under it
      // may show something new too, so draw it again now, not after.
      if (underOn && !busy && preparedFor === win.location?.hash) {
        drawUnder();
        if (!prepared) hideUnder();
      } else stale = true;
    }
    if (on === listening) return;
    listening = on;
    const m = on ? 'addEventListener' : 'removeEventListener';
    doc[m]('touchmove', onMove, { passive: false });
    doc[m]('touchend', onEnd);
    doc[m]('touchcancel', cancel);
  };
  sync();

  function onMove(e) {
    if (!s) return;
    if (e.touches.length !== 1) return cancel();
    const t = e.touches[0];
    const dx = t.clientX - s.x0;
    const dy = t.clientY - s.y0;
    if (!s.lock) {
      s.lock = axisLock(dx, dy, SLOP, !s.edge);
      // A scroll: let it be. So is a sideways lock that comes after the
      // system has taken the touch for a scroll (its moves can't be held).
      if (s.lock === 'y' || (s.lock === 'x' && !e.cancelable)) {
        drop();
        return;
      }
      // Not decided yet: nothing is held, so a drag that turns out to be
      // a scroll scrolls.
      if (!s.lock) return;
      doc.body.classList.add('is-edge-swiping');
      showUnder();
      // The sheet's opening slide (spec 41) would hold the card still.
      root.classList?.remove('sheet-enter');
    }
    // Ours now: stop the page scrolling under the finger.
    if (e.cancelable) e.preventDefault();
    s.samples.push([t.clientX, e.timeStamp]);
    if (s.samples.length > 12) s.samples.shift();
    place(Math.max(0, dx), false);
  }

  function onEnd(e) {
    if (!s) return;
    if (s.lock !== 'x') {
      drop();
      return;
    }
    const t = e.changedTouches[0];
    const dx = (t?.clientX ?? s.samples.at(-1)[0]) - s.x0;
    const width = win.innerWidth || root.getBoundingClientRect().width;
    const go = shouldFinish({ dx, vx: velocity(s.samples, e.timeStamp), width });
    drop();
    if (go) finish(width);
    else snapBack();
  }

  return { sync };
}

/**
 * The web app opened from an iPhone's Home Screen, where Safari's own swipe
 * isn't there. (navigator.standalone is Apple's: an installed web app on
 * Android has the system's back gesture on the same edge, so it stays off.)
 */
export function standalone(win = globalThis.window) {
  return win?.navigator?.standalone === true;
}
