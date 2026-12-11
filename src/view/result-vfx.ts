import type { EntityHandle, World } from '@forgeax/engine/ecs';
import { createMeshBuilder } from '@forgeax/engine/geometry';
import type { EngineContextServices } from '@forgeax/engine/plugin';
import { Camera, MeshFilter, MeshRenderer, Points, PointShapeValue, PointSizeUnitsValue } from '@forgeax/engine/render';
import { ChildOf, Name, Transform } from '@forgeax/engine/scene';
import { RESULT_VFX_PACKAGE_ID } from '../../assets/result-vfx.pack.ts';
import { assetGuid, PACKAGE_IDS } from '../../assets/shared/asset-refs.ts';
import type { Point } from '../data/ship.ts';
import type { SalvagePlayer } from './types.ts';
import type { DiveRenderWarmup } from './dive-render-warmup.ts';

type Assets = NonNullable<EngineContextServices['assets']>;
type Quat = [number, number, number, number];

interface PlanarCube {
  entity: EntityHandle;
  active: boolean;
  kind: 'water' | 'shock';
  age: number;
  delay: number;
  life: number;
  // Water curtain radial planar motion (camera-local XY plane, zero buoyancy)
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  drag: number;
  size: number;
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  // Shockwave ring parameters (camera-local XY plane facing viewer)
  angle: number;
  startR: number;
  reach: number;
  aspectX: number;
  growTime: number;
  scaleX: number;
  scaleY: number;
  scaleZ: number;
}

interface PlanarParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  drag: number;
  age: number;
  delay: number;
  life: number;
  size0: number;
  size1: number;
  r: number;
  g: number;
  b: number;
  alpha: number;
  fadeExp: number;
}

const VEIL_Z = -2.6;
// Place veil entity transform slightly behind max cube Euclidean distance while keeping
// actual quad vertices at camera-local z = VEIL_Z (-2.6m) so transparent distance sort
// always draws the veil strictly behind all z=-2.2 cubes and z=-2.1 particles.
const VEIL_SORT_Z = -4.0;
const VEIL_LOCAL_Z = VEIL_Z - VEIL_SORT_Z;
const VEIL_COLOR: Point = [0.003, 0.010, 0.022];
const VEIL_MAX_ALPHA = 0.34;
const VEIL_DELAY = 0.14;
const VEIL_IN_DUR = 0.62;
const VEIL_CURTAIN_START = 2.80;
const VEIL_OUT_DUR = 0.96;

const PLANE_Z = -2.2;
const PARTICLE_Z = -2.1;
const DEFAULT_FOV = (60 * Math.PI) / 180;
const VIEW_ASPECT = 16 / 9;
const HIDDEN_POS: Point = [0, 0, 5];
const HIDDEN_SCALE: Point = [0.0001, 0.0001, 0.0001];
const IDENTITY: Quat = [0, 0, 0, 1];
const WATER_CUBE_COUNT = 40;
const SHOCK_RING_CUBES = 24;
const SHOCK_RING_COUNT = 2;
const PARTICLE_CAPACITY = 112;

export const RESULT_VFX_BOUNDS = {
  veilZ: VEIL_Z,
  planeZ: PLANE_Z,
  particleZ: PARTICLE_Z,
  viewAspect: VIEW_ASPECT,
  successOuterMin: 0.72,
  successOuterMax: 0.80,
  successParticleMax: 0.82,
  rescueRing0Ratio: 0.54,
  rescueRing1Ratio: 0.64,
  rescueRingAspectX: 1.24,
  rescueParticleMax: 0.68,
  rescueParticleAspectX: 1.28,
} as const;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeOutCubic = (t: number) => 1 - (1 - clamp01(t)) ** 3;
const smoothstep = (t: number) => {
  const u = clamp01(t);
  return u * u * (3 - 2 * u);
};
const srgbBoost = (hex: number, boost = 1): Point => {
  const ch = (shift: number) => {
    const c = ((hex >> shift) & 255) / 255;
    return (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4) * boost;
  };
  return [ch(16), ch(8), ch(0)];
};

