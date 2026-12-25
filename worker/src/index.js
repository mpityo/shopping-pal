/**
 * Shopping Pal live sync: a Cloudflare Worker that routes each household to
 * its own Durable Object, which holds the household's encrypted records and
 * passes every change to the other phones over a WebSocket.
 *
 *   GET  /r/<room>   WebSocket (the normal path)
 *   POST /r/<room>   { auth, since, recs } -> { recs, seq, newer, more }
 *                    (fallback for networks that block WebSockets)
 *   GET  /ad         this week's Publix BOGOs, pulled now (spec 23)
 *
 * The protocol, after the socket opens:
 *   phone -> room  { t: 'hello', auth, since }
 *   room  -> phone { t: 'recs', recs, seq, more, reset }   catch-up, paged
 *   phone -> room  { t: 'put', id, recs }
 *   room  -> phone { t: 'ack', id, seq, newer }
 *   room  -> others{ t: 'recs', recs, seq }                live changes
 *   room  -> phone { t: 'error', message }
 */
import { DurableObject } from 'cloudflare:workers';
import { authorize, changesSince, put, validRoom, RoomError } from './room-core.js';
import { hasWeeklyAd, pullAd } from './publix-ad.js';

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const origin = request.headers.get('origin');
    const allowed = allowedOrigin(origin, env);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: cors(allowed) });
    }
    if (url.pathname === '/' || url.pathname === '/health') {
      return new Response('Shopping Pal sync is running', { headers: cors(allowed) });
    }
    if (url.pathname === '/ad' && request.method === 'GET') {
      if (origin && !allowed) return json({ error: 'Origin not allowed' }, 403, null);
      return weeklyAd(url, env, ctx, allowed);
    }
    const match = /^\/r\/([A-Za-z0-9_-]+)$/.exec(url.pathname);
    if (!match || !validRoom(match[1])) return json({ error: 'Not found' }, 404, allowed);
    // Browsers always send Origin on WebSocket and cross-site POSTs; refuse
    // other sites' pages so a stray tab elsewhere cannot use the room.
    if (origin && !allowed) return json({ error: 'Origin not allowed' }, 403, null);

    const stub = env.ROOMS.get(env.ROOMS.idFromName(match[1]));
    const response = await stub.fetch(request);
    if (response.webSocket) return response;
    const headers = new Headers(response.headers);
    for (const [k, v] of Object.entries(cors(allowed))) headers.set(k, v);
    return new Response(response.body, { status: response.status, headers });
  },
};

/**
 * The ad is public and the same for everyone, so one answer is shared: an hour
 * once the weekly ad is in, a minute while it's missing. That keeps taps on
 * Try Again from reaching the ad's servers more than once a minute.
 */
async function weeklyAd(url, env, ctx, allowed) {
  if (!env.PUBLIX_POSTAL_CODE) return json({ error: 'No postal code set' }, 503, allowed);
  const key = new Request(`${url.origin}/ad`);
  const hit = await caches.default.match(key);
  if (hit) return json(await hit.json(), 200, allowed);

  const { payload, failures } = await pullAd({
    postal: env.PUBLIX_POSTAL_CODE,
    store: env.PUBLIX_STORE_NUMBER || '',
    log: (line) => console.log(line),
  });
  if (!payload) return json({ error: failures.join('; ') }, 502, allowed);
  const seconds = hasWeeklyAd(payload) ? 3600 : 60;
  ctx.waitUntil(
    caches.default.put(
      key,
      new Response(JSON.stringify(payload), {
        headers: { 'content-type': 'application/json', 'cache-control': `public, max-age=${seconds}` },
      }),
    ),
  );
  return json(payload, 200, allowed);
}

function allowedOrigin(origin, env) {
  if (!origin) return null;
  const list = String(env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (list.includes(origin)) return origin;
  // Local development on any port.
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
  return null;
}

function cors(origin) {
  if (!origin) return {};
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'access-control-max-age': '86400',
    vary: 'origin',
  };
}

function json(body, status = 200, origin = null) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json', ...cors(origin) },
  });
}

