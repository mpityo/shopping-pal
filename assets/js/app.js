import { h, clear, toast } from './util.js';
import * as store from './store.js';
import * as sync from './sync.js';
import { betterFeed, hasCurrentAd, loadDeals, pullAdNow, pulledAd } from './deals-data.js';
import { renderList } from './views/list.js';
import { renderInStore } from './views/in-store.js';
import { findStoreHere } from './views/store-picker.js';
import { installEdgeSwipe, standalone } from './swipe-back.js';
import { showBadge } from './badge.js';
import { renderBrowse } from './views/browse.js';
import { renderDeals } from './views/deals.js';
import { renderTrends } from './views/trends.js';
import { renderSettings } from './views/settings.js';
import { openImporter } from './views/receipts.js';
import { openHandoff } from './views/handoff.js';
import { decodeHandoff } from './handoff.js';
import { badgeCount } from './list-logic.js';
import { withTransition } from './motion.js';

// Route ids are unchanged from Shopping Pal so saved links and invites work.
const ROUTES = [
  { id: 'list', label: 'List', icon: 'list', render: renderList },
  { id: 'browse', label: 'Items', icon: 'items', render: renderBrowse },
  { id: 'deals', label: 'Deals', icon: 'deals', render: renderDeals },
  { id: 'trends', label: 'Trends', icon: 'trends', render: renderTrends },
  { id: 'settings', label: 'Settings', render: renderSettings, sheet: true },
];

const ICONS = {
  list: '<svg viewBox="0 0 24 22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="5" cy="5" r="2.2" fill="currentColor" stroke="none"/><circle cx="5" cy="11" r="2.2" fill="currentColor" stroke="none"/><circle cx="5" cy="17" r="2.2" fill="currentColor" stroke="none"/><path d="M10 5h11M10 11h11M10 17h11"/></svg>',
  items: '<svg viewBox="0 0 24 22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="10" cy="10" r="6.5"/><path d="M15 15l5 5"/></svg>',
  deals: '<svg viewBox="0 0 24 22" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M3 11V3h8l10 10-8 8z"/><circle cx="7.5" cy="7.5" r="1.6" fill="currentColor"/></svg>',
  trends: '<svg viewBox="0 0 24 22" fill="currentColor"><rect x="3" y="11" width="4.5" height="9" rx="1.4"/><rect x="9.8" y="4" width="4.5" height="16" rx="1.4"/><rect x="16.5" y="8" width="4.5" height="12" rx="1.4"/></svg>',
};

/** The tab Settings was opened from, so Done goes back there. */
let lastTab = 'list';

/** When the ad was last pulled from this phone, so automatic tries are spaced. */
let lastAdTry = 0;
const AD_RETRY_MS = 30 * 60_000;
const AD_REREAD_MS = 10 * 60_000;

const ctx = {
  route: 'list',
  deals: { status: 'unavailable', deals: [] },
  /** True while the ad is being pulled again, so Deals can say so (spec 23). */
  pullingAd: false,
  /** Pull the ad again. `quiet` is the automatic try, which says nothing. */
  async refreshAd({ quiet = false } = {}) {
    if (ctx.pullingAd) return;
    ctx.pullingAd = true;
    lastAdTry = Date.now();
    // The automatic try waits for typing to stop, like live sync does.
    const redraw = quiet ? renderRemote : render;
    if (ctx.route === 'deals') redraw();
    const { feed, reached } = await pullAdNow(ctx.deals);
    ctx.pullingAd = false;
    const changed = feed.updated !== ctx.deals.updated;
    ctx.deals = feed;
    if (changed || ctx.route === 'deals') redraw();
    if (quiet) return;
    if (hasCurrentAd(feed)) toast(`The ad is in: ${feed.deals.length} deals`);
    else toast(reached ? 'This week’s ad isn’t posted yet' : 'Couldn’t reach the ad. Try again in a minute.');
  },
  go(route) {
    if (!ROUTES.some((r) => r.id === route)) route = 'list';
    location.hash = `#/${route}`;
  },
  rerender(opts) {
    render(opts);
  },
  /** Settings is its own history entry, so Android's back closes it too. */
  openSettings() {
    location.hash = '#/settings';
  },
  closeSettings() {
    if (history.state?.fromTab) history.back();
    else ctx.go(lastTab);
  },
  /** Each Settings row opens its own page (spec 07), one history step deeper. */
  openSettingsPage(id) {
    location.hash = `#/settings?p=${encodeURIComponent(id)}`;
  },
  closeSettingsPage() {
    if (history.state?.fromSettings) history.back();
    else {
      history.replaceState(null, '', `${location.pathname}#/settings`);
      render();
      window.scrollTo({ top: 0 });
    }
  },
  /** In-store mode is its own history entry too (spec 06), and is remembered until Done or Finish. */
  startShopping() {
    store.setPref('inStore', true);
    // Spec 19: the other phone sees "Matt is shopping. Add anything now."
    if (sync.isLive()) store.setShopping(true);
    location.hash = '#/list?shop';
    // Spec 10: a saved store within 400 m becomes this trip's store.
    findStoreHere();
  },
  leaveShopping() {
    if (store.getState().prefs.inStore) store.setPref('inStore', false);
    store.setShopping(false);
    if (!shopping()) return;
    if (history.state?.fromTab) history.back();
    else {
      history.replaceState(null, '', `${location.pathname}#/list`);
      render();
    }
  },
  initial() {
    const first = store.people()[0];
    const name = first ? store.personName(first.id) : '';
    return name && !/^Person \d+$/.test(name) ? name.trim()[0].toUpperCase() : '';
  },
};

