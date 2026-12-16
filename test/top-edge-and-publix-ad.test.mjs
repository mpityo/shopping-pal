// The large title clears the iPhone status bar, and Open the Publix Ad opens
// from the tap itself (Dec 16, 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { publixAdHref, PUBLIX_AD_URL } = await import('../assets/js/publix-ad.js');
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
const ANDROID = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Mobile Safari/537.36';

test('iPhone and desktop get the weekly ad page itself', () => {
  assert.equal(publixAdHref(IPHONE), PUBLIX_AD_URL);
  assert.equal(publixAdHref(''), PUBLIX_AD_URL);
  assert.match(PUBLIX_AD_URL, /^https:\/\/www\.publix\.com\/savings\/weekly-ad$/);
});

test('Android opens the Publix app at the ad, and the page when the app is missing', () => {
  const href = publixAdHref(ANDROID);
  assert.match(href, /^intent:\/\/www\.publix\.com\/savings\/weekly-ad#Intent;/);
  assert.match(href, /;scheme=https;/);
  assert.match(href, /;package=com\.publix\.main;/);
  assert.match(href, /;S\.browser_fallback_url=https%3A%2F%2Fwww\.publix\.com%2Fsavings%2Fweekly-ad;end$/);
});

test('the ad is a real link in the sheet, not window.open after the sheet closes', () => {
  const deals = read('assets/js/views/deals.js');
  assert.match(deals, /label: 'Open the Publix Ad', href: publixAdHref\(navigator\.userAgent\)/);
  assert.doesNotMatch(deals, /window\.open\(/);
  const sheet = read('assets/js/views/sheet.js');
  assert.match(sheet, /a\.href\s*\?\s*h\(\s*'a',/);
  assert.match(sheet, /target: '_blank'/);
  assert.match(read('assets/css/app.css'), /\.ios-row--link \{\s*text-decoration: none;/);
});

test('main gets the status bar space unless a banner above it shows', () => {
  const css = read('assets/css/app.css');
  // The old rule matched hidden banners too, so main never cleared the status bar.
  assert.doesNotMatch(css, /#status-banner \+ #save-banner \+ main \{/);
  assert.doesNotMatch(css, /#status-banner \+ #save-banner,/);
  assert.match(css, /main \{\s*padding: calc\(env\(safe-area-inset-top\) \+ 0\.75rem\) 0 2rem;/);
  assert.match(css, /#status-banner:not\(\[hidden\]\) \+ #save-banner \+ main,/);
  assert.match(css, /#save-banner:not\(\[hidden\]\) \+ main \{/);
});

test('on the iPhone Home Screen app the title starts clear of the frosted status bar', () => {
  const css = read('assets/css/app.css');
  const block = css.slice(css.indexOf('@media (display-mode: standalone) {\n  html:not(.android) body::before'));
  assert.ok(block.length > 0);
  assert.match(block, /height: env\(safe-area-inset-top\);\s*background: var\(--paper\);/);
  assert.match(block, /html:not\(\.android\) main \{\s*padding-top: calc\(env\(safe-area-inset-top\) \+ 1\.25rem\);/);
});
