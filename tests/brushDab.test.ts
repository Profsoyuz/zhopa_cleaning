import test from 'node:test';
import assert from 'node:assert/strict';
import { shouldApplyDab } from '../src/game/brushDab.ts';

test('cattroller detail scrubbing accepts small movements at a controlled rate', () => {
  assert.equal(shouldApplyDab(0.01, 0.18, 79, true), false);
  assert.equal(shouldApplyDab(0.01, 0.18, 80, true), true);
  assert.equal(shouldApplyDab(0.18, 0.18, 10, true), true);
});

test('other models keep distance-based brush spacing', () => {
  assert.equal(shouldApplyDab(0.01, 0.18, 1000, false), false);
  assert.equal(shouldApplyDab(0.18, 0.18, 10, false), true);
});
