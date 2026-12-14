/**
 * Live sync: every phone in the household holds a WebSocket to the sync
 * server, and each change is sent as one encrypted record the moment it is
 * made. The other phones get it within a second.
 *
 * Offline first. Changes are applied on this phone at once and queued in an
 * outbox that survives the app closing; the queue is sent whenever a
 * connection comes back. Each record carries a clock, and the newest edit of
 * a record wins on every phone, whichever order they hear about it in.
 *
 * The server never sees the key, what a record is about, or its contents:
 * see `liveKeys` in crypto.js.
 */
import * as store from './store.js';
import { liveKeys } from './crypto.js';
import {
  toRecords,
  fromRecords,
  hashValue,
  localChanges,
  nextClock,
  observeClock,
  compareClocks,
} from './records.js';

const STATE_KEY = 'shopping-pal.live';
const BATCH = 400;
const PING_MS = 25_000;
const POLL_MS = 10_000;

const listeners = new Set();
let keys = null;
let baseUrl = null;
let ws = null;
let inflight = null;
let pingTimer = null;
let pongTimer = null;
let retryTimer = null;
let retryDelay = 1000;
let failedOpens = 0;
let useHttp = false;
let pollTimer = null;
let flushTimer = null;
let unsubscribe = null;
let local = blankState();
let status = { state: 'off', message: '', pending: 0, lastSync: null };

function blankState() {
  return {
    device: null,
    room: null,
    seq: 0,
    joined: false,
    clock: null,
    /** record key -> [clock, hash]; hash null for a deleted record */
    known: {},
    /** record key -> clock of the local edit not yet confirmed by the server */
    outbox: {},
    lastSync: null,
  };
}

function loadLocal(room) {
  try {
    const saved = JSON.parse(localStorage.getItem(STATE_KEY) || 'null');
    if (saved?.room === room) return { ...blankState(), ...saved };
    // A different list (new invite, rotated key): start that room afresh,
    // but keep the device id.
    return { ...blankState(), room, device: saved?.device ?? null };
  } catch {
    return { ...blankState(), room };
  }
}

function saveLocal() {
  try {
    localStorage.setItem(STATE_KEY, JSON.stringify(local));
  } catch {
    /* the store's own save banner covers a full phone */
  }
}

function newDevice() {
  const bytes = globalThis.crypto.getRandomValues(new Uint8Array(6));
  return Array.from(bytes, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 10);
}

// ── Status ───────────────────────────────────────────────────────────────

export function subscribe(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getStatus() {
  return { ...status, pending: Object.keys(local.outbox).length };
}

export function active() {
  return Boolean(keys);
}

function setStatus(state, message = '') {
  status = { ...status, state, message, lastSync: local.lastSync };
  for (const fn of listeners) fn(getStatus());
}

// ── Start and stop ───────────────────────────────────────────────────────

/**
 * Join the household's room. `url` is the sync server; `key` the list key
 * from the invite link.
 */
export async function start({ url, key }) {
  stop();
  keys = await liveKeys(key);
  baseUrl = url.replace(/\/+$/, '');
  local = loadLocal(keys.room);
  local.room = keys.room;
  local.device ||= newDevice();
  saveLocal();
  unsubscribe = store.subscribe(onStoreChange);
  connect();
}

export function stop() {
  unsubscribe?.();
  unsubscribe = null;
  clearTimers();
  if (ws) {
    ws.onclose = null;
    try {
      ws.close(1000, 'Stopping');
    } catch {
      /* already closed */
    }
  }
  ws = null;
  keys = null;
  inflight = null;
  useHttp = false;
  failedOpens = 0;
  setStatus('off');
}

/** Forget this room on this phone (leaving the shared list). */
export function forget() {
  stop();
  try {
    const device = local.device;
    localStorage.setItem(STATE_KEY, JSON.stringify({ ...blankState(), device }));
  } catch {
    /* nothing kept */
  }
  local = blankState();
}

function clearTimers() {
  clearInterval(pingTimer);
  clearTimeout(pongTimer);
  clearTimeout(retryTimer);
  clearInterval(pollTimer);
  clearTimeout(flushTimer);
}

// ── Connection ───────────────────────────────────────────────────────────

function connect() {
  if (!keys) return;
  clearTimeout(retryTimer);
  if (useHttp) {
    startPolling();
    return;
  }
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    setStatus('offline', 'Offline — changes are saved here and sent when you are back online');
    return;
  }
  setStatus('connecting', 'Connecting…');
  const socket = new WebSocket(`${baseUrl.replace(/^http/, 'ws')}/r/${keys.room}`);
  ws = socket;
  let opened = false;

  socket.onopen = () => {
    opened = true;
    failedOpens = 0;
    retryDelay = 1000;
    inflight = null;
    send({ t: 'hello', auth: keys.auth, since: local.joined ? local.seq : 0 });
    clearInterval(pingTimer);
    pingTimer = setInterval(() => {
      if (socket.readyState !== WebSocket.OPEN) return;
      socket.send('ping');
      clearTimeout(pongTimer);
      // No answer in time: the connection is dead even if it looks open,
      // which is common on a phone that changed networks.
      pongTimer = setTimeout(() => socket.close(4000, 'No pong'), 10_000);
    }, PING_MS);
  };

  socket.onmessage = (event) => {
    clearTimeout(pongTimer);
    if (event.data === 'pong') return;
    let msg;
    try {
      msg = JSON.parse(event.data);
    } catch {
      return;
    }
    handle(msg).catch((err) => setStatus('error', err.message));
  };

  socket.onclose = (event) => {
    if (ws !== socket) return;
    ws = null;
    inflight = null;
    clearInterval(pingTimer);
    clearTimeout(pongTimer);
    if (event.code === 4003) {
      setStatus('error', 'This list key was refused by the sync server.');
      return;
    }
    if (!opened && ++failedOpens >= 3) {
      // Some networks block WebSockets outright; plain requests still work.
      useHttp = true;
      connect();
      return;
    }
    setStatus('offline', 'Reconnecting… changes are saved here meanwhile');
    retryTimer = setTimeout(connect, retryDelay);
    retryDelay = Math.min(retryDelay * 2, 30_000);
  };
}

