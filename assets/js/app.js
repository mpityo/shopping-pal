import { h, clear, toast } from './util.js';
import * as store from './store.js';
import * as sync from './sync.js';
import { loadDeals, matchDealsToCatalog, isStale } from './deals-data.js';
import { renderList } from './views/list.js';
import { renderBrowse } from './views/browse.js';
import { renderDeals } from './views/deals.js';
import { renderTrends } from './views/trends.js';
import { renderSettings } from './views/settings.js';
import { openImporter } from './views/receipts.js';

const ROUTES = [
  { id: 'list', label: 'This week', render: renderList },
  { id: 'browse', label: 'Catalog', render: renderBrowse },
  { id: 'deals', label: 'BOGOs', render: renderDeals },
  { id: 'trends', label: 'Trends', render: renderTrends },
  { id: 'settings', label: 'Setup', render: renderSettings },
];

const ctx = {
  route: 'list',
  deals: { status: 'unavailable', deals: [] },
  go(route) {
    if (!ROUTES.some((r) => r.id === route)) route = 'list';
    location.hash = `#/${route}`;
  },
  rerender(opts) {
    render(opts);
  },
};

const app = document.getElementById('app');
const navHost = document.getElementById('nav');
const statusHost = document.getElementById('list-status');
const syncHost = document.getElementById('sync-status');

function currentRoute() {
  const match = /^#\/(\w+)/.exec(location.hash);
  const id = match?.[1];
  return ROUTES.some((r) => r.id === id) ? id : 'list';
}

// ── Render ───────────────────────────────────────────────────────────────

function render(opts = {}) {
  ctx.route = currentRoute();
  const route = ROUTES.find((r) => r.id === ctx.route);

  renderNav();
  renderStatus();
  renderSyncStatus();
  renderSaveBanner();

  const active = document.activeElement;
  const focusId = opts.focus ?? (active?.id || null);
  const selectionStart = active?.selectionStart ?? null;

  clear(app);
  app.append(route.render(ctx));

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

  document.title = `${route.label} · Shopping Pal`;
}

function renderNav() {
  const state = store.getState();
  const listCount = store.listCount();
  const dealMatches = matchDealsToCatalog(ctx.deals, store.items(), state.manualDeals).length;

  clear(navHost).append(
    ...ROUTES.map((route) => {
      const badge =
        route.id === 'list' && listCount
          ? h('span', { class: 'nav__count' }, String(listCount))
          : route.id === 'deals' && dealMatches
            ? h('span', { class: 'nav__count nav__count--deal' }, String(dealMatches))
            : null;

      return h(
        'button',
        {
          class: 'nav__link',
          type: 'button',
          'aria-current': ctx.route === route.id ? 'page' : null,
          onClick: () => ctx.go(route.id),
        },
        route.label,
        badge,
      );
    }),
  );
}

function renderStatus() {
  const total = store.listCount();
  const done = store.checkedCount();
  const pct = total ? Math.round((done / total) * 100) : 0;

  clear(statusHost);
  if (!total) {
    statusHost.append(
      h('div', { class: 'progress__label' }, h('span', {}, 'Nothing on the list yet')),
    );
    return;
  }
  statusHost.append(
    h(
      'div',
      { class: 'progress__label' },
      h('span', {}, 'Picked up'),
      h('strong', {}, `${done} / ${total}`),
    ),
    h(
      'div',
      {
        class: 'progress__track',
        role: 'progressbar',
        'aria-valuenow': String(pct),
        'aria-valuemin': '0',
        'aria-valuemax': '100',
        'aria-label': 'Shopping progress',
      },
      h('div', { class: 'progress__fill', style: { width: `${pct}%` } }),
    ),
  );
}

function renderSyncStatus() {
  if (!syncHost) return;
  const status = sync.getStatus();
  clear(syncHost);
  const shared = status.state !== 'off';
  const utility = document.getElementById('utility-text');
  if (utility) {
    utility.textContent = shared
      ? 'Household grocery list — shared with your household'
      : 'Household grocery list — saved on this device';
  }
  const footer = document.getElementById('footer-storage');
  if (footer) {
    footer.textContent = shared
      ? 'The list is shared, encrypted, with everyone who has the invite link.'
      : 'Everything is stored in this browser — export a backup from Setup to move it to another phone.';
  }
  if (!shared) return;

  const labels = {
    locked: 'Shared list — needs the invite link',
    syncing: 'Syncing…',
    ok: status.live ? 'Shared list — live' : 'Shared list in sync',
    readonly: 'Shared list — read-only',
    offline: 'Shared list — offline, changes saved here',
    error: 'Shared list — sync problem',
  };

  syncHost.append(
    h(
      'button',
      {
        type: 'button',
        title: status.message || '',
        onClick: () => ctx.go('settings'),
      },
      labels[status.state] ?? '',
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
      h('strong', {}, 'Could not save to this phone'),
      'Its storage may be full. Changes are kept until this page closes. Export a backup now so nothing is lost.',
      h(
        'div',
        { class: 'btn-row' },
        h('button', { class: 'btn btn--primary', type: 'button', onClick: () => ctx.go('settings') }, 'Go to backups'),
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
          'Try again',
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
        ? `Shared list loaded — ${applied} items`
        : `Loaded ${applied} of ${total} items (${total - applied} are not in this catalog)`,
    );
  } catch {
    toast('That shared link could not be read');
  }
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

window.addEventListener('hashchange', () => {
  if (consumeInviteKey()) openShared();
  consumeSharedList();
  consumeSharedReceipt();
  render();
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
  // Local edits are batched and pushed to the shared file; a merge coming the
  // other way is suppressed inside sync so this cannot loop.
  sync.schedulePush();
});

sync.subscribe(() => renderSyncStatus());

consumeInviteKey();
consumeSharedList();
render();
consumeSharedReceipt();

/** Live sync when it is deployed, the GitHub file otherwise. */
async function openShared() {
  if (sync.liveAvailable() && (await sync.startLive())) return true;
  return sync.resume();
}

// Open the shared list: either from a key just handed over by an invite link,
// or one this device already had.
openShared().then((opened) => {
  if (opened) return;
  if (sync.needsUnlock()) {
    toast('The shared list needs its invite link on this device', {
      action: 'Open',
      onAction: () => ctx.go('settings'),
    });
  }
});

loadDeals().then((feed) => {
  ctx.deals = feed;
  render();
  if (feed.status === 'ok' && !isStale(feed)) {
    const matches = matchDealsToCatalog(feed, store.items(), store.getState().manualDeals);
    const seen = store.getState().prefs.lastSeenDeals;
    if (matches.length && seen !== feed.updated && ctx.route !== 'deals') {
      toast(`${matches.length} of your regulars are BOGO this week`, {
        action: 'See them',
        onAction: () => {
          store.setPref('lastSeenDeals', feed.updated);
          ctx.go('deals');
        },
      });
    }
  }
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
 * mid-aisle would throw away whatever was being typed.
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
    toast('A new version of Shopping Pal is ready', {
      action: 'Reload',
      onAction: () => worker.postMessage('skip-waiting'),
    });
  };
  if (registration.waiting && navigator.serviceWorker.controller) offer(registration.waiting);
  registration.addEventListener('updatefound', () => {
    const worker = registration.installing;
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'installed' && navigator.serviceWorker.controller) offer(worker);
    });
  });
  // Installed apps can stay open for days; look for a deploy when reopened.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') registration.update().catch(() => {});
  });
}
