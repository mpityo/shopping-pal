/**
 * Settings UI for the shared, encrypted list (live sync).
 *
 * The key is generated, never typed, so there is no passphrase field and no
 * strength meter to argue with. What replaces them is being clear about what
 * the invite link *is*: possession of it is access to the list, so it gets
 * handled like a credential: revealed on request rather than sat on screen,
 * and rotatable in one click.
 */
import { h, modal, toast } from '../util.js';
import * as sync from '../sync.js';
import * as crypto from '../crypto.js';

export function sharingCard(ctx) {
  const cfg = sync.getConfig();
  const status = sync.getStatus();

  if (!crypto.isSupported()) {
    return h(
      'section',
      { class: 'card' },
      h('div', { class: 'card__head' }, h('h3', {}, 'Shared list')),
      h(
        'div',
        { class: 'card__body' },
        h(
          'div',
          { class: 'notice notice--warn' },
          h('strong', {}, 'Encryption is not available here'),
          'Web Crypto needs a secure context. Open the site over https:// rather than as a local file.',
        ),
      ),
    );
  }

  return h(
    'section',
    { class: 'card card--accent' },
    h(
      'div',
      { class: 'card__head' },
      h('h3', {}, 'Shared list'),
      h('span', { class: 'spacer' }),
      statusBadge(status),
    ),
    h('div', { class: 'card__body' }, cfg.enabled ? connected(ctx, cfg, status) : notConnected(ctx)),
  );
}

function statusBadge(status) {
  const map = {
    off: ['badge--plain', 'Not set up'],
    locked: ['badge--due', 'Needs the link'],
    syncing: ['badge--plain', 'Syncing…'],
    ok: ['badge--person', 'In sync'],
    error: ['badge--due', 'Problem'],
    offline: ['badge--plain', 'Offline'],
  };
  if (status.live && status.state === 'ok') return h('span', { class: 'badge badge--person' }, 'Live');
  const [cls, label] = map[status.state] ?? map.off;
  return h('span', { class: `badge ${cls}` }, label);
}

// ── Not connected ────────────────────────────────────────────────────────

function notConnected(ctx) {
  return h(
    'div',
    {},
    h('p', {}, 'One live list on every phone in the house, joined by one link.'),
    h(
      'div',
      { class: 'notice' },
      h('strong', {}, 'How it is protected'),
      'Encrypted on the phone. The server can’t read it.',
    ),
    h(
      'div',
      { class: 'btn-row' },
      h(
        'button',
        {
          class: 'btn btn--primary',
          onClick: async (e) => {
            e.target.disabled = true;
            try {
              await sync.createLive();
              showLink(ctx, { title: 'Shared list created' });
              ctx.rerender();
            } catch (err) {
              alert(err.message);
              e.target.disabled = false;
            }
          },
        },
        'Create the Shared List',
      ),
      h('button', { class: 'btn btn--ghost', onClick: () => joinDialog(ctx) }, 'Open With a Link'),
    ),
  );
}

// ── Connected ────────────────────────────────────────────────────────────

function connected(ctx, cfg, status) {
  if (status.state === 'locked') {
    return h(
      'div',
      {},
      h('p', {}, 'This phone is set up for a shared list but doesn’t have its key. Open the invite link, or paste it here.'),
      h(
        'div',
        { class: 'btn-row' },
        h('button', { class: 'btn btn--primary', onClick: () => joinDialog(ctx) }, 'Paste the Invite Link'),
        h('button', { class: 'btn btn--ghost', onClick: () => disconnect(ctx) }, 'Forget on This Phone'),
      ),
    );
  }

  return h(
    'div',
    {},
    h(
      'p',
      { class: 'dept-note' },
      status.lastSync ? `Last heard from the server ${new Date(status.lastSync).toLocaleString()}` : 'Connecting…',
      status.pending ? ` · ${status.pending} change${status.pending === 1 ? '' : 's'} waiting to send` : '',
    ),
    status.state === 'error'
      ? h('div', { class: 'notice notice--warn' }, h('strong', {}, 'Sync problem'), status.message)
      : status.message && status.state !== 'ok'
        ? h('p', {}, status.message)
        : null,
    h(
      'div',
      { class: 'btn-row' },
      h('button', { class: 'btn btn--primary', onClick: () => showLink(ctx) }, 'Invite Link'),
      h(
        'button',
        {
          class: 'btn btn--ghost',
          onClick: () => {
            sync.pull();
            toast('Reconnecting');
          },
        },
        'Sync Now',
      ),
      h('button', { class: 'btn btn--danger', onClick: () => rotateDialog(ctx) }, 'Rotate Key'),
      h('button', { class: 'btn btn--danger', onClick: () => disconnect(ctx) }, 'Forget Device'),
    ),
  );
}

