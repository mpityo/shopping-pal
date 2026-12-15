/**
 * The confirm sheet for items another app offers (spec 17).
 */
import { h, modal, toast, pluralize } from '../util.js';
import * as store from '../store.js';
import { planHandoff } from '../handoff.js';

export function openHandoff(ctx, offer) {
  const onList = new Set(store.listEntries().map((e) => e.id));
  const rows = planHandoff(offer.items, store.items(), { aliases: store.getState().aliases, onList });

  const addBtn = h('button', { class: 'btn btn--primary', type: 'submit' });
  const refresh = () => {
    const n = rows.filter((r) => r.include).length;
    addBtn.textContent = n ? `Add ${n} ${n === 1 ? 'Item' : 'Items'}` : 'Add Items';
    addBtn.disabled = n === 0;
  };

  const list = h(
    'ul',
    { class: 'handoff' },
    rows.map((row) => {
      const detail = [
        row.qty > 1 ? `× ${row.qty}` : '',
        row.note,
        row.onList ? 'Already on the list' : row.itemId ? '' : 'New item',
        row.itemName && row.itemName.toLowerCase() !== row.name.toLowerCase() ? `As ${row.itemName}` : '',
      ].filter(Boolean);
      return h(
        'li',
        {},
        h(
          'label',
          { class: 'handoff__row' },
          h('input', {
            type: 'checkbox',
            class: 'check',
            checked: row.include,
            onChange: (e) => {
              row.include = e.target.checked;
              refresh();
            },
          }),
          h(
            'span',
            { class: 'handoff__text' },
            h('span', { class: 'handoff__name' }, row.name),
            detail.length ? h('span', { class: 'handoff__detail' }, detail.join(' · ')) : null,
          ),
        ),
      );
    }),
  );
  refresh();

  const dialog = modal(
    `Add from ${offer.from}`,
    h(
      'form',
      {
        onSubmit: (e) => {
          e.preventDefault();
          const picked = rows.filter((r) => r.include);
          for (const row of picked) {
            const id = row.itemId || store.addCustomItem({ name: row.name });
            const patch = { qty: row.qty };
            if (row.note) patch.note = row.note;
            store.addToList(id, patch);
          }
          dialog.close();
          toast(`Added ${pluralize(picked.length, 'item')} from ${offer.from}`);
          ctx.go('list');
        },
      },
      offer.for ? h('p', { class: 'handoff__for' }, `For ${offer.for}`) : null,
      list,
      h(
        'div',
        { class: 'btn-row' },
        addBtn,
        h('button', { class: 'btn btn--ghost', type: 'button', onClick: () => dialog.close() }, 'Cancel'),
      ),
    ),
  );
  return dialog;
}