function send(msg) {
  if (ws?.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
    return true;
  }
  return false;
}

/** Reconnect at once when the app comes back, rather than on the backoff. */
export function wake() {
  if (!keys) return;
  if (useHttp) {
    poll();
    return;
  }
  if (!ws) {
    retryDelay = 1000;
    connect();
  }
}

if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') wake();
  });
  globalThis.addEventListener?.('online', wake);
}

// ── Messages ─────────────────────────────────────────────────────────────

async function handle(msg) {
  if (msg.t === 'recs') {
    if (msg.reset) {
      // The room was emptied (or replaced): offer everything again.
      local.known = {};
      local.seq = 0;
      local.joined = false;
    }
    await applyRemote(msg.recs ?? []);
    local.seq = Math.max(local.seq, msg.seq ?? 0);
    if (msg.more) {
      saveLocal();
      send({ t: 'more', since: local.seq });
      return;
    }
    if (!local.joined) join();
    markSynced();
    flush();
    return;
  }
  if (msg.t === 'ack') {
    if (inflight && msg.id === inflight.id) {
      for (const [key, clock] of inflight.sent) {
        if (local.outbox[key] === clock) delete local.outbox[key];
      }
      inflight = null;
    }
    await applyRemote(msg.newer ?? []);
    local.seq = Math.max(local.seq, msg.seq ?? 0);
    markSynced();
    flush();
    return;
  }
  if (msg.t === 'error') {
    if (msg.id && inflight?.id === msg.id) inflight = null;
    setStatus('error', msg.message || 'The sync server reported a problem');
  }
}

function markSynced() {
  local.lastSync = new Date().toISOString();
  saveLocal();
  const pending = Object.keys(local.outbox).length;
  setStatus('live', pending ? `Sending ${pending} change${pending === 1 ? '' : 's'}…` : 'Live');
}

/**
 * First time in this room: everything the room already has has been taken
 * (the room wins over this phone's older copy), so what is left to offer is
 * only what the room does not have yet. For the first phone, that is
 * everything: the household's list moves in.
 */
function join() {
  local.joined = true;
  recordLocalChanges();
}

// ── Applying changes ─────────────────────────────────────────────────────

