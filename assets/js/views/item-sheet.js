import { h, addedToast, toast } from '../util.js';
import * as store from '../store.js';
import { openSheet, confirmSheet } from './sheet.js';
import { dealsByItem, dealTag, dealLine, dealStore } from './deal-info.js';
import { markedEntries } from './store-marks.js';
import { addStoreSheet } from './store-picker.js';
import { chainKey, chainLabel } from '../stores.js';

/**
 * Tap an item for its sheet (spec 06): quantity, who it's for, a note and the
 * aisle, so the rows themselves stay clean.
 *
 *   mode 'list':    the item is on the list; Remove from List at the end
 *   mode 'catalog': from Items (spec 07); the name can be changed, and it
 *                   ends with Add to List and Remove from Items
 *
 * The aisle is the item's department. It's marked as guessed until someone
 * sets it here, and setting it changes the item, not just this week's entry.
 */
export function openItemSheet(ctx, id, { mode = 'list' } = {}) {
  const item = store.itemById(id);
  if (!item) return null;

  let unsubscribe = () => {};
  const sheet = openSheet((close) => body(ctx, id, mode, close), { label: item.name, className: 'sheet--item' });

  // Changes from this sheet or the other phone show here at once. The note
  // field is left alone while it's being typed in.
  unsubscribe = store.subscribe(() => {
    if (!sheet.dialog.open) return;
    const entry = store.getState().list[id];
    if ((mode === 'list' && !entry) || !store.itemById(id)) {
      sheet.close();
      return;
    }
    const fresh = body(ctx, id, mode, sheet.close);
    const old = sheet.dialog.querySelector('.item-sheet');
    if (!old) return;
    const active = document.activeElement;
    if ((active?.id === 'sheet-note' || active?.id === 'sheet-name') && old.contains(active)) {
      // Swap everything but the field being typed in.
      fresh.querySelector(`#${active.id}`)?.replaceWith(active);
    }
    old.replaceWith(fresh);
  });
  sheet.dialog.addEventListener('close', () => unsubscribe());
  return sheet;
}

/** The Store menu's last choice; not a name a store could have. */
const NEW_STORE = '+';

