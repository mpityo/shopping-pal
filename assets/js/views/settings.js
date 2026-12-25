import { h, toast, modal, pluralize, localDate } from '../util.js';
import { pageHead } from './frame.js';
import * as store from '../store.js';
import * as sync from '../sync.js';
import { CATALOG } from '../data/catalog.js';
import { sharingCard } from './sharing.js';
import * as ai from '../ai.js';
import { formatMoney } from '../receipts.js';
import { formatLongDate } from '../insights.js';
import { confirmSheet } from './sheet.js';
import { addStoreSheet, editStoreSheet } from './store-picker.js';
import { HOME_STORE, storeShort } from '../stores.js';
import { currentBadgeState, askForBadge, BADGE_VALUE } from '../badge.js';

/**
 * Settings (spec 07): a sheet with an inset list, each row opening its own
 * page (`#/settings?p=…`), so Back and Android's back step out one page.
 */
const PAGES = [
  { id: 'household', title: 'Household', value: () => pluralize(store.people().length, 'person', 'people'), draw: (ctx) => householdCard(ctx) },
  { id: 'shared', title: 'Shared List', value: () => sharedValue(), draw: (ctx) => sharingCard(ctx) },
  { id: 'route', title: 'Stores', value: () => storeShort(store.currentStore()), draw: (ctx) => [storesCard(ctx), aisleEditor(ctx, store.departments())] },
  { id: 'words', title: 'Receipt Words', value: () => String(Object.keys(store.getState().aliases).length), draw: (ctx) => receiptWords(ctx) },
  { id: 'assistant', title: 'Assistant', value: () => (ai.hasKey() ? 'On' : 'Off'), draw: (ctx, state) => assistCard(ctx, state) },
  // Spec 21: only on a phone that can badge a web app's icon.
  { id: 'badge', title: 'App Icon Badge', value: () => BADGE_VALUE[currentBadgeState()], hidden: () => currentBadgeState() === 'none', draw: (ctx) => badgeCard(ctx) },
  { id: 'backup', title: 'Backup & Restore', value: () => '', draw: (ctx, state) => [dataCard(ctx, state), archivedCard(ctx, state)] },
  { id: 'about', title: 'About', value: () => '', draw: () => aboutCard() },
];

export function settingsPageId() {
  const id = new URLSearchParams(location.hash.split('?')[1] || '').get('p');
  return PAGES.some((p) => p.id === id) ? id : null;
}

export function renderSettings(ctx) {
  const state = store.getState();
  const id = settingsPageId();
  const page = PAGES.find((p) => p.id === id);

  if (page) {
    return h(
      'div',
      { class: 'settings-page' },
      h(
        'div',
        { class: 'subpage-head' },
        h(
          'button',
          // data-back: the iPhone swipe back presses it.
          { class: 'back-btn', type: 'button', 'data-back': 'settings-page', onClick: () => ctx.closeSettingsPage() },
          h('span', { 'aria-hidden': 'true' }, '‹'),
          'Settings',
        ),
        h('h2', {}, page.title),
      ),
      page.draw(ctx, state),
    );
  }

  return h(
    'div',
    { class: 'settings-page' },
    pageHead(ctx, 'Settings', '', { done: true }),
    h(
      'div',
      { class: 'ios-group' },
      PAGES.filter((p) => !p.hidden?.()).map((p) => {
        const value = p.value();
        return h(
          'button',
          { class: 'ios-row ios-row--nav', type: 'button', onClick: () => ctx.openSettingsPage(p.id) },
          h('span', { class: 'ios-row__label' }, p.title),
          value ? h('span', { class: 'ios-row__value' }, value) : null,
          h('span', { class: 'chev', 'aria-hidden': 'true' }, '›'),
        );
      }),
    ),
  );
}

