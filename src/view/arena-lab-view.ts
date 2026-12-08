import type { EntityHandle, World } from '@forgeax/engine/ecs';
import { PointLight } from '@forgeax/engine/render';
import { Name, Transform } from '@forgeax/engine/scene';
import { ARENA_FLOOR, ARENA_TUNING, MONSTER_SCALE, MONSTER_STATS } from '../data/arena-gallery.ts';
import { monsterMeshKey } from '../data/game-models.ts';
import { MONSTER_MODELS, MUTATION_SITES, type MonsterModelId } from '../data/monster-models.ts';
import { lightColor } from '../data/palette.ts';
import type { Point } from '../data/ship.ts';
import type { V3 } from '../data/voxel-shapes.ts';
import { turnY, type Quat } from '../logic/placement.ts';
import type { LabEvent, Target } from '../logic/combat-sandbox.ts';
import type { ArenaSandbox } from '../logic/monster-arena.ts';
import { createAiDebugOverlay } from './ai-debug-overlay.ts';
import { animateMonster, basisQuat, DISSOLVE_AT, rigMonster, rotateV } from './monster-animator.ts';

/**
 * 实怪对战场的怪物显示层：由 combat-lab-view 在沙盒带 arena 时创建，共用它的粒子池、血花与镜头震动。
 * 变异氛围沿用 3A 已验收参数：硬边方形紫红微粒（色 .94/.15/.67，0.014–0.026 m，0.15 m/s 上升）
 * 与慢飘紫红半透明体素雾块（1.5–2.8 s 一团，0.15–0.24 m，2.2–3.2 s 寿命）。
 */
