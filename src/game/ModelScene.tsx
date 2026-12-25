import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing';
import * as THREE from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { MTLLoader } from 'three/examples/jsm/loaders/MTLLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { палитры, models, ПОРОГ_ЗАВЕРШЕНИЯ, type ModelConfig, type Палитра } from './models';
import { наложитьГрязь, обновитьГрязь, обновитьМатрицуОбъекта, установитьЗавершение, type Грязь } from './dirtShader';
import { восстановитьГрибыМодели, восстановитьЛистьяМодели, восстановитьМаску, сохранитьГрибыМодели, сохранитьЛистьяМодели, сохранитьМаскуМодели, сброситьМаскиМодели, загрузитьМаски } from './cleaningStore';
import { оценитьЧистотуМаски, рассчитатьПрогрессОчистки } from './cleaningProgress';
import {
  CAMERA_MUSHROOM_SPOTS,
  вычислитьНатяжениеГриба,
  найтиТочкуНаПоверхности,
  обновитьПружинуГриба,
  порогОтрываГриба,
} from './mushrooms';
import {
  CAMERA_LEAF_SPOTS,
  LEAF_FADE_DURATION,
  обновитьПружинуЛиста,
  проверитьОчисткуПодЛистом,
  шагПолётаЛиста,
} from './leaves';
import { soundEngine, type AudioStartCue } from './soundEngine';
import { createStrokeCheckpoint } from './strokeCheckpoint';
import { shouldApplyDab } from './brushDab';
import {
  экранВМирСлота,
  целевойМасштабСлота,
  интерполироватьПерелёт,
  вычислитьДистанциюСлота,
  вычислитьМасштабСлота,
  шагСглаживанияНаведения,
  криваяПерелёта,
  type ТрансформацияСлота,
} from './dockLayout';

type Настройки = {
  модель: ModelConfig;
  грязь: Грязь;
  грязьПоМоделям: Record<string, Грязь>;
  радиус: number;
  палитра: Палитра;
  стилизация: boolean;
  эффекты: boolean;
  сброс: number;
  завершено: boolean;
  тестПрогресса?: { value: number; seq: number } | null;
  slotRefs: React.RefObject<Record<string, HTMLButtonElement | null>>;
  hoveredModelId: string | null;
  completedIds: string[];
};
type MushroomPullVisual = { startX: number; startY: number; x: number; y: number; progress: number } | null;

type Props = Настройки & {
  onProgress: (value: number) => void;
  onModelProgress: (id: string, value: number) => void;
  onLoadState: (id: string, state: 'loading' | 'ready' | 'error') => void;
  onMushroomsChange: (id: string, remaining: number, total: number) => void;
  onMushroomHover?: (hovered: boolean) => void;
  onPullVisual?: (visual: MushroomPullVisual) => void;
  retry: number;
  startCue: AudioStartCue | null;
};
type Пробник = { point: THREE.Vector3; normal: THREE.Vector3; uv: THREE.Vector2; meshIndex: number; cleanliness: number };
type Излучатель = { current: ((point: THREE.Vector3, normal: THREE.Vector3, dirt: Грязь, count?: number) => void) | null };
type ВспышкаЛинийИзлучатель = { current: ((point: THREE.Vector3, normal: THREE.Vector3, count?: number) => void) | null };
type MushroomItem = {
  id: string;
  pivot: THREE.Group;
  bendGroup: THREE.Group;
  hitMesh: THREE.Mesh;
  materials: THREE.MeshPhongMaterial[];
  localNormal: THREE.Vector3;
  baseScale: number;
  removed: boolean;
  hoverMix: number;
  pull: number;
  pullVel: number;
  bendAxisLocal: THREE.Vector3;
  phase: number;
};
type LeafItem = {
  id: string;
  pivot: THREE.Group;
  leafHolder: THREE.Group;
  meshObject: THREE.Object3D;
  materials: THREE.MeshPhongMaterial[];
  cleanUv: THREE.Vector2;
  localNormal: THREE.Vector3;
  basePos: THREE.Vector3;
  baseQuat: THREE.Quaternion;
  baseScale: number;
  baseSpin: number;
  detached: boolean;
  removed: boolean;
  flying: boolean;
  flyVel: THREE.Vector3;
  flyRotVel: THREE.Vector3;
  flyElapsed: number;
  fadeLeft: number;
  clearedBody: boolean;
  onSurface: boolean;
  flutter: number;
  flutterVel: number;
  flutterDir: THREE.Vector2;
  peelAccum: number;
  phase: number;
};
type LoadedEntry = {
  id: string;
  wrapper: THREE.Group;
  root: THREE.Object3D;
  probes: Пробник[];
  materials: THREE.Material[];
  mushrooms: MushroomItem[];
  leaves: LeafItem[];
  cleanedCount: number;
  modelScale: number;
  completionThreshold: number;
  finishAtDisplayPercent: number;
  displayRawProgress: boolean;
  flyFrom: ТрансформацияСлота | null;
  flyFromQuat: THREE.Quaternion;
  flyStart: number;
  hoverMix: number;
  wasActive: boolean;
};

const ПОРОГ_МАСКИ_ПРОБЫ = 165;
const FLY_DURATION_MS = 520;

function нарисоватьМазокМаски(mesh: THREE.Object3D, uv: THREE.Vector2, radius: number, solid = false) {
  const data = mesh.userData;
  const context = data.cleanContext as CanvasRenderingContext2D | undefined;
  const canvas = data.cleanCanvas as HTMLCanvasElement | undefined;
  if (!context || !canvas) return;
  const px = uv.x * canvas.width;
  const py = (1 - uv.y) * canvas.height;
  const brushRadius = Math.max(5, (radius / 2.25) * 0.58 * canvas.width);
  const usesAtlas = Boolean(data.cleanUsesAtlas);
  const radiusX = Math.max(2, usesAtlas ? brushRadius / 3 : brushRadius * 0.45);
  const radiusY = Math.max(2, usesAtlas ? brushRadius / 2 : brushRadius * 0.45);
  context.save();
  context.translate(px, py);
  context.scale(radiusX, radiusY);
  const gradient = context.createRadialGradient(0, 0, 0, 0, 0, 1);
  gradient.addColorStop(0, solid ? 'rgba(255,255,255,1)' : 'rgba(255,255,255,0.24)');
  gradient.addColorStop(solid ? 0.75 : 0.68, solid ? 'rgba(255,255,255,0.95)' : 'rgba(255,255,255,0.15)');
  gradient.addColorStop(1, 'rgba(255,255,255,0)');
  context.fillStyle = gradient;
  context.beginPath();
  context.arc(0, 0, 1, 0, Math.PI * 2);
  context.fill();
  context.restore();
}

function создатьUVОчистки(geometry: THREE.BufferGeometry): boolean {
  const sourceUv = geometry.getAttribute('uv');
  if (sourceUv) {
    // Используем UV-развёртку модели: она разделяет внешние и внутренние
    // поверхности по отдельным островам и совпадает с координатами текстуры.
    geometry.setAttribute('cleanUv', sourceUv.clone());
    return false;
  }
  const positions = geometry.getAttribute('position');
  if (!positions) return true;
  if (geometry.index) geometry.setIndex(null);
  geometry.computeBoundingBox();
  const box = geometry.boundingBox!;
  const size = box.getSize(new THREE.Vector3());
  const uv = new Float32Array(positions.count * 2);
  for (let i = 0; i + 2 < positions.count; i += 3) {
    const a = new THREE.Vector3().fromBufferAttribute(positions, i);
    const b = new THREE.Vector3().fromBufferAttribute(positions, i + 1);
    const c = new THREE.Vector3().fromBufferAttribute(positions, i + 2);
    const normal = b.clone().sub(a).cross(c.clone().sub(a));
    const axis = Math.abs(normal.x) >= Math.abs(normal.y) && Math.abs(normal.x) >= Math.abs(normal.z) ? 0 : Math.abs(normal.y) >= Math.abs(normal.z) ? 1 : 2;
    const positive = normal.getComponent(axis) >= 0;
    // Каждое направление нормали получает свою ячейку 3×2.
    // Если две грани разделяют ячейку, мазок на одной может очистить другую.
    const chart = axis === 0
      ? (positive ? [0, 0] : [1, 0])
      : axis === 1
        ? (positive ? [2, 0] : [0, 1])
        : (positive ? [1, 1] : [2, 1]);
    const [column, row] = chart;
    for (let corner = 0; corner < 3; corner++) {
      const point = corner === 0 ? a : corner === 1 ? b : c;
      const u = axis === 0 ? (point.z - box.min.z) / Math.max(size.z, 1e-6) : axis === 1 ? (point.x - box.min.x) / Math.max(size.x, 1e-6) : (point.x - box.min.x) / Math.max(size.x, 1e-6);
      const v = axis === 1 ? (point.z - box.min.z) / Math.max(size.z, 1e-6) : (point.y - box.min.y) / Math.max(size.y, 1e-6);
      const offset = (i + corner) * 2;
      uv[offset] = (column + 0.035 + u * 0.93) / 3;
      uv[offset + 1] = (row + 0.035 + v * 0.93) / 2;
    }
  }
  geometry.setAttribute('cleanUv', new THREE.BufferAttribute(uv, 2));
  return true;
}

function получитьUVОчистки(hit: THREE.Intersection): THREE.Vector2 | null {
  if (!hit.face || !(hit.object instanceof THREE.Mesh)) return null;
  const geometry = hit.object.geometry;
  const uv = geometry.getAttribute('cleanUv');
  const position = geometry.getAttribute('position');
  if (!uv || !position) return null;
  const face = hit.face;
  const localPoint = hit.object.worldToLocal(hit.point.clone());
  const a = new THREE.Vector3().fromBufferAttribute(position, face.a);
  const b = new THREE.Vector3().fromBufferAttribute(position, face.b);
  const c = new THREE.Vector3().fromBufferAttribute(position, face.c);
  const bary = new THREE.Vector3();
  THREE.Triangle.getBarycoord(localPoint, a, b, c, bary);
  return new THREE.Vector2().fromBufferAttribute(uv, face.a).multiplyScalar(bary.x)
    .addScaledVector(new THREE.Vector2().fromBufferAttribute(uv, face.b), bary.y)
    .addScaledVector(new THREE.Vector2().fromBufferAttribute(uv, face.c), bary.z);
}

function развернутьГраниНаружу(geometry: THREE.BufferGeometry) {
  const positions = geometry.getAttribute('position');
  if (!positions || positions.count % 3 !== 0) return;
  let signedVolume = 0;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  for (let i = 0; i < positions.count; i += 3) {
    a.fromBufferAttribute(positions, i);
    b.fromBufferAttribute(positions, i + 1);
    c.fromBufferAttribute(positions, i + 2);
    signedVolume += a.dot(b.clone().cross(c)) / 6;
  }
  if (signedVolume >= 0) return;

  for (const attribute of Object.values(geometry.attributes)) {
    for (let i = 0; i < attribute.count; i += 3) {
      for (let component = 0; component < attribute.itemSize; component++) {
        const first = attribute.getComponent(i + 1, component);
        attribute.setComponent(i + 1, component, attribute.getComponent(i + 2, component));
        attribute.setComponent(i + 2, component, first);
      }
    }
    attribute.needsUpdate = true;
  }
  const normals = geometry.getAttribute('normal');
  if (normals) for (let i = 0; i < normals.count; i++) normals.setXYZ(i, -normals.getX(i), -normals.getY(i), -normals.getZ(i));
}

