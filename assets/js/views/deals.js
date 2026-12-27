import { h, addedToast, matchScore, modal, toast, pluralize } from '../util.js';
import { pageHead } from './frame.js';
import * as store from '../store.js';
import { allDeals, matchDealsToCatalog, strongMatches, feedAgeDays, hasCurrentAd, isStale } from '../deals-data.js';
import { declineKey } from '../deal-match.js';
import { adLine, dealSummary, plural, updatedOn } from '../list-logic.js';
import { roundAdd } from './round-add.js';
import { dealStore, dealPatch } from './deal-info.js';
import { actionSheet, openSheet, confirmSheet } from './sheet.js';
import { publixAdHref } from '../publix-ad.js';

/**
 * Deals (spec 07, was BOGOs): what's on BOGO among the things you buy, with
 * Add All, then the rest of the ad. Deals entered by hand live under ⋯.
 */

let query = '';

export function renderDeals(ctx) {
  const state = store.getState();
  const feed = ctx.deals;
  const onList = new Set(Object.keys(state.list));
  // One match per item you buy, its best, things you've bought first (spec 08).
  const matches = matchDealsToCatalog(feed, store.items(), state.manualDeals, { trips: state.trips });
  const strong = strongMatches(matches);
  const close = matches.filter((m) => m.strength !== 'strong');
  const matchedDeals = new Set(matches.map((m) => dealKey(m.deal)));
  const everything = allDeals(feed, state.manualDeals);
  const others = everything.filter((d) => !matchedDeals.has(dealKey(d)));

  const hit = (text) => !query || matchScore(text, query) > 0;
  const shown = (m) => hit(`${m.item.name} ${m.deal.title} ${m.deal.brand ?? ''}`);
  const yours = strong.filter(shown);
  const maybe = close.filter(shown);
  const rest = others.filter((d) => hit(`${d.title} ${d.brand ?? ''} ${d.category ?? ''}`));

  // Add All and the count take strong matches only.
  const summary = dealSummary(strong, onList);
  const at = dealStore(feed);

  return h(
    'div',
    { class: 'deals-page' },
    // Without the ad itself the end date is only a guess.
    pageHead(ctx, 'Deals', adLine(hasCurrentAd(feed) ? feed : { ...feed, validThrough: null }), { actions: [moreButton(ctx, state)] }),
    feedWarning(ctx, feed),

    summary.count
      ? h(
          'div',
          { class: 'deal-summary' },
          h(
            'p',
            { class: 'deal-summary__text' },
            h('strong', {}, `${plural(summary.count, 'thing')} you buy ${summary.count === 1 ? 'is' : 'are'} BOGO${at ? ` at ${at}` : ''}`),
            summary.onList ? h('span', {}, `${summary.onList} already on your list`) : null,
          ),
          summary.toAdd.length
            ? h(
                'button',
                { class: 'btn btn--primary btn--sm', type: 'button', onClick: () => addAll(strong.filter((m) => summary.toAdd.includes(m.item.id)), feed) },
                `Add All ${summary.toAdd.length}`,
              )
            : null,
        )
      : null,

    everything.length ? searchField(ctx) : null,

    yours.length ? group('For Things You Buy', yours.length, yours.map((m) => matchRow(m, onList, feed))) : null,
    maybe.length ? group('Close Matches', maybe.length, maybe.map((m) => matchRow(m, onList, feed))) : null,

    rest.length
      ? group(
          'Everything Else',
          rest.length,
          rest.map((deal) =>
            dealRow({
              title: deal.title,
              sub: [deal.origin === 'manual' ? 'Added by hand' : null, deal.brand, deal.savings].filter(Boolean).join(' · '),
              add: roundAdd({ onList: false, name: deal.title, onAdd: () => addAsNewItem(ctx, deal) }),
            }),
          ),
        )
      : null,

    !yours.length && !maybe.length && !rest.length ? emptyDeals(feed) : null,
  );
}

/**
 * A deal matched to something you buy: the deal as the ad names it, then
 * which of your items it is for, then why. + adds your item; Not This
 * stops the pairing for good.
 */
