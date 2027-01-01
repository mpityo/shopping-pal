import { h } from '../util.js';
import * as store from '../store.js';
import { matchDealsToCatalog, strongMatches } from '../deals-data.js';
import { endsOn, storeShortName } from '../list-logic.js';

/**
 * Catalog item id -> its BOGO deal this week, for strong matches only (spec
 * 08): the shelf tag and the counts on the List only claim what's sure.
 * Worked out once per feed, catalog and trips, since every row asks.
 */
let memo = { feed: null, key: null, map: new Map() };

export function dealsByItem(feed) {
  const state = store.getState();
  const items = store.items();
  const key = JSON.stringify([
    items.map((i) => [i.id, i.name, i.dealsDeclined ?? null]),
    state.manualDeals.length,
    state.manualDeals.map((d) => d.id),
  ]);
  if (memo.feed === feed && memo.key === key) return memo.map;
  const matches = strongMatches(matchDealsToCatalog(feed, items, state.manualDeals));
  const map = new Map(matches.map((m) => [m.item.id, m.deal]));
  memo = { feed, key, map };
  return map;
}

/** "Publix" for the ad, or the store typed on a deal added by hand. */
export function dealStore(feed) {
  return feed?.status === 'ok' ? storeShortName(feed.store) : null;
}

/** The yellow shelf tag. */
export function dealTag(text = 'BOGO') {
  return h('span', { class: 'shelf-tag' }, text);
}

/** "The Greek Gods · Publix, ends Tuesday" */
export function dealLine(deal, feed) {
  if (!deal) return '';
  const where = deal.origin === 'manual' ? deal.store || 'Added by hand' : storeShortName(feed?.store);
  const ends = endsOn(deal.validThrough || (deal.origin === 'manual' ? null : feed?.validThrough));
  return `${deal.title} · ${where}${ends ? `, ends ${ends}` : ''}`;
}

/** What a deal puts on the list with its item (spec 24): the note, and the store it's at. */
export function dealPatch(deal, feed) {
  const at = (deal.origin === 'manual' && deal.store) || dealStore(feed) || 'Publix';
  return { note: `BOGO at ${at}`, store: at };
}
