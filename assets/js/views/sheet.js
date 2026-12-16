import { h } from '../util.js';

/**
 * A sheet that comes up from the bottom (spec 06): the item sheet, the ⋯
 * menu, Finish. Each one is its own history entry, so Android's back gesture
 * and button close it, and closing it any other way takes that entry off
 * again.
 *
 *   build(close) -> the sheet's content
 *   close(after) closes it; `after` runs once the history step is done, so
 *   something that navigates next (Finish leaving in-store mode) doesn't race
 *   the step back.
 *
 * Returns { dialog, close }.
 */
let counter = 0;

export function openSheet(build, { label = '', className = '' } = {}) {
  const id = `sheet-${Date.now().toString(36)}-${++counter}`;
  let closing = false;
  let fromPop = false;
  let afterClose = null;

  const dialog = h('dialog', { class: `sheet ${className}`.trim(), 'aria-label': label || null });
  const close = (after) => {
    if (closing) return;
    closing = true;
    afterClose = typeof after === 'function' ? after : null;
    dialog.close();
  };

  const onPop = () => {
    if (history.state?.sheet === id) return;
    if (dialog.open && !closing) {
      fromPop = true;
      close();
    }
  };

  dialog.append(h('div', { class: 'sheet__grabber', 'aria-hidden': 'true' }), build(close));
  dialog.addEventListener('cancel', (e) => {
    // Escape: the same as Done.
    e.preventDefault();
    close();
  });
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog) close();
  });
  dialog.addEventListener('close', () => {
    closing = true;
    window.removeEventListener('popstate', onPop);
    const done = () => {
      dialog.remove();
      afterClose?.();
    };
    if (!fromPop && history.state?.sheet === id) {
      // Take this sheet's history entry off, then carry on.
      const once = () => {
        window.removeEventListener('popstate', once);
        clearTimeout(timer);
        done();
      };
      const timer = setTimeout(once, 400);
      window.addEventListener('popstate', once);
      history.back();
    } else {
      done();
    }
  });

  document.body.append(dialog);
  history.pushState({ ...(history.state || {}), sheet: id }, '');
  window.addEventListener('popstate', onPop);
  dialog.showModal();
  return { dialog, close };
}

/**
 * An action sheet: a column of buttons and Cancel.
 *   actions: [{ label, onSelect, danger? }] or [{ label, href }]
 * An onSelect runs after the sheet has closed. An href is a real link, opened
 * by the tap itself: after the sheet's history step the tap no longer counts,
 * and iPhone and Android quietly block window.open (the old Open the Publix Ad).
 */
export function actionSheet(actions, { label = 'Actions' } = {}) {
  return openSheet(
    (close) =>
      h(
        'div',
        { class: 'actions' },
        h(
          'div',
          { class: 'ios-group' },
          actions.filter(Boolean).map((a) =>
            a.href
              ? h(
                  'a',
                  {
                    class: 'ios-row ios-row--button ios-row--link',
                    href: a.href,
                    target: '_blank',
                    rel: 'noopener',
                    // The link opens from this tap; the sheet just closes behind it.
                    onClick: () => setTimeout(() => close(), 0),
                  },
                  a.label,
                )
              : h(
                  'button',
                  {
                    class: `ios-row ios-row--button${a.danger ? ' ios-row--danger' : ''}${a.current ? ' is-current' : ''}`,
                    type: 'button',
                    'aria-pressed': a.current == null ? null : String(Boolean(a.current)),
                    onClick: () => close(a.onSelect),
                  },
                  a.label,
                  // Spec 22: the choice in use (the List's sort) carries a check.
                  a.current ? h('span', { class: 'ios-row__check', 'aria-hidden': 'true' }, '✓') : null,
                ),
          ),
        ),
        h(
          'div',
          { class: 'ios-group' },
          h('button', { class: 'ios-row ios-row--button ios-row--strong', type: 'button', onClick: () => close() }, 'Cancel'),
        ),
      ),
    { label, className: 'sheet--actions' },
  );
}

/** A yes/no question as a sheet. Resolves true for yes. */
export function confirmSheet({ title, message = '', yes, no = 'Cancel', danger = false }) {
  return new Promise((resolve) => {
    let answer = false;
    openSheet(
      (close) =>
        h(
          'div',
          { class: 'confirm' },
          h('h2', { class: 'sheet__title' }, title),
          message ? h('p', { class: 'sheet__text' }, message) : null,
          h(
            'div',
            { class: 'confirm__buttons' },
            h(
              'button',
              {
                class: `btn btn--block ${danger ? 'btn--danger' : 'btn--primary'}`,
                type: 'button',
                onClick: () => {
                  answer = true;
                  close(() => resolve(true));
                },
              },
              yes,
            ),
            h('button', { class: 'btn btn--block', type: 'button', onClick: () => close(() => resolve(false)) }, no),
          ),
        ),
      { label: title, className: 'sheet--confirm' },
    ).dialog.addEventListener('close', () => {
      // Closed by back or a tap outside: that's a no.
      setTimeout(() => !answer && resolve(false), 450);
    });
  });
}