async function applyRemote(recs) {
  if (!recs.length) return;
  // Decrypt everything first. Applying must then happen in one go, with no
  // await in between, or a tap made meanwhile would be overwritten.
  const opened = [];
  for (const rec of recs) {
    let payload;
    try {
      payload = await keys.open(rec.k, rec.d);
    } catch {
      continue; // not sealed with this key: ignore rather than trust
    }
    const key = payload?.k;
    if (typeof key !== 'string' || (await keys.id(key)) !== rec.k) continue;
    opened.push({ key, clock: rec.c, payload });
  }
  if (!keys) return;
  const current = toRecords(store.sharedSnapshot());
  let changed = false;
  for (const { key, clock, payload } of opened) {
    local.clock = observeClock(local.clock, clock);
    if (compareClocks(clock, local.known[key]?.[0]) <= 0) continue;
    if (payload.del) {
      if (current.delete(key)) changed = true;
      local.known[key] = [clock, null];
    } else {
      current.set(key, payload.v);
      local.known[key] = [clock, hashValue(payload.v)];
      changed = true;
    }
    if (local.outbox[key] && compareClocks(local.outbox[key], clock) < 0) delete local.outbox[key];
  }
  if (changed) store.replaceShared(fromRecords(current));
}

function onStoreChange(state, meta = {}) {
  if (meta.remote || !local.joined) return;
  if (recordLocalChanges()) {
    clearTimeout(flushTimer);
    // A breath, so a burst of taps goes as one message.
    flushTimer = setTimeout(flush, 150);
  }
}

function recordLocalChanges() {
  const changes = localChanges(local.known, toRecords(store.sharedSnapshot()));
  if (!changes.length) return false;
  for (const { key, hash } of changes) {
    local.clock = nextClock(local.clock, Date.now(), local.device);
    local.known[key] = [local.clock, hash];
    local.outbox[key] = local.clock;
  }
  saveLocal();
  setStatus(status.state, status.message);
  return true;
}

async function buildBatch() {
  const current = toRecords(store.sharedSnapshot());
  const sent = Object.entries(local.outbox).slice(0, BATCH);
  const recs = [];
  for (const [key, clock] of sent) {
    const id = await keys.id(key);
    const payload = current.has(key) ? { k: key, v: current.get(key) } : { k: key, del: true };
    recs.push({ k: id, c: clock, d: await keys.seal(id, payload) });
  }
  return { sent, recs };
}

async function flush() {
  clearTimeout(flushTimer);
  if (!keys || !local.joined || inflight) return;
  if (!Object.keys(local.outbox).length) return;
  if (useHttp) {
    poll();
    return;
  }
  if (ws?.readyState !== WebSocket.OPEN) return;
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  inflight = { id, sent: [] };
  const { sent, recs } = await buildBatch();
  if (inflight?.id !== id) return; // the socket dropped meanwhile
  inflight.sent = sent;
  if (!send({ t: 'put', id, recs })) inflight = null;
}

// ── Plain HTTP fallback ──────────────────────────────────────────────────

function startPolling() {
  clearInterval(pollTimer);
  pollTimer = setInterval(() => {
    if (typeof document === 'undefined' || document.visibilityState === 'visible') poll();
  }, POLL_MS);
  poll();
}

let polling = false;
async function poll() {
  if (!keys || polling) return;
  polling = true;
  try {
    const { sent, recs } = local.joined ? await buildBatch() : { sent: [], recs: [] };
    const res = await fetch(`${baseUrl}/r/${keys.room}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ auth: keys.auth, since: local.joined ? local.seq : 0, recs }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || `Sync server returned ${res.status}`);
    for (const [key, clock] of sent) if (local.outbox[key] === clock) delete local.outbox[key];
    await handleHttp(body);
  } catch (err) {
    setStatus('offline', `Can't reach the sync server — changes are saved here (${err.message})`);
  } finally {
    polling = false;
  }
}

async function handleHttp(body) {
  if (body.reset) {
    local.known = {};
    local.seq = 0;
    local.joined = false;
  }
  await applyRemote([...(body.newer ?? []), ...(body.recs ?? [])]);
  local.seq = Math.max(local.seq, body.seq ?? 0);
  if (body.more) {
    saveLocal();
    polling = false;
    return poll();
  }
  if (!local.joined) join();
  markSynced();
  if (Object.keys(local.outbox).length) setTimeout(poll, 0);
}

/** For tests: drive the protocol without a socket. */
export const _test = {
  async start(key, { device = 'test' } = {}) {
    keys = await liveKeys(key);
    local = { ...blankState(), room: keys.room, device };
    unsubscribe = store.subscribe(onStoreChange);
  },
  handle,
  buildBatch,
  get local() {
    return local;
  },
  stop() {
    unsubscribe?.();
    unsubscribe = null;
    keys = null;
  },
};
