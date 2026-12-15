import { h, addedToast, toast, matchScore, modal } from '../util.js';
import * as store from '../store.js';
import { rankSearch, buyAgainPicks } from '../list-logic.js';
import { itemStats, dueItems } from '../insights.js';
import { departmentHint } from './ai-hints.js';

/**
 * The Add an item box (spec 06): first on the List, and at the bottom of
 * in-store mode. Type to see catalog matches, then "Add 'x' as a new item".
 * Return adds the top match and keeps the box focused for the next one.
 *
 * What's typed lives here, per box, so a redraw (a check-off from the other
 * phone) never wipes it.
 */
const queries = new Map();

export function addBox(ctx, { id = 'quick-add', placement = 'top' } = {}) {
  const query = queries.get(id) ?? '';
  const results = query.trim() ? searchCatalog(query, placement === 'bottom' ? 4 : 6) : [];
  const onList = new Set(Object.keys(store.getState().list));

  const set = (value, focus = true) => {
    queries.set(id, value);
    ctx.rerender({ focus: focus ? id : null });
  };

  function add(itemId) {
    const item = store.itemById(itemId);
    queries.set(id, '');
    if (!onList.has(itemId)) {
      store.addToList(itemId);
      addedToast(item.name, () => store.removeFromList(itemId));
    } else {
      toast(`${item.name} is already on the list`);
    }
    ctx.rerender({ focus: id });
  }

  const input = h('input', {
    type: 'search',
    id,
    class: 'addbox__input',
    placeholder: 'Add an item',
    autocomplete: 'off',
    enterkeyhint: 'done',
    value: query,
    'aria-label': 'Add an item',
    'aria-controls': `${id}-results`,
    onInput: (e) => set(e.target.value),
    onKeydown: (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        const first = results.find((r) => !onList.has(r.id));
        if (first) add(first.id);
        else if (query.trim()) createNew(query.trim(), ctx, id);
      } else if (e.key === 'Escape') {
        set('', false);
      }
    },
  });

  const plus = h(
    'button',
    {
      class: 'addbox__plus',
      type: 'button',
      'aria-label': query.trim() ? `Add ${query.trim()}` : 'Add an item',
      onClick: () => {
        if (!query.trim()) {
          document.getElementById(id)?.focus();
          return;
        }
        const first = results.find((r) => !onList.has(r.id));
        if (first) add(first.id);
        else createNew(query.trim(), ctx, id);
      },
    },
    '+',
  );

  const list = query.trim()
    ? h(
        'ul',
        { class: 'addbox__results ios-group', id: `${id}-results`, role: 'listbox' },
        results.map((item) =>
          h(
            'li',
            {},
            h(
              'button',
              {
                class: 'ios-row ios-row--pick',
                type: 'button',
                disabled: onList.has(item.id),
                onClick: () => add(item.id),
              },
              h(
                'span',
                { class: 'ios-row__main' },
                h('span', { class: 'ios-row__title' }, item.name),
                h('span', { class: 'ios-row__sub' }, deptName(item.dept)),
              ),
              h('span', { class: 'ios-row__value' }, onList.has(item.id) ? 'On List' : 'Add'),
            ),
          ),
        ),
        h(
          'li',
          {},
          h(
            'button',
            { class: 'ios-row ios-row--pick', type: 'button', onClick: () => createNew(query.trim(), ctx, id) },
            h('span', { class: 'ios-row__main' }, h('span', { class: 'ios-row__title' }, `Add “${query.trim()}” as a new item`)),
          ),
        ),
      )
    : null;

  const again = query.trim() ? null : buyAgain(ctx, id, onList, add);

  return h(
    'div',
    { class: `addbox addbox--${placement}` },
    placement === 'bottom' ? (list ?? again) : null,
    h(
      'div',
      { class: 'addbox__field' },
      input,
      query
        ? h('button', { class: 'addbox__clear', type: 'button', 'aria-label': 'Clear', onClick: () => set('') }, '×')
        : null,
      plus,
    ),
    placement === 'bottom' ? null : (list ?? again),
  );
}