export function computeViewportHalfExtents(fovRad: number, planeZ: number, aspect = VIEW_ASPECT): { halfW: number; halfH: number } {
  const halfH = Math.abs(planeZ) * Math.tan(fovRad * 0.5);
  return { halfW: halfH * aspect, halfH };
}

export function computeVeilAlpha(elapsedSec: number): number {
  if (elapsedSec <= VEIL_DELAY) return 0;
  const inEnd = VEIL_DELAY + VEIL_IN_DUR;
  if (elapsedSec < inEnd) return VEIL_MAX_ALPHA * easeOutCubic((elapsedSec - VEIL_DELAY) / VEIL_IN_DUR);
  if (elapsedSec <= VEIL_CURTAIN_START) return VEIL_MAX_ALPHA;
  const outEnd = VEIL_CURTAIN_START + VEIL_OUT_DUR;
  if (elapsedSec < outEnd) return VEIL_MAX_ALPHA * (1 - easeOutCubic((elapsedSec - VEIL_CURTAIN_START) / VEIL_OUT_DUR));
  return 0;
}

// 高饱和清透线性色板（对齐战斗试验场水泡/红警色感）
const WATER_ICE: Point = srgbBoost(0xDCF8FF, 1.24);
const WATER_CYAN: Point = srgbBoost(0x5CE6FF, 1.32);
const WATER_SKY: Point = srgbBoost(0x28BFFF, 1.35);
const RED_BRIGHT: Point = srgbBoost(0xFF8CA3, 1.28);
const RED_MAIN: Point = srgbBoost(0xFF2855, 1.38);
const RED_DEEP: Point = srgbBoost(0xD8143E, 1.26);

function eulerQuat(rx: number, ry: number, rz: number): Quat {
  const cx = Math.cos(rx * 0.5), sx = Math.sin(rx * 0.5);
  const cy = Math.cos(ry * 0.5), sy = Math.sin(ry * 0.5);
  const cz = Math.cos(rz * 0.5), sz = Math.sin(rz * 0.5);
  return [
    sx * cy * cz - cx * sy * sz,
    cx * sy * cz + sx * cy * sz,
    cx * cy * sz - sx * sy * cz,
    cx * cy * cz + sx * sy * sz,
  ];
}

function zQuat(angle: number): Quat {
  return [0, 0, Math.sin(angle * 0.5), Math.cos(angle * 0.5)];
}

