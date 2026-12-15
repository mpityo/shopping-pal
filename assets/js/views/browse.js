import { h, addedToast, matchScore, modal, pluralize } from '../util.js';
import { pageHead } from './frame.js';
import * as store from '../store.js';
import { departmentHint } from './ai-hints.js';
import { openItemSheet } from './item-sheet.js';
import { roundAdd } from './round-add.js';
import { dealsByItem, dealTag } from './deal-info.js';
import { itemStats } from '../insights.js';
import {
  ITEM_FILTERS,
  ITEM_SORTS,
  itemFilterKey,
  itemSortKey,
  filterItems,
  filterCounts,
  sortItems,
  timingLine,
  emptyLine,
} from '../items-logic.js';

/**
 * Items (spec 07, was Catalog): a search field, then everything grouped by
 * department in the order the store is walked. Each row has a round add
 * button; tapping the row opens the same item sheet as the List, with Add to
 * List in place of Remove. New items come from the Add Item row at the end.
 *
 * Spec 12 adds one row of chips (All, Due Soon, On Deal, Bought Before) and a
 * sort (Aisle, A to Z, Last Bought) under the search. Both are per phone, and
 * a search looks inside whatever the chip shows.
 */

let query = '';

/** Purchase history, worked out once per change to the trips. */
let statsMemo = { trips: null, n: 0, stats: new Map() };
function tripStats(trips) {
  if (statsMemo.trips !== trips || statsMemo.n !== trips.length) {
    statsMemo = { trips, n: trips.length, stats: itemStats(trips) };
  }
  return statsMemo.stats;
}

export function renderBrowse(ctx) {
  const state = store.getState();
  const all = store.items();
  const depts = store.departments();
  const onList = new Set(Object.keys(state.list));
  const deals = dealsByItem(ctx.deals);
  const stats = tripStats(state.trips);
  const filter = itemFilterKey(state.prefs.itemsFilter);
  const sort = itemSortKey(state.prefs.itemsSort);
  const data = { stats, dealIds: new Set(deals.keys()) };
  const counts = filterCounts(all, data);
  const shown = filterItems(all, filter, data);

  const results = query
    ? shown
        .map((item) => ({
          item,
          score:
            matchScore(item.name, query) * 2 +
            matchScore(`${item.sub ?? ''} ${item.section ?? ''} ${item.note ?? ''}`, query),
        }))
        .filter((r) => r.score > 0)
        .sort((a, b) => b.score - a.score || a.item.name.localeCompare(b.item.name))
        .map((r) => r.item)
    : null;

  const row = (item) =>
    itemRow(ctx, item, onList.has(item.id), deals.get(item.id), timingLine(stats.get(item.id), { filter, sort }));
  const groups = results ? null : sortItems(shown, sort, { stats, departments: depts, filter });

  return h(
    'div',
    { class: 'items-page' },
    pageHead(ctx, 'Items', pluralize(all.length, 'item')),
    searchField(ctx),
    filterChips(filter, counts),
    shown.length ? sortSeg(sort) : null,

    results
      ? results.length
        ? h('ul', { class: 'ios-group items-rows' }, results.map(row))
        : h(
            'div',
            { class: 'quiet-empty' },
            h('p', {}, filter === 'all' ? `Nothing called “${query}” yet.` : `Nothing called “${query}” here.`),
            h('button', { class: 'btn btn--primary', type: 'button', onClick: () => openEditor(ctx, null, query) }, 'Add Item'),
          )
      : groups.length
        ? groups.map(({ label, items: group }) =>
            label
              ? h(
                  'section',
                  { class: 'lgroup' },
                  h(
                    'h3',
                    { class: 'lgroup__head' },
                    h('span', {}, label),
                    h('span', { class: 'lgroup__count num' }, String(group.length)),
                  ),
                  h('ul', { class: 'ios-group items-rows' }, group.map(row)),
                )
              : h('ul', { class: 'ios-group items-rows' }, group.map(row)),
          )
        : h('div', { class: 'quiet-empty' }, h('p', {}, emptyLine(filter))),

    filter === 'all'
      ? h(
          'div',
          { class: 'ios-group' },
          h(
            'button',
            { class: 'ios-row ios-row--button', type: 'button', onClick: () => openEditor(ctx, null, query) },
            'Add Item',
          ),
        )
      : null,
  );
}

/** One row of chips; the count shows on the ones that narrow the list. */
function filterChips(filter, counts) {
  return h(
    'div',
    { class: 'chips items-chips', role: 'group', 'aria-label': 'Show' },
    ITEM_FILTERS.map(([value, label]) =>
      h(
        'button',
        {
          class: 'chip',
          type: 'button',
          'aria-pressed': String(filter === value),
          onClick: () => store.setPref('itemsFilter', value),
        },
        label,
        value !== 'all' && counts[value] ? h('span', { class: 'chip__count num' }, String(counts[value])) : null,
      ),
    ),
  );
}

