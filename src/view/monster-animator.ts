import { MONSTER_STATS } from '../data/arena-gallery.ts';
import { MONSTER_MODELS, type MonsterModelId } from '../data/monster-models.ts';
import type { V3 } from '../data/voxel-shapes.ts';
import { quatMul, turnY, type Quat } from '../logic/placement.ts';
import { liveStats, type MonsterState } from '../logic/monster-arena.ts';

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

/** 由前方 fwd 与上方 up 构造整体朝向：模型 +Z → fwd，+Y → up（先正交化，fwd 优先）。 */
export function basisQuat(fwd: readonly number[], up: readonly number[]): Quat {
  const n = (v: number[]) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0]/l, v[1]/l, v[2]/l]; };
  const cross = (a: number[], b: number[]) => [a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0]];
  const z = n([...fwd]);
  let x = cross([...up], z);
  if (Math.hypot(x[0], x[1], x[2]) < 1e-4) x = cross([0, 0, 1], z);
  if (Math.hypot(x[0], x[1], x[2]) < 1e-4) x = cross([1, 0, 0], z);
  x = n(x);
  const y = cross(z, x);
  // 列向量 x, y, z 组成的旋转矩阵 → 四元数。
  const [m00, m01, m02, m10, m11, m12, m20, m21, m22] = [x[0], y[0], z[0], x[1], y[1], z[1], x[2], y[2], z[2]];
  const tr = m00 + m11 + m22;
  if (tr > 0) { const k = Math.sqrt(tr + 1) * 2; return [(m21 - m12) / k, (m02 - m20) / k, (m10 - m01) / k, k / 4]; }
  if (m00 > m11 && m00 > m22) { const k = Math.sqrt(1 + m00 - m11 - m22) * 2; return [k / 4, (m01 + m10) / k, (m02 + m20) / k, (m21 - m12) / k]; }
  if (m11 > m22) { const k = Math.sqrt(1 + m11 - m00 - m22) * 2; return [(m01 + m10) / k, k / 4, (m12 + m21) / k, (m02 - m20) / k]; }
  const k = Math.sqrt(1 + m22 - m00 - m11) * 2;
  return [(m02 + m20) / k, (m12 + m21) / k, k / 4, (m10 - m01) / k];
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

/**
 * 蓄力量 cock（0..1）与出手量 hit（0..1.18 过冲）。各怪蓄力曲线不同、全程连贯无颤抖：
 * 溺尸匀加速拧腰引臂；潜航傀沉肩后仰、到顶微微过冲再压稳（重物惯性）；巨蛛与狂暴蟹快速缓出。
 */
/** 死亡瓦解开始时刻（倒地演出之后）；显示层在这一刻把尸体碎成体素碎块。 */
export const DISSOLVE_AT = 1.25;

/** 后摇里真正做动作的时长；其余时间静止（破绽窗口）。 */
const RECOVER_MOTION: Partial<Record<MonsterState['kind'], number>> = { crab: 0.9, juggernaut: 1.0 };

