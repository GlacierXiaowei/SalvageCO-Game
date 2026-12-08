import { HEADLAMP } from '../data/config.ts';

/** 水下第一人称介质粒子的纯数学：海雪回环盒、近眼淡出、头灯增亮，以及克制的呼吸 / 冲刺气泡节奏。不 import 引擎。 */
type Rand = () => number;
export type Vec3 = readonly [number, number, number];

export const SNOW = {
  count: 160, box: [11, 8, 11] as Vec3,
  /** 眼前 exclude 米内不画，之后在 fadeEnd 米处淡入到全亮。 */
  exclude: 0.8, fadeEnd: 1.8,
  /** 准星锥：夹角小于 coneInner 弧度、距离不到 coneRange 米的粒子淡出，保证画面中心干净。 */
  coneInner: 0.045, coneOuter: 0.105, coneRange: [3, 4.5] as readonly [number, number],
  size: [0.016, 0.034] as readonly [number, number],
  drift: 0.07, bob: [0.03, 0.08] as readonly [number, number],
  /** 暗区 / 头灯锥内 / 夜视仪下的透明度。 */
  darkAlpha: 0.08, litAlpha: 0.30, nightAlpha: 0.14,
  tones: [[0.55, 0.86, 0.96], [0.78, 0.96, 1.0], [0.42, 0.78, 0.92]] as readonly Vec3[],
} as const;

