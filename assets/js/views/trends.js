import { h, pluralize, modal, toast, localDate } from '../util.js';
import { pageHead } from './frame.js';
import * as store from '../store.js';
import { departmentName } from '../data/departments.js';
import { openImporter } from './receipts.js';
import { formatMoney } from '../receipts.js';
import {
  spendSummary,
  itemStats,
  topItems,
  tripSeries,
  tripCadence,
  neverBought,
  oneOffItems,
  dueItems,
  formatLongDate,
  formatShortDate,
  relativeDays,
  monthSummary,
  departmentShares,
  roundDollars,
} from '../insights.js';
import * as ai from '../ai.js';
import { departmentHint } from './ai-hints.js';
import { roundAdd } from './round-add.js';
import { openSheet, confirmSheet } from './sheet.js';

let sort = { key: 'count', dir: 'desc' };
let tableFilter = '';

/**
 * Trends (spec 07): two tiles for this month, then Where It Goes, Due Again,
 * Top Items and Trip Size. The longer tables (spending, how often, past
 * trips) open as pages from the rows at the end, next to Import Receipt and
 * Log a Past Trip.
 */
export function renderTrends(ctx) {
  const state = store.getState();
  const trips = state.trips;

  if (!trips.length) {
    return h(
      'div',
      { class: 'trends-page' },
      head(ctx, 0),
      h(
        'div',
        { class: 'quiet-empty' },
        h('p', {}, 'Trends come from finished trips. Import a few old receipts to start with some history.'),
      ),
      recordRows(ctx, trips),
    );
  }

  const stats = itemStats(trips);

  return h(
    'div',
    { class: 'trends-page' },
    head(ctx, trips.length),
    tiles(trips),
    narrativeCard(ctx, trips, stats),
    whereItGoes(trips),
    dueAgain(ctx, trips),
    topItemsGroup(trips),
    tripSize(tripSeries(trips)),
    uncataloguedCard(ctx),
    recordRows(ctx, trips),
    moreRows(ctx, trips, stats),
  );
}

function head(ctx, count) {
  return pageHead(ctx, 'Trends', count ? pluralize(count, 'trip') : '');
}

function tiles(trips) {
  const month = monthSummary(trips);
  const name = new Date().toLocaleDateString('en-US', { month: 'long' });
  return h(
    'div',
    { class: 'tiles' },
    h(
      'div',
      { class: 'tile' },
      h('div', { class: 'tile__label' }, name),
      h('div', { class: 'tile__big num' }, month.spendCents != null ? roundDollars(month.spendCents) : String(month.trips)),
      h(
        'div',
        { class: 'tile__sub' },
        month.spendCents != null ? pluralize(month.trips, 'trip') : month.trips === 1 ? 'trip' : 'trips',
      ),
    ),
    h(
      'div',
      { class: 'tile' },
      h('div', { class: 'tile__label' }, 'Saved'),
      h('div', { class: 'tile__big num' }, month.savingsCents != null ? roundDollars(month.savingsCents) : '$0'),
      h('div', { class: 'tile__sub' }, month.savingsCents != null ? 'on receipts this month' : 'Shows once a receipt has savings'),
    ),
  );
}

function section(title, aside, body) {
  return h(
    'section',
    { class: 'lgroup' },
    h(
      'h3',
      { class: 'lgroup__head' },
      h('span', {}, title),
      aside ? h('span', { class: 'lgroup__count num' }, aside) : null,
    ),
    body,
  );
}

function bars(rows) {
  return h(
    'ul',
    { class: 'ios-group tbars' },
    rows.map((r) =>
      h(
        'li',
        { class: 'tbar' },
        h('span', { class: 'tbar__label' }, r.label),
        h('span', { class: 'tbar__value num' }, r.value),
        h('span', { class: 'tbar__track' }, h('span', { class: 'tbar__fill', style: { width: `${r.width}%` } })),
      ),
    ),
  );
}

function whereItGoes(trips) {
  const shares = departmentShares(trips).slice(0, 8);
  if (!shares.length) return null;
  const top = shares[0].percent || 1;
  return section(
    'Where It Goes',
    'of items',
    bars(shares.map((s) => ({ label: departmentName(s.dept), value: `${s.percent}%`, width: (s.percent / top) * 100 }))),
  );
}

