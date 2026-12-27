import { h, toast } from '../util.js';
import * as store from '../store.js';
import { HOME_STORE, storeLabel, storeShort, nearestStore } from '../stores.js';
import { openSheet, confirmSheet } from './sheet.js';

/**
 * Stores (spec 10), the way Pinload picks a gym: save a store while you're
 * standing in it and Start Shopping finds it by location; otherwise pick it
 * from a short list. The control on the List is one small chip.
 */

/** The small store control on the List card: "Walmart Neighborhood ⌄". */
export function storeChip(ctx) {
  const current = store.currentStore();
  return h(
    'button',
    {
      class: 'store-chip',
      type: 'button',
      'aria-label': `Store: ${storeLabel(current)}. Change`,
      onClick: () => openStorePicker(ctx),
    },
    h('span', { class: 'store-chip__name' }, storeShort(current)),
    h('span', { class: 'store-chip__chev', 'aria-hidden': 'true' }, '⌄'),
  );
}

/** Which store? A row per store, then Add a Store. */
export function openStorePicker(ctx) {
  const currentId = store.currentStoreId();
  openSheet(
    (close) =>
      h(
        'div',
        { class: 'store-pick' },
        h(
          'div',
          { class: 'sheet__head' },
          h('h2', { class: 'sheet__title' }, 'Which Store?'),
          h('button', { class: 'sheet__done', type: 'button', onClick: () => close() }, 'Done'),
        ),
        h(
          'div',
          { class: 'ios-group' },
          store.stores().map((s) =>
            h(
              'button',
              {
                class: `ios-row ios-row--pick${s.id === currentId ? ' is-current' : ''}`,
                type: 'button',
                'aria-pressed': String(s.id === currentId),
                onClick: () =>
                  close(() => {
                    if (s.id === currentId) return;
                    store.setCurrentStore(s.id);
                    toast(`Aisles in ${storeShort(s)} order`);
                  }),
              },
              h(
                'span',
                { class: 'ios-row__main' },
                h('span', { class: 'ios-row__title' }, s.name),
                h('span', { class: 'ios-row__sub' }, storeSub(s)),
              ),
              s.id === currentId ? h('span', { class: 'ios-row__check', 'aria-hidden': 'true' }, '✓') : null,
            ),
          ),
          h(
            'button',
            { class: 'ios-row ios-row--button', type: 'button', onClick: () => close(() => addStoreSheet(ctx)) },
            'Add a Store',
          ),
        ),
        h('p', { class: 'sheet__foot' }, 'Each store keeps its own aisle order.'),
      ),
    { label: 'Which store', className: 'sheet--page' },
  );
}

function storeSub(s) {
  return [s.place, s.lat != null ? 'Found by location' : null].filter(Boolean).join(' · ') || 'Pick by hand';
}

const CHAINS = [
  'Publix',
  'Walmart Neighborhood Market',
  'Walmart Supercenter',
  'Target',
  'Aldi',
  'Winn-Dixie',
  'Sprouts',
  'Trader Joe’s',
  'Costco',
  'Sam’s Club',
];

/** Add a Store: a name, where it is, then save it with or without your location. */
export function addStoreSheet(ctx, { use = true, onAdded = null } = {}) {
  const name = h('input', { type: 'text', id: 'store-name', list: 'store-chains', placeholder: 'Publix', autocomplete: 'off' });
  const place = h('input', { type: 'text', id: 'store-place', placeholder: 'Optional', autocomplete: 'off' });
  const chains = h('datalist', { id: 'store-chains' }, CHAINS.map((c) => h('option', { value: c })));
  openSheet(
    (close) => {
      const save = async (useHere) => {
        const n = name.value.trim();
        if (!n) {
          name.focus();
          return;
        }
        let coords = {};
        if (useHere) {
          try {
            coords = await here(10000);
          } catch {
            toast('Couldn’t get your location, so it was saved without it');
          }
        }
        store.addStore({ name: n, place: place.value, ...coords, use });
        close(() => (onAdded ? onAdded(n) : toast(`Added ${n}`)));
      };
      return h(
        'div',
        { class: 'store-add' },
        h(
          'div',
          { class: 'sheet__head' },
          h('h2', { class: 'sheet__title' }, 'Add a Store'),
          h('button', { class: 'sheet__done', type: 'button', onClick: () => close() }, 'Cancel'),
        ),
        h('div', { class: 'field' }, h('label', { for: 'store-name' }, 'Name'), name, chains),
        h('div', { class: 'field' }, h('label', { for: 'store-place' }, 'Where'), place),
        h(
          'div',
          { class: 'btn-col' },
          navigator.geolocation
            ? h('button', { class: 'btn btn--primary btn--block', type: 'button', onClick: () => save(true) }, 'Use Current Location')
            : null,
          h(
            'button',
            { class: `btn ${navigator.geolocation ? 'btn--ghost' : 'btn--primary'} btn--block`, type: 'button', onClick: () => save(false) },
            'Save Without Location',
          ),
        ),
        h('p', { class: 'sheet__foot' }, 'At the store? Use your location and Start Shopping finds it.'),
      );
    },
    { label: 'Add a store', className: 'sheet--page' },
  );
}

