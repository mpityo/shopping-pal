import { h, toast } from '../util.js';
import * as store from '../store.js';
import * as sync from '../sync.js';
import { sortKey, groupEntries, inStorePlan, ago, storeCount, finishLine } from '../list-logic.js';
import { lastRemoteCheck } from '../presence.js';
import { addBox } from './add-box.js';
import { entryRow, sortControl, groupContext } from './list.js';
import { actionSheet } from './sheet.js';
import { dealsByItem, dealsHere, dealHere } from './deal-info.js';
import { openItemSheet } from './item-sheet.js';
import { storeChip } from './store-picker.js';

/**
 * In-store mode (spec 06, route #/list?shop): the List with everything but
 * checking and adding stripped away, on the dark rubber surface.
 *
 * The group you're in is the first one with something left, open with an
 * accent outline. The others are under Still to Get, each tap to open, and
 * finished ones fold into a line. Add an item sits at the bottom, in thumb
 * reach.
 */

/** Groups opened by hand (Still to Get, or a finished one reopened), by key. */
const opened = new Set();
let openedSort = null;

export function renderInStore(ctx) {
  const prefs = store.getState().prefs;
  const sort = sortKey(prefs.groupBy);
  if (openedSort !== sort) {
    opened.clear();
    openedSort = sort;
  }
  const entries = store.listEntries();
  const deals = dealsByItem(ctx.deals);
  const picked = entries.filter((e) => e.checked).length;
  const plan = inStorePlan(groupEntries(entries, sort, groupContext()), sort);

  // Deals count only at the store they're for (spec 19).
  const here = dealsHere(ctx);
  const dealFor = (id) => {
    const d = deals.get(id);
    return dealHere(d, ctx.deals) ? d : null;
  };
  // Spec 19: in a group you're not standing in, a long press offers Move to This Aisle.
  const hold = (g) =>
    sort === 'dept' && plan.current && g !== plan.current ? (entry) => moveHere(ctx, entry, plan.current) : null;
  const rows = (g) =>
    g.items.map((entry) =>
      entryRow(ctx, entry, { deal: dealFor(entry.id), sort, dealsHere: here, onHold: hold(g) }),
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
        h('div', { class: 'store-head__sub num' }, entries.length ? storeCount(entries.length - picked, picked) : 'Nothing on the list'),
      ),
      h(
        'button',
        {
          class: 'cap cap--accent',
          type: 'button',
          disabled: picked === 0,
          onClick: () => finish(ctx, picked, entries.length),
        },
        'Finish',
      ),
    ),

    entries.length ? sortControl(sort) : null,

    plan.current
      ? h(
          'section',
          { class: 'ios-group store-current', 'aria-label': `${plan.current.label}, the aisle you're in` },
          h(
            'div',
            { class: 'store-current__head' },
            h('h3', {}, plan.current.label),
            h('span', { class: 'num' }, `${plan.current.left} left`),
          ),
          h('ul', { class: 'store-current__rows' }, rows(plan.current)),
        )
      : entries.length
        ? h(
            'div',
            { class: 'store-all-done' },
            h('h3', {}, 'Everything’s picked up'),
            h(
              'button',
              { class: 'btn btn--primary', type: 'button', onClick: () => finish(ctx, picked, entries.length) },
              'Finish',
            ),
          )
        : h('div', { class: 'store-all-done' }, h('p', {}, 'Add something below.')),

    plan.rest.length
      ? [
          h('h3', { class: 'ios-head' }, 'Still to Get'),
          h(
            'ul',
            { class: 'ios-group store-rest' },
            plan.rest.map((g) => groupToggle(ctx, g, `${g.left} left`, rows)),
          ),
        ]
      : null,

    plan.done.length
      ? h(
          'ul',
          { class: 'store-done' },
          plan.done.map((g) =>
            opened.has(g.key)
              ? h('li', { class: 'ios-group store-done__open' }, groupToggle(ctx, g, `${g.picked} picked up`, rows))
              : h(
                  'li',
                  {},
                  h(
                    'button',
                    { class: 'store-done__line', type: 'button', onClick: () => toggle(ctx, g.key) },
                    `${g.label} done · ${g.picked} picked up`,
                  ),
                ),
          ),
        )
      : null,

    h(
      'div',
      { class: 'store-dock' },
      shoppingToo(),
      addBox(ctx, { id: 'store-add', placement: 'bottom' }),
    ),
  );
}

/**
 * Fix an aisle from the store (spec 19): the item moves to the department
 * you're standing in, for good, as the item sheet's Aisle does. Undo puts it back.
 */
function moveHere(ctx, entry, current) {
  const item = store.itemById(entry.id);
  if (!item) return;
  actionSheet(
    [
      {
        label: `Move to This Aisle · ${current.label}`,
        onSelect: () => {
          const before = { dept: item.dept, deptSet: item.deptSet ?? false };
          store.updateItem(item.id, { dept: current.key, deptSet: true });
          toast(`${item.name} is in ${current.label} from now on`, {
            action: 'Undo',
            onAction: () => store.updateItem(item.id, before),
          });
        },
      },
      { label: 'Details', onSelect: () => openItemSheet(ctx, item.id, { mode: 'list' }) },
    ],
    { label: item.name },
  );
}

function toggle(ctx, key) {
  if (opened.has(key)) opened.delete(key);
  else opened.add(key);
  ctx.rerender({ focus: null });
}

function groupToggle(ctx, g, note, rows) {
  const isOpen = opened.has(g.key);
  return h(
    'li',
    { class: `store-group${isOpen ? ' is-open' : ''}` },
    h(
      'button',
      {
        class: 'ios-row ios-row--button store-group__toggle',
        type: 'button',
        'aria-expanded': String(isOpen),
        onClick: () => toggle(ctx, g.key),
      },
      h('span', { class: 'ios-row__label' }, g.label),
      h('span', { class: 'ios-row__value num' }, note),
      h('span', { class: 'chev', 'aria-hidden': 'true' }, isOpen ? '⌄' : '›'),
    ),
    isOpen ? h('ul', { class: 'store-group__rows' }, rows(g)) : null,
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
function finish(ctx, picked, total) {
  const trip = store.finishTrip();
  ctx.leaveShopping();
  if (!trip) return;
  toast(finishLine(picked, total), {
    action: 'Undo',
    onAction: () => store.undoFinish(trip.id),
  });
}