function ВспышкаЛинийГриба({ emitter }: { emitter: ВспышкаЛинийИзлучатель }) {
  const { invalidate } = useThree();
  const maxLines = 72;
  const positions = useMemo(() => new Float32Array(maxLines * 6), []);
  const colors = useMemo(() => new Float32Array(maxLines * 6), []);
  const lines = useMemo(() => Array.from({ length: maxLines }, () => ({
    origin: new THREE.Vector3(),
    dir: new THREE.Vector3(),
    speed: 0,
    len: 0,
    life: 0,
    maxLife: 1,
  })), []);
  const cursor = useRef(0);
  const geometry = useMemo(() => {
    positions.fill(100000);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3).setUsage(THREE.DynamicDrawUsage));
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 100);
    return g;
  }, [positions, colors]);
  const material = useMemo(() => new THREE.LineBasicMaterial({
    vertexColors: true,
    transparent: true,
    opacity: 0.95,
    depthWrite: false,
  }), []);

  useEffect(() => {
    const up = new THREE.Vector3(0, 1, 0);
    const alt = new THREE.Vector3(1, 0, 0);
    const t1 = new THREE.Vector3();
    const t2 = new THREE.Vector3();

    emitter.current = (point, normal, count = 12) => {
      const n = normal.clone().normalize();
      const ref = Math.abs(n.dot(up)) > 0.9 ? alt : up;
      t1.crossVectors(ref, n).normalize();
      t2.crossVectors(n, t1).normalize();
      for (let j = 0; j < count; j++) {
        const index = cursor.current++ % maxLines;
        const item = lines[index];
        const angle = (j / count) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
        const lift = 0.25 + Math.random() * 0.55;
        const radial = Math.sqrt(Math.max(0.05, 1 - lift * lift));
        item.dir.copy(n).multiplyScalar(lift)
          .addScaledVector(t1, Math.cos(angle) * radial)
          .addScaledVector(t2, Math.sin(angle) * radial)
          .normalize();
        item.origin.copy(point).addScaledVector(n, 0.03).addScaledVector(item.dir, 0.03);
        item.speed = 0.9 + Math.random() * 0.6;
        item.len = 0.09 + Math.random() * 0.09;
        item.maxLife = item.life = 0.28 + Math.random() * 0.1;
      }
      invalidate();
    };
    return () => { emitter.current = null; geometry.dispose(); material.dispose(); };
  }, [emitter, geometry, material, lines, invalidate]);

  useFrame((_, delta) => {
    let active = false;
    for (let i = 0; i < maxLines; i++) {
      const item = lines[i];
      if (item.life <= 0) continue;
      item.life -= delta;
      const offset = i * 6;
      if (item.life <= 0) {
        positions.fill(100000, offset, offset + 6);
        colors.fill(0, offset, offset + 6);
        active = true;
        continue;
      }
      active = true;
      const t = 1 - item.life / item.maxLife;
      const tailDist = item.speed * item.maxLife * Math.pow(t, 0.72);
      const headDist = item.speed * item.maxLife * Math.pow(t, 0.45) + item.len * (1 - t * 0.75);
      positions[offset] = item.origin.x + item.dir.x * tailDist;
      positions[offset + 1] = item.origin.y + item.dir.y * tailDist;
      positions[offset + 2] = item.origin.z + item.dir.z * tailDist;
      positions[offset + 3] = item.origin.x + item.dir.x * headDist;
      positions[offset + 4] = item.origin.y + item.dir.y * headDist;
      positions[offset + 5] = item.origin.z + item.dir.z * headDist;

      const fade = Math.max(0, 1 - t * t);
      colors[offset] = 0.98 * fade; colors[offset + 1] = 0.93 * fade; colors[offset + 2] = 0.76 * fade;
      colors[offset + 3] = 1 * fade; colors[offset + 4] = 0.97 * fade; colors[offset + 5] = 0.84 * fade;
    }
    if (active) {
      (geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
      invalidate();
    }
  });

  return <lineSegments geometry={geometry} material={material} frustumCulled={false} />;
}

function ЧастицыГрязи({ emitter }: { emitter: Излучатель }) {
  const { invalidate } = useThree();
  const points = useRef<THREE.Points>(null);
  const capacity = 140;
  const positions = useMemo(() => new Float32Array(capacity * 3), []);
  const colors = useMemo(() => new Float32Array(capacity * 3), []);
  const particles = useMemo(() => Array.from({ length: capacity }, () => ({ velocity: new THREE.Vector3(), life: 0, maxLife: 1 })), []);
  const cursor = useRef(0);
  const geometry = useMemo(() => {
    positions.fill(100000);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3).setUsage(THREE.DynamicDrawUsage));
    g.setDrawRange(0, capacity);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 100);
    return g;
  }, [positions, colors]);
  const material = useMemo(() => {
    const canvas = document.createElement('canvas'); canvas.width = 32; canvas.height = 32;
    const ctx = canvas.getContext('2d')!;
    const gradient = ctx.createRadialGradient(16, 16, 0, 16, 16, 16);
    gradient.addColorStop(0, 'rgba(255,255,255,0.75)');
    gradient.addColorStop(0.4, 'rgba(255,255,255,0.42)');
    gradient.addColorStop(0.75, 'rgba(255,255,255,0.12)');
    gradient.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = gradient; ctx.fillRect(0, 0, 32, 32);
    const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace;
    return new THREE.PointsMaterial({ size: 0.145, sizeAttenuation: true, map, transparent: true, alphaTest: 0.01, opacity: 0.52, vertexColors: true, depthWrite: false, blending: THREE.NormalBlending });
  }, []);

  useEffect(() => {
    emitter.current = (point, normal, dirt, count = 4) => {
      for (let j = 0; j < count; j++) {
        const index = cursor.current++ % capacity;
        const particle = particles[index];
        const offset = index * 3;
        positions[offset] = point.x + normal.x * 0.03 + (Math.random() - 0.5) * 0.08;
        positions[offset + 1] = point.y + normal.y * 0.03 + (Math.random() - 0.5) * 0.08;
        positions[offset + 2] = point.z + normal.z * 0.03 + (Math.random() - 0.5) * 0.08;
        particle.velocity.copy(normal).multiplyScalar(0.12 + Math.random() * 0.18).add(new THREE.Vector3((Math.random() - 0.5) * 0.34, 0.06 + Math.random() * 0.18, (Math.random() - 0.5) * 0.34));
        particle.maxLife = particle.life = 0.45 + Math.random() * 0.45;
        const color = dirt === 'слизь' ? new THREE.Color().setHSL(0.25 + Math.random() * 0.07, 0.28, 0.52 + Math.random() * 0.16) : new THREE.Color().setHSL(0.10, 0.18, 0.76 + Math.random() * 0.12);
        colors[offset] = color.r; colors[offset + 1] = color.g; colors[offset + 2] = color.b;
      }
      (geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
      invalidate();
    };
    return () => { emitter.current = null; geometry.dispose(); material.map?.dispose(); material.dispose(); };
  }, [emitter, geometry, material, particles, positions, colors, invalidate]);

  useFrame((_, delta) => {
    let active = false;
    for (let i = 0; i < capacity; i++) {
      const particle = particles[i];
      if (particle.life <= 0) continue;
      particle.life -= delta;
      const offset = i * 3;
      if (particle.life <= 0) {
        positions[offset] = positions[offset + 1] = positions[offset + 2] = 100000;
        colors[offset] = colors[offset + 1] = colors[offset + 2] = 0;
        active = true;
        continue;
      }
      active = true;
      positions[offset] += particle.velocity.x * delta;
      positions[offset + 1] += particle.velocity.y * delta;
      positions[offset + 2] += particle.velocity.z * delta;
      particle.velocity.multiplyScalar(Math.max(0.85, 1 - delta * 1.4));
      particle.velocity.y -= delta * 0.12;
      const fade = Math.max(0, particle.life / particle.maxLife);
      colors[offset] *= fade; colors[offset + 1] *= fade; colors[offset + 2] *= fade;
    }
    if (active) {
      (geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (geometry.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
      invalidate();
    }
  });
  return <points ref={points} geometry={geometry} material={material} frustumCulled={false} />;
}

function создатьПробники(root: THREE.Object3D, modelId: string, count = 1200): Пробник[] {
  root.updateMatrixWorld(true);
  const triangles: { a: THREE.Vector3; b: THREE.Vector3; c: THREE.Vector3; uvA: THREE.Vector2; uvB: THREE.Vector2; uvC: THREE.Vector2; normal: THREE.Vector3; meshIndex: number; area: number; end: number }[] = [];
  let totalArea = 0;
  root.traverse((item) => {
    if (!(item instanceof THREE.Mesh) || !item.visible) return;
    const position = item.geometry.getAttribute('position');
    const uv = item.geometry.getAttribute('cleanUv');
    const index = item.geometry.index;
    if (!position || !uv) return;
    const meshIndex = item.userData.cleanMeshIndex as number;
    const vertex = (i: number) => new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(item.matrixWorld);
    const texcoord = (i: number) => new THREE.Vector2().fromBufferAttribute(uv, i);
    const n = index ? index.count : position.count;
    for (let i = 0; i + 2 < n; i += 3) {
      const ia = index ? index.getX(i) : i, ib = index ? index.getX(i + 1) : i + 1, ic = index ? index.getX(i + 2) : i + 2;
      const a = vertex(ia), b = vertex(ib), c = vertex(ic);
      const cross = b.clone().sub(a).cross(c.clone().sub(a));
      const area = cross.length() * 0.5;
      if (area > 1e-8) { totalArea += area; triangles.push({ a, b, c, uvA: texcoord(ia), uvB: texcoord(ib), uvC: texcoord(ic), normal: cross.normalize(), meshIndex, area, end: totalArea }); }
    }
  });
  if (!triangles.length) return [];
  let seed = [...modelId].reduce((value, char) => Math.imul(value ^ char.charCodeAt(0), 16777619), 2166136261) >>> 0;
  const random = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const samples: Пробник[] = [];
  for (let i = 0; i < count; i++) {
    const target = random() * totalArea;
    let low = 0, high = triangles.length - 1;
    while (low < high) { const mid = (low + high) >> 1; if (triangles[mid].end < target) low = mid + 1; else high = mid; }
    const cursor = low;
    const tri = triangles[cursor];
    const r = Math.sqrt(random()), s = random();
    const point = tri.a.clone().multiplyScalar(1 - r).addScaledVector(tri.b, r * (1 - s)).addScaledVector(tri.c, r * s);
    const uv = tri.uvA.clone().multiplyScalar(1 - r).addScaledVector(tri.uvB, r * (1 - s)).addScaledVector(tri.uvC, r * s);
    samples.push({ point, normal: tri.normal, uv, meshIndex: tri.meshIndex, cleanliness: 0 });
  }
  return samples;
}

function подготовитьКорневойОбъект(config: ModelConfig, root: THREE.Object3D): LoadedEntry {
  root.userData.cleanModelId = config.id;
  root.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(root);
  const size = bounds.getSize(new THREE.Vector3());
  const center = bounds.getCenter(new THREE.Vector3());
  const max = Math.max(size.x, size.y, size.z) || 1;
  const fitScale = (2.25 / max) * config.scale;
  root.scale.setScalar(fitScale);
  root.position.copy(center).multiplyScalar(-fitScale);

  const materials: THREE.Material[] = [];
  const meshes = new Map<number, THREE.Mesh>();

  root.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    let geometry = child.geometry;
    if (geometry.index) {
      child.userData.cleanSourceGeometry = geometry;
      child.geometry = geometry.toNonIndexed();
      geometry = child.geometry;
    }
    if (config.id === 'camera') развернутьГраниНаружу(child.geometry);
    child.userData.cleanUsesAtlas = создатьUVОчистки(child.geometry);
    if (!geometry.getAttribute('uv')) {
      const positions = geometry.getAttribute('position');
      const box = new THREE.Box3().setFromBufferAttribute(positions as THREE.BufferAttribute);
      const uv: number[] = [];
      for (let i = 0; i < positions.count; i++) {
        const x = positions.getX(i), y = positions.getY(i);
        uv.push((x - box.min.x) / Math.max(0.0001, box.max.x - box.min.x), (y - box.min.y) / Math.max(0.0001, box.max.y - box.min.y));
      }
      geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    }
    const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 512;
    const context = canvas.getContext('2d')!; context.fillStyle = '#000'; context.fillRect(0, 0, 512, 512);
    const meshIndex = root.userData.cleanMeshCount ?? 0;
    root.userData.cleanMeshCount = meshIndex + 1;
    child.userData.cleanMeshIndex = meshIndex;
    восстановитьМаску(config.id, config.saveVersion, meshIndex, canvas);
    const mask = new THREE.CanvasTexture(canvas); mask.colorSpace = THREE.NoColorSpace; mask.generateMipmaps = false; mask.minFilter = THREE.LinearFilter; mask.magFilter = THREE.LinearFilter;
    child.userData.cleanCanvas = canvas; child.userData.cleanContext = context; child.userData.cleanMask = mask;
    child.castShadow = true;
    child.receiveShadow = true;
    const mats = Array.isArray(child.material) ? child.material : [child.material];
    const cleanTexture = root.userData.cleanTexture as THREE.Texture | undefined;
    const replaced = mats.map((mat) => наложитьГрязь(mat, 'слизь', mask, cleanTexture));
    child.material = Array.isArray(child.material) ? replaced : replaced[0];
    materials.push(...replaced);
    meshes.set(meshIndex, child);
  });

  const wrapper = new THREE.Group();
  wrapper.add(root);
  wrapper.updateMatrixWorld(true);

  const probes = создатьПробники(root, config.id);
  const pixelsByMesh = new Map<number, Uint8ClampedArray>();
  probes.forEach((probe) => {
    const mesh = meshes.get(probe.meshIndex);
    if (!mesh) return;
    let pixels = pixelsByMesh.get(probe.meshIndex);
    if (!pixels) {
      const canvas = mesh.userData.cleanCanvas as HTMLCanvasElement;
      pixels = (mesh.userData.cleanContext as CanvasRenderingContext2D).getImageData(0, 0, canvas.width, canvas.height).data;
      pixelsByMesh.set(probe.meshIndex, pixels);
    }
    const canvas = mesh.userData.cleanCanvas as HTMLCanvasElement;
    const x = Math.max(0, Math.min(canvas.width - 1, Math.floor(probe.uv.x * canvas.width)));
    const y = Math.max(0, Math.min(canvas.height - 1, Math.floor((1 - probe.uv.y) * canvas.height)));
    probe.cleanliness = оценитьЧистотуМаски(pixels[(y * canvas.width + x) * 4]);
  });
  const cleanedCount = probes.reduce((sum, probe) => sum + probe.cleanliness, 0);

  const mushrooms: MushroomItem[] = [];
  const leaves: LeafItem[] = [];
  return {
    id: config.id,
    wrapper,
    root,
    probes,
    materials,
    mushrooms,
    leaves,
    cleanedCount,
    modelScale: config.scale,
    completionThreshold: config.completionThreshold ?? ПОРОГ_ЗАВЕРШЕНИЯ,
    finishAtDisplayPercent: config.finishAtDisplayPercent ?? 100,
    displayRawProgress: config.displayRawProgress ?? false,
    flyFrom: null,
    flyFromQuat: new THREE.Quaternion(),
    flyStart: 0,
    hoverMix: 0,
    wasActive: false,
  };
}

