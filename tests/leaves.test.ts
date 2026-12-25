import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {
  CAMERA_LEAF_SPOTS,
  LEAF_FLY_DURATION,
  проверитьОчисткуПодЛистом,
  шагПолётаЛиста,
} from '../src/game/leaves.ts';
import {
  загрузитьМаски,
  сохранитьЛистьяМодели,
  восстановитьЛистьяМодели,
  сброситьМаскиМодели,
} from '../src/game/cleaningStore.ts';

test('leaf spots are unique, stay above underside mud, and unpeel when slime underneath is cleaned', () => {
  assert.equal(CAMERA_LEAF_SPOTS.length, 5);
  assert.equal(new Set(CAMERA_LEAF_SPOTS.map((s) => s.id)).size, 5);
  assert.ok(CAMERA_LEAF_SPOTS.every((s) => s.rayDir[1] <= 0));

  assert.equal(проверитьОчисткуПодЛистом(() => 40, 0.5, 0.5), false);
  assert.equal(проверитьОчисткуПодЛистом(() => 180, 0.5, 0.5), true);

  const pos = { x: 0, y: 0, z: 0 };
  const vel = { x: 0.4, y: 1.0, z: 0.1 };
  const rot = { x: 0, y: 0, z: 0 };
  const rotVel = { x: 3, y: 2, z: -2 };
  let life = LEAF_FLY_DURATION;
  let step = шагПолётаЛиста(pos, vel, rot, rotVel, life, 0.016);
  assert.equal(step.done, false);
  assert.equal(step.scaleFactor, 1);
  assert.ok(pos.y > 0);

  for (let i = 0; i < 60 && !step.done; i++) {
    life = step.life;
    step = шагПолётаЛиста(pos, vel, rot, rotVel, life, 0.016);
  }
  assert.equal(step.done, true);
  assert.equal(step.scaleFactor, 0);
});

test('removed leaf ids persist in IndexedDB independently of mushrooms and reset cleanly', async () => {
  await загрузитьМаски();
  сохранитьЛистьяМодели('camera', 1, ['leaf-center', 'leaf-handle']);
  await загрузитьМаски();
  assert.deepEqual([...восстановитьЛистьяМодели('camera', 1)].sort(), ['leaf-center', 'leaf-handle']);
  assert.equal(восстановитьЛистьяМодели('camera', 2).size, 0);

  сброситьМаскиМодели('camera');
  await загрузитьМаски();
  assert.equal(восстановитьЛистьяМодели('camera', 1).size, 0);
});
