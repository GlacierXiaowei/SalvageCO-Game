import { describe, expect, it } from 'vitest';
import { HEADLAMP } from '../../data/config.ts';
import {
  BUBBLES, SNOW, boxFade, bubbleAlpha, bubbleCluster, bubbleInterval, bubblePosition, bubbleRange, cameraBasis,
  createBubbleEmitter, createSnow, crosshairFade, lampLit, nearFade, snowAlpha, snowOffset, stepBubbleEmitter, wrapDelta,
  type BubblePose,
} from '../underwater-vfx.ts';

const sequence = (values: number[]) => { let i = 0; return () => values[i++ % values.length]; };
const lcg = (seed: number) => () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 0x100000000;

describe('海雪回环盒', () => {
  const motes = createSnow(lcg(7));
  it('数量落在 140–180 之间', () => {
    expect(motes.length).toBeGreaterThanOrEqual(140);
    expect(motes.length).toBeLessThanOrEqual(180);
  });
  it('wrapDelta 把差值折回半盒内', () => {
    expect(wrapDelta(0, 11)).toBe(0);
    expect(wrapDelta(6, 11)).toBeCloseTo(-5, 6);
    expect(wrapDelta(-17, 11)).toBeCloseTo(5, 6);
    expect(wrapDelta(27, 11)).toBeCloseTo(5, 6);
  });
  it('无论相机跑多远，粒子始终在以相机为中心的盒内', () => {
    const out: [number, number, number] = [0, 0, 0];
    for (const eye of [[0, 0, 0], [123.4, -23.2, -87.9], [-500, 40, 311]] as const) {
      for (const time of [0, 3.7, 90]) {
        for (const mote of motes) {
          snowOffset(mote, time, eye, out);
          for (let axis = 0; axis < 3; axis++) {
            expect(Math.abs(out[axis])).toBeLessThanOrEqual(SNOW.box[axis] / 2 + SNOW.bob[1] + 1e-6);
          }
        }
      }
    }
  });
  it('相机移动后粒子在相机局部反向流过（世界静止感）', () => {
    const a: [number, number, number] = [0, 0, 0], b: [number, number, number] = [0, 0, 0];
    const mote = motes[0];
    snowOffset(mote, 0, [0, 0, 0], a);
    snowOffset(mote, 0, [1, 0, 0], b);
    expect(wrapDelta(a[0] - b[0], SNOW.box[0])).toBeCloseTo(1, 6);
  });
  it('盒边缘淡到 0、中心为 1', () => {
    expect(boxFade([0, 0, 0])).toBe(1);
    expect(boxFade([SNOW.box[0] / 2, 0, 0])).toBe(0);
    expect(boxFade([0, 0, -SNOW.box[2] / 2])).toBe(0);
  });
});

describe('近眼排除与准星', () => {
  it('0.8m 内完全排除，之后平滑淡入', () => {
    expect(nearFade(0.3)).toBe(0);
    expect(nearFade(SNOW.exclude)).toBe(0);
    expect(nearFade(1.2)).toBeGreaterThan(0);
    expect(nearFade(1.2)).toBeLessThan(1);
    expect(nearFade(SNOW.fadeEnd)).toBe(1);
    expect(nearFade(6)).toBe(1);
  });
  it('准星正前方近处的粒子被清掉，远处与偏离视线的粒子不受影响', () => {
    expect(crosshairFade(1, 2)).toBe(0);
    expect(crosshairFade(Math.cos(0.02), 2)).toBe(0);
    expect(crosshairFade(Math.cos(0.3), 2)).toBe(1);
    expect(crosshairFade(1, 6)).toBe(1);
  });
});

