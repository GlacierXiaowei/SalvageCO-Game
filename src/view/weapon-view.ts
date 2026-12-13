import { DIVE_BOUNDS } from '../data/room-modules.ts';
import { FixedUpdate, Time, Update, type EntityHandle } from '@forgeax/engine/ecs';
import { createMeshBuilder } from '@forgeax/engine/geometry';
import type { Plugin } from '@forgeax/engine/plugin';
import { MeshFilter, MeshRenderer, PointLight, Points, PointShapeValue, PointSizeUnitsValue } from '@forgeax/engine/render';
import { ChildOf, Name, PROPAGATE_TRANSFORMS_SYSTEM, Transform } from '@forgeax/engine/scene';
import { assetGuid, PACKAGE_IDS } from '../../assets/shared/asset-refs.ts';
import { resolveGameEntity } from '../../assets/shared/scene-refs.ts';
import { ARSENAL, LAB_TOOLS, type LabTool } from '../data/combat-arsenal.ts';
import { INSPECT, HEADLAMP } from '../data/config.ts';
import { COLLECTIBLE_BY_ID } from '../data/collectible-models.ts';
import { packRounds } from '../logic/shell-packs.ts';
import { isGogglesSlot } from '../logic/consumable-slots.ts';
import { UTILITY_POUCH_MESH, SHELL_PACK_MESH, HAND_MESH, HAND_VIEW, HELD_TOOL_SCALE, LAB_MESH_KEYS, LAB_MODELS, SPEAR_MESH } from '../data/game-models.ts';
import { VOXEL_SURFACE_ORDER, lightColor } from '../data/palette.ts';
import type { Point } from '../data/ship.ts';
import { facingQuat } from '../logic/atmosphere.ts';
import { shielded, type CombatSandbox, type LabEvent } from '../logic/combat-sandbox.ts';
import type { ArenaSandbox } from '../logic/monster-arena.ts';
import { createArenaRenderer } from './arena-lab-view.ts';
import { loadCollectibleAssets, mountCollectible } from './collectible-fx.ts';
import type { SalvagePlayer } from './types.ts';

type TutorialCapablePlayer = SalvagePlayer & { tutorialMode?: boolean };
const isTutorialCombat = (p: TutorialCapablePlayer, s: CombatSandbox): boolean =>
  Boolean(p.tutorialMode || 'arena' in s);

type Vec = [number, number, number];
type Quat = [number, number, number, number];
const ZERO: Point = [0,0,0];
const IDENTITY: Quat = [0,0,0,1];
const HELD_TOOL_SIZE: Point = [HELD_TOOL_SCALE, HELD_TOOL_SCALE, HELD_TOOL_SCALE];
const panorama = LAB_MODELS.find(model => model.key === 'mesh/lab/panorama')!;
export function utilityMesh(slot: string | null) {
  return isGogglesSlot(slot) ? panorama.key : packRounds(slot) ? SHELL_PACK_MESH : UTILITY_POUCH_MESH;
}
const srgb = (hex: number): Point => {
  const ch = (shift: number) => {
    const c = ((hex >> shift) & 255) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return [ch(16), ch(8), ch(0)];
};
const srgbBoost = (hex: number, boost = 1): Point => {
  const [r, g, b] = srgb(hex);
  return [r * boost, g * boost, b * boost];
};
// 高饱和提纯色板（线性 RGB 乘系数抗水雾发灰；零灰白/暗青/暗铁渣）
const SKY_BLUE: Point = srgbBoost(0x2ECBFF, 1.38);
const ELECTRIC_CYAN: Point = srgbBoost(0x6CE5FF, 1.34);
const ICE_CORE: Point = srgbBoost(0xD6FAFF, 1.26);
const HIT_FLASH_BLUE: Point = [1.55, 2.15, 2.45];
// 加法高亮火花（HDR 线性 RGB）
const SPARK_GOLD: Point = [2.4, 2.0, 0.55];
const SPARK_HOT_ORANGE: Point = [2.6, 1.35, 0.20];
const SPARK_WHITE_CORE: Point = [2.8, 2.6, 1.4];
// 破盾体素碎甲辅色
const ARMOR_BRONZE: Point = srgb(0xB89146);
const ARMOR_RUST: Point = srgb(0x69594D);
// 便携修复器：对齐针筒药液（med-mint + 自发光 0.1/0.85/0.52）的清透薄荷青绿
const HEAL_EMERALD: Point = srgbBoost(0x28E6A0, 1.24);
const HEAL_BRIGHT: Point = srgbBoost(0x6CFFC4, 1.18);
// 钢矛充能蓝（对齐 combat-hardware.wgsl 矛头 0.14/0.68/0.93 提亮）：突刺尾泡与 E 技能水环共用
const LANCE_BLUE: Point = srgbBoost(0x23ADED, 1.30);
const LANCE_GLOW: Point = srgbBoost(0x52D6FF, 1.26);
// 目标生物受击血液：鲜红喷溅 + 暗红血雾
const BLOOD_RED: Point = srgbBoost(0xFF2238, 1.40);
const BLOOD_DEEP: Point = srgbBoost(0xD0142A, 1.25);
const BLOOD_MIST: Point = srgbBoost(0xC8142A, 1.15);
const MINE_FLASH: Point = [2.2, 2.7, 3.0];
const add = (a: Point,b: Point,k=1): Vec => [a[0]+b[0]*k,a[1]+b[1]*k,a[2]+b[2]*k];
const dot = (a: Point, b: Point) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
const clamp = (v: number) => Math.min(1,Math.max(0,v));
const qx = (angle: number): Quat => [Math.sin(angle/2),0,0,Math.cos(angle/2)];
const qy = (angle: number): Quat => [0,Math.sin(angle/2),0,Math.cos(angle/2)];
const qz = (angle: number): Quat => [0,0,Math.sin(angle/2),Math.cos(angle/2)];
const product = ([x,y,z,w]: Quat,[a,b,c,d]: Quat): Quat => [
  w*a+x*d+y*c-z*b,w*b-x*c+y*d+z*a,w*c+x*b-y*a+z*d,w*d-x*a-y*b-z*c];
const eulerQuat = (rx: number, ry: number, rz: number): Quat => product(product(qy(ry), qx(rx)), qz(rz));
const orient = (dir:Point) => facingQuat(Math.atan2(dir[0],-dir[2]),Math.asin(Math.min(1,Math.max(-1,dir[1]))));
const sprinkle = () => Math.random()*2-1;
const randRange = (lo: number, hi: number) => lo + Math.random() * (hi - lo);
const cross = (a: Point, b: Point): Vec => [
  a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0],
];
const norm = (v: Point): Vec => {
  const len = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0]/len, v[1]/len, v[2]/len];
};
const basisOf = (dir: Point): { r: Vec; u: Vec } => {
  const ref: Point = Math.abs(dir[1]) > 0.92 ? [1, 0, 0] : [0, 1, 0];
  const r = norm(cross(dir, ref));
  return { r, u: norm(cross(r, dir)) };
};
const rotateVec = ([x, y, z, w]: Quat, [vx, vy, vz]: Vec): Vec => {
  const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
  return [vx + w * tx + (y * tz - z * ty), vy + w * ty + (z * tx - x * tz), vz + w * tz + (x * ty - y * tx)];
};
const randDir = (): Vec => {
  const z = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, s = Math.sqrt(Math.max(0, 1 - z * z));
  return [s * Math.cos(a), z, s * Math.sin(a)];
};
const surfacePoint = (camPos: Point, targetCenter: Point, dir: Point): Vec => {
  const dx = targetCenter[0] - camPos[0], dz = targetCenter[2] - camPos[2], horiz = Math.hypot(dx, dz);
  if (horiz < 0.01) return [targetCenter[0], targetCenter[1], targetCenter[2]];
  const pull = Math.min(0.42, horiz * 0.45);
  const sx = targetCenter[0] - (dx / horiz) * pull, sz = targetCenter[2] - (dz / horiz) * pull;
  const dist = Math.hypot(sx - camPos[0], sz - camPos[2]);
  const sy = Math.min(targetCenter[1] + 0.78, Math.max(targetCenter[1] - 0.78, camPos[1] + dir[1] * dist));
  return [sx, sy, sz];
};
const outExpo = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : 1 - 2 ** (-10 * t));
const inOut = (t: number) => { const c = clamp(t); return c * c * (3 - 2 * c); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerpV3 = (a: Vec, b: Vec, t: number): Vec => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
function slerpQuat(a: Quat, b: Quat, t: number): Quat {
  let dot = a[0]*b[0] + a[1]*b[1] + a[2]*b[2] + a[3]*b[3];
  const target: Quat = dot < 0 ? [-b[0], -b[1], -b[2], -b[3]] : [...b];
  if (dot < 0) dot = -dot;
  if (dot > 0.9995) {
    const res: Quat = [lerp(a[0],target[0],t), lerp(a[1],target[1],t), lerp(a[2],target[2],t), lerp(a[3],target[3],t)];
    const len = Math.hypot(...res) || 1;
    return [res[0]/len, res[1]/len, res[2]/len, res[3]/len];
  }
  const theta0 = Math.acos(Math.min(1, dot)), theta = theta0 * t, sin0 = Math.sin(theta0);
  const s0 = Math.sin(theta0 - theta) / sin0, s1 = Math.sin(theta) / sin0;
  return [a[0]*s0 + target[0]*s1, a[1]*s0 + target[1]*s1, a[2]*s0 + target[2]*s1, a[3]*s0 + target[3]*s1];
}

interface PoseKey {
  t: number;
  off: Vec;
  dyaw: number;
  dpitch: number;
  droll: number;
  ease?: 'inOut' | 'out';
}

function evalTrack(age: number, keys: readonly PoseKey[]): PoseKey {
  if (age < 0 || age >= keys[keys.length - 1].t) return { t: age, off: [0, 0, 0], dyaw: 0, dpitch: 0, droll: 0 };
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i], b = keys[i + 1];
    if (age <= b.t) {
      const span = Math.max(1e-5, b.t - a.t), u = clamp((age - a.t) / span);
      const k = b.ease === 'out' ? outExpo(u) : inOut(u);
      return {
        t: age,
        off: lerpV3(a.off, b.off, k),
        dyaw: lerp(a.dyaw, b.dyaw, k),
        dpitch: lerp(a.dpitch, b.dpitch, k),
        droll: lerp(a.droll, b.droll, k),
      };
    }
  }
  return { t: age, off: [0, 0, 0], dyaw: 0, dpitch: 0, droll: 0 };
}

function kickCurve(age: number, rise: number, end: number) {
  if (age < 0 || age >= end) return 0;
  if (age < rise) return outExpo(age / rise);
  return 1 - inOut((age - rise) / (end - rise));
}

interface PoseBlends {
  /** 打击顿挫：本次出手以来被冻结的动画秒数（出手时清零）。 */
  freeze: number;
  saw: number;
  repair: number;
  lanceMode: 'stab' | 'thrust';
  /** 上一次钢矛突刺结束的时刻；收矛动作从这里开始播放。 */
  thrustEndAt: number;
  lastTool: string;
  lastActionAt: number;
  lastPos: Vec;
  lastQuat: Quat;
  fromPos: Vec;
  fromQuat: Quat;
}

const CROWBAR_SWING_TRACK: readonly PoseKey[] = [
  // 单段利落挥击：右上方起势（0.08s）→ 猛力前扫过准星命中峰值（0.15s 对齐 hitDelay）→ 左下收势（0.23s）→ 顺滑回正（0.40s）
  { t: 0.00, off: [0, 0, 0], dyaw: 0, dpitch: 0, droll: 0 },
  { t: 0.08, off: [0.05, 0.14, 0.06], dyaw: 0.16, dpitch: 0.42, droll: -0.22, ease: 'inOut' },
  { t: 0.15, off: [-0.26, 0.06, -0.34], dyaw: -0.36, dpitch: -0.14, droll: 0.56, ease: 'out' },
  { t: 0.23, off: [-0.34, -0.08, -0.22], dyaw: -0.52, dpitch: -0.34, droll: 0.72, ease: 'out' },
  { t: 0.40, off: [0, 0, 0], dyaw: 0, dpitch: 0, droll: 0, ease: 'inOut' },
];

const LANCE_STAB_TRACK: readonly PoseKey[] = [
  // 单击直刺：向中偏右靠拢并扳正（最终合角 0,0,0）→ 0.14s 刺至最前峰值（对齐 stabDelay）→ 稳健回右下待机位
  { t: 0.00, off: [0, 0, 0], dyaw: 0, dpitch: 0, droll: 0 },
  { t: 0.06, off: [-0.14, 0.08, 0.14], dyaw: 0.24, dpitch: -0.05, droll: 0.20, ease: 'inOut' },
  { t: 0.14, off: [-0.21, 0.17, -0.52], dyaw: 0.28, dpitch: -0.06, droll: 0.24, ease: 'out' },
  { t: 0.24, off: [-0.21, 0.17, -0.50], dyaw: 0.28, dpitch: -0.06, droll: 0.24 },
  { t: 0.56, off: [0, 0, 0], dyaw: 0, dpitch: 0, droll: 0, ease: 'inOut' },
];

const LANCE_THRUST_TRACK: readonly PoseKey[] = [
  // 蓄力突刺：矛身拉至中偏右（x ≈ 0.11）彻底扳正朝前（合角 0,0,0）笔直贯出 → 冲刺保持 → 平滑回到右下斜握
  { t: 0.00, off: [-0.20, 0.13, 0.28], dyaw: 0.28, dpitch: -0.06, droll: 0.24 },
  { t: 0.08, off: [-0.21, 0.18, -0.60], dyaw: 0.28, dpitch: -0.06, droll: 0.24, ease: 'out' },
  { t: 0.28, off: [-0.21, 0.18, -0.58], dyaw: 0.28, dpitch: -0.06, droll: 0.24 },
  { t: 0.58, off: [0, 0, 0], dyaw: 0, dpitch: 0, droll: 0, ease: 'inOut' },
];

const MINE_THROW_TRACK: readonly PoseKey[] = [
  // 水雷：后拉蓄势（0.06s）→ 向前甩出释放帧（0.14s，相机空间 [+0.18, -0.08, -0.58] 对齐 launch）→ 空手停顿（0.14..0.26s）→ 右下方抬起新雷归位（0.26..0.50s）
  { t: 0.00, off: [0, 0, 0], dyaw: 0, dpitch: 0, droll: 0 },
  { t: 0.06, off: [0.06, 0.07, 0.13], dyaw: 0.08, dpitch: 0.34, droll: -0.16, ease: 'inOut' },
  { t: 0.14, off: [-0.12, 0.24, -0.08], dyaw: -0.10, dpitch: -0.22, droll: 0.18, ease: 'out' },
  { t: 0.26, off: [0.06, -0.40, 0.06], dyaw: 0.06, dpitch: -0.36, droll: -0.08 },
  { t: 0.50, off: [0, 0, 0], dyaw: 0, dpitch: 0, droll: 0, ease: 'inOut' },
];

