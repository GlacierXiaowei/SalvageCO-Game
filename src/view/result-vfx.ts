import type { EntityHandle, World } from '@forgeax/engine/ecs';
import { createMeshBuilder } from '@forgeax/engine/geometry';
import type { EngineContextServices } from '@forgeax/engine/plugin';
import { MeshFilter, MeshRenderer, Points, PointShapeValue, PointSizeUnitsValue } from '@forgeax/engine/render';
import { ChildOf, Name, Transform } from '@forgeax/engine/scene';
import { RESULT_VFX_PACKAGE_ID } from '../../assets/result-vfx.pack.ts';
import { assetGuid, PACKAGE_IDS } from '../../assets/shared/asset-refs.ts';
import type { Point } from '../data/ship.ts';
import type { SalvagePlayer } from './types.ts';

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

const PLANE_Z = -2.2;
const PARTICLE_Z = -2.1;
const HIDDEN_POS: Point = [0, 0, 5];
const HIDDEN_SCALE: Point = [0.0001, 0.0001, 0.0001];
const IDENTITY: Quat = [0, 0, 0, 1];
const WATER_CUBE_COUNT = 40;
const SHOCK_RING_CUBES = 24;
const SHOCK_RING_COUNT = 2;
const PARTICLE_CAPACITY = 112;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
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
 * - 撤离成功（方案 A）：半透明海蓝/青白环状体素水幕 + 硬边方形微泡平面径向散开（无镜头震动）；
 * - 紧急救援（方案 C）：红色潜航傀同源 2 圈面向屏幕的 3D 体素冲击波环 + 红白硬边微粒平面散开。
 */
