/**
 * Keys and encryption for the shared list.
 *
 * The app generates the list key: 32 random bytes from the OS CSPRNG, never a
 * passphrase anyone typed, so it cannot be guessed at any budget. The key
 * travels in the fragment of an invite link and is never sent to a server:
 * URL fragments are not part of HTTP requests.
 *
 * Live sync derives everything it needs from that key (`liveKeys` below), so
 * the sync server only ever holds ciphertext.
 *
 * The trade this makes is explicit: possession of the link is possession of
 * the list. Guard the link like a house key, and rotate it (Settings, Shared
 * List, Rotate Key) if it ever goes somewhere it shouldn't.
 */

const IV_BYTES = 12;
const KEY_BYTES = 32;

function subtle() {
  if (!globalThis.crypto?.subtle) {
    throw new Error(
      'This browser cannot encrypt here. Web Crypto needs a secure context, ' +
        'so use the https:// site rather than opening the file directly.',
    );
  }
  return globalThis.crypto.subtle;
}

export function isSupported() {
  return Boolean(globalThis.crypto?.subtle);
}

// ── Encoding ─────────────────────────────────────────────────────────────

export function toBase64(bytes) {
  let bin = '';
  for (const b of new Uint8Array(bytes)) bin += String.fromCharCode(b);
  return btoa(bin);
}

export function fromBase64(text) {
  const bin = atob(text);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

/** URL-safe, unpadded — the key has to survive being pasted into a link. */
function toBase64Url(bytes) {
  return toBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(text) {
  return fromBase64(text.replace(/-/g, '+').replace(/_/g, '/'));
}

// ── Keys ─────────────────────────────────────────────────────────────────

/** A fresh 256-bit key, as a 43-character URL-safe string. */
export function generateKey() {
  return toBase64Url(globalThis.crypto.getRandomValues(new Uint8Array(KEY_BYTES)));
}

export function isValidKey(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!/^[A-Za-z0-9_-]{43}$/.test(trimmed)) return false;
  try {
    return fromBase64Url(trimmed).length === KEY_BYTES;
  } catch {
    return false;
  }
}

// ── Live sync ────────────────────────────────────────────────────────────

/**
 * Everything live sync needs, derived from the list key with HKDF so that no
 * two uses share key material:
 *   room  where the household's records live on the sync server
 *   auth  proof of the key, which the server checks before any read or write
 *   id    record ids, so the server cannot tell which item a record is about
 *   seal/open  each record's value, AES-GCM with a fresh IV
 * The server only ever sees `room`, `auth`, ids and ciphertext.
 */
export async function liveKeys(keyString) {
  const trimmed = String(keyString).trim();
  if (!isValidKey(trimmed)) throw new Error('That is not a valid list key.');
  const base = await subtle().importKey('raw', fromBase64Url(trimmed), 'HKDF', false, [
    'deriveBits',
    'deriveKey',
  ]);
  const info = (label) => ({
    name: 'HKDF',
    hash: 'SHA-256',
    salt: new TextEncoder().encode('shopping-pal live v1'),
    info: new TextEncoder().encode(label),
  });
  const bits = async (label, n) => toBase64Url(await subtle().deriveBits(info(label), base, n));

  const room = await bits('room', 192);
  const auth = await bits('auth', 256);
  const idKey = await subtle().deriveKey(info('record id'), base, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const dataKey = await subtle().deriveKey(info('record data'), base, { name: 'AES-GCM', length: 256 }, false, [
    'encrypt',
    'decrypt',
  ]);
  const ids = new Map();

  return {
    room,
    auth,
    async id(recordKey) {
      let id = ids.get(recordKey);
      if (!id) {
        const mac = await subtle().sign('HMAC', idKey, new TextEncoder().encode(recordKey));
        id = toBase64Url(mac).slice(0, 32);
        ids.set(recordKey, id);
      }
      return id;
    },
    /** Seals { k: recordKey, v: value }; the id is bound in as associated data. */
    async seal(id, payload) {
      const iv = globalThis.crypto.getRandomValues(new Uint8Array(IV_BYTES));
      const data = new TextEncoder().encode(JSON.stringify(payload));
      const ct = await subtle().encrypt({ name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(id) }, dataKey, data);
      return `${toBase64Url(iv)}.${toBase64Url(ct)}`;
    },
    async open(id, sealed) {
      const [iv, ct] = String(sealed).split('.');
      const plain = await subtle().decrypt(
        { name: 'AES-GCM', iv: fromBase64Url(iv), additionalData: new TextEncoder().encode(id) },
        dataKey,
        fromBase64Url(ct),
      );
      return JSON.parse(new TextDecoder().decode(plain));
    },
  };
}
