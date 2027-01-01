/**
 * The List and in-store mode, without the DOM (spec 06): how the list is
 * grouped for each sort, which group you are in while shopping, and the
 * short plain words the screens use for counts and dates. Tested in Node.
 */

/** Sort options, as `prefs.groupBy` values (unchanged from Shopping Pal) and their labels. */
export const SORTS = [
  ['dept', 'Aisle'],
  ['store', 'Store'],
  ['section', 'Section'],
  ['person', 'Person'],
  ['none', 'A to Z'],
  ['recent', 'Newest First'],
];

/** Spec 22: these show the whole list as one card, with no headers. */
export const FLAT_SORTS = new Set(['none', 'recent']);

export function sortKey(value) {
  return SORTS.some(([key]) => key === value) ? value : 'dept';
}

/** The words on the List's sort button: "Sorted by Aisle", "Sorted A to Z", "Newest First". */
export function sortButtonLabel(value) {
  const sort = sortKey(value);
  const label = SORTS.find(([key]) => key === sort)[1];
  if (sort === 'recent') return label;
  if (sort === 'none') return `Sorted ${label}`;
  return `Sorted by ${label}`;
}

const byName = (a, b) => String(a.name).localeCompare(String(b.name));
/** Newest added first; ties (and entries from before addedAt) A to Z. */
const byNewest = (a, b) => (Number(b.addedAt) || 0) - (Number(a.addedAt) || 0) || byName(a, b);
/** By Store keeps the order it's given: the store's walk, then A to Z (store.listEntries). */
const asGiven = () => 0;
const orderFor = (sort) => (sort === 'recent' ? byNewest : sort === 'store' ? asGiven : byName);

/**
 * Group list entries for a sort.
 *
 *   dept:    by each item's department, in the store's walking order
 *   store:   by the store it's for (`at`, `atKey`), A to Z, Any Store last (spec 24)
 *   section: by the Notes section, in catalog order (`sections`), new ones last
 *   person:  by who it's for, in household order, with Everyone last
 *   none:    one group, A to Z
 *   recent:  one group, newest added first (spec 22)
 *
 * Returns [{ key, label, items, total, picked, left }], items A to Z
 * (newest first for `recent`).
 */
export function groupEntries(entries, sort, { departments = [], sections = [], people = [] } = {}) {
  sort = sortKey(sort);
  const buckets = new Map();
  const add = (key, label, rank, entry) => {
    if (!buckets.has(key)) buckets.set(key, { key, label, rank, items: [] });
    buckets.get(key).items.push(entry);
  };

  const deptRank = new Map(departments.map((d, i) => [d.id, i]));
  const sectionRank = new Map(sections.map((s, i) => [s, i]));
  const personRank = new Map(people.map((p, i) => [p.id, i]));
  const fallbackDept = departments.find((d) => d.id === 'other') ?? departments[departments.length - 1];

  for (const entry of entries) {
    if (sort === 'dept') {
      const dept = departments.find((d) => d.id === entry.dept) ?? fallbackDept;
      if (dept) add(dept.id, dept.name, deptRank.get(dept.id) ?? 999, entry);
      else add('other', 'Other', 999, entry);
    } else if (sort === 'store') {
      if (entry.atKey) add(`s:${entry.atKey}`, entry.at, 0, entry);
      else add('any', 'Any Store', 1000, entry);
    } else if (sort === 'section') {
      const section = entry.section || 'Other';
      add(section, section, sectionRank.get(section) ?? 900, entry);
    } else if (sort === 'person') {
      if (entry.person) {
        const person = people.find((p) => p.id === entry.person);
        const name = person?.name && !/^Person \d+$/.test(person.name) ? person.name : 'Someone';
        add(`p:${entry.person}`, name, personRank.get(entry.person) ?? 900, entry);
      } else {
        add('everyone', 'Everyone', 1000, entry);
      }
    } else {
      add('all', sort === 'recent' ? 'Newest First' : 'All Items', 0, entry);
    }
  }

  return [...buckets.values()]
    .sort((a, b) => a.rank - b.rank || a.label.localeCompare(b.label))
    .map(({ key, label, items }) => {
      const sorted = [...items].sort(orderFor(sort));
      const picked = sorted.filter((e) => e.checked).length;
      return { key, label, items: sorted, total: sorted.length, picked, left: sorted.length - picked };
    });
}

/**
 * Unchecked first, checked after, each A to Z (newest first for the
 * `recent` sort), so the next thing to get is at the top.
 */
export function shoppingOrder(items, sort) {
  const order = orderFor(sort);
  return [...items].sort((a, b) => Number(Boolean(a.checked)) - Number(Boolean(b.checked)) || order(a, b));
}

/**
 * In-store mode's layout (spec 24): every group stays, open and in walking
 * order, whether or not it's done. `current` is the first with something
 * left, or null when all is picked up. Items are in shopping order.
 */