export async function createResultVfx3D(world: World, assets: Assets, camera: EntityHandle) {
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
    angle: 0, startR: 0.2, reach: 2.4, aspectX: 1.2, growTime: 0.7, scaleX: 1, scaleY: 1, scaleZ: 1,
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

  function clear() {
    for (const cube of waterCubes) if (cube.active) hideCube(cube);
    for (const cube of shockCubes) if (cube.active) hideCube(cube);
    if (aliveParticles > 0 || uploadedParticles > 0) {
      aliveParticles = 0;
      flushParticles();
    }
  }

  function spawnParticle(spec: Omit<PlanarParticle, 'age'>) {
    if (aliveParticles >= PARTICLE_CAPACITY) return;
    const p = particles[aliveParticles++];
    Object.assign(p, spec, { age: 0 });
  }

  function triggerSuccess(seed: number) {
    clear();
    const rand = seeded(seed * 73 + 17);
    // 两层同心环状水幕：严格沿相机 XY 平面从中心向四周径向散开，无垂直上升。
    const outerCount = 24;
    for (let i = 0; i < WATER_CUBE_COUNT; i++) {
      const cube = waterCubes[i];
      const isOuter = i < outerCount;
      const ringIdx = isOuter ? i : i - outerCount;
      const ringTotal = isOuter ? outerCount : WATER_CUBE_COUNT - outerCount;
      const a = (ringIdx / ringTotal) * Math.PI * 2 + (isOuter ? 0 : Math.PI / ringTotal) + (rand() - 0.5) * 0.14;
      const startR = isOuter ? 0.24 + rand() * 0.10 : 0.14 + rand() * 0.10;
      const aspectX = 1.32;
      const speed = isOuter ? 4.4 + rand() * 2.2 : 2.7 + rand() * 1.5;
      cube.active = true;
      cube.age = 0;
      cube.delay = isOuter ? rand() * 0.04 : 0.07 + rand() * 0.05;
      cube.life = isOuter ? 1.65 + rand() * 0.45 : 1.45 + rand() * 0.40;
      cube.x = Math.cos(a) * startR * aspectX;
      cube.y = Math.sin(a) * startR;
      cube.z = PLANE_Z + (rand() - 0.5) * 0.06;
      cube.vx = Math.cos(a) * speed * aspectX;
      cube.vy = Math.sin(a) * speed;
      cube.drag = isOuter ? 2.45 + rand() * 0.35 : 2.65 + rand() * 0.35;
      cube.size = isOuter ? 0.20 + rand() * 0.12 : 0.14 + rand() * 0.09;
      cube.rx = rand() * Math.PI * 2;
      cube.ry = rand() * Math.PI * 2;
      cube.rz = rand() * Math.PI * 2;
      cube.vrx = (rand() - 0.5) * 3.2;
      cube.vry = (rand() - 0.5) * 3.2;
      cube.vrz = (rand() - 0.5) * 3.2;
    }
    // 96 颗硬边冰白/电青方粒，在同一屏幕平面内向周边径向散开，零浮力上升。
    const particleCount = 96;
    for (let i = 0; i < particleCount; i++) {
      const a = (i / particleCount) * Math.PI * 2 + (rand() - 0.5) * 0.12;
      const fast = i % 3 !== 0;
      const aspectX = 1.35;
      const startR = 0.14 + rand() * 0.24;
      const speed = fast ? 3.8 + rand() * 3.8 : 1.9 + rand() * 2.1;
      const tone = i % 5 === 0 ? WATER_ICE : i % 2 === 0 ? WATER_CYAN : WATER_SKY;
      spawnParticle({
        x: Math.cos(a) * startR * aspectX,
        y: Math.sin(a) * startR,
        z: PARTICLE_Z + (rand() - 0.5) * 0.03,
        vx: Math.cos(a) * speed * aspectX,
        vy: Math.sin(a) * speed,
        drag: fast ? 2.55 + rand() * 0.4 : 2.35 + rand() * 0.35,
        delay: rand() * 0.08,
        life: 1.35 + rand() * 0.65,
        size0: fast ? 0.044 + rand() * 0.034 : 0.030 + rand() * 0.024,
        size1: 0.012 + rand() * 0.010,
        r: tone[0], g: tone[1], b: tone[2],
        alpha: 0.94,
        fadeExp: 1.15,
      });
    }
  }

  function triggerRescue(seed: number) {
    clear();
    const rand = seeded(seed * 97 + 31);
    // 方案 C：潜航傀同源 2 圈红色 3D 体素冲击波环（面向屏幕 XY 平面外扩）。
    for (let ring = 0; ring < SHOCK_RING_COUNT; ring++) {
      const reach = ring === 0 ? 2.30 : 2.70;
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
        cube.startR = 0.24;
        cube.reach = reach;
        cube.aspectX = 1.24;
        cube.growTime = growTime;
        cube.size = 0.16 + 0.055 * ((i * 7 + ring * 3) % 3);
        cube.scaleX = 0.76;
        cube.scaleY = 1.44;
        cube.scaleZ = 0.85;
      }
    }
    // 68 颗硬边红色/浅红方微粒，严格在屏幕平面内向周边散开，无上升。
    const particleCount = 68;
    for (let i = 0; i < particleCount; i++) {
      const a = (i / particleCount) * Math.PI * 2 + (rand() - 0.5) * 0.14;
      const aspectX = 1.28;
      const startR = 0.16 + rand() * 0.22;
      const speed = 2.8 + rand() * 4.2;
      const tone = i % 5 === 0 ? RED_BRIGHT : i % 2 === 0 ? RED_MAIN : RED_DEEP;
      spawnParticle({
        x: Math.cos(a) * startR * aspectX,
        y: Math.sin(a) * startR,
        z: PARTICLE_Z + (rand() - 0.5) * 0.03,
        vx: Math.cos(a) * speed * aspectX,
        vy: Math.sin(a) * speed,
        drag: 2.7 + rand() * 0.4,
        delay: (i % 4) * 0.025,
        life: 1.25 + rand() * 0.55,
        size0: 0.042 + rand() * 0.030,
        size1: 0.012 + rand() * 0.008,
        r: tone[0], g: tone[1], b: tone[2],
        alpha: 0.94,
        fadeExp: 1.15,
      });
    }
  }

  function step(player: SalvagePlayer, dt: number) {
    if (player.session.screen !== 'result') {
      clear();
      return;
    }
    const cue = player.resultVfxCue;
    if (cue && cue.id !== lastCueId) {
      lastCueId = cue.id;
      if (cue.outcome === 'clear') clear();
      else if (cue.outcome === 'success') triggerSuccess(cue.id);
      else triggerRescue(cue.id);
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
