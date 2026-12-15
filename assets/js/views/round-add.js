import { h } from '../util.js';

/**
 * Items and Deals (spec 07): a round + to put something on the list, or a
 * quiet "On List" once it's there. Its own tap target, so tapping the rest of
 * the row can open the item.
 */
export function roundAdd({ onList, name, onAdd }) {
  if (onList) return h('span', { class: 'round-add round-add--on' }, 'On List');
  return h(
    'button',
    {
      class: 'round-add',
      type: 'button',
      'aria-label': `Add ${name} to the list`,
      onClick: (e) => {
        e.stopPropagation();
        onAdd();
      },
    },
    h('span', { 'aria-hidden': 'true' }, '+'),
  );
}