function dueAgain(ctx, trips) {
  const listIds = new Set(Object.keys(store.getState().list));
  const due = dueItems(trips, listIds, 8).filter((s) => store.itemById(s.id));
  if (!due.length) return null;
  return section(
    'Due Again',
    String(due.length),
    h(
      'ul',
      { class: 'ios-group items-rows' },
      due.map((s) =>
        h(
          'li',
          { class: 'irow' },
          roundAdd({
            onList: false,
            name: s.name,
            onAdd: () => {
              store.addToList(s.id);
              toast(`Added ${s.name}`, { action: 'Undo', onAction: () => store.removeFromList(s.id) });
            },
          }),
          h(
            'div',
            { class: 'irow__main irow__main--static' },
            h(
              'span',
              { class: 'lrow__text' },
              h('span', { class: 'lrow__name' }, s.name),
              h('span', { class: 'lrow__sub' }, `Every ${pluralize(s.cadence, 'day')}, last ${relativeDays(s.daysSince)}`),
            ),
          ),
        ),
      ),
    ),
  );
}

function topItemsGroup(trips) {
  const top = topItems(trips, 8);
  if (!top.length) return null;
  const max = Math.max(...top.map((t) => t.count), 1);
  return section(
    'Top Items',
    'times bought',
    bars(top.map((s) => ({ label: s.name, value: String(s.count), width: (s.count / max) * 100 }))),
  );
}

function tripSize(series) {
  const recent = series.slice(-16);
  if (recent.length < 2) return null;
  const max = Math.max(...recent.map((s) => s.count), 1);
  const avg = Math.round(recent.reduce((n, s) => n + s.count, 0) / recent.length);
  return section(
    'Trip Size',
    `about ${pluralize(avg, 'item')}`,
    h(
      'div',
      { class: 'ios-group tsize' },
      h(
        'div',
        { class: 'spark' },
        recent.map((s) =>
          h(
            'div',
            { class: 'spark__col', title: `${s.label}: ${pluralize(s.count, 'item')}` },
            h('span', { class: 'spark__bar', style: { height: `${(s.count / max) * 100}%` } }),
            h('span', { class: 'spark__tick' }, s.label),
          ),
        ),
      ),
    ),
  );
}

/** Import Receipt and Log a Past Trip, in a group of their own. */
function recordRows(ctx) {
  return h(
    'div',
    { class: 'ios-group' },
    h('button', { class: 'ios-row ios-row--button', type: 'button', onClick: () => openImporter(ctx) }, 'Import Receipt'),
    h('button', { class: 'ios-row ios-row--button', type: 'button', onClick: () => backfill(ctx) }, 'Log a Past Trip'),
  );
}

/** The longer views, each a page of its own. */
function moreRows(ctx, trips, stats) {
  const oneOffs = oneOffItems(trips, 60);
  const spend = spendSummary(trips);
  const row = (label, value, open) =>
    h(
      'button',
      { class: 'ios-row ios-row--nav', type: 'button', onClick: open },
      h('span', { class: 'ios-row__label' }, label),
      value ? h('span', { class: 'ios-row__value' }, value) : null,
      h('span', { class: 'chev', 'aria-hidden': 'true' }, '›'),
    );
  return h(
    'div',
    { class: 'ios-group' },
    spend.hasPrices ? row('Spending', formatMoney(spend.totalCents), () => page('Spending', () => spendCard(ctx, trips))) : null,
    row('How Often', pluralize(stats.size, 'item'), () =>
      page('How Often', (refresh) => cadenceTable({ ...ctx, rerender: refresh }, itemStats(store.getState().trips))),
    ),
    oneOffs.length
      ? row('Bought Once', String(oneOffs.length), () => page('Bought Once', () => pruneCard(store.getState().trips)))
      : null,
    row('Past Trips', String(trips.length), () => page('Past Trips', () => historyCard(ctx, store.getState().trips))),
  );
}

/**
 * A page over Trends, as a sheet, that redraws itself when the data changes
 * or when its own controls ask (`refresh({ focus })`).
 */
