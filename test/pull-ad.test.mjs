// Spec 23: pull the ad again when the daily job missed it.
import test from 'node:test';
import assert from 'node:assert/strict';

process.env.TZ = 'America/New_York';
const mem = new Map();
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
};

const { pullAd, keepGoodAd, hasWeeklyAd } = await import('../worker/src/publix-ad.js');
const { hasCurrentAd, betterFeed, pullAdNow, pulledAd } = await import('../assets/js/deals-data.js');

const row = (name, shop = 'Publix', valid_to = '2026-12-31T04:59:59+00:00') => ({ name, merchant_name: shop, valid_to, flyer_item_id: name.length });
const coupon = { id: 'c1', title: 'Buy any ONE (1) Smartwater, get ONE (1) FREE' };
const source = (rows, coupons = [coupon]) => async (url) => {
  const got = url.includes('/items/search') ? rows : coupons;
  if (got instanceof Error) throw got;
  return { items: got };
};
const now = new Date('2026-12-26T15:00:00Z');

test('the weekly ad and the coupons come together, Publix only, with the ad\'s own end date', async () => {
  const rows = [row('Cabot Cheese Bar† BOGO*'), row('Bertolli Sauce BOGO*'), row('Chips BOGO*', 'Winn-Dixie'), row('Ham')];
  const { payload } = await pullAd({ postal: '1', store: '111', now, getJson: source(rows) });
  assert.deepEqual(payload.deals.map((d) => d.title), ['Cabot Cheese Bar', 'Bertolli Sauce', coupon.title]);
  assert.equal(payload.validThrough, '2026-12-30');
  assert.equal(payload.partialError, null);
  assert.equal(hasWeeklyAd(payload), true);
});

test('an ad with no Publix rows is reported, and nothing at all is a failure', async () => {
  const { payload } = await pullAd({ postal: '1', now, getJson: source([row('Chips BOGO*', 'Winn-Dixie')]) });
  assert.equal(payload.count, 1);
  assert.match(payload.partialError, /weekly ad: reached it/);
  const none = await pullAd({ postal: '1', now, getJson: source(new Error('HTTP 500'), new Error('HTTP 500')) });
  assert.equal(none.payload, undefined);
  assert.equal(none.failures.length, 2);
});

const ad = (validThrough, updated = '2026-12-23T17:00:00Z') => ({ status: 'ok', updated, validThrough, deals: [{ title: 'Ham', category: 'Weekly ad' }] });
const coupons = { status: 'ok', updated: '2026-12-24T17:00:00Z', validThrough: '2026-12-29', partialError: 'weekly ad: reached it, but no Publix BOGO rows', deals: [{ title: 'Water', category: 'Digital coupon' }] };

test('coupons never replace an ad that still runs, but do replace one that ended', () => {
  const kept = keepGoodAd(ad('2026-12-26'), coupons, now);
  assert.equal(kept.deals[0].title, 'Ham');
  assert.match(kept.lastError, /no Publix/);
  assert.equal(keepGoodAd(ad('2026-12-25'), coupons, now), coupons);
  assert.equal(keepGoodAd(null, coupons, now), coupons);
  const next = ad('2027-01-01');
  assert.equal(keepGoodAd(ad('2026-12-30'), next, now), next);
});

test('coupons alone or an ended ad are not a current ad', () => {
  assert.equal(hasCurrentAd(coupons, now), false);
  assert.equal(hasCurrentAd(ad('2026-12-26'), now), true);
  assert.equal(hasCurrentAd(ad('2026-12-25'), now), false);
  assert.equal(hasCurrentAd({ status: 'unavailable', deals: [] }, now), false);
});

test('a running ad beats newer coupons; between two ads the newer wins', () => {
  const running = ad('2026-12-30');
  assert.equal(betterFeed(coupons, running, now), running);
  assert.equal(betterFeed(running, coupons, now), running);
  const newer = ad('2026-12-30', '2026-12-26T12:00:00Z');
  assert.equal(betterFeed(running, newer, now), newer);
  assert.equal(betterFeed(coupons, null, now), coupons);
});

const answer = (server) => {
  globalThis.fetch = async (url) => (String(url).endsWith('/ad') ? server() : Response.json(coupons));
};

test('Try Again: gets the ad and keeps it, or says why not', async () => {
  answer(() => Response.json(coupons));
  assert.deepEqual([(await pullAdNow(coupons)).reached, pulledAd()], [true, null]);

  answer(() => Response.json({ ...coupons, partialError: 'weekly ad: item search failed (HTTP 500)' }));
  assert.equal((await pullAdNow(coupons)).reached, false);

  answer(() => new Response('{}', { status: 502 }));
  assert.equal((await pullAdNow(coupons)).reached, false);

  answer(() => { throw new TypeError('offline'); });
  const offline = await pullAdNow(coupons);
  assert.equal(offline.reached, false);
  assert.equal(offline.feed.deals[0].title, 'Water');

  answer(() => Response.json(ad('2099-01-01')));
  const got = await pullAdNow(coupons);
  assert.equal(got.feed.deals[0].title, 'Ham');
  assert.equal(pulledAd().deals[0].title, 'Ham');
});
