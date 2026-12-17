import * as THREE from 'three';

/** Временное хранилище масок очистки между переключениями предметов. */
type СохранённаяМаска = { width: number; height: number; pixels: Uint8Array };

const маскиПоМоделям = new Map<string, Map<number, СохранённаяМаска>>();

export function сохранитьМаскуМодели(id: string, object: THREE.Object3D) {
  if (!(object instanceof THREE.Mesh)) return;
  const canvas = object.userData.cleanCanvas as HTMLCanvasElement | undefined;
  const meshIndex = object.userData.cleanMeshIndex as number | undefined;
  if (!canvas || meshIndex === undefined) return;
  const rgba = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
  const pixels = new Uint8Array(canvas.width * canvas.height);
  for (let i = 0; i < pixels.length; i++) pixels[i] = rgba[i * 4];
  let маски = маскиПоМоделям.get(id);
  if (!маски) { маски = new Map(); маскиПоМоделям.set(id, маски); }
  маски.set(meshIndex, { width: canvas.width, height: canvas.height, pixels });
}

export function восстановитьМаску(id: string, meshIndex: number, canvas: HTMLCanvasElement) {
  const saved = маскиПоМоделям.get(id)?.get(meshIndex);
  if (!saved || saved.width !== canvas.width || saved.height !== canvas.height) return false;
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

export function сброситьМаскиМодели(id: string) {
  маскиПоМоделям.delete(id);
}