function body(ctx, id, mode, close) {
  const item = store.itemById(id);
  const entry = store.getState().list[id];
  const merged = store.listEntries().find((e) => e.id === id);
  const deal = dealsByItem(ctx.deals).get(id);
  const depts = store.departments();
  const onList = Boolean(entry);
  const qty = entry?.qty ?? 1;
  const person = merged ? merged.person ?? '' : item.person ?? '';

  const noteValue = mode === 'list' ? (entry?.note || item.note || '') : item.note || '';
  const note = h('input', {
    type: 'text',
    id: 'sheet-note',
    class: 'ios-row__input',
    placeholder: 'Add a note',
    value: noteValue,
    'aria-label': 'Note',
    enterkeyhint: 'done',
    onKeydown: (e) => {
      if (e.key === 'Enter') e.target.blur();
    },
    onChange: (e) => {
      const value = e.target.value.trim();
      if (mode === 'list') store.setEntryNote(id, value);
      else store.updateItem(id, { note: value });
    },
  });

  const nameInput =
    mode === 'catalog'
      ? h('input', {
          type: 'text',
          id: 'sheet-name',
          class: 'ios-row__input',
          value: item.name,
          'aria-label': 'Name',
          enterkeyhint: 'done',
          onKeydown: (e) => {
            if (e.key === 'Enter') e.target.blur();
          },
          onChange: (e) => {
            const value = e.target.value.trim();
            if (value) store.updateItem(id, { name: value });
            else e.target.value = item.name;
          },
        })
      : null;

  const forSelect = h(
    'select',
    {
      id: 'sheet-for',
      class: 'ios-row__select',
      'aria-label': 'For',
      onChange: (e) => {
        if (mode === 'list') store.setEntryPerson(id, e.target.value || null);
        else store.updateItem(id, { person: e.target.value || null });
      },
    },
    h('option', { value: '', selected: !person }, 'Everyone'),
    store.people().map((p) => h('option', { value: p.id, selected: person === p.id }, p.name)),
  );

  // The store it's for (spec 24): your stores, the ad's, and its own.
  const at = mode === 'list' && merged ? markedEntries(ctx, [merged])[0].at : item.store || '';
  const chains = new Map();
  for (const name of [...store.stores().map((s) => s.name), dealStore(ctx.deals), at]) {
    if (name && !chains.has(chainKey(name))) chains.set(chainKey(name), chainLabel(store.stores(), name));
  }
  const setStore = (name) => {
    store.setEntryStore(id, name);
    toast(name ? `${item.name} is for ${name} from now on` : `${item.name} is for any store`);
  };
  const storeSelect = h(
    'select',
    {
      id: 'sheet-store',
      class: 'ios-row__select',
      'aria-label': 'Store',
      onChange: (e) => {
        if (e.target.value !== NEW_STORE) {
          setStore(e.target.value);
          return;
        }
        close(() => addStoreSheet(ctx, { use: false, onAdded: (name) => setStore(chainLabel(store.stores(), name)) }));
      },
    },
    h('option', { value: '', selected: !at }, 'Any Store'),
    [...chains].map(([key, label]) => h('option', { value: label, selected: key === chainKey(at) }, label)),
    h('option', { value: NEW_STORE }, 'Add a Store…'),
  );

  const deptSelect = h(
    'select',
    {
      id: 'sheet-aisle',
      class: 'ios-row__select ios-row__select--wide',
      'aria-label': 'Aisle',
      onChange: (e) => {
        store.updateItem(id, { dept: e.target.value, deptSet: true });
        const dept = depts.find((d) => d.id === e.target.value);
        toast(`${item.name} is in ${dept?.name ?? 'that aisle'} from now on`);
      },
    },
    depts.map((d) => h('option', { value: d.id, selected: d.id === item.dept }, d.name)),
  );
  const guessed = !item.deptSet;

  return h(
    'div',
    { class: 'item-sheet' },
    h(
      'div',
      { class: 'sheet__head' },
      h('h2', { class: 'sheet__title' }, item.name),
      h('button', { class: 'sheet__done', type: 'button', onClick: () => close() }, 'Done'),
    ),
    deal ? h('p', { class: 'sheet__deal' }, dealTag(), h('span', {}, dealLine(deal, ctx.deals))) : null,

    h(
      'div',
      { class: 'ios-group' },
      mode === 'list'
        ? h(
            'div',
            { class: 'ios-row' },
            h('span', { class: 'ios-row__label' }, 'Quantity'),
            h(
              'span',
              { class: 'qty' },
              h(
                'button',
                {
                  class: 'qty__btn',
                  type: 'button',
                  'aria-label': 'Fewer',
                  disabled: qty <= 1,
                  onClick: () => store.setQty(id, qty - 1),
                },
                '−',
              ),
              h('span', { class: 'qty__value num', 'aria-live': 'polite' }, String(qty)),
              h(
                'button',
                { class: 'qty__btn', type: 'button', 'aria-label': 'More', onClick: () => store.setQty(id, qty + 1) },
                '+',
              ),
            ),
          )
        : null,
      nameInput
        ? h('label', { class: 'ios-row', for: 'sheet-name' }, h('span', { class: 'ios-row__label' }, 'Name'), nameInput)
        : null,
      h('label', { class: 'ios-row', for: 'sheet-for' }, h('span', { class: 'ios-row__label' }, 'For'), forSelect),
      h('label', { class: 'ios-row', for: 'sheet-store' }, h('span', { class: 'ios-row__label' }, 'Store'), storeSelect),
      h('label', { class: 'ios-row', for: 'sheet-note' }, h('span', { class: 'ios-row__label' }, 'Note'), note),
    ),

    h('h3', { class: 'ios-head' }, 'Aisle'),
    h(
      'div',
      { class: 'ios-group' },
      h('label', { class: 'ios-row', for: 'sheet-aisle' }, deptSelect),
    ),
    guessed ? h('p', { class: 'ios-foot' }, 'Guessed from the item. Change it once and it sticks.') : null,

    h(
      'div',
      { class: 'ios-group' },
      mode === 'list'
        ? h(
            'button',
            {
              class: 'ios-row ios-row--button ios-row--danger',
              type: 'button',
              onClick: () => close(() => removeWithUndo(id)),
            },
            'Remove from List',
          )
        : h(
            'button',
            {
              class: 'ios-row ios-row--button',
              type: 'button',
              disabled: onList,
              onClick: () => {
                store.addToList(id);
                addedToast(item.name, () => store.removeFromList(id));
              },
            },
            onList ? 'On List' : 'Add to List',
          ),
    ),
    mode === 'catalog'
      ? h(
          'div',
          { class: 'ios-group' },
          h(
            'button',
            {
              class: 'ios-row ios-row--button ios-row--danger',
              type: 'button',
              onClick: async () => {
                const yes = await confirmSheet({
                  title: `Remove ${item.name}?`,
                  message: 'It leaves Items and the list. Past trips keep it.',
                  yes: 'Remove',
                  no: 'Keep',
                  danger: true,
                });
                if (!yes) return;
                close(() => {
                  store.archiveItem(id);
                  toast(`Removed ${item.name} from Items`);
                });
              },
            },
            'Remove from Items',
          ),
        )
      : null,
  );
}

/** Remove an entry, with Undo that puts it back exactly as it was. */
export function removeWithUndo(id) {
  const entry = store.getState().list[id];
  const item = store.itemById(id);
  if (!entry) return;
  const snapshot = { ...entry };
  store.removeFromList(id);
  toast(`Removed ${item?.name ?? 'item'}`, {
    action: 'Undo',
    onAction: () => {
      const { updatedAt, ...rest } = snapshot;
      store.addToList(id, rest);
    },
  });
}