interface SpawnOpts {
  life: number; size0: number; size1?: number; color: Point; drag?: number; buoyancy?: number;
  wobble?: number; alpha?: number; fadeExp?: number;
}
export interface ArenaDeps<M, X> {
  world: World;
  /** 按 models 包的网格键 / materials 包的材质键加载（由调用方登记释放）。 */
  loadMesh(key: string): Promise<M>;
  loadMaterial(key: string): Promise<X>;
  entity(name: string, mesh: M, mats: X[], pos: Point, parent?: EntityHandle): EntityHandle;
  transform(e: EntityHandle, pos: Point, quat?: Quat, size?: Point): void;
  remove(e: EntityHandle): void;
  setMaterials(e: EntityHandle, mats: X[]): void;
  vox: X[]; hurt: X; box: M; sparkMat: X;
  /** 钟壳挡格时只给钟壳叠的淡冷蓝。 */
  flash: { shell: X };
  spawnParticle(pos: Point, vel: Point, o: SpawnOpts): void;
  spawnSpark(pos: Point, vel: Point, o: SpawnOpts): void;
  shakeCamera(amp: number, duration: number): void;
  playerYaw(): number;
  camPos(): Point;
}
const add = (a: Point, b: Point, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const between = (lo: number, hi: number) => lo + Math.random() * (hi - lo);
const jitter = () => Math.random() * 2 - 1;
const SPORE: Point = [0.94, 0.15, 0.67];
const ARC_VIOLET: Point = [1.7, 0.75, 2.8];
const ARC_CYAN: Point = [0.85, 2.2, 2.9];
const ARC_WHITE: Point = [2.6, 2.4, 3.0];
const BUBBLE: Point = [0.62, 0.86, 1.05];
/** 击杀点缀配色：溺尸墨雾、巨蛛体液、寄居蟹锈屑、潜航傀蒸汽、白热闪芯。 */
const INK: Point = [0.05, 0.04, 0.07], ICHOR: Point = [0.42, 0.62, 0.18], RUST: Point = [0.34, 0.17, 0.07];
const STEAM: Point = [0.82, 0.9, 1.0], HOT_WHITE: Point = [2.4, 2.2, 1.9];

/** 体表微粒的身体代理椭球（模型静止空间：中心、半径）。 */
const SKIN: Record<MonsterModelId, readonly { c: V3; r: V3 }[]> = {
  drowned: [{ c: [0, 1.3, 0.02], r: [0.25, 0.34, 0.16] }, { c: [0.02, 1.6, 0.12], r: [0.14, 0.14, 0.13] }],
  eel: [{ c: [0, 0.44, 0.82], r: [0.3, 0.2, 0.16] }, { c: [0, 0.44, 0], r: [0.18, 0.2, 0.6] }],
  spider: [{ c: [0, 0.58, -0.1], r: [0.3, 0.2, 0.45] }],
  crab: [{ c: [0, 1.05, 0], r: [0.55, 0.5, 0.55] }],
  juggernaut: [{ c: [0, 1.65, 0], r: [0.36, 0.62, 0.4] }],
};
const CRAB_CORE: { c: V3; r: V3 }[] = [{ c: [0, 0.86, 0.1], r: [0.42, 0.3, 0.42] }];

interface PartView { id: string; entity: EntityHandle; light?: { entity: EntityHandle; at: V3; color: string; intensity: number; range: number } }
interface MonsterViewState {
  kind: MonsterModelId; parts: PartView[]; bar: EntityHandle; flashing: Flash;
  /** 死亡演出：潜航傀倒地冲击是否已放、是否已瓦解、电鳗放电已放几次、潜航傀蒸汽喷射计时。 */
  collapsed: boolean; dissolved: boolean; arcs: number; steamTimer: number;
  grainTimer: number; mistTimer: number; visorTimer: number; arcTimer: number; shown: Set<string>;
  /** 平滑后的整体朝向（巨蛛在地面 / 墙面 / 空中之间切换时插值）。 */
  facing: Quat | null;
}
/** 重砸冲击波：一圈贴地体素水雾块从落锤点扩到 3.0 m。 */
interface Ring { cubes: EntityHandle[]; center: V3; age: number; reach: number }
type Flash = 'none' | 'hit' | 'shell';
/** 瓦解碎块：带水阻缓沉、自旋、落地即停、寿命末段缩小消失。 */
interface Debris { entity: EntityHandle; active: boolean; pos: V3; vel: V3; rot: V3; spin: V3; size: V3; age: number; life: number }
const DEBRIS_CAP = 120;
const RING_CUBES = 40, RING_LIFE = 0.6, RING_GROW = 0.32;
/** 归一化插值（带半球修正）：足够平滑且稳定。 */
function nlerp(a: Quat, b: Quat, k: number): Quat {
  const sgn = a[0]*b[0] + a[1]*b[1] + a[2]*b[2] + a[3]*b[3] < 0 ? -1 : 1;
  const q: Quat = [a[0] + (b[0]*sgn - a[0])*k, a[1] + (b[1]*sgn - a[1])*k, a[2] + (b[2]*sgn - a[2])*k, a[3] + (b[3]*sgn - a[3])*k];
  const l = Math.hypot(...q) || 1;
  return [q[0]/l, q[1]/l, q[2]/l, q[3]/l];
}
interface Puff { entity: EntityHandle; pos: V3; drift: V3; age: number; life: number; size: number; angle: number; spin: number }

export async function createArenaRenderer<M, X>(d: ArenaDeps<M, X>) {
  let current:ArenaSandbox|undefined;
  const floorAt=(p:Point)=>current?.arena.ship?.nav.region(p)?.min[1]??ARENA_FLOOR;
  const meshes = new Map<string, M>();
  for (const kind of Object.keys(MONSTER_MODELS) as MonsterModelId[])
    for (const { id } of MONSTER_MODELS[kind]) {
      const key = monsterMeshKey(kind, id);
      meshes.set(key, await d.loadMesh(key));
    }
  const mistMain = await d.loadMaterial('lab-mist-mutant');
  const mistSpore = await d.loadMaterial('lab-mist-spore');
  const waveMats = [await d.loadMaterial('lab-mist-foam'), await d.loadMaterial('lab-mist-sea')];
  const shardMat = {
    steel: await d.loadMaterial('lab-shard-steel'), rust: await d.loadMaterial('lab-shard-rust'), brass: await d.loadMaterial('lab-shard-brass'),
    flesh: await d.loadMaterial('lab-shard-flesh'), chitin: await d.loadMaterial('lab-shard-chitin'),
  };
  /** 各怪瓦解碎块的配色（按出现概率重复）、块数与块大小。 */
  const DEBRIS_STYLE: Record<MonsterModelId, { mats: X[]; count: number; size: [number, number] }> = {
    drowned: { mats: [shardMat.flesh, shardMat.flesh, shardMat.steel], count: 30, size: [0.06, 0.13] },
    eel: { mats: [shardMat.chitin, shardMat.flesh], count: 30, size: [0.06, 0.12] },
    spider: { mats: [shardMat.chitin, shardMat.chitin, shardMat.flesh], count: 36, size: [0.06, 0.13] },
    crab: { mats: [shardMat.rust, shardMat.brass, shardMat.flesh], count: 36, size: [0.07, 0.15] },
    juggernaut: { mats: [shardMat.rust, shardMat.steel, shardMat.brass], count: 48, size: [0.08, 0.17] },
  };
  const hidden: V3 = [0, -200, 0];
  const debris: Debris[] = Array.from({ length: DEBRIS_CAP }, (_, i) => {
    const entity = d.entity('arena-debris-' + i, d.box, [shardMat.rust], hidden);
    d.transform(entity, hidden, [0, 0, 0, 1], [0.001, 0.001, 0.001]);
    return { entity, active: false, pos: hidden, vel: [0, 0, 0], rot: [0, 0, 0], spin: [0, 0, 0], size: [0, 0, 0], age: 0, life: 1 };
  });
  let debrisCursor = 0;
  const aiDebug = createAiDebugOverlay<M, X>({
    box: d.box, mats: { path: d.hurt, target: d.sparkMat, enter: d.flash.shell, exit: d.vox[0], face: shardMat.brass },
    entity: d.entity, transform: d.transform, remove: d.remove,
  });
  const euler = (r: V3): Quat => {
    const [cx, sx] = [Math.cos(r[0] / 2), Math.sin(r[0] / 2)], [cy, sy] = [Math.cos(r[1] / 2), Math.sin(r[1] / 2)], [cz, sz] = [Math.cos(r[2] / 2), Math.sin(r[2] / 2)];
    return [sx * cy * cz - cx * sy * sz, cx * sy * cz + sx * cy * sz, cx * cy * sz - sx * sy * cz, cx * cy * cz + sx * sy * sz];
  };
  function spawnDebris(at: V3, vel: V3, size: number, mat: X, life: number): void {
    const p = debris[debrisCursor];
    debrisCursor = (debrisCursor + 1) % DEBRIS_CAP;
    d.setMaterials(p.entity, [mat]);
    Object.assign(p, { active: true, pos: at, vel, age: 0, life,
      rot: [between(0, 6.3), between(0, 6.3), between(0, 6.3)], spin: [jitter() * 6, jitter() * 6, jitter() * 6],
      size: [size, size * between(0.6, 1), size * between(0.5, 0.9)] });
  }
  function stepDebris(dt: number): void {
    for (const p of debris) {
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) { p.active = false; d.transform(p.entity, hidden, [0, 0, 0, 1], [0.001, 0.001, 0.001]); continue; }
      const drag = Math.exp(-2.4 * dt);
      p.vel = [p.vel[0] * drag, p.vel[1] * drag - 1.6 * dt, p.vel[2] * drag];
      let pos = add(p.pos, p.vel, dt);
      const ground = floorAt(p.pos) + p.size[1] / 2;
      if (pos[1] <= ground) { pos = [pos[0], ground, pos[2]]; p.vel = [p.vel[0] * 0.5, 0, p.vel[2] * 0.5]; p.spin = add(p.spin, p.spin, -0.2) as V3; }
      p.pos = pos;
      p.rot = add(p.rot, p.spin, dt);
      const k = 1 - Math.max(0, (p.age / p.life - 0.6) / 0.4);
      d.transform(p.entity, p.pos, euler(p.rot), [p.size[0] * k, p.size[1] * k, p.size[2] * k]);
    }
  }
  const rings: Ring[] = [];
  const views = new Map<Target, MonsterViewState>();
  const bolts = new Map<number, { core: EntityHandle; lamp: EntityHandle; last: V3 }>();
  const puffs: Puff[] = [];
  const world = d.world;

  function build(t: Target, kind: MonsterModelId): MonsterViewState {
    const parts: PartView[] = MONSTER_MODELS[kind].map(({ id, model }) => {
      const e = d.entity('arena-' + t.id + '-' + id, meshes.get(monsterMeshKey(kind, id))!, d.vox, t.pos);
      const l = model.lights?.[0];
      if (!l) return { id, entity: e };
      const lamp = world.spawn({ component: Name, data: { value: 'arena-glow-' + id } }, { component: Transform, data: { pos: [...t.pos] } },
        { component: PointLight, data: { color: lightColor(l.color), intensity: 0, range: l.range } }).unwrap();
      return { id, entity: e, light: { entity: lamp, at: add(l.at, model.pivot, -1), color: l.color, intensity: l.intensity, range: l.range } };
    });
    const bar = d.entity('arena-hp-' + t.id, d.box, [d.hurt], t.pos);
    return { kind, parts, bar, flashing: 'none', collapsed: false, dissolved: false, arcs: 0, steamTimer: 0, grainTimer: between(0, 0.1), mistTimer: between(1, 2.4), visorTimer: between(2, 3), arcTimer: 0, shown: new Set(), facing: null };
  }
  function drop(v: MonsterViewState): void {
    for (const p of v.parts) { if (p.light) world.despawn(p.light.entity).unwrap(); d.remove(p.entity); }
    d.remove(v.bar);
  }

  // 模型静止空间里的一点 → 世界：沿根关节变换（与 rigMonster 一致）。
  function rootPoint(rootPos: V3, rootQuat: Quat, pivot: V3, local: V3, scale = 1): V3 {
    const rel: V3 = [(local[0] - pivot[0]) * scale, (local[1] - pivot[1]) * scale, (local[2] - pivot[2]) * scale];
    return add(rootPos, rotateV(rootQuat, rel));
  }
  function emitPuff(origin: V3, spore: boolean): void {
    const heading = between(0, Math.PI * 2), radius = between(0.045, 0.12);
    const pos: V3 = [origin[0] + radius * Math.cos(heading), origin[1] + between(0.04, 0.14), origin[2] + radius * Math.sin(heading)];
    const entity = d.entity('arena-mutant-mist', d.box, [spore ? mistSpore : mistMain], pos);
    d.transform(entity, pos, [0, 0, 0, 1], [0, 0, 0]);
    puffs.push({ entity, pos, drift: [0.05 * Math.cos(heading), between(0.08, 0.14), 0.05 * Math.sin(heading)],
      age: 0, life: between(2.2, 3.2), size: spore ? between(0.12, 0.16) : between(0.15, 0.24), angle: heading, spin: between(-0.5, 0.5) });
  }
  function stepPuffs(dt: number): void {
    for (let i = puffs.length - 1; i >= 0; i--) {
      const puff = puffs[i];
      puff.age += dt;
      const t = puff.age / puff.life;
      if (t >= 1) { d.remove(puff.entity); puffs.splice(i, 1); continue; }
      const fade = Math.min(1, (1 - t) / 0.68);
      const size = puff.size * (1 - (1 - Math.min(1, t / 0.25)) ** 2) * fade * fade * (3 - 2 * fade);
      const angle = (puff.angle + puff.spin * puff.age) / 2, sin = Math.sin(angle);
      d.transform(puff.entity, add(puff.pos, puff.drift, puff.age), [sin * 0.6, sin * 0.8, 0, Math.cos(angle)], [size, size * 0.88, size]);
    }
  }

  function drawMonster(t: Target, dt: number): void {
    const m = t.monster!, st = MONSTER_STATS[m.kind];
    const modelScale = MONSTER_SCALE[m.kind];
    let v = views.get(t);
    if (!v) { v = build(t, m.kind); views.set(t, v); }
    // 模型脚底 = 盒心沿表面法线退回 center（地面法线朝上；巨蛛贴墙时为墙面法线）。
    const base: V3 = add(t.pos, m.up, -st.center);
    const anim = animateMonster(m, t, base[1] - floorAt(t.pos));
    const goal = m.kind === 'spider'||m.surface===-3 ? basisQuat(m.fwd, m.up) : turnY(m.yaw);
    v.facing = v.facing ? nlerp(v.facing, goal, 1 - Math.exp(-14 * dt)) : goal;
    const facing = v.facing;
    const origin = add(base, rotateV(facing, anim.offset), modelScale);
    const rig = rigMonster(m.kind, origin, facing, anim.pose, modelScale);
    const scale = 1 - anim.fade;
    const meshScale = scale * modelScale;
    // 闪光：血肉吃伤（含致命一击）全身黄闪；钟壳挡下只给钟壳叠一层淡冷蓝 0.1 s。
    const flash: Flash = t.hurt > 0.04 && !t.lastGuarded && !v.dissolved ? 'hit'
      : t.hurt > 0.1 && t.lastGuarded && t.hp > 0 ? 'shell' : 'none';
    if (flash !== v.flashing) {
      for (const p of v.parts) {
        const mat = flash === 'hit' ? d.hurt : flash === 'shell' && p.id === 'shell' ? d.flash.shell : null;
        d.setMaterials(p.entity, mat ? d.vox.map(() => mat) : d.vox);
      }
      v.flashing = flash;
    }
    for (let i = 0; i < rig.length; i++) {
      const r = rig[i], p = v.parts[i];
      const hide = anim.hidden.has(r.id) || scale <= 0.01;
      d.transform(p.entity, hide ? [r.pos[0], r.pos[1] - 50, r.pos[2]] : r.pos, r.quat, hide ? [0.001, 0.001, 0.001] : [meshScale, meshScale, meshScale]);
      if (p.light) {
        const on = !hide;
        const lightAt = add(r.pos, rotateV(r.quat, p.light.at), modelScale);
        world.set(p.light.entity, Transform, { pos: [...lightAt] }).unwrap();
        const boost = m.kind === 'eel' ? 1 + 3.5 * anim.glow : 1 + 4 * anim.glow;
        // 电鳗死后器官灯 0.8 s 内慢慢熄灭，其余怪死即熄。
        const life = t.hp > 0 ? 1 : m.kind === 'eel' ? Math.max(0, 1 - m.deathTime / 0.8) : 0;
        world.set(p.light.entity, PointLight, { color: lightColor(p.light.color), intensity: on ? p.light.intensity * boost * life : 0,
          range: p.light.range * (1 + anim.glow) }).unwrap();
      }
    }
    // 血条：死后收起。
    const ratio = Math.max(0, Math.min(1, t.hp / t.maxHp));
    const yaw = d.playerYaw();
    const fy: Quat = [0, Math.sin(-yaw / 2), 0, Math.cos(-yaw / 2)];
    const right: V3 = [Math.cos(yaw), 0, Math.sin(yaw)];
    const barAt = add(add(t.pos, [0, t.size[1] / 2 + 0.28, 0]), right, -0.36 * (1 - ratio));
    d.transform(v.bar, t.hp > 0 ? barAt : [t.pos[0], t.pos[1] - 50, t.pos[2]], fy, [Math.max(0.002, 0.72 * ratio), 0.035, 0.04]);

    if (t.hp <= 0) {
      dying(t, v, rig[0].pos, rig[0].quat, dt);
      return;
    }
    // 变异氛围：活着才冒。
    const rootPart = MONSTER_MODELS[m.kind][0], rootRig = rig[0];
    const skins = m.kind === 'crab' && !t.shield ? CRAB_CORE : SKIN[m.kind];
    v.grainTimer -= dt;
    while (v.grainTimer <= 0) {
      v.grainTimer += between(0.1, 0.12);
      const e = skins[Math.floor(Math.random() * skins.length)];
      const a = between(0, Math.PI * 2), up = between(-0.15, 1);
      const side = Math.sqrt(1 - up * up);
      const local: V3 = [e.c[0] + e.r[0] * side * Math.cos(a), e.c[1] + e.r[1] * up, e.c[2] + e.r[2] * side * Math.sin(a)];
      const at = rootPoint(rootRig.pos, rootRig.quat, rootPart.model.pivot, local, modelScale);
      d.spawnParticle(at, [jitter() * 0.02, 0.15, jitter() * 0.02], {
        life: between(1.6, 1.9), size0: between(0.014, 0.026), size1: 0.01, color: SPORE,
        drag: 0, buoyancy: 0, wobble: 0.03, alpha: 0.62, fadeExp: 0.8,
      });
    }
    v.mistTimer -= dt;
    if (v.mistTimer <= 0) {
      v.mistTimer = between(1.5, 2.8);
      const site = m.kind === 'crab' ? (t.shield ? MUTATION_SITES.crabShell : MUTATION_SITES.crabCore) : MUTATION_SITES[m.kind];
      emitPuff(rootPoint(rootRig.pos, rootRig.quat, rootPart.model.pivot, [...site], modelScale), Math.random() < 0.38);
    }
    if (m.kind === 'juggernaut') {
      v.visorTimer -= dt;
      if (v.visorTimer <= 0) {
        v.visorTimer = between(2.2, 3.2);
        emitPuff(rootPoint(rootRig.pos, rootRig.quat, rootPart.model.pivot, add(MUTATION_SITES.visor, [0, 0, 0.085]), modelScale), Math.random() < 0.38);
      }
      // 蓄力重砸：面罩紫光微闪。
      if (m.phase === 'windup' && Math.random() < dt * 14) {
        const visor = rootPoint(rootRig.pos, rootRig.quat, rootPart.model.pivot, add(MUTATION_SITES.visor, [jitter() * 0.08, jitter() * 0.03, 0.1]), modelScale);
        d.spawnSpark(visor, [jitter() * 0.3, between(0.1, 0.4), jitter() * 0.3], { life: between(0.18, 0.3), size0: 0.035, size1: 0.01, color: ARC_VIOLET, drag: 4, buoyancy: 0.4, alpha: 0.95 });
      }
    }
    // 电鳗蓄力：紫蓝聚能粒子向口中汇聚 + 电弧火花。
    if (m.kind === 'eel' && m.phase === 'windup') {
      const mouth = rootPoint(rootRig.pos, rootRig.quat, rootPart.model.pivot, [0, 0.42, 1.12], modelScale);
      v.arcTimer -= dt;
      while (v.arcTimer <= 0) {
        v.arcTimer += 0.014;
        const dir: V3 = [jitter(), jitter(), jitter()], len = Math.hypot(...dir) || 1;
        const r = between(0.5, 0.95);
        const from = add(mouth, dir, r / len);
        const speed = r / 0.22;
        d.spawnSpark(from, [-dir[0] / len * speed, -dir[1] / len * speed, -dir[2] / len * speed], {
          life: 0.22, size0: between(0.03, 0.05), size1: 0.012, color: Math.random() < 0.5 ? ARC_VIOLET : ARC_CYAN, drag: 0, buoyancy: 0, alpha: 0.95, fadeExp: 0.5,
        });
        if (Math.random() < 0.35) d.spawnSpark(add(mouth, [jitter() * 0.15, jitter() * 0.15, jitter() * 0.15]), [jitter() * 2.5, jitter() * 2.5, jitter() * 2.5], {
          life: 0.08, size0: 0.05, size1: 0.02, color: ARC_WHITE, drag: 9, buoyancy: 0, alpha: 1,
        });
      }
    }
  }

  function drawBolts(s: ArenaSandbox, dt: number): void {
    const alive = new Set<number>();
    for (const b of s.arena.bolts) {
      alive.add(b.id);
      let v = bolts.get(b.id);
      if (!v) {
        const core = d.entity('arena-bolt', d.box, [d.sparkMat], b.pos);
        const lamp = world.spawn({ component: Transform, data: { pos: [...b.pos] } },
          { component: PointLight, data: { color: lightColor('mutant-cyst'), intensity: 1.6, range: 3.2 } }).unwrap();
        v = { core, lamp, last: [...b.pos] as V3 };
        bolts.set(b.id, v);
      }
      const spin = s.time * 31;
      d.transform(v.core, b.pos, [Math.sin(spin) * 0.5, Math.cos(spin) * 0.5, 0.5, 0.5], [0.2, 0.2, 0.2]);
      world.set(v.lamp, Transform, { pos: [...b.pos] }).unwrap();
      // 高亮电弧尾迹。
      const steps = 4;
      for (let k = 0; k < steps; k++) {
        const at = add(v.last, add(b.pos, v.last, -1), (k + 0.5) / steps);
        d.spawnSpark(add(at, [jitter() * 0.06, jitter() * 0.06, jitter() * 0.06]), [jitter() * 0.6, jitter() * 0.6, jitter() * 0.6], {
          life: between(0.16, 0.28), size0: between(0.05, 0.08), size1: 0.015, color: k % 2 ? ARC_CYAN : ARC_VIOLET, drag: 5, buoyancy: 0, alpha: 0.95,
        });
      }
      v.last = [...b.pos] as V3;
    }
    for (const [id, v] of bolts) if (!alive.has(id)) {
      const end = s.arena.spent.find(p => p.id === id)?.pos ?? v.last;
      for (let k = 0; k < 18; k++) d.spawnSpark(end as Point, [jitter() * 3, jitter() * 3, jitter() * 3], {
        life: between(0.15, 0.32), size0: between(0.04, 0.07), size1: 0.012, color: k % 3 === 0 ? ARC_WHITE : k % 2 ? ARC_CYAN : ARC_VIOLET, drag: 7, buoyancy: 0, alpha: 1,
      });
      d.remove(v.core); world.despawn(v.lamp).unwrap(); bolts.delete(id);
    }
    void dt;
  }

  function shockwave(center: Point, reach: number = ARENA_TUNING.slamWave): void {
    const cubes = Array.from({ length: RING_CUBES }, (_, i) => d.entity('arena-shockwave', d.box, [waveMats[i % 2]], center));
    rings.push({ cubes, center: [...center] as V3, age: 0, reach });
  }
  function stepRings(dt: number): void {
    for (let r = rings.length - 1; r >= 0; r--) {
      const ring = rings[r];
      ring.age += dt;
      if (ring.age >= RING_LIFE) { for (const e of ring.cubes) d.remove(e); rings.splice(r, 1); continue; }
      const grow = 1 - (1 - Math.min(1, ring.age / RING_GROW)) ** 3;
      const radius = 0.35 + (ring.reach - 0.35) * grow;
      const fade = 1 - Math.max(0, (ring.age - RING_GROW) / (RING_LIFE - RING_GROW));
      ring.cubes.forEach((e, i) => {
        const a = i / RING_CUBES * Math.PI * 2;
        const size = (0.2 + 0.08 * ((i * 7) % 3)) * fade;
        const pos: V3 = [ring.center[0] + Math.cos(a) * radius, ring.center[1] + 0.08 + 0.12 * (1 - grow) + ((i * 5) % 3) * 0.04, ring.center[2] + Math.sin(a) * radius];
        d.transform(e, pos, [0, Math.sin(-a / 2), 0, Math.cos(-a / 2)], [size * 1.3, size * 0.7, size]);
      });
    }
  }
  /** 模型静止空间里的体表随机一点（按 SKIN 椭球取样）→ 世界坐标，并返回从椭球中心向外的方向。 */
  function skinPoint(kind: MonsterModelId, rootPos: V3, rootQuat: Quat): { at: V3; out: V3 } {
    const pivot = MONSTER_MODELS[kind][0].model.pivot, list = SKIN[kind];
    const e = list[Math.floor(Math.random() * list.length)];
    const a = between(0, Math.PI * 2), up = between(-0.9, 1), side = Math.sqrt(1 - up * up);
    const n: V3 = [side * Math.cos(a), up, side * Math.sin(a)];
    const local: V3 = [e.c[0] + e.r[0] * n[0], e.c[1] + e.r[1] * n[1], e.c[2] + e.r[2] * n[2]];
    return { at: rootPoint(rootPos, rootQuat, pivot, local, MONSTER_SCALE[kind]), out: rotateV(rootQuat, n) as V3 };
  }
  /**
   * 死亡演出：倒地（动画）→ 1.25 s 瓦解成一地体素碎块并消失。
   * 溺尸瓦解时冒出一大团乌黑烟雾罩住尸体；电鳗倒地途中连放 3 次 1.5–2.5 m 锯齿电弧；
   * 潜航傀倒下时头盔向前喷出蒸汽柱，砸地震动地面并推开一圈冲击波。
   */
  function dying(t: Target, v: MonsterViewState, rootPos: V3, rootQuat: Quat, dt: number): void {
    const m = t.monster!, kind = m.kind, center = add(t.pos, [0, 0, 0]);
    if (kind === 'eel' && v.arcs < 3 && m.deathTime >= v.arcs * 0.22) {
      v.arcs++;
      for (let chain = 0; chain < 5; chain++) {
        const { at, out } = skinPoint(kind, rootPos, rootQuat);
        const reach = between(1.5, 2.5), steps = 12;
        let p = at, dir = out;
        for (let i = 0; i < steps; i++) {
          dir = [dir[0] + jitter() * 0.7, dir[1] + jitter() * 0.7, dir[2] + jitter() * 0.7];
          const l = Math.hypot(...dir) || 1;
          dir = [dir[0] / l, dir[1] / l, dir[2] / l];
          p = add(p, dir, reach / steps);
          d.spawnSpark(p, [jitter() * 0.3, jitter() * 0.3, jitter() * 0.3], {
            life: between(0.2, 0.3), size0: between(0.08, 0.12), size1: 0.03, color: i % 3 === 0 ? ARC_WHITE : ARC_CYAN, drag: 8, buoyancy: 0, alpha: 1,
          });
        }
      }
    }
    if (kind === 'juggernaut') {
      // 倒下途中（0–0.9 s）头盔向前喷蒸汽柱。
      if (m.deathTime < 0.9) {
        v.steamTimer -= dt;
        const fwd: V3 = [Math.sin(m.yaw), 0, Math.cos(m.yaw)];
        const helm = rootPoint(rootPos, rootQuat, MONSTER_MODELS.juggernaut[0].model.pivot, [0, 1.9, 0.25], MONSTER_SCALE[kind]);
        while (v.steamTimer <= 0) {
          v.steamTimer += 0.02;
          d.spawnParticle(helm, [fwd[0] * between(3, 5) + jitter() * 0.5, between(0.2, 0.8), fwd[2] * between(3, 5) + jitter() * 0.5], {
            life: between(0.9, 1.4), size0: between(0.12, 0.18), size1: between(0.45, 0.6), color: STEAM, drag: 2.2, buoyancy: 0.5, wobble: 0.1, alpha: 0.55, fadeExp: 1.3,
          });
        }
      }
      if (!v.collapsed && m.deathTime >= 1.0) {
        v.collapsed = true;
        const ahead = ARENA_TUNING.slamAhead;
        const ground: Point = [t.pos[0] + Math.sin(m.yaw) * ahead, floorAt(t.pos) + 0.05, t.pos[2] + Math.cos(m.yaw) * ahead];
        shockwave(ground, ARENA_TUNING.deathWave); bubbles(ground, 30, 0.9, 2);
        // 砸地震动：4 m 内 0.55，4 → 9 m 二次方衰减到 0。
        const cam = d.camPos(), dist = Math.hypot(ground[0] - cam[0], ground[1] - cam[1], ground[2] - cam[2]);
        const amp = dist <= 4 ? 0.55 : dist < 9 ? 0.55 * (1 - (dist - 4) / 5) ** 2 : 0;
        if (amp > 0) d.shakeCamera(amp, 0.35);
      }
    }
    if (v.dissolved || m.deathTime < DISSOLVE_AT) return;
    v.dissolved = true;
    // 瓦解：体表碎成体素碎块，向外缓缓散开、受水阻下沉落地。
    const style = DEBRIS_STYLE[kind];
    for (let i = 0; i < style.count; i++) {
      const { at, out } = skinPoint(kind, rootPos, rootQuat);
      const speed = between(0.6, 1.8);
      spawnDebris(at, [out[0] * speed + jitter() * 0.3, out[1] * speed * 0.6 + between(0.3, 0.9), out[2] * speed + jitter() * 0.3],
        between(...style.size), style.mats[i % style.mats.length], between(1.6, 2.4));
    }
    bubbles(center, 24, st(kind) * 0.6, 1.1);
    for (let i = 0; i < 4; i++) emitPuff(skinPoint(kind, rootPos, rootQuat).at, i % 2 === 0);
    if (kind === 'drowned') {
      // 乌烟瘴气：一大团黑烟罩住尸体再慢慢散开。
      for (let i = 0; i < 46; i++) {
        const { at, out } = skinPoint(kind, rootPos, rootQuat);
        d.spawnParticle(at, [out[0] * between(0.3, 0.9), between(0.1, 0.5), out[2] * between(0.3, 0.9)], {
          life: between(2.2, 3.2), size0: between(0.22, 0.34), size1: between(0.7, 0.95), color: INK, drag: 1.8, buoyancy: 0.25, wobble: 0.12, alpha: 0.82, fadeExp: 1.4,
        });
      }
    } else if (kind === 'spider') {
      for (let i = 0; i < 30; i++) {
        const { at, out } = skinPoint(kind, rootPos, rootQuat);
        d.spawnParticle(at, [out[0] * between(1, 2.6), between(0.4, 1.8), out[2] * between(1, 2.6)], {
          life: between(0.7, 1.1), size0: between(0.06, 0.1), size1: 0.03, color: ICHOR, drag: 5, buoyancy: -0.4, wobble: 0.04, alpha: 0.95, fadeExp: 1.2,
        });
      }
    }
  }
  const st = (kind: MonsterModelId) => MONSTER_STATS[kind].size[0];

  /** 击杀瞬间：气泡、少量点缀（主要演出在 dying() 里）。 */
  function deathBurst(at: Point, kind: MonsterModelId): void {
    bubbles(at, 30, 0.6, 1.4);
    const cloud = (color: Point, count: number, size: [number, number], grow: number, life: [number, number], alpha: number, rise: number) => {
      for (let i = 0; i < count; i++) d.spawnParticle(add(at, [jitter() * 0.3, jitter() * 0.3, jitter() * 0.3]),
        [jitter() * 0.6, rise + jitter() * 0.2, jitter() * 0.6], {
          life: between(...life), size0: between(...size), size1: grow, color, drag: 2.5, buoyancy: 0.15, wobble: 0.08, alpha, fadeExp: 1.2,
        });
    };
    if (kind === 'drowned') cloud(INK, 14, [0.16, 0.24], 0.55, [1.6, 2.2], 0.8, 0.1);
    else if (kind === 'crab') {
      for (let i = 0; i < 16; i++) d.spawnParticle(add(at, [0, 0.4, 0]), [jitter() * 2, between(0.6, 2.2), jitter() * 2], {
        life: between(0.8, 1.3), size0: between(0.03, 0.05), size1: 0.02, color: RUST, drag: 4, buoyancy: -0.8, wobble: 0.02, alpha: 1, fadeExp: 1,
      });
      for (let i = 0; i < 10; i++) d.spawnSpark(add(at, [0, 0.5, 0]), [jitter() * 3, between(0.5, 2.5), jitter() * 3], {
        life: between(0.12, 0.2), size0: 0.045, size1: 0.01, color: i % 2 ? [2.4, 1.2, 0.35] : HOT_WHITE, drag: 5, buoyancy: -2, alpha: 1,
      });
    }
  }
  function bubbles(at: Point, count: number, spread: number, speed: number): void {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      d.spawnParticle(add(at, [Math.cos(a) * spread * Math.random(), Math.random() * 0.1, Math.sin(a) * spread * Math.random()]),
        [Math.cos(a) * speed * Math.random(), between(0.4, 1.4), Math.sin(a) * speed * Math.random()], {
          life: between(0.7, 1.3), size0: between(0.03, 0.06), size1: 0.018, color: BUBBLE, drag: 3, buoyancy: 0.9, wobble: 0.12, alpha: 0.85,
        });
    }
  }

  return {
    /** 实怪场专属事件：玩家挨打、怪物出手、电弹出膛、死亡。 */
    event(ev: LabEvent): void {
      const cam = d.camPos();
      if (ev.kind === 'playerHit') {
        d.shakeCamera(ev.heavy ? 0.95 : ev.monster === 'eel' ? 0.6 : 0.38, ev.heavy ? 0.42 : 0.24);
      } else if (ev.kind === 'monsterStrike') {
        if (ev.monster === 'juggernaut') {
          // 重砸：按判定半径画贴地冲击波，镜头震动按三维距离衰减。
          const ground: Point = [ev.pos[0], ev.pos[1] + 0.05, ev.pos[2]];
          bubbles(ground, 34, 0.7, 2.4);
          shockwave(ground);
          const dist = Math.hypot(ground[0] - cam[0], ground[1] - cam[1], ground[2] - cam[2]);
          const near = ARENA_TUNING.slamWave, far = 5.5;
          const amp = dist <= near ? 0.85 : dist < far ? 0.85 * (1 - (dist - near) / (far - near)) ** 2 : 0;
          if (amp > 0) d.shakeCamera(amp, 0.36);
        } else if (ev.monster === 'crab') bubbles([ev.pos[0], floorAt(ev.pos) + 0.1, ev.pos[2]], 12, 0.4, 1.2);
        else bubbles(ev.pos, 6, 0.25, 0.8);
      } else if (ev.kind === 'bolt') {
        for (let k = 0; k < 16; k++) d.spawnSpark(ev.pos, [ev.dir[0] * between(1, 4) + jitter(), ev.dir[1] * between(1, 4) + jitter(), ev.dir[2] * between(1, 4) + jitter()], {
          life: between(0.12, 0.25), size0: between(0.05, 0.08), size1: 0.015, color: k % 2 ? ARC_WHITE : ARC_CYAN, drag: 6, buoyancy: 0, alpha: 1,
        });
      } else if (ev.kind === 'death') {
        deathBurst(ev.pos, ev.monster as MonsterModelId);
      }
    },
    draw(s: ArenaSandbox, dt: number): void {
      current=s;
      // 眩晕：持续轻微的镜头震荡。
      if (s.stun > 0) d.shakeCamera(0.16 + 0.1 * Math.min(1, s.stun), 0.12);
      stepRings(dt);
      const seen = new Set<Target>();
      for (const t of s.targets) if (t.monster) { seen.add(t); drawMonster(t, dt); }
      for (const [t, v] of views) if (!seen.has(t)) { drop(v); views.delete(t); }
      drawBolts(s, dt);
      aiDebug.draw(s);
      stepPuffs(dt);
      stepDebris(dt);
    },
    dispose(): void {
      aiDebug.dispose();
      for (const v of views.values()) drop(v);
      views.clear();
      for (const v of bolts.values()) { d.remove(v.core); world.despawn(v.lamp).unwrap(); }
      bolts.clear();
      for (const p of debris) d.remove(p.entity);
      for (const p of puffs) d.remove(p.entity);
      puffs.length = 0;
      for (const r of rings) for (const e of r.cubes) d.remove(e);
      rings.length = 0;
    },
  };
}