/** Edit a store from Settings: its name, where it is, or remove it. */
export function editStoreSheet(ctx, id) {
  const s = store.stores().find((x) => x.id === id);
  if (!s) return;
  const name = h('input', { type: 'text', id: 'edit-store-name', value: s.name });
  const place = h('input', { type: 'text', id: 'edit-store-place', value: s.place ?? '', placeholder: 'Optional' });
  openSheet(
    (close) => {
      const save = () => store.updateStore(id, { name: name.value.trim() || s.name, place: place.value.trim() || null });
      return h(
        'div',
        { class: 'store-add' },
        h(
          'div',
          { class: 'sheet__head' },
          h('h2', { class: 'sheet__title' }, 'Edit Store'),
          h('button', { class: 'sheet__done', type: 'button', onClick: () => close(save) }, 'Done'),
        ),
        h('div', { class: 'field' }, h('label', { for: 'edit-store-name' }, 'Name'), name),
        h('div', { class: 'field' }, h('label', { for: 'edit-store-place' }, 'Where'), place),
        h(
          'div',
          { class: 'btn-col' },
          navigator.geolocation
            ? h(
                'button',
                {
                  class: 'btn btn--block',
                  type: 'button',
                  onClick: async () => {
                    try {
                      const coords = await here(10000);
                      save();
                      store.updateStore(id, coords);
                      close(() => toast('Location saved'));
                    } catch {
                      toast('Couldn’t get your location');
                    }
                  },
                },
                s.lat != null ? 'Update Location' : 'Use Current Location',
              )
            : null,
          s.lat != null
            ? h(
                'button',
                {
                  class: 'btn btn--ghost btn--block',
                  type: 'button',
                  onClick: () => {
                    save();
                    store.updateStore(id, { lat: null, lng: null });
                    close(() => toast('Location forgotten'));
                  },
                },
                'Forget Location',
              )
            : null,
          id !== HOME_STORE.id
            ? h(
                'button',
                {
                  class: 'btn btn--ghost btn--danger btn--block',
                  type: 'button',
                  onClick: async () => {
                    const yes = await confirmSheet({
                      title: `Remove ${s.name}?`,
                      message: 'Its aisle order goes too. Your list and trips stay.',
                      yes: 'Remove',
                      danger: true,
                    });
                    if (yes) {
                      store.removeStore(id);
                      close();
                    }
                  },
                },
                'Remove Store',
              )
            : null,
        ),
      );
    },
    { label: 'Edit store', className: 'sheet--page' },
  );
}

/** Where you are now, rounded to about a metre, as Pinload does. */
function here(timeout = 6000) {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('no location'));
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: +pos.coords.latitude.toFixed(5), lng: +pos.coords.longitude.toFixed(5) }),
      reject,
      { enableHighAccuracy: true, timeout, maximumAge: 120000 },
    );
  });
}

/**
 * Start Shopping: if a saved store is within 400 m, switch to it, with Undo.
 * Asks for location only when some store has one saved. Quiet on any failure.
 */
export async function findStoreHere() {
  const all = store.stores();
  if (!all.some((s) => s.lat != null) || !navigator.geolocation) return null;
  let pos;
  try {
    pos = await here(6000);
  } catch {
    return null;
  }
  const near = nearestStore(all, pos);
  const before = store.currentStoreId();
  if (!near || near.id === before) return near;
  store.setCurrentStore(near.id);
  toast(`At ${storeShort(near)}, so aisles are in its order`, {
    action: 'Undo',
    onAction: () => store.setCurrentStore(before),
  });
  return near;
}
