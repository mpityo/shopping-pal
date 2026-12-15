// Run: npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const { sharePlatform, shareHint } = await import('../assets/js/receipts.js');

test('receipts (spec 14): the share line fits the phone', () => {
  const iphone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148';
  const android = 'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36';
  assert.equal(sharePlatform(iphone), 'ios');
  assert.equal(sharePlatform(android), 'android');
  assert.equal(sharePlatform('Mozilla/5.0 (Macintosh)'), 'other');
  assert.match(shareHint('ios'), /Save to Files/);
  assert.match(shareHint('android'), /share menu/);
  assert.equal(shareHint('other'), null);
  for (const line of [shareHint('ios'), shareHint('android')]) assert.ok(!line.includes('—'), 'no em dashes on screen');
});

test('receipts (spec 14): Android can share PDFs, photos and text in; nothing mentions email import', () => {
  const manifest = JSON.parse(readFileSync(new URL('../manifest.webmanifest', import.meta.url), 'utf8'));
  const [files] = manifest.share_target.params.files;
  assert.equal(manifest.share_target.method, 'POST');
  assert.deepEqual(files.accept, ['application/pdf', 'image/*', 'text/plain']);
  const importer = readFileSync(new URL('../assets/js/views/receipts.js', import.meta.url), 'utf8');
  assert.ok(!/email/i.test(importer), 'the importer offers no email way in');
});