const app = document.getElementById('app');
/** The iPhone swipe back, where it is on; told after each draw whether the page has a Back. */
let swipe = null;
const navHost = document.getElementById('nav');
const syncHost = document.getElementById('status-banner');

/** In-store mode: the List's route with `?shop` (spec 06). */
function shopping() {
  return currentRoute() === 'list' && hashParams().has('shop');
}

function currentRoute() {
  const match = /^#\/(\w+)/.exec(location.hash);
  const id = match?.[1];
  return ROUTES.some((r) => r.id === id) ? id : 'list';
}

// ── Render ───────────────────────────────────────────────────────────────

/**
 * Entering and leaving the store crossfade (spec 20) where the phone has
 * View Transitions; everything else just draws.
 */
let drawnInStore = null;
function render(opts = {}) {
  const inStore = shopping();
  const changed = drawnInStore !== null && inStore !== drawnInStore;
  drawnInStore = inStore;
  if (changed) withTransition(() => draw(opts));
  else draw(opts);
}

function draw(opts = {}) {
  ctx.route = currentRoute();
  const route = ROUTES.find((r) => r.id === ctx.route);

  if (!route.sheet) lastTab = route.id;
  const inStore = shopping();
  document.body.classList.toggle('in-sheet', Boolean(route.sheet));
  document.body.classList.toggle('in-store', inStore);
  themeColor(inStore);
  wakeLock(inStore);
  renderNav();
  renderSyncStatus();
  renderSaveBanner();

  const active = document.activeElement;
  const focusId = opts.focus ?? (active?.id || null);
  const selectionStart = active?.selectionStart ?? null;

  clear(app);
  app.append(inStore ? renderInStore(ctx) : route.render(ctx));

  if (focusId) {
    const next = document.getElementById(focusId);
    if (next) {
      next.focus({ preventScroll: true });
      if (selectionStart != null && next.setSelectionRange && next.type !== 'number') {
        try {
          next.setSelectionRange(selectionStart, selectionStart);
        } catch {
          /* not a text input — nothing to restore */
        }
      }
    }
  }

  document.title = inStore ? 'In Store · Cartload' : route.id === 'list' ? 'Cartload' : `${route.label} · Cartload`;
  swipe?.sync();
}

/** In-store mode is always dark (rubber), so the status bar is too. */
function themeColor(inStore) {
  for (const meta of document.querySelectorAll('meta[name="theme-color"]')) {
    meta.dataset.color ??= meta.content;
    meta.content = inStore ? '#151817' : meta.dataset.color;
  }
}

// ── Keep the screen on in the store (spec 06) ────────────────────────────

let lock = null;
let pending = null; // the request on its way, if any
async function wakeLock(on) {
  if (pending) await pending.catch(() => {});
  try {
    if (on && !lock && 'wakeLock' in navigator && document.visibilityState === 'visible') {
      pending = navigator.wakeLock.request('screen');
      lock = await pending;
      lock.addEventListener('release', () => {
        lock = null;
      });
    } else if (!on && lock) {
      await lock.release();
      lock = null;
    }
  } catch {
    // Not allowed here (low battery, an old browser): the shop goes on.
    lock = null;
  } finally {
    pending = null;
  }
}
// The phone lets go of the lock when the app is put away; take it again on return.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') wakeLock(shopping());
});

