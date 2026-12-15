/**
 * Publix BOGO feed.
 *
 * The page is static, and Publix does not allow cross-origin calls from a
 * browser, so nothing is fetched from Publix at run time. A GitHub Action
 * refreshes `data/bogos.json` in the repo on a schedule and the page just
 * reads that file — same origin, no key, works offline once cached.
 *
 * If the feed is missing or stale, that is shown honestly rather than hidden,
 * and deals can always be typed in by hand from the paper ad.
 */
import { matchDeals } from './deal-match.js';
import { itemStats } from './insights.js';

const FEED_URL = new URL('../../data/bogos.json', import.meta.url);

const EMPTY = {
  status: 'unavailable',
  updated: null,
  store: null,
  storeNumber: null,
  validThrough: null,
  source: null,
  lastAttempt: null,
  lastError: null,
  /** Set when the refresh reached some sources but not others. */
  partialError: null,
  deals: [],
};

export async function loadDeals() {
  try {
    const res = await fetch(FEED_URL, { cache: 'no-cache' });
    if (!res.ok) return { ...EMPTY, error: `Feed returned ${res.status}` };
    const data = await res.json();
    return {
      ...EMPTY,
      ...data,
      deals: Array.isArray(data.deals) ? data.deals : [],
    };
  } catch (err) {
    return { ...EMPTY, error: err.message };
  }
}

/** Days since the feed was written, or null if it has never been written. */
export function feedAgeDays(feed) {
  if (!feed?.updated) return null;
  const then = new Date(feed.updated);
  if (Number.isNaN(then.getTime())) return null;
  return Math.floor((Date.now() - then.getTime()) / 86_400_000);
}

export function isStale(feed) {
  const age = feedAgeDays(feed);
  return age === null || age > 8;
}

/** Everything shown on the Deals tab: the fetched feed plus manual entries. */
export function allDeals(feed, manualDeals = []) {
  const fetched = (feed?.deals ?? []).map((d) => ({ ...d, origin: 'publix' }));
  const manual = manualDeals.map((d) => ({ ...d, origin: 'manual' }));
  return [...manual, ...fetched];
}

/**
 * Link deals to the things you buy (spec 08). The rules are in deal-match.js.
 *
 * Returns one match per item: { item, deal, strength: 'strong' | 'close',
 * reason, stat }. Pass `trips` so things you've bought before rank first and
 * the reason can say so.
 */
export function matchDealsToCatalog(feed, catalog, manualDeals = [], { trips = [] } = {}) {
  return matchDeals(allDeals(feed, manualDeals), catalog, { stats: itemStats(trips) });
}

/** Only the matches sure enough for a shelf tag, a count or Add All. */
export function strongMatches(matches) {
  return matches.filter((m) => m.strength === 'strong');
}
