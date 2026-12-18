import test from 'node:test';
import assert from 'node:assert/strict';
import {
  экранВМирСлота,
  целевойМасштабСлота,
  интерполироватьПерелёт,
  вычислитьДистанциюСлота,
  вычислитьМасштабСлота,
  шагСглаживанияНаведения,
  type ТрансформацияСлота,
} from '../src/game/dockLayout.ts';

test('экранВМирСлота maps slot center along ray at requested distance and handles invalid canvas', () => {
  const zeroCanvas = экранВМирСлота(
    { left: 10, top: 10, width: 60, height: 60 },
    { left: 0, top: 0, width: 0, height: 0 },
    { x: 0, y: 0, z: 4.6 },
    () => ({ x: 0, y: 0, z: 0 }),
  );
  assert.deepEqual(zeroCanvas, { x: 0, y: 0, z: 0 });

  let capturedNdc = { x: 0, y: 0 };
  const world = экранВМирСлота(
    { left: 0, top: 0, width: 200, height: 200 },
    { left: 0, top: 0, width: 1000, height: 1000 },
    { x: 0, y: 0, z: 5 },
    (ndcX, ndcY) => {
      capturedNdc = { x: ndcX, y: ndcY };
      return { x: ndcX, y: ndcY, z: 4 };
    },
    3.5,
  );

  assert.ok(Math.abs(capturedNdc.x - (-0.8)) < 1e-6);
  assert.ok(Math.abs(capturedNdc.y - 0.8) < 1e-6);
  const dist = Math.hypot(world.x - 0, world.y - 0, world.z - 5);
  assert.ok(Math.abs(dist - 3.5) < 1e-5);
});

test('целевойМасштабСлота returns larger scale on hover', () => {
  const idle = целевойМасштабСлота(false);
  const hovered = целевойМасштабСлота(true);
  assert.equal(idle, 0.04);
  assert.equal(hovered, 0.053);
  assert.ok(hovered > idle);
});

test('интерполироватьПерелёт clamps t and adds smooth arc lift mid-flight', () => {
  const from: ТрансформацияСлота = {
    position: { x: -2, y: 0.5, z: 1 },
    scale: 0.155,
    rotationX: 0.2,
    rotationY: 0.5,
  };
  const to: ТрансформацияСлота = {
    position: { x: 0, y: 0, z: 0 },
    scale: 1,
    rotationX: 0,
    rotationY: 0,
  };

  assert.deepEqual(интерполироватьПерелёт(from, to, -0.5, 0.35), from);
  assert.deepEqual(интерполироватьПерелёт(from, to, 1.5, 0.35), to);

  const mid = интерполироватьПерелёт(from, to, 0.5, 0.35);
  assert.ok(mid.scale > from.scale && mid.scale < to.scale);
  assert.ok(mid.position.z > (from.position.z + to.position.z) * 0.5 * 0.1);
});

test('вычислитьДистанциюСлота stays safely in front of center minDistance', () => {
  assert.ok(вычислитьДистанциюСлота(2.6) < 2.6);
  assert.ok(вычислитьДистанциюСлота(2.6) >= 1.35);
  assert.ok(вычислитьДистанциюСлота(4.6) <= 2.15);
});

test('вычислитьМасштабСлота fits slot height and enlarges on hover', () => {
  const camScale = вычислитьМасштабСлота({
    slotHeightPx: 68,
    canvasHeightPx: 900,
    fovDeg: 38,
    distanceFromCamera: 2.15,
    modelScale: 1,
    hoverMix: 0,
  });
  const catScale = вычислитьМасштабСлота({
    slotHeightPx: 68,
    canvasHeightPx: 900,
    fovDeg: 38,
    distanceFromCamera: 2.15,
    modelScale: 1.2,
    hoverMix: 0,
  });
  const hovered = вычислитьМасштабСлота({
    slotHeightPx: 68,
    canvasHeightPx: 900,
    fovDeg: 38,
    distanceFromCamera: 2.15,
    modelScale: 1,
    hoverMix: 1,
  });
  assert.ok(camScale > 0.02 && camScale < 0.08);
  assert.ok(Math.abs(catScale * 1.2 - camScale) < 1e-6);
  assert.ok(hovered > camScale);
});

test('шагСглаживанияНаведения clamps large idle delta so hover eases instead of snapping', () => {
  const afterIdle = шагСглаживанияНаведения(0, 1, 12.5, 15);
  assert.ok(afterIdle > 0.3 && afterIdle < 0.7);
  const settled = шагСглаживанияНаведения(0.999, 1, 0.016, 15);
  assert.equal(settled, 1);
});
