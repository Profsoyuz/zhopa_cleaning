import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import * as THREE from 'three';
import {
  CAMERA_MUSHROOM_SPOTS,
  вычислитьНатяжениеГриба,
  обновитьПружинуГриба,
  найтиТочкуНаПоверхности,
  порогОтрываГриба,
} from '../src/game/mushrooms.ts';
import {
  загрузитьМаски,
  сохранитьГрибыМодели,
  восстановитьГрибыМодели,
  сброситьМаскиМодели,
} from '../src/game/cleaningStore.ts';

test('mushroom pull math stretches smoothly, pops at threshold, and springs back on release', () => {
  const zero = вычислитьНатяжениеГриба(0);
  assert.deepEqual(zero, { progress: 0, stretch: 0, bendRad: 0, popped: false });

  const mid = вычислитьНатяжениеГриба(17, 34);
  assert.equal(mid.popped, false);
  assert.ok(mid.stretch > 0.1 && mid.stretch < 0.45);
  assert.ok(mid.bendRad > 0.1 && mid.bendRad < 0.54);

  const pop = вычислитьНатяжениеГриба(34, 34);
  assert.equal(pop.popped, true);
  assert.equal(pop.progress, 1);

  let pull = 0.7;
  let vel = 0;
  for (let i = 0; i < 60; i++) {
    const step = обновитьПружинуГриба(pull, vel, 0.016, 0.44);
    pull = step.pull;
    vel = step.vel;
  }
  assert.ok(Math.abs(pull) < 0.05);

  const tinyThreshold = порогОтрываГриба(0.2);
  const bigThreshold = порогОтрываГриба(0.96);
  assert.ok(tinyThreshold < 34);
  assert.ok(bigThreshold > 45);
});

test('surface raycaster hits target mesh with outward normal and mushroom spots are unique', () => {
  assert.equal(CAMERA_MUSHROOM_SPOTS.length, 12);
  assert.equal(new Set(CAMERA_MUSHROOM_SPOTS.map((s) => s.id)).size, 12);
  assert.ok(CAMERA_MUSHROOM_SPOTS.every((s) => s.rayDir[1] <= 0));

  const box = new THREE.Mesh(new THREE.BoxGeometry(2, 1, 1), new THREE.MeshBasicMaterial());
  const hit = найтиТочкуНаПоверхности(box, [0, 3, 0], [0, -1, 0]);
  assert.ok(hit);
  assert.ok(Math.abs(hit.point.y - 0.5) < 1e-4);
  assert.ok(hit.normal.y > 0.99);
});

test('removed mushroom ids persist and reset cleanly per model', async () => {
  await загрузитьМаски();
  сохранитьГрибыМодели('camera', 1, ['top-body', 'lens-top']);
  await загрузитьМаски();
  assert.deepEqual([...восстановитьГрибыМодели('camera', 1)].sort(), ['lens-top', 'top-body']);
  assert.equal(восстановитьГрибыМодели('camera', 2).size, 0);

  сброситьМаскиМодели('camera');
  await загрузитьМаски();
  assert.equal(восстановитьГрибыМодели('camera', 1).size, 0);
});