function page(title, draw) {
  let sheet = null;
  const content = () => h('div', { class: 'page-body' }, draw(refresh));
  function refresh({ focus = null } = {}) {
    const old = sheet?.dialog.querySelector('.page-body');
    if (!old) return;
    const caret = focus ? document.getElementById(focus)?.selectionStart : null;
    old.replaceWith(content());
    if (focus) {
      const el = document.getElementById(focus);
      el?.focus();
      if (caret != null) el?.setSelectionRange?.(caret, caret);
    }
  }
  sheet = openSheet(
    (close) =>
      h(
        'div',
        {},
        h(
          'div',
          { class: 'sheet__head' },
          h('h2', { class: 'sheet__title' }, title),
          h('button', { class: 'sheet__done', type: 'button', onClick: () => close() }, 'Done'),
        ),
        content(),
      ),
    { label: title, className: 'sheet--page' },
  );
  const unsubscribe = store.subscribe(() => refresh());
  sheet.dialog.addEventListener('close', () => unsubscribe());
}

// ── Bought, but not in Items ─────────────────────────────────────────────

/**
 * Things the receipts keep showing that the catalog has never had.
 *
 * This is the answer to "we've started buying Gatorade Zero and it's nowhere".
 * A line with no match used to vanish at import, so the purchase never reached
 * a trip and no trend could notice it — the app was structurally blind to
 * anything new. Now the sightings are kept, and once one has happened twice it
 * gets asked about here.
 *
 * Adopting one backfills the earlier purchases into the trips they came from,
 * so it arrives with its history rather than looking brand new.
 */
function uncataloguedCard(ctx) {
  const repeats = store.unmatchedRepeats(2);
  if (!repeats.length) return null;

  return h(
    'section',
    { class: 'card card--deal' },
    h(
      'div',
      { class: 'card__head' },
      h('h3', {}, 'Bought, Not in Items'),
      h('span', { class: 'spacer' }),
      h('span', { class: 'dept-note' }, pluralize(repeats.length, 'item')),
    ),
    h(
      'div',
      { class: 'card__body' },
      h(
        'p',
        { class: 'dept-note' },
        'These came up on more than one receipt and nothing in Items matched. Adding one records these purchases on the trips they came from, so it starts with its history.',
      ),
    ),
    h(
      'ul',
      { class: 'rows' },
      repeats.map((entry) =>
        h(
          'li',
          { class: 'row' },
          h(
            'div',
            { class: 'row__main' },
            h('div', { class: 'row__name' }, entry.name),
            h(
              'div',
              { class: 'row__meta' },
              `${pluralize(entry.count, 'time')} · ${entry.seen
                .map((s) => `${formatShortDate(s.date)}${s.priceCents != null ? ` ${formatMoney(s.priceCents)}` : ''}`)
                .join(' · ')}`,
            ),
          ),
          h(
            'div',
            { class: 'row__actions' },
            h(
              'button',
              {
                class: 'btn btn--sm btn--primary',
                onClick: () => adoptDialog(ctx, entry),
              },
              'Add to Items',
            ),
            h(
              'button',
              {
                class: 'icon-btn',
                type: 'button',
                title: 'Stop asking about this',
                'aria-label': `Ignore ${entry.name}`,
                onClick: () => {
                  store.ignoreUnmatched(entry.key);
                  toast(`Won't ask about ${entry.name} again`);
                  ctx.rerender();
                },
              },
              '✕',
            ),
          ),
        ),
      ),
    ),
  );
}