describe('头灯与夜视仪亮度', () => {
  it('灯锥内增亮、锥外保持暗区极淡', () => {
    const inner = Math.cos(HEADLAMP.innerConeDeg * Math.PI / 180 * 0.5), outer = Math.cos(HEADLAMP.outerConeDeg * Math.PI / 180 * 1.5);
    expect(lampLit(inner)).toBe(1);
    expect(lampLit(outer)).toBe(0);
    const lit = snowAlpha({ lit: lampLit(inner), nightVision: false }), dark = snowAlpha({ lit: lampLit(outer), nightVision: false });
    expect(lit).toBeGreaterThan(dark * 2);
    expect(dark).toBeCloseTo(SNOW.darkAlpha, 6);
    expect(lit).toBeLessThanOrEqual(SNOW.litAlpha + 1e-9);
  });
  it('夜视仪下与灯无关，整体柔和', () => {
    expect(snowAlpha({ lit: 1, nightVision: true })).toBe(snowAlpha({ lit: 0, nightVision: true }));
    expect(snowAlpha({ lit: 0, nightVision: true })).toBeLessThan(SNOW.litAlpha);
  });
});

describe('气泡节奏与世界空间模拟', () => {
  const rand = lcg(11);
  const originPose: BubblePose = { eye: [0, 0, 0], yaw: 0, pitch: 0 };
  const dot = (a: readonly [number, number, number], b: readonly [number, number, number]) =>
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

  it('平静时每 3–4 秒一簇，冲刺与低氧更快、叠加最快', () => {
    expect(bubbleRange({ sprinting: false, lowOxygen: false })).toEqual([3, 4]);
    const calm = bubbleRange({ sprinting: false, lowOxygen: false });
    const sprint = bubbleRange({ sprinting: true, lowOxygen: false });
    const low = bubbleRange({ sprinting: false, lowOxygen: true });
    const both = bubbleRange({ sprinting: true, lowOxygen: true });
    for (const faster of [sprint, low, both]) expect(faster[1]).toBeLessThan(calm[1]);
    expect(sprint[1]).toBeLessThanOrEqual(low[1]);
    expect(both[1]).toBeLessThanOrEqual(sprint[1]);
    for (let i = 0; i < 50; i++) {
      const interval = bubbleInterval({ sprinting: false, lowOxygen: false }, rand);
      expect(interval).toBeGreaterThanOrEqual(3);
      expect(interval).toBeLessThanOrEqual(4);
    }
  });
  it('每簇 3–5 颗，按生成瞬间相机基在世界空间面罩左下 / 右下边缘生成并避开准星', () => {
    const poses: BubblePose[] = [
      originPose,
      { eye: [-22.8, -23.2, -25.8], yaw: 1.15, pitch: -0.35 },
      { eye: [14.5, -18.0, 9.2], yaw: -2.4, pitch: 0.45 },
    ];
    for (const pose of poses) {
      const { forward, right, up } = cameraBasis(pose.yaw, pose.pitch);
      expect(Math.hypot(...forward)).toBeCloseTo(1, 6);
      expect(Math.hypot(...right)).toBeCloseTo(1, 6);
      expect(Math.hypot(...up)).toBeCloseTo(1, 6);
      expect(dot(forward, right)).toBeCloseTo(0, 6);
      expect(dot(forward, up)).toBeCloseTo(0, 6);
      expect(dot(right, up)).toBeCloseTo(0, 6);

      for (const side of [-1, 1] as const) {
        for (let n = 0; n < 15; n++) {
          const cluster = bubbleCluster(side, pose, rand);
          expect(cluster.length).toBeGreaterThanOrEqual(3);
          expect(cluster.length).toBeLessThanOrEqual(5);
          for (const bubble of cluster) {
            const rel = [bubble.x - pose.eye[0], bubble.y - pose.eye[1], bubble.z - pose.eye[2]] as const;
            const fwd = dot(rel, forward);
            const lat = dot(rel, right);
            const vert = dot(rel, up);
            expect(fwd).toBeGreaterThanOrEqual(BUBBLES.forward[0] - 1e-6);
            expect(fwd).toBeLessThanOrEqual(BUBBLES.forward[1] + 1e-6);
            expect(Math.sign(lat)).toBe(side);
            expect(Math.abs(lat)).toBeGreaterThanOrEqual(BUBBLES.side[0] - 1e-6);
            expect(Math.abs(lat)).toBeLessThanOrEqual(BUBBLES.side[1] + 1e-6);
            expect(vert).toBeGreaterThanOrEqual(BUBBLES.up[0] - 1e-6);
            expect(vert).toBeLessThanOrEqual(BUBBLES.up[1] + 1e-6);
          }
        }
      }
    }
  });
  it('生成后在 3D 世界空间沿世界 +Y 上浮，完全脱离后续相机转身与游动', () => {
    const spawnPose: BubblePose = { eye: [10, -20, 5], yaw: 0, pitch: -0.4 };
    const [bubble] = bubbleCluster(1, spawnPose, sequence([0.5]));
    const p0 = bubblePosition(bubble, 0);
    const p1 = bubblePosition(bubble, 1.0);
    // 无论相机之后如何转身 180° 或游远，已生成气泡仍在自身世界坐标上浮
    expect(p1[1] - p0[1]).toBeCloseTo(bubble.vy, 6);
    expect(p1[1]).toBeGreaterThan(p0[1]);
    // 水平位移仅由生成时的外飘速度与柔和摇摆决定，不跳变到新相机位置
    const horizDist = Math.hypot(p1[0] - p0[0], p1[2] - p0[2]);
    expect(horizDist).toBeLessThan(BUBBLES.outward[1] * 1.0 + BUBBLES.sway * 3);
    // 相机游远 20m 后，气泡相对新相机的偏移自然落在身后
    const movedEye = [10, -20, -15] as const;
    expect(p1[2] - movedEye[2]).toBeGreaterThan(19);
  });
  it('气泡淡入淡出且峰值克制', () => {
    expect(bubbleAlpha(0, 2)).toBe(0);
    expect(bubbleAlpha(2, 2)).toBe(0);
    expect(bubbleAlpha(0.6, 2)).toBeCloseTo(BUBBLES.alpha, 6);
    expect(BUBBLES.alpha).toBeLessThanOrEqual(0.6);
  });
  it('发射器按间隔出簇并左右交替，到点前返回 null', () => {
    const emitter = createBubbleEmitter(sequence([0.5]));
    const calm = { sprinting: false, lowOxygen: false };
    expect(emitter.timer).toBeCloseTo(3.5, 6);
    const first = emitter.side;
    expect(stepBubbleEmitter(emitter, 3.4, calm, originPose, sequence([0.5]))).toBeNull();
    expect(stepBubbleEmitter(emitter, 0.2, calm, originPose, sequence([0.5]))?.length).toBe(4);
    expect(emitter.side).toBe(-first);
    expect(emitter.timer).toBeCloseTo(3.5, 6);
  });
  it('冲刺或低氧（低于 warningSeconds）时把剩余等待压短，更快出簇', () => {
    const calm = { sprinting: false, lowOxygen: false };
    const emitterSprint = createBubbleEmitter(() => 0.99);
    expect(emitterSprint.timer).toBeGreaterThan(3.9);
    expect(stepBubbleEmitter(emitterSprint, 0, { sprinting: true, lowOxygen: false }, originPose, () => 0.5)).toBeNull();
    expect(emitterSprint.timer).toBeLessThanOrEqual(BUBBLES.sprint[1]);
    const emitterLow = createBubbleEmitter(() => 0.99);
    stepBubbleEmitter(emitterLow, 0, { sprinting: false, lowOxygen: true }, originPose, () => 0.5);
    expect(emitterLow.timer).toBeLessThanOrEqual(BUBBLES.lowOxygen[1]);
    const slow = createBubbleEmitter(() => 0.99);
    stepBubbleEmitter(slow, 0, calm, originPose, () => 0.5);
    expect(slow.timer).toBeGreaterThan(BUBBLES.lowOxygen[1]);
  });
  it('一分钟内：平静约 17 簇以内，冲刺明显更多但仍克制', () => {
    const count = (mood: { sprinting: boolean; lowOxygen: boolean }) => {
      const emitter = createBubbleEmitter(lcg(3)), source = lcg(5);
      let clusters = 0;
      for (let t = 0; t < 60; t += 0.05) if (stepBubbleEmitter(emitter, 0.05, mood, originPose, source)) clusters++;
      return clusters;
    };
    const calm = count({ sprinting: false, lowOxygen: false });
    const sprint = count({ sprinting: true, lowOxygen: false });
    expect(calm).toBeGreaterThanOrEqual(14);
    expect(calm).toBeLessThanOrEqual(20);
    expect(sprint).toBeGreaterThan(calm);
    expect(sprint).toBeLessThanOrEqual(36);
  });
});
