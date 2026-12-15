/**
 * Add from another app (spec 17).
 *
 * A sibling app, such as the nutrition app, hands Cartload a short shopping
 * list in the link it opens: `#/list?add=<payload>`. The payload is base64url
 * JSON:
 *
 *   { "v": 1, "from": "Nutrition", "for": "Tuesday dinners",
 *     "items": [{ "name": "Chicken thighs", "qty": 2, "note": "2 lb" }] }
 *
 * Nothing is added until someone confirms it, so a link from anywhere can at
 * most offer items. Everything in it is treated as untrusted text and capped.
 */
import { normalize } from './util.js';
import { matchLines } from './receipts.js';

export const MAX_ITEMS = 60;
const MAX_NAME = 80;
const MAX_NOTE = 80;
const MAX_LABEL = 40;

function clean(value, max) {
  return String(value ?? '')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function toBase64Url(text) {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text) {
  const bin = atob(String(text).replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
}

/** Build the payload a sibling app puts after `?add=`. */
export function encodeHandoff({ from = '', for: forLabel = '', items = [] }) {
  return toBase64Url(JSON.stringify({ v: 1, from, for: forLabel, items }));
}

/**
 * Read a payload. Returns null when it can't be read or has no items.
 * Repeated names are merged, so "Eggs" twice is one row.
 */
export function decodeHandoff(encoded) {
  let data;
  try {
    data = JSON.parse(fromBase64Url(encoded));
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object' || !Array.isArray(data.items)) return null;

  const rows = [];
  const byKey = new Map();
  for (const raw of data.items) {
    const name = clean(typeof raw === 'string' ? raw : raw?.name, MAX_NAME);
    if (!name) continue;
    const qtyNum = Math.round(Number(raw?.qty));
    const qty = Number.isFinite(qtyNum) && qtyNum >= 1 ? Math.min(qtyNum, 99) : 1;
    const note = clean(raw?.note, MAX_NOTE);
    const key = normalize(name);
    const seen = byKey.get(key);
    if (seen) {
      seen.qty = Math.min(seen.qty + qty, 99);
      if (note && !seen.note) seen.note = note;
      continue;
    }
    if (rows.length >= MAX_ITEMS) break;
    const row = { name, qty, note };
    byKey.set(key, row);
    rows.push(row);
  }
  if (!rows.length) return null;
  return {
    from: clean(data.from, MAX_LABEL) || 'Another App',
    for: clean(data.for, MAX_LABEL),
    items: rows,
  };
}

/**
 * Match each offered item to the catalog, the way receipt lines are matched:
 * a taught alias or a clear match uses the existing item, anything else
 * becomes a new item with the name as given. Items already on the list start
 * unticked, so confirming never changes what someone already has.
 */
export function planHandoff(offered, catalog, { aliases = {}, onList = new Set() } = {}) {
  const matches = matchLines(offered, catalog, aliases);
  return matches.map(({ line, itemId }) => {
    const item = itemId ? catalog.find((i) => i.id === itemId) : null;
    const already = Boolean(itemId && onList.has(itemId));
    return {
      name: line.name,
      qty: line.qty,
      note: line.note,
      itemId: itemId || null,
      itemName: item?.name ?? null,
      onList: already,
      include: !already,
    };
  });
}
