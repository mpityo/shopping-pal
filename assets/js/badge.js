/**
 * Spec 21: the app icon badge. On an iPhone, a Home Screen web app may only
 * badge its icon once notifications are allowed, so Cartload asks, from a
 * tap, and only there. Cartload never sends a notification; the permission
 * is only what lets the icon show what's left. Elsewhere the badge works
 * without asking, or isn't offered at all.
 *
 * `badgeState` is DOM-free so it can be tested.
 */

const ASKED_KEY = 'shopping-pal.badgeAsked';

/**
 * 'on'      the icon shows the count
 * 'off'     an installed iPhone app that hasn't been asked yet
 * 'blocked' notifications were turned down for Cartload
 * 'install' an iPhone in Safari: add to the Home Screen first
 * 'none'    this phone has no icon badges for web apps
 */
export function badgeState({ hasBadge, hasNotification, permission, ios, standalone }) {
  if (ios) {
    if (!standalone) return 'install';
    if (!hasBadge || !hasNotification) return 'none';
    if (permission === 'granted') return 'on';
    if (permission === 'denied') return 'blocked';
    return 'off';
  }
  return hasBadge ? 'on' : 'none';
}

export function isIos(nav = globalThis.navigator) {
  const ua = nav?.userAgent || '';
  return /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && (nav?.maxTouchPoints || 0) > 1);
}

export function currentBadgeState(win = globalThis.window) {
  const nav = win?.navigator;
  return badgeState({
    hasBadge: !!nav && 'setAppBadge' in nav,
    hasNotification: !!win && 'Notification' in win,
    permission: win?.Notification?.permission,
    ios: isIos(nav),
    standalone: nav?.standalone === true,
  });
}

/** True when the List should offer the badge: never asked, and asking would work. */
export function shouldOffer(state = currentBadgeState()) {
  if (state !== 'off') return false;
  try {
    return localStorage.getItem(ASKED_KEY) !== '1';
  } catch {
    return false;
  }
}

/** The List's offer was answered either way; it doesn't come back. Settings still has it. */
export function markAsked() {
  try {
    localStorage.setItem(ASKED_KEY, '1');
  } catch {
    // Private mode: the offer may show again next time, which is harmless.
  }
}

let shown = null;

/** Show n on the app icon where the phone allows it. 0 clears it. */
export function showBadge(n, nav = globalThis.navigator) {
  if (n === shown || !nav || !('setAppBadge' in nav)) return;
  shown = n;
  const done = n ? nav.setAppBadge(n) : nav.clearAppBadge();
  done?.catch?.(() => {
    shown = null;
  });
}

/** Ask, from a tap. Resolves to the new state; the next draw sets the badge. */
export async function askForBadge(win = globalThis.window) {
  markAsked();
  try {
    await win.Notification.requestPermission();
  } catch {
    // An old Safari takes a callback and returns nothing; the state below still reads right.
  }
  shown = null;
  return currentBadgeState(win);
}

export const BADGE_VALUE = { on: 'On', off: 'Off', blocked: 'Off', install: '', none: '' };