export function attackCurve(m: MonsterState): { cock: number; hit: number } {
  const st = liveStats(m);
  if (m.phase === 'windup') {
    const u = m.phaseLength > 0 ? clamp(m.phaseTime / m.phaseLength) : 1;
    let cock: number;
    if (m.kind === 'juggernaut') cock = u < 0.82 ? 1.06 * smooth(u / 0.82) : 1.06 - 0.06 * smooth((u - 0.82) / 0.18);
    else if (m.kind === 'drowned') cock = smooth(u) * (0.85 + 0.15 * u);
    else if (m.kind === 'crab' && !m.rage) cock = 1 - (1 - u) ** 2.4;
    else cock = outCubic(u);
    return { cock, hit: 0 };
  }
  if (m.phase === 'recover') {
    // 砸下与收回按原节奏（寄居蟹 0.9 s、潜航傀 1.0 s）做完，后摇多出来的时间停在收回后的姿势上，不拖成慢动作蓄力。
    const motion = m.rage ? st.recover : RECOVER_MOTION[m.kind] ?? st.recover;
    const tau = m.phaseTime, length = Math.max(Math.min(st.recover, motion), 0.01);
    const rise = Math.min(0.07, length * 0.3);
    const snap = tau < rise ? 1.18 * inQuad(tau / rise) : 1 + 0.18 * Math.max(0, 1 - (tau - rise) / 0.13);
    const back = smooth((tau - 0.45 * length) / (0.55 * length));
    return { cock: Math.max(0, 1 - tau / Math.min(0.05, rise)), hit: snap * (1 - back) };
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
/** 本次出手用哪一侧：swing 在出手瞬间 +1，所以后摇阶段要退回上一侧。-1 = l，+1 = r。 */
const swingSide = (m: MonsterState) => ((m.swing - (m.phase === 'recover' ? 1 : 0)) % 2 === 0 ? -1 : 1);

// Hip-to-toe vectors of the right legs in the spider rig. The left legs mirror X.
const SPIDER_TOES: readonly V3[] = [
  [.752, -.444, .503], [.867, -.444, .199], [.859, -.444, -.272], [.718, -.444, -.526],
];

/** Keep the yaw sweep in the support plane and lift only the swinging toe along the surface normal. */
function spiderStep(i: number, side: number, yaw: number, lift: number): Quat {
  const [x, y, z] = SPIDER_TOES[i];
  const turn = turnY(yaw);
  const [tx, , tz] = rotateV(turn, [x * side, y, z]);
  const reach = Math.hypot(tx, tz);
  // The hip pivot is 0.468 m above the support plane. Leave room for the rounded toe tip.
  const targetY = 0.016 - 0.468 + lift;
  const tilt = Math.asin(targetY / Math.hypot(reach, y)) - Math.atan2(y, reach);
  const sin = Math.sin(tilt / 2) / reach;
  return quatMul([-tz * sin, 0, tx * sin, Math.cos(tilt / 2)], turn);
}

export function animateMonster(m: MonsterState, t: AnimTarget, floorGap: number): MonsterView {
  const p = pose(), hidden = new Set<string>();
  const st = liveStats(m);
  const c = m.clock, w = clamp(m.speed / st.speed);
  const { cock, hit } = attackCurve(m);
  const rx = reaction(m);
  const offset: [number, number, number] = [rx.push[0], 0, rx.push[2]];
  let glow = 0;
  let rootPitch = rx.pitch, rootYaw = rx.yaw, rootRoll = rx.roll;
  const root = MONSTER_MODELS[m.kind][0].id;
  const engaged = m.phase === 'windup' || m.phase === 'recover';
  switch (m.kind) {
    case 'drowned': {
      // 水下失重漂浮；攻击为单臂左右交替斜向横扫：拧腰引臂向外后方 → 斜劈横扫过身前 + 躯干拧转前探。
      const g = m.stride * 2.4;
      const side = swingSide(m);
      offset[1] += Math.sin(c * 1.3) * 0.05;
      // 遇低梁 / 转弯自动俯身：整身绕躯干枢轴前倾到水平。stoop 由逻辑层按原朝向插值一半的速率缓动（3B2-P6）。
      rootPitch += (m.stoop ?? 0) * Math.PI / 2;
      set(p, 'torso', rot(0.1 + 0.28 * w + Math.sin(c * 1.1) * 0.03 + 0.08 * cock + 0.36 * hit,
        Math.sin(c * 0.5) * 0.06 + side * (0.55 * cock - 0.5 * hit), Math.sin(c * 0.6) * 0.07 - side * 0.08 * hit));
      for (const [id, sgn] of [['l', -1], ['r', 1]] as const) {
        const paddle = Math.sin(c * 1.6 + (sgn > 0 ? Math.PI : 0)) * 0.25;
        const swim = Math.sin(g + (sgn > 0 ? Math.PI : 0)) * 0.4 * w;
        const rest = -0.35 + paddle + swim * 0.5;
        if (engaged && sgn === side)
          set(p, 'arm-' + id, rot(rest * (1 - cock) + 0.45 * cock - 1.25 * hit, sgn * 0.25 * cock, sgn * (0.15 + 1.35 * cock - 0.5 * hit)));
        else if (engaged)
          set(p, 'arm-' + id, rot(-0.55 + paddle * 0.3, 0, sgn * 0.12));
        else set(p, 'arm-' + id, rot(rest, 0, sgn * 0.15));
        set(p, 'leg-' + id, rot(Math.sin(c * 1.4 + (sgn > 0 ? 1.3 : 0)) * 0.16 + Math.sin(g + (sgn > 0 ? 0 : Math.PI)) * 0.45 * w
          - (sgn === side ? 0.12 : 0) * hit, 0, sgn * 0.04));
      }
      break;
    }
    case 'eel': {
      const charging = m.phase === 'windup', fleeing = m.phase === 'flee';
      const fired = c - m.firedAt;
      const baseAmp = 0.2 + 0.16 * w;
      const enter = smooth(m.phaseTime / 0.12);
      const amp = charging ? baseAmp + (0.05 - baseAmp) * enter
        : fleeing ? baseAmp + (0.62 - baseAmp) * enter : baseAmp;
      const pitchAmp = 0.05 + (fleeing ? 0.15 * enter : 0);
      const phase = m.swimPhase;
      const chain = ['seg-1', 'seg-2', 'seg-3', 'tail'];
      chain.forEach((id, i) => {
        const wave = Math.sin(phase - (i + 1) * 1.1) * amp * (i === 3 ? 1.4 : 1);
        // 蓄力时尾巴小幅摆动稳姿（低频、连贯）。
        const steady = charging && i >= 2 ? Math.sin(c * 5.4 + i) * 0.04 : 0;
        set(p, id, rot(Math.sin(phase * 0.5 - i) * pitchAmp, wave + steady));
      });
      // 头部持续锁向玩家（俯仰），游动时轻微反向摆头。
      set(p, 'head', rot(-m.aim * (charging ? 1 : 0.4), Math.sin(phase) * -0.06 * (charging ? 0 : 1)));
      // 受惊甩尾急退：整条身体翻滚一圈。
      if (fleeing) rootRoll += Math.PI * 2 * smooth(m.phaseTime / Math.max(0.01, m.phaseLength));
      // 口瓣：静止模型是张开的，1 = 合拢，负值 = 猛烈外翻露出深喉。
      let mouth = 0.85 + 0.15 * Math.sin(c * 1.7);
      if (charging) mouth = 1 - 2.3 * outCubic((m.phaseTime / Math.max(0.01, m.phaseLength)) / 0.4);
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
      // 对角两组只随位移换相，低速平滑收回足端摆幅，原地转向沿用镜像支撑姿态。
      const g = m.stride * Math.PI * 2;
      const telegraphing = m.leapTelegraph > 0;
      const tele = telegraphing ? clamp(1 - m.leapTelegraph / 0.28) : 0;
      const crouch = telegraphing ? smooth(tele) : 0;
      const gait = telegraphing || m.phase === 'rest' || m.phase === 'dead' ? 0 : smooth((w - .045) / .4);
      const leaping = m.phase === 'leap', falling = m.phase === 'fall';
      const k = m.combo, jab = engaged && k < 2, pounce = engaged && k === 2;
      const jabSide = k === 0 ? -1 : 1;
      let bodyPitch = 0;
      if (jab) offset[2] += 0.12 * hit;
      if (pounce) {
        // 第 3 击：压低身姿 → 跃扑前窜 + 双螯牙猛咬。
        offset[1] += -0.12 * cock + 0.14 * hit; offset[2] += 0.5 * hit;
        bodyPitch += 0.2 * cock - 0.28 * hit;
      }
      if (telegraphing) {
        // 飞扑起跳前 0.25–0.3s 压身蓄力：后缩压低身躯并抬首微颤，让玩家肉眼可读即将扑下。
        offset[1] -= 0.22 * crouch;
        offset[2] -= 0.14 * crouch;
        bodyPitch -= 0.28 * crouch + Math.sin(c * 42) * 0.03 * crouch;
      }
      if (leaping) bodyPitch -= 0.15;
      set(p, 'body', rot(bodyPitch));
      for (const [id, sgn] of [['l', -1], ['r', 1]] as const) {
        const ahead = -sgn; // 左足正 yaw 向前、右足负 yaw 向前
        for (let i = 1; i <= 4; i++) {
          const group = (i + (sgn > 0 ? 1 : 0)) % 2;
          const ph = g + group * Math.PI;
          const lift = Math.max(0, Math.sin(ph)) ** 2 * .105 * gait;
          let yaw = ahead * Math.cos(ph) * .115 * gait;
          if (m.tuck) {
            // 向各自的前后端镜像收腿，给相邻腿保留间距。
            yaw = yaw * (1 - m.tuck) + (i <= 2 ? ahead : -ahead) * .53 * m.tuck;
          }
          const step = spiderStep(i - 1, sgn, yaw, lift);
          let pitch = 0, attackYaw = 0, roll = 0;
          if (i === 1 && jab && sgn === jabSide) {
            // 前 2 击：左右前足交替直刺戳击（先高抬后拉，再笔直向前下戳）。
            pitch += -0.8 * cock + 0.38 * hit;
            attackYaw += ahead * (-0.3 * cock + 0.6 * hit);
            roll += sgn * 0.25 * cock;
          } else if (i <= 2 && pounce) {
            pitch += (-0.6 * cock + 0.3 * hit) * (i === 1 ? 1 : 0.6);
            attackYaw += ahead * 0.35 * hit;
          }
          if (telegraphing) {
            // 蓄力预兆：第一对前足高扬外张、第二对半抬、后足后蹬蓄势。
            if (i === 1) { pitch -= 0.95 * crouch; attackYaw += ahead * 0.45 * crouch; roll += sgn * 0.35 * crouch; }
            else if (i === 2) { pitch -= 0.45 * crouch; attackYaw += ahead * 0.2 * crouch; }
            else { pitch += 0.32 * crouch; attackYaw -= ahead * 0.28 * crouch; }
          }
          if (leaping) { pitch += i <= 2 ? -0.7 : 0.25; attackYaw += ahead * (i <= 2 ? 0.4 : -0.35); }
          if (falling) roll += sgn * Math.sin(c * 14 + i) * 0.3;
          set(p, `leg-${id}-${i}`, quatMul(step, rot(pitch, attackYaw, roll)));
        }
        // 双螯牙：戳击时微张；第 3 击、蓄力预兆与飞扑时大张后猛咬合。
        const open = telegraphing ? 0.75 * crouch : pounce ? 0.65 * cock - 0.3 * hit : leaping ? 0.6 : jab ? 0.2 * cock : 0;
        set(p, 'fang-' + id, rot(-0.1 * open, sgn * open));
      }
      break;
    }
    case 'crab': {
      const g = m.stride * 3.2;
      const broken = !t.shield;
      hidden.add(broken ? 'shell' : 'shell-broken');
      offset[1] += Math.abs(Math.sin(g)) * 0.03 * w + Math.sin(c * 1.4) * 0.006;
      // 带壳巨螯护在胸前；破壳双螯失衡外张、全身焦躁高频扭动。
      const guardL = broken ? rot(-31 * deg, -26 * deg) : rot(-8 * deg, 12 * deg);
      const guardR = broken ? rot(19 * deg, 20 * deg) : rot(-12 * deg, -13 * deg);
      if (!m.rage) {
        // 带壳：单侧重螯（claw-l）大弧度横扫重拍，副钳护腹；后摇破绽双螯外张露腹。
        const open = m.phase === 'recover' ? smooth((m.phaseTime - 0.22) / 0.15) * (1 - smooth((m.phaseTime - 0.7) / 0.2)) : 0;
        const tuck = Math.max(cock, Math.min(1, hit));
        set(p, 'body', rot(-0.1 * cock + 0.14 * hit, Math.sin(g) * 0.04 * w - 0.24 * cock + 0.3 * hit, Math.sin(g) * 0.05 * w));
        set(p, 'claw-l', quatMul(guardL, rot(-0.55 * cock + 0.3 * hit, -0.75 * cock + 0.65 * hit - 0.5 * open, 0)));
        set(p, 'claw-r', quatMul(guardR, rot(0.2 * tuck * (1 - open), -0.3 * tuck * (1 - open) + 0.5 * open, 0)));
      } else {
        // 狂暴：左右钳极速交替横扫乱砍，身体高频扭动前冲。
        const side = swingSide(m);
        const fret = Math.sin(c * 13) * 0.14;
        offset[2] += 0.14 * hit;
        set(p, 'body', rot(0.08 * hit, fret + side * (0.2 * cock - 0.25 * hit), Math.sin(c * 11) * 0.05 + Math.sin(g) * 0.06 * w));
        const swingClaw = (sgn: number) => engaged && side === sgn
          ? rot(-0.3 * cock + 0.15 * hit, sgn * (0.7 * cock - 0.8 * hit), 0) : rot(Math.sin(c * 9 + sgn) * 0.08, 0, 0);
        set(p, 'claw-l', quatMul(guardL, swingClaw(-1)));
        set(p, 'claw-r', quatMul(guardR, swingClaw(1)));
      }
      set(p, 'legs', rot(0, Math.sin(g * 2) * 0.09 * w, Math.sin(c * 1.4) * 0.01));
      break;
    }
    case 'juggernaut': {
      // 大步沉重迈进；重砸：沉肩后仰、双臂重锚顺势高举过顶 → 自上而下全力砸向身前地面。
      const g = m.stride * 1.7;
      const u = m.phase === 'windup' ? clamp(m.phaseTime / Math.max(0.01, m.phaseLength)) : 0;
      offset[1] += -Math.abs(Math.sin(g)) * 0.05 * w - 0.08 * Math.sin(Math.PI * clamp(u / 0.45)) - 0.14 * hit;
      set(p, 'torso', rot(-0.24 * cock + 0.55 * hit + 0.05 * w, Math.sin(g) * 0.05 * w, Math.sin(g) * 0.04 * w + Math.sin(c * 0.8) * 0.01));
      for (const [id, sgn] of [['l', -1], ['r', 1]] as const) {
        const step = Math.sin(g + (sgn > 0 ? Math.PI : 0));
        set(p, 'arm-' + id, rot(-step * 0.26 * w * (1 - cock) - 2.85 * cock - 0.6 * hit, 0, sgn * (0.06 - 0.14 * cock)));
        set(p, 'leg-' + id, rot(step * 0.4 * w - 0.22 * hit, 0, 0));
      }
      glow = m.phase === 'windup' ? 0.5 + 0.5 * Math.sin(c * 22) : 0;
      break;
    }
  }
  // 受击：后仰 / 扭转硬直；死亡：失力翻倒并沉底。
  set(p, root, rot(rootPitch, rootYaw, rootRoll));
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
    } else if (m.kind === 'crab') {
      set(p, root, rot(0.15 * d, 0, 0.55 * d)); offset[1] -= 0.18 * d + sink;
      // 钟壳失去支撑，从背上向一侧翻落。
      const slip = smooth((m.deathTime - 0.15) / 0.6);
      for (const id of ['shell', 'shell-broken']) set(p, id, rot(-0.35 * slip, 0, -1.25 * slip));
    }
    else { set(p, root, rot(1.25 * d, 0, 0.12 * d)); offset[1] -= 0.4 * d + sink; offset[2] += 0.5 * d; }
    fade = smooth((m.deathTime - DISSOLVE_AT) / 0.3);
  }
  return { pose: p, offset, hidden, glow, fade };
}

