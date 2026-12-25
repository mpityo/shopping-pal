/**
 * Pulls this week's Publix BOGOs (spec 23). Used in two places: the daily
 * Action (scripts/fetch-publix-bogos.mjs) and the sync server's GET /ad, which
 * the app calls when the daily pull missed the ad. No Node or Worker APIs
 * beyond fetch, so both can run it and the tests can pass a fake getJson.
 */

const TIMEOUT_MS = 20_000;
export const UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 ' +
  '(KHTML, like Gecko) Chrome/126.0 Safari/537.36';

export const WEEKLY = 'Weekly ad';

/**
 * Everything there is right now, from every source that answers.
 * Returns { payload } or, when nothing came back at all, { failures }.
 */
export async function pullAd({ postal, store = '', getJson = fetchJson, log = () => {}, onReport = () => {}, now = new Date() }) {
  const failures = [];
  const results = [];
  let endsOn = null;

  // The weekly ad is the thing people mean by "the BOGOs", so try it first.
  if (postal) {
    try {
      const ad = await fetchWeeklyAd(postal, getJson, log);
      endsOn = ad.endsOn;
      if (ad.deals.length) results.push({ deals: ad.deals, url: `${FLIPP}/items/search`, name: 'weekly ad' });
      else failures.push('weekly ad: reached it, but no Publix BOGO rows');
    } catch (err) {
      failures.push(`weekly ad: ${err.message}`);
      log(`  → ${err.message}`);
    }
  } else {
    failures.push('weekly ad: no postal code');
  }

  // Try every candidate rather than stopping at the first that returns JSON:
  // the one that answers first is not necessarily the one with the weekly ad.
  for (const candidate of CANDIDATES) {
    const url = candidate.url(store);
    try {
      log(`trying ${candidate.name}: ${url}`);
      const { deals, report } = normalise(await getJson(url), log);
      onReport(candidate.name, report);
      if (deals.length) results.push({ deals, url, name: candidate.name });
      else failures.push(`${candidate.name}: reached it, but no BOGO rows`);
    } catch (err) {
      failures.push(`${candidate.name}: ${err.message}`);
      log(`  → ${err.message}`);
    }
  }
  if (!results.length) return { failures };

  results.sort((a, b) => b.deals.length - a.deals.length);
  const merged = new Map();
  for (const { deals } of results) {
    for (const deal of deals) {
      const key = deal.title.toLowerCase();
      if (!merged.has(key)) merged.set(key, deal);
    }
  }
  const deals = [...merged.values()];
  log(`combined ${results.map((r) => `${r.name}: ${r.deals.length}`).join(', ')} → ${deals.length} unique`);
  return { failures, payload: feedPayload(deals, { store, source: results.map((r) => r.url).join(' + '), failures, now, endsOn }) };
}

export function feedPayload(deals, { store, source, failures = [], now = new Date(), endsOn = null }) {
  return {
    status: 'ok',
    updated: now.toISOString(),
    store: store ? `Publix store #${store}` : 'Publix (no store set)',
    storeNumber: store || null,
    validThrough: endsOn ?? nextWednesday(now),
    source,
    count: deals.length,
    // Present only when some sources answered and others did not, so the app
    // can flag a thin feed instead of presenting it as the whole ad.
    partialError: failures.length ? failures.join('; ') : null,
    deals,
  };
}

/** The store's own day. The ad's end arrives as 04:59 UTC the day after. */
function easternDate(at) {
  const day = new Date(at ?? NaN);
  return Number.isNaN(day.getTime()) ? null : day.toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
}

export const hasWeeklyAd = (feed) => Boolean(feed?.deals?.some((d) => d.category === WEEKLY));

/**
 * A pull that missed the weekly ad must not replace one that has it, while
 * that ad still runs. Once it has ended, the new pull wins: old deals shown as
 * this week's are worse than none.
 */
export function keepGoodAd(previous, next, now = new Date()) {
  if (hasWeeklyAd(next) || !hasWeeklyAd(previous)) return next;
  const today = easternDate(now);
  if (!previous.validThrough || previous.validThrough < today) return next;
  return { ...previous, lastAttempt: now.toISOString(), lastError: next.partialError };
}

