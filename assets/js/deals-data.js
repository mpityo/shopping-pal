/**
 * Publix BOGO feed.
 *
 * The page is static, and Publix does not allow cross-origin calls from a
 * browser, so nothing is fetched from Publix at run time. A GitHub Action
 * refreshes `data/bogos.json` in the repo on a schedule and the page just
 * reads that file — same origin, no key, works offline once cached. When that
 * file has no current weekly ad, the sync server pulls it on request (spec 23).
 *
 * If the feed is missing or stale, that is shown honestly rather than hidden,
 * and deals can always be typed in by hand from the paper ad.
 */
import { matchDeals } from './deal-match.js';
import { itemStats } from './insights.js';
import { LIVE_SYNC_URL } from './config.js';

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
    const res = await fetch(FEED_URL, { cache: 'no-cache', signal: AbortSignal.timeout(20_000) });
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

const PULLED_KEY = 'shopping-pal.pulledAd';

function localDate(now) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

/** Is this week's ad in the feed, and still running? Coupons alone don't count. */
export function hasCurrentAd(feed, now = new Date()) {
  return (
    feed?.status === 'ok' &&
    feed.deals.some((d) => d.category === 'Weekly ad') &&
    (!feed.validThrough || feed.validThrough >= localDate(now))
  );
}

/** Of two feeds, the one with a running ad; if both or neither, the newer. */
export function betterFeed(a, b, now = new Date()) {
  if (!a || !b) return a ?? b;
  const [inA, inB] = [hasCurrentAd(a, now), hasCurrentAd(b, now)];
  if (inA !== inB) return inA ? a : b;
  return String(b.updated ?? '') > String(a.updated ?? '') ? b : a;
}

/** The ad this phone pulled itself, kept so it's still there with no signal. */
export function pulledAd() {
  try {
    const feed = JSON.parse(localStorage.getItem(PULLED_KEY));
    return Array.isArray(feed?.deals) ? { ...EMPTY, ...feed } : null;
  } catch {
    return null;
  }
}

/**
 * Pull the ad again, now. The published file is read first, since the daily
 * job may have caught up; then the sync server asks for the ad itself.
 * Returns { feed, reached }: the best feed there is, and whether the ad's own
 * servers answered.
 */
export async function pullAdNow(current) {
  const file = await loadDeals();
  let feed = betterFeed(current, file.status === 'ok' ? file : null);
  if (hasCurrentAd(file)) return { feed, reached: true };
  try {
    const res = await fetch(`${LIVE_SYNC_URL}/ad`, { cache: 'no-store', signal: AbortSignal.timeout(45_000) });
    if (!res.ok) return { feed, reached: false };
    const pulled = await res.json();
    if (!Array.isArray(pulled.deals)) return { feed, reached: false };
    const fresh = { ...EMPTY, ...pulled };
    if (hasCurrentAd(fresh)) {
      try {
        localStorage.setItem(PULLED_KEY, JSON.stringify(fresh));
      } catch {
        /* full or blocked: it still shows until the app closes */
      }
    }
    // The server can answer while the ad's own search is failing.
    const adFailed = /weekly ad: (?!reached it)/.test(fresh.partialError ?? '');
    return { feed: betterFeed(feed, fresh), reached: !adFailed };
  } catch {
    return { feed, reached: false };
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
