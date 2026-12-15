// Spec 21: the app icon badge asks for permission on iPhone, once, from a tap.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { badgeState, isIos, showBadge } = await import('../assets/js/badge.js');
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const iphone = { hasBadge: true, hasNotification: true, ios: true, standalone: true };

test('iPhone: install first, then ask, then on or blocked', () => {
  assert.equal(badgeState({ ...iphone, standalone: false, permission: 'default' }), 'install');
  assert.equal(badgeState({ ...iphone, permission: 'default' }), 'off');
  assert.equal(badgeState({ ...iphone, permission: 'granted' }), 'on');
  assert.equal(badgeState({ ...iphone, permission: 'denied' }), 'blocked');
  assert.equal(badgeState({ ...iphone, hasBadge: false, permission: 'default' }), 'none');
});

test('other phones: no asking; on where badges work, hidden where they do not', () => {
  assert.equal(badgeState({ hasBadge: true, hasNotification: true, ios: false, permission: 'default' }), 'on');
  assert.equal(badgeState({ hasBadge: false, hasNotification: true, ios: false, permission: 'default' }), 'none');
});

test('iPhone and iPad are told apart from a Mac', () => {
  assert.equal(isIos({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)' }), true);
  assert.equal(isIos({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 5 }), true);
  assert.equal(isIos({ userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', maxTouchPoints: 0 }), false);
  assert.equal(isIos({ userAgent: 'Mozilla/5.0 (Linux; Android 15)' }), false);
});

test('showBadge sets a count once, clears at 0, and skips phones without badges', () => {
  const calls = [];
  const nav = { setAppBadge: (n) => (calls.push(n), Promise.resolve()), clearAppBadge: () => (calls.push(0), Promise.resolve()) };
  showBadge(3, nav);
  showBadge(3, nav);
  showBadge(0, nav);
  assert.deepEqual(calls, [3, 0]);
  showBadge(5, {});
});

test('wired in: List offer, Settings row hidden where no badge, offline shell', () => {
  const list = read('assets/js/views/list.js');
  assert.match(list, /shouldOffer\(\)/);
  assert.match(list, /Show what\\'s left on the app icon\?/);
  const settings = read('assets/js/views/settings.js');
  assert.match(settings, /hidden: \(\) => currentBadgeState\(\) === 'none'/);
  assert.match(settings, /PAGES\.filter\(\(p\) => !p\.hidden\?\.\(\)\)/);
  assert.match(read('sw.js'), /'assets\/js\/badge\.js'/);
  assert.doesNotMatch(read('assets/js/app.js'), /function appBadge/);
});
