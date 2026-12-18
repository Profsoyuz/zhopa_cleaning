# Left 3D Dock & Flyover Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Move the bottom model dock to a left-side vertical column of live 3D models that hover-scale, keep their cleaned state, and smoothly fly between their left screen slot and the center workbench `(0,0,0)` on selection with no loading transition screen.

**Architecture:** Extract pure dock transform/animation math (slot projection math, hover scale interpolation, and smooth arc flyover curves) into `src/game/dockLayout.ts` tested with Node 22 (`node --test --experimental-strip-types`). In `src/game/ModelScene.tsx`, load all 4 `models` once inside wrapper `THREE.Group`s (active model first, remaining 3 immediately after), bind non-active wrappers each frame to the center of their left HTML slot buttons via `Vector3.unproject(camera)` so `OrbitControls` never moves the menu, and animate old-to-slot / new-to-center transitions using `frameloop="demand"`. Update `src/ui/App.tsx` and `src/ui/styles.css` to render a calm left-side vertical slot column (active slot unhighlighted, hover tooltip to the right) without bottom center dock clutter.

**Tech Stack:** React 18, TypeScript 5.6, Three.js 0.170, `@react-three/fiber`, Node 22 (`node --test --experimental-strip-types`), Vite 5.

**Spec:** [docs/superpowers/specs/2026-12-18-3d-dock-flyover-design.md](file:///c:/3d_reclowny/docs/superpowers/specs/2026-12-18-3d-dock-flyover-design.md)

## Global Constraints

- Zero new npm dependencies.
- All 4 models stay in the single existing `<Canvas frameloop="demand" />`; no `<View>` or extra WebGL contexts.
- Active slot in the left column stays an unhighlighted calm empty cell (preserves 01–04 order).
- Raycast brushing and progress probes apply strictly to the active centered model; non-active left models update dirt kind/stylization globally and retain their individual cleaned masks and completion state.
- `OrbitControls` rotation/zoom on the center model must not drift or rotate the left-column 3D slots.
- Respect `prefers-reduced-motion: reduce` (instant switch without flyover motion).

## Review Focus

- Switching models rapidly mid-flight (`01 -> 02 -> 03`) must smoothly re-target each model from its current visual transform without snapping or dropping masks/completion state.
- `OrbitControls` rotation or zoom while models sit in left slots must keep left models aligned with HTML slots (`unproject` uses updated `camera.matrixWorldInverse` / `projectionMatrixInverse`).
- Brushing/raycasting during or immediately after a flyover must hit only the active centered model and never paint an inactive slot model.
- `uDirtKind`, `uStyle`, and `uForceClean` must reflect global settings (`слизь/пыль`, `стилизация`) on all 4 models while keeping `uForceClean` per-model (`completedModels` / `progressByModel`).
- Narrow/split-screen layouts (`max-width: 1120px`) must keep the left 3D column clear of `.object-heading` (top-left) and `.gesture-hint` (bottom-left).

---

### Task 1: Pure Flyover & Slot Transform Math

**Files:**
- Create: `src/game/dockLayout.ts`
- Test: `tests/dockLayout.test.ts`

**Interfaces:**
- Produces:
  - `export type Величина3 = { x: number; y: number; z: number };`
  - `export type ТрансформацияСлота = { position: Величина3; scale: number; rotationY: number; rotationX: number };`
  - `export function экранВМирСлота(slotRect: { left: number; top: number; width: number; height: number }, canvasRect: { left: number; top: number; width: number; height: number }, cameraPos: Величина3, unproject: (ndcX: number, ndcY: number) => Величина3, distanceFromCamera?: number): Величина3;`
  - `export function целевойМасштабСлота(hovered: boolean): number;`
  - `export function интерполироватьПерелёт(from: ТрансформацияСлота, to: ТрансформацияСлота, rawT: number, arcLift?: number): ТрансформацияСлота;`

- [ ] **Step 1: Write failing tests in `tests/dockLayout.test.ts`**

Test:
1. `экранВМирСлота` maps the center of `slotRect` into NDC `[-1..1]` and places the world point at exact `distanceFromCamera` along the ray from `cameraPos` (returning `{ x: 0, y: 0, z: 0 }` fallback if `canvasRect.width <= 0` or `height <= 0`).
2. `целевойМасштабСлота` returns `0.155` when not hovered and larger `0.205` when hovered.
3. `интерполироватьПерелёт` clamps `rawT` to `[0, 1]`, returns exact `from` at `t <= 0`, exact `to` at `t >= 1`, and adds smooth arc lift (`sin(pi * ease) * arcLift`) on `z` (and eased `position`, `scale`, `rotation`) at `t = 0.5`.

- [ ] **Step 2: Run test to verify it fails**

Run: `node --test --experimental-strip-types tests/dockLayout.test.ts`
Expected: FAIL with module not found (`src/game/dockLayout.ts`).

- [ ] **Step 3: Implement `src/game/dockLayout.ts`**

Implement `экранВМирСлота`, `целевойМасштабСлота`, and `интерполироватьПерелёт` using pure TypeScript math (`ease = 1 - (1 - t) ** 3`).

- [ ] **Step 4: Run test to verify it passes**

Run: `node --test --experimental-strip-types tests/dockLayout.test.ts`
Expected: PASS (3/3 tests pass, exit code 0).

---

### Task 2: Left HTML Slot Column UI (`App.tsx` & `styles.css`)

**Files:**
- Modify: `src/ui/App.tsx:24-116`
- Modify: `src/ui/styles.css:24-28,68-80`

**Interfaces:**
- Consumes from `ModelSceneProps`: passes `slotElements`, `hoveredModelId`, `onHoverModel`, and `completedModelIds` (or `progressByModel`) alongside existing props.
- Produces: left vertical `.model-shelf` `<nav>` containing 4 `.model-slot` buttons with refs collected by `id`, unhighlighted `.model-slot.active` empty frame, hover tooltip `.slot-label` to the right, and subtle completion dot when `progress >= ПОРОГ_ЗАВЕРШЕНИЯ`.

- [ ] **Step 1: Update `src/ui/App.tsx`**

- Track `hoveredId` (`useState<string | null>(null)`), `slotRefs` (`useRef<Record<string, HTMLButtonElement | null>>({})`), and `completedIds` derived from `progressByModel` + live `progress` so completion state stays reactive.
- Replace `<nav className="model-dock">` with `<nav className="model-shelf" aria-label="Выбор предмета">` positioned on the left, rendering one `<button>` per model (`ref={(el) => { slotRefs.current[item.id] = el; }}`) with no persistent text inside the active empty slot, a quiet completion dot `.slot-done` when finished, and `.slot-tooltip` shown on hover/focus (`!active`) to the right.
- Keep `onMouseEnter` / `onMouseLeave` / `onFocus` / `onBlur` updating `hoveredId`, and pass `slotRefs`, `hoveredModelId`, and `progressByModel` (or `completedIds`) into `<ModelScene />`.

- [ ] **Step 2: Style `.model-shelf` and responsive layout in `src/ui/styles.css`**

- Replace `.model-dock` styles with `.model-shelf` (`position: absolute; left: 4.5%; top: 50%; transform: translateY(-44%); display: flex; flex-direction: column; gap: 10px; z-index: 2;`).
- Style `.model-slot` (`width: 66px; height: 66px; border-radius: 14px; border: 1px solid #f4f0e5c8; background: #f8f6ed94;`), `.model-slot.active` (calm unhighlighted empty cell: subtle muted border `#d9ded0a6`, `background: #f8f6ed44`, no bright accent glow), hover state, `.slot-tooltip` floating smoothly to the right, and narrow-screen adjustments (`@media (max-width: 1120px)` and `@media (max-height: 740px)`).

---

### Task 3: Multi-Model Scene, Priority Loader, Screen-Anchored Slots & Flyover (`ModelScene.tsx`)

**Files:**
- Modify: `src/game/ModelScene.tsx`

**Interfaces:**
- Consumes: `dockLayout.ts` helpers, `models` array from `./models`, `slotRefs`, `hoveredModelId`, and per-model completion state from `App.tsx`.
- Produces: unified `<Canvas>` holding all 4 model wrappers (`THREE.Group`) with priority loading, per-model probes/materials/completion tracking, per-frame `unproject` slot positioning + hover zoom + flyover animation, and active-only brushing/raycasting.

- [ ] **Step 1: Add priority multi-model loader and per-model registry in `ModelScene.tsx`**

- Load `props.модель` first; once ready, trigger loading of the remaining `models` so all 4 `THREE.Object3D` instances live in `loadedModels` (`Map<string, LoadedModelEntry>`, where each entry stores `wrapper: THREE.Group`, `root: THREE.Object3D`, `probes: Пробник[]`, `materials: THREE.Material[]`, `cleanedCount: number`).
- Dispose all loaded models on `ModelScene` unmount (`очиститьОбъект`).
- Apply global `обновитьГрязь` (`грязь`, `стилизация`) across **all** loaded models when settings change, and apply `установитьЗавершение(entry.materials, isDone)` per model (`completedIds` / `progress >= ПОРОГ_ЗАВЕРШЕНИЯ`).

- [ ] **Step 2: Animate wrappers between left HTML slots and `(0,0,0)` in `useFrame`**

- Store per-model visual animation state (`currentTransform`, `flyStart`, `flyFrom`, `lastActiveState`, `hoverScale`).
- On `модель.id` change: snapshot each changing model's current transform (`wrapper.position`, `wrapper.scale.x`, `wrapper.rotation.x/y`) as `flyFrom` and animate over `520ms` (`0ms` if `prefers-reduced-motion`) using `интерполироватьПерелёт` — old model back to its left slot, new model to `{ position: {x:0,y:0,z:0}, scale: 1, rotationX: 0, rotationY: 0 }`.
- For non-active models in slots: compute world position from `slotRefs.current[id].getBoundingClientRect()` and `gl.domElement.getBoundingClientRect()` via `экранВМирСлота`, smoothly lerp `hoverScale` toward `целевойМасштабСлота(hoveredModelId === id)` and subtly tilt/turn (`rotationY: 0.48 + (hovered ? 0.25 : 0)`), keeping `camera.updateMatrixWorld()` / `unproject` accurate after `OrbitControls` moves. Call `invalidate()` only while any flyover or hover scale lerp is in progress.

- [ ] **Step 3: Scope brushing, `Тест %`, reset, and intro/finish camera to the active entry**

- Raycaster and `dab()` intersect **only** `activeEntry.root`.
- Switching models updates `onProgress` immediately from the selected model's `probes` without resetting or triggering `playFinish` for already-completed models (`completedModels` set still cleared only on Reset or `< 90` in `Тест %`).
- Keep `ВступительныйОблёт` running once at initial load, and final 90% camera fly-out when a model finishes.

- [ ] **Step 4: Verify unit tests and production build**

Run:
- `node --test --experimental-strip-types tests/dockLayout.test.ts` (Expected: 3/3 PASS)
- `npm run build` (Expected: `tsc -b && vite build` exits 0 with zero errors)
