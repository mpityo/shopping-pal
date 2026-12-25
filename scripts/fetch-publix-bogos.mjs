#!/usr/bin/env node
/**
 * Refresh data/bogos.json with this week's Publix BOGO deals.
 *
 * Runs in CI, not in the browser: Publix does not send CORS headers, so the
 * page cannot call them directly. The Action commits the JSON and GitHub Pages
 * serves it same-origin.
 *
 * Publix has no documented public API, and the endpoints its own site uses
 * move around. Rather than pinning one URL and one response shape, this tries
 * several candidates and normalises whatever JSON comes back by looking for
 * the largest array of objects that carry a title-ish field. If every
 * candidate fails it exits non-zero and leaves the existing file untouched,
 * so the site keeps showing the last good ad and flags it as stale.
 *
 * Usage:
 *   node scripts/fetch-publix-bogos.mjs [--store 1234] [--out data/bogos.json]
 *   node scripts/fetch-publix-bogos.mjs --fixture sample.json   # offline test
 */

import { writeFile, readFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { FLIPP, UA, feedPayload, fetchJson as getJson, keepGoodAd, normalise, pullAd, selectRows } from '../worker/src/publix-ad.js';

const args = parseArgs(process.argv.slice(2));
const STORE = args.store ?? process.env.PUBLIX_STORE_NUMBER ?? '';
const OUT = resolve(args.out ?? 'data/bogos.json');
/**
 * The postal code decides whether the weekly ad can be fetched at all, and it
 * is the single easiest thing to misconfigure — GitHub's settings page has
 * separate tabs for Secrets and Variables, and only one of them feeds `vars`.
 * Accept the obvious near-misses and say which one was found, so a silent
 * "only 7 coupons" result cannot happen without an explanation in the log.
 */
const POSTAL_VARS = [
  'PUBLIX_POSTAL_CODE',
  'PUBLIC_POSTAL_CODE',
  'POSTAL_CODE',
  'PUBLIX_ZIP',
  'ZIP_CODE',
];

function resolvePostal() {
  if (args.postal) return { value: String(args.postal).trim(), from: '--postal' };
  for (const name of POSTAL_VARS) {
    const value = (process.env[name] ?? '').trim();
    if (value) return { value, from: name };
  }
  return { value: '', from: null };
}

const { value: POSTAL, from: POSTAL_FROM } = resolvePostal();
const TIMEOUT_MS = 20_000;

/**
 * Probe list for `--discover`.
 *
 * The one endpoint that answers ignores `promotionType` and returns the whole
 * digital-coupon gallery, and its rows carry a `waId` (weekly-ad id) next to
 * `dcId` (digital-coupon id) — so the weekly ad is plausibly reachable from
 * the same service under different parameters. Guessing one URL per CI run is
 * slow; this tries the lot in a single run and reports what each returns, so
 * the working combination can be picked out of one log.
 */
const PROBES = [
  ['v4 savings, no filter', (s) => `https://services.publix.com/api/v4/savings?pageSize=500&page=1${q(s)}`],
  ['v4 savings, weeklyad type', (s) => `https://services.publix.com/api/v4/savings?promotionType=WeeklyAd&pageSize=500${q(s)}`],
  ['v4 savings, savingsType', (s) => `https://services.publix.com/api/v4/savings?savingsType=WeeklyAd&pageSize=500${q(s)}`],
  ['v4 savings, BOGO+weeklyad', (s) => `https://services.publix.com/api/v4/savings?promotionType=BOGO&savingsType=WeeklyAd&pageSize=500${q(s)}`],
  ['v4 weeklyad', (s) => `https://services.publix.com/api/v4/weeklyad?pageSize=500${q(s)}`],
  ['v4 weeklyad items', (s) => `https://services.publix.com/api/v4/weeklyad/items?pageSize=500${q(s)}`],
  ['v4 savings/weeklyad', (s) => `https://services.publix.com/api/v4/savings/weeklyad?pageSize=500${q(s)}`],
  ['v3 savings', (s) => `https://services.publix.com/api/v3/savings?pageSize=500${q(s)}`],
  ['v2 weeklyad', (s) => `https://services.publix.com/api/v2/weeklyad?pageSize=500${q(s)}`],
  ['v1 weeklyads', (s) => `https://services.publix.com/api/v1/weeklyads${q(s, '?')}`],
  ['v4 savings page 2', (s) => `https://services.publix.com/api/v4/savings?pageSize=500&page=2${q(s)}`],
];

function q(store, lead = '&') {
  return store ? `${lead}storeNumber=${encodeURIComponent(store)}` : '';
}

/**
 * Pages to fetch as HTML rather than JSON.
 *
 * Round one proved services.publix.com/api/*\/savings is a digital-coupon
 * service that ignores every filter parameter — 182 coupon rows, zero
 * weekly-ad rows, identical for every combination tried. The weekly ad is not
 * behind that host at all, so guessing more paths there is pointless.
 *
 * What is worth knowing instead: which platform renders the weekly ad page.
 * Grocery circulars are usually served by a third party, and the page's own
 * script and iframe hosts give that away in one fetch.
 */
const HTML_PROBES = [
  ['weekly ad page', () => 'https://www.publix.com/savings/weekly-ad'],
  ['weekly ad, BOGO tab', () => 'https://www.publix.com/savings/weekly-ad/bogo'],
];

/** Ad platforms that commonly back grocery circulars, keyed off a postal code. */
const POSTAL_PROBES = [
  [
    'flipp item search',
    (zip) => `https://backflipp.wishabi.com/flipp/items/search?locale=en-us&postal_code=${zip}&q=bogo`,
  ],
  [
    'flipp merchants',
    (zip) => `https://backflipp.wishabi.com/flipp/merchants?locale=en-us&postal_code=${zip}`,
  ],
];

async function getText(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { accept: 'text/html,application/xhtml+xml', 'user-agent': UA },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status} ${res.statusText}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Report what a page is built from: embedded state blobs, and the external
 * hosts it pulls scripts and frames from. That is what identifies the ad
 * platform, which is the thing actually worth knowing.
 */
function describeHtml(html) {
  const lines = [];
  lines.push(`  ${html.length} bytes of HTML`);

  for (const marker of ['__NEXT_DATA__', '__INITIAL_STATE__', '__NUXT__', 'application/ld+json']) {
    const at = html.indexOf(marker);
    if (at >= 0) lines.push(`  contains ${marker} at offset ${at}`);
  }

  const hosts = new Map();
  for (const m of html.matchAll(/(?:src|href)="https?:\/\/([^/"]+)/gi)) {
    const host = m[1].toLowerCase();
    if (host.endsWith('publix.com')) continue;
    hosts.set(host, (hosts.get(host) ?? 0) + 1);
  }
  const external = [...hosts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 12);
  if (external.length) {
    lines.push(`  external hosts: ${external.map(([h, n]) => `${h}×${n}`).join(', ')}`);
  }

  const interesting = new Set();
  for (const m of html.matchAll(/https?:\/\/[^"'\s<>]*(?:weekly|circular|flipp|wishabi|savings|promo)[^"'\s<>]*/gi)) {
    if (m[0].length < 200) interesting.add(m[0]);
  }
  for (const url of [...interesting].slice(0, 10)) lines.push(`  url: ${url}`);

  return lines;
}

/**
 * Try every probe and report what came back, without writing the feed.
 * Read the Action log, pick the endpoint that carries the weekly ad, and move
 * it into CANDIDATES in worker/src/publix-ad.js.
 */
async function discover() {
  log(`discovery mode${STORE ? ` for store #${STORE}` : ' (no store number set!)'}`);
  for (const [name, build] of PROBES) {
    const url = build(STORE);
    try {
      const json = await getJson(url);
      const { deals, report } = normalise(json);
      log(`\n${name}`);
      log(`  ${url}`);
      describe(name, report);
      log(`  would yield ${deals.length} BOGO deal(s)`);
      for (const d of deals.slice(0, 3)) log(`  sample: ${d.title.slice(0, 88)}`);
    } catch (err) {
      log(`\n${name}\n  ${url}\n  → ${err.message}`);
    }
  }
  for (const [name, build] of HTML_PROBES) {
    const url = build();
    log(`\n${name}\n  ${url}`);
    try {
      const html = await getText(url);
      for (const line of describeHtml(html)) log(line);
    } catch (err) {
      log(`  → ${err.message}`);
    }
  }

  if (POSTAL) {
    for (const [name, build] of POSTAL_PROBES) {
      const url = build(encodeURIComponent(POSTAL));
      log(`\n${name}\n  ${url}`);
      try {
        const json = await getJson(url);
        const { deals, report } = normalise(json);
        describe(name, report);
        log(`  would yield ${deals.length} BOGO deal(s)`);
        for (const d of deals.slice(0, 5)) log(`  sample: ${d.title.slice(0, 88)}`);
      } catch (err) {
        log(`  → ${err.message}`);
      }
    }
    await discoverFlyers(encodeURIComponent(POSTAL));
  } else {
    log('\nNo postal code set, so the third-party circular platforms were not probed.');
    log('Set PUBLIX_POSTAL_CODE (or pass it to the workflow) to include them.');
  }

  log('\nDiscovery complete.');
}

/**
 * The routes to the weekly ad besides the plain "bogo" search: other search
 * words, and the flyers themselves with their items.
 */
async function discoverFlyers(zip) {
  for (const word of ['bogo', 'publix', 'publix bogo', 'publix weekly ad']) {
    try {
      const rows = selectRows(await getJson(`${FLIPP}/items/search?locale=en-us&postal_code=${zip}&q=${encodeURIComponent(word)}`));
      const shops = new Map();
      for (const r of rows) shops.set(r.merchant_name ?? r.merchant, (shops.get(r.merchant_name ?? r.merchant) ?? 0) + 1);
      log(`\nsearch "${word}": ${rows.length} rows, ${JSON.stringify([...shops].slice(0, 12))}`);
      if (rows[0]) {
        const text = Object.entries(rows[0]).filter(([k]) => !/url|logo/.test(k));
        log(`  first row: ${JSON.stringify(Object.fromEntries(text)).slice(0, 900)}`);
      }
    } catch (err) {
      log(`\nsearch "${word}" → ${err.message}`);
    }
  }
  try {
    const flyers = selectRows(await getJson(`${FLIPP}/flyers?locale=en-us&postal_code=${zip}`));
    const mine = flyers.filter((f) => /publix/i.test(`${f.merchant} ${f.name}`));
    log(`\nflyers: ${flyers.length} in the area, ${mine.length} from Publix`);
    for (const f of mine) {
      log(`  ${JSON.stringify(f).slice(0, 700)}`);
      try {
        const payload = await getJson(`${FLIPP}/flyers/${f.id}?locale=en-us&postal_code=${zip}`);
        const items = selectRows(payload);
        log(`  keys: ${Object.keys(payload).join(', ')} | ${items.length} items`);
        const bogo = items.filter((i) => /bogo|buy (1|one)/i.test(JSON.stringify(i)));
        log(`  ${bogo.length} mention BOGO`);
        for (const i of [...items.slice(0, 2), ...bogo.slice(0, 4)]) log(`  item: ${JSON.stringify(i).slice(0, 700)}`);
      } catch (err) {
        log(`  flyer ${f.id} → ${err.message}`);
      }
    }
  } catch (err) {
    log(`\nflyers → ${err.message}`);
  }
}

async function main() {
  if (args.discover) {
    await discover();
    return;
  }

  if (args.fixture) {
    const raw = await readFile(resolve(args.fixture), 'utf8');
    const { deals, report } = normalise(JSON.parse(raw));
    describe('fixture', report);
    await publish(feedPayload(deals, { store: STORE, source: `fixture:${args.fixture}` }));
    return;
  }

  if (!STORE) {
    log(
      'WARNING: no store number set. The weekly-ad BOGOs are per-store, so ' +
        'without one this may only return national offers. Set a repository ' +
        'variable PUBLIX_STORE_NUMBER (Settings → Secrets and variables → ' +
        'Actions → Variables).',
    );
    console.log('::warning title=No Publix store number::Set the PUBLIX_STORE_NUMBER repository variable for store-specific BOGOs.');
  }

  if (POSTAL) {
    log(`fetching the weekly ad for postal code ${POSTAL} (from ${POSTAL_FROM})`);
  } else {
    log('WARNING: no postal code, so the weekly ad — most of the BOGOs — was skipped.');
    log(`  Looked for: ${POSTAL_VARS.join(', ')}`);
    log('  Set it under Settings → Secrets and variables → Actions → the');
    log('  *Variables* tab (not Secrets), named PUBLIX_POSTAL_CODE.');
    console.log(
      '::warning title=No postal code::The weekly-ad BOGOs were skipped. Add a repository *variable* named PUBLIX_POSTAL_CODE.',
    );
  }

  const { payload, failures } = await pullAd({ postal: POSTAL, store: STORE, log, onReport: describe });
  if (!payload) {
    await recordFailure(failures);
    return;
  }
  // One source answering is not success: the weekly ad is the bulk of the
  // BOGOs and the coupon gallery is a handful.
  if (failures.length) {
    console.log(`::warning title=Publix BOGO refresh incomplete::${failures.join('; ')}`);
  }
  const kept = keepGoodAd(await readFeed(), payload);
  if (kept !== payload) log(`keeping the ${kept.count} deals already in the feed, good through ${kept.validThrough}`);
  await publish(kept);
}

/** Print what a payload actually looked like, so the log is diagnostic. */
function describe(name, report) {
  log(
    `  ${name}: ${report.rows} rows | ${report.textBogo} read as BOGO | ` +
      `${report.typedBogo} typed BOGO`,
  );
  if (report.keys.length) log(`  fields: ${report.keys.slice(0, 16).join(', ')}`);
  if (report.withCouponId || report.withWeeklyAdId) {
    log(`  ids: ${report.withCouponId} digital-coupon, ${report.withWeeklyAdId} weekly-ad`);
  }
  if (report.qualifiers?.length) {
    log(`  priceQualifier: ${report.qualifiers.map(([q, n]) => `${q}×${n}`).join(', ')}`);
  }
  for (const title of report.skipped) log(`  skipped (not a BOGO): ${title.slice(0, 90)}`);
}

// ── Output ───────────────────────────────────────────────────────────────

async function publish(payload) {
  if (args['dry-run']) {
    console.log(JSON.stringify(payload, null, 2).slice(0, 2000));
    log(`dry run — would write ${payload.count} deals to ${OUT}`);
    return;
  }

  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  log(`wrote ${payload.count} deals to ${OUT}`);
}

async function readFeed() {
  try {
    return JSON.parse(await readFile(OUT, 'utf8'));
  } catch {
    return null; // first run, or the file was never written
  }
}

/**
 * A failed refresh is recorded rather than thrown away: the previously fetched
 * deals are kept (the app flags them as stale on its own) and the attempt is
 * stamped so it is obvious from the site — and from the JSON — that the feed
 * stopped updating. The job stays green so a broken endpoint does not mail out
 * a failure every single day; it emits a CI warning instead.
 */
async function recordFailure(failures) {
  const detail = failures.join('; ');
  const existing = await readFeed();

  const payload = {
    ...(existing ?? { status: 'unavailable', updated: null, store: null, deals: [] }),
    lastAttempt: new Date().toISOString(),
    lastError: detail,
  };

  console.error('Could not refresh the Publix BOGO feed. Tried:');
  for (const f of failures) console.error(`  • ${f}`);
  console.error(
    'Keeping whatever was already in the feed. The site marks it stale, and ' +
      'deals can still be added by hand in the app.\n' +
      'If Publix changed their endpoints, update CANDIDATES in worker/src/publix-ad.js.',
  );
  console.log(`::warning title=Publix BOGO refresh failed::${detail}`);

  if (args['dry-run']) return;
  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
}

function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) continue;
    const key = arg.slice(2);
    const next = argv[i + 1];
    if (!next || next.startsWith('--')) out[key] = true;
    else {
      out[key] = next;
      i++;
    }
  }
  return out;
}

function log(message) {
  console.log(`[bogos] ${message}`);
}

main().catch((err) => {
  console.error(`[bogos] unexpected failure: ${err.stack ?? err.message}`);
  process.exitCode = 1;
});