// ── Sources ──────────────────────────────────────────────────────────────

/** Tried in order; the first one that yields deals wins. */
const CANDIDATES = [
  {
    name: 'services v4 savings',
    url: (store) =>
      `https://services.publix.com/api/v4/savings?promotionType=BOGO&pageSize=500&page=1` +
      (store ? `&storeNumber=${encodeURIComponent(store)}` : ''),
  },
];

export const FLIPP = 'https://backflipp.wishabi.com/flipp';

/**
 * Query shapes for the item search, tried in order.
 *
 * `limit=500` looks harmless and is not: the service answers it with HTTP 422,
 * so every scheduled run since the weekly ad was wired up fetched nothing and
 * published the seven digital coupons on their own. The bare query is the one
 * discovery actually proved — it returned 149 shelf BOGOs — so it goes first
 * and the paged variants are only a fallback if the default page ever shrinks.
 */
const SEARCH_VARIANTS = [
  ['default page', (postal) => `${FLIPP}/items/search?locale=en-us&postal_code=${postal}&q=bogo`],
  ['limit 100', (postal) => `${FLIPP}/items/search?locale=en-us&postal_code=${postal}&q=bogo&limit=100`],
];

async function searchItems(postal, getJson) {
  const errors = [];
  for (const [name, build] of SEARCH_VARIANTS) {
    try {
      const rows = selectRows(await getJson(build(postal)));
      if (rows.length) return rows;
      errors.push(`${name}: no rows`);
    } catch (err) {
      errors.push(`${name}: ${err.message}`);
    }
  }
  throw new Error(`item search failed (${errors.join('; ')})`);
}

/**
 * The weekly ad, via the circular platform that renders it.
 *
 * Discovery found it here after proving Publix's own savings API carries only
 * digital coupons. Two things matter for correctness:
 *
 *  - The search is keyed by postal code across *every* merchant in the area,
 *    so results must be filtered to Publix or the list fills with other
 *    shops' offers.
 *  - Titles arrive with the offer and footnote markers inline
 *    ("Campari Tomatoes† BOGO*"), which have to come off before the names can
 *    match the catalogue.
 */
async function fetchWeeklyAd(postal, getJson, log) {
  const items = await searchItems(postal, getJson);
  // Rows name their shop, which saves fetching the 2,500-row merchant list.
  const mine = items.filter((i) => /^publix\b/i.test(String(i.merchant_name ?? i.merchant ?? '').trim()));
  log(`  ${items.length} rows in the area, ${mine.length} from Publix`);

  const deals = [];
  const seen = new Set();
  const ends = new Map();
  for (const row of mine) {
    const raw = pick(row, TITLE_KEYS);
    if (!raw || !isBogoText(decodeEntities(raw))) continue;
    const title = cleanTitle(raw);
    if (!title) continue;
    const key = title.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const end = easternDate(row.valid_to);
    if (end) ends.set(end, (ends.get(end) ?? 0) + 1);
    deals.push({
      id: String(row.flyer_item_id ?? row.id ?? key.replace(/[^a-z0-9]+/g, '-').slice(0, 60)),
      title,
      brand: null,
      category: WEEKLY,
      savings: 'BOGO',
    });
  }
  // The day most of the ad ends; a few rows can run on longer.
  const endsOn = [...ends].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  return { deals, endsOn };
}

// ── HTTP ─────────────────────────────────────────────────────────────────

export async function fetchJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        accept: 'application/json, text/plain, */*',
        'accept-language': 'en-US,en;q=0.9',
        'user-agent': UA,
        referer: 'https://www.publix.com/savings/weekly-ad',
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch {
      throw new Error(`response was not JSON (${text.slice(0, 60).replace(/\s+/g, ' ')}…)`);
    }
  } finally {
    clearTimeout(timer);
  }
}

// ── Normalising ──────────────────────────────────────────────────────────

