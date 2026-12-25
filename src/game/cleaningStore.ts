import * as THREE from 'three';

/** Masks remain available in memory if browser storage is unavailable. */
type СохранённаяМаска = { id: string; meshIndex: number; version?: number; width: number; height: number; pixels: Uint8Array };
const маскиПоМоделям = new Map<string, Map<number, СохранённаяМаска>>();
let dbPromise: Promise<IDBDatabase> | undefined;
let initialLoad: Promise<void> | undefined;
let pending: Promise<void> = Promise.resolve();
let storageFailed = false;

function reportFailure() {
  storageFailed = true;
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('cleaning-storage-error'));
}
export function естьОшибкаХранения() { return storageFailed; }

function database(): Promise<IDBDatabase> {
  if (!dbPromise) dbPromise = new Promise((resolve, reject) => {
    const request = indexedDB.open('quiet-workshop-cleaning', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('masks', { keyPath: ['id', 'meshIndex'] });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('Storage blocked'));
  });
  return dbPromise;
}

/** Load once before preparing any model; wait for pending writes on scene reload. */
export async function загрузитьМаски() {
  if (!initialLoad) initialLoad = (async () => {
    try {
      const db = await database();
      const records = await new Promise<СохранённаяМаска[]>((resolve, reject) => {
        const request = db.transaction('masks', 'readonly').objectStore('masks').getAll();
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      for (const record of records) {
        if (!record || typeof record.id !== 'string' || !Number.isInteger(record.meshIndex) ||
            !Number.isInteger(record.width) || !Number.isInteger(record.height) ||
            !(record.pixels instanceof Uint8Array) || record.pixels.length !== record.width * record.height) continue;
        let masks = маскиПоМоделям.get(record.id);
        if (!masks) { masks = new Map(); маскиПоМоделям.set(record.id, masks); }
        masks.set(record.meshIndex, record);
      }
    } catch { reportFailure(); }
  })();
  await initialLoad;
  await pending;
}

function enqueue(operation: (store: IDBObjectStore) => void) {
  pending = pending.then(async () => {
    try {
      const db = await database();
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction('masks', 'readwrite');
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error);
        operation(tx.objectStore('masks'));
      });
    } catch { reportFailure(); }
  });
}

export function сохранитьМаскуМодели(id: string, version: number, object: THREE.Object3D) {
  if (!(object instanceof THREE.Mesh)) return;
  const canvas = object.userData.cleanCanvas as HTMLCanvasElement | undefined;
  const meshIndex = object.userData.cleanMeshIndex as number | undefined;
  const context = canvas?.getContext('2d');
  if (!canvas || meshIndex === undefined || !context) return;
  const rgba = context.getImageData(0, 0, canvas.width, canvas.height).data;
  const pixels = new Uint8Array(canvas.width * canvas.height);
  for (let i = 0; i < pixels.length; i++) pixels[i] = rgba[i * 4];
  const saved = { id, meshIndex, version, width: canvas.width, height: canvas.height, pixels };
  let masks = маскиПоМоделям.get(id);
  if (!masks) { masks = new Map(); маскиПоМоделям.set(id, masks); }
  masks.set(meshIndex, saved);
  enqueue((store) => { store.put(saved); });
}

export function восстановитьМаску(id: string, version: number, meshIndex: number, canvas: HTMLCanvasElement) {
  const saved = маскиПоМоделям.get(id)?.get(meshIndex);
  if (!saved || (saved.version ?? 1) !== version || saved.width !== canvas.width || saved.height !== canvas.height) return false;
  const context = canvas.getContext('2d');
  if (!context) return false;
  const image = context.createImageData(canvas.width, canvas.height);
  for (let i = 0; i < saved.pixels.length; i++) {
    const value = saved.pixels[i];
    const offset = i * 4;
    image.data[offset] = image.data[offset + 1] = image.data[offset + 2] = value;
    image.data[offset + 3] = 255;
  }
  context.putImageData(image, 0, 0);
  return true;
}

const MUSHROOM_RECORD_INDEX = -1;
const LEAF_RECORD_INDEX = -2;

function saveIdRecord(id: string, recordIndex: number, version: number, removedIds: Iterable<string>) {
  const bytes = new TextEncoder().encode(JSON.stringify([...removedIds]));
  const saved: СохранённаяМаска = { id, meshIndex: recordIndex, version, width: 1, height: bytes.length, pixels: bytes };
  let masks = маскиПоМоделям.get(id);
  if (!masks) { masks = new Map(); маскиПоМоделям.set(id, masks); }
  masks.set(recordIndex, saved);
  enqueue((store) => { store.put(saved); });
}

function restoreIdRecord(id: string, recordIndex: number, version: number): Set<string> {
  const saved = маскиПоМоделям.get(id)?.get(recordIndex);
  if (!saved || (saved.version ?? 1) !== version || !saved.pixels.length) return new Set();
  try {
    const parsed = JSON.parse(new TextDecoder().decode(saved.pixels));
    return Array.isArray(parsed) ? new Set(parsed.filter((item): item is string => typeof item === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

export function сохранитьГрибыМодели(id: string, version: number, removedIds: Iterable<string>) {
  saveIdRecord(id, MUSHROOM_RECORD_INDEX, version, removedIds);
}

export function восстановитьГрибыМодели(id: string, version: number): Set<string> {
  return restoreIdRecord(id, MUSHROOM_RECORD_INDEX, version);
}

export function сохранитьЛистьяМодели(id: string, version: number, removedIds: Iterable<string>) {
  saveIdRecord(id, LEAF_RECORD_INDEX, version, removedIds);
}

export function восстановитьЛистьяМодели(id: string, version: number): Set<string> {
  return restoreIdRecord(id, LEAF_RECORD_INDEX, version);
}

export function сброситьМаскиМодели(id: string) {
  const masks = маскиПоМоделям.get(id);
  маскиПоМоделям.delete(id);
  if (masks) for (const index of masks.keys()) enqueue((store) => { store.delete([id, index]); });
}