function sharedValue() {
  const s = sync.getStatus();
  if (s.state === 'off') return 'Off';
  if (s.state === 'locked') return 'Needs the link';
  return { ok: 'Live', syncing: 'Connecting', offline: 'Offline', error: 'Needs a look' }[s.state] ?? 'On';
}

// ── Household ────────────────────────────────────────────────────────────

function householdCard(ctx) {
  const people = store.people();
  const unnamed = !store.householdNamed();
  const addInput = h('input', {
    type: 'text',
    id: 'add-person',
    class: 'ios-row__input ios-row__input--left',
    placeholder: 'Add a Person',
    enterkeyhint: 'done',
    'aria-label': 'Add a person',
    onKeydown: (e) => {
      if (e.key === 'Enter') add();
    },
    onChange: () => add(),
  });
  function add() {
    const name = addInput.value.trim();
    if (!name) return;
    addInput.value = '';
    store.addPerson(name);
    ctx.rerender({ focus: 'add-person' });
  }

  return h(
    'div',
    {},
    h(
      'p',
      { class: 'page-note' },
      unnamed
        ? 'Name the placeholders; items tagged for them follow the names.'
        : 'Items can be for one person, and the List can sort by who.',
    ),
    h(
      'ul',
      { class: 'ios-group' },
      people.map((person) =>
        h(
          'li',
          { class: 'ios-row' },
          h('input', {
            type: 'text',
            class: 'ios-row__input ios-row__input--left',
            value: person.name,
            'aria-label': `Name for ${person.name}`,
            onChange: (e) => {
              store.renamePerson(person.id, e.target.value);
              ctx.rerender();
            },
          }),
          h(
            'button',
            {
              class: 'link-btn link-btn--danger',
              type: 'button',
              'aria-label': `Remove ${person.name}`,
              onClick: async () => {
                const yes = await confirmSheet({
                  title: `Remove ${person.name}?`,
                  message: 'Their items stay in Items, just not for anyone in particular.',
                  yes: 'Remove',
                  no: 'Keep',
                  danger: true,
                });
                if (yes) {
                  store.removePerson(person.id);
                  ctx.rerender();
                }
              },
            },
            'Remove',
          ),
        ),
      ),
      h('li', { class: 'ios-row' }, addInput),
    ),
    people.length ? thisPhone(ctx, people) : null,
  );
}

/** Who uses this phone (spec 13): on a shared list, the other phones show this name. Kept on this phone only. */
function thisPhone(ctx, people) {
  const me = store.me();
  const pick = (id) => {
    store.setMe(id);
    ctx.rerender();
  };
  return h(
    'div',
    { class: 'this-phone' },
    h('h3', { class: 'this-phone__label' }, 'This Phone'),
    h(
      'div',
      { class: 'chips this-phone__chips', role: 'group', 'aria-label': 'Who uses this phone' },
      people.map((p) =>
        h('button', { class: 'chip', type: 'button', 'aria-pressed': String(me === p.id), onClick: () => pick(p.id) }, p.name),
      ),
      h('button', { class: 'chip', type: 'button', 'aria-pressed': String(!me), onClick: () => pick(null) }, 'No One'),
    ),
    h('p', { class: 'page-note' }, 'On a shared list, the other phones say who added and checked things.'),
  );
}

// ── Receipt words ────────────────────────────────────────────────────────

