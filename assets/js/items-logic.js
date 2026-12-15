/**
 * Items, without the DOM (spec 12): which items each chip shows, how they're
 * sorted, and the short second line that says when something is due or was
 * last bought. Tested in Node.
 *
 * `stats` is insights.itemStats(trips): item id -> { count, last, daysSince,
 * cadence, dueRatio, dueInDays }. `dealIds` is the set of item ids with a
 * strong deal match this week (views/deal-info.js).
 */
import { relativeDays } from './insights.js';

/** The chips, as `prefs.itemsFilter` values, and their labels. */
export const ITEM_FILTERS = [
  ['all', 'All'],
  ['due', 'Due Soon'],
  ['deal', 'On Deal'],
  ['bought', 'Bought Before'],
];

/** The sorts, as `prefs.itemsSort` values, and their labels. */
export const ITEM_SORTS = [
  ['aisle', 'Aisle'],
  ['name', 'A to Z'],
  ['last', 'Last Bought'],
];

/** Same threshold as Buy Again and Trends' Due Again (insights.dueItems). */
const DUE_RATIO = 0.85;

export function itemFilterKey(value) {
  return ITEM_FILTERS.some(([key]) => key === value) ? value : 'all';
}

export function itemSortKey(value) {
  return ITEM_SORTS.some(([key]) => key === value) ? value : 'aisle';
}

/** Bought at least twice, and its usual gap is nearly or fully up. */
export function isDueSoon(stat) {
  return Boolean(stat && stat.cadence != null && stat.dueRatio >= DUE_RATIO);
}

function keep(filter, item, { stats = new Map(), dealIds = new Set() } = {}) {
  switch (filter) {
    case 'due':
      return isDueSoon(stats.get(item.id));
    case 'deal':
      return dealIds.has(item.id);
    case 'bought':
      return (stats.get(item.id)?.count ?? 0) > 0;
    default:
      return true;
  }
}

export function filterItems(items, filter, data = {}) {
  return items.filter((item) => keep(filter, item, data));
}

/** How many items each chip would show: { all, due, deal, bought }. */
export function filterCounts(items, data = {}) {
  return Object.fromEntries(ITEM_FILTERS.map(([key]) => [key, filterItems(items, key, data).length]));
}

const byName = (a, b) => String(a.name).localeCompare(String(b.name));

/**
 * Sort items into groups: [{ key, label, items }].
 *
 *   aisle  departments in the store's walking order, A to Z inside;
 *          an unknown department goes under Other (or the last one)
 *   name   one group, A to Z
 *   last   one group, most recently bought first; never bought last, A to Z
 *
 * On the Due Soon chip, Aisle keeps its groups but A to Z and Last Bought put
 * the most overdue first, since that's the question the chip answers.
 */
export function sortItems(items, sort, { stats = new Map(), departments = [], filter = 'all' } = {}) {
  if (sort === 'aisle') {
    const fallback = departments.find((d) => d.id === 'other') ?? departments[departments.length - 1];
    const buckets = new Map(departments.map((d) => [d.id, []]));
    for (const item of items) {
      const key = buckets.has(item.dept) ? item.dept : fallback?.id;
      if (key == null) continue;
      buckets.get(key).push(item);
    }
    return departments
      .map((d) => ({ key: d.id, label: d.name, items: buckets.get(d.id).sort(byName) }))
      .filter((g) => g.items.length);
  }

  const list = [...items];
  if (filter === 'due' && sort !== 'name') {
    list.sort((a, b) => (stats.get(b.id)?.dueRatio ?? 0) - (stats.get(a.id)?.dueRatio ?? 0) || byName(a, b));
  } else if (sort === 'last') {
    list.sort((a, b) => {
      const la = stats.get(a.id)?.last ?? '';
      const lb = stats.get(b.id)?.last ?? '';
      if (la !== lb) return la < lb ? 1 : -1;
      return byName(a, b);
    });
  } else {
    list.sort(byName);
  }
  return list.length ? [{ key: sort, label: null, items: list }] : [];
}

function days(n) {
  return `${n} day${n === 1 ? '' : 's'}`;
}

/** "Due in 2 days", "Due today", "Due 3 days ago". */
export function dueLine(stat) {
  if (!isDueSoon(stat)) return null;
  const n = stat.dueInDays;
  if (n > 0) return `Due in ${days(n)}`;
  if (n === 0) return 'Due today';
  return `Due ${days(-n)} ago`;
}

/** "Bought today", "Bought last week", or "Never bought". */
export function boughtLine(stat) {
  if (!stat?.count) return 'Never bought';
  return `Bought ${relativeDays(Math.max(0, stat.daysSince))}`;
}

/**
 * The timing part of a row's second line, only where the chip or sort is
 * about time, so All by Aisle stays as calm as before.
 */
export function timingLine(stat, { filter = 'all', sort = 'aisle' } = {}) {
  if (filter === 'due') return dueLine(stat);
  if (sort === 'last' || filter === 'bought') return boughtLine(stat);
  return null;
}

/** What to say when a chip shows nothing. */
export function emptyLine(filter) {
  return (
    {
      due: 'Nothing is due soon. Items show here once you’ve bought them on two trips.',
      deal: 'Nothing you keep in Items is on deal this week.',
      bought: 'No trips yet. Finish a trip or import a receipt and what you bought shows here.',
    }[filter] ?? 'No items yet.'
  );
}
