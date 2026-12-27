import { h, toast } from '../util.js';
import { pageHead } from './frame.js';
import * as store from '../store.js';
import * as sync from '../sync.js';
import { SECTIONS } from '../data/catalog.js';
import {
  SORTS,
  FLAT_SORTS,
  sortButtonLabel,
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
import { dealsByItem, dealTag, dealStore } from './deal-info.js';
import { markedEntries, storeFilter, storeChips, elsewhereLine } from './store-marks.js';
import { forStore } from '../stores.js';
import { hasCurrentAd } from '../deals-data.js';
import { attachRowSwipe } from '../row-swipe.js';
import { shouldOffer, markAsked, askForBadge } from '../badge.js';
import { storeChip } from './store-picker.js';
import { HOLD_MS, reducedMotion, rowPositions, flip } from '../motion.js';
import { takeArrival } from '../presence.js';
import { aisleLook, aisleIconSvg } from '../aisle-look.js';

/**
 * The List (spec 06): the add box first, a card to start shopping, one row
 * for this week's deals, Sort, then the list in inset groups. Everything else
 * an item can have (quantity, who it's for, a note, its aisle) is on its sheet.
 *
 * Spec 22, the Market look: today's date over a serif title, a tomato card to
 * start the shop, and each aisle as its own card in its own color. A to Z and
 * Newest First show the whole list as one card with no headers.
 *
 * Spec 24: each item can be for a store, and the chips show one store's items,
 * then the ones for any store.
 */
export function renderList(ctx) {
  const state = store.getState();
  const prefs = state.prefs;
  const entries = markedEntries(ctx);
  const allDeals = dealsByItem(ctx.deals);
  const sort = sortKey(prefs.groupBy);

  // Spec 20: checked rows leave their aisle for a quiet Picked Up fold at the end.
  const filter = storeFilter(entries);
  const view = forStore(entries, filter, { oneBlock: sort === 'store' });
  const picked = view.shown.filter((e) => e.checked);
  const row = (entry) => entryRow(ctx, entry, { sort, swipe: true, filter });
  const flat = FLAT_SORTS.has(sort);

  return h(
    'div',
    { class: 'list-page' },
    pageHead(ctx, 'List', '', { actions: [moreButton(ctx, entries)], eyebrow: todayLine() }),
    addBox(ctx, { id: 'quick-add', placement: 'top' }),
    headingOut(),
    whoCard(ctx),
    shopCard(ctx, entries),
    entries.length ? badgeOffer(ctx) : null,
    dealsRow(ctx, entries, allDeals),
    storeChips(entries, filter),
    entries.length ? sortControl(sort) : null,
    view.blocks.map((block) => {
      const groups = groupEntries(block.entries.filter((e) => !e.checked), sort, groupContext());
      if (!groups.length) return null;
      return [block.label ? h('h3', { class: 'store-block' }, block.label) : null, groups.map(card)];
    }),
    elsewhereLine(view.elsewhere),
    pickedFold(picked, prefs.pickedOpen, row, sort),
  );

  function card(g) {
    const tone = sort === 'dept' ? aisleLook(g.key).tone : null;
    return h(
      'section',
      { class: `lgroup lgroup--card${flat ? ' lgroup--flat' : ''}${tone ? ` tone-${tone}` : ''}`, 'aria-label': flat ? g.label : null },
      flat
        ? null
        : h(
            'h3',
            { class: 'lgroup__head' },
            tone ? h('span', { class: 'lgroup__icon', html: aisleIconSvg(g.key) }) : null,
            h('span', { class: 'lgroup__name' }, g.label),
            h(
              'span',
              { class: `lgroup__count num${g.left ? '' : ' is-done'}`, 'aria-label': g.left ? `${g.left} left` : 'All picked up' },
              leftLabel(g),
            ),
          ),
      h('ul', { class: 'ios-group lgroup__rows' }, shoppingOrder(g.items, sort).map(row)),
    );
  }
}

/** "Tuesday, December 16" over the List's title (spec 22). */
export function todayLine(now = new Date()) {
  return now.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
}

/** "Picked Up · 3", folded until tapped; the choice sticks on this phone. */
function pickedFold(picked, isOpen, row, sort) {
  if (!picked.length) return null;
  return h(
    'section',
    { class: `lgroup lgroup--card picked${isOpen ? ' is-open' : ''}` },
    h(
      'button',
      {
        class: 'picked__toggle',
        type: 'button',
        'aria-expanded': String(Boolean(isOpen)),
        onClick: () => store.setPref('pickedOpen', !isOpen),
      },
      h('span', {}, 'Picked Up'),
      h('span', { class: 'picked__count num' }, String(picked.length)),
      h('span', { class: 'chev', 'aria-hidden': 'true' }, isOpen ? '⌄' : '›'),
    ),
    isOpen ? h('ul', { class: 'ios-group lgroup__rows' }, shoppingOrder(picked, sort).map(row)) : null,
  );
}

export function groupContext() {
  return { departments: store.departments(), sections: SECTIONS, people: store.people() };
}

// ── The card that starts a shop ──────────────────────────────────────────

function shopCard(ctx, entries) {
  const onDeal = entries.filter((e) => e.onDeal);
  const s = listSummary(entries, new Set(onDeal.map((e) => e.id)), () => false);
  // Named only when every one of them is at the same store.
  const dealsAt = onDeal.every((e) => e.atKey === onDeal[0].atKey) ? onDeal[0]?.at : null;
  if (!s.count) {
    return h(
      'div',
      { class: 'shop-card shop-card--empty' },
      cartIcon(),
      h('div', { class: 'shop-card__text' }, h('div', { class: 'shop-card__title' }, 'Nothing on the list'), h('div', { class: 'shop-card__sub' }, 'Add something above to start.')),
    );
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
    cartIcon(),
    h(
      'div',
      { class: 'shop-card__text' },
      h('div', { class: 'shop-card__title' }, title),
      h('div', { class: 'shop-card__sub' }, sub),
    ),
    h(
      'button',
      { class: 'btn btn--primary shop-card__go', type: 'button', 'aria-label': 'Start Shopping', onClick: () => ctx.startShopping() },
      'Go',
    ),
  );
}

function cartIcon() {
  return h('span', {
    class: 'shop-card__icon',
    'aria-hidden': 'true',
    html: '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 4h2.2l2.3 10.4a1.5 1.5 0 0 0 1.5 1.1h7.9a1.5 1.5 0 0 0 1.4-1.1L20 8H6.2"/><circle cx="9.5" cy="19.5" r="1.3"/><circle cx="16.5" cy="19.5" r="1.3"/></svg>',
  });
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
  const ends = hasCurrentAd(feed) ? endsOn(feed.validThrough) : null;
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

/**
 * Spec 21: on an iPhone Home Screen app that hasn't been asked, one quiet line
 * offers the icon badge. Either answer hides it for good; Settings keeps it.
 */
function badgeOffer(ctx) {
  if (!shouldOffer()) return null;
  return h(
    'div',
    { class: 'badge-offer' },
    h('span', { class: 'badge-offer__text' }, 'Show what\'s left on the app icon?'),
    h(
      'button',
      {
        class: 'badge-offer__on',
        type: 'button',
        onClick: async () => {
          const state = await askForBadge();
          ctx.rerender();
          if (state === 'blocked') toast('Notifications are off for Cartload, so the icon stays plain.');
        },
      },
      'Turn On',
    ),
    h(
      'button',
      {
        class: 'badge-offer__x',
        type: 'button',
        'aria-label': 'Not now',
        onClick: () => {
          markAsked();
          ctx.rerender();
        },
      },
      '×',
    ),
  );
}

// ── Sort ─────────────────────────────────────────────────────────────────

/**
 * Spec 22: one button that says how the list is sorted; it opens the five
 * choices. By Aisle, Section or Person show headers; A to Z and Newest First
 * are the whole list in one card with none. The choice is kept on this phone.
 */
export function sortControl(sort) {
  return h(
    'div',
    { class: 'sortbar' },
    h(
      'button',
      {
        class: 'sortbar__btn',
        type: 'button',
        'aria-label': `Sort: ${sortButtonLabel(sort)}`,
        onClick: () =>
          actionSheet(
            SORTS.map(([value, label]) => ({
              label: FLAT_SORTS.has(value) ? label : `By ${label}`,
              current: sort === value,
              onSelect: () => store.setPref('groupBy', value),
            })),
            { label: 'Sort' },
          ),
      },
      h('span', {
        class: 'sortbar__icon',
        'aria-hidden': 'true',
        html: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 7h16M7 12h10M10 17h4"/></svg>',
      }),
      h('span', {}, sortButtonLabel(sort)),
      h('span', { class: 'chev', 'aria-hidden': 'true' }, '⌄'),
    ),
  );
}

// ── Rows ─────────────────────────────────────────────────────────────────

/**
 * A round check, the name, an optional second line, ×2 and a shelf tag.
 * Tap the check to check it, the row for its sheet; swipe left to remove.
 * `onHold` (in the store) adds a ⋯ button, and a long press does the same.
 */
export function entryRow(ctx, entry, { sort = 'dept', swipe = false, filter = 'all', onHold = null } = {}) {
  // A "BOGO" note is shown as the tag, but only at the store the deal is for (spec 19).
  const noteIsDeal = entry.onDeal && /^bogo( at .+)?$/i.test((entry.note || '').trim());
  // The store it's for (spec 24), unless the group or the chip already says it.
  const at = entry.at && sort !== 'store' && filter !== entry.atKey ? entry.at : null;
  const second = [
    entry.note && !noteIsDeal ? entry.note : null,
    entry.person && sort !== 'person' ? `For ${personLabel(entry.person)}` : null,
    addedBy(entry),
  ]
    .filter(Boolean)
    .join(' · ');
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
        at || second
          ? h('span', { class: 'lrow__sub' }, at ? h('span', { class: 'lrow__store' }, at) : null, at && second ? ' · ' : null, second || null)
          : null,
      ),
      (entry.qty ?? 1) > 1 ? h('span', { class: 'lrow__qty num' }, `×${entry.qty}`) : null,
      entry.onDeal ? dealTag() : null,
    ),
    onHold
      ? h(
          'button',
          { class: 'lrow__more', type: 'button', 'aria-label': `More for ${entry.name}`, onClick: () => onHold(entry) },
          h('span', { 'aria-hidden': 'true' }, '⋯'),
        )
      : null,
  );

  if (onHold) attachHold(slide.querySelector('.lrow__main'), () => onHold(entry));

  // Spec 22: the check takes the color of the item's aisle, under any sort.
  const row = h(
    'li',
    {
      class: `lrow tone-${aisleLook(entry.dept).tone}${entry.checked ? ' is-checked' : ''}${takeArrival(entry.id) ? ' is-arriving' : ''}`,
      'data-id': entry.id,
    },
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
 * Check-off (spec 09, crafted in spec 20): the circle fills and the name
 * strikes at once, the row holds about half a second (a second tap in that
 * time takes it back), then the rows slide to their new places (FLIP).
 * Unchecking is immediate. Reduced motion skips the hold and the slide.
 */
const sinking = new Map();

function checkOff(entry, box) {
  const row = box.closest('.lrow');
  if (sinking.has(entry.id)) {
    clearTimeout(sinking.get(entry.id));
    sinking.delete(entry.id);
    row?.classList.remove('is-checked', 'is-sinking');
    return;
  }
  if (!entry.checked && document.documentElement.classList.contains('android')) navigator.vibrate?.(10);
  if (entry.checked || reducedMotion() || !row) {
    const before = rowPositions();
    store.toggleChecked(entry.id);
    flip(before);
    return;
  }
  row.classList.add('is-checked', 'is-sinking');
  sinking.set(
    entry.id,
    setTimeout(() => {
      sinking.delete(entry.id);
      const before = rowPositions();
      store.toggleChecked(entry.id);
      flip(before);
    }, HOLD_MS),
  );
}

/**
 * A long press (spec 19). iPhone Safari has no contextmenu for a long press
 * on a button, so a timer does it; Android's contextmenu is used too, once.
 * The tap that ends a hold doesn't also open the item sheet.
 */
const PRESS_MS = 500;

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
    timer = setTimeout(fire, PRESS_MS);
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
  const checked = entries.filter((e) => e.checked).length;
  actionSheet(
    [
      entries.length ? { label: 'Share', onSelect: () => shareList() } : null,
      entries.length ? { label: 'Print', onSelect: () => setTimeout(() => window.print(), 50) } : null,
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
