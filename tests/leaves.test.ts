import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {
  CAMERA_LEAF_SPOTS,
  LEAF_FADE_DURATION,
  обновитьПружинуЛиста,
  проверитьОчисткуПодЛистом,
  шагПолётаЛиста,
} from '../src/game/leaves.ts';
import {
  загрузитьМаски,
  сохранитьЛистьяМодели,
  восстановитьЛистьяМодели,
  сброситьМаскиМодели,
} from '../src/game/cleaningStore.ts';

test('leaf spots are unique, stay above underside mud, react to brush spring, and fade with physics', () => {
  assert.equal(CAMERA_LEAF_SPOTS.length, 5);
  assert.equal(new Set(CAMERA_LEAF_SPOTS.map((s) => s.id)).size, 5);
  assert.ok(CAMERA_LEAF_SPOTS.every((s) => s.rayDir[1] <= 0));

  assert.equal(проверитьОчисткуПодЛистом(() => 40, 0.5, 0.5), false);
  assert.equal(проверитьОчисткуПодЛистом(() => 180, 0.5, 0.5), true);

  let flutter = 0.8;
  let vel = 1.5;
  for (let i = 0; i < 60; i++) {
    const spring = обновитьПружинуЛиста(flutter, vel, 0.016);
    flutter = spring.flutter;
    vel = spring.vel;
  }
  assert.ok(Math.abs(flutter) < 0.05);

  const pos = { x: 0, y: 0.2, z: 0 };
  const velFly = { x: 0.35, y: 0, z: 0.1 };
  const rot = { x: 0, y: 0, z: 0 };
  const rotVel = { x: 2, y: 1, z: -1 };
  let fadeLeft = LEAF_FADE_DURATION;
  let step = шагПолётаЛиста(pos, velFly, rot, rotVel, fadeLeft, false, true, 0, 0.5, 0.016);
  assert.equal(step.done, false);
  assert.equal(step.opacity, 1);

  for (let i = 0; i < 95; i++) {
    fadeLeft = step.fadeLeft;
    step = шагПолётаЛиста(pos, velFly, rot, rotVel, fadeLeft, false, true, i * 0.016, 0.5, 0.016);
  }
  assert.equal(step.opacity, 1, 'stays opaque and slows naturally with wet friction on camera');
  assert.equal(step.resting, true);
  assert.equal(step.done, false);

  velFly.x = 0.4;
  velFly.y = 0.1;
  for (let i = 0; i < 65 && !step.done; i++) {
    fadeLeft = step.fadeLeft;
    step = шагПолётаЛиста(pos, velFly, rot, rotVel, fadeLeft, true, false, i * 0.016, 0.5, 0.016);
  }
  assert.equal(step.done, true);
  assert.equal(step.opacity, 0);
  assert.ok(pos.y < 0.2);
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
