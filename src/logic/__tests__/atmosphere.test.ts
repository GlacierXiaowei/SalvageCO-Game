import { describe, expect, it } from 'vitest';
import { ATMOSPHERE, CAMERA_OUTPUT, CULLING, HEADLAMP, NIGHT_VISION, RENDER } from '../../data/config.ts';
import { BOARDING, SHIP_SHELLS, SUB_DIVE } from '../../data/room-modules.ts';
import { airAt, facingQuat, forwardOf, headlampFillScale, headlampScale, headlampTargetScale, isInsideShip, stepSmooth } from '../atmosphere.ts';

describe('underwater atmosphere', () => {
  it('classifies enclosed ship decks as interior and submarine/seabed/open deck as exterior', () => {
    expect(isInsideShip(SUB_DIVE.spawn)).toBe(false);
    expect(isInsideShip(BOARDING)).toBe(false);
    expect(isInsideShip([-10, SHIP_SHELLS.L0.floor + 1.5, 0])).toBe(false);
    expect(isInsideShip([0, SHIP_SHELLS.B2.floor - 0.5, -20])).toBe(false);
    expect(isInsideShip([0, SHIP_SHELLS.B2.floor + 1.5, -15])).toBe(false);
    expect(isInsideShip([24, SHIP_SHELLS['L+1'].floor + 1.5, 7.5])).toBe(false);
    expect(isInsideShip([40, SHIP_SHELLS['L+2'].floor + 1.5, 0])).toBe(false);

    expect(isInsideShip([0, SHIP_SHELLS.B2.floor + 1.5, 0])).toBe(true);
    expect(isInsideShip([0, SHIP_SHELLS.B1.floor + 1.5, 0])).toBe(true);
    expect(isInsideShip([24, SHIP_SHELLS.L0.floor + 1.5, 0])).toBe(true);
    expect(isInsideShip([-42, SHIP_SHELLS.L0.floor + 1.5, -6])).toBe(true);
    expect(isInsideShip([24, SHIP_SHELLS['L+1'].floor + 1.5, 0])).toBe(true);
    expect(isInsideShip([20, SHIP_SHELLS['L+2'].floor + 1.5, 0])).toBe(true);
  });

  it('darkens the interior baseline by 15% and brightens exterior by 10% with tightened 6/12m fog', () => {
    const inside = airAt('dive', 0);
    const mid = airAt('dive', 0.5);
    const outside = airAt('dive', 1);

    expect(inside.fogNear).toBe(6);
    expect(inside.fogFar).toBe(12);
    expect(inside.far).toBe(12 + CULLING.farMargin);
    expect(outside.fogNear).toBe(6);
    expect(outside.fogFar).toBe(12);
    expect(outside.far).toBe(16);

    // 较原最深基准（0.125 / 0.068 / [0.008, 0.061, 0.083]）压黑 15%。
    expect(inside.sun).toBeCloseTo(0.125 * 0.85, 5);
    expect(inside.sky).toBeCloseTo(0.068 * 0.85, 5);
    expect(inside.color[0]).toBeCloseTo(0.008 * 0.85, 5);
    expect(inside.color[1]).toBeCloseTo(0.061 * 0.85, 5);
    expect(inside.color[2]).toBeCloseTo(0.083 * 0.85, 5);

    // 船外较船内亮 10%，且仍低于原最深基准（0.935 倍）。
    expect(outside.sun / inside.sun).toBeCloseTo(1.1, 5);
    expect(outside.sky / inside.sky).toBeCloseTo(1.1, 5);
    for (const axis of [0, 1, 2]) {
      expect(outside.color[axis] / inside.color[axis]).toBeCloseTo(1.1, 5);
    }
    expect(outside.sun).toBeLessThan(0.125);
    expect(outside.sky).toBeLessThan(0.068);

    // 过渡中值落在船内与船外之间。
    expect(mid.sun).toBeCloseTo((inside.sun + outside.sun) / 2, 5);
    expect(mid.sky).toBeCloseTo((inside.sky + outside.sky) / 2, 5);
    expect(airAt('dive', -2)).toEqual(inside);
    expect(airAt('dive', 3)).toEqual(outside);
  });

  it('lights the diver underwater and keeps the lamp off in the hub', () => {
    expect(airAt('dive', 0).lamp).toBe(HEADLAMP.intensity);
    expect(airAt('dive', 1).lamp).toBe(HEADLAMP.intensity);
    expect(airAt('result', 0).lamp).toBe(HEADLAMP.intensity);
    const hub = airAt('base', 0);
    expect(hub.lamp).toBe(0);
    expect(hub).toMatchObject({ sun: ATMOSPHERE.hub.sun, sky: ATMOSPHERE.hub.sky, fogFar: ATMOSPHERE.hub.fogFar });
    expect(airAt('base', 1)).toEqual(hub);
  });

  it('uses 14/26m fog and full-color unshadowed lighting when night vision is enabled underwater', () => {
    const inside = airAt('dive', 0);
    const nv = airAt('dive', 0, true);
    expect(nv.fogNear).toBe(14);
    expect(nv.fogFar).toBe(26);
    expect(nv.far).toBe(26 + CULLING.farMargin);
    expect(nv.far).toBe(30);
    expect(nv.fogNear).toBe(NIGHT_VISION.fogNear);
    expect(nv.fogFar).toBe(NIGHT_VISION.fogFar);
    expect(nv.exposure).toBeGreaterThanOrEqual(CAMERA_OUTPUT.exposure);
    expect(nv.sunColor).toEqual([1, 1, 1]);
    expect(nv.sun).toBeGreaterThan(inside.sun * 4);
    expect(nv.sky).toBeGreaterThan(inside.sky * 4);
    expect(nv.lamp).toBe(0);
    expect(nv.castShadow).toBe(false);
    // 基地大厅不受夜视仪影响。
    expect(airAt('base', 0, true)).toEqual(airAt('base', 0, false));
  });
});