function renderNav() {
  // Spec 19: once a shop starts, the badge says what's left, on the tab and the app icon.
  const listCount = badgeCount(store.listEntries(), store.getState().prefs.inStore);
  showBadge(listCount);
  clear(navHost).append(
    ...ROUTES.filter((route) => !route.sheet).map((route) => {
      const icon = h('span', { class: 'tab__icon', 'aria-hidden': 'true' });
      icon.innerHTML = ICONS[route.icon];
      const badge =
        route.id === 'list' && listCount ? h('span', { class: 'tab__count' }, String(listCount)) : null;
      return h(
        'button',
        {
          class: 'tab',
          type: 'button',
          'aria-current': ctx.route === route.id ? 'page' : null,
          onClick: () => ctx.go(route.id),
        },
        icon,
        h('span', { class: 'tab__label' }, route.label),
        badge,
      );
    }),
  );
}

/**
 * Sync status shows only when something needs attention. A list that is in
 * sync (or not shared at all) needs no banner.
 */
function renderSyncStatus() {
  if (!syncHost) return;
  const status = sync.getStatus();
  clear(syncHost);
  const labels = {
    locked: 'This phone needs the invite link to open the shared list.',
    offline: 'Offline. Changes are saved here and sent when you’re back online.',
    error: 'The shared list couldn’t sync.',
  };
  const text = labels[status.state];
  syncHost.hidden = !text || ctx.route === 'settings';
  if (!text) return;
  syncHost.append(
    h(
      'button',
      { class: 'status-pill', type: 'button', title: status.message || '', onClick: () => ctx.openSettings() },
      text,
    ),
  );
}

/**
 * A failed save is shown until a save works, not as a toast that vanishes:
 * the app keeps working from memory, so without this the first sign of a
 * full phone would be a lost trip after the tab is closed.
 */
function renderSaveBanner() {
  const host = document.getElementById('save-banner');
  if (!host) return;
  const { ok } = store.saveStatus();
  host.hidden = ok;
  clear(host);
  if (ok) return;
  host.append(
    h(
      'div',
      { class: 'notice notice--warn', role: 'alert' },
      h('strong', {}, 'Couldn’t save to this phone'),
      'Its storage may be full. Changes are kept until this page closes. Export a backup now so nothing is lost.',
      h(
        'div',
        { class: 'btn-row' },
        h('button', { class: 'btn btn--primary', type: 'button', onClick: () => ctx.openSettings() }, 'Go to Backups'),
        h(
          'button',
          {
            class: 'btn btn--ghost',
            type: 'button',
            onClick: () => {
              toast(store.persist() ? 'Saved' : 'Still could not save');
              renderSaveBanner();
            },
          },
          'Try Again',
        ),
      ),
    ),
  );
}

// ── Shared lists ─────────────────────────────────────────────────────────

function hashParams() {
  const raw = location.hash.split('?')[1];
  return new URLSearchParams(raw || '');
}

/**
 * Adopt the key from an invite link.
 *
 * The key is deliberately left in the address bar afterwards. It is the
 * credential, and stripping it would break Add to Home Screen: an installed
 * iOS web app gets its own storage container, so it has to receive the key
 * through the URL it was installed from rather than from Safari's storage.
 */
function consumeInviteKey() {
  const key = hashParams().get('k');
  if (!key) return false;
  const adopted = sync.adoptKey(key);
  if (adopted) toast('Opening the shared list…');
  return adopted;
}

/**
 * A `?share=` payload in the hash replaces the working list, so it asks first
 * rather than silently overwriting whatever the other person had going.
 */
function consumeSharedList() {
  const params = hashParams();
  const payload = params.get('share');
  if (!payload) return;

  // Drop only the share payload; an invite key in the same hash must survive.
  const key = params.get('k');
  history.replaceState(null, '', `${location.pathname}#/list${key ? `?k=${key}` : ''}`);

  const hasList = store.listCount() > 0;
  if (hasList && !confirm('Open the shared list? This replaces the list currently in this browser.')) {
    return;
  }
  try {
    store.clearList();
    const { applied, total } = store.decodeAndApplyList(payload);
    toast(
      applied === total
        ? `Shared list loaded: ${applied} items`
        : `Loaded ${applied} of ${total} items (${total - applied} are not in this catalog)`,
    );
  } catch {
    toast('That shared link couldn’t be read');
  }
}

