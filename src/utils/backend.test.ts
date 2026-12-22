import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldSubmitBestScore } from './backend.ts';

test('submits when there is no previous best', () => {
  const current = { name: 'آرین محمدی', className: 'هفت د', score: 20 };
  assert.equal(shouldSubmitBestScore(current, null), true);
});

test('submits only a strictly higher score for the same student', () => {
  const current = { name: 'آرین محمدی', className: 'هفت د', score: 20 };
  const best = { name: 'آرین محمدی', className: 'هفت د', score: 17.9, submittedAt: '' };
  assert.equal(shouldSubmitBestScore({ ...current, score: 20 }, best), true);
  assert.equal(shouldSubmitBestScore({ ...current, score: 17.9 }, best), false);
  assert.equal(shouldSubmitBestScore({ ...current, score: 17.5 }, best), false);
});

test('submits for another class even with the same score', () => {
  const best = { name: 'آرین محمدی', className: 'هفت د', score: 20, submittedAt: '' };
  assert.equal(
    shouldSubmitBestScore({ name: 'آرین محمدی', className: 'هفته ششم', score: 20 }, best),
    true
  );
});

test('trims surrounding whitespace when comparing the player', () => {
  const best = { name: 'آرین محمدی', className: 'هفت د', score: 20, submittedAt: '' };
  assert.equal(
    shouldSubmitBestScore({ name: '  آرین محمدی ', className: ' هفت د ', score: 20 }, best),
    false
  );
});