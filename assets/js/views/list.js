import { h, toast } from '../util.js';
import { pageHead } from './frame.js';
import * as store from '../store.js';
import * as sync from '../sync.js';
import { SECTIONS } from '../data/catalog.js';
import {
  SORTS,
  sortKey,
  groupEntries,
  shoppingOrder,
  listSummary,
  plural,
  adKey,
  leftLabel,
  endsOn,
  headingOutLine,
} from '../list-logic.js';
import { addBox } from './add-box.js';
import { openItemSheet, removeWithUndo } from './item-sheet.js';
import { actionSheet, confirmSheet } from './sheet.js';
import { dealsByItem, dealTag, dealStore, dealsHere, dealHere } from './deal-info.js';
import { attachRowSwipe } from '../row-swipe.js';
import { storeChip } from './store-picker.js';

/**
 * The List (spec 06): the add box first, a card to start shopping, one row
 * for this week's deals, Sort, then the list in inset groups. Everything else
 * an item can have (quantity, who it's for, a note, its aisle) is on its sheet.
 */
export function renderList(ctx) {
  const state = store.getState();
  const prefs = state.prefs;
  const entries = store.listEntries();
  const allDeals = dealsByItem(ctx.deals);
  // Spec 19: a deal is only claimed on the List when this phone shops that store.
  const here = dealsHere(ctx);
  const deals = new Map([...allDeals].filter(([, d]) => dealHere(d, ctx.deals)));
  const dealIds = new Set([...deals.keys()]);
  const sort = sortKey(prefs.groupBy);

  const visible = prefs.hideChecked ? entries.filter((e) => !e.checked) : entries;
  const groups = groupEntries(visible, sort, groupContext());

  return h(
    'div',
    { class: 'list-page' },
    pageHead(ctx, 'List', '', { actions: [moreButton(ctx, entries)] }),
    addBox(ctx, { id: 'quick-add', placement: 'top' }),
    headingOut(),
    whoCard(ctx),
    shopCard(ctx, entries, dealIds, here ? dealStore(ctx.deals) : null, here),
    dealsRow(ctx, entries, allDeals),
    entries.length ? sortControl(sort) : null,
    entries.length && !groups.length
      ? h(
          'div',
          { class: 'quiet-empty' },
          h('p', {}, 'Everything here is picked up.'),
          h(
            'button',
            { class: 'btn btn--sm', type: 'button', onClick: () => store.setPref('hideChecked', false) },
            'Show Picked Up',
          ),
        )
      : null,
    groups.map((g) =>
      h(
        'section',
        { class: 'lgroup' },
        h(
          'h3',
          { class: 'lgroup__head' },
          h('span', {}, g.label),
          h(
            'span',
            { class: `lgroup__count num${g.left ? '' : ' is-done'}`, 'aria-label': g.left ? `${g.left} left` : 'All picked up' },
            leftLabel(g),
          ),
        ),
        h(
          'ul',
          { class: 'ios-group lgroup__rows' },
          shoppingOrder(g.items).map((entry) =>
            entryRow(ctx, entry, { deal: deals.get(entry.id), sort, swipe: true, dealsHere: here }),
          ),
        ),
      ),
    ),
  );
}

export function groupContext() {
  return { departments: store.departments(), sections: SECTIONS, people: store.people() };
}

// ── The card that starts a shop ──────────────────────────────────────────