/** 确定性伪随机，保证每次爆发分布饱满均匀且可复现。 */
function seeded(seed: number): () => number {
  let s = (seed >>> 0) || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

/**
 * 结算开场 3D 相机前景平面体素特效（挂在相机下，严格在垂直于视线的 XY 平面内扩散，无上升/漂移）：
 * - 压暗幕布 Quad（z = -2.6m）：位于 3D 海底世界正前方、3D 体素特效正后方，与 UI 退幕同节奏平滑淡入淡出；
 * - 撤离成功（方案 A）：半透明海蓝/青白环状体素水幕 + 硬边方形微泡平面径向散开（无镜头震动，严格收紧在视野内）；
 * - 紧急救援（方案 C）：红色潜航傀同源 2 圈面向屏幕的 3D 体素冲击波环 + 红白硬边微粒平面散开（严格收紧在视野内）。
 */
export async function createResultVfx3D(world: World, assets: Assets, camera: EntityHandle, warmup?: DiveRenderWarmup) {
  if (typeof assets.create !== 'function' || typeof assets.writeRange !== 'function') {
    return { step() {}, clear() {}, dispose() {} };
  }
  type MeshHandle = ReturnType<Awaited<ReturnType<typeof assets.load<'mesh'>>>['unwrap']>;
  type MatHandle = ReturnType<Awaited<ReturnType<typeof assets.load<'material'>>>['unwrap']>;
  const handles: number[] = [];
  const entities: EntityHandle[] = [];
  const keep = <T extends number>(handle: T): T => { handles.push(handle); return handle; };
  const loadMat = async (key: string): Promise<MatHandle> =>
    keep((await assets.load(assetGuid(RESULT_VFX_PACKAGE_ID, `material/${key}`), 'material')).unwrap());

  const boxMesh: MeshHandle = keep((await assets.load(assetGuid(PACKAGE_IDS.geometry, 'mesh/box'), 'mesh')).unwrap());
  const waterMats: readonly MatHandle[] = [
    await loadMat('result-water-sea'),
    await loadMat('result-water-foam'),
    await loadMat('result-water-deep'),
  ];
  const redMats: readonly MatHandle[] = [
    await loadMat('result-red-core'),
    await loadMat('result-red-deep'),
    await loadMat('result-red-bright'),
  ];
  const dropletMat = await loadMat('result-droplets');
  const veilMat = await loadMat('result-ocean-veil');

  const readCameraLens = (): { fov: number; aspect: number } => {
    if (!world.hasComponent(camera, Camera)) return { fov: DEFAULT_FOV, aspect: VIEW_ASPECT };
    const camResult = world.get(camera, Camera);
    if (!camResult.ok) return { fov: DEFAULT_FOV, aspect: VIEW_ASPECT };
    const rawFov = camResult.value.fov;
    const rawAspect = camResult.value.aspect;
    return {
      fov: Number.isFinite(rawFov) && rawFov > 0 && rawFov < Math.PI ? rawFov : DEFAULT_FOV,
      aspect: Number.isFinite(rawAspect) && rawAspect > 0 ? rawAspect : VIEW_ASPECT,
    };
  };

  // 3D 海底压暗幕布 Quad（z = -2.6m，严格位于水块 z=-2.2m 与粒子 z=-2.1m 的正后方）
  const veilPositions = new Float32Array(12);
  const veilNormals = new Float32Array([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1]);
  const veilColors = new Float32Array([
    VEIL_COLOR[0], VEIL_COLOR[1], VEIL_COLOR[2], 0,
    VEIL_COLOR[0], VEIL_COLOR[1], VEIL_COLOR[2], 0,
    VEIL_COLOR[0], VEIL_COLOR[1], VEIL_COLOR[2], 0,
    VEIL_COLOR[0], VEIL_COLOR[1], VEIL_COLOR[2], 0,
  ]);
  const writeVeilQuadPositions = (w: number, h: number) => {
    veilPositions.set([
      -w, -h, VEIL_LOCAL_Z,
      w, -h, VEIL_LOCAL_Z,
      w, h, VEIL_LOCAL_Z,
      -w, h, VEIL_LOCAL_Z,
    ]);
  };
  writeVeilQuadPositions(6, 4);
  const veilBuilder = createMeshBuilder();
  veilBuilder.appendVertices({ position: veilPositions, normal: veilNormals, color: veilColors }).unwrap();
  veilBuilder.appendIndices([0, 1, 2, 0, 2, 3]).unwrap();
  veilBuilder.addSubmesh({ indexOffset: 0, indexCount: 6, topology: 'triangle-list', materialSlot: 0 }).unwrap();
  const veilMesh = keep(assets.create(veilBuilder.build().unwrap()).unwrap());
  if (warmup) {
    for (const [i, material] of [...waterMats, ...redMats].entries()) warmup.mesh(`result-cube-${i}`, boxMesh, [material]);
    warmup.points('result-droplets', dropletMat);
    // Use the live veil's layout with nonzero alpha, leaving its dormant buffer alone.
    const builder = createMeshBuilder();
    const colors = veilColors.map((value, index) => index % 4 === 3 ? 0.5 : value);
    builder.appendVertices({ position: veilPositions, normal: veilNormals, color: colors }).unwrap();
    builder.appendIndices([0, 1, 2, 0, 2, 3]).unwrap();
    builder.addSubmesh({ indexOffset: 0, indexCount: 6, topology: 'triangle-list', materialSlot: 0 }).unwrap();
    warmup.mesh('result-veil', keep(assets.create(builder.build().unwrap()).unwrap()), [veilMat]);
  }
  const veilEntity = world.spawn(
    { component: Name, data: { value: 'result-ocean-veil-3d' } },
    { component: ChildOf, data: { parent: camera } },
    { component: Transform, data: { pos: [...HIDDEN_POS], quat: [...IDENTITY], scale: [...HIDDEN_SCALE] } },
    { component: MeshFilter, data: { assetHandle: veilMesh } },
    { component: MeshRenderer, data: { materials: [veilMat] } },
  ).unwrap();
  entities.push(veilEntity);

  const spawnChildCube = (name: string, mat: MatHandle): EntityHandle => {
    const entity = world.spawn(
      { component: Name, data: { value: name } },
      { component: ChildOf, data: { parent: camera } },
      { component: Transform, data: { pos: [...HIDDEN_POS], quat: [...IDENTITY], scale: [...HIDDEN_SCALE] } },
      { component: MeshFilter, data: { assetHandle: boxMesh } },
      { component: MeshRenderer, data: { materials: [mat] } },
    ).unwrap();
    entities.push(entity);
    return entity;
  };

  const makeCube = (entity: EntityHandle, kind: 'water' | 'shock'): PlanarCube => ({
    entity, active: false, kind, age: 0, delay: 0, life: 1,
    x: 0, y: 0, z: PLANE_Z, vx: 0, vy: 0, drag: 2.5, size: 0.2,
    rx: 0, ry: 0, rz: 0, vrx: 0, vry: 0, vrz: 0,
    angle: 0, startR: 0.2, reach: 1.0, aspectX: 1.24, growTime: 0.7, scaleX: 1, scaleY: 1, scaleZ: 1,
  });

  const waterCubes: PlanarCube[] = Array.from({ length: WATER_CUBE_COUNT }, (_, i) => {
    const mat = i % 5 === 0 ? waterMats[1] : i % 3 === 0 ? waterMats[2] : waterMats[0];
    return makeCube(spawnChildCube(`result-water-${i}`, mat), 'water');
  });
  const shockCubes: PlanarCube[] = Array.from({ length: SHOCK_RING_CUBES * SHOCK_RING_COUNT }, (_, i) => {
    const mat = i % 4 === 0 ? redMats[2] : i % 2 === 0 ? redMats[0] : redMats[1];
    return makeCube(spawnChildCube(`result-shock-${i}`, mat), 'shock');
  });

  // 硬边方形粒子云：挂在相机原点，粒子坐标直接处于相机局部 XY 平面。
  const positions = new Float32Array(PARTICLE_CAPACITY * 3);
  const colors = new Float32Array(PARTICLE_CAPACITY * 4);
  const sizes = new Float32Array(PARTICLE_CAPACITY * 2);
  const cloudGeo = createMeshBuilder({
    attributes: { position: positions, color: colors, uv1: sizes },
    submeshes: [{ topology: 'point-list' }],
  }).build().unwrap();
  const cloudMesh = keep(assets.create(cloudGeo).unwrap());
  const cloudEntity = world.spawn(
    { component: Name, data: { value: 'result-vfx-particles' } },
    { component: ChildOf, data: { parent: camera } },
    { component: Transform, data: { pos: [0, 0, 0], quat: [...IDENTITY], scale: [1, 1, 1] } },
    { component: MeshFilter, data: { assetHandle: cloudMesh } },
    { component: MeshRenderer, data: { materials: [dropletMat] } },
    { component: Points, data: { size: 1, sizeUnits: PointSizeUnitsValue.world, shape: PointShapeValue.square } },
  ).unwrap();
  entities.push(cloudEntity);

  const particles: PlanarParticle[] = Array.from({ length: PARTICLE_CAPACITY }, () => ({
    x: 0, y: 0, z: PARTICLE_Z, vx: 0, vy: 0, drag: 2.6,
    age: 0, delay: 0, life: 1, size0: 0.05, size1: 0.015, r: 1, g: 1, b: 1, alpha: 0.9, fadeExp: 1.1,
  }));
  let aliveParticles = 0;
  let uploadedParticles = 0;
  let lastCueId = 0;
  let veilArmed = false;
  let veilDismissed = false;
  let veilElapsed = 0;
  let veilVisible = false;
  let uploadedVeilAlpha = -1;
  let uploadedVeilW = 0;
  let uploadedVeilH = 0;

  function hideVeil() {
    if (!veilVisible && uploadedVeilAlpha <= 0) return;
    veilVisible = false;
    uploadedVeilAlpha = 0;
    for (let i = 3; i < 16; i += 4) veilColors[i] = 0;
    assets.writeRange(veilMesh, [{ attribute: 'color', first: 0, values: veilColors }]).unwrap();
    world.set(veilEntity, Transform, { pos: [...HIDDEN_POS], quat: [...IDENTITY], scale: [...HIDDEN_SCALE] }).unwrap();
  }

  function syncVeil(alpha: number, fov: number, aspect: number) {
    if (alpha <= 0.0005) {
      hideVeil();
      return;
    }
    const { halfH } = computeViewportHalfExtents(fov, VEIL_Z, Math.max(aspect, VIEW_ASPECT));
    const quadH = halfH * 1.25;
    const quadW = quadH * Math.max(aspect, VIEW_ASPECT);
    const sizeChanged = Math.abs(quadW - uploadedVeilW) > 0.01 || Math.abs(quadH - uploadedVeilH) > 0.01;
    const alphaChanged = Math.abs(alpha - uploadedVeilAlpha) > 0.001;
    if (!veilVisible) {
      veilVisible = true;
      world.set(veilEntity, Transform, { pos: [0, 0, VEIL_SORT_Z], quat: [...IDENTITY], scale: [1, 1, 1] }).unwrap();
    }
    if (sizeChanged || alphaChanged) {
      const ranges: Array<{ attribute: 'position' | 'color'; first: number; values: Float32Array }> = [];
      if (sizeChanged) {
        writeVeilQuadPositions(quadW, quadH);
        uploadedVeilW = quadW;
        uploadedVeilH = quadH;
        ranges.push({ attribute: 'position', first: 0, values: veilPositions });
      }
      if (alphaChanged || sizeChanged) {
        for (let i = 3; i < 16; i += 4) veilColors[i] = alpha;
        uploadedVeilAlpha = alpha;
        ranges.push({ attribute: 'color', first: 0, values: veilColors });
      }
      assets.writeRange(veilMesh, ranges).unwrap();
    }
  }

  function hideCube(cube: PlanarCube) {
    cube.active = false;
    world.set(cube.entity, Transform, { pos: [...HIDDEN_POS], quat: [...IDENTITY], scale: [...HIDDEN_SCALE] }).unwrap();
  }

  function flushParticles() {
    const count = Math.max(uploadedParticles, aliveParticles);
    if (count === 0) return;
    if (aliveParticles < count) {
      colors.fill(0, aliveParticles * 4, count * 4);
      sizes.fill(0, aliveParticles * 2, count * 2);
    }
    assets.writeRange(cloudMesh, [
      { attribute: 'position', first: 0, values: positions.subarray(0, count * 3) },
      { attribute: 'color', first: 0, values: colors.subarray(0, count * 4) },
      { attribute: 'uv1', first: 0, values: sizes.subarray(0, count * 2) },
    ]).unwrap();
    uploadedParticles = aliveParticles;
  }

  function clearVfx() {
    for (const cube of waterCubes) if (cube.active) hideCube(cube);
    for (const cube of shockCubes) if (cube.active) hideCube(cube);
    if (aliveParticles > 0 || uploadedParticles > 0) {
      aliveParticles = 0;
      flushParticles();
    }
  }

  function clear() {
    clearVfx();
    veilArmed = false;
    veilElapsed = 0;
    hideVeil();
  }

  function spawnParticle(spec: Omit<PlanarParticle, 'age'>) {
    if (aliveParticles >= PARTICLE_CAPACITY) return;
    const p = particles[aliveParticles++];
    Object.assign(p, spec, { age: 0 });
  }

  function triggerSuccess(seed: number) {
    clearVfx();
    const { fov } = readCameraLens();
    const { halfW, halfH } = computeViewportHalfExtents(fov, PLANE_Z, VIEW_ASPECT);
    const { halfW: pHalfW, halfH: pHalfH } = computeViewportHalfExtents(fov, PARTICLE_Z, VIEW_ASPECT);
    const sizeScale = halfH / 1.54;
    const rand = seeded(seed * 73 + 17);
    // 两层同心环状水幕：严格沿相机 XY 平面径向散开，最终落点 = startR + speed / drag 数学封顶在屏内安全区。
    const outerCount = 24;
    for (let i = 0; i < WATER_CUBE_COUNT; i++) {
      const cube = waterCubes[i];
      const isOuter = i < outerCount;
      const ringIdx = isOuter ? i : i - outerCount;
      const ringTotal = isOuter ? outerCount : WATER_CUBE_COUNT - outerCount;
      const a = (ringIdx / ringTotal) * Math.PI * 2 + (isOuter ? 0 : Math.PI / ringTotal) + (rand() - 0.5) * 0.14;
      const startRy = (isOuter ? 0.06 + rand() * 0.03 : 0.035 + rand() * 0.025) * halfH;
      const startRx = startRy * VIEW_ASPECT;
      const targetRatio = isOuter
        ? lerp(RESULT_VFX_BOUNDS.successOuterMin, RESULT_VFX_BOUNDS.successOuterMax, rand())
        : lerp(0.38, 0.56, rand());
      const targetRx = targetRatio * halfW;
      const targetRy = targetRatio * halfH;
      const drag = isOuter ? 2.45 + rand() * 0.35 : 2.65 + rand() * 0.35;
      cube.active = true;
      cube.age = 0;
      cube.delay = isOuter ? rand() * 0.04 : 0.07 + rand() * 0.05;
      cube.life = isOuter ? 1.65 + rand() * 0.45 : 1.45 + rand() * 0.40;
      cube.x = Math.cos(a) * startRx;
      cube.y = Math.sin(a) * startRy;
      cube.z = PLANE_Z + (rand() - 0.5) * 0.06;
      cube.vx = Math.cos(a) * (targetRx - startRx) * drag;
      cube.vy = Math.sin(a) * (targetRy - startRy) * drag;
      cube.drag = drag;
      cube.size = (isOuter ? 0.14 + rand() * 0.08 : 0.10 + rand() * 0.05) * sizeScale;
      cube.rx = rand() * Math.PI * 2;
      cube.ry = rand() * Math.PI * 2;
      cube.rz = rand() * Math.PI * 2;
      cube.vrx = (rand() - 0.5) * 3.2;
      cube.vry = (rand() - 0.5) * 3.2;
      cube.vrz = (rand() - 0.5) * 3.2;
    }
    // 96 颗硬边冰白/电青方粒，在同一屏幕平面内向周边径向散开，最大落点 <= 0.82 × halfW / halfH。
    const particleCount = 96;
    for (let i = 0; i < particleCount; i++) {
      const a = (i / particleCount) * Math.PI * 2 + (rand() - 0.5) * 0.12;
      const fast = i % 3 !== 0;
      const startRy = (0.03 + rand() * 0.05) * pHalfH;
      const startRx = startRy * VIEW_ASPECT;
      const targetRatio = fast
        ? lerp(0.54, RESULT_VFX_BOUNDS.successParticleMax, rand())
        : lerp(0.24, 0.52, rand());
      const targetRx = targetRatio * pHalfW;
      const targetRy = targetRatio * pHalfH;
      const drag = fast ? 2.55 + rand() * 0.4 : 2.35 + rand() * 0.35;
      const tone = i % 5 === 0 ? WATER_ICE : i % 2 === 0 ? WATER_CYAN : WATER_SKY;
      spawnParticle({
        x: Math.cos(a) * startRx,
        y: Math.sin(a) * startRy,
        z: PARTICLE_Z + (rand() - 0.5) * 0.03,
        vx: Math.cos(a) * (targetRx - startRx) * drag,
        vy: Math.sin(a) * (targetRy - startRy) * drag,
        drag,
        delay: rand() * 0.08,
        life: 1.35 + rand() * 0.65,
        size0: (fast ? 0.044 + rand() * 0.030 : 0.028 + rand() * 0.022) * sizeScale,
        size1: (0.012 + rand() * 0.010) * sizeScale,
        r: tone[0], g: tone[1], b: tone[2],
        alpha: 0.94,
        fadeExp: 1.15,
      });
    }
  }

  function triggerRescue(seed: number) {
    clearVfx();
    const { fov } = readCameraLens();
    const { halfH } = computeViewportHalfExtents(fov, PLANE_Z, VIEW_ASPECT);
    const { halfH: pHalfH } = computeViewportHalfExtents(fov, PARTICLE_Z, VIEW_ASPECT);
    const sizeScale = halfH / 1.54;
    const rand = seeded(seed * 97 + 31);
    // 方案 C：潜航傀同源 2 圈红色 3D 体素冲击波环（面向屏幕 XY 平面外扩，收敛于 0.54 / 0.64 × halfH）。
    for (let ring = 0; ring < SHOCK_RING_COUNT; ring++) {
      const reach = (ring === 0 ? RESULT_VFX_BOUNDS.rescueRing0Ratio : RESULT_VFX_BOUNDS.rescueRing1Ratio) * halfH;
      const startR = (ring === 0 ? 0.08 : 0.095) * halfH;
      const delay = ring === 0 ? 0 : 0.19;
      const growTime = ring === 0 ? 0.68 : 0.78;
      const life = ring === 0 ? 1.48 : 1.62;
      const z = PLANE_Z + (ring === 0 ? 0 : 0.04);
      for (let i = 0; i < SHOCK_RING_CUBES; i++) {
        const cube = shockCubes[ring * SHOCK_RING_CUBES + i];
        const a = (i / SHOCK_RING_CUBES) * Math.PI * 2 + (ring === 1 ? Math.PI / SHOCK_RING_CUBES : 0);
        cube.active = true;
        cube.age = 0;
        cube.delay = delay;
        cube.life = life;
        cube.z = z;
        cube.angle = a;
        cube.startR = startR;
        cube.reach = reach;
        cube.aspectX = RESULT_VFX_BOUNDS.rescueRingAspectX;
        cube.growTime = growTime;
        cube.size = (0.085 + 0.026 * ((i * 7 + ring * 3) % 3)) * sizeScale;
        cube.scaleX = 0.76;
        cube.scaleY = 1.44;
        cube.scaleZ = 0.85;
      }
    }
    // 68 颗硬边红色/浅红方微粒，严格在屏幕平面内向周边散开，最大落点 <= 0.68 × halfH。
    const particleCount = 68;
    for (let i = 0; i < particleCount; i++) {
      const a = (i / particleCount) * Math.PI * 2 + (rand() - 0.5) * 0.14;
      const aspectX = RESULT_VFX_BOUNDS.rescueParticleAspectX;
      const startR = (0.04 + rand() * 0.06) * pHalfH;
      const targetR = lerp(0.28, RESULT_VFX_BOUNDS.rescueParticleMax, rand()) * pHalfH;
      const drag = 2.7 + rand() * 0.4;
      const speed = (targetR - startR) * drag;
      const tone = i % 5 === 0 ? RED_BRIGHT : i % 2 === 0 ? RED_MAIN : RED_DEEP;
      spawnParticle({
        x: Math.cos(a) * startR * aspectX,
        y: Math.sin(a) * startR,
        z: PARTICLE_Z + (rand() - 0.5) * 0.03,
        vx: Math.cos(a) * speed * aspectX,
        vy: Math.sin(a) * speed,
        drag,
        delay: (i % 4) * 0.025,
        life: 1.25 + rand() * 0.55,
        size0: (0.038 + rand() * 0.026) * sizeScale,
        size1: (0.011 + rand() * 0.008) * sizeScale,
        r: tone[0], g: tone[1], b: tone[2],
        alpha: 0.94,
        fadeExp: 1.15,
      });
    }
  }

  function step(player: SalvagePlayer, dt: number) {
    if (player.session.screen !== 'result') {
      veilDismissed = false;
      clear();
      return;
    }
    const cue = player.resultVfxCue;
    if (cue && cue.id !== lastCueId) {
      lastCueId = cue.id;
      if (cue.outcome === 'clear') {
        veilDismissed = true;
        clear();
        return;
      } else if (cue.outcome === 'success') triggerSuccess(cue.id);
      else triggerRescue(cue.id);
    }

    if (player.resultBackdropActive && !veilDismissed) {
      if (!veilArmed) {
        veilArmed = true;
        veilElapsed = 0;
      }
      const { fov, aspect } = readCameraLens();
      syncVeil(computeVeilAlpha(veilElapsed), fov, aspect);
      veilElapsed += dt;
    } else {
      veilArmed = false;
      veilElapsed = 0;
      hideVeil();
    }

    for (const cube of waterCubes) {
      if (!cube.active) continue;
      if (cube.delay > 0) {
        cube.delay -= dt;
        continue;
      }
      cube.age += dt;
      if (cube.age >= cube.life) {
        hideCube(cube);
        continue;
      }
      const damp = Math.exp(-cube.drag * dt);
      cube.vx *= damp;
      cube.vy *= damp;
      cube.x += cube.vx * dt;
      cube.y += cube.vy * dt;
      cube.rx += cube.vrx * dt;
      cube.ry += cube.vry * dt;
      cube.rz += cube.vrz * dt;
      const grow = 1 - (1 - clamp01(cube.age / 0.16)) ** 3;
      const fade = 1 - smoothstep((cube.age - cube.life * 0.34) / (cube.life * 0.66));
      const s = Math.max(0.0001, cube.size * grow * fade);
      world.set(cube.entity, Transform, {
        pos: [cube.x, cube.y, cube.z],
        quat: eulerQuat(cube.rx, cube.ry, cube.rz),
        scale: [s, s, s],
      }).unwrap();
    }

    for (const cube of shockCubes) {
      if (!cube.active) continue;
      if (cube.delay > 0) {
        cube.delay -= dt;
        continue;
      }
      cube.age += dt;
      if (cube.age >= cube.life) {
        hideCube(cube);
        continue;
      }
      // 三次方缓出外扩 + 尾段平滑缩退淡出（与大铁人 shockwave 同源）
      const grow = 1 - (1 - clamp01(cube.age / cube.growTime)) ** 3;
      const radius = cube.startR + (cube.reach - cube.startR) * grow;
      const fadeIn = clamp01(cube.age / 0.08);
      const fadeOut = 1 - clamp01((cube.age - cube.growTime * 0.72) / (cube.life - cube.growTime * 0.72));
      const s = Math.max(0.0001, cube.size * fadeIn * fadeOut);
      const x = Math.cos(cube.angle) * radius * cube.aspectX;
      const y = Math.sin(cube.angle) * radius;
      world.set(cube.entity, Transform, {
        pos: [x, y, cube.z],
        quat: zQuat(cube.angle),
        scale: [s * cube.scaleX, s * cube.scaleY, s * cube.scaleZ],
      }).unwrap();
    }

    if (aliveParticles > 0 || uploadedParticles > 0) {
      for (let i = aliveParticles - 1; i >= 0; i--) {
        const p = particles[i];
        if (p.delay > 0) {
          p.delay -= dt;
          continue;
        }
        p.age += dt;
        if (p.age >= p.life) {
          aliveParticles--;
          if (i !== aliveParticles) {
            particles[i] = particles[aliveParticles];
            particles[aliveParticles] = p;
          }
          continue;
        }
        const damp = Math.exp(-p.drag * dt);
        p.vx *= damp;
        p.vy *= damp;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
      }
      for (let i = 0; i < aliveParticles; i++) {
        const p = particles[i];
        const i3 = i * 3, i4 = i * 4, i2 = i * 2;
        if (p.delay > 0) {
          positions[i3] = HIDDEN_POS[0];
          positions[i3 + 1] = HIDDEN_POS[1];
          positions[i3 + 2] = HIDDEN_POS[2];
          colors[i4 + 3] = 0;
          sizes[i2] = 0;
          sizes[i2 + 1] = 0;
          continue;
        }
        const u = clamp01(p.age / p.life);
        const fadeIn = clamp01(p.age / 0.06);
        const a = p.alpha * fadeIn * Math.pow(1 - u, p.fadeExp);
        positions[i3] = p.x;
        positions[i3 + 1] = p.y;
        positions[i3 + 2] = p.z;
        colors[i4] = p.r;
        colors[i4 + 1] = p.g;
        colors[i4 + 2] = p.b;
        colors[i4 + 3] = a;
        sizes[i2] = lerp(p.size0, p.size1, u);
        sizes[i2 + 1] = 0;
      }
      flushParticles();
    }
  }

  function dispose() {
    for (const entity of entities) world.despawn(entity);
    entities.length = 0;
    for (const handle of handles.reverse()) assets.release(handle).unwrap();
    handles.length = 0;
  }

  return { step, clear, dispose };
}