function adoptDialog(ctx, entry) {
  const nameInput = h('input', { type: 'text', id: 'adopt-name', value: entry.name, required: true });
  const deptSelect = h(
    'select',
    { id: 'adopt-dept' },
    store.departments().map((d) => h('option', { value: d.id }, `${d.name} · ${d.aisle}`)),
  );
  const personSelect = h(
    'select',
    { id: 'adopt-person' },
    h('option', { value: '' }, 'Everyone'),
    store.people().map((p) => h('option', { value: p.id }, p.name)),
  );
  const existingPicker = h(
    'select',
    { id: 'adopt-existing' },
    h('option', { value: '' }, 'Something new'),
    store
      .items()
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((i) => h('option', { value: i.id }, i.name)),
  );

  const hint = departmentHint(deptSelect);
  hint.ask(entry.name);

  const dialog = modal(
    `Add ${entry.name}`,
    h(
      'form',
      {
        onSubmit: (e) => {
          e.preventDefault();
          // It may not be new at all — "GATORADE ZR" might just be wording
          // for something already in the catalog, in which case adopting it
          // teaches the alias instead of creating a duplicate item.
          let itemId = existingPicker.value;
          if (!itemId) {
            const name = nameInput.value.trim();
            if (!name) return;
            itemId = store.addCustomItem({
              name,
              dept: deptSelect.value,
              person: personSelect.value || null,
            });
          }
          const backfilled = store.adoptUnmatched(entry.key, itemId);
          dialog.close();
          toast(
            backfilled
              ? `Added · ${pluralize(backfilled, 'past purchase')} recorded`
              : 'Added to the catalog',
          );
          ctx.rerender();
        },
      },
      h(
        'p',
        { class: 'hint' },
        `Seen ${pluralize(entry.count, 'time')} on receipts, most recently ${formatLongDate(entry.last)}. Those purchases will be recorded against their trips.`,
      ),
      h(
        'div',
        { class: 'field' },
        h('label', { for: 'adopt-existing' }, 'Is it already in the catalog?'),
        h(
          'p',
          { class: 'hint' },
          'If this is just receipt wording for something you already have, pick it here and the wording is learned instead of adding a duplicate.',
        ),
        existingPicker,
      ),
      h('div', { class: 'field' }, h('label', { for: 'adopt-name' }, 'Or add it as'), nameInput),
      h(
        'div',
        { class: 'field' },
        h('label', { for: 'adopt-dept' }, 'Where is it in the store?'),
        deptSelect,
        hint.node,
      ),
      h('div', { class: 'field' }, h('label', { for: 'adopt-person' }, 'For (optional)'), personSelect),
      h(
        'div',
        { class: 'btn-row' },
        h('button', { class: 'btn btn--primary', type: 'submit' }, 'Add and record the history'),
        h('button', { class: 'btn btn--ghost', type: 'button', onClick: () => dialog.close() }, 'Cancel'),
      ),
    ),
  );
}

// ── The written read ─────────────────────────────────────────────────────

const NARRATIVE_SLOT = 'shopping-pal.ai-narrative';

/**
 * A stable signature of the history the read was written from, so a cached
 * paragraph is only ever shown next to the numbers it actually describes. Any
 * new trip, or any change to one, invalidates it.
 */
function narrativeSignature(trips) {
  const lines = trips.reduce((n, t) => n + t.items.length, 0);
  const priced = trips.reduce(
    (n, t) => n + t.items.filter((i) => i.priceCents != null).length,
    0,
  );
  return `${trips.length}:${trips[trips.length - 1]?.date}:${lines}:${priced}`;
}

function readNarrative(signature) {
  try {
    const cached = JSON.parse(localStorage.getItem(NARRATIVE_SLOT) || 'null');
    return cached?.signature === signature ? cached : null;
  } catch {
    return null;
  }
}

function writeNarrative(signature, result) {
  try {
    localStorage.setItem(
      NARRATIVE_SLOT,
      JSON.stringify({ signature, ...result, at: new Date().toISOString() }),
    );
  } catch {
    /* the read still displays, it just will not survive a reload */
  }
}

/**
 * Everything Claude is allowed to talk about, already worked out.
 *
 * Money arrives pre-formatted and counts arrive as finished integers, because
 * the one thing this feature must never do is put a number on screen that the
 * app did not calculate. Give the model figures to copy, not figures to
 * combine.
 */