export class Room extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS meta (name TEXT PRIMARY KEY, value TEXT)`);
    this.sql.exec(
      `CREATE TABLE IF NOT EXISTS records (k TEXT PRIMARY KEY, c TEXT NOT NULL, d TEXT, s INTEGER NOT NULL)`,
    );
    this.sql.exec(`CREATE INDEX IF NOT EXISTS records_s ON records (s)`);
    // Keep-alive pings are answered without waking the room, so idle
    // sockets cost nothing.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    const sql = this.sql;
    this.store = {
      async getMeta(name) {
        return sql.exec('SELECT value FROM meta WHERE name = ?', name).toArray()[0]?.value ?? null;
      },
      async setMeta(name, value) {
        sql.exec('INSERT OR REPLACE INTO meta (name, value) VALUES (?, ?)', name, String(value));
      },
      async getRecord(k) {
        return sql.exec('SELECT k, c, d, s FROM records WHERE k = ?', k).toArray()[0] ?? null;
      },
      async putRecord(r) {
        sql.exec('INSERT OR REPLACE INTO records (k, c, d, s) VALUES (?, ?, ?, ?)', r.k, r.c, r.d, r.s);
      },
      async since(seq, limit) {
        return sql.exec('SELECT k, c, d, s FROM records WHERE s > ? ORDER BY s LIMIT ?', seq, limit).toArray();
      },
      async count() {
        return sql.exec('SELECT COUNT(*) AS n FROM records').toArray()[0].n;
      },
    };
  }

  async fetch(request) {
    if (request.headers.get('upgrade')?.toLowerCase() === 'websocket') {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({ authed: false });
      return new Response(null, { status: 101, webSocket: client });
    }
    if (request.method !== 'POST') return json({ error: 'Use a WebSocket or POST' }, 405);

    let body;
    try {
      body = await request.json();
    } catch {
      return json({ error: 'Expected JSON' }, 400);
    }
    if (!(await authorize(this.store, body.auth))) return json({ error: 'Wrong key for this list' }, 403);
    try {
      let result = { kept: [], newer: [], seq: null };
      if (body.recs?.length) {
        result = await put(this.store, body.recs);
        this.broadcast(null, result.kept, result.seq);
      }
      const changes = await changesSince(this.store, body.since);
      return json({ ...changes, newer: result.newer });
    } catch (err) {
      return json({ error: err instanceof RoomError ? err.message : 'Sync failed' }, 400);
    }
  }

  async webSocketMessage(ws, raw) {
    let msg;
    try {
      msg = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw));
    } catch {
      return send(ws, { t: 'error', message: 'Expected JSON' });
    }
    const att = ws.deserializeAttachment() ?? {};

    if (msg.t === 'hello') {
      if (!(await authorize(this.store, msg.auth))) {
        send(ws, { t: 'error', message: 'Wrong key for this list', fatal: true });
        return ws.close(4003, 'Wrong key');
      }
      ws.serializeAttachment({ authed: true });
      return send(ws, { t: 'recs', ...(await changesSince(this.store, msg.since)) });
    }
    if (!att.authed) return send(ws, { t: 'error', message: 'Say hello first' });

    if (msg.t === 'more') {
      return send(ws, { t: 'recs', ...(await changesSince(this.store, msg.since)) });
    }
    if (msg.t === 'put') {
      try {
        const { kept, newer, seq } = await put(this.store, msg.recs);
        send(ws, { t: 'ack', id: msg.id, seq, newer });
        this.broadcast(ws, kept, seq);
      } catch (err) {
        send(ws, { t: 'error', id: msg.id, message: err instanceof RoomError ? err.message : 'Sync failed' });
      }
    }
  }

  async webSocketClose(ws, code) {
    try {
      ws.close(code === 1005 ? 1000 : code, 'Closing');
    } catch {
      /* already closed */
    }
  }

  broadcast(from, recs, seq) {
    if (!recs.length) return;
    const message = JSON.stringify({ t: 'recs', recs, seq });
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === from) continue;
      if (!ws.deserializeAttachment()?.authed) continue;
      try {
        ws.send(message);
      } catch {
        /* gone; its close handler tidies up */
      }
    }
  }
}

function send(ws, msg) {
  try {
    ws.send(JSON.stringify(msg));
  } catch {
    /* closed */
  }
}