function matchRow(m, onList, feed) {
  return dealRow({
    title: m.deal.title,
    sub: `For ${m.item.name}`,
    why: m.reason,
    add: roundAdd({
      onList: onList.has(m.item.id),
      name: m.item.name,
      onAdd: () => {
        store.addToList(m.item.id, dealPatch(m.deal, feed));
        addedToast(m.item.name, () => store.removeFromList(m.item.id));
      },
    }),
    trailing: h(
      'button',
      {
        class: 'link-btn deal-not',
        type: 'button',
        'aria-label': `Not this: ${m.deal.title} is not ${m.item.name}`,
        onClick: () => {
          const key = declineKey(m.deal);
          store.declineDeal(m.item.id, key);
          toast(`Won't match this to ${m.item.name} again`, {
            action: 'Undo',
            onAction: () => store.restoreDeal(m.item.id, key),
          });
        },
      },
      'Not This',
    ),
  });
}

function searchField(ctx) {
  return h(
    'div',
    { class: 'addbox' },
    h(
      'div',
      { class: 'addbox__field' },
      h('span', { class: 'addbox__glass', 'aria-hidden': 'true' }),
      h('input', {
        type: 'search',
        id: 'deal-search',
        class: 'addbox__input',
        placeholder: 'Search the Ad',
        value: query,
        autocomplete: 'off',
        enterkeyhint: 'search',
        'aria-label': 'Search the ad',
        onInput: (e) => {
          query = e.target.value;
          ctx.rerender({ focus: 'deal-search' });
        },
      }),
      query
        ? h(
            'button',
            {
              class: 'addbox__clear',
              type: 'button',
              'aria-label': 'Clear',
              onClick: () => {
                query = '';
                ctx.rerender({ focus: 'deal-search' });
              },
            },
            '×',
          )
        : null,
    ),
  );
}

function group(title, count, rows) {
  return h(
    'section',
    { class: 'lgroup' },
    h('h3', { class: 'lgroup__head' }, h('span', {}, title), h('span', { class: 'lgroup__count num' }, String(count))),
    h('ul', { class: 'ios-group items-rows' }, rows),
  );
}

function dealRow({ title, sub, why = null, add, trailing = null }) {
  return h(
    'li',
    { class: 'irow' },
    add,
    h(
      'div',
      { class: 'irow__main irow__main--static' },
      h(
        'span',
        { class: 'lrow__text' },
        h('span', { class: 'lrow__name' }, title),
        sub ? h('span', { class: 'lrow__sub deal-for' }, sub) : null,
        why ? h('span', { class: 'lrow__sub deal-why' }, why) : null,
      ),
      trailing,
    ),
  );
}

function addAll(matches, feed) {
  const ids = [...new Set(matches.map((m) => m.item.id))];
  for (const m of matches) store.addToList(m.item.id, dealPatch(m.deal, feed));
  toast(`Added ${plural(ids.length, 'item')}`, {
    action: 'Undo',
    onAction: () => ids.forEach((id) => store.removeFromList(id)),
  });
}

function moreButton(ctx, state) {
  return h(
    'button',
    {
      class: 'head-btn head-btn--more',
      type: 'button',
      'aria-label': 'More',
      onClick: () =>
        actionSheet(
          [
            { label: 'Refresh the Ad', onSelect: () => ctx.refreshAd() },
            { label: 'Add a Deal by Hand', onSelect: () => addDealByHand(ctx) },
            state.manualDeals.length
              ? { label: `Deals Added by Hand (${state.manualDeals.length})`, onSelect: () => manualDeals() }
              : null,
            store.declinedDeals().length
              ? { label: `Matches Turned Down (${store.declinedDeals().length})`, onSelect: () => turnedDown() }
              : null,
            { label: 'Open the Publix Ad', href: publixAdHref(navigator.userAgent) },
          ],
          { label: 'Deals' },
        ),
    },
    h('span', { 'aria-hidden': 'true' }, '⋯'),
  );
}

