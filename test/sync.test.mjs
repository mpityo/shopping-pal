// Run: npm test
// Spec 11: the GitHub file is gone. A phone set up for it keeps its list key,
// joins live sync, and drops its GitHub token.
import test from 'node:test';
import assert from 'node:assert/strict';

const KEY = 'A'.repeat(42) + 'E'; // 43 URL-safe characters, 32 bytes

// A phone that was set up for the GitHub file, with a token saved.
const mem = new Map([
  [
    'shopping-pal.sync',
    JSON.stringify({
      enabled: true,
      owner: 'someone',
      repo: 'shopping-pal',
      branch: 'main',
      path: 'data/vault.json',
      remember: true,
      key: KEY,
      token: 'github_pat_example',
      tokenInVault: true,
      lastSync: '2026-12-01T00:00:00.000Z',
      dirty: true,
      mode: 'github',
    }),
  ],
]);
globalThis.localStorage = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: (k) => mem.delete(k),
};
globalThis.location = { origin: 'https://example.github.io', pathname: '/shopping-pal/' };

const sync = await import('../assets/js/sync.js');

test('loading drops the GitHub token and repo settings and keeps the key', () => {
  const saved = JSON.parse(mem.get('shopping-pal.sync'));
  assert.deepEqual(saved, { enabled: true, remember: true, key: KEY, mode: 'live' });
  assert.ok(!mem.get('shopping-pal.sync').includes('github_pat'));
});

test('an old GitHub phone counts as live and keeps its invite link', () => {
  assert.equal(sync.isLive(), true);
  assert.equal(sync.needsUnlock(), false);
  assert.equal(sync.inviteLink(), `https://example.github.io/shopping-pal/#/list?k=${KEY}`);
  const cfg = sync.getConfig();
  assert.equal(cfg.hasKey, true);
  assert.equal('key' in cfg, false);
  assert.equal('token' in cfg, false);
});

test('the GitHub path is gone from the module', () => {
  for (const name of ['createVault', 'unlock', 'push', 'schedulePush', 'rotateKey', 'setDeviceToken', 'detectRepo']) {
    assert.equal(name in sync, false, name);
  }
});

test('cleanConfig keeps only what live sync uses', () => {
  assert.deepEqual(sync.cleanConfig(null), { enabled: false, remember: true, key: null, mode: 'live' });
  assert.deepEqual(sync.cleanConfig({ enabled: true, key: 'not a key', token: 'x' }), {
    enabled: true,
    remember: true,
    key: null,
    mode: 'live',
  });
  assert.equal(sync.cleanConfig({ enabled: true, remember: false, key: KEY }).remember, false);
});

test('Forget Device clears the setup', () => {
  sync.disconnect();
  assert.equal(sync.getStatus().state, 'off');
  assert.equal(mem.has('shopping-pal.sync'), false);
});

test('invite links and pasted keys still open a list', () => {
  assert.equal(sync.extractKey(`https://example.github.io/shopping-pal/#/list?k=${KEY}`), KEY);
  assert.equal(sync.extractKey(` ${KEY} `), KEY);
  assert.equal(sync.extractKey('hello'), null);
  assert.equal(sync.adoptKey(`#/list?k=${KEY}`), true);
  assert.equal(sync.isLive(), true);
  assert.equal(sync.adoptKey(KEY), false);
});