function weaponPose(s: CombatSandbox, blends: PoseBlends) {
  const model = LAB_MODELS[LAB_TOOLS.indexOf(s.tool)];
  const t = s.time, age = t - s.actionAt - blends.freeze;
  const lift = (1 - clamp((t - s.switchedAt) / 0.24)) ** 2;
  let x = 0, y = Math.sin(t * 1.65) * 0.004 - lift * 0.14, z = 0;
  let yaw = model.yaw, pitch = model.pitch - lift * 0.42, roll = model.roll + Math.sin(t * 1.1) * 0.008;
  let trackBlendT = 0;

  switch (s.tool) {
    case 'crowbar': {
      if (age >= 0 && age < CROWBAR_SWING_TRACK[CROWBAR_SWING_TRACK.length - 1].t) {
        const p = evalTrack(age, CROWBAR_SWING_TRACK);
        x += p.off[0]; y += p.off[1]; z += p.off[2];
        yaw += p.dyaw; pitch += p.dpitch; roll += p.droll;
      }
      break;
    }
    case 'lance': {
      if (s.charging) {
        const k = inOut(clamp(s.charge));
        const trem = s.charge > 0.3 ? Math.sin(t * 58) * 0.002 * s.charge : 0;
        x += -0.06 - 0.14 * k + trem;
        y += 0.04 + 0.09 * k;
        z += 0.08 + 0.22 * k;
        yaw += 0.10 + 0.18 * k;
        pitch += -0.02 - 0.04 * k;
        roll += 0.09 + 0.15 * k;
      } else if (s.lanceHeld) {
        const ready = inOut(s.lanceHoldTime / ARSENAL.lance.chargeDelay);
        x -= 0.06 * ready; y += 0.04 * ready; z += 0.08 * ready;
        yaw += 0.10 * ready; pitch -= 0.02 * ready; roll += 0.09 * ready;
      } else {
        const thrust = blends.lanceMode === 'thrust';
        const track = thrust ? LANCE_THRUST_TRACK : LANCE_STAB_TRACK;
        // 突刺：冲刺期间停在笔直前刺姿态（0.20s 帧），冲刺结束后才从保持段末（0.28s）开始收回。
        const a = !thrust ? age : s.rush?.kind === 'thrust' ? Math.min(age, 0.20) : Math.max(age, 0.28 + t - blends.thrustEndAt);
        if (age >= 0 && a < track[track.length - 1].t) {
          const p = evalTrack(a, track);
          x += p.off[0]; y += p.off[1]; z += p.off[2];
          yaw += p.dyaw; pitch += p.dpitch; roll += p.droll;
          trackBlendT = blends.lanceMode === 'thrust' ? 0.07 : 0.05;
        }
      }
      break;
    }
    case 'harpoon': {
      const kick = kickCurve(age, 0.04, 0.22);
      z += 0.09 * kick; pitch += 0.26 * kick;
      if (s.reloadLeft > 0) {
        const p = 1 - s.reloadLeft / ARSENAL.harpoon.reload;
        const dip = p < 0.2 ? inOut(p / 0.2) : p > 0.8 ? inOut((1 - p) / 0.2) : 1;
        y -= 0.14 * dip; pitch -= 0.52 * dip; roll -= 0.45 * dip;
      }
      break;
    }
    case 'shotgun': {
      const kick = kickCurve(age, 0.045, 0.24);
      z += 0.13 * kick; pitch += 0.44 * kick; roll += 0.12 * kick;
      x += 0.008 * kick * Math.sin(age * 85);
      if (s.reloadLeft > 0) {
        const p = 1 - s.reloadLeft / ARSENAL.shotgun.reload;
        const dip = p < 0.18 ? inOut(p / 0.18) : p > 0.80 ? inOut((1 - p) / 0.20) : 1;
        const loadPulse =
          (p >= 0.26 && p <= 0.42 ? Math.sin(((p - 0.26) / 0.16) * Math.PI) : 0) +
          (p >= 0.48 && p <= 0.64 ? Math.sin(((p - 0.48) / 0.16) * Math.PI) : 0);
        x -= 0.04 * dip;
        y -= 0.16 * dip - 0.022 * loadPulse;
        z += 0.05 * dip;
        yaw -= 0.16 * dip;
        pitch -= 0.46 * dip - 0.07 * loadPulse;
        roll += 0.58 * dip;
      }
      break;
    }
    case 'saw': {
      const k = blends.saw;
      const amp = s.sawTargets.length > 0 ? 0.0055 : 0.0028;
      // 开锯时向视野中前延伸并略侧转，展示锯盘与锯身侧面轮廓
      // 锯肉出伤瞬间：锯盘微卡顿 + 咬合微震（不整段卡死）。
      const bite = s.hitStop > 0 ? 0.006 : 0;
      x += -0.14 * k + (s.sawing ? amp * Math.sin(t * 88) : 0) + bite;
      z += bite * 0.8;
      y += 0.22 * k + (s.sawing ? amp * Math.cos(t * 76) : 0);
      z += -0.30 * k;
      yaw += -0.24 * k; pitch += 0.16 * k; roll += 0.28 * k;
      if (!s.sawing && s.overheated) {
        y -= 0.06 * s.sawHeat; pitch -= 0.22 * s.sawHeat;
      }
      break;
    }
    case 'mine': {
      if (age >= 0 && age < MINE_THROW_TRACK[MINE_THROW_TRACK.length - 1].t) {
        const p = evalTrack(age, MINE_THROW_TRACK);
        x += p.off[0]; y += p.off[1]; z += p.off[2];
        yaw += p.dyaw; pitch += p.dpitch; roll += p.droll;
      }
      break;
    }
    case 'repair': {
      const k = blends.repair;
      const plunge = s.repairing ? clamp((s.repairTime - 0.28) / 0.24) : 0;
      const pulse = s.repairing ? Math.sin(t * 5.2) * 0.004 * k : 0;
      // 翻转针筒让针头明确朝向玩家自身左前臂方向扎入（严禁朝前方空气乱戳）
      x += -0.07 * k - 0.035 * plunge;
      y += 0.11 * k - 0.015 * plunge + pulse;
      z += -0.04 * k + 0.025 * plunge;
      yaw += -1.85 * k;
      pitch += -0.42 * k;
      roll += 0.12 * k;
      break;
    }
  }
  const targetPos = add(model.pos, [x, y, z]);
  const targetQuat = product(facingQuat(yaw, pitch), qz(roll));
  if (trackBlendT > 0 && age >= 0 && age < trackBlendT) {
    const a = inOut(age / trackBlendT);
    return { pos: lerpV3(blends.fromPos, targetPos, a), quat: slerpQuat(blends.fromQuat, targetQuat, a) };
  }
  return { pos: targetPos, quat: targetQuat };
}

const INSPECT_POSE_A = { pos: [0, -0.04, -0.46] as Vec, quat: eulerQuat(0.12, 0.35, -0.08) };
const INSPECT_POSE_B = { pos: [-0.02, -0.06, -0.44] as Vec, quat: eulerQuat(0.68, 0.25, -0.45) };
const INSPECT_POSE_C = { pos: [0.03, -0.03, -0.42] as Vec, quat: eulerQuat(0.18, 1.15, 0.12) };
const INSPECT_POSE_D = { pos: [-0.03, -0.03, -0.42] as Vec, quat: eulerQuat(0.15, -1.25, -0.14) };
const COLLECTIBLE_REST = { pos: [0.16, -0.42, -0.36] as Vec, quat: eulerQuat(-0.35, 0.2, 0.15) };

function evalInspectPose(
  elapsed: number, restPos: Vec, restQuat: Quat, restScale: number, inspectScale: number, offset: Point = ZERO,
): { pos: Vec; quat: Quat; scale: number; pivotWeight: number } {
  const { raise, palmUp, faceA, faceB, putBack } = INSPECT.stages;
  const t1 = raise, t2 = t1 + palmUp, t3 = t2 + faceA, t4 = t3 + faceB, t5 = t4 + putBack;
  const keys: readonly { t: number; pos: Vec; quat: Quat; scale: number; pivotWeight: number }[] = [
    { t: 0, pos: restPos, quat: restQuat, scale: restScale, pivotWeight: 0 },
    { t: t1, pos: add(INSPECT_POSE_A.pos, offset), quat: INSPECT_POSE_A.quat, scale: inspectScale, pivotWeight: 1 },
    { t: t2, pos: add(INSPECT_POSE_B.pos, offset), quat: INSPECT_POSE_B.quat, scale: inspectScale, pivotWeight: 1 },
    { t: t3, pos: add(INSPECT_POSE_C.pos, offset), quat: INSPECT_POSE_C.quat, scale: inspectScale, pivotWeight: 1 },
    { t: t4, pos: add(INSPECT_POSE_D.pos, offset), quat: INSPECT_POSE_D.quat, scale: inspectScale, pivotWeight: 1 },
    { t: t5, pos: restPos, quat: restQuat, scale: restScale, pivotWeight: 0 },
  ];
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i], b = keys[i + 1];
    if (elapsed <= b.t || i === keys.length - 2) {
      const k = inOut((elapsed - a.t) / Math.max(1e-5, b.t - a.t));
      return {
        pos: lerpV3(a.pos, b.pos, k),
        quat: slerpQuat(a.quat, b.quat, k),
        scale: lerp(a.scale, b.scale, k),
        pivotWeight: lerp(a.pivotWeight, b.pivotWeight, k),
      };
    }
  }
  return { pos: restPos, quat: restQuat, scale: restScale, pivotWeight: 0 };
}

interface Particle {
  px: number; py: number; pz: number;
  vx: number; vy: number; vz: number;
  age: number; life: number;
  size0: number; size1: number;
  drag: number; buoyancy: number; wobble: number; phase: number;
  r: number; g: number; b: number; alpha: number; fadeExp: number;
  hasSwirl: boolean;
  cx: number; cy: number; cz: number;
  ax: number; ay: number; az: number;
  omega: number;
}
interface SpawnOpts {
  life: number;
  size0: number;
  size1?: number;
  color: Point;
  drag?: number;
  buoyancy?: number;
  wobble?: number;
  alpha?: number;
  fadeExp?: number;
  swirlCenter?: Point;
  swirlAxis?: Point;
  swirlOmega?: number;
}
interface ArmorShard {
  entity: EntityHandle;
  active: boolean;
  px: number; py: number; pz: number;
  vx: number; vy: number; vz: number;
  rx: number; ry: number; rz: number;
  vrx: number; vry: number; vrz: number;
  sx: number; sy: number; sz: number;
  age: number; life: number;
}
const CAPACITY = 1200;
const SPARK_CAPACITY = 512;
const SHARD_CAPACITY = 16;
const MIST_CAPACITY = 40;
interface MistBlock {
  entity: EntityHandle;
  active: boolean;
  px: number; py: number; pz: number;
  vx: number; vy: number; vz: number;
  rx: number; ry: number; rz: number;
  vrx: number; vry: number; vrz: number;
  size: number; age: number; life: number;
}
const RESOURCE = 'salvage/combat-lab';