/** What receipts' wording has been taught to mean. Forget one to be asked again. */
function receiptWords(ctx) {
  const byId = new Map(store.items().map((i) => [i.id, i]));
  const entries = Object.entries(store.getState().aliases).sort((a, b) => a[0].localeCompare(b[0]));
  return h(
    'div',
    {},
    h('p', { class: 'page-note' }, 'Receipt wording you’ve taught it. Forget one to be asked again.'),
    entries.length
      ? h(
          'ul',
          { class: 'ios-group' },
          entries.map(([key, id]) =>
            h(
              'li',
              { class: 'ios-row' },
              h(
                'span',
                { class: 'ios-row__main' },
                h('span', { class: 'ios-row__title num' }, key),
                h('span', { class: 'ios-row__sub' }, byId.get(id)?.name ?? 'An item that was removed'),
              ),
              h(
                'button',
                {
                  class: 'link-btn',
                  type: 'button',
                  'aria-label': `Forget ${key}`,
                  onClick: () => {
                    store.forgetAlias(key);
                    toast(`Forgot ${key}`);
                    ctx.rerender();
                  },
                },
                'Forget',
              ),
            ),
          ),
        )
      : h('p', { class: 'quiet-empty' }, 'Nothing yet. Fix a match when you import a receipt and it’s kept here.'),
  );
}

// ── Claude assistance ────────────────────────────────────────────────────


/**
 * The device key for Claude.
 *
 * Set up per phone on purpose. It is billable, so it is deliberately kept out
 * of the shared list and out of backups: it
 * lives in its own storage slot that no sync or export path touches. The cost
 * is that each phone needs its own key. That is the right way round — a lost
 * invite link should not be able to spend money.
 */
function assistCard(ctx, state) {
  const configured = ai.hasKey();
  const keyInput = h('input', {
    type: 'password',
    id: 'claude-key',
    placeholder: configured ? '•••••••••••••••• (saved on this device)' : 'sk-ant-…',
    autocomplete: 'off',
    spellcheck: false,
    style: { width: '100%', maxWidth: '26rem', fontFamily: 'var(--mono)' },
  });
  const status = h('p', { class: 'hint' });

  async function save() {
    const value = keyInput.value.trim();
    if (!value) {
      status.textContent = 'Paste a key first.';
      return;
    }
    if (!ai.looksLikeKey(value)) {
      status.textContent =
        'That isn’t an Anthropic key. They start with sk-ant-.';
      return;
    }
    const previous = ai.getKey();
    ai.setKey(value);
    status.textContent = 'Checking the key…';
    try {
      await ai.testKey();
      keyInput.value = '';
      status.textContent = '';
      toast('Assistant connected on this phone');
      ctx.rerender();
    } catch (err) {
      ai.setKey(previous);
      status.textContent = `${err.message} Nothing was saved.`;
    }
  }

  const used = ai.usage();
  const spent = ai.estimatedCents(used);

  return h(
    'section',
    { class: 'card' },
    h(
      'div',
      { class: 'card__head' },
      h('h3', {}, 'Assistant'),
      h('span', { class: 'spacer' }),
      h('span', { class: 'dept-note' }, configured ? 'On, this device' : 'Not set up'),
    ),
    h(
      'div',
      { class: 'card__body' },
      h(
        'p',
        { class: 'dept-note', style: { marginBottom: '0.75rem' } },
        'Reads receipt shorthand, guesses aisles and writes the Trends summary. Never the math.',
      ),
      configured
        ? h(
            'div',
            { class: 'notice' },
            h('strong', {}, 'A key is saved in this browser'),
            'Kept on this phone only, never shared or backed up.',
          )
        : h(
            'div',
            { class: 'notice' },
            h('strong', {}, 'Optional, and off until you add a key'),
            'Everything works without one. Keys come from console.anthropic.com and bill your account.',
          ),
      h(
        'div',
        { class: 'field' },
        h('label', { for: 'claude-key' }, configured ? 'Replace the key' : 'Anthropic API key'),
        keyInput,
      ),
      status,
      h(
        'div',
        { class: 'btn-row' },
        h('button', { class: 'btn btn--primary', onClick: save }, configured ? 'Replace Key' : 'Save and Test'),
        configured &&
          h(
            'button',
            {
              class: 'btn btn--danger',
              onClick: async () => {
                const yes = await confirmSheet({
                  title: 'Remove the assistant key?',
                  message: 'It leaves this phone. Everything else keeps working.',
                  yes: 'Remove Key',
                  no: 'Keep',
                  danger: true,
                });
                if (yes) {
                  ai.clearKey();
                  toast('Assistant key removed');
                  ctx.rerender();
                }
              },
            },
            'Remove Key',
          ),
      ),
    ),
    configured &&
      h(
        'ul',
        { class: 'rows' },
        toggleRow(
          ctx,
          'aiMatch',
          state.prefs.aiMatch !== false,
          'Match receipt lines',
          `Sends unmatched lines and item names to ${ai.MODELS.match}; prices stay here.`,
        ),
        toggleRow(
          ctx,
          'aiDept',
          state.prefs.aiDept !== false,
          'Suggest the aisle for new items',
          `Sends just the item name to ${ai.MODELS.department}.`,
        ),
      ),
    configured &&
      h(
        'div',
        { class: 'card__body' },
        h(
          'p',
          { class: 'dept-note' },
          used.calls
            ? `${pluralize(used.calls, 'request')} since ${used.since ?? 'setup'} · about ${formatMoney(spent)}, an estimate`
            : 'Nothing spent yet.',
        ),
        used.calls
          ? h(
              'button',
              {
                class: 'btn btn--sm btn--ghost',
                onClick: () => {
                  ai.resetUsage();
                  toast('Tally reset');
                  ctx.rerender();
                },
              },
              'Reset the tally',
            )
          : null,
      ),
  );
}