function deptName(id) {
  return store.departments().find((d) => d.id === id)?.name ?? 'Other';
}

export function searchCatalog(query, limit) {
  return rankSearch(
    store.items(),
    (item) => matchScore(item.name, query) * 2 + matchScore(`${item.sub} ${item.section}`, query),
    tripStats(),
    limit,
  );
}

/** Purchase history, worked out once per change to the trips. */
let statsMemo = { trips: null, stats: new Map() };
function tripStats() {
  const trips = store.getState().trips;
  if (statsMemo.trips !== trips || statsMemo.n !== trips.length) {
    statsMemo = { trips, n: trips.length, stats: itemStats(trips) };
  }
  return statsMemo.stats;
}

/**
 * Buy Again (spec 09): chips for things due again, shown only while the box
 * is focused and empty (CSS :focus-within), so the List looks the same until
 * you go to add something.
 */
function buyAgain(ctx, id, onList, add) {
  const due = dueItems(store.getState().trips, onList, 20);
  const picks = buyAgainPicks(due, store.items(), 6);
  if (!picks.length) return null;
  return h(
    'div',
    { class: 'again', role: 'group', 'aria-label': 'Buy Again' },
    h('span', { class: 'again__label' }, 'Buy Again'),
    picks.map((item) =>
      h(
        'button',
        {
          class: 'again__chip',
          type: 'button',
          // Keep the box focused, so the chips don't vanish under the tap.
          onPointerdown: (e) => e.preventDefault(),
          onMousedown: (e) => e.preventDefault(),
          onClick: () => add(item.id),
        },
        item.name,
      ),
    ),
  );
}

/** A new catalog item: where it is in the store, a note and who it's for, then onto the list. */
export function createNew(name, ctx, boxId = null) {
  if (!name) return;
  const depts = store.departments();
  const select = h(
    'select',
    { id: 'new-dept' },
    depts.map((d) => h('option', { value: d.id }, d.name)),
  );
  // Left as it was, the aisle is a guess (the first one, or the AI's), and the
  // item sheet says so until it's changed.
  let picked = false;
  select.addEventListener('change', () => {
    picked = true;
  });
  const noteInput = h('input', { type: 'text', id: 'new-note', placeholder: 'Optional' });
  const personSelect = h(
    'select',
    { id: 'new-person' },
    h('option', { value: '' }, 'Everyone'),
    store.people().map((p) => h('option', { value: p.id }, p.name)),
  );
  const deptHint = departmentHint(select);
  deptHint.ask(name);

  const dialog = modal(
    'New Item',
    h(
      'form',
      {
        onSubmit: (e) => {
          e.preventDefault();
          const id = store.addCustomItem({
            name,
            dept: select.value,
            note: noteInput.value,
            person: personSelect.value || null,
          });
          if (picked) store.updateItem(id, { deptSet: true });
          store.addToList(id);
          if (boxId) queries.set(boxId, '');
          dialog.close();
          addedToast(name, () => store.removeFromList(id));
          ctx.rerender({ focus: boxId });
        },
      },
      h('div', { class: 'field' }, h('label', {}, 'Item'), h('input', { type: 'text', value: name, readonly: true })),
      h('div', { class: 'field' }, h('label', { for: 'new-dept' }, 'Aisle'), select, deptHint.node),
      h('div', { class: 'field' }, h('label', { for: 'new-note' }, 'Note'), noteInput),
      h('div', { class: 'field' }, h('label', { for: 'new-person' }, 'For'), personSelect),
      h(
        'div',
        { class: 'btn-row' },
        h('button', { class: 'btn btn--primary', type: 'submit' }, 'Add to List'),
        h('button', { class: 'btn btn--ghost', type: 'button', onClick: () => dialog.close() }, 'Cancel'),
      ),
    ),
  );
}