/**
 * Items offered by another app, such as the nutrition app (spec 17). They are
 * shown on a confirm sheet; nothing is added until someone says so.
 */
function consumeHandoff() {
  const params = hashParams();
  const payload = params.get('add');
  if (!payload) return;

  // Drop only the offer, so a reload doesn't ask again; keep an invite key.
  const key = params.get('k');
  history.replaceState(null, '', `${location.pathname}#/list${key ? `?k=${key}` : ''}`);

  const offer = decodeHandoff(payload);
  if (!offer) {
    toast('That link didn’t have any items Cartload could read');
    return;
  }
  openHandoff(ctx, offer);
}

/**
 * Collect a receipt shared in from Android.
 *
 * The share arrives as a POST, which only the service worker can receive; it
 * parks the file in a cache and redirects here with a ticket. Claim it, clear
 * it, and open the importer — the file is deleted whether or not the import
 * goes ahead, so nothing lingers on the device.
 */
async function consumeSharedReceipt() {
  const ticket = hashParams().get('receipt');
  if (!ticket) return;

  // Strip the ticket immediately: a reload should not re-run the import.
  history.replaceState(null, '', `${location.pathname}#/trends`);

  if (ticket === 'failed') {
    toast('That share did not contain anything readable');
    return;
  }

  try {
    const cache = await caches.open('shopping-pal-shared');
    const key = new URL(`shared/${ticket}`, new URL('./', location.href)).href;
    const response = await cache.match(key);
    if (!response) {
      toast('That shared receipt could not be found');
      return;
    }
    await cache.delete(key);

    const kind = response.headers.get('x-share-kind');
    if (kind === 'text') {
      openImporter(ctx, { initialText: await response.text() });
      return;
    }
    const type = response.headers.get('content-type') || 'application/octet-stream';
    const name = decodeURIComponent(response.headers.get('x-share-filename') || 'receipt');
    const file = new File([await response.blob()], name, { type });
    openImporter(ctx, { initialFile: file });
  } catch (err) {
    toast(`Could not open the shared receipt: ${err.message}`);
  }
}

// ── Boot ─────────────────────────────────────────────────────────────────

window.addEventListener('hashchange', (event) => {
  // Remember that Settings was opened from inside the app, so Done can go
  // back one step instead of adding another history entry.
  const old = new URL(event.oldURL).hash;
  if (/#\/settings/.test(location.hash) && !/#\/settings/.test(old)) {
    history.replaceState({ fromTab: true }, '');
  }
  // A Settings page opened from the Settings list, so Back steps back to it.
  if (SETTINGS_PAGE.test(location.hash) && /^#\/settings\/?$/.test(old)) {
    history.replaceState({ fromSettings: true }, '');
  }
  // In-store mode, likewise, so Done steps back to the List.
  if (SHOP_HASH.test(location.hash) && !SHOP_HASH.test(old)) {
    history.replaceState({ fromTab: true }, '');
  }
  // Leaving the store by the system back counts as Done (spec 19).
  if (SHOP_HASH.test(old) && !SHOP_HASH.test(location.hash)) {
    if (store.getState().prefs.inStore) store.setPref('inStore', false);
    store.setShopping(false);
  }
  if (consumeInviteKey()) openShared();
  consumeSharedList();
  consumeSharedReceipt();
  render();
  consumeHandoff();
  window.scrollTo({ top: 0 });
});

/**
 * A change from another phone must not yank the page out from under someone.
 * While they are typing or have a dialog open it waits; otherwise it redraws
 * in place, keeping the scroll position, so a check-off in the next aisle
 * doesn't jump the list.
 */
let remotePending = false;

function busy() {
  const active = document.activeElement;
  const typing =
    active &&
    app.contains(active) &&
    (active.tagName === 'TEXTAREA' ||
      active.tagName === 'SELECT' ||
      (active.tagName === 'INPUT' && !['checkbox', 'radio', 'button', 'submit'].includes(active.type)));
  return Boolean(typing || document.querySelector('dialog[open]'));
}

function renderRemote() {
  if (busy()) {
    remotePending = true;
    return;
  }
  remotePending = false;
  const y = window.scrollY;
  render({ focus: null });
  window.scrollTo({ top: y });
}

