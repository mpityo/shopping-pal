/**
 * Swipe a List row left to remove it (spec 06), as in Mail. Drag past about
 * half the row, or flick, and it goes; a shorter drag leaves the Remove
 * button showing; anything mostly up and down is a scroll and is left alone.
 * Marked `data-no-swipe-back` so the iPhone back swipe never takes it.
 *
 * `decide` is DOM-free so it can be tested.
 */

const REVEAL = 88;

/** On release: 'remove', 'reveal' or 'close'. dx is negative to the left; vx px/ms. */
export function decide({ dx, vx = 0, width, wasOpen = false }) {
  const left = -dx + (wasOpen ? REVEAL : 0);
  if (left > width * 0.5) return 'remove';
  if (vx < -0.6 && left > 40) return 'remove';
  if (vx > 0.3) return 'close';
  if (left > REVEAL * 0.6) return 'reveal';
  return 'close';
}

let openRow = null;

/** Wire one row. `slide` moves; `onRemove` runs when it's swiped away or Remove is tapped. */
export function attachRowSwipe(row, slide, onRemove) {
  row.dataset.noSwipeBack = '';
  let s = null;
  let open = false;
  let suppressClick = false;

  let hideTimer = 0;
  // Remove sits behind the row only while the row is moved, so its red never
  // shows at a group's rounded corners when the row is at rest.
  const place = (x, animate) => {
    slide.style.transition = animate ? 'transform 0.22s cubic-bezier(0.2, 0.8, 0.2, 1)' : 'none';
    slide.style.transform = x ? `translate3d(${x}px, 0, 0)` : '';
    clearTimeout(hideTimer);
    if (x) row.classList.add('is-moved');
    else if (animate) hideTimer = setTimeout(() => row.classList.remove('is-moved'), 240);
    else row.classList.remove('is-moved');
  };
  const setOpen = (value) => {
    open = value;
    row.classList.toggle('is-open', value);
    if (value) {
      if (openRow && openRow !== close) openRow();
      openRow = close;
    } else if (openRow === close) {
      openRow = null;
    }
  };
  function close() {
    place(0, true);
    setOpen(false);
  }

  slide.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' || !e.isPrimary) return;
    if (openRow && openRow !== close) openRow();
    s = { x0: e.clientX, y0: e.clientY, lock: null, id: e.pointerId, samples: [[e.clientX, e.timeStamp]] };
  });
  slide.addEventListener('pointermove', (e) => {
    if (!s || e.pointerId !== s.id) return;
    const dx = e.clientX - s.x0;
    const dy = e.clientY - s.y0;
    if (!s.lock) {
      if (Math.abs(dy) > 8 && Math.abs(dy) >= Math.abs(dx)) {
        s = null;
        return;
      }
      if (Math.abs(dx) > 8 && Math.abs(dx) > 1.5 * Math.abs(dy)) {
        s.lock = 'x';
        slide.setPointerCapture?.(e.pointerId);
        row.classList.add('is-swiping');
      } else return;
    }
    s.samples.push([e.clientX, e.timeStamp]);
    if (s.samples.length > 8) s.samples.shift();
    const base = open ? -REVEAL : 0;
    place(Math.min(0, base + dx), false);
  });
  const end = (e) => {
    if (!s || e.pointerId !== s.id) return;
    const lockX = s.lock === 'x';
    const dx = e.clientX - s.x0;
    const [x0, t0] = s.samples[0];
    const dt = e.timeStamp - t0;
    const vx = dt > 0 ? (e.clientX - x0) / dt : 0;
    s = null;
    row.classList.remove('is-swiping');
    if (!lockX) return;
    suppressClick = true;
    setTimeout(() => (suppressClick = false), 50);
    const width = row.getBoundingClientRect().width || 360;
    const what = decide({ dx, vx, width, wasOpen: open });
    if (what === 'remove') {
      place(-width, true);
      setTimeout(onRemove, 180);
    } else if (what === 'reveal') {
      place(-REVEAL, true);
      setOpen(true);
    } else {
      close();
    }
  };
  slide.addEventListener('pointerup', end);
  slide.addEventListener('pointercancel', (e) => {
    if (!s || e.pointerId !== s.id) return;
    s = null;
    row.classList.remove('is-swiping');
    close();
  });
  // A drag is not a tap on the row, and a tap on an open row just closes it.
  slide.addEventListener(
    'click',
    (e) => {
      if (suppressClick || open) {
        e.preventDefault();
        e.stopPropagation();
        if (open && !suppressClick) close();
      }
    },
    true,
  );
}