function toggleRow(ctx, pref, checked, label, description) {
  return h(
    'li',
    { class: 'row' },
    h('input', {
      type: 'checkbox',
      class: 'check',
      checked,
      id: `pref-${pref}`,
      style: { width: '20px', height: '20px' },
      onChange: (e) => {
        store.setPref(pref, e.target.checked);
        ctx.rerender();
      },
    }),
    h(
      'div',
      { class: 'row__main' },
      h('label', { class: 'row__name', for: `pref-${pref}`, style: { margin: 0 } }, label),
      h('div', { class: 'row__meta', style: { whiteSpace: 'normal' } }, description),
    ),
  );
}

// ── Aisle editor ─────────────────────────────────────────────────────────

// ── Stores (spec 10) ─────────────────────────────────────────────────────

function storesCard(ctx) {
  const currentId = store.currentStoreId();
  return h(
    'div',
    {},
    h('p', { class: 'page-note' }, 'Each store keeps its own aisle order. The one you’re shopping is checked.'),
    h(
      'ul',
      { class: 'ios-group' },
      store.stores().map((s) =>
        h(
          'li',
          { class: 'ios-row store-row' },
          h(
            'button',
            {
              class: 'store-row__pick',
              type: 'button',
              'aria-pressed': String(s.id === currentId),
              onClick: () => store.setCurrentStore(s.id),
            },
            h('span', { class: 'store-row__check', 'aria-hidden': 'true' }, s.id === currentId ? '✓' : ''),
            h(
              'span',
              { class: 'ios-row__main' },
              h('span', { class: 'ios-row__title' }, s.name),
              h('span', { class: 'ios-row__sub' }, [s.place, s.lat != null ? 'Found by location' : 'No location'].filter(Boolean).join(' · ')),
            ),
          ),
          h(
            'button',
            { class: 'link-btn store-row__edit', type: 'button', 'aria-label': `Edit ${s.name}`, onClick: () => editStoreSheet(ctx, s.id) },
            'Edit',
          ),
        ),
      ),
      h(
        'li',
        {},
        h('button', { class: 'ios-row ios-row--button', type: 'button', onClick: () => addStoreSheet(ctx) }, 'Add a Store'),
      ),
    ),
  );
}