export function inStorePlan(groups, sort) {
  const ordered = groups.map((g) => ({ ...g, items: shoppingOrder(g.items, sort) }));
  return { groups: ordered, current: ordered.find((g) => g.left > 0) ?? null };
}

/**
 * The numbers on the List's Start Shopping card. `dealIds`: ids of items on BOGO.
 * `noteHere(note)` says whether a "BOGO" note counts at this store (spec 19).
 */
export function listSummary(entries, dealIds = new Set(), noteHere = (n) => /bogo/i.test(n || '')) {
  return {
    count: entries.length,
    aisles: new Set(entries.map((e) => e.dept || 'other')).size,
    left: entries.filter((e) => !e.checked).length,
    aislesLeft: new Set(entries.filter((e) => !e.checked).map((e) => e.dept || 'other')).size,
    onDeal: entries.filter((e) => dealIds.has(e.id) || noteHere(e.note)).length,
    picked: entries.filter((e) => e.checked).length,
  };
}

export function plural(n, one, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

/** A YYYY-MM-DD date as a local calendar day (noon, so no time zone tips it over). */
function localDay(iso) {
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return null;
  return new Date(y, m - 1, d, 12);
}

/**
 * When a deal ends, in plain words: "today", "tomorrow", "Tuesday" within
 * the week, then "Dec 22". Null for a date that can't be read or has passed.
 */
export function endsOn(iso, now = new Date()) {
  const day = localDay(iso);
  if (!day) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
  const days = Math.round((day - today) / 86_400_000);
  if (days < 0) return null;
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  if (days < 7) return day.toLocaleDateString('en-US', { weekday: 'long' });
  return day.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/** "just now", "4 min ago", "2 hr ago". */
export function ago(ts, now = Date.now()) {
  const mins = Math.floor((now - ts) / 60_000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins} min ago`;
  return `${Math.floor(mins / 60)} hr ago`;
}

/** "Publix store #111" -> "Publix". */
export function storeShortName(name) {
  const text = String(name || '').trim();
  if (!text) return 'Publix';
  return text.replace(/\s*(store\s*)?#?\d+\s*$/i, '').trim() || 'Publix';
}

/** Which ad a deals-row snooze belongs to: a new ad brings the row back. */
export function adKey(feed) {
  return feed?.validThrough || feed?.updated || null;
}

/**
 * Picks out what another phone just checked off, from the list before and
 * after a change that came over live sync. Only checks made in the last
 * `windowMs` count, so the first sync of an old list isn't news.
 */
export function newRemoteChecks(before, after, now = Date.now(), windowMs = 15 * 60_000) {
  const out = [];
  for (const [id, entry] of Object.entries(after || {})) {
    if (!entry?.checked || before?.[id]?.checked) continue;
    const at = entry.updatedAt ?? 0;
    if (now - at > windowMs) continue;
    out.push({ id, at, by: entry.checkedBy ?? null });
  }
  return out.sort((a, b) => b.at - a.at);
}

/**
 * When the ad was refreshed, in plain words: "today", "yesterday", a weekday
 * within the week, then "Dec 9". Null when it can't be read.
 */
export function updatedOn(iso, now = new Date()) {
  const day = localDay(iso);
  if (!day) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 12);
  const days = Math.round((today - day) / 86_400_000);
  if (days <= 0) return 'today';
  if (days === 1) return 'yesterday';
  if (days < 7) return day.toLocaleDateString('en-US', { weekday: 'long' });
  return day.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/** "Publix · ends Tuesday · updated Monday", from the BOGO feed (spec 07). */
export function adLine(feed, now = new Date()) {
  if (!feed || feed.status !== 'ok') return '';
  const ends = endsOn(feed.validThrough, now);
  const updated = updatedOn(feed.updated, now);
  return [storeShortName(feed.store), ends ? `ends ${ends}` : null, updated ? `updated ${updated}` : null]
    .filter(Boolean)
    .join(' · ');
}

/**
 * The Deals summary: of the deals on things you buy (one per item), how many
 * are already on the list, and which ids Add All would add.
 */
export function dealSummary(matches, onList) {
  const ids = [...new Set(matches.map((m) => m.item.id))];
  const already = ids.filter((id) => onList.has(id));
  return { count: ids.length, onList: already.length, toAdd: ids.filter((id) => !onList.has(id)) };
}

/**
 * Type-ahead order (spec 09). An exact name comes first; then things you buy
 * that match well (a word starts with what's typed), most bought first; then
 * the rest by how well they match. So "mil" offers Milk before Mildew remover.
 * `score(item)` is the text score (0 = no match, 200+ = the exact name, 100+ =
 * a word starts with it); `stats` is insights.itemStats(trips).
 */
export const EXACT_SCORE = 200;
export const GOOD_SCORE = 100;

export function rankSearch(items, score, stats = new Map(), limit = 6) {
  return items
    .map((item, i) => {
      const text = score(item);
      const count = stats.get(item.id)?.count ?? 0;
      const tier = text >= EXACT_SCORE ? 3 : text >= GOOD_SCORE && count ? 2 : 1;
      return { item, i, text, count, tier };
    })
    .filter((r) => r.text > 0)
    .sort((a, b) => b.tier - a.tier || b.text - a.text || b.count - a.count || a.i - b.i)
    .slice(0, limit)
    .map((r) => r.item);
}

/**
 * Buy Again chips (spec 09): items due again by your own trips, not on the
 * list and not archived, most overdue first. `due` is insights.dueItems().
 */
export function buyAgainPicks(due, items, limit = 6) {
  const live = new Map(items.filter((i) => !i.archived).map((i) => [i.id, i]));
  return due
    .map((s) => live.get(s.id))
    .filter(Boolean)
    .slice(0, limit);
}

/** The List's group head count (spec 09): what's left, or Done. */
export function leftLabel(group) {
  return group.left ? String(group.left) : 'Done';
}

/** In-store header (spec 09): "7 left · 3 picked up". */
export function storeCount(left, picked) {
  if (!left) return `All ${plural(picked, 'item')} picked up`;
  return picked ? `${left} left · ${picked} picked up` : `${plural(left, 'item')} to get`;
}

/**
 * What Finish says (spec 19): "13 of 13 picked up", or
 * "11 of 13 picked up. 2 stay on the list." No celebration copy.
 */
export function finishLine(picked, total) {
  const left = total - picked;
  const head = `${picked} of ${total} picked up`;
  return left > 0 ? `${head}. ${left} ${left === 1 ? 'stays' : 'stay'} on the list.` : head;
}

/**
 * Deals are tied to the store you shop (spec 19): a Publix BOGO only counts
 * as a deal when this phone is shopping a Publix. `storeName` is the store in
 * use; `dealStoreName` the ad's store ("Publix"), or a hand-added deal's.
 * A deal with no store (added by hand, left blank) counts everywhere.
 */
export function dealsAtStore(storeName, dealStoreName) {
  const at = String(dealStoreName || '').trim().toLowerCase();
  if (!at) return true;
  const here = String(storeName || '').trim().toLowerCase();
  if (!here) return false;
  const word = at.split(/\s+/)[0];
  return here.includes(word) || at.includes(here.split(/\s+/)[0]);
}

/**
 * "Heading out" (spec 19). A phone that taps Start Shopping on a shared list
 * leaves a small note in deptOverrides, the field that already syncs as 'd'
 * records, under `@shop/<phone>`: { by, at }. Older phones only read plain
 * department ids, so they ignore it, and Done or Finish deletes it.
 */
export const SHOP_PREFIX = '@shop/';
/** A shop older than this is taken to be over, in case a phone never said so. */
export const SHOP_FOR_MS = 3 * 60 * 60_000;

export const shopKey = (phone) => `${SHOP_PREFIX}${phone}`;

/** The other phones shopping now, newest first: [{ phone, by, at }]. */
export function othersShopping(overrides = {}, myPhone = '', now = Date.now()) {
  const out = [];
  for (const [key, value] of Object.entries(overrides || {})) {
    if (!key.startsWith(SHOP_PREFIX) || !value || typeof value !== 'object') continue;
    const phone = key.slice(SHOP_PREFIX.length);
    if (phone === myPhone) continue;
    const at = Number(value.at) || 0;
    if (now - at > SHOP_FOR_MS || at - now > 5 * 60_000) continue;
    out.push({ phone, by: value.by ?? null, at });
  }
  return out.sort((a, b) => b.at - a.at);
}

/** "Matt is shopping. Add anything now." */
export function headingOutLine(name) {
  return `${name || 'Someone'} is shopping. Add anything now.`;
}

/**
 * The number on the List tab and the app icon (spec 19): every item before
 * a shop starts, then what's left once something is checked or the phone is
 * in the store. 0 clears the badge.
 */
export function badgeCount(entries, inStore = false) {
  const left = entries.filter((e) => !e.checked).length;
  const started = inStore || entries.some((e) => e.checked);
  return started ? left : entries.length;
}

/**
 * Is a "BOGO" note a deal at this store? "BOGO at Publix" names its store, so
 * it counts only on a Publix trip, ad loaded or not. A bare "BOGO" follows
 * the ad (`adHere`). Anything without "BOGO" is just a note.
 */
export function noteDealHere(note, storeName, adHere = true) {
  const text = String(note || '');
  if (!/bogo/i.test(text)) return false;
  const at = text.match(/\bbogo\s+at\s+(.+)$/i);
  return at ? dealsAtStore(storeName, at[1]) : adHere;
}