export interface RiggedPart { id: string; pos: V3; quat: Quat }
/** 与 specimen() 相同的父子层级：子关节 = 父关节位置 + 父旋转 ·（子 pivot − 父 pivot），旋转逐级相乘。 */
export function rigMonster(kind: MonsterModelId, base: V3, facing: Quat, p: Readonly<Record<string, Quat>>, scale = 1): RiggedPart[] {
  const joints = new Map<string, { pos: V3; quat: Quat; rest: V3 }>();
  const root = { pos: base, quat: facing, rest: [0, 0, 0] as V3 };
  const out: RiggedPart[] = [];
  for (const { id, parent, model } of MONSTER_MODELS[kind]) {
    const j = parent === null ? root : joints.get(parent)!;
    const rel: V3 = [
      (model.pivot[0] - j.rest[0]) * scale,
      (model.pivot[1] - j.rest[1]) * scale,
      (model.pivot[2] - j.rest[2]) * scale,
    ];
    const d = rotateV(j.quat, rel);
    const pos: V3 = [j.pos[0] + d[0], j.pos[1] + d[1], j.pos[2] + d[2]];
    const quat = quatMul(j.quat, p[id] ?? IDENTITY);
    joints.set(id, { pos, quat, rest: model.pivot });
    out.push({ id, pos, quat });
  }
  return out;
}
