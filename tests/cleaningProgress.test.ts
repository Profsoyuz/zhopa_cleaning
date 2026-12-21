import test from 'node:test';
import assert from 'node:assert/strict';
import { ПОРОГ_ЗАВЕРШЕНИЯ, нормализоватьПрогресс, оценитьЧистотуМаски, рассчитатьПрогрессОчистки } from '../src/game/cleaningProgress.ts';

test('progress scales smoothly up to the completion threshold', () => {
  assert.equal(ПОРОГ_ЗАВЕРШЕНИЯ, 75);
  assert.equal(нормализоватьПрогресс(0), 0);
  assert.equal(нормализоватьПрогресс(37.5), 50);
  assert.equal(нормализоватьПрогресс(74.9), 99);
  assert.equal(нормализоватьПрогресс(75), 100);
  assert.equal(нормализоватьПрогресс(100), 100);
  assert.equal(нормализоватьПрогресс(-2), 0);
  assert.equal(нормализоватьПрогресс(45, 90), 50);
  assert.equal(нормализоватьПрогресс(90, 90), 100);
});

test('partial mask strokes receive progressive credit', () => {
  assert.equal(оценитьЧистотуМаски(0), 0);
  assert.ok(оценитьЧистотуМаски(100) > 0);
  assert.ok(оценитьЧистотуМаски(130) > оценитьЧистотуМаски(100));
  assert.equal(оценитьЧистотуМаски(255), 1);
  assert.equal(оценитьЧистотуМаски(-1), 0);
  assert.equal(оценитьЧистотуМаски(300), 1);
  for (let value = 1; value <= 255; value++) {
    assert.ok(оценитьЧистотуМаски(value) >= оценитьЧистотуМаски(value - 1));
  }
});

test('fractional probe scores count and completion occurs at threshold', () => {
  assert.equal(рассчитатьПрогрессОчистки(0, 1200), 0);
  assert.equal(рассчитатьПрогрессОчистки(450, 1200), 50);
  assert.equal(рассчитатьПрогрессОчистки(899, 1200), 99);
  assert.equal(рассчитатьПрогрессОчистки(900, 1200), 100);
  assert.equal(рассчитатьПрогрессОчистки(1200, 1200), 100);
  assert.equal(рассчитатьПрогрессОчистки(5, 0), 0);
});

test('a 66 percent model threshold reaches completion earlier without changing the default', () => {
  assert.equal(рассчитатьПрогрессОчистки(659, 1000, 66), 99);
  assert.equal(рассчитатьПрогрессОчистки(660, 1000, 66), 100);
  assert.equal(рассчитатьПрогрессОчистки(660, 1000), 88);
});


test('cattroller completes at 64% on the existing display scale', () => {
  // The display scale stays at 66, so earlier percentages do not shift.
  assert.equal(нормализоватьПрогресс(41.58, 66, 64), 63);
  assert.equal(нормализоватьПрогресс(42.24, 66, 64), 100);
  assert.equal(нормализоватьПрогресс(45.54, 66, 64), 100);
  assert.equal(нормализоватьПрогресс(45.54, 66), 69);
});

test('camera displays raw progress and completes exactly at 85%', () => {
  assert.equal(нормализоватьПрогресс(0, 85, 100, true), 0);
  assert.equal(нормализоватьПрогресс(43, 85, 100, true), 43);
  assert.equal(нормализоватьПрогресс(75, 85, 100, true), 75);
  assert.equal(нормализоватьПрогресс(84.9, 85, 100, true), 84);
  assert.equal(нормализоватьПрогресс(85, 85, 100, true), 100);
  assert.equal(рассчитатьПрогрессОчистки(1020, 1200, 85, 100, true), 100);
  assert.equal(рассчитатьПрогрессОчистки(900, 1200, 85, 100, true), 75);
});