function shopCard(ctx, entries, dealIds, dealsAt, here = true) {
  const s = listSummary(entries, dealIds);
  // "BOGO" in a note only counts at the store the deals are for, like the feed's.
  if (!here) s.onDeal = entries.filter((e) => dealIds.has(e.id)).length;
  if (!s.count) {
    return h('div', { class: 'shop-card shop-card--empty' }, h('div', { class: 'shop-card__title' }, 'Nothing on the list'));
  }
  // The store is a small chip (spec 10): tap it to shop another store's aisle order.
  const rest = [s.onDeal ? `${s.onDeal} on BOGO${dealsAt ? ` at ${dealsAt}` : ''}` : null, s.picked ? `${s.picked} picked up` : null]
    .filter(Boolean)
    .join(' · ');
  const sub = [storeChip(ctx), rest ? h('span', {}, ` · ${rest}`) : null];
  // Counts are what's left to get (spec 09); picked-up things are in the line below.
  const title = !s.left
    ? [h('span', { class: 'shop-card__all' }, 'All picked up')]
    : [
        h('span', { class: 'num shop-card__num' }, String(s.left)),
        ` ${s.picked ? 'left' : s.left === 1 ? 'item' : 'items'} · ${plural(s.aislesLeft, 'aisle')}`,
      ];
  return h(
    'div',
    { class: 'shop-card' },
    h(
      'div',
      { class: 'shop-card__text' },
      h('div', { class: 'shop-card__title' }, title),
      h('div', { class: 'shop-card__sub' }, sub),
    ),
    h(
      'button',
      { class: 'btn btn--primary shop-card__go', type: 'button', onClick: () => ctx.startShopping() },
      'Start Shopping',
    ),
  );
}

// ── Who uses this phone (spec 13) ────────────────────────────────────────

/**
 * Asked once, and only on a shared list with more than one person: picking
 * lets the other phones say who added and checked things. Not Now puts it
 * away for good; Settings, Household can change it later.
 */
function whoCard(ctx) {
  const state = store.getState();
  const people = store.people();
  if (state.prefs.meAsked || people.length < 2 || !sync.isLive()) return null;
  const named = store.householdNamed();
  return h(
    'div',
    { class: 'who-card' },
    h('p', { class: 'who-card__title' }, named ? 'Who uses this phone?' : 'Name your household'),
    h(
      'p',
      { class: 'who-card__note' },
      named
        ? 'Then the other phones can say who added and checked things.'
        : 'Then each phone can say who added and checked things.',
    ),
    h(
      'div',
      { class: 'who-card__btns' },
      named
        ? people.map((p) =>
            h('button', { class: 'chip', type: 'button', onClick: () => store.setMe(p.id) }, p.name),
          )
        : h(
            'button',
            { class: 'btn btn--sm btn--primary', type: 'button', onClick: () => ctx.openSettingsPage('household') },
            'Name Household',
          ),
      h('button', { class: 'btn btn--sm', type: 'button', onClick: () => store.setMe(null) }, 'Not Now'),
    ),
  );
}

// ── One row for the week's deals ─────────────────────────────────────────

function dealsRow(ctx, entries, deals) {
  const state = store.getState();
  const key = adKey(ctx.deals) ?? 'manual';
  if (state.prefs.dealsSnoozed === key) return null;
  const onList = new Set(entries.map((e) => e.id));
  const count = [...deals.keys()].filter((id) => !onList.has(id)).length;
  if (!count) return null;
  // Spec 19: the second line says the store and when the ad ends.
  const where = dealsWhen(ctx.deals);
  return h(
    'div',
    { class: 'deals-row' },
    h(
      'button',
      { class: 'deals-row__main', type: 'button', onClick: () => ctx.go('deals') },
      dealTag(),
      h(
        'span',
        { class: 'deals-row__text' },
        h('span', { class: 'deals-row__title' }, bogoLine(count)),
        where ? h('span', { class: 'deals-row__sub' }, where) : null,
      ),
      h('span', { class: 'chev', 'aria-hidden': 'true' }, '›'),
    ),
    h(
      'button',
      {
        class: 'deals-row__close',
        type: 'button',
        'aria-label': 'Hide until the next ad',
        onClick: () => store.setPref('dealsSnoozed', key),
      },
      '×',
    ),
  );
}

/** "Publix · ends Tuesday". */
function dealsWhen(feed) {
  const at = dealStore(feed);
  if (!at) return '';
  const ends = endsOn(feed.validThrough);
  return ends ? `${at} · ends ${ends}` : at;
}

/** "3 things you buy are BOGO", with "at Publix" where there's room for no second line. */
export function bogoLine(count, at) {
  return `${plural(count, 'thing')} you buy ${count === 1 ? 'is' : 'are'} BOGO${at ? ` at ${at}` : ''}`;
}

// ── Heading out (spec 19) ────────────────────────────────────────────────