/** Deals entered by hand, each with Delete. */
function manualDeals() {
  const draw = (close) =>
    h(
      'div',
      { class: 'manual-deals' },
      h(
        'div',
        { class: 'sheet__head' },
        h('h2', { class: 'sheet__title' }, 'Deals Added by Hand'),
        h('button', { class: 'sheet__done', type: 'button', onClick: () => close() }, 'Done'),
      ),
      store.getState().manualDeals.length
        ? h(
            'ul',
            { class: 'ios-group' },
            store.getState().manualDeals.map((deal) =>
              h(
                'li',
                { class: 'ios-row' },
                h(
                  'span',
                  { class: 'ios-row__main' },
                  h('span', { class: 'ios-row__title' }, deal.title),
                  deal.savings ? h('span', { class: 'ios-row__sub' }, deal.savings) : null,
                ),
                h(
                  'button',
                  {
                    class: 'link-btn link-btn--danger',
                    type: 'button',
                    onClick: async () => {
                      const yes = await confirmSheet({ title: `Delete ${deal.title}?`, yes: 'Delete', no: 'Keep', danger: true });
                      if (yes) store.removeManualDeal(deal.id);
                    },
                  },
                  'Delete',
                ),
              ),
            ),
          )
        : h('p', { class: 'quiet-empty' }, 'None left.'),
    );
  const sheet = openSheet(draw, { label: 'Deals added by hand', className: 'sheet--page' });
  const unsubscribe = store.subscribe(() => {
    const old = sheet.dialog.querySelector('.manual-deals');
    if (old) old.replaceWith(draw(sheet.close));
  });
  sheet.dialog.addEventListener('close', () => unsubscribe());
}

/** Every "Not This", each with Restore. */
function turnedDown() {
  const draw = (close) => {
    const rows = store.declinedDeals();
    return h(
      'div',
      { class: 'manual-deals' },
      h(
        'div',
        { class: 'sheet__head' },
        h('h2', { class: 'sheet__title' }, 'Matches Turned Down'),
        h('button', { class: 'sheet__done', type: 'button', onClick: () => close() }, 'Done'),
      ),
      rows.length
        ? h(
            'ul',
            { class: 'ios-group' },
            rows.map(({ item, key }) =>
              h(
                'li',
                { class: 'ios-row' },
                h(
                  'span',
                  { class: 'ios-row__main' },
                  h('span', { class: 'ios-row__title' }, sentenceCase(key)),
                  h('span', { class: 'ios-row__sub' }, `Not ${item.name}`),
                ),
                h(
                  'button',
                  { class: 'link-btn', type: 'button', onClick: () => store.restoreDeal(item.id, key) },
                  'Restore',
                ),
              ),
            ),
          )
        : h('p', { class: 'quiet-empty' }, 'None left.'),
    );
  };
  const sheet = openSheet(draw, { label: 'Matches turned down', className: 'sheet--page' });
  const unsubscribe = store.subscribe(() => {
    const old = sheet.dialog.querySelector('.manual-deals');
    if (old) old.replaceWith(draw(sheet.close));
  });
  sheet.dialog.addEventListener('close', () => unsubscribe());
}