export const BUBBLES = {
  /** 平静 / 冲刺 / 低氧 / 冲刺且低氧 的发射间隔（秒，[最小, 最大]）。 */
  calm: [3.0, 4.0], sprint: [1.8, 2.4], lowOxygen: [2.4, 3.1], both: [1.5, 2.0],
  cluster: [3, 5] as readonly [number, number],
  /** 相机局部坐标：只从左下 / 右下边缘出，离画面中线至少 minX 米，避开准星。 */
  minX: 0.58, maxX: 0.9, y: [-0.55, -0.32] as readonly [number, number], z: [-1.0, -0.8] as readonly [number, number],
  rise: [0.14, 0.24] as readonly [number, number], outward: [0.02, 0.06] as readonly [number, number],
  sway: 0.012, life: [1.8, 2.6] as readonly [number, number], size: [0.012, 0.024] as readonly [number, number],
  alpha: 0.5, capacity: 24, color: [0.78, 0.96, 1.0] as Vec3,
} as const;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const between = (rand: Rand, [low, high]: readonly [number, number]) => low + rand() * (high - low);
export const smoothstep = (edge0: number, edge1: number, v: number) => {
  const t = clamp01((v - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
};
/** 把差值折回 [-size/2, size/2]：粒子永远落在以相机为中心的盒子里。 */
export const wrapDelta = (delta: number, size: number) => delta - size * Math.round(delta / size);

export interface Mote {
  base: Vec3; velocity: Vec3; phase: number; freq: number; amp: number; size: number; tone: Vec3;
}
export function createSnow(rand: Rand, count: number = SNOW.count): Mote[] {
  return Array.from({ length: count }, () => {
    const angle = rand() * Math.PI * 2;
    return {
      base: [rand() * SNOW.box[0], rand() * SNOW.box[1], rand() * SNOW.box[2]] as Vec3,
      velocity: [Math.cos(angle) * SNOW.drift * rand(), (rand() - 0.62) * SNOW.drift * 0.8, Math.sin(angle) * SNOW.drift * rand()] as Vec3,
      phase: rand() * Math.PI * 2, freq: 0.4 + rand() * 0.6, amp: between(rand, SNOW.bob),
      size: between(rand, SNOW.size), tone: SNOW.tones[Math.floor(rand() * SNOW.tones.length)],
    };
  });
}

/** 海雪相对眼睛的偏移：世界里缓慢漂移 + 轻微起伏，相机游动时粒子自然从身边流过。 */
export function snowOffset(mote: Mote, time: number, eye: Vec3, out: [number, number, number]) {
  const bob = Math.sin(time * mote.freq + mote.phase) * mote.amp;
  for (let axis = 0; axis < 3; axis++) {
    const raw = mote.base[axis] + mote.velocity[axis] * time - eye[axis];
    out[axis] = wrapDelta(raw, SNOW.box[axis]) + (axis === 1 ? bob : 0);
  }
  return out;
}

/** 盒子边缘淡出：粒子回环瞬间必然落在盒边，先在外 25% 淡到 0，避免看见跳变。 */
export const boxFade = (offset: Vec3) => {
  let fade = 1;
  for (let axis = 0; axis < 3; axis++) {
    const half = SNOW.box[axis] / 2;
    fade *= 1 - smoothstep(half * 0.75, half, Math.abs(offset[axis]));
  }
  return fade;
};
/** 近眼排除：eye 米内为 0，到 fadeEnd 米平滑回到 1。 */
export const nearFade = (distance: number) => smoothstep(SNOW.exclude, SNOW.fadeEnd, distance);
/** 准星锥淡出：cosAngle 为粒子方向与视线夹角的余弦；近处锥内为 0，远处不受影响。 */
export function crosshairFade(cosAngle: number, distance: number) {
  const angle = Math.acos(Math.min(1, Math.max(-1, cosAngle)));
  const inCone = smoothstep(SNOW.coneInner, SNOW.coneOuter, angle);
  return inCone + (1 - inCone) * smoothstep(SNOW.coneRange[0], SNOW.coneRange[1], distance);
}
/** 头灯锥内亮度：cosAxis 为粒子方向与灯轴夹角余弦，内锥为 1、外锥外为 0。 */
export const lampLit = (cosAxis: number) =>
  smoothstep(Math.cos(HEADLAMP.outerConeDeg * Math.PI / 180), Math.cos(HEADLAMP.innerConeDeg * Math.PI / 180), cosAxis);

export interface SnowLook { lit: number; nightVision: boolean }
/** 夜视仪下整体柔和平铺；否则暗区极淡、头灯锥内轻微提亮。 */
export const snowAlpha = ({ lit, nightVision }: SnowLook) =>
  nightVision ? SNOW.nightAlpha : SNOW.darkAlpha + (SNOW.litAlpha - SNOW.darkAlpha) * lit;

export interface BreathMood { sprinting: boolean; lowOxygen: boolean }
export const bubbleRange = ({ sprinting, lowOxygen }: BreathMood) =>
  sprinting && lowOxygen ? BUBBLES.both : sprinting ? BUBBLES.sprint : lowOxygen ? BUBBLES.lowOxygen : BUBBLES.calm;
export const bubbleInterval = (mood: BreathMood, rand: Rand) => between(rand, bubbleRange(mood));

export interface Bubble { x: number; y: number; z: number; vx: number; vy: number; life: number; size: number; phase: number }
/** 一簇 3–5 颗小气泡，从 side（-1 左 / +1 右）下角边缘冒出。 */
export function bubbleCluster(side: -1 | 1, rand: Rand): Bubble[] {
  const count = BUBBLES.cluster[0] + Math.floor(rand() * (BUBBLES.cluster[1] - BUBBLES.cluster[0] + 1));
  return Array.from({ length: count }, () => ({
    x: side * between(rand, [BUBBLES.minX, BUBBLES.maxX]), y: between(rand, BUBBLES.y), z: between(rand, BUBBLES.z),
    vx: side * between(rand, BUBBLES.outward), vy: between(rand, BUBBLES.rise),
    life: between(rand, BUBBLES.life), size: between(rand, BUBBLES.size), phase: rand() * Math.PI * 2,
  }));
}
/** 气泡在相机局部空间的位置（上浮、外飘、轻摆，摆幅小于 minX 余量，始终不越过准星一侧）。 */
export const bubblePosition = (b: Bubble, age: number): Vec3 =>
  [b.x + b.vx * age + Math.sin(age * 5 + b.phase) * BUBBLES.sway * Math.sign(b.x), b.y + b.vy * age, b.z];
/** 淡入 0.15s、后 45% 生命淡出，峰值透明度克制。 */
export const bubbleAlpha = (age: number, life: number) =>
  BUBBLES.alpha * smoothstep(0, 0.15, age) * (1 - smoothstep(life * 0.55, life, age));

export interface BubbleEmitter { timer: number; side: -1 | 1 }
export const createBubbleEmitter = (rand: Rand): BubbleEmitter =>
  ({ timer: bubbleInterval({ sprinting: false, lowOxygen: false }, rand), side: rand() < 0.5 ? -1 : 1 });
/** 推进发射计时；到点返回一簇新气泡并交替左右。心情变快时把剩余等待压到新区间上限内。 */
export function stepBubbleEmitter(emitter: BubbleEmitter, dt: number, mood: BreathMood, rand: Rand): Bubble[] | null {
  emitter.timer = Math.min(emitter.timer - dt, bubbleRange(mood)[1]);
  if (emitter.timer > 0) return null;
  const cluster = bubbleCluster(emitter.side, rand);
  emitter.side = emitter.side === 1 ? -1 : 1;
  emitter.timer = bubbleInterval(mood, rand);
  return cluster;
}