function narrativeFacts(trips, stats) {
  const state = store.getState();
  const listIds = new Set(Object.keys(state.list));
  const spend = spendSummary(trips);
  const all = [...stats.values()];

  const describe = (s) => ({
    item: s.name,
    timesBought: s.count,
    typicalGapDays: s.cadence,
    daysSinceLastBought: s.daysSince,
    firstBought: s.first,
  });

  return {
    tripsRecorded: trips.length,
    firstTrip: trips[0]?.date,
    lastTrip: trips[trips.length - 1]?.date,
    typicalDaysBetweenTrips: tripCadence(trips),
    distinctItemsEverBought: stats.size,

    spend: spend.hasPrices
      ? {
          note: spend.fromPrintedTotals
            ? 'Totals are what the receipts actually charged.'
            : 'Totals are summed shelf prices, not printed receipt totals.',
          basedOn: `${spend.pricedTrips} of ${spend.totalTrips} trips have prices`,
          total: formatMoney(spend.totalCents),
          averagePerTrip: formatMoney(spend.avgTripCents),
          byStore: spend.byStore.map(([name, cents]) => ({
            store: name,
            total: formatMoney(cents),
          })),
          topDepartments: spend.byDept
            .slice(0, 6)
            .map(([dept, cents]) => ({ department: departmentName(dept), total: formatMoney(cents) })),
        }
      : 'No prices recorded yet. Do not discuss money.',

    boughtMostOften: all
      .sort((a, b) => b.count - a.count)
      .slice(0, 12)
      .map(describe),

    /** Bought repeatedly, but only since recently — the "becoming a regular" case. */
    newlyRegular: all
      .filter((s) => s.count >= 2 && s.daysSince != null && daysAgo(s.first) <= 90)
      .sort((a, b) => b.count - a.count)
      .slice(0, 8)
      .map(describe),

    overdueAndNotOnTheList: dueItems(trips, listIds, 10).map(describe),

    boughtOnceAndNotSince: oneOffItems(trips).slice(0, 10).map(describe),

    inTheCatalogButNeverBought: neverBought(trips, store.items())
      .slice(0, 15)
      .map((i) => i.name),
  };
}

function daysAgo(iso) {
  if (!iso) return Infinity;
  return Math.round((Date.now() - new Date(`${iso}T12:00:00`)) / 86_400_000);
}

/**
 * Claude's read of the numbers above.
 *
 * Deliberately opt-in per refresh rather than automatic: it costs money, and a
 * paragraph that silently re-bills every time the tab is opened is not a
 * feature. The cached copy is shown until the history actually changes.
 */
function narrativeCard(ctx, trips, stats) {
  if (!ai.hasKey()) return null;

  const signature = narrativeSignature(trips);
  const cached = readNarrative(signature);
  const body = h('div', { class: 'card__body' });
  const actions = h('div', { class: 'btn-row' });

  function renderResult(result, at) {
    body.replaceChildren(
      // One short paragraph (spec 07): the headline, then the points as sentences.
      h('p', { class: 'summary__text' }, [result.headline, ...(result.points ?? [])].filter(Boolean).join(' ')),
      h(
        'p',
        { class: 'summary__note' },
        `Written from the figures on this page${at ? `, ${formatShortDate(at.slice(0, 10))}` : ''}. Every number is the app’s own.`,
      ),
    );
  }

  async function run() {
    body.replaceChildren(h('p', { class: 'summary__note' }, 'Writing…'));
    actions.replaceChildren();
    try {
      const result = await ai.narrateTrends(narrativeFacts(trips, stats));
      writeNarrative(signature, result);
      renderResult(result, new Date().toISOString());
      actions.replaceChildren(button('Write Again', run));
    } catch (err) {
      body.replaceChildren(
        h(
          'div',
          { class: 'notice notice--warn' },
          h('strong', {}, 'Couldn’t reach the assistant'),
          err.message,
        ),
      );
      actions.replaceChildren(button('Try Again', run));
    }
  }

  function button(label, onClick) {
    return h('button', { class: 'btn btn--sm btn--ghost', onClick }, label);
  }

  if (cached) {
    renderResult(cached, cached.at);
    actions.append(button('Write Again', run));
  } else {
    body.replaceChildren(
      h(
        'p',
        { class: 'dept-note' },
        'What’s becoming a regular, what has stopped and what’s overdue, in a few sentences. Costs a fraction of a cent, and only runs when you ask.',
      ),
    );
    actions.append(h('button', { class: 'btn btn--primary btn--sm', onClick: run }, 'Write Summary'));
  }

  return h(
    'section',
    { class: 'card summary' },
    h(
      'div',
      { class: 'card__head' },
      h('h3', {}, 'Summary'),
      h('span', { class: 'spacer' }),
      actions,
    ),
    body,
  );
}

