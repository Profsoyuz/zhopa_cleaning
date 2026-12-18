import test from 'node:test';
import assert from 'node:assert/strict';
import { нормализоватьПрогресс, рассчитатьПрогрессОчистки } from '../src/game/cleaningProgress.ts';

test('нормализоватьПрогресс keeps 0..89 as-is and snaps >= threshold to 100', () => {
  assert.equal(нормализоватьПрогресс(0, 90), 0);
  assert.equal(нормализоватьПрогресс(89, 90), 89);
  assert.equal(нормализоватьПрогресс(90, 90), 100);
  assert.equal(нормализоватьПрогресс(96, 90), 100);
});

test('рассчитатьПрогрессОчистки converts probe counts to 0..89 or 100 once threshold is reached', () => {
  assert.equal(рассчитатьПрогрессОчистки(0, 100, 90), 0);
  assert.equal(рассчитатьПрогрессОчистки(89, 100, 90), 89);
  assert.equal(рассчитатьПрогрессОчистки(90, 100, 90), 100);
  assert.equal(рассчитатьПрогрессОчистки(100, 100, 90), 100);
  assert.equal(рассчитатьПрогрессОчистки(5, 0, 90), 0);
});