const MUSHROOM_TINT = '#c8d0ba';
const MUSHROOM_REST_EMISSIVE = new THREE.Color('#b9c9a2');
const MUSHROOM_ACTIVE_EMISSIVE = new THREE.Color('#f5ce97');
const LEAF_TINT = '#a6ba88';
const LEAF_EMISSIVE = new THREE.Color('#1d2e1b');

function загрузитьДетальКамеры(
  mtlFile: string,
  objFile: string,
  tint: string,
  emissive: THREE.Color,
  emissiveIntensity: number,
  onMesh?: (child: THREE.Mesh) => void,
  onMaterial?: (mat: THREE.MeshPhongMaterial) => void,
): Promise<THREE.Object3D | null> {
  return new Promise((resolve) => {
    const basePath = `${import.meta.env.BASE_URL}models/camera/`;
    const mtlLoader = new MTLLoader();
    mtlLoader.setPath(basePath);
    mtlLoader.load(mtlFile, (materials) => {
      materials.preload();
      Object.values(materials.materials).forEach((material) => {
        const textured = material as THREE.MeshPhongMaterial;
        if (textured.map) textured.map.colorSpace = THREE.SRGBColorSpace;
        textured.color?.set(tint);
        textured.emissive = emissive.clone();
        textured.emissiveIntensity = emissiveIntensity;
        textured.side = THREE.DoubleSide;
        onMaterial?.(textured);
      });
      const obj = new OBJLoader();
      obj.setMaterials(materials);
      obj.load(`${basePath}${objFile}`, (root) => {
        root.traverse((child) => {
          if (child instanceof THREE.Mesh) onMesh?.(child);
        });
        resolve(root);
      }, undefined, () => resolve(null));
    }, undefined, () => resolve(null));
  });
}

function загрузитьПрефабГриба(): Promise<THREE.Object3D | null> {
  return загрузитьДетальКамеры('mushroom.mtl', 'mushroom.obj', MUSHROOM_TINT, MUSHROOM_REST_EMISSIVE, 0.08, (child) => {
    if (child.geometry.index) child.geometry = child.geometry.toNonIndexed();
    развернутьГраниНаружу(child.geometry);
    const pos = child.geometry.getAttribute('position');
    if (pos) {
      const bounds = new THREE.Box3().setFromBufferAttribute(pos as THREE.BufferAttribute);
      child.geometry.translate(0, -bounds.min.y, 0);
    }
  });
}

function загрузитьПрефабЛиста(): Promise<THREE.Object3D | null> {
  return загрузитьДетальКамеры('leaf.mtl', 'leaf.obj', LEAF_TINT, LEAF_EMISSIVE, 0.03, undefined, (mat) => {
    mat.shininess = 28;
    mat.polygonOffset = true;
    mat.polygonOffsetFactor = -2;
    mat.polygonOffsetUnits = -2;
    применитьШейдерКонтактаЛиста(mat);
  });
}

