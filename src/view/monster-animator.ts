import { MONSTER_STATS } from '../data/arena-gallery.ts';
import { MONSTER_MODELS, type MonsterModelId } from '../data/monster-models.ts';
import type { V3 } from '../data/voxel-shapes.ts';
import { quatMul, turnY, type Quat } from '../logic/placement.ts';
import type { MonsterState } from '../logic/monster-arena.ts';

/**
 * 3B-1 怪物程序化骨骼动画：按 MONSTER_MODELS 的真实 parent / pivot 关节链摆姿势，
 * 与 3A 展台 specimen() 同一套父子层级变换。纯数学，不依赖引擎，便于单测。
 *
 * 出招节奏：清晰蓄力停顿（缓出到位后微颤）→ 爆发加速出手（~70ms 过冲到 118%）→ 惯性滞留 → 后摇回收。
 */
const IDENTITY: Quat = [0, 0, 0, 1];
const qx = (a: number): Quat => [Math.sin(a / 2), 0, 0, Math.cos(a / 2)];
const qz = (a: number): Quat => [0, 0, Math.sin(a / 2), Math.cos(a / 2)];
/** 与 monster-gallery 的 rotation() 同序（先 roll、再 pitch、最后 yaw），单位弧度。正 pitch 前倾 / 低头。 */
export const rot = (pitch: number, yaw = 0, roll = 0): Quat => quatMul(turnY(yaw), quatMul(qx(pitch), qz(roll)));
const clamp = (v: number, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const smooth = (t: number) => { const c = clamp(t); return c * c * (3 - 2 * c); };
const outCubic = (t: number) => 1 - (1 - clamp(t)) ** 3;
const inQuad = (t: number) => clamp(t) ** 2;
const deg = Math.PI / 180;

export function rotateV(q: Readonly<Quat>, v: V3): V3 {
  const [x, y, z, w] = q;
  const [a, b, c] = quatMul(quatMul(q, [...v, 0]), [-x, -y, -z, w]);
  return [a, b, c];
}

export interface MonsterView {
  /** 各关节相对父关节的局部旋转。 */
  pose: Record<string, Quat>;
  /** 模型脚底原点的额外位移（模型局部坐标，m）。 */
  offset: V3;
  hidden: Set<string>;
  /** 0..1：电鳗电囊 / 潜航傀面罩聚能亮度。 */
  glow: number;
  /** 0..1：死亡后整体缩小消散（沉入甲板前）。 */
  fade: number;
}
export interface AnimTarget { shield: boolean; exposed: boolean; hp: number }

/** 蓄力量 cock（0..1）与出手量 hit（0..1.18 过冲）。 */
export function attackCurve(m: MonsterState): { cock: number; hit: number } {
  const st = MONSTER_STATS[m.kind];
  if (m.phase === 'windup') {
    const u = m.phaseLength > 0 ? m.phaseTime / m.phaseLength : 1;
    // 前 60% 缓出到位，后 40% 停在满蓄并微颤：给玩家读招的停顿。
    const tremble = u > 0.6 ? Math.sin(m.clock * 46) * 0.035 : 0;
    return { cock: outCubic(u / 0.6) + tremble, hit: 0 };
  }
  if (m.phase === 'recover') {
    const tau = m.phaseTime, length = Math.max(st.recover, 0.01);
    const snap = tau < 0.07 ? 1.18 * inQuad(tau / 0.07) : 1 + 0.18 * Math.max(0, 1 - (tau - 0.07) / 0.13);
    const back = smooth((tau - 0.45 * length) / (0.55 * length));
    return { cock: Math.max(0, 1 - tau / 0.05), hit: snap * (1 - back) };
  }
  return { cock: 0, hit: 0 };
}

/** 受击脉冲：0→峰值 50ms 起、再指数回落。返回模型局部的后仰（pitch）、侧倾（roll）、扭转（yaw）与平移。 */
function reaction(m: MonsterState) {
  const r = m.react;
  if (!r) return { pitch: 0, roll: 0, yaw: 0, push: [0, 0, 0] as V3 };
  const k = r.strength * (r.age < 0.05 ? r.age / 0.05 : Math.exp(-(r.age - 0.05) * 7));
  // 世界方向转到模型局部（逆 turnY(yaw)）。
  const c = Math.cos(m.yaw), s = Math.sin(m.yaw);
  const lx = r.dir[0] * c - r.dir[2] * s, lz = r.dir[0] * s + r.dir[2] * c;
  return { pitch: lz * k * 0.42, roll: -lx * k * 0.32, yaw: lx * k * 0.28, push: [lx * k * 0.07, 0, lz * k * 0.07] as V3 };
}

const pose = (): Record<string, Quat> => ({});
const set = (p: Record<string, Quat>, id: string, q: Quat) => { p[id] = p[id] ? quatMul(p[id], q) : q; };

export function animateMonster(m: MonsterState, t: AnimTarget, floorGap: number): MonsterView {
  const p = pose(), hidden = new Set<string>();
  const st = MONSTER_STATS[m.kind];
  const c = m.clock, w = clamp(m.speed / st.speed);
  const { cock, hit } = attackCurve(m);
  const rx = reaction(m);
  const offset: [number, number, number] = [rx.push[0], 0, rx.push[2]];
  let glow = 0;
  const root = MONSTER_MODELS[m.kind][0].id;
  switch (m.kind) {
    case 'drowned': {
      // 水下失重漂浮：整体起伏、微歪头、四肢慵懒划水；游动时躯干前倾、腿部打水。
      const g = m.stride * 2.4;
      offset[1] += Math.sin(c * 1.3) * 0.05;
      set(p, 'torso', rot(0.1 + 0.28 * w + Math.sin(c * 1.1) * 0.03 + 0.3 * cock + 0.38 * hit, Math.sin(c * 0.5) * 0.06, Math.sin(c * 0.6) * 0.07));
      for (const [side, sgn] of [['l', -1], ['r', 1]] as const) {
        const paddle = Math.sin(c * 1.6 + (sgn > 0 ? Math.PI : 0)) * 0.25 * (1 - cock);
        const swim = Math.sin(g + (sgn > 0 ? Math.PI : 0)) * 0.4 * w;
        // 蓄势：双臂向后外张；出手：向前下爪击。
        set(p, 'arm-' + side, rot(-0.35 + paddle + swim * 0.5 + 1.0 * cock - 1.75 * hit, sgn * 0.2 * cock, sgn * (0.15 + 0.35 * cock - 0.2 * hit)));
        set(p, 'leg-' + side, rot(Math.sin(c * 1.4 + (sgn > 0 ? 1.3 : 0)) * 0.16 + Math.sin(g + (sgn > 0 ? 0 : Math.PI)) * 0.45 * w - 0.15 * cock, 0, sgn * 0.04));
      }
      break;
    }
    case 'eel': {
      const charging = m.phase === 'windup';
      const fired = c - m.firedAt;
      const amp = charging ? 0.05 : 0.2 + 0.16 * w;
      const omega = charging ? 2 : 3 + 3.5 * w;
      const chain = ['seg-1', 'seg-2', 'seg-3', 'tail'];
      chain.forEach((id, i) => {
        const wave = Math.sin(c * omega - (i + 1) * 1.1) * amp * (i === 3 ? 1.35 : 1);
        // 蓄力时尾巴高频微颤稳姿。
        const tremble = charging && i >= 2 ? Math.sin(c * 38 + i) * 0.05 : 0;
        set(p, id, rot(Math.sin(c * omega * 0.5 - i) * 0.05, wave + tremble));
      });
      // 头部持续锁向玩家（俯仰），游动时轻微反向摆头。
      set(p, 'head', rot(-m.aim * (charging ? 1 : 0.4), Math.sin(c * omega) * -0.06 * (charging ? 0 : 1)));
      // 口瓣：静止模型是张开的，1 = 合拢，负值 = 猛烈外翻露出深喉。
      let mouth = 0.85 + 0.15 * Math.sin(c * 1.7);
      if (charging) mouth = 1 - 2.3 * outCubic((m.phaseTime / Math.max(0.01, m.phaseLength)) / 0.4) + Math.sin(c * 50) * 0.08;
      else if (fired >= 0 && fired < 0.45) mouth = fired < 0.1 ? -1.3 : -1.3 + 2.15 * smooth((fired - 0.1) / 0.35);
      const a = 16 * deg;
      set(p, 'lip-upper', rot(a * mouth)); set(p, 'jaw', rot(-a * 1.06 * mouth));
      set(p, 'lip-l', rot(0, a * mouth)); set(p, 'lip-r', rot(0, -a * mouth));
      const lit = charging || (fired >= 0 && fired < 0.35);
      glow = charging ? 0.4 + 0.6 * outCubic(m.phaseTime / Math.max(0.01, m.phaseLength)) : lit ? 1 - fired / 0.35 : 0;
      hidden.add(lit ? 'organ-dim' : 'organ-lit');
      offset[1] += Math.sin(c * 1.2) * 0.04;
      break;
    }
    case 'spider': {
      // 对角交错步态：l1 r2 l3 r4 一组，r1 l2 r3 l4 另一组。
      const g = m.stride * Math.PI * 2 + c * 0.2;
      const resting = m.phase === 'rest';
      const lead = m.combo % 2 === 0 ? -1 : 1;
      offset[1] += Math.sin(c * 2) * 0.008 - (resting ? 0.05 : 0) + Math.abs(Math.sin(g)) * 0.02 * w;
      offset[2] += 0.22 * hit;
      set(p, 'body', rot(-0.22 * cock + 0.32 * hit + (resting ? Math.sin(c * 5) * 0.03 : 0)));
      for (const [side, sgn] of [['l', -1], ['r', 1]] as const) {
        for (let i = 1; i <= 4; i++) {
          const group = (i + (sgn > 0 ? 1 : 0)) % 2;
          const ph = g + group * Math.PI;
          const swing = Math.cos(ph) * 0.34 * w;
          const lift = Math.max(0, Math.sin(ph)) * 0.32 * w + (resting ? 0 : Math.sin(c * 3 + i) * 0.015);
          let pitch = 0, yaw = -sgn * swing, roll = sgn * lift;
          if (i <= 2) {
            // 扑击：前两对长足高扬、交替猛扑。
            const bias = i === 1 ? 1 : 0.6;
            const k = bias * (sgn === lead ? 1 : 0.75);
            pitch += (-0.55 * cock + 0.4 * hit) * k;
            roll += sgn * (0.35 * cock - 0.12 * hit) * k;
            yaw += -sgn * 0.15 * cock * k;
          }
          set(p, `leg-${side}-${i}`, rot(pitch, yaw, roll));
        }
        // 双螯牙：蓄力张开，出手咬合。
        set(p, 'fang-' + side, rot(-0.1 * cock, sgn * (0.5 * cock - 0.2 * hit)));
      }
      break;
    }
    case 'crab': {
      const g = m.stride * 3.2;
      const broken = !t.shield;
      hidden.add(broken ? 'shell' : 'shell-broken');
      offset[1] += Math.abs(Math.sin(g)) * 0.03 * w + Math.sin(c * 1.4) * 0.006;
      // 破盾后步态焦躁：抖动更快更大。
      const fret = broken ? Math.sin(c * 7.5) * 0.06 : 0;
      set(p, 'body', rot(-0.12 * cock + 0.16 * hit, Math.sin(g) * 0.04 * w + fret * 0.5, Math.sin(g) * 0.05 * w));
      set(p, 'legs', rot(0, Math.sin(g * 2) * 0.09 * w, Math.sin(c * 1.4) * 0.01));
      // 带盾巨螯护在胸前；破盾双螯失衡外张。
      const guardL = broken ? rot(-31 * deg, -26 * deg) : rot(-8 * deg, 12 * deg);
      const guardR = broken ? rot(19 * deg, 20 * deg) : rot(-12 * deg, -13 * deg);
      // 后摇破绽：双螯外张，露出软腹。
      const open = m.phase === 'recover' ? smooth(m.phaseTime / 0.12) * (1 - smooth((m.phaseTime - 0.7) / 0.2)) : 0;
      set(p, 'claw-l', quatMul(guardL, rot(-1.0 * cock + 0.55 * hit + fret, -0.3 * cock - 0.35 * open, 0)));
      set(p, 'claw-r', quatMul(guardR, rot(-0.75 * cock + 0.45 * hit - fret, 0.25 * cock + 0.35 * open, 0)));
      break;
    }
    case 'juggernaut': {
      const g = m.stride * 1.7;
      offset[1] += -Math.abs(Math.sin(g)) * 0.05 * w - 0.07 * hit;
      set(p, 'torso', rot(-0.18 * cock + 0.36 * hit + 0.05 * w, Math.sin(g) * 0.05 * w, Math.sin(g) * 0.04 * w + Math.sin(c * 0.8) * 0.01));
      for (const [side, sgn] of [['l', -1], ['r', 1]] as const) {
        const step = Math.sin(g + (sgn > 0 ? Math.PI : 0));
        // 双臂高举过顶蓄力 → 向下重砸。
        set(p, 'arm-' + side, rot(-step * 0.26 * w - 2.55 * cock + 1.95 * hit, 0, sgn * (0.06 + 0.12 * cock)));
        set(p, 'leg-' + side, rot(step * 0.4 * w - 0.1 * hit, 0, 0));
      }
      glow = m.phase === 'windup' ? 0.5 + 0.5 * Math.sin(c * 22) : 0;
      break;
    }
  }
  // 受击：后仰 / 扭转硬直；死亡：失力翻倒并沉底。
  set(p, root, rot(rx.pitch, rx.yaw, rx.roll));
  let fade = 0;
  if (m.phase === 'dead') {
    const d = smooth(m.deathTime / 1.2);
    const sink = Math.max(0, m.deathTime - 1.7) * 0.7;
    if (m.kind === 'drowned') { set(p, root, rot(1.15 * d, 0, 0.4 * d)); offset[1] -= floorGap * d * 0.6 + 0.15 * d + sink; }
    else if (m.kind === 'eel') { set(p, root, rot(0.2 * d, 0, 2.6 * d)); offset[1] -= (floorGap - 0.25) * d + sink; }
    else if (m.kind === 'spider') {
      for (const side of ['l', 'r'] as const) for (let i = 1; i <= 4; i++)
        set(p, `leg-${side}-${i}`, rot(0, 0, (side === 'l' ? 1 : -1) * -1.0 * d));
      offset[1] -= 0.25 * d + sink;
    } else if (m.kind === 'crab') { set(p, root, rot(0.15 * d, 0, 0.55 * d)); offset[1] -= 0.18 * d + sink; }
    else { set(p, root, rot(1.25 * d, 0, 0.12 * d)); offset[1] -= 0.4 * d + sink; offset[2] += 0.5 * d; }
    fade = smooth((m.deathTime - 2.2) / 0.9);
  }
  return { pose: p, offset, hidden, glow, fade };
}

export interface RiggedPart { id: string; pos: V3; quat: Quat }
/** 与 specimen() 相同的父子层级：子关节 = 父关节位置 + 父旋转 ·（子 pivot − 父 pivot），旋转逐级相乘。 */
export function rigMonster(kind: MonsterModelId, base: V3, facing: Quat, p: Readonly<Record<string, Quat>>): RiggedPart[] {
  const joints = new Map<string, { pos: V3; quat: Quat; rest: V3 }>();
  const root = { pos: base, quat: facing, rest: [0, 0, 0] as V3 };
  const out: RiggedPart[] = [];
  for (const { id, parent, model } of MONSTER_MODELS[kind]) {
    const j = parent === null ? root : joints.get(parent)!;
    const rel: V3 = [model.pivot[0] - j.rest[0], model.pivot[1] - j.rest[1], model.pivot[2] - j.rest[2]];
    const d = rotateV(j.quat, rel);
    const pos: V3 = [j.pos[0] + d[0], j.pos[1] + d[1], j.pos[2] + d[2]];
    const quat = quatMul(j.quat, p[id] ?? IDENTITY);
    joints.set(id, { pos, quat, rest: model.pivot });
    out.push({ id, pos, quat });
  }
  return out;
}
