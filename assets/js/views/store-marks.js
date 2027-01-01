import { h } from '../util.js';
import * as store from '../store.js';
import { noteDealHere, dealsAtStore } from '../list-logic.js';
import { chainKey, chainLabel, entryStoreName, storesOnList } from '../stores.js';
import { dealsByItem, dealStore } from './deal-info.js';

/**
 * Which store each thing on the list is for (spec 24), and the chips that
 * show one store's things. Used by the List and in-store mode alike.
 */

/**
 * The list with, on each entry, `at` (its store's name, '' for any), `atKey`
 * (the chain it is matched by) and `onDeal`: a BOGO at the store it's for.
 */
export function markedEntries(ctx, entries = store.listEntries()) {
  const deals = dealsByItem(ctx.deals);
  const adAt = dealStore(ctx.deals) ?? '';
  const all = store.stores();
  return entries.map((entry) => {
    const deal = deals.get(entry.id);
    const dealAt = !deal ? '' : deal.origin === 'manual' ? deal.store || '' : adAt;
    const at = chainLabel(all, entryStoreName(entry, { dealAt, adAt }));
    const onDeal = Boolean((deal && dealsAtStore(at, dealAt)) || noteDealHere(entry.note, at, dealsAtStore(at, adAt)));
    return { ...entry, at, atKey: chainKey(at), onDeal };
  });
}

/** The store chip in use: a chain's key, or 'all'. A store that's gone from everywhere is 'all'. */
export function storeFilter(entries) {
  const key = store.getState().prefs.storeFilter;
  if (!key || key === 'all') return 'all';
  const known = entries.some((e) => e.atKey === key) || store.stores().some((s) => chainKey(s.name) === key);
  return known ? key : 'all';
}

export function filterLabel(filter, entries) {
  return entries.find((e) => e.atKey === filter)?.at ?? chainLabel(store.stores(), store.stores().find((s) => chainKey(s.name) === filter)?.name);
}

/** All · Publix 5 · Walmart 3. Nothing until something on the list has a store. */
export function storeChips(entries, filter) {
  const onList = storesOnList(entries);
  if (filter !== 'all' && !onList.some((s) => s.key === filter)) {
    onList.push({ key: filter, label: filterLabel(filter, entries), left: 0 });
  }
  if (!onList.length) return null;
  const chip = (key, label, left) =>
    h(
      'button',
      {
        class: 'chip',
        type: 'button',
        'aria-pressed': String(filter === key),
        onClick: () => store.setStoreFilter(key, label),
      },
      label,
      left ? h('span', { class: 'chip__count num' }, String(left)) : null,
    );
  return h(
    'div',
    { class: 'chips items-chips store-chips', role: 'group', 'aria-label': 'Store' },
    chip('all', 'All Stores', entries.filter((e) => !e.checked).length),
    onList.map((s) => chip(s.key, s.label, s.left)),
  );
}

/** "8 more for other stores", so a chip never hides things quietly. */
export function elsewhereLine(count) {
  if (!count) return null;
  return h(
    'button',
    { class: 'elsewhere', type: 'button', onClick: () => store.setStoreFilter('all') },
    h('span', {}, `${count} more for other stores`),
    h('span', { class: 'elsewhere__show' }, 'Show All'),
  );
}
