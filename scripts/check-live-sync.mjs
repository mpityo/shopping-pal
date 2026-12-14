/**
 * Checks a deployed sync server end to end, the way two phones use it:
 *
 *   node scripts/check-live-sync.mjs https://shopping-pal-sync.<you>.workers.dev
 *
 * Uses a fresh random key (a throwaway room), real encryption, and the same
 * protocol as assets/js/live.js. Exits non-zero on any failure.
 */
import { liveKeys, generateKey } from '../assets/js/crypto.js';
import { formatClock } from '../assets/js/records.js';

const url = (process.argv[2] || process.env.LIVE_SYNC_URL || '').replace(/\/+$/, '');
if (!url) {
  console.error('Usage: node scripts/check-live-sync.mjs <sync server url>');
  process.exit(2);
}
const keys = await liveKeys(generateKey());
const wsUrl = `${url.replace(/^http/, 'ws')}/r/${keys.room}`;
let failed = 0;
const check = (ok, label, detail = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${label}${detail ? ` (${detail})` : ''}`);
  if (!ok) failed++;
};

function phone(name, auth = keys.auth) {
  const ws = new WebSocket(wsUrl);
  const inbox = [];
  const waiters = [];
  ws.onmessage = (e) => {
    const msg = e.data === 'pong' ? { t: 'pong' } : JSON.parse(e.data);
    inbox.push(msg);
    for (const w of [...waiters]) if (w.test(msg)) { waiters.splice(waiters.indexOf(w), 1); w.resolve(msg); }
  };
  const opened = new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = () => reject(new Error(`${name} could not connect`));
  });
  const next = (test, ms = 5000) =>
    new Promise((resolve, reject) => {
      const hit = inbox.find(test);
      if (hit) { inbox.splice(inbox.indexOf(hit), 1); return resolve(hit); }
      const w = { test, resolve: (m) => { clearTimeout(timer); inbox.splice(inbox.indexOf(m), 1); resolve(m); } };
      const timer = setTimeout(() => { waiters.splice(waiters.indexOf(w), 1); reject(new Error(`${name}: timed out`)); }, ms);
      waiters.push(w);
    });
  const closed = new Promise((resolve) => ws.addEventListener('close', (e) => resolve(e.code)));
  return {
    ws, opened, next, closed,
    send: (m) => ws.send(typeof m === 'string' ? m : JSON.stringify(m)),
    async hello(since = 0) {
      await opened;
      this.send({ t: 'hello', auth, since });
      return next((m) => m.t === 'recs' || m.t === 'error');
    },
  };
}

async function record(key, value, ms, device) {
  const id = await keys.id(key);
  return { k: id, c: formatClock(ms, 0, device), d: await keys.seal(id, { k: key, v: value }) };
}
const read = async (rec) => (await keys.open(rec.k, rec.d)).v;

try {
  const health = await fetch(`${url}/health`);
  check(health.ok, 'server answers', `${health.status}`);

  const a = phone('A');
  const b = phone('B');
  const first = await a.hello();
  check(first.t === 'recs' && first.recs.length === 0, 'phone A joins an empty room');
  await b.hello();

  // A change on A reaches B live.
  const t0 = Date.now();
  a.send({ t: 'put', id: '1', recs: [await record('l:milk', { checked: true }, t0, 'aa')] });
  const ack = await a.next((m) => m.t === 'ack' && m.id === '1');
  const live = await b.next((m) => m.t === 'recs' && m.recs.length);
  const latency = Date.now() - t0;
  check(ack.seq >= 1, 'room accepts the change');
  check((await read(live.recs[0])).checked === true, 'phone B gets it live, decrypted', `${latency} ms round trip`);

  // An older edit is refused and the newer copy sent back.
  b.send({ t: 'put', id: '2', recs: [await record('l:milk', { checked: false }, t0 - 60_000, 'bb')] });
  const refused = await b.next((m) => m.t === 'ack' && m.id === '2');
  check(refused.newer?.length === 1 && (await read(refused.newer[0])).checked === true, 'an older edit loses, newest wins');

  // Ping is answered (keeps sockets alive without waking the room).
  a.send('ping');
  await a.next((m) => m.t === 'pong');
  check(true, 'keep-alive ping answered');

  // B goes offline; A keeps editing; B comes back and catches up.
  const seqBefore = ack.seq;
  b.ws.close(1000);
  a.send({ t: 'put', id: '3', recs: [await record('l:eggs', { qty: 2 }, Date.now(), 'aa'), await record('l:milk', { checked: false }, Date.now() + 1, 'aa')] });
  await a.next((m) => m.t === 'ack' && m.id === '3');
  const b2 = phone('B again');
  const caught = await b2.hello(seqBefore);
  const values = Object.fromEntries(await Promise.all(caught.recs.map(async (r) => [(await keys.open(r.k, r.d)).k, await read(r)])));
  check(values['l:eggs']?.qty === 2 && values['l:milk']?.checked === false, 'phone B catches up after being offline', `${caught.recs.length} changes`);

  // A delete travels like any other record.
  const delId = await keys.id('l:eggs');
  a.send({ t: 'put', id: '4', recs: [{ k: delId, c: formatClock(Date.now() + 5, 0, 'aa'), d: await keys.seal(delId, { k: 'l:eggs', del: true }) }] });
  const gone = await b2.next((m) => m.t === 'recs' && m.recs.length);
  check((await keys.open(gone.recs[0].k, gone.recs[0].d)).del === true, 'a delete reaches the other phone');

  // Plain HTTP fallback sees the same room.
  const res = await fetch(`${url}/r/${keys.room}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ auth: keys.auth, since: 0, recs: [] }) });
  const body = await res.json();
  check(res.ok && body.recs.length === 2, 'HTTP fallback reads the room', `${body.recs?.length} records`);

  // Someone without the key is turned away.
  const stranger = phone('stranger', 'x'.repeat(43));
  const refusedHello = await stranger.hello();
  check(refusedHello.t === 'error' && (await stranger.closed) === 4003, 'a wrong key is refused');

  for (const p of [a, b2]) p.ws.close(1000);
} catch (err) {
  check(false, 'run', err.message);
}
console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);
