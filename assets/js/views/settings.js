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

/**
 * Settings (spec 07): a sheet with an inset list, each row opening its own
 * page (`#/settings?p=…`), so Back and Android's back step out one page.
 */
const PAGES = [
  { id: 'household', title: 'Household', value: () => pluralize(store.people().length, 'person', 'people'), draw: (ctx) => householdCard(ctx) },
  { id: 'shared', title: 'Shared List', value: () => sharedValue(), draw: (ctx) => sharingCard(ctx) },
  { id: 'route', title: 'Store Route', value: () => 'Walmart Neighborhood', draw: (ctx) => aisleEditor(ctx, store.departments()) },
  { id: 'words', title: 'Receipt Words', value: () => String(Object.keys(store.getState().aliases).length), draw: (ctx) => receiptWords(ctx) },
  { id: 'assistant', title: 'Assistant', value: () => (ai.hasKey() ? 'On' : 'Off'), draw: (ctx, state) => assistCard(ctx, state) },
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
      PAGES.map((p) => {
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
  if (s.live) return { ok: 'Live', syncing: 'Connecting', offline: 'Offline', error: 'Needs a look' }[s.state] ?? 'On';
  return { ok: 'On', syncing: 'Syncing', locked: 'Locked', readonly: 'Read only', error: 'Needs a look' }[s.state] ?? 'On';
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
        ? 'Name the placeholders. Items like bagels, snacks and cereal are tagged per person, and the tags follow the names.'
        : 'Items can be for one person. The List can sort by person, and the item sheet shows who it’s for.',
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
    h('p', { class: 'page-note' }, 'What receipt wording has been taught to mean. Forget one and the next receipt asks again.'),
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
 * Set up per phone on purpose. Unlike the GitHub token, this one is billable,
 * so it is deliberately kept out of the shared vault and out of backups: it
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
        'That does not look like an Anthropic key. They start with sk-ant-. (A GitHub token goes in the Shared list card above.)';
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
        'Three jobs, all of them things arithmetic cannot do: reading receipt abbreviations like “GV SHRD MOZZ”, guessing the aisle for an item the catalog has never seen, and writing the short read on the Trends tab. Every number the app shows is still calculated by the app: Claude is never asked to count, because it would be worse at it.',
      ),
      configured
        ? h(
            'div',
            { class: 'notice' },
            h('strong', {}, 'A key is saved in this browser'),
            'It is stored on its own, outside the app data, so it is never written to the shared list and never included in an exported backup. Every other phone in the house needs its own.',
          )
        : h(
            'div',
            { class: 'notice' },
            h('strong', {}, 'Optional, and off until you add a key'),
            'Without one the app works exactly as it does now: the fuzzy matcher still matches receipts, new items still default to a department, and the Trends numbers are unchanged. Get a key from console.anthropic.com. It is billed to your account, not through this app.',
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
          `Sends the lines the app could not match, plus your catalog names, to ${ai.MODELS.match}. Prices, totals and the receipt file stay on this device.`,
        ),
        toggleRow(
          ctx,
          'aiDept',
          state.prefs.aiDept !== false,
          'Suggest the aisle for new items',
          `Sends just the item name to ${ai.MODELS.department} and preselects a department. You can always change it.`,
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
            ? `${pluralize(used.calls, 'request')} since ${used.since ?? 'setup'} · ${used.inputTokens.toLocaleString()} in, ${used.outputTokens.toLocaleString()} out · roughly ${formatMoney(spent)} at list prices. That is this app's own tally and an estimate. Your console has the real figure.`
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
      h('h3', {}, 'Shopping route'),
      h('span', { class: 'spacer' }),
      h(
        'button',
        {
          class: 'btn btn--sm btn--ghost',
          onClick: async () => {
            const yes = await confirmSheet({
              title: 'Reset the route?',
              message: 'Every aisle name and number goes back to the default layout.',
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
        'The order below is the order the list is grouped in while you shop. Walmart publishes no per-store aisle data, so this starts from a typical Neighborhood Market layout. Walk your store once and correct the aisle numbers here.',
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
          ? `${pluralize(itemCount, 'catalog item')}, ${pluralize(Object.keys(state.list).length, 'item')} on the list and ${pluralize(tripCount, 'recorded trip')} are kept on this phone and, encrypted, in the shared list. Export now and then as a backup.`
          : `${pluralize(itemCount, 'catalog item')}, ${pluralize(Object.keys(state.list).length, 'item')} on the list and ${pluralize(tripCount, 'recorded trip')} are stored in this browser's local storage. Nothing is uploaded anywhere. To use the same history on another phone, export here and import there. And export now and then as a backup.`,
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
          'Transcribed from the Notes list. Every edit you make is layered on top, so site updates never overwrite your changes.',
        ),
        about(
          'Publix BOGOs',
          'A scheduled GitHub Action fetches the weekly ad and commits it to data/bogos.json; the page reads that file. Publix blocks cross-origin browser requests, so it cannot be fetched live from the page. If the fetch fails the page says so and you can enter deals by hand.',
        ),
        about(
          'Aisle layout',
          'A typical Walmart Neighborhood Market department order, editable above. Walmart has no public per-store aisle API, so this is a sensible default rather than live store data.',
        ),
        about(
          'Trends',
          'Computed entirely from the trips you finish in the app. No trips, no numbers. Nothing here is estimated or filled in for you.',
        ),
        about(
          'Claude',
          'Off unless a key is added above, and even then only three things: reading receipt abbreviations, guessing an aisle for an unfamiliar item, and writing the short read on Trends. It is never asked to calculate anything. Every figure in the app comes from the trips you recorded. Receipt files, photos, prices and totals never leave this device; only item names and your catalog names are sent.',
        ),
        about(
          'The shared list',
          'One encrypted file in this repo, locked with a 256-bit key the app generates. Encryption and decryption happen in your browser; the key travels only in the fragment of the invite link, which browsers never send to a server. Nobody without the link can read the file, and nobody can guess their way in.',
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