/** "Matt is shopping. Add anything now.", while the other phone is in the store. */
function headingOut() {
  if (!sync.isLive()) return null;
  const [other] = store.othersShopping();
  if (!other) return null;
  const name = other.by && other.by !== store.me() ? store.shownName(other.by) : null;
  return h(
    'div',
    { class: 'heading-out', role: 'status' },
    h('span', { class: 'too__dot', 'aria-hidden': 'true' }),
    h('span', {}, headingOutLine(name)),
  );
}

// ── Sort ─────────────────────────────────────────────────────────────────

export function sortControl(sort) {
  return h(
    'div',
    { class: 'seg', role: 'group', 'aria-label': 'Sort' },
    SORTS.map(([value, label]) =>
      h(
        'button',
        {
          class: 'seg__btn',
          type: 'button',
          'aria-pressed': String(sort === value),
          onClick: () => store.setPref('groupBy', value),
        },
        label,
      ),
    ),
  );
}

// ── Rows ─────────────────────────────────────────────────────────────────

/**
 * A round check, the name, an optional second line, ×2 and a shelf tag.
 * Tap the check to check it, the row for its sheet; swipe left to remove.
 */
export function entryRow(ctx, entry, { deal = null, sort = 'dept', swipe = false, dealsHere = true, onHold = null } = {}) {
  // A "BOGO" note is shown as the tag, but only at the store the deals are for (spec 19).
  const noteIsDeal = dealsHere && /^bogo( at publix)?$/i.test((entry.note || '').trim());
  const second = [
    entry.note && !noteIsDeal ? entry.note : null,
    entry.person && sort !== 'person' ? `For ${personLabel(entry.person)}` : null,
    addedBy(entry),
  ]
    .filter(Boolean)
    .join(' · ');
  const onDeal = deal || (dealsHere && /bogo/i.test(entry.note || ''));

  const slide = h(
    'div',
    { class: 'lrow__slide' },
    h('input', {
      type: 'checkbox',
      class: 'check',
      id: `check-${entry.id}`,
      checked: entry.checked,
      'aria-label': `Picked up ${entry.name}`,
      onChange: (e) => checkOff(entry, e.target),
    }),
    h(
      'button',
      {
        class: 'lrow__main',
        type: 'button',
        'aria-label': `${entry.name}, details`,
        onClick: () => openItemSheet(ctx, entry.id, { mode: 'list' }),
      },
      h(
        'span',
        { class: 'lrow__text' },
        h('span', { class: 'lrow__name' }, entry.name),
        second ? h('span', { class: 'lrow__sub' }, second) : null,
      ),
      (entry.qty ?? 1) > 1 ? h('span', { class: 'lrow__qty num' }, `×${entry.qty}`) : null,
      onDeal ? dealTag() : null,
    ),
  );

  if (onHold) attachHold(slide.querySelector('.lrow__main'), () => onHold(entry));

  const row = h(
    'li',
    { class: `lrow${entry.checked ? ' is-checked' : ''}`, 'data-id': entry.id },
    swipe
      ? h(
          'button',
          {
            class: 'lrow__remove',
            type: 'button',
            tabindex: '-1',
            'aria-hidden': 'true',
            onClick: () => removeWithUndo(entry.id),
          },
          'Remove',
        )
      : null,
    slide,
  );
  if (swipe) attachRowSwipe(row, slide, () => removeWithUndo(entry.id));
  return row;
}

/**
 * Check-off (spec 09): the tick and strike show at once, the row fades a
 * little, then it moves to the bottom of its group. A second tap before it
 * moves takes the check back. Unchecking is immediate.
 */
const sinking = new Map();
const SINK_MS = 320;

function checkOff(entry, box) {
  const row = box.closest('.lrow');
  if (sinking.has(entry.id)) {
    clearTimeout(sinking.get(entry.id));
    sinking.delete(entry.id);
    row?.classList.remove('is-checked', 'is-sinking');
    return;
  }
  const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  if (entry.checked || reduced || !row) {
    store.toggleChecked(entry.id);
    return;
  }
  row.classList.add('is-checked', 'is-sinking');
  sinking.set(
    entry.id,
    setTimeout(() => {
      sinking.delete(entry.id);
      store.toggleChecked(entry.id);
    }, SINK_MS),
  );
}