function aisleEditor(ctx, depts) {
  function move(index, delta) {
    const target = index + delta;
    if (target < 0 || target >= depts.length) return;
    const reordered = [...depts];
    const [moved] = reordered.splice(index, 1);
    reordered.splice(target, 0, moved);
    reordered.forEach((d, i) => store.setDepartment(d.id, { order: (i + 1) * 10 }));
  }

  return h(
    'section',
    { class: 'card card--accent' },
    h(
      'div',
      { class: 'card__head' },
      h('h3', {}, `Route at ${storeShort(store.currentStore())}`),
      h('span', { class: 'spacer' }),
      h(
        'button',
        {
          class: 'btn btn--sm btn--ghost',
          onClick: async () => {
            const yes = await confirmSheet({
              title: 'Reset the route?',
              message:
                store.currentStoreId() === HOME_STORE.id
                  ? 'Every aisle name and number goes back to the default layout.'
                  : `${storeShort(store.currentStore())} goes back to the default aisle order.`,
              yes: 'Reset',
              no: 'Cancel',
              danger: true,
            });
            if (yes) {
              store.resetDepartments();
              toast('Route reset to the default layout');
            }
          },
        },
        'Reset to Default',
      ),
    ),
    h(
      'div',
      { class: 'card__body' },
      h(
        'p',
        { class: 'dept-note', style: { marginBottom: '0.75rem' } },
        store.currentStoreId() === HOME_STORE.id
          ? 'A typical layout, not checked against this store. Fix it as you walk it.'
          : 'Starts from a typical layout. Fix it as you walk the store.',
      ),
    ),
    h(
      'ul',
      { class: 'rows' },
      depts.map((dept, index) =>
        h(
          'li',
          { class: 'row' },
          h(
            'div',
            { class: 'row__actions' },
            h(
              'button',
              {
                class: 'icon-btn',
                type: 'button',
                'aria-label': `Move ${dept.name} earlier`,
                disabled: index === 0,
                onClick: () => move(index, -1),
              },
              '↑',
            ),
            h(
              'button',
              {
                class: 'icon-btn',
                type: 'button',
                'aria-label': `Move ${dept.name} later`,
                disabled: index === depts.length - 1,
                onClick: () => move(index, 1),
              },
              '↓',
            ),
          ),
          h('input', {
            type: 'text',
            value: dept.aisle,
            'aria-label': `Aisle sign for ${dept.name}`,
            style: { width: '6.75rem', flex: 'none', fontFamily: 'var(--mono)', fontSize: '0.85rem' },
            onChange: (e) => store.setDepartment(dept.id, { aisle: e.target.value.trim() || '—' }),
          }),
          h(
            'div',
            { class: 'row__main' },
            h(
              'div',
              { class: 'row__name' },
              h('input', {
                type: 'text',
                value: dept.name,
                'aria-label': `Name for ${dept.name}`,
                style: { border: '1px solid transparent', background: 'transparent', fontWeight: '600', padding: '0.2rem 0.3rem' },
                onChange: (e) => store.setDepartment(dept.id, { name: e.target.value.trim() || dept.name }),
              }),
            ),
            h('div', { class: 'row__meta' }, dept.signage),
          ),
        ),
      ),
    ),
  );
}

// ── Data management ──────────────────────────────────────────────────────

function dataCard(ctx, state) {
  const itemCount = store.items().length;
  const tripCount = state.trips.length;
  const shared = sync.getStatus().state !== 'off';

  return h(
    'section',
    { class: 'card' },
    h('div', { class: 'card__head' }, h('h3', {}, 'Your data')),
    h(
      'div',
      { class: 'card__body' },
      h(
        'div',
        { class: 'notice' },
        h('strong', {}, shared ? 'Saved on this phone and in the shared list' : 'Everything lives in this browser'),
        shared
          ? `${pluralize(itemCount, 'item')}, ${pluralize(tripCount, 'trip')}, on this phone and in the shared list.`
          : `${pluralize(itemCount, 'item')}, ${pluralize(tripCount, 'trip')}, on this phone only. Export to move or keep a copy.`,
      ),
      h(
        'div',
        { class: 'btn-row' },
        h('button', { class: 'btn btn--primary', onClick: downloadBackup }, 'Export a Backup'),
        h('button', { class: 'btn btn--ghost', onClick: () => importBackup(ctx) }, 'Import a Backup'),
        h(
          'button',
          {
            class: 'btn btn--danger',
            onClick: async () => {
              const yes = await confirmSheet({
                title: 'Erase everything?',
                message: 'The list, every Items edit and every trip leave this phone. Export a backup first to keep the history.',
                yes: 'Erase Everything',
                no: 'Cancel',
                danger: true,
              });
              if (yes) {
                const { undoKept } = store.resetEverything();
                toast('Everything reset', undoKept ? { action: 'Undo', onAction: undoReplace } : {});
              }
            },
          },
          'Erase Everything',
        ),
      ),
    ),
  );
}

