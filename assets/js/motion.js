/**
 * Motion (spec 20): one job, showing where a thing went. Short, only on state
 * changes, and none at all when the phone asks for reduced motion.
 */

export const HOLD_MS = 520; // the tick holds: the window to catch a mis-tap
export const SLIDE_MS = 250; // rows slide to their new places
export const ARRIVE_MS = 1000; // a row the other phone added fades from pale accent

export function reducedMotion(win = globalThis) {
  return !!win.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
}

/** Where each list row is now, by item id: the "First" of FLIP. */
export function rowPositions(root = globalThis.document) {
  const out = new Map();
  for (const el of root?.querySelectorAll?.('.lrow[data-id]') ?? []) {
    out.set(el.dataset.id, el.getBoundingClientRect().top);
  }
  return out;
}

/**
 * How far each row moved between two sets of positions: the "Invert".
 * Rows that are new or gone aren't moved; a few pixels isn't a move.
 */
export function moves(before, after) {
  const out = [];
  for (const [id, top] of after) {
    const was = before.get(id);
    if (was == null) continue;
    const dy = was - top;
    if (Math.abs(dy) >= 1) out.push({ id, dy });
  }
  return out;
}

/** Slide rows from where they were to where the new draw put them: the "Play". */
export function flip(before, root = globalThis.document) {
  if (!before?.size || reducedMotion()) return;
  const els = new Map([...(root?.querySelectorAll?.('.lrow[data-id]') ?? [])].map((el) => [el.dataset.id, el]));
  const after = new Map([...els].map(([id, el]) => [id, el.getBoundingClientRect().top]));
  for (const { id, dy } of moves(before, after)) {
    els.get(id)?.animate?.([{ transform: `translateY(${dy}px)` }, { transform: 'none' }], {
      duration: SLIDE_MS,
      easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)',
    });
  }
}

/** Same-document View Transitions where the phone has them; otherwise just switch. */
export function withTransition(draw, doc = globalThis.document) {
  if (!doc?.startViewTransition || reducedMotion()) return draw();
  doc.startViewTransition(draw);
}