function flushRemote() {
  // Let focus settle first: tabbing between two fields is not "done typing".
  if (remotePending) setTimeout(() => remotePending && renderRemote(), 0);
}
document.addEventListener('focusout', flushRemote);
document.addEventListener('close', flushRemote, true);

store.subscribe((state, meta = {}) => {
  if (meta.remote) {
    renderRemote();
    return;
  }
  remotePending = false;
  render();
  // Live sync watches the store itself and sends each change as it happens.
});

sync.subscribe(() => renderSyncStatus());

const SHOP_HASH = /^#\/list\?(?:.*&)?shop(?:&|=|$)/;
const SETTINGS_PAGE = /^#\/settings\?(?:.*&)?p=/;

// Reopening the app mid-shop goes back to in-store mode until Done or Finish.
if (store.getState().prefs.inStore && currentRoute() === 'list' && !location.hash.includes('?')) {
  history.replaceState(null, '', `${location.pathname}#/list?shop`);
}

consumeInviteKey();
consumeSharedList();
render();
consumeSharedReceipt();
consumeHandoff();

// The iPhone swipe back (spec 06): in the Home Screen app only. In a Safari
// tab Safari's own swipe does it, and on Android it would fight the system's
// back gesture. (overflow-x: clip, which keeps the slid page from widening
// the screen, is iOS 16+.)
if (standalone() && !document.documentElement.classList.contains('android') && globalThis.CSS?.supports?.('overflow-x', 'clip')) {
  swipe = installEdgeSwipe({ root: app });
}

// Open the shared list: either from a key just handed over by an invite link,
// or one this device already had.
sync.startLive().then((opened) => {
  if (opened) return;
  if (sync.needsUnlock()) {
    toast('The shared list needs its invite link on this device', {
      action: 'Open',
      onAction: () => ctx.openSettings(),
    });
  }
});

// The List shows a deals row; the toast that used to cover the page is gone.
let lastAdRead = Date.now();
loadDeals().then((feed) => {
  ctx.deals = betterFeed(feed, pulledAd());
  render();
  retryAd();
});

/** Spec 23: when the ad is missing or over, try again without being asked. */
function retryAd() {
  if (hasCurrentAd(ctx.deals) || Date.now() - lastAdTry < AD_RETRY_MS) return;
  ctx.refreshAd({ quiet: true });
}

/**
 * An installed app can stay open for days, so the ad read at startup goes
 * old. Read it again whenever the app comes back to the front.
 */
async function rereadAd() {
  if (Date.now() - lastAdRead > AD_REREAD_MS) {
    lastAdRead = Date.now();
    const feed = betterFeed(ctx.deals, await loadDeals());
    if (feed.updated !== ctx.deals.updated) {
      ctx.deals = feed;
      renderRemote();
    }
  }
  retryAd();
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') rereadAd();
});

if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
  window.addEventListener('load', () => {
    const swUrl = new URL('../../sw.js', import.meta.url);
    navigator.serviceWorker
      .register(swUrl, { scope: new URL('.', swUrl).pathname })
      .then(watchForUpdates)
      .catch(() => {
        /* offline support is a bonus; the app works fine without it */
      });
  });
}

/**
 * A new deploy installs in the background and waits, so the page never runs
 * a mix of two versions. Offer the swap rather than forcing it: reloading
 * mid-aisle would throw away whatever was being typed. The offer is easy to
 * miss, so a version still waiting also swaps in when the app is put away or
 * next opened, as long as nothing is being typed and no sheet is open.
 */
function watchForUpdates(registration) {
  let reloading = false;
  // The very first install also changes the controller; that is not an update.
  const hadController = Boolean(navigator.serviceWorker.controller);
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (reloading || !hadController) return;
    reloading = true;
    location.reload();
  });
  const offer = (worker) => {
    toast('A new version of Cartload is ready', {
      action: 'Reload',
      onAction: () => worker.postMessage('skip-waiting'),
    });
  };
  const swapQuietly = () => {
    if (!registration.waiting || !navigator.serviceWorker.controller || busy()) return false;
    registration.waiting.postMessage('skip-waiting');
    return true;
  };
  if (!swapQuietly() && registration.waiting && navigator.serviceWorker.controller) offer(registration.waiting);
  registration.addEventListener('updatefound', () => {
    const worker = registration.installing;
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'installed' && navigator.serviceWorker.controller) offer(worker);
    });
  });
  // Installed apps can stay open for days; look for a deploy when reopened.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') registration.update().catch(() => {});
    else swapQuietly();
  });
}
