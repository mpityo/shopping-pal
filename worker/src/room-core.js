/**
 * One household's sync room, independent of Cloudflare so it can be tested
 * in Node. The room only ever holds ciphertext: record ids are hashes, and
 * values are sealed on the phones with a key the server never sees.
 *
 * Storage adapter:
 *   getMeta(name) / setMeta(name, value)
 *   getRecord(k) -> { k, c, d, s } | null
 *   putRecord({ k, c, d, s })
 *   since(seq, limit) -> records with s > seq, oldest first
 *   count() -> number of records
 */

export const LIMITS = {
  recordBytes: 64 * 1024,
  recordsPerPut: 500,
  records: 50_000,
  page: 1000,
};

const ID = /^[A-Za-z0-9_-]{16,64}$/;
const CLOCK = /^[0-9a-z]{9}\.[0-9a-z]{4}\.[A-Za-z0-9_-]{1,32}$/;

export async function sha256(text) {
  const bytes = new TextEncoder().encode(text);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export function validRoom(id) {
  return ID.test(id ?? '');
}

/**
 * Check the household's proof of the key. The first phone to arrive at an
 * empty room sets it; a room id is itself derived from the key, so nobody
 * without the invite link can find the room to claim it first.
 */
export async function authorize(store, auth) {
  if (!ID.test(auth ?? '')) return false;
  const hash = await sha256(`auth:${auth}`);
  const stored = await store.getMeta('authHash');
  if (!stored) {
    await store.setMeta('authHash', hash);
    return true;
  }
  return stored === hash;
}

/** Records changed after `since`, a page at a time. */
export async function changesSince(store, since = 0) {
  const seq = Number((await store.getMeta('seq')) ?? 0);
  const from = Number.isFinite(Number(since)) ? Math.max(0, Number(since)) : 0;
  // A phone that is ahead of the room (the room was reset) starts over.
  const start = from > seq ? 0 : from;
  const recs = await store.since(start, LIMITS.page);
  const more = recs.length === LIMITS.page;
  return { recs, seq: more ? recs.at(-1).s : seq, more, reset: from > seq };
}

/**
 * Apply records from a phone. A record is kept only if its clock is newer
 * than the one the room has, so the newest edit wins whichever phone sends
 * first. Returns what was kept (to pass on to the other phones) and, for
 * anything refused, the room's newer copy (so the sender catches up).
 */
export async function put(store, recs) {
  if (!Array.isArray(recs)) throw new RoomError('Expected a list of records');
  if (recs.length > LIMITS.recordsPerPut) throw new RoomError('Too many records at once');
  let seq = Number((await store.getMeta('seq')) ?? 0);
  let count = null;
  const kept = [];
  const newer = [];
  for (const rec of recs) {
    if (!rec || !ID.test(rec.k ?? '') || !CLOCK.test(rec.c ?? '')) throw new RoomError('Malformed record');
    if (rec.d != null && (typeof rec.d !== 'string' || rec.d.length > LIMITS.recordBytes)) {
      throw new RoomError('Record too large');
    }
    const existing = await store.getRecord(rec.k);
    if (existing && existing.c >= rec.c) {
      if (existing.c > rec.c) newer.push(existing);
      continue;
    }
    if (!existing) {
      count ??= await store.count();
      if (count >= LIMITS.records) throw new RoomError('This list is full');
      count++;
    }
    seq++;
    const stored = { k: rec.k, c: rec.c, d: rec.d ?? null, s: seq };
    await store.putRecord(stored);
    kept.push(stored);
  }
  if (kept.length) await store.setMeta('seq', seq);
  return { kept, newer, seq };
}

export class RoomError extends Error {}

/** An in-memory store, for tests and local experiments. */
export function memoryStore() {
  const meta = new Map();
  const records = new Map();
  return {
    async getMeta(name) {
      return meta.get(name) ?? null;
    },
    async setMeta(name, value) {
      meta.set(name, value);
    },
    async getRecord(k) {
      return records.get(k) ?? null;
    },
    async putRecord(rec) {
      records.set(rec.k, rec);
    },
    async since(seq, limit) {
      return [...records.values()].filter((r) => r.s > seq).sort((a, b) => a.s - b.s).slice(0, limit);
    },
    async count() {
      return records.size;
    },
  };
}