export const weaponView: Plugin.Object<{ dive?: boolean }> = {
  name:'salvage/weapon-view', inject:['world','assets','gameScene','salvagePlayer'],
  async apply(ctx, { dive = false }) {
    const {world,assets,salvagePlayer:player}=ctx;
    if(!assets) throw new Error('Combat lab rendering requires assets');
    const registry=assets, camera=resolveGameEntity(world,ctx.gameScene,'camera');
    const warmup = ctx.get('diveRenderWarmup');
    const collectiblePack = ctx.get('collectibleRefs');
    type Mesh=ReturnType<Awaited<ReturnType<typeof registry.load<'mesh'>>>['unwrap']>;
    type Mat=ReturnType<Awaited<ReturnType<typeof registry.load<'material'>>>['unwrap']>;
    await ctx.effect(async function*(){
      const current = (): CombatSandbox | undefined => dive
        ? (player.session.screen === 'dive' ? player.combat : undefined)
        : (world.hasResource(RESOURCE) ? world.getResource<CombatSandbox>(RESOURCE) : undefined);
      let active: { sandbox: CombatSandbox; draw(s:CombatSandbox,dt:number):void; dispose():void }|undefined;
      let loading: Promise<void> | undefined, disposed=false, failure:unknown;
      async function enter(sandbox: CombatSandbox) {
        const handles:number[]=[], cleanups: (() => void)[] = [], roots=new Set<EntityHandle>();
        const keep=<T extends number>(h:T) => {handles.push(h);return h;};
        const remove=(e:EntityHandle) => {world.despawn(e).unwrap();roots.delete(e);};
        let collectibleView: { key: string; root: EntityHandle; instance: ReturnType<typeof mountCollectible> } | null = null;
        const clearCollectibleView = () => {
          if (!collectibleView) return;
          collectibleView.instance.dispose();
          world.despawn(collectibleView.root).unwrap();
          collectibleView = null;
        };
        const close=()=>{clearCollectibleView();for(const e of roots)remove(e);for(const c of cleanups.reverse())c();for(const h of handles.reverse())registry.release(h).unwrap();};
        try {
          const meshes=new Map<string,Mesh>();
          for(const k of LAB_MESH_KEYS) meshes.set(k,keep((await registry.load(assetGuid(PACKAGE_IDS.models,k),'mesh')).unwrap()));
          const showDummies = !dive || isTutorialCombat(player, sandbox);
          const dummy=showDummies ? keep((await registry.load(assetGuid(PACKAGE_IDS.preview,'mesh/combat-dummy'),'mesh')).unwrap()) : undefined;
          const armour=showDummies ? keep((await registry.load(assetGuid(PACKAGE_IDS.preview,'mesh/combat-armour'),'mesh')).unwrap()) : undefined;
          const box=keep((await registry.load(assetGuid(PACKAGE_IDS.geometry,'mesh/box'),'mesh')).unwrap());
          const mat=async (id:string) => keep((await registry.load(assetGuid(PACKAGE_IDS.materials,'material/'+id),'material')).unwrap());
          const vox:Mat[]=[];
          for(const k of VOXEL_SURFACE_ORDER)vox.push(await mat('voxel-'+k));
          // 手持模型用独立副本：头灯开启时受光降到 HEADLAMP.surfaceDim.held，墙、船、靶子用的共用 vox 不变；glow 自发光不受头灯影响，直接共用。
          const held:Mat[]=vox.map((h,i)=>VOXEL_SURFACE_ORDER[i]==='glow'?h:keep(registry.copy(h).unwrap()));
          let heldDim=1;
          const dimHeld=(value:number) => {
            // 平滑过程中每帧都有微小变化；低于 0.001 的变化肉眼不可见，跳过以免每帧改材质。
            if(Math.abs(value-heldDim)<1e-3)return;
            heldDim=value;
            VOXEL_SURFACE_ORDER.forEach((k,i)=>{
              if(k==='matte')registry.update(held[i],{values:{lampDim:value}}).unwrap();
              else if(k!=='glow')registry.update(held[i],{values:{baseColor:[value,value,value,1]}}).unwrap();
            });
          };
          const effectSource=await mat('lab-hardware'), droplets=await mat('lab-droplets'), sparksMat=await mat('lab-sparks');
          const shardMats: readonly Mat[] = [
            await mat('lab-shard-steel'),
            await mat('lab-shard-rust'),
            await mat('lab-shard-brass'),
          ];
          const mistMats: readonly Mat[] = [await mat('lab-mist-sea'), await mat('lab-mist-foam')];
          const waveDeep = await mat('lab-wave-deep');
          let collectibleFx: {
            meshes: Map<string, Mesh>; materials: Map<string, Mat>;
            updateClock(t: number): void; setLampDim(v: number): void;
          } | undefined;
          if (collectiblePack) {
            const gen = loadCollectibleAssets(registry, collectiblePack.refs);
            while (true) {
              const next = await gen.next();
              if (next.done) { collectibleFx = next.value; break; }
              cleanups.push(next.value);
            }
          }
          if(disposed||current()!==sandbox){close();return;}
          const copy=(source:Mat,values:Record<string,number>) => {
            const h=keep(registry.copy(source).unwrap());registry.update(h,{values}).unwrap();return h;
          };
          const blade=copy(effectSource,{effectKind:0,activity:0}), tip=copy(effectSource,{effectKind:1,activity:0});
          const serum=copy(effectSource,{effectKind:2,activity:0}), hurt=copy(effectSource,{effectKind:3,activity:1});
          // 实怪场：钟壳挡格只淡淡泛一层冷蓝（约 25%），不盖住本色。
          const flashShell=copy(effectSource,{effectKind:5,activity:0.28});
          const entity=(name:string,m:Mesh,mats:Mat[],pos:Point,parent?:EntityHandle) => {
            const e=world.spawn({component:Name,data:{value:name}},{component:Transform,data:{pos:[...pos]}},
              {component:MeshFilter,data:{assetHandle:m}},{component:MeshRenderer,data:{materials:mats}},
              ...(parent===undefined?[]:[{component:ChildOf,data:{parent}}])).unwrap();
            if(parent===undefined||parent===camera)roots.add(e);
            return e;
          };
          const glowLamp=(parent:EntityHandle,at:Point,color:string,intensity:number,range:number) =>
            world.spawn({component:ChildOf,data:{parent}},{component:Transform,data:{pos:[...at]}},
              {component:PointLight,data:{color:lightColor(color),intensity,range}}).unwrap();
          const transform=(e:EntityHandle,pos:Point,quat:Quat=IDENTITY,size:Point=[1,1,1]) =>
            world.set(e,Transform,{pos:[...pos],quat,scale:[...size]}).unwrap();
          const format=(h:Mat) => vox.map(()=>h);
          // 隐藏第一人称手臂与左手：挂点仅作纯 Transform 锚点，手持模型保持 1:1 真实尺寸。
          const hand=world.spawn({component:Name,data:{value:'lab-weapon-anchor'}},{component:Transform,data:{pos:[...LAB_MODELS[0].pos]}},
            {component:ChildOf,data:{parent:camera}}).unwrap();
          roots.add(hand);
          let tool:EntityHandle|undefined, shown='',bodyKey='', spin=0, lastEvent=0;
          let collectibleClock = 0, inspectReturnLeft = 0, lastInspectScale = HELD_TOOL_SCALE;
          let lastInspectToolPos: Vec = [...ZERO], returnFromToolPos: Vec = [...ZERO];
          let wasInspectKind: 'weapon' | 'collectible' | null = null;
          let wasInspectTool: LabTool | null = null;
          let returnFromPos: Vec = [...LAB_MODELS[0].pos];
          const initQuat = product(facingQuat(LAB_MODELS[0].yaw, LAB_MODELS[0].pitch), qz(LAB_MODELS[0].roll));
          let returnFromQuat: Quat = initQuat, returnFromScale = HELD_TOOL_SCALE;
          const blends: PoseBlends = {
            freeze: 0, saw: 0, repair: 0, lanceMode: 'stab', thrustEndAt: -10, lastTool: '', lastActionAt: -10,
            lastPos: [...LAB_MODELS[0].pos], lastQuat: initQuat,
            fromPos: [...LAB_MODELS[0].pos], fromQuat: initQuat,
          };
          const parts: {entity:EntityHandle;at:Point;role:string}[]=[];
          const targetViews=new Map<string,{body:EntityHandle;shell?:EntityHandle;flashing:boolean;bar:EntityHandle}>();
          const missiles=new Map<number,EntityHandle>();
          const projTrack=new Map<number,{pos:Vec;flying:boolean;mineTimer:number}>();

          const origin = sandbox.layout.spawn;
          const arenaFloorY = 'arena' in sandbox ? (sandbox as ArenaSandbox).arena.floorY : undefined;
          const floorY = dive ? (arenaFloorY ?? ((player as TutorialCapablePlayer).tutorialMode ? -25 : DIVE_BOUNDS.min[1])) : origin[1] - 1.25;
          function createParticleCloud(name: string, material: Mat, capacity: number) {
            const pool: Particle[] = Array.from({ length: capacity }, () => ({
              px: 0, py: 0, pz: 0, vx: 0, vy: 0, vz: 0,
              age: 0, life: 1, size0: 0.05, size1: 0.02,
              drag: 3, buoyancy: 0.8, wobble: 0, phase: 0,
              r: 1, g: 1, b: 1, alpha: 0.94, fadeExp: 1,
              hasSwirl: false, cx: 0, cy: 0, cz: 0, ax: 0, ay: 0, az: 1, omega: 0,
            }));
            let aliveCount = 0, overwriteCursor = 0, used = 0;
            const positions = new Float32Array(capacity * 3);
            const colors = new Float32Array(capacity * 4);
            const sizes = new Float32Array(capacity * 2);
            const geometry = createMeshBuilder({
              attributes: { position: positions, color: colors, uv1: sizes },
              submeshes: [{ topology: 'point-list' }],
            }).build().unwrap();
            const mesh = keep(registry.create(geometry).unwrap());
            const cloudEntity = entity(name, mesh, [material], origin);
            world.addComponent(cloudEntity, {
              component: Points,
              data: { size: 1, sizeUnits: PointSizeUnitsValue.world, shape: PointShapeValue.square },
            }).unwrap();

            function spawn(pos: Point, vel: Point, opts: SpawnOpts): void {
              let p: Particle;
              if (aliveCount < capacity) {
                p = pool[aliveCount++];
              } else {
                p = pool[overwriteCursor];
                overwriteCursor = (overwriteCursor + 1) % capacity;
              }
              p.px = pos[0]; p.py = pos[1]; p.pz = pos[2];
              p.vx = vel[0]; p.vy = vel[1]; p.vz = vel[2];
              p.age = 0;
              p.life = opts.life;
              p.size0 = opts.size0;
              p.size1 = opts.size1 ?? opts.size0 * 0.52;
              p.drag = opts.drag ?? 3.5;
              p.buoyancy = opts.buoyancy ?? 0.85;
              p.wobble = opts.wobble ?? 0;
              p.phase = Math.random() * Math.PI * 2;
              p.r = opts.color[0]; p.g = opts.color[1]; p.b = opts.color[2];
              p.alpha = opts.alpha ?? 0.94;
              p.fadeExp = opts.fadeExp ?? 1.0;
              if (opts.swirlCenter && opts.swirlAxis && opts.swirlOmega) {
                const axis = norm(opts.swirlAxis);
                p.hasSwirl = true;
                p.cx = opts.swirlCenter[0]; p.cy = opts.swirlCenter[1]; p.cz = opts.swirlCenter[2];
                p.ax = axis[0]; p.ay = axis[1]; p.az = axis[2];
                p.omega = opts.swirlOmega;
              } else {
                p.hasSwirl = false;
                p.omega = 0;
              }
            }

            function step(dt: number): void {
              if (!used && !aliveCount) return;
              for (let i = aliveCount - 1; i >= 0; i--) {
                const p = pool[i];
                p.age += dt;
                if (p.age >= p.life) {
                  aliveCount--;
                  if (i !== aliveCount) {
                    pool[i] = pool[aliveCount];
                    pool[aliveCount] = p;
                  }
                  continue;
                }
                const damp = Math.exp(-p.drag * dt);
                p.vx *= damp; p.vy *= damp; p.vz *= damp;
                p.vy += p.buoyancy * dt;
                p.px += p.vx * dt; p.py += p.vy * dt; p.pz += p.vz * dt;
                if (p.hasSwirl && p.omega !== 0) {
                  const theta = p.omega * dt;
                  const c = Math.cos(theta), sn = Math.sin(theta), oneMinusC = 1 - c;
                  const ax = p.ax, ay = p.ay, az = p.az;
                  const rx = p.px - p.cx, ry = p.py - p.cy, rz = p.pz - p.cz;
                  const dotP = ax * rx + ay * ry + az * rz;
                  const crx = ay * rz - az * ry, cry = az * rx - ax * rz, crz = ax * ry - ay * rx;
                  p.px = p.cx + rx * c + crx * sn + ax * dotP * oneMinusC;
                  p.py = p.cy + ry * c + cry * sn + ay * dotP * oneMinusC;
                  p.pz = p.cz + rz * c + crz * sn + az * dotP * oneMinusC;
                  const vx = p.vx, vy = p.vy, vz = p.vz;
                  const dotV = ax * vx + ay * vy + az * vz;
                  const cvx = ay * vz - az * vy, cvy = az * vx - ax * vz, cvz = ax * vy - ay * vx;
                  p.vx = vx * c + cvx * sn + ax * dotV * oneMinusC;
                  p.vy = vy * c + cvy * sn + ay * dotV * oneMinusC;
                  p.vz = vz * c + cvz * sn + az * dotV * oneMinusC;
                }
                if (p.wobble > 0) {
                  p.px += Math.sin(p.age * 7.2 + p.phase) * p.wobble * dt;
                  p.pz += Math.cos(p.age * 6.1 + p.phase) * p.wobble * dt;
                }
                if (p.py < floorY + 0.04) {
                  p.py = floorY + 0.04;
                  if (p.vy < 0) { p.vy *= -0.18; p.vx *= 0.82; p.vz *= 0.82; }
                }
              }
              for (let i = 0; i < aliveCount; i++) {
                const p = pool[i];
                const u = clamp(p.age / p.life);
                const a = p.alpha * Math.pow(1 - u, p.fadeExp);
                const i3 = i * 3, i4 = i * 4, i2 = i * 2;
                positions[i3] = p.px - origin[0];
                positions[i3 + 1] = p.py - origin[1];
                positions[i3 + 2] = p.pz - origin[2];
                colors[i4] = p.r; colors[i4 + 1] = p.g; colors[i4 + 2] = p.b; colors[i4 + 3] = a;
                sizes[i2] = lerp(p.size0, p.size1, u);
                sizes[i2 + 1] = 0;
              }
              const n = Math.max(used, aliveCount);
              if (aliveCount < n) {
                colors.fill(0, aliveCount * 4, n * 4);
                sizes.fill(0, aliveCount * 2, n * 2);
              }
              registry.writeRange(mesh, [
                { attribute: 'position', first: 0, values: positions.subarray(0, n * 3) },
                { attribute: 'color', first: 0, values: colors.subarray(0, n * 4) },
                { attribute: 'uv1', first: 0, values: sizes.subarray(0, n * 2) },
              ]).unwrap();
              used = aliveCount;
            }

            return { spawn, step };
          }

          // 固定容量硬边像素块粒子池（主水花气泡云 + 独立加法高亮火花云）
          const waterCloud = createParticleCloud('lab-water-particles', droplets, CAPACITY);
          const sparkCloud = createParticleCloud('lab-spark-particles', sparksMat, SPARK_CAPACITY);
          const spawnParticle = waterCloud.spawn;
          const spawnSpark = sparkCloud.spawn;
          const stepParticles = (dt: number) => {
            waterCloud.step(dt);
            sparkCloud.step(dt);
          };

          // 破盾专用 3D 实体体素碎甲片对象池（16 块旋转硬边钢/锈铁/青铜板片）
          const hiddenPos: Point = [origin[0], floorY - 50, origin[2]];
          const shards: ArmorShard[] = Array.from({ length: SHARD_CAPACITY }, (_, idx) => {
            const e = entity('lab-armor-shard-' + idx, box, [shardMats[idx % shardMats.length]], hiddenPos);
            transform(e, hiddenPos, IDENTITY, [0.001, 0.001, 0.001]);
            return {
              entity: e, active: false,
              px: hiddenPos[0], py: hiddenPos[1], pz: hiddenPos[2],
              vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, vrx: 0, vry: 0, vrz: 0,
              sx: 0.1, sy: 0.08, sz: 0.03, age: 0, life: 1,
            };
          });
          let shardCursor = 0;

          function stepShards(dt: number): void {
            for (const sh of shards) {
              if (!sh.active) continue;
              sh.age += dt;
              if (sh.age >= sh.life) {
                sh.active = false;
                transform(sh.entity, hiddenPos, IDENTITY, [0.001, 0.001, 0.001]);
                continue;
              }
              const damp = Math.exp(-1.45 * dt);
              sh.vx *= damp; sh.vy *= damp; sh.vz *= damp;
              sh.vy -= 6.5 * dt;
              sh.px += sh.vx * dt; sh.py += sh.vy * dt; sh.pz += sh.vz * dt;
              sh.rx += sh.vrx * dt; sh.ry += sh.vry * dt; sh.rz += sh.vrz * dt;
              if (sh.py < floorY + 0.04) {
                sh.py = floorY + 0.04;
                if (sh.vy < 0) sh.vy *= -0.25;
                sh.vx *= 0.65; sh.vz *= 0.65;
                sh.vrx *= 0.7; sh.vry *= 0.7; sh.vrz *= 0.7;
              }
              const tail = sh.life - sh.age < 0.25 ? clamp((sh.life - sh.age) / 0.25) : 1;
              transform(sh.entity, [sh.px, sh.py, sh.pz], eulerQuat(sh.rx, sh.ry, sh.rz), [sh.sx * tail, sh.sy * tail, sh.sz * tail]);
            }
          }

          // 体素水雾块对象池（40 块半透明 box，水雷 32 块 + 喷子命中少量）：弹出 → 0.18s 膨胀到目标尺寸 → 上浮旋转 → 缩小消散
          const mists: MistBlock[] = Array.from({ length: MIST_CAPACITY }, (_, idx) => {
            const e = entity('lab-mine-mist-' + idx, box, [mistMats[idx % mistMats.length]], hiddenPos);
            transform(e, hiddenPos, IDENTITY, [0.001, 0.001, 0.001]);
            return { entity: e, active: false, px: 0, py: 0, pz: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, rz: 0, vrx: 0, vry: 0, vrz: 0, size: 0.3, age: 0, life: 1 };
          });
          interface MistOpts { count: number; startR: [number, number]; speed: [number, number]; size: [number, number]; life: [number, number] }
          let mistCursor = 0;
          function emitMist(center: Point, o: MistOpts): void {
            for (let i = 0; i < o.count; i++) {
              const m = mists[mistCursor];
              mistCursor = (mistCursor + 1) % MIST_CAPACITY;
              const d = randDir();
              const startR = randRange(o.startR[0], o.startR[1]), spd = randRange(o.speed[0], o.speed[1]);
              m.active = true;
              m.px = center[0] + d[0] * startR;
              m.py = Math.max(floorY + 0.2, center[1] + d[1] * startR);
              m.pz = center[2] + d[2] * startR;
              m.vx = d[0] * spd; m.vy = d[1] * spd * 0.8 + 0.4; m.vz = d[2] * spd;
              m.rx = Math.random() * Math.PI; m.ry = Math.random() * Math.PI; m.rz = Math.random() * Math.PI;
              m.vrx = sprinkle() * 1.6; m.vry = sprinkle() * 1.6; m.vrz = sprinkle() * 1.6;
              m.size = randRange(o.size[0], o.size[1]);
              m.age = 0; m.life = randRange(o.life[0], o.life[1]);
            }
          }
          function emitMineMist(center: Point): void {
            // 铺开到接近 3.3m 伤害半径：v/drag ≈ 1.2~2.5m，再加 0.2~0.9m 起始偏移。
            emitMist(center, { count: 32, startR: [0.20, 0.90], speed: [4.0, 8.5], size: [0.32, 0.62], life: [1.50, 2.30] });
          }
          // 喷子命中生物：命中面上炸一个迷你版水雷效果，规模 k（0..1）按距离伤害衰减。
          function emitImpactBurst(hitPt: Point, dir: Point, k: number): void {
            const flashes = Math.round(3 + 5 * k);
            for (let i = 0; i < flashes; i++) {
              const d = randDir();
              spawnSpark(add(hitPt, d, randRange(0.02, 0.10)), [d[0] * 0.6, d[1] * 0.6, d[2] * 0.6], {
                life: randRange(0.06, 0.11), size0: randRange(0.10, 0.18) * (0.6 + 0.4 * k), size1: 0.04,
                color: MINE_FLASH, drag: 6, buoyancy: 0, alpha: 1.0, fadeExp: 0.6,
              });
            }
            const bubbles = Math.round(10 + 30 * k);
            for (let i = 0; i < bubbles; i++) {
              const d = randDir(), spd = randRange(1.6, 4.2) * (0.6 + 0.4 * k);
              spawnParticle(add(hitPt, d, randRange(0.03, 0.20)), [
                d[0] * spd - dir[0] * 0.8, d[1] * spd + randRange(0.2, 0.7), d[2] * spd - dir[2] * 0.8,
              ], {
                life: randRange(0.70, 1.25), size0: randRange(0.030, 0.060), size1: randRange(0.014, 0.024),
                color: i % 5 === 0 ? ICE_CORE : i % 2 === 0 ? ELECTRIC_CYAN : SKY_BLUE,
                drag: 3.4, buoyancy: randRange(1.4, 2.4), wobble: randRange(0.14, 0.28), alpha: 0.95, fadeExp: 1.1,
              });
            }
            // 水雾块只做点缀：贴脸最多 2 块、小而短命，远处不出。
            const mist = Math.round(2 * k);
            if (mist > 0) emitMist(add(hitPt, dir, -0.12), {
              count: mist, startR: [0.04, 0.16], speed: [1.0, 2.4],
              size: [0.10 * (0.6 + 0.4 * k), 0.20 * (0.6 + 0.4 * k)], life: [0.55, 0.85],
            });
          }
          function stepMist(dt: number): void {
            for (const m of mists) {
              if (!m.active) continue;
              m.age += dt;
              if (m.age >= m.life) {
                m.active = false;
                transform(m.entity, hiddenPos, IDENTITY, [0.001, 0.001, 0.001]);
                continue;
              }
              const damp = Math.exp(-3.4 * dt);
              m.vx *= damp; m.vy *= damp; m.vz *= damp;
              m.vy += 0.55 * dt;
              m.px += m.vx * dt; m.py += m.vy * dt; m.pz += m.vz * dt;
              if (m.py < floorY + 0.15) { m.py = floorY + 0.15; if (m.vy < 0) m.vy = 0; }
              m.rx += m.vrx * dt; m.ry += m.vry * dt; m.rz += m.vrz * dt;
              const grow = 1 - (1 - clamp(m.age / 0.18)) ** 3;
              const fade = 1 - inOut((m.age - m.life * 0.35) / (m.life * 0.65));
              const k = m.size * grow * fade;
              transform(m.entity, [m.px, m.py, m.pz], eulerQuat(m.rx, m.ry, m.rz), [k, k, k]);
            }
          }

          // 武器局部空间 → 世界空间（严格对齐当前持握位姿与相机朝向）
          let frameCamPos: Point = origin;
          let frameCamQuat: Quat = IDENTITY;
          let frameForward: Vec = [0, 0, -1];
          const weaponToWorld = (local: Vec): Vec =>
            add(frameCamPos, rotateVec(frameCamQuat, add(blends.lastPos, rotateVec(blends.lastQuat, add(ZERO, local, HELD_TOOL_SCALE)))));
          const weaponDirToWorld = (localDir: Vec): Vec =>
            norm(rotateVec(frameCamQuat, rotateVec(blends.lastQuat, localDir)));

          // 1. E 键「突飞猛进」体素潮浪：7 股浪带挂在相机上（跟着视角走，不会被甩在原地），首尾相接围成一整圈，
          //    每股 7 块半透明水块沿螺旋叠成约 52° 的弧，绕视角轴旋转并各自翻滚、起伏；浪尖持续甩出泡沫。
                //    整圈靠近画面外缘（离视线轴约 40° 以上），中央视野不被遮挡。
          //    起步 0.08s 卷入长满，结束后 0.25s 向外甩开，同时炸开一圈泡沫环。
          const WAVE_BANDS = 7, WAVE_BLOCKS = 7, WAVE_ARC = 0.9, WAVE_SPIN = 7, WAVE_TAIL = 0.25;
          const waves = Array.from({ length: WAVE_BANDS * WAVE_BLOCKS }, (_, idx) => {
            const i = idx % WAVE_BLOCKS;
            const m = i >= WAVE_BLOCKS - 2 ? mistMats[1] : idx % 2 === 0 ? waveDeep : mistMats[0];
            const e = entity('lab-dash-wave-' + idx, box, [m], ZERO, camera);
            transform(e, [0, -5, 0], IDENTITY, [0.001, 0.001, 0.001]);
            return { entity: e, seed: Math.random() * Math.PI * 2, vr: [sprinkle() * 3.5, sprinkle() * 3.5, sprinkle() * 3.5] as Vec };
          });
          let waveState: 'idle' | 'run' | 'end' = 'idle', waveAge = 0, waveEndAge = 0, foamTimer = 0;
          let dashDir: Vec = [0, 0, -1];
          // 浪带上第 i 块的相机空间角度/半径/深度（t=1 为浪尖，最靠前）。
          const waveAngle = (b: number, t: number) => waveAge * WAVE_SPIN + b * (Math.PI * 2 / WAVE_BANDS) + t * WAVE_ARC;
          const waveLocal = (b: number, t: number, fling: number): Vec => {
            // 深度 0.35→1.45m、半径 1.22→1.40m：越靠前越外扩，浪尖停在离视线轴约 40° 处。
            const a = waveAngle(b, t), rad = 1.22 + t * 0.18 + 0.07 * Math.sin(waveAge * 9 + t * 6 + b) + fling * 0.8;
            return [Math.cos(a) * rad, Math.sin(a) * rad, -(0.35 + t * 1.1)];
          };
          const toWorld = (local: Vec): Vec => add(frameCamPos, rotateVec(frameCamQuat, local));
          function emitWaveFoam(b: number, t: number, count: number, burst: boolean): void {
            const a = waveAngle(b, t);
            const at = toWorld(waveLocal(b, t, 0));
            const radial = rotateVec(frameCamQuat, [Math.cos(a), Math.sin(a), 0]);
            const tangent = rotateVec(frameCamQuat, [-Math.sin(a), Math.cos(a), 0]);
            for (let k = 0; k < count; k++) {
              const out = burst ? randRange(1.8, 3.0) : randRange(0.6, 1.4), swirl = burst ? 0 : randRange(1.8, 3.0);
              spawnParticle(add(at, [sprinkle() * 0.12, sprinkle() * 0.12, sprinkle() * 0.12]), [
                radial[0] * out + tangent[0] * swirl, radial[1] * out + tangent[1] * swirl + 0.2, radial[2] * out + tangent[2] * swirl,
              ], {
                life: randRange(0.30, 0.48), size0: randRange(0.070, 0.100), size1: randRange(0.026, 0.040),
                color: Math.random() < 0.45 ? ICE_CORE : LANCE_GLOW,
                drag: 3.6, buoyancy: 0.5, wobble: 0.08, alpha: 0.92, fadeExp: 1.0,
              });
            }
          }
          // 径向泡沫爆发（不旋转）：起步用大号，从前方中央炸开并随冲刺往前涌；结束用轻量版，从外圈向四周散。
          interface WaveBurst { count: number; startR: [number, number]; out: [number, number]; forward: number; size: number; life: [number, number] }
          const START_BURST: WaveBurst = { count: 44, startR: [0.10, 0.35], out: [4.0, 6.0], forward: 5.5, size: 1, life: [0.45, 0.70] };
          const END_BURST: WaveBurst = { count: 20, startR: [0.85, 1.10], out: [1.8, 3.0], forward: 0.3, size: 0.8, life: [0.35, 0.55] };
          function emitWaveBurst(o: WaveBurst): void {
            const { r, u } = basisOf(dashDir);
            const center = add(frameCamPos, dashDir, 1.2);
            for (let i = 0; i < o.count; i++) {
              const a = (i / o.count) * Math.PI * 2 + sprinkle() * 0.1;
              const radial: Vec = [r[0] * Math.cos(a) + u[0] * Math.sin(a), r[1] * Math.cos(a) + u[1] * Math.sin(a), r[2] * Math.cos(a) + u[2] * Math.sin(a)];
              const out = randRange(o.out[0], o.out[1]), fwd = o.forward * randRange(0.8, 1.2);
              spawnParticle(add(center, radial, randRange(o.startR[0], o.startR[1])), [
                radial[0] * out + dashDir[0] * fwd, radial[1] * out + dashDir[1] * fwd + 0.2, radial[2] * out + dashDir[2] * fwd,
              ], {
                life: randRange(o.life[0], o.life[1]), size0: randRange(0.060, 0.095) * o.size, size1: randRange(0.022, 0.034) * o.size,
                color: i % 3 === 0 ? ICE_CORE : i % 2 === 0 ? LANCE_GLOW : LANCE_BLUE,
                drag: 3.4, buoyancy: 0.9, wobble: 0.10, alpha: 0.94, fadeExp: 1.05,
              });
            }
          }
          function hideWaves(): void {
            for (const w of waves) transform(w.entity, [0, -5, 0], IDENTITY, [0.001, 0.001, 0.001]);
          }
          function stepDashVfx(s: CombatSandbox, dt: number): void {
            const dashing = s.rush?.kind === 'dash';
            if (dashing && waveState !== 'run') {
              waveState = 'run'; waveAge = 0; foamTimer = 0;
              dashDir = [s.rush!.dir[0], s.rush!.dir[1], s.rush!.dir[2]];
              shakeCamera(0.22, 0.14);
              emitWaveBurst(START_BURST);
            } else if (!dashing && waveState === 'run') {
              waveState = 'end'; waveEndAge = 0;
              for (let b = 0; b < WAVE_BANDS; b++) {
                emitWaveFoam(b, 1, 2, true);
                if (b % 2 === 0) emitMist(toWorld(waveLocal(b, 0.8, 0)), { count: 1, startR: [0.05, 0.2], speed: [1.2, 2.4], size: [0.16, 0.24], life: [0.5, 0.8] });
              }
              emitWaveBurst(END_BURST);
            }
            if (waveState === 'idle') return;
            waveAge += dt;
            if (waveState === 'end') waveEndAge += dt;
            const u = waveState === 'end' ? clamp(waveEndAge / WAVE_TAIL) : 0;
            if (u >= 1) { hideWaves(); waveState = 'idle'; return; }
            const env = (1 - (1 - clamp(waveAge / 0.08)) ** 3) * (1 - u * u);
            for (let b = 0; b < WAVE_BANDS; b++) {
              for (let i = 0; i < WAVE_BLOCKS; i++) {
                const w = waves[b * WAVE_BLOCKS + i], t = i / (WAVE_BLOCKS - 1);
                const size = (0.22 + 0.12 * Math.sin(Math.PI * t)) * env * (1 + 0.12 * Math.sin(waveAge * 14 + w.seed));
                const rot = eulerQuat(w.seed + waveAge * w.vr[0], w.seed * 1.3 + waveAge * w.vr[1], waveAngle(b, t) + waveAge * w.vr[2]);
                transform(w.entity, waveLocal(b, t, u), rot, [size, size * 0.8, size]);
              }
            }
            if (waveState === 'run') {
              foamTimer -= dt;
              while (foamTimer <= 0) {
                foamTimer += 0.03;
                for (let b = 0; b < WAVE_BANDS; b++) emitWaveFoam(b, randRange(0.6, 1), 1, false);
              }
            }
          }

          // 2. 水下气动喷子「截顶圆锥（圆台）」爆裂特效（8.0m 射程匹配 + 强力命中冲击）
          function emitShotgunBlast(dir: Point): void {
            const { r, u } = basisOf(dir);
            const mL = weaponToWorld([-0.052, 0.144, -0.62]);
            const mR = weaponToWorld([0.052, 0.144, -0.62]);
            const muzzle = lerpV3(mL, mR, 0.5);
            // A) 双枪口宽面大块纯净亮蓝气泡簇
            for (let i = 0; i < 34; i++) {
              const a = Math.random() * Math.PI * 2;
              const rad = randRange(0.05, 0.38);
              const fwd = randRange(0.06, 0.48);
              const radial: Vec = [r[0] * Math.cos(a) + u[0] * Math.sin(a), r[1] * Math.cos(a) + u[1] * Math.sin(a), r[2] * Math.cos(a) + u[2] * Math.sin(a)];
              const originPt = i % 2 === 0 ? mL : mR;
              const p = add(add(originPt, dir, fwd), radial, rad);
              const spd = randRange(4.0, 8.2);
              const out = randRange(0.7, 1.9);
              const vel: Vec = [
                dir[0] * spd + radial[0] * out,
                dir[1] * spd + radial[1] * out + randRange(0.1, 0.35),
                dir[2] * spd + radial[2] * out,
              ];
              const color = i % 6 === 0 ? ICE_CORE : i % 2 === 0 ? ELECTRIC_CYAN : SKY_BLUE;
              spawnParticle(p, vel, {
                life: randRange(0.32, 0.58),
                size0: randRange(0.060, 0.110),
                size1: randRange(0.030, 0.055),
                color, drag: 3.4, buoyancy: 0.85, wobble: 0.12, alpha: 0.96, fadeExp: 0.95,
              });
            }
            // B) 10 条高速亮蓝空化水束（深度覆盖 0.6m → 7.8m，匹配 8.0m 判定）
            const rays = 10;
            const depths = [0.60, 1.45, 2.35, 3.30, 4.30, 5.35, 6.40, 7.35];
            for (let k = 0; k < rays; k++) {
              const baseAngle = (k / rays) * Math.PI * 2 + sprinkle() * 0.12;
              const ringFrac = k % 2 === 0 ? 0.90 : 0.54;
              const ca = Math.cos(baseAngle), sa = Math.sin(baseAngle);
              const radial: Vec = [r[0] * ca + u[0] * sa, r[1] * ca + u[1] * sa, r[2] * ca + u[2] * sa];
              for (let step = 0; step < depths.length; step++) {
                const depth = depths[step] + sprinkle() * 0.15;
                const frustumR = (ARSENAL.shotgun.nearRadius * 0.78 + depth * ARSENAL.shotgun.spread * 0.85) * ringFrac;
                const p = add(add(muzzle, dir, depth), radial, frustumR);
                const spd = randRange(10.5, 14.5) * (1 - step * 0.09);
                const vel: Vec = [
                  dir[0] * spd + radial[0] * (spd * ARSENAL.shotgun.spread * 0.78),
                  dir[1] * spd + radial[1] * (spd * ARSENAL.shotgun.spread * 0.78),
                  dir[2] * spd + radial[2] * (spd * ARSENAL.shotgun.spread * 0.78),
                ];
                spawnParticle(p, vel, {
                  life: randRange(0.24, 0.42) + step * 0.025,
                  size0: randRange(0.056, 0.098) * (1 + step * 0.04),
                  size1: randRange(0.026, 0.048),
                  color: step < 2 ? ICE_CORE : step % 2 === 0 ? ELECTRIC_CYAN : SKY_BLUE,
                  drag: 2.35, buoyancy: 0.75, wobble: 0.10, alpha: 0.94, fadeExp: 1.05,
                });
              }
            }
          }

          function emitShotgunHitSplash(targetPos: Point, dir: Point): void {
            const { r, u } = basisOf(dir);
            const front = add(targetPos, dir, -0.38);
            // A) 52 颗大块纯净亮蓝冲击水花
            for (let i = 0; i < 52; i++) {
              const a = Math.random() * Math.PI * 2;
              const radial: Vec = [r[0] * Math.cos(a) + u[0] * Math.sin(a), r[1] * Math.cos(a) + u[1] * Math.sin(a), r[2] * Math.cos(a) + u[2] * Math.sin(a)];
              const p: Vec = [
                targetPos[0] + sprinkle() * 0.40 - dir[0] * 0.22,
                targetPos[1] + sprinkle() * 0.62,
                targetPos[2] + sprinkle() * 0.40 - dir[2] * 0.22,
              ];
              const fwd = randRange(2.2, 5.4), out = randRange(1.6, 3.8);
              const vel: Vec = [
                dir[0] * fwd + radial[0] * out,
                dir[1] * fwd + radial[1] * out + randRange(0.2, 0.9),
                dir[2] * fwd + radial[2] * out,
              ];
              spawnParticle(p, vel, {
                life: randRange(0.40, 0.72),
                size0: randRange(0.068, 0.125),
                size1: randRange(0.032, 0.060),
                color: i % 5 === 0 ? ICE_CORE : i % 2 === 0 ? ELECTRIC_CYAN : SKY_BLUE,
                drag: 3.6, buoyancy: 0.90, wobble: 0.14, alpha: 0.96, fadeExp: 0.95,
              });
            }
            // B) 目标身前炸开一圈击退冲击环
            for (let i = 0; i < 18; i++) {
              const a = (i / 18) * Math.PI * 2 + sprinkle() * 0.10;
              const ca = Math.cos(a), sa = Math.sin(a);
              const radial: Vec = [r[0] * ca + u[0] * sa, r[1] * ca + u[1] * sa, r[2] * ca + u[2] * sa];
              const p = add(front, radial, randRange(0.20, 0.34));
              const outSpd = randRange(3.8, 5.6);
              spawnParticle(p, [
                radial[0] * outSpd - dir[0] * randRange(0.4, 1.0),
                radial[1] * outSpd - dir[1] * randRange(0.4, 1.0),
                radial[2] * outSpd - dir[2] * randRange(0.4, 1.0),
              ], {
                life: randRange(0.26, 0.44),
                size0: randRange(0.075, 0.115),
                size1: randRange(0.036, 0.056),
                color: i % 3 === 0 ? ICE_CORE : ELECTRIC_CYAN,
                drag: 3.2, buoyancy: 0.55, wobble: 0.06, alpha: 0.98, fadeExp: 0.85,
              });
            }
            // C) 高亮击中闪烁水块
            for (let i = 0; i < 10; i++) {
              const rd = randDir();
              spawnParticle(add(front, rd, 0.12), [
                rd[0] * randRange(1.2, 2.8) - dir[0] * 0.8,
                rd[1] * randRange(1.2, 2.8),
                rd[2] * randRange(1.2, 2.8) - dir[2] * 0.8,
              ], {
                life: randRange(0.14, 0.24),
                size0: randRange(0.095, 0.145),
                size1: randRange(0.045, 0.075),
                color: HIT_FLASH_BLUE,
                drag: 4.0, buoyancy: 0.4, alpha: 1.0, fadeExp: 0.72,
              });
            }
          }

          // 3. 深海复合弓弩枪口压缩气团 & 命中高亮火花水花
          function emitHarpoonMuzzle(dir: Point): void {
            const { r, u } = basisOf(dir);
            const muzzle = weaponToWorld([0, 0.135, -0.60]);
            for (let i = 0; i < 20; i++) {
              const a = (i / 20) * Math.PI * 2 + sprinkle() * 0.18;
              const radial: Vec = [r[0] * Math.cos(a) + u[0] * Math.sin(a), r[1] * Math.cos(a) + u[1] * Math.sin(a), r[2] * Math.cos(a) + u[2] * Math.sin(a)];
              const jet = i < 7;
              const p = add(add(muzzle, dir, jet ? randRange(0.04, 0.24) : 0.04), radial, randRange(0.02, 0.10));
              const fwd = jet ? randRange(3.2, 5.2) : randRange(0.8, 2.0);
              const out = jet ? randRange(0.25, 0.65) : randRange(1.3, 2.6);
              spawnParticle(p, [dir[0] * fwd + radial[0] * out, dir[1] * fwd + radial[1] * out, dir[2] * fwd + radial[2] * out], {
                life: randRange(0.28, 0.54),
                size0: randRange(0.034, 0.058),
                size1: randRange(0.016, 0.030),
                color: i % 5 === 0 ? ICE_CORE : i % 2 === 0 ? ELECTRIC_CYAN : SKY_BLUE,
                drag: 5.0, buoyancy: 0.90, wobble: 0.10, alpha: 0.94, fadeExp: 1.0,
              });
            }
          }

          function emitHarpoonImpact(pos: Point, dir: Point): void {
            for (let i = 0; i < 14; i++) {
              const rd = randDir();
              const vel: Vec = [
                -dir[0] * randRange(1.4, 3.4) + rd[0] * randRange(1.6, 3.2),
                -dir[1] * randRange(1.2, 2.6) + rd[1] * randRange(1.4, 2.8) + 0.45,
                -dir[2] * randRange(1.4, 3.4) + rd[2] * randRange(1.6, 3.2),
              ];
              spawnSpark(pos, vel, {
                life: randRange(0.16, 0.26),
                size0: randRange(0.042, 0.072),
                size1: 0.014,
                color: i < 3 ? SPARK_WHITE_CORE : i % 2 === 0 ? SPARK_GOLD : SPARK_HOT_ORANGE,
                drag: 3.4, buoyancy: -2.2, alpha: 1.0, fadeExp: 0.78,
              });
            }
            for (let i = 0; i < 16; i++) {
              const rd = randDir();
              spawnParticle(add(pos, rd, 0.06), [
                -dir[0] * randRange(0.8, 2.0) + rd[0] * randRange(0.9, 2.2),
                rd[1] * randRange(0.8, 1.9) + 0.3,
                -dir[2] * randRange(0.8, 2.0) + rd[2] * randRange(0.9, 2.2),
              ], {
                life: randRange(0.32, 0.58),
                size0: randRange(0.036, 0.058),
                size1: randRange(0.018, 0.030),
                color: i % 2 === 0 ? ELECTRIC_CYAN : SKY_BLUE,
                drag: 4.0, buoyancy: 0.90, wobble: 0.12, alpha: 0.94,
              });
            }
          }

          // 4. 深海液压破拆锯锯切接触大亮火花（触发点强制回撤防穿模，彻底删除暗铁渣）
          function emitSawHitSparks(camPos: Point, targetPos: Point, dir: Point, flesh = false): void {
            const front = surfacePoint(camPos, targetPos, dir);
            const frontAlong = dot(add(front, camPos, -1), dir);
            const pulled = add(front, dir, -0.30);
            const along = dot(add(pulled, camPos, -1), dir);
            const maxAlong = Math.min(1.15, Math.max(0.32, frontAlong - 0.08));
            const minAlong = Math.min(0.55, maxAlong);
            const clampedAlong = Math.min(maxAlong, Math.max(minAlong, along));
            const hitPt = add(pulled, dir, clampedAlong - along);
            const { r, u } = basisOf(dir);
            // 加法火花云：28 颗大颗粒 HDR 高亮金黄/炽橙/白热芯火花
            const sparkCount = flesh ? 7 : 28;
            for (let i = 0; i < sparkCount; i++) {
              const side = i % 2 === 0 ? 1 : -1;
              const tang: Vec = [
                -dir[0] * randRange(1.0, 2.4) + r[0] * (side * randRange(1.8, 4.2)) + u[0] * randRange(-2.8, 3.2),
                -dir[1] * randRange(1.0, 2.4) + r[1] * (side * randRange(1.8, 4.2)) + u[1] * randRange(-2.8, 3.2),
                -dir[2] * randRange(1.0, 2.4) + r[2] * (side * randRange(1.8, 4.2)) + u[2] * randRange(-2.8, 3.2),
              ];
              const color = i % 4 === 0 ? SPARK_WHITE_CORE : i % 3 === 0 ? SPARK_HOT_ORANGE : SPARK_GOLD;
              spawnSpark(add(hitPt, [sprinkle() * 0.04, sprinkle() * 0.04, sprinkle() * 0.04]), tang, {
                life: randRange(0.18, 0.32),
                size0: randRange(0.050, 0.095),
                size1: randRange(0.014, 0.026),
                color, drag: 3.2, buoyancy: -2.2, alpha: 1.0, fadeExp: 0.70,
              });
            }
            // 亮蓝切向水花
            for (let i = 0; i < (flesh ? 7 : 10); i++) {
              const side = i % 2 === 0 ? 1 : -1;
              spawnParticle(hitPt, [
                -dir[0] * randRange(0.6, 1.4) + r[0] * (side * randRange(1.0, 2.2)) + u[0] * randRange(-1.2, 1.8),
                -dir[1] * randRange(0.6, 1.4) + r[1] * (side * randRange(1.0, 2.2)) + u[1] * randRange(-1.2, 1.8) + 0.35,
                -dir[2] * randRange(0.6, 1.4) + r[2] * (side * randRange(1.0, 2.2)) + u[2] * randRange(-1.2, 1.8),
              ], {
                life: randRange(0.26, 0.44),
                size0: randRange(0.036, 0.062),
                size1: randRange(0.018, 0.030),
                color: i % 2 === 0 ? ELECTRIC_CYAN : SKY_BLUE,
                drag: 4.2, buoyancy: 0.90, alpha: 0.94,
              });
            }
          }

          // 5. 震荡水雷：白蓝闪光核心 + 3.3m 细颗粒冲击波环 + 约 130 颗细腻上翻微泡 + 26 块体素水雾
          function emitMineBubbleCloud(center: Point): void {
            const lift = (p: Vec, d: Vec, spd: number, k: number) =>
              p[1] <= floorY + 0.25 && d[1] < 0 ? Math.abs(d[1]) * spd * k : d[1] * spd;
            // 闪光核心：1~2 帧的加法高亮，交代「炸了」的瞬间
            for (let i = 0; i < 12; i++) {
              const d = randDir();
              spawnSpark(add(center, d, randRange(0.02, 0.18)), [d[0] * 0.8, d[1] * 0.8, d[2] * 0.8], {
                life: randRange(0.07, 0.13), size0: randRange(0.16, 0.26), size1: 0.06,
                color: MINE_FLASH, drag: 6, buoyancy: 0, alpha: 1.0, fadeExp: 0.6,
              });
            }
            // 冲击波环：贴水平面撑开到约 3.3m（v/drag ≈ 半径），把伤害范围讲给玩家
            for (let i = 0; i < 56; i++) {
              const a = (i / 56) * Math.PI * 2 + sprinkle() * 0.06;
              const ca = Math.cos(a), sa = Math.sin(a), startR = randRange(0.30, 0.50);
              const p: Vec = [center[0] + ca * startR, Math.max(floorY + 0.12, center[1] + sprinkle() * 0.14), center[2] + sa * startR];
              const spd = randRange(9.4, 11.0);
              spawnParticle(p, [ca * spd, randRange(0.1, 0.5), sa * spd], {
                life: randRange(0.50, 0.72), size0: randRange(0.050, 0.080), size1: randRange(0.024, 0.040),
                color: i % 3 === 0 ? ICE_CORE : ELECTRIC_CYAN,
                drag: 3.0, buoyancy: 0.6, wobble: 0.12, alpha: 0.96, fadeExp: 1.05,
              });
            }
            // 细腻微泡：由内向外炸开，随浮力翻涌上升
            for (let i = 0; i < 130; i++) {
              const d = randDir(), startR = randRange(0.05, 0.60);
              const p: Vec = [center[0] + d[0] * startR, Math.max(floorY + 0.10, center[1] + d[1] * startR), center[2] + d[2] * startR];
              const spd = randRange(2.2, 6.8);
              const big = Math.random() < 0.22;
              spawnParticle(p, [d[0] * spd, lift(p, d, spd, 0.55) + randRange(0.2, 0.9), d[2] * spd], {
                life: randRange(0.95, 1.75),
                size0: big ? randRange(0.060, 0.085) : randRange(0.032, 0.058),
                size1: randRange(0.016, 0.030),
                color: i % 5 === 0 ? ICE_CORE : i % 2 === 0 ? ELECTRIC_CYAN : SKY_BLUE,
                drag: 3.2, buoyancy: randRange(1.6, 2.8), wobble: randRange(0.16, 0.34), alpha: 0.95, fadeExp: 1.1,
              });
            }
            emitMineMist(center);
          }

          // 6. 护盾击碎：14 块带重力下沉的实体体素碎甲片 + 碎甲像素 + 亮蓝破甲水泡 + 金属火花
          function emitShieldBreak(center: Point): void {
            const count = 14;
            for (let i = 0; i < count; i++) {
              const sh = shards[shardCursor];
              shardCursor = (shardCursor + 1) % SHARD_CAPACITY;
              const a = (i / count) * Math.PI * 2 + sprinkle() * 0.25;
              const outR = randRange(0.24, 0.44);
              const ca = Math.cos(a), sa = Math.sin(a);
              sh.active = true;
              sh.px = center[0] + ca * outR;
              sh.py = center[1] + randRange(-0.30, 0.50);
              sh.pz = center[2] + sa * outR;
              const radialSpd = randRange(2.4, 4.8);
              sh.vx = ca * radialSpd + sprinkle() * 0.6;
              sh.vy = randRange(1.2, 2.8);
              sh.vz = sa * radialSpd + sprinkle() * 0.6;
              sh.rx = Math.random() * Math.PI * 2;
              sh.ry = Math.random() * Math.PI * 2;
              sh.rz = Math.random() * Math.PI * 2;
              sh.vrx = sprinkle() * 10;
              sh.vry = sprinkle() * 10;
              sh.vrz = sprinkle() * 10;
              sh.sx = randRange(0.08, 0.15);
              sh.sy = randRange(0.06, 0.12);
              sh.sz = randRange(0.025, 0.045);
              sh.age = 0;
              sh.life = randRange(1.25, 1.75);
              transform(sh.entity, [sh.px, sh.py, sh.pz], eulerQuat(sh.rx, sh.ry, sh.rz), [sh.sx, sh.sy, sh.sz]);
            }
            for (let i = 0; i < 14; i++) {
              const d = randDir();
              spawnParticle([center[0] + d[0] * 0.35, center[1] + randRange(-0.25, 0.45), center[2] + d[2] * 0.35], [
                d[0] * randRange(2.2, 4.4),
                randRange(0.6, 2.2),
                d[2] * randRange(2.2, 4.4),
              ], {
                life: randRange(0.45, 0.78),
                size0: randRange(0.045, 0.075),
                size1: 0.025,
                color: i % 2 === 0 ? ARMOR_BRONZE : ARMOR_RUST,
                drag: 2.6, buoyancy: -4.6, alpha: 0.96, fadeExp: 1.2,
              });
            }
            for (let i = 0; i < 14; i++) {
              const d = randDir();
              spawnSpark([center[0] + d[0] * 0.35, center[1] + randRange(-0.2, 0.4), center[2] + d[2] * 0.35], [
                d[0] * randRange(2.2, 4.6),
                randRange(0.6, 2.4),
                d[2] * randRange(2.2, 4.6),
              ], {
                life: randRange(0.18, 0.30),
                size0: randRange(0.048, 0.082),
                size1: 0.015,
                color: i < 4 ? SPARK_WHITE_CORE : i % 2 === 0 ? SPARK_GOLD : SPARK_HOT_ORANGE,
                drag: 3.4, buoyancy: -2.0, alpha: 1.0, fadeExp: 0.75,
              });
            }
            for (let i = 0; i < 24; i++) {
              const a = (i / 24) * Math.PI * 2 + sprinkle() * 0.15;
              const ca = Math.cos(a), sa = Math.sin(a);
              const spd = randRange(2.4, 4.4);
              spawnParticle([center[0] + ca * 0.40, center[1] + randRange(-0.18, 0.36), center[2] + sa * 0.40], [
                ca * spd, randRange(0.2, 1.1), sa * spd,
              ], {
                life: randRange(0.45, 0.78),
                size0: randRange(0.055, 0.095),
                size1: randRange(0.026, 0.046),
                color: i % 4 === 0 ? ICE_CORE : i % 2 === 0 ? ELECTRIC_CYAN : SKY_BLUE,
                drag: 3.4, buoyancy: 1.0, wobble: 0.14, alpha: 0.95,
              });
            }
          }

          // flesh：打在无护盾的肉上，只留少量水花和火花，让血唱主角。
          function emitMeleeHit(camPos: Point, targetPos: Point, dir: Point, flesh = false): void {
            const hitPt = surfacePoint(camPos, targetPos, dir);
            for (let i = 0; i < (flesh ? 5 : 12); i++) {
              const rd = randDir();
              spawnParticle(hitPt, [
                -dir[0] * randRange(0.8, 1.9) + rd[0] * randRange(0.9, 2.0),
                rd[1] * randRange(0.7, 1.8) + 0.3,
                -dir[2] * randRange(0.8, 1.9) + rd[2] * randRange(0.9, 2.0),
              ], {
                life: randRange(0.30, 0.50),
                size0: randRange(0.034, 0.055),
                size1: 0.018,
                color: i % 2 === 0 ? ELECTRIC_CYAN : SKY_BLUE,
                drag: 4.0, buoyancy: 0.85, wobble: 0.10, alpha: 0.94,
              });
            }
            for (let i = 0; i < (flesh ? 3 : 12); i++) {
              const rd = randDir();
              spawnSpark(hitPt, [
                -dir[0] * randRange(1.2, 2.6) + rd[0] * randRange(1.4, 2.8),
                rd[1] * randRange(1.2, 2.4) + 0.35,
                -dir[2] * randRange(1.2, 2.6) + rd[2] * randRange(1.4, 2.8),
              ], {
                life: randRange(0.14, 0.24),
                size0: randRange(0.040, 0.068),
                size1: 0.012,
                color: i < 3 ? SPARK_WHITE_CORE : i % 2 === 0 ? SPARK_GOLD : SPARK_HOT_ORANGE,
                drag: 3.6, buoyancy: -2.0, alpha: 1.0, fadeExp: 0.78,
              });
            }
          }

          function emitHealComplete(center: Point): void {
            for (let i = 0; i < 28; i++) {
              const a = (i / 28) * Math.PI * 2 + sprinkle() * 0.18;
              const rad = randRange(0.50, 0.92);
              const p: Vec = [
                center[0] + Math.cos(a) * rad,
                center[1] + randRange(-0.42, 0.10),
                center[2] + Math.sin(a) * rad,
              ];
              spawnParticle(p, [Math.cos(a) * 0.22, randRange(0.55, 1.05), Math.sin(a) * 0.22], {
                life: randRange(0.90, 1.40),
                size0: randRange(0.024, 0.040),
                size1: randRange(0.012, 0.020),
                color: i % 3 === 0 ? HEAL_BRIGHT : HEAL_EMERALD,
                drag: 2.1, buoyancy: 0.70, wobble: 0.14, alpha: 0.92, fadeExp: 1.1,
              });
            }
          }

          // 7. 钟壳挡格：沿反弹方向弹开的橙白跳弹火花 + 一颗短亮芯 + 锈屑（击破进度越高越多，接近 5 点时明显变多）。
          function emitShellDeflect(hitPt: Point, dir: Point, poise: number): void {
            spawnSpark(hitPt, [0, 0, 0], { life: 0.09, size0: 0.26, size1: 0.08, color: SPARK_WHITE_CORE, drag: 0, buoyancy: 0, alpha: 1 });
            for (let i = 0; i < 26; i++) {
              const rd = randDir();
              const back = randRange(1.8, 3.6), side = randRange(2.2, 4.8);
              spawnSpark(hitPt, [-dir[0] * back + rd[0] * side, rd[1] * side * 0.7 + 0.6, -dir[2] * back + rd[2] * side], {
                life: randRange(0.18, 0.32), size0: randRange(0.06, 0.1), size1: 0.02,
                color: i < 5 ? SPARK_WHITE_CORE : i % 2 ? SPARK_HOT_ORANGE : SPARK_GOLD,
                drag: 5.5, buoyancy: -2.4, alpha: 1, fadeExp: 0.7,
              });
            }
            const chips = 2 + Math.round(Math.min(1, poise) * 6);
            for (let i = 0; i < chips; i++) {
              const sh = shards[shardCursor];
              shardCursor = (shardCursor + 1) % SHARD_CAPACITY;
              const rd = randDir();
              sh.active = true;
              sh.px = hitPt[0]; sh.py = hitPt[1]; sh.pz = hitPt[2];
              sh.vx = -dir[0] * randRange(0.8, 1.6) + rd[0] * randRange(0.6, 1.4);
              sh.vy = randRange(0.5, 1.4);
              sh.vz = -dir[2] * randRange(0.8, 1.6) + rd[2] * randRange(0.6, 1.4);
              sh.rx = Math.random() * Math.PI * 2; sh.ry = Math.random() * Math.PI * 2; sh.rz = Math.random() * Math.PI * 2;
              sh.vrx = sprinkle() * 12; sh.vry = sprinkle() * 12; sh.vrz = sprinkle() * 12;
              sh.sx = randRange(0.06, 0.11); sh.sy = randRange(0.05, 0.09); sh.sz = randRange(0.025, 0.04);
              sh.age = 0; sh.life = randRange(1.0, 1.5);
              transform(sh.entity, [sh.px, sh.py, sh.pz], eulerQuat(sh.rx, sh.ry, sh.rz), [sh.sx, sh.sy, sh.sz]);
            }
          }

          // 目标生物受击出血：短促外喷的鲜红血滴（高水阻、缓沉）+ 几团慢慢扩散漂移的暗红血雾。
          // light 为电锯连续切割用的小剂量版本（每 0.2s 结算一次，避免糊屏）。
          function emitBlood(hitPt: Point, dir: Point, light: boolean): void {
            const drops = light ? 6 : 14, puffs = light ? 1 : 4;
            for (let i = 0; i < drops; i++) {
              const rd = randDir();
              const spd = randRange(1.4, 3.2);
              spawnParticle(add(hitPt, rd, 0.04), [
                -dir[0] * spd * 0.7 + rd[0] * spd,
                rd[1] * spd * 0.6 + 0.2,
                -dir[2] * spd * 0.7 + rd[2] * spd,
              ], {
                life: randRange(0.50, 0.85),
                size0: randRange(0.032, 0.058), size1: randRange(0.018, 0.028),
                color: i % 3 === 0 ? BLOOD_DEEP : BLOOD_RED,
                drag: 6.5, buoyancy: -0.35, wobble: 0.04, alpha: 0.95, fadeExp: 1.2,
              });
            }
            for (let i = 0; i < puffs; i++) {
              const rd = randDir();
              spawnParticle(add(hitPt, rd, randRange(0.02, 0.10)), [
                -dir[0] * 0.35 + rd[0] * 0.30, rd[1] * 0.18 + 0.05, -dir[2] * 0.35 + rd[2] * 0.30,
              ], {
                life: randRange(1.10, 1.55),
                size0: randRange(0.09, 0.14), size1: light ? randRange(0.26, 0.32) : randRange(0.26, 0.36),
                color: BLOOD_MIST,
                drag: 2.4, buoyancy: 0.04, wobble: 0.10, alpha: 0.68, fadeExp: 1.5,
              });
            }
          }

          // 持续发射器计时（电锯水花与火花、撬棍/钢矛轨迹微泡、修复器读条微泡）
          let sawSprayTimer = 0, sawSparkTimer = 0, sawBloodTimer = 0, meleeTrailTimer = 0, repairBubbleTimer = 0;
          function stepContinuousVfx(s: CombatSandbox, dt: number): void {
            // 1. E 键「突飞猛进」
            stepDashVfx(s, dt);

            // 2. 液压破拆锯空转：纯净亮蓝切向水花 + 高亮金黄摩擦火花
            if (s.sawing) {
              const edgeA = weaponToWorld([0, 0.109 - 0.17, -0.516 - 0.19]);
              const edgeB = weaponToWorld([0, 0.109 + 0.15, -0.516 - 0.21]);
              const tangA = weaponDirToWorld([sprinkle() * 0.25, 0.62, 0.78]);
              const tangB = weaponDirToWorld([sprinkle() * 0.25, -0.56, 0.82]);
              // 锯进无护盾的肉：金火花降到 1/4、蓝水花约 70%，改由持续血流唱主角。
              const flesh = s.sawTargets.some(t => t.hp > 0 && !shielded(t));
              sawSprayTimer -= dt;
              if (sawSprayTimer <= 0) {
                sawSprayTimer = flesh ? 0.034 : 0.024;
                const spdA = randRange(2.1, 3.6), spdB = randRange(1.9, 3.3);
                spawnParticle(edgeA, [tangA[0] * spdA, tangA[1] * spdA, tangA[2] * spdA], {
                  life: randRange(0.22, 0.40),
                  size0: randRange(0.032, 0.052),
                  size1: 0.016,
                  color: ELECTRIC_CYAN, drag: 4.8, buoyancy: 0.72, wobble: 0.08, alpha: 0.94,
                });
                spawnParticle(edgeB, [tangB[0] * spdB, tangB[1] * spdB, tangB[2] * spdB], {
                  life: randRange(0.22, 0.38),
                  size0: randRange(0.032, 0.050),
                  size1: 0.016,
                  color: SKY_BLUE, drag: 4.8, buoyancy: 0.68, wobble: 0.08, alpha: 0.92,
                });
              }
              sawSparkTimer -= dt;
              if (sawSparkTimer <= 0) {
                sawSparkTimer = flesh ? 0.168 : 0.042;
                const spSpdA = randRange(2.2, 3.8), spSpdB = randRange(2.0, 3.5);
                spawnSpark(edgeA, [tangA[0] * spSpdA, tangA[1] * spSpdA, tangA[2] * spSpdA], {
                  life: randRange(0.12, 0.20),
                  size0: randRange(0.038, 0.062),
                  size1: 0.012,
                  color: Math.random() < 0.25 ? SPARK_WHITE_CORE : SPARK_GOLD,
                  drag: 3.4, buoyancy: -1.6, alpha: 0.98, fadeExp: 0.78,
                });
                spawnSpark(edgeB, [tangB[0] * spSpdB, tangB[1] * spSpdB, tangB[2] * spSpdB], {
                  life: randRange(0.12, 0.20),
                  size0: randRange(0.038, 0.060),
                  size1: 0.012,
                  color: Math.random() < 0.5 ? SPARK_GOLD : SPARK_HOT_ORANGE,
                  drag: 3.4, buoyancy: -1.6, alpha: 0.96, fadeExp: 0.78,
                });
              }
              if (flesh) {
                shakeCamera(0.15, 0.12);
                sawBloodTimer -= dt;
                while (sawBloodTimer <= 0) {
                  sawBloodTimer += 0.03;
                  for (const [edge, tang] of [[edgeA, tangA], [edgeB, tangB]] as const) {
                    const spd = randRange(1.6, 3.0);
                    spawnParticle(add(edge, [sprinkle() * 0.03, sprinkle() * 0.03, sprinkle() * 0.03]), [
                      tang[0] * spd + sprinkle() * 0.3, tang[1] * spd + sprinkle() * 0.3, tang[2] * spd + sprinkle() * 0.3,
                    ], {
                      life: randRange(0.45, 0.75), size0: randRange(0.030, 0.050), size1: 0.016,
                      color: Math.random() < 0.65 ? BLOOD_RED : BLOOD_DEEP,
                      drag: 5.5, buoyancy: -0.3, wobble: 0.04, alpha: 0.95, fadeExp: 1.2,
                    });
                  }
                }
              } else sawBloodTimer = 0;
            } else {
              sawSprayTimer = 0;
              sawSparkTimer = 0;
              sawBloodTimer = 0;
            }

            // 3. 近战水流微泡（撬棍挥击 / 钢矛刺击 / 钢矛蓄力突刺，纯净亮蓝 + 放大颗粒）
            const age = s.time - s.actionAt;
            const crowbarSweep = s.tool === 'crowbar' && age >= 0.07 && age <= 0.22;
            const lanceStab = s.hand==='weapon' && s.tool === 'lance' && blends.lanceMode === 'stab' && age >= 0.05 && age <= 0.19;
            const lanceThrust = s.rush?.kind === 'thrust';
            if (crowbarSweep || lanceStab || lanceThrust) {
              meleeTrailTimer -= dt;
              if (meleeTrailTimer <= 0) {
                meleeTrailTimer = 0.026;
                if (crowbarSweep) {
                  const claw = weaponToWorld([0, 0.74, -0.14]);
                  for (let i = 0; i < 2; i++) {
                    spawnParticle(add(claw, [sprinkle() * 0.04, sprinkle() * 0.04, sprinkle() * 0.04]), [
                      sprinkle() * 0.50, randRange(0.18, 0.50), sprinkle() * 0.50,
                    ], {
                      life: randRange(0.24, 0.42),
                      size0: randRange(0.030, 0.050),
                      size1: 0.016,
                      color: i === 0 ? ELECTRIC_CYAN : SKY_BLUE,
                      drag: 4.5, buoyancy: 0.68, wobble: 0.08, alpha: 0.92,
                    });
                  }
                } else if (lanceStab) {
                  const spearTip = weaponToWorld([0, 0, -1.24]);
                  for (let i = 0; i < 2; i++) {
                    spawnParticle(add(spearTip, [sprinkle() * 0.03, sprinkle() * 0.03, sprinkle() * 0.03]), [
                      frameForward[0] * 0.65 + sprinkle() * 0.35,
                      frameForward[1] * 0.65 + randRange(0.12, 0.38),
                      frameForward[2] * 0.65 + sprinkle() * 0.35,
                    ], {
                      life: randRange(0.24, 0.44),
                      size0: randRange(0.032, 0.052),
                      size1: 0.016,
                      color: i === 0 ? ELECTRIC_CYAN : SKY_BLUE,
                      drag: 4.6, buoyancy: 0.68, wobble: 0.08, alpha: 0.92,
                    });
                  }
                } else if (lanceThrust && s.rush) {
                  const spearTip = weaponToWorld([0, 0, -1.18]);
                  const { r, u } = basisOf(s.rush.dir);
                  for (let i = 0; i < 3; i++) {
                    const a = Math.random() * Math.PI * 2;
                    const rad = randRange(0.06, 0.18);
                    const off: Vec = [r[0] * Math.cos(a) * rad + u[0] * Math.sin(a) * rad, r[1] * Math.cos(a) * rad + u[1] * Math.sin(a) * rad, r[2] * Math.cos(a) * rad + u[2] * Math.sin(a) * rad];
                    spawnParticle(add(spearTip, off), [
                      -s.rush.dir[0] * randRange(1.4, 2.5) + off[0] * 1.4,
                      -s.rush.dir[1] * randRange(1.4, 2.5) + off[1] * 1.4 + 0.25,
                      -s.rush.dir[2] * randRange(1.4, 2.5) + off[2] * 1.4,
                    ], {
                      life: randRange(0.28, 0.48),
                      size0: randRange(0.034, 0.055),
                      size1: 0.018,
                      color: i === 0 ? LANCE_GLOW : LANCE_BLUE,
                      drag: 4.0, buoyancy: 0.72, wobble: 0.10, alpha: 0.94,
                    });
                  }
                }
              }
            } else {
              meleeTrailTimer = 0;
            }

            // 4. 便携修复器读条中：针管与身周加密升腾纯净亮翠绿方块群
            if (s.tool === 'repair' && s.repairing) {
              repairBubbleTimer -= dt;
              if (repairBubbleTimer <= 0) {
                repairBubbleTimer = 0.072;
                const needlePt = weaponToWorld([0, 0.102, -0.44]);
                {
                  const k = Math.random() < 0.5 ? 0 : 1;
                  spawnParticle(add(needlePt, [sprinkle() * 0.04, sprinkle() * 0.04, sprinkle() * 0.04]), [
                    sprinkle() * 0.18, randRange(0.38, 0.68), sprinkle() * 0.18,
                  ], {
                    life: randRange(0.70, 1.08),
                    size0: randRange(0.020, 0.036),
                    size1: 0.012,
                    color: k === 0 ? HEAL_BRIGHT : HEAL_EMERALD,
                    drag: 2.4, buoyancy: 0.58, wobble: 0.12, alpha: 0.96, fadeExp: 1.05,
                  });
                }
                {
                  const k = Math.random() < 0.5 ? 0 : 1;
                  const a = Math.random() * Math.PI * 2;
                  const rad = randRange(0.45, 0.80);
                  spawnParticle([frameCamPos[0] + Math.cos(a) * rad, frameCamPos[1] - randRange(0.28, 0.48), frameCamPos[2] + Math.sin(a) * rad], [
                    sprinkle() * 0.12, randRange(0.42, 0.76), sprinkle() * 0.12,
                  ], {
                    life: randRange(0.78, 1.20),
                    size0: randRange(0.022, 0.036),
                    size1: 0.012,
                    color: k === 0 ? HEAL_EMERALD : HEAL_BRIGHT,
                    drag: 2.3, buoyancy: 0.64, wobble: 0.14, alpha: 0.96, fadeExp: 1.05,
                  });
                }
              }
            } else {
              repairBubbleTimer = 0;
            }
          }

          function displayHand(s:CombatSandbox,dt:number) {
            dimHeld(HEADLAMP.surfaceDim.held + (1 - HEADLAMP.surfaceDim.held) * (player.lampSurface ?? 1));
            if (s.inspect?.target.kind === 'collectible') {
              if (tool !== undefined) {
                remove(tool);
                tool = undefined;
                parts.length = 0;
                shown = '';
                bodyKey = '';
              }
              const { itemId, antique } = s.inspect.target;
              const item = COLLECTIBLE_BY_ID[itemId];
              const key = `${item.id}:${antique ? 1 : 0}`;
              if (collectibleFx && collectiblePack && collectibleView?.key !== key) {
                clearCollectibleView();
                const root = world.spawn(
                  { component: Name, data: { value: 'inspect-collectible' } },
                  { component: Transform, data: { pos: ZERO } },
                  { component: ChildOf, data: { parent: hand } },
                ).unwrap();
                const instance = mountCollectible(world, {
                  pos: ZERO, grade: item.grade, item, antique,
                  baseR: collectiblePack.itemRadii[item.id], parent: root,
                }, collectibleFx.meshes, collectibleFx.materials, 1);
                collectibleView = { key, root, instance };
              }
              const inspectScale = 0.55 * item.inspectScale;
              const pose = evalInspectPose(s.inspect.elapsed, COLLECTIBLE_REST.pos, COLLECTIBLE_REST.quat, inspectScale * 0.7, inspectScale);
              transform(hand, pose.pos, pose.quat);
              if (collectibleView && collectibleFx) {
                transform(collectibleView.root, [0, -item.height * 0.5 * pose.scale, 0], IDENTITY, [pose.scale, pose.scale, pose.scale]);
                collectibleClock += dt;
                collectibleFx.updateClock(collectibleClock);
                collectibleFx.setLampDim(HEADLAMP.surfaceDim.item + (1 - HEADLAMP.surfaceDim.item) * (player.lampSurface ?? 1));
                collectibleView.instance.update(collectibleClock);
              }
              blends.lastPos = pose.pos; blends.lastQuat = pose.quat;
              wasInspectKind = 'collectible';
              return;
            }
            if (collectibleView) clearCollectibleView();
            if (!s.inspect && wasInspectKind !== null) {
              if (wasInspectKind === 'collectible' || s.hand !== 'weapon' || s.tool !== wasInspectTool) {
                inspectReturnLeft = INSPECT.returnSeconds;
                returnFromPos = [0.24, -0.48, -0.46];
                if (s.hand === 'weapon') {
                  const m = LAB_MODELS[LAB_TOOLS.indexOf(s.tool)];
                  returnFromQuat = product(facingQuat(m.yaw, m.pitch), qz(m.roll));
                } else {
                  returnFromQuat = facingQuat(HAND_VIEW.yaw, HAND_VIEW.pitch);
                }
                returnFromScale = HELD_TOOL_SCALE;
                returnFromToolPos = [...ZERO];
              } else if (wasInspectKind === 'weapon' && s.inspectCancelAt >= 0 && s.time - s.inspectCancelAt <= dt * 2 + 1e-4) {
                inspectReturnLeft = INSPECT.returnSeconds;
                returnFromPos = [...blends.lastPos];
                returnFromQuat = [...blends.lastQuat];
                returnFromScale = lastInspectScale;
                returnFromToolPos = [...lastInspectToolPos];
              }
              wasInspectKind = null;
              wasInspectTool = null;
            }
            let returnBlend = 1;
            if (!s.inspect && inspectReturnLeft > 0) {
              inspectReturnLeft = Math.max(0, inspectReturnLeft - dt);
              returnBlend = inOut(1 - inspectReturnLeft / INSPECT.returnSeconds);
            }
            const inspectingWeapon = s.inspect?.target.kind === 'weapon';
            if (!inspectingWeapon && s.hand !== 'weapon') {
              const key = s.hand === 'empty' ? HAND_MESH
                : utilityMesh(s.ammoSlots[player.activeSlot]);
              if (shown !== key) {
                if (tool !== undefined) remove(tool);
                parts.length = 0;
                tool = entity(key, meshes.get(key)!, held, ZERO, hand);
                shown = key;
              }
              const bob = Math.sin(s.time * 1.7);
              let pos: Vec, quat: Quat;
              if (s.hand === 'empty') {
                const age = s.time - s.emptySwingAt;
                const { hitDelay, cooldown } = ARSENAL.fist;
                const followEnd = hitDelay + 0.035;
                const recovery = clamp((age - followEnd) / (cooldown - followEnd));
                let sweep: number;
                if (age < hitDelay) {
                  // Accelerate into contact, then carry the wrist through the last quarter turn.
                  sweep = 0.76 * (1 - Math.cos(clamp(age / hitDelay) * Math.PI / 2));
                } else if (age < followEnd) {
                  sweep = 0.76 + 0.24 * Math.sin((age - hitDelay) / (followEnd - hitDelay) * Math.PI / 2);
                } else {
                  sweep = (1 + Math.cos(Math.PI * recovery)) / 2;
                }
                const angle = Math.PI * sweep;
                const lift = age < followEnd ? 0.08 * Math.sin(angle) : -0.04 * Math.sin(Math.PI * recovery) ** 2;
                const [x,y,z] = HAND_VIEW.knuckles;
                // Reach the target at contact, then draw the arm back as the wrist finishes its swing.
                const reachPhase = age < hitDelay ? clamp(age / hitDelay) : 1 - clamp((age - hitDelay) / hitDelay);
                const extension = (1 - Math.cos(Math.PI * reachPhase)) / 2;
                pos = [
                  x - 0.245 * (1 - Math.cos(angle)),
                  y + lift - 0.18 * sweep * sweep + 0.03 * extension + bob * 0.002,
                  z - 0.32 * extension,
                ];
                quat = eulerQuat(-0.76 + 0.55 * sweep, 0.54 - 0.92 * sweep, -0.76 + 2.04 * sweep);
              } else if (key === panorama.key) {
                const [x,y,z] = panorama.pos;
                pos = [x, y + bob * .007, z];
                quat = facingQuat(panorama.yaw, panorama.pitch + bob * .007);
              } else {
                const [x,y,z] = LAB_MODELS[5].pos;
                pos = [x,y+bob*0.007,z];
                quat = facingQuat(HAND_VIEW.yaw, HAND_VIEW.pitch+bob*0.007);
              }
              if (returnBlend < 1) {
                pos = lerpV3(returnFromPos, pos, returnBlend);
                quat = slerpQuat(returnFromQuat, quat, returnBlend);
              }
              transform(hand, pos, quat);
              return;
            }
            const displayTool = inspectingWeapon ? s.inspect!.target.tool : s.tool;
            const model=LAB_MODELS[LAB_TOOLS.indexOf(displayTool)],age=s.time-s.actionAt;
            const key=model.emptyKey&&displayTool===s.tool&&s.hand==='weapon'&&(s.loaded===0||s.reloadLeft>0||age<0.20)?model.emptyKey:model.key;
            if(shown!==displayTool) {
              if(tool!==undefined)remove(tool);
              tool=entity('lab-held-'+displayTool,meshes.get(key)!,held,ZERO,hand);
              parts.length=0;
              for(const part of model.parts){
                const custom=part.role==='blade'?blade:part.role==='tip'?tip:part.role==='serum'?serum:null;
                const e=entity('lab-part-'+part.role,meshes.get(part.key)!,custom?format(custom):held,part.at,tool);
                if(part.role==='serum')glowLamp(e,ZERO,'med-mint',0.12,0.48);
                parts.push({entity:e,at:part.at,role:part.role});
              }
              shown=displayTool;bodyKey=key;blends.saw=0;blends.repair=0;
              const restQuat = product(facingQuat(model.yaw, model.pitch), qz(model.roll));
              blends.lastTool = displayTool; blends.lastActionAt = s.actionAt;
              blends.lastPos = [...model.pos]; blends.lastQuat = restQuat;
              blends.fromPos = [...model.pos]; blends.fromQuat = restQuat;
            } else {
              if(bodyKey!==key){
                world.set(tool!,MeshFilter,{assetHandle:meshes.get(key)!}).unwrap();bodyKey=key;
              }
              if(s.actionAt !== blends.lastActionAt) {
                blends.fromPos = [...blends.lastPos];
                blends.fromQuat = [...blends.lastQuat];
                blends.lastActionAt = s.actionAt;
                blends.freeze = 0;
              }
            }
            if (inspectingWeapon) {
              const restQuat = product(facingQuat(model.yaw, model.pitch), qz(model.roll));
              const pose = evalInspectPose(
                s.inspect!.elapsed, [...model.pos], restQuat, HELD_TOOL_SCALE, HELD_TOOL_SCALE * model.inspectScale,
                model.inspectOffset ?? ZERO,
              );
              const piv = model.inspectPivot;
              const toolPos: Vec = piv
                ? [-piv[0] * pose.scale * pose.pivotWeight, -piv[1] * pose.scale * pose.pivotWeight, -piv[2] * pose.scale * pose.pivotWeight]
                : [...ZERO];
              transform(hand, pose.pos, pose.quat);
              transform(tool!, toolPos, IDENTITY, [pose.scale, pose.scale, pose.scale]);
              blends.lastPos = pose.pos; blends.lastQuat = pose.quat;
              lastInspectScale = pose.scale;
              lastInspectToolPos = toolPos;
              wasInspectKind = 'weapon';
              wasInspectTool = displayTool;
              for (const p of parts) transform(p.entity, p.at, IDENTITY);
              return;
            }
            const sawTarget = s.sawing ? 1 : 0;
            blends.saw += (sawTarget - blends.saw) * (1 - Math.exp(-(sawTarget > blends.saw ? 16 : 10) * dt));
            const repTarget = s.repairing ? 1 : 0;
            blends.repair += (repTarget - blends.repair) * (1 - Math.exp(-(repTarget > blends.repair ? 12 : 9) * dt));

            // 钢矛充能蓝光：蓄力时跟随 charge；突刺全程保持高亮；结束后 0.18s 线性淡出。
            const thrusting = s.rush?.kind === 'thrust';
            if (wasThrusting && !thrusting) { blends.thrustEndAt = s.time; lanceFadeFrom = lanceGlow; }
            wasThrusting = thrusting;
            if (s.tool !== 'lance') { lanceGlow = 0; lancePeak = 0; }
            else if (s.charging) { lanceGlow = s.charge; lancePeak = s.charge; }
            else if (thrusting) lanceGlow = Math.max(0.75, lancePeak);
            else lanceGlow = Math.max(0, lanceGlow - dt * Math.max(lanceFadeFrom, 0.05) / 0.18);
            // 顿挫：命中瞬间把手持武器动画压到 ~0.05x（视角与移动照常）。
            if(s.hitStop>0) blends.freeze+=dt*0.95;
            const pose=weaponPose(s,blends);
            const finalPos = returnBlend < 1 ? lerpV3(returnFromPos, pose.pos, returnBlend) : pose.pos;
            const finalQuat = returnBlend < 1 ? slerpQuat(returnFromQuat, pose.quat, returnBlend) : pose.quat;
            transform(hand,finalPos,finalQuat);
            blends.lastPos = finalPos; blends.lastQuat = finalQuat;
            const throwingMine = s.pendingStrike?.kind === 'mine';
            const hideMine = s.tool === 'mine' && !throwingMine && (
              s.mines === 0 || (s.actionAt >= 0 && age >= ARSENAL.mine.throwDelay - 1e-6 && age < ARSENAL.mine.throwDelay + 0.12)
            );
            const toolScale = returnBlend < 1 ? lerp(returnFromScale, HELD_TOOL_SCALE, returnBlend) : HELD_TOOL_SCALE;
            const toolRestPos = returnBlend < 1 ? lerpV3(returnFromToolPos, [...ZERO], returnBlend) : ZERO;
            transform(tool!, hideMine ? [0, -5, 0] : toolRestPos, IDENTITY, hideMine ? [0.001, 0.001, 0.001] : [toolScale, toolScale, toolScale]);
            if(s.sawing&&s.hitStop<=0)spin=(spin+dt*58)%(2*Math.PI);
            for(const p of parts){
              let pos=p.at,rot=IDENTITY;
              if(p.role==='pump'){
                const shotRack=kickCurve(age-0.20,0.09,0.42);
                const reloadP=s.tool==='shotgun'&&s.reloadLeft>0?1-s.reloadLeft/ARSENAL.shotgun.reload:-1;
                const reloadRack=reloadP>=0.74&&reloadP<0.96?kickCurve((reloadP-0.74)/0.22,0.35,1):0;
                pos=add(pos,[0,0,0.095],Math.max(shotRack,reloadRack));
              }
              if(p.role==='needle'&&s.repairing)pos=add(pos,[0,0,-0.045],clamp((s.repairTime-0.14)/0.22));
              if(p.role==='blade')rot=qx(spin);
              transform(p.entity,pos,rot);
            }
            const value=s.tool==='lance'?lanceGlow:s.tool==='saw'?s.sawHeat:s.tool==='repair'&&s.repairing?1:0;
            if(s.tool==='saw'||s.tool==='lance'||s.tool==='repair'){
              const which=s.tool==='lance'?1:s.tool==='saw'?0:2, level=Math.round(value*32)/32;
              if(level!==levels[which]){registry.update([blade,tip,serum][which],{values:{effectKind:which,activity:level}}).unwrap();levels[which]=level;}
            }
          }
          const levels=[0,0,0];
          let lanceGlow=0, lancePeak=0, lanceFadeFrom=0, wasThrusting=false;
          function displayTargets(s:CombatSandbox) {
            if(!dummy) return;
            const activeIds = new Set<string>();
            for(const t of s.targets){
              if(t.monster) continue;
              activeIds.add(t.id);
              let v=targetViews.get(t.id);
              if(!v){
                v={body:entity('lab-target-'+t.id,dummy,vox,t.pos),bar:entity('lab-hp-'+t.id,box,[hurt],t.pos),flashing:false};
                targetViews.set(t.id,v);
              }
              const hit=t.hurt>0, pulse=hit?Math.sin(clamp(t.hurt/0.16)*Math.PI)*0.065:0;
              if(v.flashing!==hit){world.set(v.body,MeshRenderer,{materials:hit?format(hurt):vox}).unwrap();v.flashing=hit;}
              const ratio=clamp(t.hp/t.maxHp), squat=t.hp<=0?0.72:1;
              const bodyScale: Point = [t.size[0]/0.72*(1+pulse),t.size[1]/1.8*(1-pulse)*squat,t.size[2]/0.72*(1+pulse)];
              transform(v.body,t.pos,IDENTITY,bodyScale);
              transform(v.bar,add(t.pos,[-0.31*(1-ratio),t.size[1]*0.5+0.14,0]),facingQuat(player.yaw,0),[Math.max(0.002,0.62*ratio),0.032,0.038]);
              if(t.shield){
                if(v.shell===undefined)v.shell=entity('lab-pressure-armour',armour!,vox,t.pos);
                transform(v.shell,t.pos,IDENTITY,bodyScale);
              }else if(v.shell!==undefined){remove(v.shell);v.shell=undefined;}
            }
            for(const [id,v] of targetViews){
              if(activeIds.has(id)) continue;
              remove(v.body);
              remove(v.bar);
              if(v.shell!==undefined) remove(v.shell);
              targetViews.delete(id);
            }
          }
          function displayProjectiles(s:CombatSandbox, dt:number){
            const alive=new Set<number>();
            for(const p of s.projectiles){
              alive.add(p.id);
              let e=missiles.get(p.id);
              if(e===undefined){
                e=entity('lab-flight-'+p.kind,meshes.get(p.kind==='mine'?LAB_MODELS[5].key:SPEAR_MESH)!,vox,p.pos);
                missiles.set(p.id,e);
              }
              transform(e,p.pos,p.kind==='mine'?product(orient(p.dir),qx(p.age*1.8)):orient(p.dir));

              // 飞行尾泡与弩箭命中水花追踪
              const prev = projTrack.get(p.id);
              if (p.kind === 'harpoon') {
                if (p.flying) {
                  // 飞出 2.5m（约 0.1s）后才出尾泡，再用 1.25m 淡入，避免准星前一团遮挡视线。
                  const fade = clamp((p.travelled - 2.5) / 1.25);
                  const fromPos: Vec = prev ? prev.pos : [p.pos[0], p.pos[1], p.pos[2]];
                  const steps = 3;
                  for (let k = 0; fade > 0 && k < steps; k++) {
                    const u = (k + 0.5) / steps;
                    const trailPt = add(lerpV3(fromPos, [p.pos[0], p.pos[1], p.pos[2]], u), p.dir, -0.22);
                    spawnParticle(add(trailPt, [sprinkle() * 0.03, sprinkle() * 0.03, sprinkle() * 0.03]), [
                      -p.dir[0] * randRange(0.4, 1.1) + sprinkle() * 0.35,
                      -p.dir[1] * randRange(0.4, 1.1) + randRange(0.1, 0.35),
                      -p.dir[2] * randRange(0.4, 1.1) + sprinkle() * 0.35,
                    ], {
                      life: randRange(0.46, 0.80),
                      size0: randRange(0.030, 0.052),
                      size1: 0.016,
                      color: k === 1 ? ELECTRIC_CYAN : SKY_BLUE,
                      drag: 4.8, buoyancy: 0.80, wobble: 0.12, alpha: 0.92 * fade,
                    });
                  }
                } else if (prev?.flying) {
                  emitHarpoonImpact(p.pos, p.dir);
                }
                projTrack.set(p.id, { pos: [p.pos[0], p.pos[1], p.pos[2]], flying: p.flying, mineTimer: 0 });
              } else if (p.kind === 'mine' && p.flying) {
                let timer = (prev?.mineTimer ?? 0) - dt;
                if (timer <= 0) {
                  timer = 0.045;
                  for (let k = 0; k < 2; k++) {
                    spawnParticle(add(p.pos, [sprinkle() * 0.09, sprinkle() * 0.09, sprinkle() * 0.09]), [
                      sprinkle() * 0.25, randRange(0.18, 0.45), sprinkle() * 0.25,
                    ], {
                      life: randRange(0.55, 0.95),
                      size0: randRange(0.032, 0.052),
                      size1: 0.018,
                      color: k === 0 ? ELECTRIC_CYAN : SKY_BLUE,
                      drag: 3.0, buoyancy: 0.85, wobble: 0.14, alpha: 0.92,
                    });
                  }
                }
                projTrack.set(p.id, { pos: [p.pos[0], p.pos[1], p.pos[2]], flying: true, mineTimer: timer });
              }
            }
            for(const [id,e] of missiles)if(!alive.has(id)){remove(e);missiles.delete(id);projTrack.delete(id);}
          }
          function syncEventModes(s:CombatSandbox){
            for(const ev of s.events){
              if(ev.id<=lastEvent)continue;
              if(ev.kind==='stab'||ev.kind==='thrust') blends.lanceMode=ev.kind;
            }
          }
          // 屏幕震动：新震动只在比当前剩余强度更强时接管。
          function shakeCamera(amp: number, duration: number): void {
            const cur = player.shake;
            const left = cur && cur.left > 0 ? cur.amp * (cur.left / cur.duration) ** 2 : 0;
            if (amp > left) player.shake = { amp, left: duration, duration };
          }
          function displayEvents(s:CombatSandbox){
            for(const ev of s.events){
              if(ev.id<=lastEvent)continue;
              lastEvent=ev.id;
              const p=ev.pos,d=ev.dir;
              if(ev.kind==='shotgun') {
                emitShotgunBlast(d); shakeCamera(0.7, 0.24);
                player.punch = { fov: 6, pitch: 0.035, left: 0.25, duration: 0.25 };
              }
              else if(ev.kind==='harpoon') emitHarpoonMuzzle(d);
              else if(ev.kind==='blast') {
                emitMineBubbleCloud(p);
                // 3.3m 内满强度，3.3 → 9.0m 线性衰减，之外不震。
                const dist = Math.hypot(p[0]-frameCamPos[0], p[1]-frameCamPos[1], p[2]-frameCamPos[2]);
                if (dist <= 9.0) shakeCamera(dist <= 3.3 ? 1 : 1 - (dist - 3.3) / (9.0 - 3.3), 0.40);
              }
              else if(ev.kind==='break') { emitShieldBreak(p); shakeCamera(0.45, 0.22); }
              else if(ev.kind==='heal') emitHealComplete(p);
              else if(ev.kind==='hit'){
                // 打击顿挫：血花、火花与微震等到解冻瞬间才放出。
                if((ev.stop??0)>0) deferred.push({ev,at:ev.at+ev.stop!});
                else releaseHit(ev);
              }
              else arena?.event(ev);
            }
          }
          const deferred:{ev:LabEvent;at:number}[]=[];
          function releaseDeferred(s:CombatSandbox){
            for(let i=deferred.length-1;i>=0;i--) if(s.time>=deferred[i].at-1e-6){releaseHit(deferred[i].ev);deferred.splice(i,1);}
          }
          const THAW_SHAKE:Partial<Record<string,number>>={crowbar:0.12,lance:0.18,dash:0.2};
          function releaseHit(ev:LabEvent){
            const p=ev.pos,d=ev.dir;
            // 每个目标的特效由命中时的武器与护盾状态决定。
            const src = ev.source;
            const thaw = src ? THAW_SHAKE[src] : undefined;
            if (thaw) shakeCamera((ev.heavy ? thaw * 1.7 : thaw) * (ev.shielded ? 0.6 : 1), 0.12);
            if (src === 'shotgun') {
              emitShotgunHitSplash(p,d);
              if (!ev.shielded) {
                const A = ARSENAL.shotgun;
                const dist = Math.hypot(p[0]-frameCamPos[0], p[1]-frameCamPos[1], p[2]-frameCamPos[2]);
                const k = dist <= A.fullRange ? 1 : Math.max(0, 1 - (dist - A.fullRange) / (A.range - A.fullRange));
                emitImpactBurst(surfacePoint(frameCamPos, p, d), d, k);
              }
            }
            else if (src === 'saw') emitSawHitSparks(frameCamPos,p,d,!ev.shielded);
            else if (src !== 'mine' && src !== 'harpoon') emitMeleeHit(frameCamPos,p,d,!ev.shielded);
            // 实怪钟壳挡格：跳弹火花 + 随击破进度增多的锈屑（木桩靶不带 poise，不受影响）。
            if (ev.shielded && ev.poise !== undefined && arena) emitShellDeflect(surfacePoint(frameCamPos,p,d),d,ev.poise);
            if (ev.kill) shakeCamera(0.32, 0.18);
            if (!ev.shielded) {
              const at: Vec = src === 'mine' ? add(p, d, -0.34) : surfacePoint(frameCamPos, p, d);
              emitBlood(at, d, src === 'saw');
            }
          }
          let arena: Awaited<ReturnType<typeof createArenaRenderer<Mesh,Mat>>> | undefined;
          if('arena' in sandbox) arena=await createArenaRenderer<Mesh,Mat>({
            world, vox, hurt, box, sparkMat:sparksMat, flash:{shell:flashShell},
            loadMesh:async key=>keep((await registry.load(assetGuid(PACKAGE_IDS.models,key),'mesh')).unwrap()),
            loadMaterial:mat,
            entity:(name,m,mats,pos,parent)=>entity(name,m,mats,pos,parent), transform, remove,
            setMaterials:(e,mats)=>world.set(e,MeshRenderer,{materials:mats}).unwrap(),
            spawnParticle:(p,v,o)=>spawnParticle(p,v,o), spawnSpark:(p,v,o)=>spawnSpark(p,v,o),
            shakeCamera:(a,d)=>shakeCamera(a,d), playerYaw:()=>player.yaw, camPos:()=>frameCamPos,
          });
          if(disposed||current()!==sandbox){arena?.dispose();close();return;}
          if (warmup) {
            warmup.points('weapon-water', droplets);
            warmup.points('weapon-sparks', sparksMat);
            for (const [i, material] of [waveDeep, ...mistMats].entries()) warmup.mesh(`dash-mine-water-${i}`, box, [material]);
            for (const [i, material] of shardMats.entries()) warmup.mesh(`weapon-shard-${i}`, box, [material]);
            warmup.mesh('mine-flight', meshes.get(LAB_MODELS[5].key)!, vox);
            warmup.mesh('harpoon-flight', meshes.get(SPEAR_MESH)!, vox);
            for (const model of LAB_MODELS) {
              warmup.mesh(model.key, meshes.get(model.key)!, held);
              if (model.emptyKey) warmup.mesh(model.emptyKey, meshes.get(model.emptyKey)!, held);
              for (const part of model.parts) {
                const material = part.role === 'blade' ? blade : part.role === 'tip' ? tip : part.role === 'serum' ? serum : null;
                warmup.mesh(part.key, meshes.get(part.key)!, material ? format(material) : held);
              }
            }
            for (const key of [HAND_MESH, UTILITY_POUCH_MESH, SHELL_PACK_MESH]) warmup.mesh(key, meshes.get(key)!, held);
            if (dummy && armour) {
              warmup.mesh('tutorial-hit', dummy, format(hurt));
              warmup.mesh('tutorial-armour', armour, vox);
              warmup.mesh('tutorial-hp', box, [hurt]);
            }
          }
          active={sandbox,dispose(){arena?.dispose();close();},draw(s,dt){
            frameCamPos = s.position;
            frameCamQuat = facingQuat(player.yaw, player.pitch);
            frameForward = rotateVec(frameCamQuat, [0, 0, -1]);
            syncEventModes(s);
            displayHand(s,dt);
            displayEvents(s);
            releaseDeferred(s);
            stepContinuousVfx(s,dt);
            if (!dive || isTutorialCombat(player, s)) displayTargets(s);
            arena?.draw(s as ArenaSandbox,dt);
            displayProjectiles(s,dt);
            stepParticles(dt);
            stepShards(dt);
            stepMist(dt);
          }};
        }catch(error){close();failure=error;}finally{loading=undefined;}
      }
      const name='salvage-weapon-render';
      world.addSystem(Update,{name,after:[FixedUpdate,'salvage-input'],before:[PROPAGATE_TRANSFORMS_SYSTEM],queries:[],fn(){
        if(failure)throw failure;
        const sandbox = current();
        if (active && active.sandbox !== sandbox) { active.dispose(); active = undefined; }
        if (!sandbox) return;
        if(active)active.draw(sandbox,world.getResource(Time).delta);
        else if(!loading)loading=enter(sandbox);
      }}).unwrap();
      yield async ()=>{
        disposed=true;
        world.removeSystem(Update,name).unwrap();
        active?.dispose();
        await loading;
      };
    });
  },
};
