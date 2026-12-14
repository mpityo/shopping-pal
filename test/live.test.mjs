// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as r from '../assets/js/records.js';
import * as room from '../worker/src/room-core.js';
import { liveKeys, generateKey } from '../assets/js/crypto.js';

const sample = () => ({
  list: { milk: { qty: 1, checked: false, updatedAt: 5 }, 'a:b': { qty: 2 } },
  overrides: { eggs: { dept: 'dairy' } },
  deptOverrides: {},
  aliases: { 'gv mlk': 'milk' },
  importedReceipts: { 'fp:1': { date: '2026-12-01' } },
  unmatched: {},
  trips: [
    { id: 't2', date: '2026-12-10', items: [] },
    { id: 't1', date: '2026-12-01', items: [] },
  ],
  customs: [{ id: 'tahini', name: 'Tahini' }],
  manualDeals: [],
  archived: ['kale'],
  unmatchedIgnored: [],
  people: [
    { id: 'p2', name: 'Sam' },
    { id: 'p1', name: 'Matt' },
  ],
});

test('records round-trip the shared state, keeping ids with colons and people order', () => {
  const shared = sample();
  const back = r.fromRecords(r.toRecords(shared));
  assert.deepEqual(back.list, shared.list);
  assert.deepEqual(back.importedReceipts, shared.importedReceipts);
  assert.deepEqual(back.trips.map((t) => t.id), ['t1', 't2']);
  assert.deepEqual(back.people, shared.people);
  assert.deepEqual(back.archived, ['kale']);
  // Stable: records of the rebuilt state hash the same.
  const a = r.toRecords(shared);
  const b = r.toRecords(back);
  for (const [k, v] of a) assert.equal(r.hashValue(b.get(k)), r.hashValue(v), k);
});

test('hash ignores key order but not values', () => {
  assert.equal(r.hashValue({ a: 1, b: 2 }), r.hashValue({ b: 2, a: 1 }));
  assert.notEqual(r.hashValue({ a: 1 }), r.hashValue({ a: 2 }));
});

test('clocks sort in time order and survive a phone whose clock runs behind', () => {
  const c1 = r.nextClock(null, 1000, 'aa');
  const c2 = r.nextClock(c1, 1000, 'aa');
  const c3 = r.nextClock(c2, 2000, 'aa');
  assert.ok(c1 < c2 && c2 < c3);
  // Heard from a phone ahead of us: our next edit still sorts after it.
  const ahead = r.nextClock(null, 9_000_000, 'bb');
  const seen = r.observeClock(c3, ahead);
  assert.ok(r.nextClock(seen, 3000, 'aa') > ahead);
  assert.equal(r.compareClocks(c1, c1), 0);
  assert.equal(r.compareClocks(null, c1), -1);
});

test('local changes: edits, additions and deletes, nothing when unchanged', () => {
  const current = r.toRecords(sample());
  const known = {};
  for (const [k, v] of current) known[k] = ['c', r.hashValue(v)];
  assert.equal(r.localChanges(known, current).length, 0);

  const next = sample();
  next.list.milk.checked = true;
  delete next.list['a:b'];
  next.archived.push('beets');
  const changes = r.localChanges(known, r.toRecords(next));
  const byKey = Object.fromEntries(changes.map((c) => [c.key, c]));
  assert.ok(byKey['l:milk'].value.checked);
  assert.equal(byKey['l:a:b'].value, undefined);
  assert.equal(byKey['l:a:b'].hash, null);
  assert.equal(byKey['a:beets'].value, true);
  assert.equal(changes.length, 3);

  // A delete already known is not sent again.
  known['l:gone'] = ['c', null];
  assert.equal(r.localChanges(known, r.toRecords(next)).length, 3);
});

test('live keys: separate room, auth and ids; records only open with the right key and id', async () => {
  const key = generateKey();
  const a = await liveKeys(key);
  const b = await liveKeys(key);
  assert.equal(a.room, b.room);
  assert.notEqual(a.room, a.auth);
  assert.ok(!a.room.includes(key.slice(0, 10)));
  const id = await a.id('l:milk');
  assert.equal(id, await b.id('l:milk'));
  assert.notEqual(id, await a.id('l:eggs'));
  const sealed = await a.seal(id, { k: 'l:milk', v: { checked: true } });
  assert.deepEqual(await b.open(id, sealed), { k: 'l:milk', v: { checked: true } });
  // Moved to another record id: refused.
  await assert.rejects(b.open(await a.id('l:eggs'), sealed));
  const other = await liveKeys(generateKey());
  await assert.rejects(other.open(id, sealed));
});

const clock = (ms, dev = 'aa') => r.formatClock(ms, 0, dev);
const rid = (n) => `record${String(n).padStart(12, '0')}`;

test('room: first phone claims it, a wrong key is refused', async () => {
  const s = room.memoryStore();
  const auth = 'a'.repeat(43);
  assert.equal(await room.authorize(s, auth), true);
  assert.equal(await room.authorize(s, auth), true);
  assert.equal(await room.authorize(s, 'b'.repeat(43)), false);
  assert.equal(await room.authorize(s, 'short'), false);
});

test('room: newest clock wins, whichever arrives first, and catch-up pages', async () => {
  const s = room.memoryStore();
  let res = await room.put(s, [{ k: rid(1), c: clock(2000), d: 'new' }]);
  assert.equal(res.kept.length, 1);
  // An older edit arriving late is refused, and the sender is told the newer one.
  res = await room.put(s, [{ k: rid(1), c: clock(1000, 'bb'), d: 'old' }]);
  assert.equal(res.kept.length, 0);
  assert.equal(res.newer[0].d, 'new');
  res = await room.put(s, [{ k: rid(1), c: clock(3000, 'bb'), d: 'newest' }]);
  assert.equal(res.kept[0].s, 2);

  const recs = Array.from({ length: room.LIMITS.page + 5 }, (_, i) => ({ k: rid(i + 10), c: clock(5000), d: 'x' }));
  for (let i = 0; i < recs.length; i += room.LIMITS.recordsPerPut) {
    await room.put(s, recs.slice(i, i + room.LIMITS.recordsPerPut));
  }
  let page = await room.changesSince(s, 0);
  assert.equal(page.recs.length, room.LIMITS.page);
  assert.equal(page.more, true);
  page = await room.changesSince(s, page.seq);
  assert.equal(page.more, false);
  assert.equal(page.recs.length, 6);
  const fromAhead = await room.changesSince(s, 99_999);
  assert.equal(fromAhead.reset, true);
});

test('room: malformed and oversized records are refused', async () => {
  const s = room.memoryStore();
  await assert.rejects(room.put(s, [{ k: 'x', c: clock(1), d: '' }]), room.RoomError);
  await assert.rejects(room.put(s, [{ k: rid(1), c: 'nope', d: '' }]), room.RoomError);
  await assert.rejects(
    room.put(s, [{ k: rid(1), c: clock(1), d: 'x'.repeat(room.LIMITS.recordBytes + 1) }]),
    room.RoomError,
  );
});
