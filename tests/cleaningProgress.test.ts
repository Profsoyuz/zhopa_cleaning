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


test('cattroller completes when its previously displayed progress reaches 66 percent', () => {
  // With 66 as the display scale, 42.9 raw coverage displays 65%.
  assert.equal(нормализоватьПрогресс(42.9, 66, 66), 65);
  assert.equal(нормализоватьПрогресс(43.56, 66, 66), 100);
  // A saved game that previously displayed 69% now completes on reload.
  assert.equal(нормализоватьПрогресс(45.54, 66, 66), 100);
  assert.equal(нормализоватьПрогресс(45.54, 66), 69);
});