/**
 * A long press (spec 19). iPhone Safari has no contextmenu for a long press
 * on a button, so a timer does it; Android's contextmenu is used too, once.
 * The tap that ends a hold doesn't also open the item sheet.
 */
const HOLD_MS = 500;

function attachHold(el, fn) {
  if (!el) return;
  let timer = null;
  let start = null;
  let fired = 0;
  const fire = () => {
    if (Date.now() - fired < 800) return;
    fired = Date.now();
    navigator.vibrate?.(10);
    fn();
  };
  const cancel = () => {
    clearTimeout(timer);
    timer = null;
  };
  el.addEventListener('pointerdown', (e) => {
    if (e.button) return;
    start = { x: e.clientX, y: e.clientY };
    cancel();
    timer = setTimeout(fire, HOLD_MS);
  });
  el.addEventListener('pointermove', (e) => {
    if (timer && start && Math.hypot(e.clientX - start.x, e.clientY - start.y) > 10) cancel();
  });
  for (const type of ['pointerup', 'pointercancel', 'pointerleave']) el.addEventListener(type, cancel);
  el.addEventListener('contextmenu', (e) => {
    e.preventDefault();
    cancel();
    fire();
  });
  el.addEventListener(
    'click',
    (e) => {
      if (Date.now() - fired < 800) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },
    true,
  );
}

/** "Added by Sam" on a shared list, when someone else's phone added it (spec 13). */
function addedBy(entry) {
  if (!entry.by || entry.by === store.me() || !sync.isLive()) return null;
  const name = store.shownName(entry.by);
  return name ? `Added by ${name}` : null;
}

function personLabel(id) {
  const name = store.personName(id);
  return name && !/^Person \d+$/.test(name) ? name : 'Someone';
}

// ── ⋯ menu ───────────────────────────────────────────────────────────────

function moreButton(ctx, entries) {
  return h(
    'button',
    {
      class: 'head-btn head-btn--more',
      type: 'button',
      'aria-label': 'More',
      onClick: () => listMenu(ctx, entries),
    },
    h('span', { 'aria-hidden': 'true' }, '⋯'),
  );
}

function listMenu(ctx, entries) {
  const prefs = store.getState().prefs;
  const checked = entries.filter((e) => e.checked).length;
  actionSheet(
    [
      entries.length ? { label: 'Share', onSelect: () => shareList() } : null,
      entries.length ? { label: 'Print', onSelect: () => setTimeout(() => window.print(), 50) } : null,
      {
        label: prefs.hideChecked ? 'Show Picked Up' : 'Hide Picked Up',
        onSelect: () => store.setPref('hideChecked', !prefs.hideChecked),
      },
      checked ? { label: 'Uncheck All', onSelect: () => store.uncheckAll() } : null,
      entries.length
        ? {
            label: 'Clear List',
            danger: true,
            onSelect: async () => {
              const yes = await confirmSheet({
                title: 'Clear the list?',
                message: `${entries.length === 1 ? 'The item comes' : `All ${entries.length} items come`} off the list on both phones. Nothing is recorded as bought.`,
                yes: 'Clear List',
                danger: true,
              });
              if (yes) {
                store.clearList();
                toast('List cleared');
              }
            },
          }
        : null,
    ],
    { label: 'List' },
  );
}

async function shareList() {
  const url = `${location.origin}${location.pathname}#/list?share=${store.encodeList()}`;
  const text = store
    .listEntries()
    .map((e) => `• ${e.name}${(e.qty ?? 1) > 1 ? ` ×${e.qty}` : ''}${e.note ? ` (${e.note})` : ''}`)
    .join('\n');

  if (navigator.share) {
    try {
      await navigator.share({ title: 'Grocery list', text, url });
      return;
    } catch {
      /* dismissed: fall through to copy */
    }
  }
  try {
    await navigator.clipboard.writeText(`${text}\n\n${url}`);
    toast('List copied');
  } catch {
    toast('Couldn’t copy the list');
  }
}
