import { h } from '../util.js';

/**
 * A tab's large title, with the round profile button that opens Settings.
 * Settings itself gets a Done button in its place.
 */
export function pageHead(ctx, title, sub = '', { done = false, actions = [], eyebrow = '' } = {}) {
  const button = done
    ? h(
        'button',
        // data-back: the iPhone swipe back presses it (spec 06).
        { class: 'head-btn head-btn--done', type: 'button', 'data-back': 'settings', onClick: () => ctx.closeSettings() },
        'Done',
      )
    : h(
        'button',
        {
          class: 'head-btn head-btn--profile',
          type: 'button',
          'aria-label': 'Settings',
          onClick: () => ctx.openSettings(),
        },
        profileMark(ctx.initial?.()),
      );
  return h(
    'div',
    { class: 'page-head' },
    h(
      'div',
      { class: 'page-head__row' },
      // Spec 22: a quiet line over the serif title (the List shows today's date).
      h('div', { class: 'page-head__titles' }, eyebrow ? h('p', { class: 'page-head__eyebrow' }, eyebrow) : null, h('h2', {}, title)),
      h('div', { class: 'page-head__btns' }, actions, button),
    ),
    sub ? h('p', {}, sub) : null,
  );
}

/** The first letter of the household's first name, or a person outline until one is set. */
function profileMark(letter) {
  if (letter) return h('span', { 'aria-hidden': 'true' }, letter);
  const mark = h('span', { 'aria-hidden': 'true', class: 'head-btn__person' });
  mark.innerHTML =
    '<svg viewBox="0 0 20 20" width="18" height="18" fill="currentColor"><circle cx="10" cy="6.5" r="3.6"/><path d="M2.8 18c.6-3.9 3.6-6.2 7.2-6.2s6.6 2.3 7.2 6.2z"/></svg>';
  return mark;
}
