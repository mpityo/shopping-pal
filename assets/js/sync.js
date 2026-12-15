/**
 * The shared list: which list this phone is in, and live sync for it.
 *
 * A household list is opened with a generated 256-bit key that travels in
 * the fragment of an invite link (`#/list?k=`). The fragment is never sent to
 * a server, and the key is never derived from anything a person chose. Every
 * change goes over live sync (live.js), encrypted on the phone under keys
 * derived from the list key, so the sync server cannot read the list.
 *
 * The list used to be one encrypted file committed to this repo with a
 * GitHub token. Spec 11 removed that: a phone still set up that way joins
 * live sync with the key it already has, and its stored token is dropped.
 *
 * Everything here degrades: with no key the app is purely local, and with no
 * network live sync queues changes and sends them when signal comes back.
 */
import * as crypto from './crypto.js';
import * as live from './live.js';
import { LIVE_SYNC_URL } from './config.js';

const CONFIG_KEY = 'shopping-pal.sync';

const listeners = new Set();

let config = loadConfig();
/** The list key, in memory; persisted unless "remember" is off. */
let session = { key: config.key ?? null };
/** Why the last attempt to join the room failed, if it did. */
let startError = '';

// ── Config ───────────────────────────────────────────────────────────────

function defaults() {
  return {
    enabled: false,
    remember: true,
    key: null,
    /** Always 'live' now; kept so an older copy of the app reads it right. */
    mode: 'live',
  };
}

/**
 * Keep only what live sync uses from a saved setup. Anything left from the
 * GitHub file (repo, branch, path and above all a GitHub token) is dropped.
 */
export function cleanConfig(saved) {
  if (!saved || typeof saved !== 'object') return defaults();
  const key = typeof saved.key === 'string' && crypto.isValidKey(saved.key) ? saved.key.trim() : null;
  return {
    enabled: Boolean(saved.enabled),
    remember: saved.remember !== false,
    key,
    mode: 'live',
  };
}

function loadConfig() {
  let saved = null;
  try {
    saved = JSON.parse(localStorage.getItem(CONFIG_KEY) || 'null');
  } catch {
    saved = null;
  }
  const cleaned = cleanConfig(saved);
  // Save the cleaned copy back, so no GitHub token stays on the phone.
  if (saved && JSON.stringify(saved) !== JSON.stringify(cleaned)) {
    try {
      localStorage.setItem(CONFIG_KEY, JSON.stringify(cleaned));
    } catch {
      /* a full phone keeps the old copy; nothing reads a token from it now */
    }
  }
  return cleaned;
}

function saveConfig() {
  const toStore = { ...config };
  if (!config.remember) toStore.key = null;
  try {
    localStorage.setItem(CONFIG_KEY, JSON.stringify(toStore));
  } catch {
    /* the store's own save banner covers a full phone */
  }
}

export function getConfig() {
  const { key, ...rest } = config;
  // The key is never handed to view code; only whether it exists.
  return { ...rest, hasKey: Boolean(session.key) };
}

/**
 * The link that grants access: the key rides in the fragment, which browsers
 * do not put in HTTP requests, so it never reaches a server.
 */
export function inviteLink() {
  if (!session.key) return null;
  return `${location.origin}${location.pathname}#/list?k=${session.key}`;
}

// ── Status ───────────────────────────────────────────────────────────────

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/**
 * `off` (not shared), `locked` (shared, but this phone has no key), or the
 * live state: `ok`, `syncing`, `offline`, `error`.
 */
export function getStatus() {
  const base = { message: '', lastSync: null, pending: 0, live: false, canWrite: true };
  if (!config.enabled) return { ...base, state: 'off' };
  if (!session.key) {
    return { ...base, state: 'locked', message: 'Open the invite link, or paste it in Settings, to see the shared list.' };
  }
  const s = live.getStatus();
  if (s.state === 'off' && startError) return { ...s, state: 'error', message: startError, live: true, canWrite: true };
  const state = { live: 'ok', connecting: 'syncing', offline: 'offline', error: 'error' }[s.state] ?? 'syncing';
  return { ...s, state, live: true, canWrite: true };
}

export function isLive() {
  return config.enabled && Boolean(session.key);
}

function notify() {
  for (const fn of listeners) fn(getStatus());
}
live.subscribe(() => notify());

// ── Public operations ────────────────────────────────────────────────────

/** Accept a key pulled out of an invite link, or pasted by hand. */
export function extractKey(input) {
  const text = String(input ?? '').trim();
  if (!text) return null;
  if (crypto.isValidKey(text)) return text;
  // Tolerate a whole invite link, with the key in the fragment or the query.
  const match = /[?&#]k=([A-Za-z0-9_-]{43})/.exec(text);
  return match && crypto.isValidKey(match[1]) ? match[1] : null;
}

/** Reconnect now, rather than waiting for the next retry. */
export async function pull() {
  if (!isLive()) return false;
  live.wake();
  return true;
}

/** Forget the shared list on this device. Local data is untouched. */
export function disconnect() {
  live.forget();
  config = defaults();
  session = { key: null };
  startError = '';
  localStorage.removeItem(CONFIG_KEY);
  notify();
}

export function needsUnlock() {
  return config.enabled && !session.key;
}

/**
 * Adopt a key handed over in an invite link. Returns true when this is a key
 * the device did not already have, so the caller knows to open the list.
 */
export function adoptKey(rawKey) {
  const key = extractKey(rawKey);
  if (!key || key === session.key) return false;
  session.key = key;
  config.enabled = true;
  if (config.remember) config.key = key;
  saveConfig();
  return true;
}

// ── Live sync ────────────────────────────────────────────────────────────

export function liveAvailable() {
  return Boolean(LIVE_SYNC_URL);
}

/**
 * Join the household's room with the key this phone has. The first phone
 * into a room brings its list; phones that arrive later merge with what the
 * room has, the newest edit of each record winning. The key, and so every
 * invite link, stays the same.
 */
export async function startLive() {
  if (!LIVE_SYNC_URL || !config.enabled || !session.key) return false;
  startError = '';
  try {
    await live.start({ url: LIVE_SYNC_URL, key: session.key });
  } catch (err) {
    startError = err.message || 'Could not open the shared list.';
    notify();
    return false;
  }
  notify();
  return true;
}

/** A new shared list: a fresh key and a fresh room. */
export async function createLive() {
  config = { ...defaults(), enabled: true };
  session = { key: crypto.generateKey() };
  config.key = session.key;
  saveConfig();
  await startLive();
  return inviteLink();
}

/**
 * New key, new room. The whole list moves into the new room from this
 * phone, and anyone holding an old link is left in the old one, which no
 * longer changes.
 */
export async function rotateLive() {
  if (!isLive()) throw new Error('The shared list is not open on this device.');
  session.key = crypto.generateKey();
  config.key = config.remember ? session.key : null;
  saveConfig();
  live.forget();
  await startLive();
  return inviteLink();
}
