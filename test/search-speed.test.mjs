import test from 'node:test';
import assert from 'node:assert/strict';
import { normalize, matchScore } from '../assets/js/util.js';

test('spec 15: remembered names normalize the same as before', () => {
  for (let k = 0; k < 2; k++) {
    assert.equal(normalize('  Crème Fraîche!  '), 'creme fraiche');
    assert.equal(normalize('Grape   tomatoes'), 'grape tomatoes');
  }
  assert.equal(matchScore('Grape tomatoes', 'grptom') > 0, true);
  assert.equal(matchScore('Milk', 'milk'), 100);
});

test('spec 15: searching a big catalog stays cheap', () => {
  const items = Array.from({ length: 2000 }, (_, i) => `Item ${i} grape tomatoes`);
  items.forEach((name) => matchScore(name, 'g'));
  const start = performance.now();
  for (const q of ['g', 'gr', 'gra', 'grap', 'grape']) items.filter((name) => matchScore(name, q) > 0);
  assert.ok(performance.now() - start < 500, 'five keystrokes over 2000 items took too long');
});