function sentenceCase(text) {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

/** Only when something is off with the ad: missing, partial, old or national. */
function feedWarning(ctx, feed) {
  if (feed.status !== 'ok') {
    return adNotice(ctx, 'No ad yet', 'Cartload keeps checking when you open it. ', lastAttemptLine(feed));
  }
  if (!hasCurrentAd(feed)) {
    const coupons = feed.deals.length;
    const over = isStale(feed) || feed.deals.some((d) => d.category === 'Weekly ad');
    return over
      ? adNotice(ctx, 'This ad has ended', 'The new one isn’t in yet. ', lastAttemptLine(feed))
      : adNotice(
          ctx,
          'This week’s ad isn’t in yet',
          `${coupons ? `Just ${pluralize(coupons, 'digital coupon')} for now. ` : ''}Cartload keeps checking when you open it.`,
        );
  }
  if (isStale(feed)) {
    return adNotice(ctx, `This ad is ${feedAgeDays(feed)} days old`, 'Some of these deals may have ended. ', lastAttemptLine(feed));
  }
  if (feed.partialError) {
    return adNotice(ctx, 'Only part of this week’s ad came through', 'The rest is in the store.');
  }
  if (!feed.storeNumber) {
    return h(
      'div',
      { class: 'notice' },
      h('strong', {}, 'These are Publix’s national offers'),
      'No store number is set, so they may not match your store’s shelf. Set PUBLIX_STORE_NUMBER in the repository and run the refresh again.',
    );
  }
  return null;
}

/** A problem with the ad, and Try Again. Deals by hand stay under ⋯. */
function adNotice(ctx, title, ...text) {
  return h(
    'div',
    { class: 'notice notice--warn' },
    h('strong', {}, title),
    ...text,
    h(
      'button',
      { class: 'btn btn--sm notice__action', type: 'button', id: 'ad-retry', disabled: ctx.pullingAd, onClick: () => ctx.refreshAd() },
      ctx.pullingAd ? 'Checking…' : 'Try Again',
    ),
  );
}

function lastAttemptLine(feed) {
  if (!feed.lastAttempt) return null;
  const when = updatedOn(feed.lastAttempt);
  return h('span', {}, `The last refresh was ${when}${feed.lastError ? ` and failed: ${feed.lastError}` : '.'}`);
}

function emptyDeals(feed) {
  return h(
    'div',
    { class: 'quiet-empty' },
    h(
      'p',
      {},
      query
        ? `Nothing in the ad matches “${query}”.`
        : feed.status === 'ok'
          ? 'Nothing in this week’s ad.'
          : 'This week’s BOGOs show up here once the ad is in.',
    ),
  );
}

function addDealByHand(ctx) {
  const title = h('input', { type: 'text', id: 'deal-title', required: true, placeholder: 'Cascadian Farm Cereal' });
  const savings = h('input', { type: 'text', id: 'deal-savings', placeholder: 'BOGO, save up to $4.99' });

  const dialog = modal(
    'Add a Deal',
    h(
      'form',
      {
        onSubmit: (e) => {
          e.preventDefault();
          if (!title.value.trim()) return;
          store.addManualDeal({ title: title.value.trim(), savings: savings.value.trim() });
          dialog.close();
          toast('Deal added');
          ctx.rerender();
        },
      },
      h('p', { class: 'hint' }, 'For a deal in the paper ad or on the shelf. It’s matched to your items like the rest.'),
      h('div', { class: 'field' }, h('label', { for: 'deal-title' }, 'What’s on offer'), title),
      h('div', { class: 'field' }, h('label', { for: 'deal-savings' }, 'Details (optional)'), savings),
      h(
        'div',
        { class: 'btn-row' },
        h('button', { class: 'btn btn--primary', type: 'submit' }, 'Add Deal'),
        h('button', { class: 'btn btn--ghost', type: 'button', onClick: () => dialog.close() }, 'Cancel'),
      ),
    ),
  );
}

/** A deal on something not in Items yet goes on the list as a new item. */
function addAsNewItem(ctx, deal) {
  const depts = store.departments();
  const name = h('input', { type: 'text', id: 'deal-item-name', value: deal.title, required: true });
  const dept = h(
    'select',
    { id: 'deal-item-dept' },
    depts.map((d) => h('option', { value: d.id, selected: d.id === 'other' }, d.name)),
  );
  let picked = false;
  dept.addEventListener('change', () => {
    picked = true;
  });

  const dialog = modal(
    'Add to List',
    h(
      'form',
      {
        onSubmit: (e) => {
          e.preventDefault();
          const label = name.value.trim();
          if (!label) return;
          const id = store.addCustomItem({ name: label, dept: dept.value });
          if (picked) store.updateItem(id, { deptSet: true });
          store.addToList(id, dealPatch(deal, ctx.deals));
          dialog.close();
          addedToast(label, () => store.removeFromList(id));
          ctx.rerender();
        },
      },
      h('p', { class: 'hint' }, 'This isn’t in Items yet. Give it a name you’ll know and an aisle.'),
      h('div', { class: 'field' }, h('label', { for: 'deal-item-name' }, 'Name'), name),
      h('div', { class: 'field' }, h('label', { for: 'deal-item-dept' }, 'Aisle'), dept),
      h(
        'div',
        { class: 'btn-row' },
        h('button', { class: 'btn btn--primary', type: 'submit' }, 'Add to List'),
        h('button', { class: 'btn btn--ghost', type: 'button', onClick: () => dialog.close() }, 'Cancel'),
      ),
    ),
  );
}

function dealKey(deal) {
  return deal.id ?? deal.title;
}
