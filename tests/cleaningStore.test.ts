import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import * as THREE from 'three';
import { загрузитьМаски, сохранитьМаскуМодели, восстановитьМаску, сброситьМаскиМодели } from '../src/game/cleaningStore.ts';

function canvas(initial: number[]) {
  let data = new Uint8ClampedArray(initial);
  const context = {
    getImageData: () => ({ data }),
    createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
    putImageData: (image: { data: Uint8ClampedArray }) => { data = image.data; },
  };
  return { width: 2, height: 1, getContext: () => context, pixels: () => [...data] };
}

async function records() {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('quiet-workshop-cleaning', 1);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  const result = await new Promise<any[]>((resolve, reject) => {
    const request = db.transaction('masks').objectStore('masks').getAll();
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  db.close();
  return result;
}

test('mask writes, restores and reset are ordered and isolated by model', async () => {
  await загрузитьМаски();
  const mesh = new THREE.Mesh();
  mesh.userData.cleanMeshIndex = 0;
  mesh.userData.cleanCanvas = canvas([20, 0, 0, 255, 180, 0, 0, 255]);
  сохранитьМаскуМодели('first', 1, mesh);
  сохранитьМаскуМодели('second', 1, mesh);
  const restored = canvas(new Array(8).fill(0));
  assert.equal(восстановитьМаску('first', 1, 0, restored as unknown as HTMLCanvasElement), true);
  assert.deepEqual(restored.pixels(), [20, 20, 20, 255, 180, 180, 180, 255]);
  сброситьМаскиМодели('first');
  await загрузитьМаски(); // drains queued writes and deletes
  assert.equal(восстановитьМаску('first', 1, 0, restored as unknown as HTMLCanvasElement), false);
  assert.equal(восстановитьМаску('second', 1, 0, restored as unknown as HTMLCanvasElement), true);
  assert.equal(восстановитьМаску('second', 2, 0, restored as unknown as HTMLCanvasElement), false);
  assert.deepEqual((await records()).map((r) => r.id), ['second']);
  // Simulate a mask created before model versions were introduced.
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('quiet-workshop-cleaning', 1);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('masks', 'readwrite');
    tx.objectStore('masks').put({ id: 'legacy', meshIndex: 0, width: 2, height: 1, pixels: new Uint8Array([3, 4]) });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
  db.close();
  // A fresh module has an empty memory cache, as after a page reload.
  const fresh = await import('../src/game/cleaningStore.ts?reload');
  await fresh.загрузитьМаски();
  const reloaded = canvas(new Array(8).fill(0));
  assert.equal(fresh.восстановитьМаску('second', 1, 0, reloaded as unknown as HTMLCanvasElement), true);
  assert.deepEqual(reloaded.pixels(), [20, 20, 20, 255, 180, 180, 180, 255]);
  assert.equal(fresh.восстановитьМаску('second', 2, 0, reloaded as unknown as HTMLCanvasElement), false);
  assert.equal(fresh.восстановитьМаску('legacy', 1, 0, reloaded as unknown as HTMLCanvasElement), true);
  assert.equal(fresh.восстановитьМаску('legacy', 2, 0, reloaded as unknown as HTMLCanvasElement), false);
});