function disconnect(ctx) {
  if (
    !confirm(
      'Forget the shared list on this phone? Your list and history stay here as they are, and the other phones keep the shared list. You’ll need the invite link to get back in.',
    )
  ) {
    return;
  }
  sync.disconnect();
  toast('Disconnected from the shared list');
  ctx.rerender();
}

// ── Invite link ──────────────────────────────────────────────────────────

/**
 * Shows the link behind an explicit action rather than printing it into the
 * page: it is the credential, and Setup gets left open on shared screens.
 */
function showLink(ctx, { title = 'Invite link', intro = null } = {}) {
  const link = sync.inviteLink();
  if (!link) {
    toast('This device does not have the key');
    return;
  }

  const field = h('textarea', {
    readonly: true,
    rows: 3,
    value: link,
    style: { fontFamily: 'var(--mono)', fontSize: '0.78rem' },
    onFocus: (e) => e.target.select(),
  });

  const dialog = modal(
    title,
    h(
      'div',
      {},
      intro,
      h(
        'p',
        {},
        'Send this to the house. Opening it joins the list.',
      ),
      h(
        'div',
        { class: 'notice notice--warn' },
        h('strong', {}, 'This link is the key'),
        'Anyone with it can edit the list, so send it privately.',
      ),
      h('div', { class: 'field' }, field),
      h(
        'div',
        { class: 'btn-row' },
        h(
          'button',
          {
            class: 'btn btn--primary',
            type: 'button',
            onClick: async () => {
              try {
                if (navigator.share) {
                  await navigator.share({ title: 'Cartload', url: link });
                } else {
                  await navigator.clipboard.writeText(link);
                  toast('Invite link copied');
                }
              } catch {
                field.focus();
                field.select();
                toast('Copy the highlighted link');
              }
            },
          },
          navigator.share ? 'Send Link' : 'Copy Link',
        ),
        h('button', { class: 'btn btn--ghost', type: 'button', onClick: () => dialog.close() }, 'Done'),
      ),
    ),
  );
  return dialog;
}

function rotateDialog(ctx) {
  const dialog = modal(
    'Rotate the key?',
    h(
      'div',
      {},
      h(
        'p',
        {},
        'This moves the shared list to a brand new key. Every existing invite link stops working, including on your other phones, so you’ll need to send the new link to everyone again.',
      ),
      h('p', { class: 'hint' }, 'Nothing on this phone’s list is lost. It all moves with the new key.'),
      h(
        'div',
        { class: 'btn-row' },
        h(
          'button',
          {
            class: 'btn btn--danger',
            onClick: async (e) => {
              e.target.disabled = true;
              e.target.textContent = 'Rotating…';
              try {
                await sync.rotateLive();
                dialog.close();
                showLink(ctx, {
                  title: 'New invite link',
                  intro: h(
                    'div',
                    { class: 'notice' },
                    h('strong', {}, 'Key rotated'),
                    'The old links are dead. This is the replacement.',
                  ),
                });
                ctx.rerender();
              } catch (err) {
                alert(err.message);
                e.target.disabled = false;
                e.target.textContent = 'Rotate the Key';
              }
            },
          },
          'Rotate the Key',
        ),
        h('button', { class: 'btn btn--ghost', onClick: () => dialog.close() }, 'Cancel'),
      ),
    ),
  );
}

// ── Join ─────────────────────────────────────────────────────────────────

function joinDialog(ctx) {
  const linkInput = h('textarea', {
    id: 'join-link',
    rows: 3,
    required: true,
    placeholder: 'Paste the invite link',
    style: { fontFamily: 'var(--mono)', fontSize: '0.78rem' },
  });
  const error = h('p', { class: 'hint', style: { color: 'var(--alert)' } });
  const submit = h('button', { class: 'btn btn--primary', type: 'submit' }, 'Open Shared List');
  const dialog = modal(
    'Open the shared list',
    h(
      'form',
      {
        onSubmit: async (e) => {
          e.preventDefault();
          error.textContent = '';
          const key = sync.extractKey(linkInput.value);
          if (!key) {
            error.textContent = 'That does not look like an invite link or a list key.';
            return;
          }
          submit.disabled = true;
          sync.adoptKey(key);
          const ok = await sync.startLive();
          if (!ok) {
            error.textContent = sync.getStatus().message || 'Could not open the shared list.';
            submit.disabled = false;
            return;
          }
          dialog.close();
          toast('Shared list opened');
          ctx.rerender();
        },
      },
      h(
        'p',
        { class: 'hint' },
        'Paste the invite link if it won’t open by itself.',
      ),
      h('div', { class: 'field' }, h('label', { for: 'join-link' }, 'Invite link or key'), linkInput),
      error,
      h(
        'div',
        { class: 'btn-row' },
        submit,
        h('button', { class: 'btn btn--ghost', type: 'button', onClick: () => dialog.close() }, 'Cancel'),
      ),
    ),
  );
}