function downloadBackup() {
  const blob = new Blob([store.exportData()], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = h('a', {
    href: url,
    download: `cartload-backup-${localDate()}.json`,
  });
  document.body.append(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  toast('Backup downloaded');
}

function undoReplace() {
  toast(store.restorePrevious() ? 'Put back the way it was' : 'Nothing to undo');
}

function importBackup(ctx) {
  const file = h('input', { type: 'file', accept: 'application/json,.json', id: 'import-file' });
  const mergeRadio = h('input', { type: 'radio', name: 'import-mode', value: 'merge', checked: true, id: 'mode-merge' });
  const replaceRadio = h('input', { type: 'radio', name: 'import-mode', value: 'replace', id: 'mode-replace' });

  const dialog = modal(
    'Import a backup',
    h(
      'form',
      {
        onSubmit: async (e) => {
          e.preventDefault();
          const chosen = file.files?.[0];
          if (!chosen) return;
          // Clear the picker so choosing the same file again after an error
          // still fires a change.
          const text = await chosen.text().catch(() => '');
          file.value = '';
          const checked = store.validateBackup(text);
          if (!checked.ok) {
            alert(`Could not import that file.\n\n${checked.error}`);
            return;
          }
          const merge = mergeRadio.checked;
          if (!merge) {
            const here = store.currentSummary();
            const there = checked.summary;
            const describe = (s) =>
              `${pluralize(s.trips, 'trip')}${s.lastTrip ? `, last on ${formatLongDate(s.lastTrip)}` : ''}, ${pluralize(s.listItems, 'item')} on the list`;
            const exported = there.exportedAt ? ` (exported ${formatLongDate(localDate(new Date(there.exportedAt)))})` : '';
            const dropped = there.dropped ? `\n\n${pluralize(there.dropped, 'damaged trip')} in the file will be skipped.` : '';
            if (
              !confirm(
                `Replace what is on this phone (${describe(here)}) with this backup${exported} (${describe(there)})?${dropped}`,
              )
            ) {
              return;
            }
          }
          try {
            const { undoKept } = store.importData(text, { merge });
            dialog.close();
            toast(merge ? 'Backup merged in' : 'Backup restored', undoKept ? { action: 'Undo', onAction: undoReplace } : {});
            ctx.rerender();
          } catch (err) {
            alert(`Could not import that file.\n\n${err.message}`);
          }
        },
      },
      h('div', { class: 'field' }, h('label', { for: 'import-file' }, 'Backup file'), file),
      h(
        'div',
        { class: 'field' },
        h('label', {}, 'How to apply it'),
        h(
          'div',
          { style: { display: 'flex', gap: '0.5rem', alignItems: 'center', marginBottom: '0.35rem' } },
          mergeRadio,
          h('label', { for: 'mode-merge', style: { margin: 0, fontWeight: '400' } }, 'Merge: keep what’s here and add anything new'),
        ),
        h(
          'div',
          { style: { display: 'flex', gap: '0.5rem', alignItems: 'center' } },
          replaceRadio,
          h('label', { for: 'mode-replace', style: { margin: 0, fontWeight: '400' } }, 'Replace: wipe this phone and use the file'),
        ),
      ),
      h(
        'div',
        { class: 'btn-row' },
        h('button', { class: 'btn btn--primary', type: 'submit' }, 'Import'),
        h('button', { class: 'btn btn--ghost', type: 'button', onClick: () => dialog.close() }, 'Cancel'),
      ),
    ),
  );
}

function archivedCard(ctx, state) {
  if (!state.archived.length) return null;
  const names = new Map(CATALOG.map((i) => [i.id, i.name]));

  return h(
    'section',
    { class: 'card' },
    h(
      'div',
      { class: 'card__head' },
      h('h3', {}, 'Removed from the catalog'),
      h('span', { class: 'spacer' }),
      h(
        'button',
        {
          class: 'btn btn--sm btn--ghost',
          onClick: () => {
            store.restoreArchived();
            toast('Removed items restored');
            ctx.rerender();
          },
        },
        'Restore all',
      ),
    ),
    h(
      'div',
      { class: 'card__body' },
      h(
        'p',
        { class: 'dept-note' },
        state.archived.map((id) => names.get(id) ?? id).join(' · '),
      ),
    ),
  );
}

// ── App icon badge (spec 21) ─────────────────────────────────────────────

const BADGE_LINES = {
  on: 'On. The icon shows how many things are left on the list.',
  off: 'The iPhone asks once before an app can badge its icon. Cartload never sends notifications.',
  blocked: 'Notifications are off for Cartload, so the icon stays plain. Turn them on in the iPhone\'s Settings, under Notifications, then Cartload.',
  install: 'Add Cartload to your Home Screen first: in Safari, tap Share, then Add to Home Screen.',
  none: 'This phone doesn\'t show counts on web app icons.',
};

function badgeCard(ctx) {
  const state = currentBadgeState();
  return h(
    'section',
    { class: 'card' },
    h(
      'div',
      { class: 'card__body' },
      h('p', { style: { margin: 0 } }, 'Shows how many things are left on Cartload\'s icon, like Mail\'s unread count.'),
      h('p', { style: { margin: '0.6rem 0 0', color: 'var(--ink-2)', fontSize: '0.9rem' } }, BADGE_LINES[state]),
      state === 'off'
        ? h(
            'button',
            {
              class: 'btn btn--primary',
              type: 'button',
              style: { marginTop: '0.9rem' },
              onClick: async () => {
                await askForBadge();
                ctx.rerender();
              },
            },
            'Turn On',
          )
        : null,
    ),
  );
}

function aboutCard() {
  return h(
    'section',
    { class: 'card' },
    h('div', { class: 'card__head' }, h('h3', {}, 'Where the data comes from')),
    h(
      'div',
      { class: 'card__body' },
      h(
        'dl',
        { style: { margin: 0 } },
        about(
          'Your catalog',
          'From the Notes list, with your edits on top.',
        ),
        about(
          'Publix BOGOs',
          'Checked daily. If the ad is missing, Cartload tries again when you open it, or tap Refresh the Ad in Deals.',
        ),
        about(
          'Aisle layout',
          'A typical layout for each store, not checked against the real one. Edit it in Stores.',
        ),
        about(
          'Trends',
          'Counted from the trips you finish. Nothing is estimated.',
        ),
        about(
          'Claude',
          'Off without a key. Only item names are ever sent.',
        ),
        about(
          'The shared list',
          'Encrypted on the phone. Only the invite link opens it.',
        ),
      ),
    ),
  );
}

function about(term, description) {
  return h(
    'div',
    { style: { marginBottom: '0.85rem' } },
    h('dt', { style: { fontWeight: '700', fontSize: '0.9rem' } }, term),
    h('dd', { style: { margin: '0.15rem 0 0', color: 'var(--ink-2)', fontSize: '0.9rem' } }, description),
  );
}