function применитьШейдерКонтакта(
  material: THREE.MeshPhongMaterial,
  cacheKey: string,
  fadeMaxY: number,
  darkRgb: string,
  emissiveFade = false,
) {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      '#include <common>\nvarying float vContactY;',
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\nvContactY = position.y;',
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      '#include <common>\nvarying float vContactY;',
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>\nfloat contactMix = smoothstep(0.0, ${fadeMaxY.toFixed(3)}, vContactY);\ndiffuseColor.rgb = mix(${darkRgb}, diffuseColor.rgb, contactMix);`,
    );
    if (emissiveFade) {
      shader.fragmentShader = shader.fragmentShader.replace(
        '#include <emissivemap_fragment>',
        '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= smoothstep(0.03, 0.22, vContactY);',
      );
    }
  };
  material.customProgramCacheKey = () => cacheKey;
}

function применитьШейдерКорняГриба(material: THREE.MeshPhongMaterial) {
  применитьШейдерКонтакта(material, 'mushroom-swamp-root-v1', 0.16, 'vec3(0.14, 0.24, 0.17)', true);
}

function применитьШейдерКонтактаЛиста(material: THREE.MeshPhongMaterial) {
  применитьШейдерКонтакта(material, 'leaf-swamp-contact-v1', 0.022, 'vec3(0.15, 0.28, 0.18)', false);
}

function прикрепитьГрибыКамеры(entry: LoadedEntry, prefab: THREE.Object3D) {
  const up = new THREE.Vector3(0, 1, 0);
  const removedSaved = восстановитьГрибыМодели(entry.id, 1);
  const hitMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false });
  const hitGeo = new THREE.CylinderGeometry(0.18, 0.14, 0.44, 8);

  CAMERA_MUSHROOM_SPOTS.forEach((spot, index) => {
    const hit = найтиТочкуНаПоверхности(entry.root, spot.rayOrigin, spot.rayDir);
    if (!hit) return;

    const pivot = new THREE.Group();
    const embed = (0.024 + 0.038 * spot.tilt) * spot.scale;
    pivot.position.copy(hit.point).addScaledVector(hit.normal, -embed);
    pivot.quaternion.setFromUnitVectors(up, hit.normal);

    const tiltGroup = new THREE.Group();
    tiltGroup.rotation.order = 'YXZ';
    tiltGroup.rotation.y = spot.spin;
    tiltGroup.rotation.x = spot.tilt;

    const bendGroup = new THREE.Group();
    bendGroup.scale.setScalar(spot.scale);

    const modelClone = prefab.clone(true);
    const itemMaterials: THREE.MeshPhongMaterial[] = [];
    modelClone.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      child.castShadow = true;
      child.receiveShadow = true;
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      const cloned = mats.map((m) => {
        const copy = m.clone() as THREE.MeshPhongMaterial;
        copy.color?.set(MUSHROOM_TINT);
        copy.emissive = MUSHROOM_REST_EMISSIVE.clone();
        copy.emissiveIntensity = 0.08;
        copy.side = THREE.DoubleSide;
        применитьШейдерКорняГриба(copy);
        itemMaterials.push(copy);
        return copy;
      });
      child.material = Array.isArray(child.material) ? cloned : cloned[0];
    });

    const hitMesh = new THREE.Mesh(hitGeo, hitMat);
    hitMesh.position.y = 0.18;
    if (spot.scale < 0.3) hitMesh.scale.setScalar(1.35);
    hitMesh.userData.mushroomId = spot.id;

    bendGroup.add(modelClone, hitMesh);
    tiltGroup.add(bendGroup);
    pivot.add(tiltGroup);
    entry.wrapper.add(pivot);

    const removed = removedSaved.has(spot.id);
    pivot.visible = !removed;
    entry.mushrooms.push({
      id: spot.id,
      pivot,
      bendGroup,
      hitMesh,
      materials: itemMaterials,
      localNormal: hit.normal.clone(),
      baseScale: spot.scale,
      removed,
      hoverMix: 0,
      pull: 0,
      pullVel: 0,
      bendAxisLocal: new THREE.Vector3(1, 0, 0),
      phase: index * 1.15,
    });
  });
}

function прикрепитьЛистьяКамеры(entry: LoadedEntry, prefab: THREE.Object3D) {
  const up = new THREE.Vector3(0, 1, 0);
  const removedSaved = восстановитьЛистьяМодели(entry.id, 1);

  CAMERA_LEAF_SPOTS.forEach((spot, index) => {
    const hit = найтиТочкуНаПоверхности(entry.root, spot.rayOrigin, spot.rayDir);
    const cleanUv = hit ? получитьUVОчистки(hit.hit) : null;
    if (!hit || !cleanUv) return;

    const pivot = new THREE.Group();
    pivot.position.copy(hit.point).addScaledVector(hit.normal, 0.003);
    pivot.quaternion.setFromUnitVectors(up, hit.normal);

    const leafHolder = new THREE.Group();
    leafHolder.rotation.order = 'YXZ';
    leafHolder.rotation.y = spot.spin;
    leafHolder.scale.setScalar(spot.scale);

    const clone = prefab.clone(true);
    const leafMaterials: THREE.MeshPhongMaterial[] = [];
    clone.traverse((child) => {
      if (!(child instanceof THREE.Mesh)) return;
      child.castShadow = true;
      child.receiveShadow = true;
      const mats = Array.isArray(child.material) ? child.material : [child.material];
      const cloned = mats.map((m) => {
        const copy = m.clone() as THREE.MeshPhongMaterial;
        copy.transparent = true;
        copy.opacity = 1;
        copy.depthWrite = true;
        copy.shininess = 28;
        copy.polygonOffset = true;
        copy.polygonOffsetFactor = -2;
        copy.polygonOffsetUnits = -2;
        применитьШейдерКонтактаЛиста(copy);
        leafMaterials.push(copy);
        return copy;
      });
      child.material = Array.isArray(child.material) ? cloned : cloned[0];
    });

    leafHolder.add(clone);
    pivot.add(leafHolder);
    entry.wrapper.add(pivot);

    const removed = removedSaved.has(spot.id);
    pivot.visible = !removed;
    entry.leaves.push({
      id: spot.id,
      pivot,
      leafHolder,
      meshObject: hit.hit.object,
      materials: leafMaterials,
      cleanUv,
      localNormal: hit.normal.clone(),
      basePos: pivot.position.clone(),
      baseQuat: pivot.quaternion.clone(),
      baseScale: spot.scale,
      baseSpin: spot.spin,
      detached: removed,
      removed,
      flying: false,
      flyVel: new THREE.Vector3(),
      flyRotVel: new THREE.Vector3(),
      flyElapsed: 0,
      fadeLeft: LEAF_FADE_DURATION,
      clearedBody: false,
      onSurface: true,
      flutter: 0,
      flutterVel: 0,
      flutterDir: new THREE.Vector2(Math.cos(spot.spin), Math.sin(spot.spin)),
      peelAccum: 0,
      phase: index * 1.7,
    });
  });
}

function отцепитьЛист(
  entry: LoadedEntry,
  leaf: LeafItem,
  silent = false,
  pushDirLocal?: THREE.Vector3,
  emitLines?: ВспышкаЛинийИзлучатель['current'],
  forceFallOff = false,
) {
  if (leaf.detached && !forceFallOff) return;
  leaf.detached = true;
  leaf.flying = true;
  leaf.flyElapsed = 0;
  leaf.fadeLeft = LEAF_FADE_DURATION;
  leaf.flutter = 0;
  leaf.flutterVel = 0;
  leaf.onSurface = false;
  if (forceFallOff) {
    leaf.removed = true;
    leaf.clearedBody = true;
    leaf.flyVel.copy(leaf.localNormal).multiplyScalar(0.7).add(new THREE.Vector3((Math.random() - 0.5) * 0.4, 0.35, (Math.random() - 0.5) * 0.4));
    сохранитьЛистьяМодели(
      entry.id,
      1,
      entry.leaves.filter((item) => item.removed).map((item) => item.id),
    );
  } else {
    leaf.clearedBody = false;
    leaf.flyVel.copy(leaf.localNormal).multiplyScalar(0.18).add(new THREE.Vector3(0, 0.08, 0));
    if (pushDirLocal && Math.hypot(pushDirLocal.x, pushDirLocal.z) > 1e-4) {
      const norm = Math.hypot(pushDirLocal.x, pushDirLocal.z);
      leaf.flyVel.x += (pushDirLocal.x / norm) * 0.48;
      leaf.flyVel.z += (pushDirLocal.z / norm) * 0.48;
    }
  }
  leaf.flyRotVel.set((Math.random() - 0.5) * 1.8, (Math.random() - 0.5) * 2.2, (Math.random() - 0.5) * 1.8);
  if (!silent) {
    soundEngine.playLeafPeel();
    if (emitLines) {
      const worldPt = new THREE.Vector3();
      leaf.pivot.getWorldPosition(worldPt);
      const worldNorm = leaf.localNormal.clone().transformDirection(entry.wrapper.matrixWorld).normalize();
      emitLines(worldPt, worldNorm, 6);
    }
  }
}

function реакцияЛистьевНаКисть(
  entry: LoadedEntry,
  localPoint: THREE.Vector3,
  pushDirLocal: THREE.Vector3,
  speedFactor: number,
): boolean {
  let nudged = false;
  const dirLen = Math.hypot(pushDirLocal.x, pushDirLocal.z);
  const hasDir = dirLen > 1e-4;
  for (const leaf of entry.leaves) {
    if (leaf.removed) continue;
    const hitRadius = 0.22 + leaf.baseScale * 0.52;
    const dist = leaf.pivot.position.distanceTo(localPoint);
    if (dist > hitRadius) continue;
    const falloff = 1 - (dist / hitRadius) * 0.55;
    if (leaf.detached) {
      if (hasDir) {
        const pushSpeed = (0.42 + speedFactor * 0.35) * falloff;
        leaf.flyVel.x += (pushDirLocal.x / dirLen) * pushSpeed;
        leaf.flyVel.z += (pushDirLocal.z / dirLen) * pushSpeed;
        const speedHoriz = Math.hypot(leaf.flyVel.x, leaf.flyVel.z);
        if (speedHoriz > 0.95) {
          leaf.flyVel.x = (leaf.flyVel.x / speedHoriz) * 0.95;
          leaf.flyVel.z = (leaf.flyVel.z / speedHoriz) * 0.95;
        }
        leaf.flyVel.y = Math.max(leaf.flyVel.y, 0.04);
        leaf.flyRotVel.y = Math.max(-2.2, Math.min(2.2, leaf.flyRotVel.y + (Math.random() - 0.5) * 1.1));
        leaf.flying = true;
        leaf.onSurface = false;
        nudged = true;
      }
      continue;
    }
    leaf.flutter = Math.min(1, leaf.flutter + 0.42 * falloff);
    leaf.flutterVel += 2.8 * (0.5 + speedFactor) * falloff;
    leaf.peelAccum += 0.24 * (0.55 + speedFactor) * falloff;
    if (hasDir) {
      leaf.flutterDir.set(pushDirLocal.x / dirLen, pushDirLocal.z / dirLen);
    }
    nudged = true;
  }
  return nudged;
}

function проверитьЛистьяНаМодели(
  entry: LoadedEntry,
  targetMesh?: THREE.Object3D,
  pushDirLocal?: THREE.Vector3,
  emitLines?: ВспышкаЛинийИзлучатель['current'],
): boolean {
  let peeled = false;
  for (const leaf of entry.leaves) {
    if (leaf.detached || leaf.removed || (targetMesh && leaf.meshObject !== targetMesh)) continue;
    const canvas = leaf.meshObject.userData.cleanCanvas as HTMLCanvasElement | undefined;
    const context = leaf.meshObject.userData.cleanContext as CanvasRenderingContext2D | undefined;
    if (!canvas || !context) continue;
    const readAlpha = (u: number, v: number) => {
      const px = Math.max(0, Math.min(canvas.width - 1, Math.floor(u * canvas.width)));
      const py = Math.max(0, Math.min(canvas.height - 1, Math.floor((1 - v) * canvas.height)));
      return context.getImageData(px, py, 1, 1).data[0];
    };
    if (leaf.peelAccum >= 1 || проверитьОчисткуПодЛистом(readAlpha, leaf.cleanUv.x, leaf.cleanUv.y)) {
      отцепитьЛист(entry, leaf, false, pushDirLocal, emitLines);
      peeled = true;
    }
  }
  return peeled;
}

function загрузитьМодельАсинхронно(config: ModelConfig, signal: { cancelled: boolean }): Promise<LoadedEntry | null> {
  return new Promise((resolve, reject) => {
    const путь = config.url.slice(0, config.url.lastIndexOf('/') + 1);
    const finish = (root: THREE.Object3D) => {
      if (signal.cancelled) { очиститьОбъект(root); resolve(null); return; }
      try {
        const entry = подготовитьКорневойОбъект(config, root);
        if (config.id === 'camera') {
          void Promise.all([загрузитьПрефабГриба(), загрузитьПрефабЛиста()]).then(([mushroomPrefab, leafPrefab]) => {
            if (signal.cancelled) { очиститьОбъект(entry.wrapper); resolve(null); return; }
            if (mushroomPrefab) прикрепитьГрибыКамеры(entry, mushroomPrefab);
            if (leafPrefab) прикрепитьЛистьяКамеры(entry, leafPrefab);
            resolve(entry);
          });
          return;
        }
        resolve(entry);
      }
      catch (error) { очиститьОбъект(root); reject(error); }
    };
    const withCleanTexture = (root: THREE.Object3D) => {
      if (signal.cancelled) { очиститьОбъект(root); resolve(null); return; }
      if (!config.cleanTexture) { finish(root); return; }
      new THREE.TextureLoader().load(config.cleanTexture, (texture) => {
        texture.colorSpace = THREE.SRGBColorSpace;
        root.userData.cleanTexture = texture;
        finish(root);
      }, undefined, () => finish(root));
    };

    if (config.format === 'gltf') {
      new GLTFLoader().load(config.url, (gltf) => withCleanTexture(gltf.scene), undefined, () => resolve(null));
    } else if (config.format === 'obj') {
      const baseName = config.url.split('/').pop()!.replace(/\.obj$/i, '');
      const loader = new MTLLoader();
      loader.setPath(путь);
      loader.load(config.materialFile ?? `${baseName}.mtl`, (materials) => {
        materials.preload();
        Object.values(materials.materials).forEach((material) => {
          const textured = material as THREE.MeshPhongMaterial;
          if (textured.map) textured.map.colorSpace = THREE.SRGBColorSpace;
          textured.color?.set('#ffffff');
          if (textured.alphaMap) {
            textured.alphaMap.colorSpace = THREE.NoColorSpace;
            textured.alphaTest = 0.32;
            textured.transparent = false;
            textured.side = THREE.DoubleSide;
          }
        });
        const obj = new OBJLoader();
        obj.setMaterials(materials);
        obj.load(config.url, withCleanTexture, undefined, () => resolve(null));
      }, undefined, () => new OBJLoader().load(config.url, withCleanTexture, undefined, () => resolve(null)));
    } else {
      new FBXLoader().load(config.url, (root) => {
        if (config.texture) {
          new THREE.TextureLoader().load(config.texture, (texture) => {
            texture.colorSpace = THREE.SRGBColorSpace;
            root.traverse((child) => {
              if (!(child instanceof THREE.Mesh)) return;
              const mats = Array.isArray(child.material) ? child.material : [child.material];
              mats.forEach((mat) => { if (mat instanceof THREE.MeshStandardMaterial) { mat.map = texture; mat.needsUpdate = true; } });
            });
            withCleanTexture(root);
          }, undefined, () => withCleanTexture(root));
        } else withCleanTexture(root);
      }, undefined, () => resolve(null));
    }
  });
}

function снятьТрансформацию(wrapper: THREE.Group): ТрансформацияСлота {
  return {
    position: { x: wrapper.position.x, y: wrapper.position.y, z: wrapper.position.z },
    scale: wrapper.scale.x,
    rotationX: wrapper.rotation.x,
    rotationY: wrapper.rotation.y,
  };
}

function применитьПозу(wrapper: THREE.Group, pos: { x: number; y: number; z: number }, scale: number, quat: THREE.Quaternion) {
  wrapper.position.set(pos.x, pos.y, pos.z);
  wrapper.scale.setScalar(scale);
  wrapper.quaternion.copy(quat);
}

function очиститьОбъект(root: THREE.Object3D) {
  root.traverse((item) => {
    if (!(item instanceof THREE.Mesh)) return;
    item.geometry.dispose();
    (item.userData.cleanSourceGeometry as THREE.BufferGeometry | undefined)?.dispose();
    (item.userData.cleanMask as THREE.Texture | undefined)?.dispose();
    const materials = Array.isArray(item.material) ? item.material : [item.material];
    materials.forEach((m) => { m.dispose(); Object.values(m).forEach((v) => { if (v instanceof THREE.Texture) v.dispose(); }); });
  });
  (root.userData.cleanTexture as THREE.Texture | undefined)?.dispose();
}

function СценаМоделей({ настройки, onProgress, emitter, lineBurstEmitter, onFirstReady }: { настройки: Props; onProgress: Props['onProgress']; emitter: Излучатель; lineBurstEmitter: ВспышкаЛинийИзлучатель; onFirstReady: (ready: boolean) => void }) {
  const { camera, gl, scene, invalidate } = useThree();
  const entriesRef = useRef(new Map<string, LoadedEntry>());
  const [renderedEntries, setRenderedEntries] = useState<LoadedEntry[]>([]);
  const lastDab = useRef<THREE.Vector3 | null>(null);
  const lastUv = useRef<THREE.Vector2 | null>(null);
  const lastMesh = useRef<THREE.Object3D | null>(null);
  const previousReset = useRef(настройки.сброс);
  const previousTestSeq = useRef(0);
  const completedModels = useRef(new Set<string>());
  const hoveredMushroomIdRef = useRef<string | null>(null);
  const grabbedMushroomRef = useRef<{ item: MushroomItem; startX: number; startY: number; worldNormal: THREE.Vector3 } | null>(null);
  const reducedMotionQuery = useMemo(() => window.matchMedia('(prefers-reduced-motion: reduce)'), []);
  const unprojectVec = useMemo(() => new THREE.Vector3(), []);
  const arcVec = useMemo(() => new THREE.Vector3(), []);
  const leafDownVec = useMemo(() => new THREE.Vector3(0, -1, 0), []);
  const leafColliderRay = useMemo(() => new THREE.Raycaster(new THREE.Vector3(), new THREE.Vector3(0, -1, 0), 0, 0.72), []);
  const slotTiltEuler = useMemo(() => new THREE.Euler(0, 0, 0, 'YXZ'), []);
  const slotTiltQuat = useMemo(() => new THREE.Quaternion(), []);
  const targetQuat = useMemo(() => new THREE.Quaternion(), []);
  const identityQuat = useMemo(() => new THREE.Quaternion(), []);
  const wrapperInvMat = useMemo(() => new THREE.Matrix4(), []);
  const activeStrokeResetRef = useRef<(() => void) | null>(null);
  const latest = useRef({ ...настройки, onProgress });
  latest.current = { ...настройки, onProgress };

  const computeSlotPose = useCallback((entry: LoadedEntry, canvasRect: DOMRect) => {
    const slotEl = latest.current.slotRefs.current?.[entry.id];
    const slotRect = slotEl?.getBoundingClientRect() ?? null;
    const slotDist = вычислитьДистанциюСлота(camera.position.length());
    const fovDeg = camera instanceof THREE.PerspectiveCamera ? camera.fov : 38;
    const pos = slotRect
      ? экранВМирСлота(slotRect, canvasRect, camera.position, (nx, ny) => unprojectVec.set(nx, ny, 0.5).unproject(camera), slotDist)
      : { x: -1.6, y: 0, z: 0 };
    const scale = slotRect
      ? вычислитьМасштабСлота({
          slotHeightPx: slotRect.height,
          canvasHeightPx: canvasRect.height,
          fovDeg,
          distanceFromCamera: slotDist,
          modelScale: entry.modelScale,
          hoverMix: entry.hoverMix,
        })
      : целевойМасштабСлота(false);
    slotTiltEuler.set(0.14 + 0.08 * entry.hoverMix, 0.38 + 0.28 * entry.hoverMix, 0, 'YXZ');
    slotTiltQuat.setFromEuler(slotTiltEuler);
    targetQuat.copy(camera.quaternion).multiply(slotTiltQuat);
    return { pos, scale };
  }, [camera, slotTiltEuler, slotTiltQuat, targetQuat, unprojectVec]);

  // Приоритетная загрузка первой активной модели, затем остальных в левые слоты.
  useEffect(() => {
    const signal = { cancelled: false };
    const loaded = entriesRef.current;

    const register = (entry: LoadedEntry | null) => {
      if (signal.cancelled) return;
      if (!entry) return;
      const cur = latest.current;
      const isActive = entry.id === cur.модель.id;
      entry.wasActive = isActive;
      cur.onLoadState(entry.id, 'ready');
      cur.onModelProgress(entry.id, рассчитатьПрогрессОчистки(entry.cleanedCount, entry.probes.length, entry.completionThreshold, entry.finishAtDisplayPercent, entry.displayRawProgress));
      if (entry.mushrooms.length) {
        const remaining = entry.mushrooms.filter((m) => !m.removed).length;
        cur.onMushroomsChange(entry.id, remaining, entry.mushrooms.length);
      }
      обновитьГрязь(entry.materials, cur.грязьПоМоделям[entry.id] ?? models.find((model) => model.id === entry.id)?.defaultDirt ?? 'слизь', cur.стилизация);
      const isDone = cur.completedIds.includes(entry.id) || рассчитатьПрогрессОчистки(entry.cleanedCount, entry.probes.length, entry.completionThreshold, entry.finishAtDisplayPercent, entry.displayRawProgress) >= 100;
      if (isDone) completedModels.current.add(entry.id);
      установитьЗавершение(entry.materials, isDone);

      if (isActive) {
        применитьПозу(entry.wrapper, { x: 0, y: 0, z: 0 }, 1, identityQuat);
        const initialProgress = рассчитатьПрогрессОчистки(entry.cleanedCount, entry.probes.length, entry.completionThreshold, entry.finishAtDisplayPercent, entry.displayRawProgress);
        cur.onProgress(initialProgress);
        onFirstReady(true);
      } else {
        camera.updateMatrixWorld();
        const canvasRect = gl.domElement.getBoundingClientRect();
        const { pos, scale } = computeSlotPose(entry, canvasRect);
        применитьПозу(entry.wrapper, pos, scale, targetQuat);
      }
      entry.wrapper.updateMatrixWorld(true);
      wrapperInvMat.copy(entry.wrapper.matrixWorld).invert();
      обновитьМатрицуОбъекта(entry.materials, wrapperInvMat);
      loaded.set(entry.id, entry);
      setRenderedEntries(Array.from(loaded.values()));
      invalidate();
    };

    const first = models.find((m) => m.id === latest.current.модель.id) ?? models[0];
    const rest = models.filter((m) => m.id !== first.id);

    const load = async (cfg: ModelConfig) => {
      latest.current.onLoadState(cfg.id, 'loading');
      try {
        const entry = await загрузитьМодельАсинхронно(cfg, signal);
        if (signal.cancelled) return;
        if (entry) register(entry);
        else latest.current.onLoadState(cfg.id, 'error');
      } catch {
        if (!signal.cancelled) latest.current.onLoadState(cfg.id, 'error');
      }
    };
    void (async () => {
      await загрузитьМаски();
      if (signal.cancelled) return;
      await load(first);
      if (!signal.cancelled) rest.forEach((cfg) => { void load(cfg); });
    })();

    const onResize = () => invalidate();
    window.addEventListener('resize', onResize);

    return () => {
      signal.cancelled = true;
      window.removeEventListener('resize', onResize);
      loaded.forEach((entry) => очиститьОбъект(entry.wrapper));
      loaded.clear();
      onFirstReady(false);
    };
  }, [camera, gl, invalidate, onFirstReady, computeSlotPose, identityQuat, targetQuat, wrapperInvMat]);

  // Перелёт при переключении активной модели и обновление прогресса.
  useEffect(() => {
    activeStrokeResetRef.current?.();
    hoveredMushroomIdRef.current = null;
    latest.current.onMushroomHover?.(false);
    latest.current.onPullVisual?.(null);
    const activeId = настройки.модель.id;
    const now = performance.now();
    const reduce = reducedMotionQuery.matches;
    const canvasRect = reduce ? gl.domElement.getBoundingClientRect() : null;
    if (reduce) camera.updateMatrixWorld();
    let startedFly = false;

    entriesRef.current.forEach((entry) => {
      const shouldBeActive = entry.id === activeId;
      if (entry.wasActive !== shouldBeActive) {
        entry.wasActive = shouldBeActive;
        if (reduce) {
          entry.flyFrom = null;
          if (shouldBeActive) {
            применитьПозу(entry.wrapper, { x: 0, y: 0, z: 0 }, 1, identityQuat);
          } else if (canvasRect) {
            const { pos, scale } = computeSlotPose(entry, canvasRect);
            применитьПозу(entry.wrapper, pos, scale, targetQuat);
          }
          entry.wrapper.updateMatrixWorld(true);
          wrapperInvMat.copy(entry.wrapper.matrixWorld).invert();
          обновитьМатрицуОбъекта(entry.materials, wrapperInvMat);
        } else {
          entry.flyFrom = снятьТрансформацию(entry.wrapper);
          entry.flyFromQuat.copy(entry.wrapper.quaternion);
          entry.flyStart = now;
        }
        startedFly = true;
      }
      if (shouldBeActive) {
        const currentProgress = рассчитатьПрогрессОчистки(entry.cleanedCount, entry.probes.length, entry.completionThreshold, entry.finishAtDisplayPercent, entry.displayRawProgress);
        if (currentProgress >= 100) completedModels.current.add(entry.id);
        latest.current.onProgress(currentProgress);
      }
    });

    if (startedFly) invalidate();
  }, [настройки.модель.id, reducedMotionQuery, invalidate, gl, camera, computeSlotPose, identityQuat, targetQuat, wrapperInvMat]);

  // Глобальное обновление стиля и вида грязи для всех моделей (включая полку слева).
  useEffect(() => {
    entriesRef.current.forEach((entry) => {
      обновитьГрязь(entry.materials, настройки.грязьПоМоделям[entry.id] ?? models.find((model) => model.id === entry.id)?.defaultDirt ?? 'слизь', настройки.стилизация);
    });
    invalidate();
  }, [настройки.грязьПоМоделям, настройки.стилизация, renderedEntries, invalidate]);

  // Автоматическое завершение и звук финала только для активной модели.
  useEffect(() => {
    const activeEntry = entriesRef.current.get(настройки.модель.id);
    if (!activeEntry) return;
    установитьЗавершение(activeEntry.materials, настройки.завершено);
    if (настройки.завершено) {
      activeEntry.leaves.forEach((leaf) => {
        if (!leaf.removed) отцепитьЛист(activeEntry, leaf, true, undefined, undefined, true);
      });
    }
    if (настройки.завершено && !completedModels.current.has(настройки.модель.id)) {
      completedModels.current.add(настройки.модель.id);
      soundEngine.playFinish(настройки.модель.id);
    }
    invalidate();
  }, [настройки.завершено, настройки.модель.id, renderedEntries, invalidate]);

  // Сброс активного предмета.
  useEffect(() => {
    if (previousReset.current !== настройки.сброс) {
      activeStrokeResetRef.current?.();
      previousReset.current = настройки.сброс;
      const entry = entriesRef.current.get(настройки.модель.id);
      completedModels.current.delete(настройки.модель.id);
      if (entry) {
        entry.root.traverse((item) => {
          if (!(item instanceof THREE.Mesh)) return;
          const context = item.userData.cleanContext as CanvasRenderingContext2D | undefined;
          const canvas = item.userData.cleanCanvas as HTMLCanvasElement | undefined;
          if (context && canvas) { context.fillStyle = '#000'; context.fillRect(0, 0, canvas.width, canvas.height); (item.userData.cleanMask as THREE.Texture).needsUpdate = true; }
        });
        entry.probes.forEach((probe) => { probe.cleanliness = 0; });
        entry.cleanedCount = 0;
        if (entry.mushrooms.length) {
          entry.mushrooms.forEach((m) => {
            m.removed = false;
            m.pull = 0;
            m.pullVel = 0;
            m.hoverMix = 0;
            m.pivot.visible = true;
            m.bendGroup.quaternion.identity();
            m.bendGroup.scale.setScalar(m.baseScale);
          });
          latest.current.onMushroomsChange(entry.id, entry.mushrooms.length, entry.mushrooms.length);
        }
        entry.leaves.forEach((leaf) => {
          leaf.detached = false;
          leaf.removed = false;
          leaf.flying = false;
          leaf.flyElapsed = 0;
          leaf.fadeLeft = LEAF_FADE_DURATION;
          leaf.clearedBody = false;
          leaf.onSurface = true;
          leaf.flutter = 0;
          leaf.flutterVel = 0;
          leaf.peelAccum = 0;
          leaf.pivot.position.copy(leaf.basePos);
          leaf.pivot.quaternion.copy(leaf.baseQuat);
          leaf.leafHolder.rotation.set(0, leaf.baseSpin, 0);
          leaf.leafHolder.scale.setScalar(leaf.baseScale);
          leaf.materials.forEach((mat) => { mat.opacity = 1; mat.depthWrite = true; });
          leaf.pivot.visible = true;
        });
        установитьЗавершение(entry.materials, false);
        обновитьГрязь(entry.materials, настройки.грязь, настройки.стилизация);
      }
      hoveredMushroomIdRef.current = null;
      grabbedMushroomRef.current = null;
      latest.current.onMushroomHover?.(false);
      latest.current.onPullVisual?.(null);
      сброситьМаскиМодели(настройки.модель.id);
      onProgress(0);
      invalidate();
    }
  }, [настройки.сброс, настройки.модель.id, настройки.грязь, настройки.стилизация, onProgress, invalidate]);

  // Режим проверки процентов (?debug=1 / dev).
  useEffect(() => {
    const target = настройки.тестПрогресса;
    const entry = entriesRef.current.get(настройки.модель.id);
    if (!entry || !target || target.seq === previousTestSeq.current) return;
    previousTestSeq.current = target.seq;

    const meshes = new Map<number, THREE.Mesh>();
    entry.root.traverse((item) => {
      if (!(item instanceof THREE.Mesh)) return;
      const meshIndex = item.userData.cleanMeshIndex as number | undefined;
      const context = item.userData.cleanContext as CanvasRenderingContext2D | undefined;
      const canvas = item.userData.cleanCanvas as HTMLCanvasElement | undefined;
      if (meshIndex !== undefined) meshes.set(meshIndex, item);
      if (context && canvas) {
        context.fillStyle = '#000';
        context.fillRect(0, 0, canvas.width, canvas.height);
      }
    });
    сброситьМаскиМодели(настройки.модель.id);
    entry.probes.forEach((probe) => { probe.cleanliness = 0; });
    entry.cleanedCount = 0;

    const total = entry.probes.length;
    const targetPercent = Math.max(0, Math.min(100, target.value));
    const targetCount = entry.displayRawProgress
      ? (Math.min(entry.completionThreshold, targetPercent) / 100) * total
      : (Math.min(entry.finishAtDisplayPercent, targetPercent) / 100) * (entry.completionThreshold / 100) * total;
    if (target.value < 100) completedModels.current.delete(настройки.модель.id);
    const ordered = entry.probes
      .map((probe, idx) => ({ idx, key: probe.point.x + probe.point.y * 0.35 + probe.point.z * 0.25 }))
      .sort((a, b) => a.key - b.key)
      .map((item) => item.idx);

    const rescanAll = () => {
      const pixelsByMesh = new Map<number, { data: Uint8ClampedArray; width: number; height: number }>();
      meshes.forEach((mesh, meshIndex) => {
        const canvas = mesh.userData.cleanCanvas as HTMLCanvasElement | undefined;
        const context = mesh.userData.cleanContext as CanvasRenderingContext2D | undefined;
        if (canvas && context) pixelsByMesh.set(meshIndex, { data: context.getImageData(0, 0, canvas.width, canvas.height).data, width: canvas.width, height: canvas.height });
      });
      let count = 0;
      for (const probe of entry.probes) {
        const mask = pixelsByMesh.get(probe.meshIndex);
        if (!mask) continue;
        const x = Math.max(0, Math.min(mask.width - 1, Math.floor(probe.uv.x * mask.width)));
        const y = Math.max(0, Math.min(mask.height - 1, Math.floor((1 - probe.uv.y) * mask.height)));
        probe.cleanliness = оценитьЧистотуМаски(mask.data[(y * mask.width + x) * 4]);
        count += probe.cleanliness;
      }
      entry.cleanedCount = count;
    };

    for (let pass = 0; pass < 8 && entry.cleanedCount < targetCount; pass++) {
      let quota = Math.max(1, Math.ceil((targetCount - entry.cleanedCount) * 0.55));
      for (const idx of ordered) {
        if (quota <= 0) break;
        const probe = entry.probes[idx];
        if (probe.cleanliness >= 1) continue;
        const mesh = meshes.get(probe.meshIndex);
        if (!mesh) continue;
        нарисоватьМазокМаски(mesh, probe.uv, 0.11, true);
        quota--;
      }
      rescanAll();
    }

    meshes.forEach((mesh) => {
      (mesh.userData.cleanMask as THREE.Texture).needsUpdate = true;
      сохранитьМаскуМодели(настройки.модель.id, настройки.модель.saveVersion, mesh);
    });
    const actualProgress = рассчитатьПрогрессОчистки(entry.cleanedCount, total, entry.completionThreshold, entry.finishAtDisplayPercent, entry.displayRawProgress);
    установитьЗавершение(entry.materials, actualProgress >= 100);
    обновитьГрязь(entry.materials, настройки.грязь, настройки.стилизация);
    latest.current.onProgress(actualProgress);
    invalidate();
  }, [настройки.тестПрогресса, настройки.модель.id, настройки.грязь, настройки.стилизация, invalidate]);

  // Будим кадры при смене hover на слотах.
  useEffect(() => {
    invalidate();
  }, [настройки.hoveredModelId, invalidate]);

  // Ежекадровая привязка неактивных слотов к экрану, hover-zoom и анимация перелёта.
  useFrame((_, delta) => {
    if (!entriesRef.current.size) return;
    camera.updateMatrixWorld();
    const canvasRect = gl.domElement.getBoundingClientRect();
    arcVec.copy(camera.position).normalize();
    arcVec.y += 0.45;
    arcVec.normalize();
    const arcDir = { x: arcVec.x, y: arcVec.y, z: arcVec.z };
    const now = performance.now();
    const activeId = latest.current.модель.id;
    const hoveredId = latest.current.hoveredModelId;
    const reduce = reducedMotionQuery.matches;
    let needsMore = false;

    entriesRef.current.forEach((entry) => {
      const isActive = entry.id === activeId;
      if (isActive && entry.mushrooms.length) {
        const bloomOn = latest.current.эффекты;
        const timeSec = now * 0.001;
        for (const mushroom of entry.mushrooms) {
          if (mushroom.removed) continue;
          const isGrabbed = grabbedMushroomRef.current?.item === mushroom;
          const isHovered = hoveredMushroomIdRef.current === mushroom.id;
          const desiredHover = isHovered || isGrabbed ? 1 : 0;
          const nextHover = reduce ? desiredHover : шагСглаживанияНаведения(mushroom.hoverMix, desiredHover, delta, 16);
          if (nextHover !== desiredHover) needsMore = true;
          mushroom.hoverMix = nextHover;

          if (!isGrabbed && (mushroom.pull !== 0 || mushroom.pullVel !== 0)) {
            const spring = обновитьПружинуГриба(mushroom.pull, mushroom.pullVel, delta, mushroom.baseScale);
            mushroom.pull = spring.pull;
            mushroom.pullVel = spring.vel;
            if (spring.active) needsMore = true;
          }

          const pullFactor = mushroom.pull;
          const tensionMix = isGrabbed && pullFactor > 0.72 ? (pullFactor - 0.72) / 0.28 : 0;
          if (tensionMix > 0) needsMore = true;
          const tremble = tensionMix > 0 ? Math.sin(timeSec * 46 + mushroom.phase) * 0.045 * tensionMix : 0;
          const liftScale = 1 + 0.08 * mushroom.hoverMix + Math.abs(pullFactor) * 0.45;
          const squish = 1 - Math.max(0, pullFactor) * 0.14;
          mushroom.bendGroup.scale.set(
            mushroom.baseScale * squish,
            mushroom.baseScale * liftScale,
            mushroom.baseScale * squish,
          );
          const bendAngle = pullFactor * 0.54 + Math.sin(timeSec * 4.5 + mushroom.phase) * 0.06 * mushroom.hoverMix + tremble;
          mushroom.bendGroup.quaternion.setFromAxisAngle(mushroom.bendAxisLocal, bendAngle);

          const activeMix = Math.min(1, Math.max(mushroom.hoverMix, Math.max(0, pullFactor)));
          const baseGlow = bloomOn ? 0.08 : 0.02;
          const hoverGlow = bloomOn ? 0.36 : 0.18;
          const glow = baseGlow + hoverGlow * activeMix;
          mushroom.materials.forEach((mat) => {
            mat.emissive.lerpColors(MUSHROOM_REST_EMISSIVE, MUSHROOM_ACTIVE_EMISSIVE, activeMix);
            mat.emissiveIntensity = glow;
          });
        }
      }
      for (const leaf of entry.leaves) {
        if (!leaf.detached && !leaf.removed && (leaf.flutter !== 0 || leaf.flutterVel !== 0)) {
          const spring = обновитьПружинуЛиста(leaf.flutter, leaf.flutterVel, delta);
          leaf.flutter = spring.flutter;
          leaf.flutterVel = spring.vel;
          leaf.leafHolder.rotation.x = leaf.flutter * 0.42 * leaf.flutterDir.y;
          leaf.leafHolder.rotation.z = -leaf.flutter * 0.42 * leaf.flutterDir.x;
          leaf.leafHolder.rotation.y = leaf.baseSpin + leaf.flutter * 0.16;
          leaf.pivot.position.copy(leaf.basePos).addScaledVector(leaf.localNormal, Math.max(0, leaf.flutter) * 0.036);
          if (spring.active) needsMore = true;
        }
        if (!leaf.flying) continue;
        leaf.flyElapsed += delta;

        arcVec.copy(leaf.pivot.position);
        arcVec.y += 0.06;
        entry.wrapper.localToWorld(arcVec);
        leafColliderRay.set(arcVec, leafDownVec);
        const surfaceHit = leafColliderRay.intersectObject(entry.root, true)[0];
        const hasBodyBelow = Boolean(surfaceHit && leaf.pivot.position.y > -0.32);
        if (!hasBodyBelow && !leaf.clearedBody) {
          leaf.clearedBody = true;
          leaf.onSurface = false;
          if (!leaf.removed) {
            leaf.removed = true;
            сохранитьЛистьяМодели(
              entry.id,
              1,
              entry.leaves.filter((item) => item.removed).map((item) => item.id),
            );
          }
        }

        if (!leaf.clearedBody && leaf.flyVel.y <= 0 && surfaceHit && surfaceHit.face && surfaceHit.distance <= 0.095) {
          unprojectVec.copy(surfaceHit.face.normal).transformDirection(surfaceHit.object.matrixWorld).normalize();
          if (unprojectVec.y > 0.25) {
            arcVec.copy(surfaceHit.point);
            entry.wrapper.worldToLocal(arcVec);
            if (leaf.pivot.position.y <= arcVec.y + 0.018) {
              leaf.pivot.position.y = arcVec.y + 0.018;
              leaf.flyVel.y = 0;
              leaf.onSurface = true;
            }
          }
        } else if (hasBodyBelow && (!surfaceHit || surfaceHit.distance > 0.1)) {
          leaf.onSurface = false;
        }

        const step = шагПолётаЛиста(
          leaf.pivot.position,
          leaf.flyVel,
          leaf.leafHolder.rotation,
          leaf.flyRotVel,
          leaf.fadeLeft,
          leaf.clearedBody,
          leaf.onSurface,
          leaf.flyElapsed,
          leaf.phase,
          delta,
        );
        leaf.fadeLeft = step.fadeLeft;
        leaf.materials.forEach((mat) => {
          mat.opacity = step.opacity;
          mat.depthWrite = step.opacity > 0.96;
        });
        if (step.done) {
          leaf.flying = false;
          leaf.pivot.visible = false;
        } else if (step.resting) {
          leaf.flying = false;
        } else {
          needsMore = true;
        }
      }
      const desiredMix = !isActive && hoveredId === entry.id ? 1 : 0;
      if (reduce) {
        entry.hoverMix = desiredMix;
      } else {
        const nextMix = шагСглаживанияНаведения(entry.hoverMix, desiredMix, delta, 15);
        if (nextMix !== desiredMix) needsMore = true;
        entry.hoverMix = nextMix;
      }

      let target: ТрансформацияСлота;
      if (isActive) {
        target = { position: { x: 0, y: 0, z: 0 }, scale: 1, rotationX: 0, rotationY: 0 };
        targetQuat.copy(identityQuat);
      } else {
        const { pos, scale } = computeSlotPose(entry, canvasRect);
        target = { position: pos, scale, rotationX: 0, rotationY: 0 };
      }

      if (entry.flyFrom) {
        const rawT = (now - entry.flyStart) / FLY_DURATION_MS;
        const ease = криваяПерелёта(rawT);
        const tr = интерполироватьПерелёт(entry.flyFrom, target, rawT, 0.22, arcDir);
        entry.wrapper.position.set(tr.position.x, tr.position.y, tr.position.z);
        entry.wrapper.scale.setScalar(tr.scale);
        entry.wrapper.quaternion.slerpQuaternions(entry.flyFromQuat, targetQuat, ease);
        if (rawT >= 1) entry.flyFrom = null;
        else needsMore = true;
      } else {
        применитьПозу(entry.wrapper, target.position, target.scale, targetQuat);
      }
      entry.wrapper.updateMatrix();
      wrapperInvMat.copy(entry.wrapper.matrix).invert();
      обновитьМатрицуОбъекта(entry.materials, wrapperInvMat);
    });

    if (needsMore) invalidate();
  });

  // Чистка мышью строго по активной центральной модели.
  useEffect(() => {
    const element = gl.domElement;
    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2();
    let active = false;
    let lastProgressUpdate = 0;
    let lastParticleTime = 0;
    let lastDabTime = 0;
    let strokeModelId = latest.current.модель.id;
    let strokeModelVersion = latest.current.модель.saveVersion;
    const checkpoint = createStrokeCheckpoint<THREE.Object3D>((mesh) => сохранитьМаскуМодели(strokeModelId, strokeModelVersion, mesh));
    const pendingProbeMeshes = new Set<THREE.Object3D>();

    const syncProbeProgress = (forceReport = false) => {
      const entry = entriesRef.current.get(strokeModelId);
      if (!entry || !pendingProbeMeshes.size) return;
      const pixelsByMesh = new Map<number, { data: Uint8ClampedArray; width: number; height: number }>();
      pendingProbeMeshes.forEach((mesh) => {
        const meshIndex = mesh.userData.cleanMeshIndex as number | undefined;
        const canvas = mesh.userData.cleanCanvas as HTMLCanvasElement | undefined;
        const context = mesh.userData.cleanContext as CanvasRenderingContext2D | undefined;
        if (meshIndex === undefined || !canvas || !context) return;
        pixelsByMesh.set(meshIndex, { data: context.getImageData(0, 0, canvas.width, canvas.height).data, width: canvas.width, height: canvas.height });
      });
      pendingProbeMeshes.clear();
      for (const probe of entry.probes) {
        if (probe.cleanliness >= 1) continue;
        const mask = pixelsByMesh.get(probe.meshIndex);
        if (!mask) continue;
        const x = Math.max(0, Math.min(mask.width - 1, Math.floor(probe.uv.x * mask.width)));
        const y = Math.max(0, Math.min(mask.height - 1, Math.floor((1 - probe.uv.y) * mask.height)));
        const next = оценитьЧистотуМаски(mask.data[(y * mask.width + x) * 4]);
        entry.cleanedCount += next - probe.cleanliness;
        probe.cleanliness = next;
      }
      const progress = рассчитатьПрогрессОчистки(entry.cleanedCount, entry.probes.length, entry.completionThreshold, entry.finishAtDisplayPercent, entry.displayRawProgress);
      if (forceReport || progress >= 98 || performance.now() - lastProgressUpdate > 120) {
        lastProgressUpdate = performance.now();
        latest.current.onModelProgress(entry.id, progress);
        if (entry.id === latest.current.модель.id) latest.current.onProgress(progress);
      }
    };

    const dab = (event: PointerEvent, initial = false) => {
      if (!active || latest.current.модель.id !== strokeModelId) return;
      const entry = entriesRef.current.get(strokeModelId);
      if (!entry || entry.flyFrom || latest.current.завершено) return;
      const rect = element.getBoundingClientRect();
      mouse.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(mouse, camera);
      const hit = raycaster.intersectObject(entry.root, true)[0];
      const cleanUv = hit ? получитьUVОчистки(hit) : null;
      if (!hit || !hit.face || !cleanUv) { lastDab.current = null; lastUv.current = null; lastMesh.current = null; return; }
      const worldPoint = hit.point.clone();
      const radius = latest.current.радиус;
      const spacing = radius * 0.48;
      const previous = lastDab.current;
      const distance = previous ? previous.distanceTo(worldPoint) : 0;
      const now = performance.now();
      if (!initial && previous && lastMesh.current === hit.object &&
          !shouldApplyDab(distance, spacing, now - lastDabTime, entry.id === 'cattroller')) return;
      lastDabTime = now;

      checkpoint.mark(hit.object);
      pendingProbeMeshes.add(hit.object);
      const worldNormal = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
      if (now - lastParticleTime > 28) { emitter.current?.(worldPoint, worldNormal, latest.current.грязь); lastParticleTime = now; }

      const canvas = hit.object.userData.cleanCanvas as HTMLCanvasElement | undefined;
      const context = hit.object.userData.cleanContext as CanvasRenderingContext2D | undefined;
      let isCleanSpot = false;
      if (canvas && context) {
        const px = Math.max(0, Math.min(canvas.width - 1, Math.floor(cleanUv.x * canvas.width)));
        const py = Math.max(0, Math.min(canvas.height - 1, Math.floor((1 - cleanUv.y) * canvas.height)));
        isCleanSpot = context.getImageData(px, py, 1, 1).data[0] >= ПОРОГ_МАСКИ_ПРОБЫ;
      }
      const speedFactor = initial ? 0.75 : Math.min(1.3, distance / Math.max(spacing, 0.01));
      soundEngine.playScrub(latest.current.грязь, speedFactor, isCleanSpot);

      const localHit = entry.wrapper.worldToLocal(worldPoint.clone());
      const pushDirLocal = previous ? localHit.clone().sub(entry.wrapper.worldToLocal(previous.clone())) : new THREE.Vector3();
      реакцияЛистьевНаКисть(entry, localHit, pushDirLocal, speedFactor);

      const usesAtlas = Boolean(hit.object.userData.cleanUsesAtlas);
      const sameRegion = lastUv.current && (usesAtlas
        ? Math.floor(lastUv.current.x * 3) === Math.floor(cleanUv.x * 3) && Math.floor(lastUv.current.y * 2) === Math.floor(cleanUv.y * 2)
        : lastUv.current.distanceTo(cleanUv) <= 0.18);
      const previousUv = lastMesh.current === hit.object && sameRegion ? lastUv.current : null;

      if (previous && previousUv && distance >= spacing) {
        const steps = Math.min(24, Math.floor(distance / spacing));
        for (let i = 1; i <= steps; i++) {
          const t = (i * spacing) / distance;
          const uv = previousUv.clone().lerp(cleanUv, t);
          нарисоватьМазокМаски(hit.object, uv, radius);
        }
        const usedRatio = (steps * spacing) / distance;
        lastDab.current = previous.clone().lerp(worldPoint, usedRatio);
        lastUv.current = previousUv.clone().lerp(cleanUv, usedRatio);
      } else {
        нарисоватьМазокМаски(hit.object, cleanUv, radius);
        lastDab.current = worldPoint;
        lastUv.current = cleanUv.clone();
      }
      lastMesh.current = hit.object;
      (hit.object.userData.cleanMask as THREE.Texture).needsUpdate = true;
      проверитьЛистьяНаМодели(entry, hit.object, pushDirLocal, lineBurstEmitter.current);
      invalidate();
      if (now - lastProgressUpdate > 120) syncProbeProgress();
    };

    const hitMushroomForEvent = (event: PointerEvent, entry: LoadedEntry): MushroomItem | null => {
      const candidates = entry.mushrooms.filter((m) => !m.removed).map((m) => m.hitMesh);
      if (!candidates.length) return null;
      const rect = element.getBoundingClientRect();
      mouse.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
      raycaster.setFromCamera(mouse, camera);
      const hit = raycaster.intersectObjects(candidates, false)[0];
      if (!hit) return null;
      const id = hit.object.userData.mushroomId as string | undefined;
      return entry.mushrooms.find((m) => m.id === id && !m.removed) ?? null;
    };

    const down = (event: PointerEvent) => {
      if (event.button !== 0) return;
      const entry = entriesRef.current.get(latest.current.модель.id);
      if (!entry || entry.flyFrom || latest.current.завершено) return;
      soundEngine.unlockAndPreload();
      const hasMushrooms = entry.mushrooms.some((m) => !m.removed);
      if (hasMushrooms) {
        const picked = hitMushroomForEvent(event, entry);
        if (picked) {
          const worldNormal = picked.localNormal.clone().transformDirection(entry.wrapper.matrixWorld).normalize();
          grabbedMushroomRef.current = { item: picked, startX: event.clientX, startY: event.clientY, worldNormal };
          hoveredMushroomIdRef.current = picked.id;
          latest.current.onMushroomHover?.(true);
          latest.current.onPullVisual?.({ startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY, progress: 0 });
          element.setPointerCapture?.(event.pointerId);
          invalidate();
        }
        return;
      }
      active = true;
      strokeModelId = entry.id;
      strokeModelVersion = latest.current.модель.saveVersion;
      checkpoint.clear();
      pendingProbeMeshes.clear();
      lastDab.current = null;
      lastUv.current = null;
      lastMesh.current = null;
      dab(event, true);
      element.setPointerCapture?.(event.pointerId);
    };
    const camRight = new THREE.Vector3();
    const camUp = new THREE.Vector3();
    const dragWorld = new THREE.Vector3();
    const dragLocal = new THREE.Vector3();
    const pivotQuatInv = new THREE.Quaternion();
    const move = (event: PointerEvent) => {
      const grabbed = grabbedMushroomRef.current;
      if (grabbed && (event.buttons & 1) !== 0) {
        const entry = entriesRef.current.get(latest.current.модель.id);
        if (!entry) return;
        const dx = event.clientX - grabbed.startX;
        const dy = event.clientY - grabbed.startY;
        const dist = Math.hypot(dx, dy);
        const item = grabbed.item;
        const pullInfo = вычислитьНатяжениеГриба(dist, порогОтрываГриба(item.baseScale));

        if (dist > 1) {
          camRight.set(1, 0, 0).applyQuaternion(camera.quaternion);
          camUp.set(0, 1, 0).applyQuaternion(camera.quaternion);
          dragWorld.set(0, 0, 0).addScaledVector(camRight, dx).addScaledVector(camUp, -dy).normalize();
          (item.bendGroup.parent ?? item.pivot).getWorldQuaternion(pivotQuatInv).invert();
          dragLocal.copy(dragWorld).applyQuaternion(pivotQuatInv);
          const axis = new THREE.Vector3(dragLocal.z, 0, -dragLocal.x);
          if (axis.lengthSq() > 1e-5) item.bendAxisLocal.copy(axis.normalize());
        }
        item.pull = pullInfo.stretch / 0.45;
        if (pullInfo.popped) {
          item.removed = true;
          item.pull = 0;
          item.pullVel = 0;
          item.pivot.visible = false;
          grabbedMushroomRef.current = null;
          hoveredMushroomIdRef.current = null;
          latest.current.onMushroomHover?.(false);
          latest.current.onPullVisual?.(null);

          const worldPoint = new THREE.Vector3();
          item.pivot.getWorldPosition(worldPoint);
          const worldNormal = item.localNormal.clone().transformDirection(entry.wrapper.matrixWorld).normalize();
          lineBurstEmitter.current?.(worldPoint, worldNormal);

          const remainingList = entry.mushrooms.filter((m) => !m.removed);
          const removedIds = entry.mushrooms.filter((m) => m.removed).map((m) => m.id);
          сохранитьГрибыМодели(entry.id, latest.current.модель.saveVersion, removedIds);
          soundEngine.playMushroomPop(remainingList.length === 0, item.baseScale);
          latest.current.onMushroomsChange(entry.id, remainingList.length, entry.mushrooms.length);
        } else {
          latest.current.onPullVisual?.({ startX: grabbed.startX, startY: grabbed.startY, x: event.clientX, y: event.clientY, progress: pullInfo.progress });
        }
        invalidate();
        return;
      }
      if (!active && (event.buttons & 2) === 0) {
        const entry = entriesRef.current.get(latest.current.модель.id);
        if (entry && entry.mushrooms.some((m) => !m.removed)) {
          const hovered = hitMushroomForEvent(event, entry);
          const nextId = hovered?.id ?? null;
          if (hoveredMushroomIdRef.current !== nextId) {
            hoveredMushroomIdRef.current = nextId;
            latest.current.onMushroomHover?.(nextId !== null);
            invalidate();
          }
        } else if (hoveredMushroomIdRef.current !== null) {
          hoveredMushroomIdRef.current = null;
          latest.current.onMushroomHover?.(false);
        }
      }
      if (active && (event.buttons & 1) !== 0) dab(event, false);
    };
    const resetStroke = () => {
      if (grabbedMushroomRef.current) {
        grabbedMushroomRef.current = null;
        latest.current.onPullVisual?.(null);
        invalidate();
      }
      soundEngine.stopScrub();
      checkpoint.clear();
      pendingProbeMeshes.clear();
      active = false;
      lastDab.current = null;
      lastUv.current = null;
      lastMesh.current = null;
    };
    const up = () => {
      soundEngine.stopScrub();
      if (active) {
        syncProbeProgress(true);
        checkpoint.flush();
      }
      resetStroke();
    };
    activeStrokeResetRef.current = up;
    const context = (event: Event) => event.preventDefault();
    // Save dirty meshes during long strokes too; writes are asynchronous and best effort.
    const checkpointTimer = window.setInterval(() => { if (active) checkpoint.flush(); }, 2000);
    const onVisibilityChange = () => { if (document.hidden && active) checkpoint.flush(); };
    document.addEventListener('visibilitychange', onVisibilityChange);
    element.addEventListener('pointerdown', down); element.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up); window.addEventListener('pointercancel', up); window.addEventListener('pagehide', up); element.addEventListener('contextmenu', context);
    return () => { activeStrokeResetRef.current = null; up(); window.clearInterval(checkpointTimer); document.removeEventListener('visibilitychange', onVisibilityChange); element.removeEventListener('pointerdown', down); element.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); window.removeEventListener('pointercancel', up); window.removeEventListener('pagehide', up); element.removeEventListener('contextmenu', context); };
  }, [gl, camera, emitter, lineBurstEmitter, invalidate]);

  useEffect(() => { scene.background = new THREE.Color(палитры[настройки.палитра].фон); }, [scene, настройки.палитра]);

  return <>{renderedEntries.map((entry) => <primitive key={entry.id} object={entry.wrapper} />)}</>;
}

function ВступительныйОблёт({ готово, завершено, модельId, controlsRef, startCue }: { готово: boolean; завершено: boolean; модельId: string; controlsRef: React.RefObject<OrbitControlsImpl | null>; startCue: AudioStartCue | null }) {
  const { camera, invalidate } = useThree();
  const движение = useRef<{ начато: number; откуда: THREE.Spherical; куда: THREE.Spherical; длительность: number; тип: 'вступление' | 'завершение'; модельId: string; cue?: AudioStartCue } | null>(null);
  const ужеЗапущено = useRef(false);
  const завершённыеМодели = useRef(new Set<string>());
  const текущаяМодель = useRef(модельId);
  const положение = useMemo(() => new THREE.Vector3(), []);
  текущаяМодель.current = модельId;

  const запуститьДвижение = useCallback((distance: number, turn: number, tilt: number, duration: number, type: 'вступление' | 'завершение', owner: string, cue?: AudioStartCue) => {
    const controls = controlsRef.current;
    if (!controls) return;
    const offset = camera.position.clone().sub(controls.target);
    const from = new THREE.Spherical().setFromVector3(offset);
    const to = from.clone();
    if (type === 'завершение') {
      // Финал всегда приходит к одному ракурсу и масштабу, независимо от действий игрока.
      to.radius = 5.75;
      to.theta = 0.55;
      to.phi = 1.24;
    } else {
      to.radius = Math.min(controls.maxDistance - 0.05, from.radius + distance);
      to.theta += turn;
      to.phi = THREE.MathUtils.clamp(to.phi + tilt, controls.minPolarAngle, controls.maxPolarAngle);
    }
    controls.enabled = false;
    движение.current = { начато: performance.now(), откуда: from, куда: to, длительность: duration, тип: type, модельId: owner, cue };
    invalidate();
  }, [camera, controlsRef, invalidate]);

  useEffect(() => {
    if (!готово || ужеЗапущено.current) return;
    ужеЗапущено.current = true;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    запуститьДвижение(2.32, 0.82, -0.2, 2300, 'вступление', модельId, startCue ?? undefined);
  }, [готово, модельId, запуститьДвижение, startCue]);

  useEffect(() => {
    if (!завершено) {
      завершённыеМодели.current.delete(модельId);
      if (движение.current?.тип === 'завершение') {
        движение.current = null;
        if (controlsRef.current) controlsRef.current.enabled = true;
        invalidate();
      }
      return;
    }
    if (!готово || завершённыеМодели.current.has(модельId)) return;
    завершённыеМодели.current.add(модельId);
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    запуститьДвижение(0, 0, 0, 2400, 'завершение', модельId);
  }, [завершено, готово, модельId, controlsRef, invalidate, запуститьДвижение]);

  useFrame(() => {
    const анимация = движение.current;
    const controls = controlsRef.current;
    if (!анимация || !controls) return;
    if (анимация.модельId !== текущаяМодель.current) {
      движение.current = null;
      controls.enabled = true;
      return;
    }
    const elapsed = анимация.cue ? (анимация.cue.context.currentTime - анимация.cue.time) * 1000 : performance.now() - анимация.начато;
    const t = THREE.MathUtils.clamp(elapsed / анимация.длительность, 0, 1);
    const ease = t * t * (3 - 2 * t);
    const spherical = new THREE.Spherical(
      THREE.MathUtils.lerp(анимация.откуда.radius, анимация.куда.radius, ease),
      THREE.MathUtils.lerp(анимация.откуда.phi, анимация.куда.phi, ease),
      THREE.MathUtils.lerp(анимация.откуда.theta, анимация.куда.theta, ease)
    );
    camera.position.copy(положение.setFromSpherical(spherical).add(controls.target));
    controls.update();
    if (t >= 1) {
      controls.enabled = true;
      движение.current = null;
    } else invalidate();
  });
  return null;
}

export function ModelScene(props: Props) {
  const [firstReady, setFirstReady] = useState(false);
  const emitter = useRef<((point: THREE.Vector3, normal: THREE.Vector3, dirt: Грязь) => void) | null>(null);
  const lineBurstEmitter = useRef<((point: THREE.Vector3, normal: THREE.Vector3) => void) | null>(null);
  const controls = useRef<OrbitControlsImpl | null>(null);
  const onFirstReady = useCallback((ready: boolean) => setFirstReady(ready), []);
  const bg = палитры[props.палитра].фон;
  const initialDistance = useMemo(() => typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 4.6 : 3.4, []);
  return <Canvas shadows className="game-canvas" frameloop="demand" camera={{ position: [0, 0, initialDistance], fov: 38, near: 0.1, far: 30 }} dpr={[1, 1.1]} gl={{ antialias: true, alpha: false }} onCreated={({ gl }) => { gl.outputColorSpace = THREE.SRGBColorSpace; gl.toneMapping = THREE.NoToneMapping; }}>
    <color attach="background" args={[bg]} />
    <ambientLight intensity={props.эффекты ? 0.9 : 0.62} color="#fff5e6" />
    <hemisphereLight color="#fff6e8" groundColor="#ded6c4" intensity={props.эффекты ? 0.95 : 0.52} />
    <directionalLight
      position={[3, 5, 4]}
      intensity={props.эффекты ? 2.1 : 1.15}
      color="#fff2d6"
      castShadow
      shadow-mapSize={[1024, 1024]}
      shadow-camera-near={1}
      shadow-camera-far={15}
      shadow-camera-left={-2.8}
      shadow-camera-right={2.8}
      shadow-camera-top={2.8}
      shadow-camera-bottom={-2.8}
      shadow-bias={-0.0005}
      shadow-normalBias={0.03}
    />
    <directionalLight position={[0, -4, 4]} intensity={props.эффекты ? 1.05 : 0.4} color="#ffe2ba" />
    <directionalLight position={[-4, 1, -2]} intensity={props.эффекты ? 0.85 : 0.4} color="#d0e0cc" />
    <directionalLight position={[-2, -4, -4]} intensity={props.эффекты ? 0.95 : 0.4} color="#f5e6cf" />
    <directionalLight position={[4, -1, -3]} intensity={props.эффекты ? 0.8 : 0.32} color="#e8efe2" />
    <OrbitControls ref={controls} makeDefault enablePan={false} minDistance={2.6} maxDistance={8} minPolarAngle={0.1} maxPolarAngle={Math.PI - 0.1} rotateSpeed={0.7} zoomSpeed={0.65} mouseButtons={{ LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE }} />
    <ВступительныйОблёт готово={firstReady && !!props.startCue} завершено={props.завершено} модельId={props.модель.id} controlsRef={controls} startCue={props.startCue} />
    <Suspense fallback={null}>
      <СценаМоделей key={props.retry} настройки={props} onProgress={props.onProgress} emitter={emitter} lineBurstEmitter={lineBurstEmitter} onFirstReady={onFirstReady} />
      <ЧастицыГрязи emitter={emitter} />
      <ВспышкаЛинийГриба emitter={lineBurstEmitter} />
    </Suspense>
    {props.эффекты && <EffectComposer multisampling={0}><Bloom intensity={0.22} luminanceThreshold={0.85} mipmapBlur /><Vignette eskil={false} offset={0.24} darkness={0.18} /></EffectComposer>}
  </Canvas>;
}