function spendCard(ctx, trips) {
  const spend = spendSummary(trips);
  if (!spend.hasPrices) {
    return h(
      'section',
      { class: 'card' },
      h('div', { class: 'card__head' }, h('h3', {}, 'Spending')),
      h(
        'div',
        { class: 'card__body' },
        h(
          'p',
          { class: 'dept-note' },
          'No prices recorded yet. Importing a receipt captures what each item cost, which is what fills this in.',
        ),
        h('button', { class: 'btn btn--sm btn--primary', onClick: () => openImporter(ctx) }, 'Import a receipt'),
      ),
    );
  }

  const maxStore = Math.max(...spend.byStore.map(([, c]) => c), 1);
  const maxDept = Math.max(...spend.byDept.map(([, c]) => c), 1);

  return h(
    'section',
    { class: 'card card--accent' },
    h(
      'div',
      { class: 'card__head' },
      h('h3', {}, 'Spending'),
      h('span', { class: 'spacer' }),
      h(
        'span',
        { class: 'dept-note' },
        spend.pricedTrips === spend.totalTrips
          ? `all ${pluralize(spend.totalTrips, 'trip')}`
          : `${spend.pricedTrips} of ${spend.totalTrips} trips have prices`,
      ),
    ),
    h(
      'div',
      { class: 'stat-grid', style: { margin: 0, border: 0, borderRadius: 0 } },
      stat(formatMoney(spend.totalCents), spend.fromPrintedTotals ? 'Total paid' : 'Total recorded'),
      stat(formatMoney(spend.avgTripCents), 'Average trip'),
      stat(String(spend.byStore.length), spend.byStore.length === 1 ? 'Store' : 'Stores'),
    ),
    h(
      'div',
      { class: 'card__body' },
      spend.byStore.length > 1
        ? h(
            'div',
            { style: { marginBottom: '1.25rem' } },
            h('p', { class: 'eyebrow' }, 'By Store'),
            h(
              'ul',
              { class: 'bars' },
              spend.byStore.map(([name, cents]) =>
                h(
                  'li',
                  { class: 'bar' },
                  h('span', { class: 'bar__label' }, name),
                  h(
                    'span',
                    { class: 'bar__track' },
                    h('span', { class: 'bar__fill', style: { width: `${(cents / maxStore) * 100}%` } }),
                  ),
                  h('span', { class: 'bar__value' }, formatMoney(cents)),
                ),
              ),
            ),
          )
        : null,
      h('p', { class: 'eyebrow' }, 'By Department'),
      h(
        'p',
        { class: 'dept-note', style: { marginTop: '-0.2rem' } },
        `Shelf prices, before tax and savings: ${formatMoney(spend.lineCents)} in total.`,
      ),
      h(
        'ul',
        { class: 'bars' },
        spend.byDept.slice(0, 10).map(([dept, cents]) =>
          h(
            'li',
            { class: 'bar' },
            h('span', { class: 'bar__label' }, departmentName(dept)),
            h(
              'span',
              { class: 'bar__track' },
              h('span', { class: 'bar__fill bar__fill--deal', style: { width: `${(cents / maxDept) * 100}%` } }),
            ),
            h('span', { class: 'bar__value' }, formatMoney(cents)),
          ),
        ),
      ),
    ),
  );
}


// ── Sortable cadence table ───────────────────────────────────────────────

const COLUMNS = [
  { key: 'name', label: 'Item', align: 'left' },
  { key: 'dept', label: 'Aisle', align: 'left' },
  { key: 'count', label: 'Times', align: 'num' },
  { key: 'qty', label: 'Units', align: 'num' },
  { key: 'cadence', label: 'Every', align: 'num' },
  { key: 'daysSince', label: 'Last bought', align: 'num' },
  { key: 'dueRatio', label: 'Status', align: 'left' },
];

