import { h, toast } from '../util.js';
import * as store from '../store.js';
import * as sync from '../sync.js';
import { sortKey, groupEntries, inStorePlan, ago, storeCount, finishLine } from '../list-logic.js';
import { lastRemoteCheck } from '../presence.js';
import { addBox } from './add-box.js';
import { entryRow, sortControl, groupContext } from './list.js';
import { actionSheet } from './sheet.js';
import { markedEntries, storeFilter, storeChips, filterLabel, elsewhereLine } from './store-marks.js';
import { forStore } from '../stores.js';
import { openItemSheet, removeWithUndo } from './item-sheet.js';
import { storeChip } from './store-picker.js';

/**
 * In-store mode (spec 06, route #/list?shop): the List with everything but
 * checking and adding stripped away, on the dark rubber surface.
 *
 * Spec 24: every group stays open and in place, done or not; the one you're
 * in has the accent outline. The chips show one store's items at a time, or
 * all of them. Each row's ⋯ (or a long press, or a swipe) takes it off the
 * list. Add an item sits at the bottom, in thumb reach.
 */
export function renderInStore(ctx) {
  const sort = sortKey(store.getState().prefs.groupBy);
  const entries = markedEntries(ctx);
  const picked = entries.filter((e) => e.checked).length;
  const filter = storeFilter(entries);
  const view = forStore(entries, filter, { oneBlock: sort === 'store' });
  const shownPicked = view.shown.filter((e) => e.checked).length;
  const blocks = view.blocks.map((b) => ({ ...b, plan: inStorePlan(groupEntries(b.entries, sort, groupContext()), sort) }));
  const current = blocks.find((b) => b.plan.current)?.plan.current ?? null;

  // Spec 19: in a group you're not standing in, the menu offers Move to This Aisle.
  const hold = (g) => (entry) =>
    rowMenu(ctx, entry, sort === 'dept' && current && g.key !== current.key ? current : null);
  const group = (g) =>
    h(
      'section',
      {
        class: `ios-group store-group${g === current ? ' store-group--current' : ''}`,
        'aria-label': g === current ? `${g.label}, the aisle you're in` : g.label,
      },
      h(
        'div',
        { class: 'store-group__head' },
        h('h3', {}, g.label),
        h('span', { class: 'num' }, g.left ? `${g.left} left` : 'Done'),
      ),
      h(
        'ul',
        { class: 'store-group__rows' },
        g.items.map((entry) => entryRow(ctx, entry, { sort, swipe: true, filter, onHold: hold(g) })),
      ),
    );

  return h(
    'div',
    { class: 'store-page' },
    h(
      'header',
      { class: 'store-head' },
      h(
        'button',
        { class: 'cap', type: 'button', 'data-back': 'list', onClick: () => ctx.leaveShopping() },
        'Done',
      ),
      h(
        'div',
        { class: 'store-head__title' },
        h('h2', {}, 'In Store'),
        h('div', { class: 'store-head__store' }, storeChip(ctx)),
        h(
          'div',
          { class: 'store-head__sub num' },
          view.shown.length ? storeCount(view.shown.length - shownPicked, shownPicked) : 'Nothing to get here',
        ),
      ),
      h(
        'button',
        {
          class: 'cap cap--accent',
          type: 'button',
          disabled: picked === 0,
          onClick: () => finish(ctx, entries),
        },
        'Finish',
      ),
    ),

    storeChips(entries, filter),
    entries.length ? sortControl(sort) : null,

    !entries.length ? h('div', { class: 'store-all-done' }, h('p', {}, 'Add something below.')) : null,
    entries.length && !current ? allDone(ctx, entries, view, filter) : null,

    blocks.map((b) => [b.label ? h('h3', { class: 'store-block' }, b.label) : null, b.plan.groups.map(group)]),
    current ? elsewhereLine(view.elsewhere) : null,

    h(
      'div',
      { class: 'store-dock' },
      shoppingToo(),
      addBox(ctx, { id: 'store-add', placement: 'bottom' }),
    ),
  );
}

/** Nothing left here: on to the other stores if they have something, or Finish. */
function allDone(ctx, entries, view, filter) {
  return h(
    'div',
    { class: 'store-all-done' },
    h('h3', {}, filter === 'all' ? 'Everything’s picked up' : `Nothing left for ${filterLabel(filter, entries)}`),
    view.elsewhere
      ? elsewhereLine(view.elsewhere)
      : h('button', { class: 'btn btn--primary', type: 'button', onClick: () => finish(ctx, entries) }, 'Finish'),
  );
}

/**
 * A row's ⋯ or long press: take it off the list, or fix its aisle from the
 * store (spec 19). A move is for good, as the item sheet's Aisle is, with Undo.
 */
function rowMenu(ctx, entry, current) {
  const item = store.itemById(entry.id);
  if (!item) return;
  actionSheet(
    [
      current
        ? {
            label: `Move to This Aisle · ${current.label}`,
            onSelect: () => {
              const before = { dept: item.dept, deptSet: item.deptSet ?? false };
              store.updateItem(item.id, { dept: current.key, deptSet: true });
              toast(`${item.name} is in ${current.label} from now on`, {
                action: 'Undo',
                onAction: () => store.updateItem(item.id, before),
              });
            },
          }
        : null,
      { label: 'Details', onSelect: () => openItemSheet(ctx, item.id, { mode: 'list' }) },
      { label: 'Remove from List', danger: true, onSelect: () => removeWithUndo(item.id) },
    ],
    { label: item.name },
  );
}

/** "Sam is shopping too · Checked Milk · just now", while the other phone is checking things off. */
function shoppingToo() {
  if (!sync.isLive()) return null;
  const last = lastRemoteCheck();
  if (!last) return null;
  return h(
    'div',
    { class: 'too', role: 'status' },
    h('span', { class: 'too__dot', 'aria-hidden': 'true' }),
    h(
      'span',
      { class: 'too__text' },
      h('strong', {}, `${shopperName(last.by)} is shopping too`),
      h('span', {}, `Checked ${last.name} · ${ago(last.at)}`),
    ),
  );
}

/** The other phone's person by name, or "Someone" when unnamed or it's this phone's own person. */
function shopperName(by) {
  return (by && by !== store.me() && store.shownName(by)) || 'Someone';
}

/**
 * Finish (spec 19) asks nothing: it saves the trip (date, store, what was
 * checked), leaves the store, and says plainly what happened, with Undo.
 */
function finish(ctx, entries) {
  const at = new Map(entries.map((e) => [e.id, e.at]));
  const trip = store.finishTrip(new Date(), (e) => at.get(e.id));
  ctx.leaveShopping();
  if (!trip) return;
  toast(finishLine(trip.items.length, entries.length), {
    action: 'Undo',
    onAction: () => store.undoFinish(trip.id),
  });
}
