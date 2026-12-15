import { h } from '../util.js';
import * as store from '../store.js';
import { matchDealsToCatalog } from '../deals-data.js';
import { endsOn, storeShortName } from '../list-logic.js';

/**
 * Catalog item id -> its best BOGO match this week, from the Publix feed and
 * deals added by hand. Worked out once per feed and catalog, since every row
 * on the List asks.
 */
let memo = { feed: null, items: null, manual: null, map: new Map() };

export function dealsByItem(feed) {
  const state = store.getState();
  const items = store.items();
  const key = JSON.stringify(items.map((i) => i.id + i.name));
  if (memo.feed === feed && memo.items === key && memo.manual === state.manualDeals) return memo.map;
  const map = new Map(matchDealsToCatalog(feed, items, state.manualDeals).map((m) => [m.item.id, m.deal]));
  memo = { feed, items: key, manual: state.manualDeals, map };
  return map;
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