function cadenceTable(ctx, stats) {
  const rows = [...stats.values()].filter((s) =>
    tableFilter ? s.name.toLowerCase().includes(tableFilter.toLowerCase()) : true,
  );

  rows.sort((a, b) => {
    const dir = sort.dir === 'asc' ? 1 : -1;
    const av = a[sort.key];
    const bv = b[sort.key];
    if (av == null && bv == null) return 0;
    if (av == null) return 1;
    if (bv == null) return -1;
    if (typeof av === 'string') return av.localeCompare(bv) * dir;
    return (av - bv) * dir;
  });

  return h(
    'section',
    { class: 'card' },
    h(
      'div',
      { class: 'card__head' },
      h('h3', {}, 'How often you buy things'),
      h('span', { class: 'spacer' }),
      h('input', {
        type: 'search',
        id: 'trend-filter',
        placeholder: 'Filter…',
        value: tableFilter,
        style: { width: '11rem', padding: '0.3rem 0.5rem', fontSize: '0.85rem' },
        'aria-label': 'Filter the table',
        onInput: (e) => {
          tableFilter = e.target.value;
          ctx.rerender({ focus: 'trend-filter' });
        },
      }),
    ),
    h(
      'div',
      { class: 'table-wrap' },
      h(
        'table',
        {},
        h(
          'thead',
          {},
          h(
            'tr',
            {},
            COLUMNS.map((col) =>
              h(
                'th',
                {},
                h(
                  'button',
                  {
                    type: 'button',
                    style: {
                      background: 'none',
                      border: 0,
                      font: 'inherit',
                      color: 'inherit',
                      cursor: 'pointer',
                      padding: 0,
                      textTransform: 'inherit',
                      letterSpacing: 'inherit',
                    },
                    'aria-label': `Sort by ${col.label}`,
                    onClick: () => {
                      sort =
                        sort.key === col.key
                          ? { key: col.key, dir: sort.dir === 'asc' ? 'desc' : 'asc' }
                          : { key: col.key, dir: col.key === 'name' ? 'asc' : 'desc' };
                      ctx.rerender();
                    },
                  },
                  col.label,
                  sort.key === col.key ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : '',
                ),
              ),
            ),
          ),
        ),
        h(
          'tbody',
          {},
          rows.map((s) =>
            h(
              'tr',
              {},
              h('td', {}, s.name),
              h('td', {}, departmentName(s.dept)),
              h('td', { class: 'num' }, String(s.count)),
              h('td', { class: 'num' }, String(s.qty)),
              h('td', { class: 'num' }, s.cadence ? `${s.cadence}d` : ''),
              h('td', { class: 'num' }, s.daysSince === 0 ? 'today' : `${s.daysSince}d`),
              h('td', {}, dueBadge(s)),
            ),
          ),
        ),
      ),
    ),
    rows.length === 0
      ? h('div', { class: 'card__body' }, h('p', { class: 'dept-note' }, 'Nothing matches that filter.'))
      : null,
  );
}

function dueBadge(s) {
  if (s.cadence === null) return h('span', { class: 'badge badge--plain' }, 'Bought once');
  if (s.dueRatio >= 1.5) return h('span', { class: 'badge badge--due' }, 'Overdue');
  if (s.dueRatio >= 0.85) return h('span', { class: 'badge badge--deal' }, 'Due now');
  return h('span', { class: 'badge badge--plain' }, `in ~${Math.max(0, s.dueInDays)}d`);
}

// ── Prune & history ──────────────────────────────────────────────────────

function pruneCard(trips) {
  const oneOffs = oneOffItems(trips, 60);
  if (!oneOffs.length) return null;

  return h(
    'section',
    { class: 'card' },
    h(
      'div',
      { class: 'card__head' },
      h('h3', {}, 'Bought once, a long time ago'),
      h('span', { class: 'spacer' }),
      h('span', { class: 'dept-note' }, 'candidates to drop from the catalog'),
    ),
    h(
      'ul',
      { class: 'rows' },
      oneOffs.slice(0, 10).map((s) =>
        h(
          'li',
          { class: 'row' },
          h(
            'div',
            { class: 'row__main' },
            h('div', { class: 'row__name' }, s.name),
            h('div', { class: 'row__meta' }, `once, ${relativeDays(s.daysSince)}`),
          ),
          h(
            'button',
            {
              class: 'btn btn--sm btn--ghost',
              onClick: () => {
                store.archiveItem(s.id);
                toast(`Removed ${s.name} from Items`);
              },
            },
            'Remove from Items',
          ),
        ),
      ),
    ),
  );
}

