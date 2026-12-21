import test from 'node:test';
import assert from 'node:assert/strict';
import { createStrokeCheckpoint } from '../src/game/strokeCheckpoint.ts';

test('checkpoints save changed meshes once and can save later changes', () => {
  const saved: string[] = [];
  const checkpoint = createStrokeCheckpoint<string>((mesh) => saved.push(mesh));
  checkpoint.mark('front');
  checkpoint.mark('front');
  checkpoint.mark('back');
  checkpoint.flush();
  checkpoint.flush();
  assert.deepEqual(saved, ['front', 'back']);
  checkpoint.mark('front');
  checkpoint.flush();
  assert.deepEqual(saved, ['front', 'back', 'front']);
  checkpoint.mark('back');
  checkpoint.clear();
  checkpoint.flush();
  assert.deepEqual(saved, ['front', 'back', 'front']);
});
