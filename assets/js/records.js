/**
 * The household's shared state as small, separately synced records.
 *
 * Live sync sends one record per thing that changed ("milk is checked",
 * "trip on Dec 14"), not the whole state. Each record is decided on its own
 * by last-writer-wins, and a delete is a record too, so an edit on one phone
 * can never be undone by another phone's stale copy of something else, and
 * deletes stay deleted. DOM-free, so it is tested in Node.
 *
 * Record keys: `<kind>:<id>`. The id is everything after the first colon,
 * because receipt wordings and fingerprints may contain colons themselves.
 */

/** kind -> how a shared field maps to records. */
const MAPS = [
  // Objects keyed by id: one record per entry.
  { kind: 'l', field: 'list', type: 'object' },
  { kind: 'o', field: 'overrides', type: 'object' },
  { kind: 'd', field: 'deptOverrides', type: 'object' },
  { kind: 'al', field: 'aliases', type: 'object' },
  { kind: 'r', field: 'importedReceipts', type: 'object' },
  { kind: 'u', field: 'unmatched', type: 'object' },
  // Arrays of things with an id.
  { kind: 't', field: 'trips', type: 'byId' },
  { kind: 'c', field: 'customs', type: 'byId' },
  { kind: 'm', field: 'manualDeals', type: 'byId' },
  // Arrays of plain ids: the record just says "yes".
  { kind: 'a', field: 'archived', type: 'set' },
  { kind: 'ui', field: 'unmatchedIgnored', type: 'set' },
];

/** Fields that live sync owns. Tombstone fields are not needed: a delete is a record. */
export const RECORD_FIELDS = [...MAPS.map((m) => m.field), 'people'];

/** Shared state -> Map of record key -> value. */
export function toRecords(shared) {
  const out = new Map();
  for (const { kind, field, type } of MAPS) {
    const value = shared?.[field];
    if (!value) continue;
    if (type === 'object') {
      for (const [id, v] of Object.entries(value)) if (v != null) out.set(`${kind}:${id}`, v);
    } else if (type === 'byId') {
      for (const v of value) if (v?.id != null) out.set(`${kind}:${v.id}`, v);
    } else {
      for (const id of value) out.set(`${kind}:${id}`, true);
    }
  }
  // People keep their order, and two phones adding someone at once both win.
  (shared?.people ?? []).forEach((p, i) => {
    if (p?.id != null) out.set(`p:${p.id}`, { ...p, i });
  });
  return out;
}

/** Map of record key -> value -> the shared fields, in the shapes the store uses. */
export function fromRecords(records) {
  const shared = {};
  const byKind = new Map(MAPS.map((m) => [m.kind, m]));
  for (const m of MAPS) shared[m.field] = m.type === 'object' ? {} : [];
  const people = [];
  for (const [key, value] of records) {
    const cut = key.indexOf(':');
    const kind = key.slice(0, cut);
    const id = key.slice(cut + 1);
    if (kind === 'p') {
      const { i = 0, ...person } = value;
      people.push({ i, person });
      continue;
    }
    const m = byKind.get(kind);
    if (!m) continue;
    if (m.type === 'object') shared[m.field][id] = value;
    else if (m.type === 'byId') shared[m.field].push(value);
    else shared[m.field].push(id);
  }
  shared.trips.sort((a, b) => String(a.date).localeCompare(String(b.date)) || String(a.id).localeCompare(String(b.id)));
  shared.customs.sort((a, b) => String(a.id).localeCompare(String(b.id)));
  shared.manualDeals.sort((a, b) => String(a.id).localeCompare(String(b.id)));
  shared.archived.sort();
  shared.unmatchedIgnored.sort();
  shared.people = people.sort((a, b) => a.i - b.i || String(a.person.id).localeCompare(String(b.person.id))).map((p) => p.person);
  return shared;
}

/** JSON with sorted keys, so the same value always hashes the same. */
export function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`;
}

/** A short fingerprint of a value; only compared on this phone. */
export function hashValue(value) {
  const text = stableStringify(value);
  // FNV-1a, two lanes for 64 bits' worth of collision room.
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
  }
  return `${a.toString(36)}${b.toString(36)}`;
}

/**
 * Hybrid logical clock, as a string that sorts in time order: milliseconds,
 * a counter for edits within one millisecond (or a phone whose clock runs
 * behind one it has heard from), and the device, which breaks exact ties the
 * same way on every phone.
 */
export function nextClock(last, now, device) {
  const prev = parseClock(last);
  let ms = Math.max(now, prev.ms);
  const counter = ms === prev.ms ? prev.counter + 1 : 0;
  return formatClock(ms, counter, device);
}

/** Move this phone's clock past one heard from another phone. */
export function observeClock(last, seen) {
  return compareClocks(seen, last) > 0 ? seen : last;
}

export function formatClock(ms, counter, device) {
  return `${ms.toString(36).padStart(9, '0')}.${counter.toString(36).padStart(4, '0')}.${device}`;
}

export function parseClock(clock) {
  if (!clock) return { ms: 0, counter: -1, device: '' };
  const [ms, counter, device = ''] = String(clock).split('.');
  return { ms: parseInt(ms, 36) || 0, counter: parseInt(counter, 36) || 0, device };
}

export function compareClocks(a, b) {
  if (a === b) return 0;
  if (!a) return -1;
  if (!b) return 1;
  return a < b ? -1 : 1;
}

/**
 * What changed locally since the last known state of every record.
 * `known` is { key: [clock, hash] }, hash null for a deleted record.
 * Returns [{ key, value, hash }], value undefined for a delete.
 */
export function localChanges(known, current) {
  const changes = [];
  for (const [key, value] of current) {
    const hash = hashValue(value);
    if (known[key]?.[1] !== hash) changes.push({ key, value, hash });
  }
  for (const [key, entry] of Object.entries(known)) {
    if (entry[1] != null && !current.has(key)) changes.push({ key, value: undefined, hash: null });
  }
  return changes;
}