function historyCard(ctx, trips) {
  return h(
    'section',
    { class: 'card' },
    h(
      'div',
      { class: 'card__head' },
      h('h3', {}, 'Trip history'),
      h('span', { class: 'spacer' }),
    ),
    h(
      'ul',
      { class: 'rows' },
      [...trips].reverse().map((trip) =>
        h(
          'li',
          { class: 'row' },
          h(
            'div',
            { class: 'row__main' },
            h(
              'div',
              { class: 'row__name' },
              formatLongDate(trip.date),
              trip.totalCents != null &&
                h('span', { class: 'badge badge--plain' }, formatMoney(trip.totalCents)),
              ...(trip.stores ?? []).map((s) => h('span', { class: 'badge badge--person' }, s)),
            ),
            h(
              'div',
              { class: 'row__meta' },
              `${pluralize(trip.items.length, 'item')} · ${trip.items
                .slice(0, 6)
                .map((i) => i.name)
                .join(', ')}${trip.items.length > 6 ? '…' : ''}`,
            ),
          ),
          h(
            'button',
            {
              class: 'icon-btn',
              type: 'button',
              title: 'Delete this trip',
              'aria-label': `Delete the trip on ${formatShortDate(trip.date)}`,
              onClick: async () => {
                const yes = await confirmSheet({
                  title: `Delete the trip on ${formatShortDate(trip.date)}?`,
                  message: 'Trends are worked out again without it.',
                  yes: 'Delete Trip',
                  no: 'Keep',
                  danger: true,
                });
                if (yes) store.deleteTrip(trip.id);
              },
            },
            '✕',
          ),
        ),
      ),
    ),
  );
}

/**
 * Record a trip that already happened. Handy for seeding a few weeks of
 * history from memory so the cadence maths has something to work with.
 */
function backfill(ctx) {
  const items = store.items();
  const dateInput = h('input', {
    type: 'date',
    id: 'backfill-date',
    value: localDate(),
    max: localDate(),
  });
  const search = h('input', {
    type: 'search',
    placeholder: 'Filter items…',
    style: { marginBottom: '0.5rem' },
    'aria-label': 'Filter items',
  });

  const picked = new Set();
  const listHost = h('div', {
    style: { maxHeight: '40vh', overflowY: 'auto', border: '1px solid var(--line)', borderRadius: '4px' },
  });

  function paint() {
    const q = search.value.toLowerCase();
    const shown = items.filter((i) => !q || i.name.toLowerCase().includes(q)).slice(0, 200);
    listHost.replaceChildren(
      h(
        'ul',
        { class: 'rows' },
        shown.map((item) =>
          h(
            'li',
            { class: 'row' },
            h('input', {
              type: 'checkbox',
              class: 'check',
              checked: picked.has(item.id),
              'aria-label': item.name,
              onChange: (e) => {
                if (e.target.checked) picked.add(item.id);
                else picked.delete(item.id);
                count.textContent = `${picked.size} selected`;
              },
            }),
            h(
              'div',
              { class: 'row__main' },
              h('div', { class: 'row__name' }, item.name),
              h('div', { class: 'row__meta' }, departmentName(item.dept)),
            ),
          ),
        ),
      ),
    );
  }

  const count = h('span', { class: 'dept-note' }, '0 selected');
  search.addEventListener('input', paint);
  paint();

  const dialog = modal(
    'Log a past trip',
    h(
      'form',
      {
        onSubmit: (e) => {
          e.preventDefault();
          if (!picked.size) return;
          const date = dateInput.value;
          const trip = store.addTrip({ date, itemIds: [...picked] });
          dialog.close();
          if (trip) {
            toast(`Logged ${pluralize(trip.items.length, 'item')} on ${formatShortDate(date)}`);
          }
        },
      },
      h(
        'p',
        { class: 'hint' },
        'Adding a few past trips from memory gives the cadence and “probably due” suggestions something to work from.',
      ),
      h('div', { class: 'field' }, h('label', { for: 'backfill-date' }, 'Trip date'), dateInput),
      h('div', { class: 'field' }, h('label', {}, 'What was bought'), search, listHost),
      h('div', { style: { margin: '0.5rem 0' } }, count),
      h(
        'div',
        { class: 'btn-row' },
        h('button', { class: 'btn btn--primary', type: 'submit' }, 'Save trip'),
        h('button', { class: 'btn btn--ghost', type: 'button', onClick: () => dialog.close() }, 'Cancel'),
      ),
    ),
    { wide: true },
  );
}

function stat(value, label) {
  return h(
    'div',
    { class: 'stat' },
    h('div', { class: 'stat__value' }, String(value)),
    h('div', { class: 'stat__label' }, label),
  );
}