describe('facing and headlamp', () => {
  /** 用四元数旋转向量 v：v' = q v q⁻¹。 */
  const rotate = (q: readonly number[], v: readonly number[]) => {
    const [x, y, z, w] = q, [vx, vy, vz] = v;
    const tx = 2 * (y * vz - z * vy), ty = 2 * (z * vx - x * vz), tz = 2 * (x * vy - y * vx);
    return [vx + w * tx + (y * tz - z * ty), vy + w * ty + (z * tx - x * tz), vz + w * tz + (x * ty - y * tx)];
  };
  it('turns a model whose front is -Z to look along the same direction the camera and crosshair use', () => {
    for (const [yaw, pitch] of [[0, 0], [0.7, 0], [-2.1, 0.4], [1.3, -1.1], [Math.PI, 0.2]]) {
      const q = facingQuat(yaw, pitch);
      expect(Math.hypot(...q)).toBeCloseTo(1);
      const front = rotate(q, [0, 0, -1]), expected = forwardOf(yaw, pitch);
      for (const axis of [0, 1, 2]) expect(front[axis]).toBeCloseTo(expected[axis]);
      // 不带侧倾：模型的右手边始终水平。
      expect(rotate(q, [1, 0, 0])[1]).toBeCloseTo(0);
    }
  });
  it('smoothly dims headlamp and body fill near walls and keeps fill range within 4-5m', () => {
    expect(HEADLAMP.intensity).toBe(175);
    expect(HEADLAMP.range).toBe(16);
    expect(HEADLAMP.fill.intensity).toBe(8);
    expect(HEADLAMP.minScale).toBe(0.38);
    expect(HEADLAMP.fill.minScale).toBe(0.28);
    expect(HEADLAMP.surfaceDim).toEqual({ held: 0.6, item: 0.8 });
    expect(HEADLAMP.fill.range).toBeGreaterThanOrEqual(4);
    expect(HEADLAMP.fill.range).toBeLessThanOrEqual(5);
    expect(HEADLAMP.farDist).toBe(2.4);
    expect(headlampScale(0)).toBeCloseTo(0.38);
    expect(headlampScale(0.8)).toBeCloseTo(HEADLAMP.minScale);
    expect(headlampScale(HEADLAMP.farDist)).toBeCloseTo(1);
    expect(headlampScale(2.5)).toBeCloseTo(1);
    const mid = headlampScale((HEADLAMP.nearDist + HEADLAMP.farDist) / 2);
    expect(mid).toBeGreaterThan(HEADLAMP.minScale);
    expect(mid).toBeLessThan(1);
    expect(headlampFillScale(HEADLAMP.minScale)).toBeCloseTo(0.28);
    expect(headlampFillScale(1)).toBeCloseTo(1);
    const dimmed = stepSmooth(1, HEADLAMP.minScale, 0.05);
    const brightened = stepSmooth(HEADLAMP.minScale, 1, 0.05);
    expect(1 - dimmed).toBeGreaterThan(brightened - HEADLAMP.minScale);

    // 检视期间无视开阔距离将头灯压到贴墙最暗档，结束后按障碍距离恢复。
    expect(headlampTargetScale(10, true)).toBe(HEADLAMP.minScale);
    expect(headlampFillScale(headlampTargetScale(10, true))).toBeCloseTo(HEADLAMP.fill.minScale);
    expect(headlampTargetScale(10, false)).toBeCloseTo(1);
    const duringInspect = stepSmooth(1, headlampTargetScale(10, true), 0.5);
    expect(duringInspect).toBeLessThan(0.5);
    const afterInspect = stepSmooth(duringInspect, headlampTargetScale(10, false), 1.0);
    expect(afterInspect).toBeGreaterThan(duringInspect);
  });
  it('keeps single-source render defaults aligned with current visuals', () => {
    expect(RENDER.antialias).toBe('fxaa');
    expect(RENDER.ssr).toBe(false);
    expect(RENDER.ao).toEqual({
      algorithm: 'gtao', quality: 'high',
      radius: 0.25, intensity: 0.35, resolutionScale: 0.5, directLightingStrength: 0.15,
    });
    expect(RENDER.sunShadow).toEqual({
      castShadow: true, mapSize: 512, cascadeCount: 2, shadowDistance: 36, normalBias: 0.06,
    });
    expect(CAMERA_OUTPUT).toEqual({ tonemap: 'neutral', exposure: 1.0, bloom: false, bloomIntensity: 0 });
    expect(airAt('dive', 0).castShadow).toBe(RENDER.sunShadow.castShadow);
  });
});