export const TITLE_KEYS = ['title', 'name', 'productName', 'description', 'displayName', 'itemName'];
const BRAND_KEYS = ['brand', 'brandName', 'manufacturer'];
const CATEGORY_KEYS = ['category', 'categoryName', 'department', 'aisle', 'productCategory'];
const SAVINGS_KEYS = [
  'savings', 'savingsText', 'promotionText', 'offerText', 'dealText',
  'priceQualifier', 'finalPrice', 'price', 'subtitle',
];
const DETAIL_KEYS = ['description', 'priceQualifier', 'terms', 'additionalSavings'];
const ID_KEYS = ['id', 'promotionId', 'itemId', 'productId', 'sku'];

/** Depth-first walk collecting every array of objects in the payload. */
function collectArrays(node, out = [], depth = 0) {
  if (depth > 8 || node == null) return out;
  if (Array.isArray(node)) {
    if (node.some((v) => v && typeof v === 'object' && !Array.isArray(v))) out.push(node);
    for (const child of node) collectArrays(child, out, depth + 1);
  } else if (typeof node === 'object') {
    for (const value of Object.values(node)) collectArrays(value, out, depth + 1);
  }
  return out;
}

export function pick(obj, keys) {
  for (const key of keys) {
    const found = Object.keys(obj).find((k) => k.toLowerCase() === key.toLowerCase());
    const value = found ? obj[found] : undefined;
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number') return String(value);
  }
  return null;
}

/**
 * Publix returns product text with HTML entities baked in ("Annie&#39;s",
 * "Jalape&ntilde;o", "&trade;"). There is no DOM in Node to decode them, so
 * handle numeric escapes plus the named ones that actually turn up in grocery
 * copy.
 */
const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ',
  rsquo: '\u2019', lsquo: '\u2018', rdquo: '\u201d', ldquo: '\u201c',
  ndash: '\u2013', mdash: '\u2014', hellip: '\u2026',
  trade: '\u2122', reg: '\u00ae', copy: '\u00a9',
  cent: '\u00a2', pound: '\u00a3', euro: '\u20ac', deg: '\u00b0',
  frac12: '\u00bd', frac14: '\u00bc', frac34: '\u00be',
  ntilde: '\u00f1', eacute: '\u00e9', egrave: '\u00e8', agrave: '\u00e0',
  ccedil: '\u00e7', uuml: '\u00fc', ouml: '\u00f6', auml: '\u00e4',
};