function sortSeg(sort) {
  return h(
    'div',
    { class: 'seg', role: 'group', 'aria-label': 'Sort' },
    ITEM_SORTS.map(([value, label]) =>
      h(
        'button',
        {
          class: 'seg__btn',
          type: 'button',
          'aria-pressed': String(sort === value),
          onClick: () => store.setPref('itemsSort', value),
        },
        label,
      ),
    ),
  );
}

function searchField(ctx) {
  return h(
    'div',
    { class: 'addbox' },
    h(
      'div',
      { class: 'addbox__field' },
      h('span', { class: 'addbox__glass', 'aria-hidden': 'true' }),
      h('input', {
        type: 'search',
        id: 'browse-search',
        class: 'addbox__input',
        placeholder: 'Search Items',
        value: query,
        autocomplete: 'off',
        enterkeyhint: 'search',
        'aria-label': 'Search Items',
        onInput: (e) => {
          query = e.target.value;
          ctx.rerender({ focus: 'browse-search' });
        },
        onKeydown: (e) => {
          if (e.key === 'Escape' && query) {
            query = '';
            ctx.rerender({ focus: 'browse-search' });
          }
        },
      }),
      query
        ? h(
            'button',
            {
              class: 'addbox__clear',
              type: 'button',
              'aria-label': 'Clear',
              onClick: () => {
                query = '';
                ctx.rerender({ focus: 'browse-search' });
              },
            },
            '×',
          )
        : null,
    ),
  );
}

function itemRow(ctx, item, isOnList, deal, timing = null) {
  const sub = [timing, item.note, item.person ? `For ${store.personName(item.person) ?? 'someone'}` : null]
    .filter(Boolean)
    .join(' · ');
  return h(
    'li',
    { class: 'irow' },
    roundAdd({
      onList: isOnList,
      name: item.name,
      onAdd: () => {
        store.addToList(item.id);
        addedToast(item.name, () => store.removeFromList(item.id));
      },
    }),
    h(
      'button',
      {
        class: 'irow__main',
        type: 'button',
        'aria-haspopup': 'dialog',
        onClick: () => openItemSheet(ctx, item.id, { mode: 'catalog' }),
      },
      h(
        'span',
        { class: 'lrow__text' },
        h('span', { class: 'lrow__name' }, item.name),
        sub ? h('span', { class: 'lrow__sub' }, sub) : null,
      ),
      deal ? dealTag() : null,
      h('span', { class: 'chev', 'aria-hidden': 'true' }, '›'),
    ),
  );
}

/** A new item: name, aisle, note and who it's for. It goes on the list too, as before. */
function openEditor(ctx, _item, prefillName = '') {
  const depts = store.departments();

  const nameInput = h('input', { type: 'text', id: 'edit-name', value: prefillName, required: true });
  const deptSelect = h(
    'select',
    { id: 'edit-dept' },
    depts.map((d) => h('option', { value: d.id, selected: d.id === 'other' }, d.name)),
  );
  let picked = false;
  deptSelect.addEventListener('change', () => {
    picked = true;
  });
  const noteInput = h('input', { type: 'text', id: 'edit-note', placeholder: 'Brand or size, like “2 bunches”' });
  const personSelect = h(
    'select',
    { id: 'edit-person' },
    h('option', { value: '' }, 'Everyone'),
    store.people().map((p) => h('option', { value: p.id }, p.name)),
  );

  const deptHint = departmentHint(deptSelect);
  if (prefillName) deptHint.ask(prefillName);
  nameInput.addEventListener('change', () => deptHint.ask(nameInput.value));
  nameInput.addEventListener('blur', () => deptHint.ask(nameInput.value));

  const dialog = modal(
    'New Item',
    h(
      'form',
      {
        onSubmit: (e) => {
          e.preventDefault();
          const name = nameInput.value.trim();
          if (!name) return;
          const id = store.addCustomItem({
            name,
            dept: deptSelect.value,
            note: noteInput.value.trim(),
            person: personSelect.value || null,
          });
          if (picked) store.updateItem(id, { deptSet: true });
          store.addToList(id);
          dialog.close();
          query = '';
          addedToast(name, () => store.removeFromList(id));
          ctx.rerender();
        },
      },
      h('div', { class: 'field' }, h('label', { for: 'edit-name' }, 'Name'), nameInput),
      h('div', { class: 'field' }, h('label', { for: 'edit-dept' }, 'Aisle'), deptSelect, deptHint.node),
      h('div', { class: 'field' }, h('label', { for: 'edit-note' }, 'Note'), noteInput),
      h('div', { class: 'field' }, h('label', { for: 'edit-person' }, 'For'), personSelect),
      h(
        'div',
        { class: 'btn-row' },
        h('button', { class: 'btn btn--primary', type: 'submit' }, 'Add Item'),
        h('button', { class: 'btn btn--ghost', type: 'button', onClick: () => dialog.close() }, 'Cancel'),
      ),
    ),
  );
}