export function decodeEntities(text) {
  if (typeof text !== 'string' || !text.includes('&')) return text;
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
    .replace(/&([a-z0-9]+);/gi, (match, name) => NAMED_ENTITIES[name.toLowerCase()] ?? match)
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Does this row describe an actual buy-one-get-one, judged from its own text?
 *
 * Publix phrases these as "Buy any ONE (1) X ... Get ONE (1) Y FREE", so a
 * naive `includes('buy one')` misses them, and a whole-object substring match
 * is worse: querying promotionType=BOGO makes every row echo the word "bogo"
 * somewhere, which let plain "SAVE $1.00" coupons through as BOGOs.
 */
export function isBogoText(text) {
  const t = text.toLowerCase();
  // No word boundary before "bogo": titles arrive as "Ramen BOGO*" and also
  // as "RamenBOGO*". The string is distinctive enough to match bare.
  if (/bogo|\bb1g1\b|buy\s*1\s*get\s*1/.test(t)) return true;
  // "buy ... free" in that order covers the long-form phrasing.
  return /\bbuy\b/.test(t) && /\bfree\b/.test(t);
}

/** A field whose value is literally a BOGO promotion type. */
function hasBogoType(obj) {
  return Object.values(obj).some(
    (v) => typeof v === 'string' && /^(bogo|b1g1|buyonegetone|buy one get one( free)?)$/i.test(v.trim()),
  );
}

function rowText(row) {
  return decodeEntities(
    [
      pick(row, TITLE_KEYS),
      pick(row, SAVINGS_KEYS),
      pick(row, BRAND_KEYS),
      pick(row, DETAIL_KEYS),
    ]
      .filter(Boolean)
      .join(' '),
  );
}

/**
 * Turn an arbitrary payload into deals, and report enough about what was seen
 * for the Action log to be diagnostic when the shape changes again.
 */
/** The array in an arbitrary payload most likely to be the list of records. */
export function selectRows(payload) {
  const scored = collectArrays(payload)
    .map((arr) => {
      const objs = arr.filter((v) => v && typeof v === 'object' && !Array.isArray(v));
      return { arr: objs, score: objs.filter((o) => pick(o, TITLE_KEYS)).length };
    })
    .filter((c) => c.score > 0)
    .sort((a, b) => b.score - a.score);
  return scored.length ? scored[0].arr : [];
}

/**
 * Weekly-ad titles carry the offer and footnote markers inline —
 * "Campari Tomatoes† BOGO*". Strip those so the name matches the catalogue.
 */
export function cleanTitle(title) {
  return decodeEntities(title)
    .replace(/\s*bogo\b\s*\*?/gi, ' ')
    .replace(/[†‡*]/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function normalise(payload, log = () => {}) {
  const report = { rows: 0, textBogo: 0, typedBogo: 0, skipped: [], keys: [] };
  const rows = selectRows(payload);
  if (!rows.length) return { deals: [], report };
  report.rows = rows.length;
  report.keys = Object.keys(rows[0] ?? {});

  // Publix tags rows with a digital-coupon id or a weekly-ad id. Knowing which
  // family came back is the difference between "the coupon gallery" and "the
  // weekly ad", and the counts say so at a glance.
  const has = (row, key) => {
    const found = Object.keys(row).find((k) => k.toLowerCase() === key);
    const value = found ? row[found] : null;
    return value !== null && value !== undefined && value !== '' && value !== 0;
  };
  report.withCouponId = rows.filter((r) => has(r, 'dcid')).length;
  report.withWeeklyAdId = rows.filter((r) => has(r, 'waid')).length;

  const qualifiers = new Map();
  for (const row of rows) {
    const q = pick(row, ['priceQualifier']) ?? '(none)';
    qualifiers.set(q, (qualifiers.get(q) ?? 0) + 1);
  }
  report.qualifiers = [...qualifiers.entries()].sort((a, b) => b[1] - a[1]).slice(0, 8);

  const textBogo = rows.filter((r) => isBogoText(rowText(r)));
  const typedBogo = rows.filter(hasBogoType);
  report.textBogo = textBogo.length;
  report.typedBogo = typedBogo.length;

  // Trust the row's own wording first. Only fall back to the API's labelling
  // when nothing reads like a BOGO, and never fall back to "everything".
  let source = textBogo;
  if (!source.length && typedBogo.length) {
    log('  no row text reads as BOGO; trusting the feed\'s own promotion type');
    source = typedBogo;
  }

  const kept = new Set(source);
  for (const row of rows) {
    if (kept.has(row)) continue;
    const title = decodeEntities(pick(row, TITLE_KEYS) ?? '');
    if (title && report.skipped.length < 5) report.skipped.push(title);
  }

  const deals = [];
  const seen = new Set();

  for (const row of source) {
    const title = decodeEntities(pick(row, TITLE_KEYS) ?? '');
    if (!title || title.length > 200) continue;
    const key = title.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);

    deals.push({
      id: pick(row, ID_KEYS) ?? key.replace(/[^a-z0-9]+/g, '-').slice(0, 60),
      title,
      brand: decodeEntities(pick(row, BRAND_KEYS) ?? '') || null,
      category: decodeEntities(pick(row, CATEGORY_KEYS) ?? '') || 'Digital coupon',
      savings: decodeEntities(pick(row, SAVINGS_KEYS) ?? '') || null,
    });
  }

  return { deals, report };
}

/** Only when the rows carry no end date: a display hint, not a guarantee. */
function nextWednesday(from) {
  const d = new Date(from);
  d.setUTCDate(d.getUTCDate() + ((3 - d.getUTCDay() + 7) % 7 || 7) - 1);
  return d.toISOString().slice(0, 10);
}
