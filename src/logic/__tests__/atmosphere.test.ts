import { describe, expect, it } from 'vitest';
import { ATMOSPHERE, CAMERA_OUTPUT, DARKNESS, HEADLAMP, RENDER, TUNING } from '../../data/config.ts';
import { SHIP } from '../../data/ship.ts';
import { airAt, darkness, facingQuat, forwardOf, headlampScale, stepSmooth } from '../atmosphere.ts';

describe('darkness', () => {
  it('fades linearly from the dive entry to the wreck deck', () => {
    const entry = TUNING.spawn[1];
    expect(darkness(entry + 2)).toBe(0);
    expect(darkness(entry)).toBe(0);
    expect(darkness((entry + SHIP.deck) / 2)).toBeCloseTo(0.5);
    expect(darkness(entry - 0.05)).toBeGreaterThan(0);
    expect(darkness(SHIP.deck + 0.05)).toBeLessThan(1);
    expect(darkness(SHIP.deck)).toBe(1);
    expect(darkness(SHIP.bottom)).toBe(1);
    let last = 0;
    for (let y = 2; y >= SHIP.bottom; y -= 0.5) {
      const k = darkness(y);
      expect(k).toBeGreaterThanOrEqual(last);
      last = k;
    }
  });
  it('leaves a dim ambient floor below the wreck and keeps nearby details clear', () => {
    const top = airAt('dive', TUNING.spawn[1]), deep = airAt('dive', SHIP.bottom);
    expect(deep).toEqual(airAt('dive', SHIP.deck));
    expect(top).toMatchObject({ sun: ATMOSPHERE.dive.sun, sky: ATMOSPHERE.dive.sky,
      fogNear: ATMOSPHERE.dive.fogNear, fogFar: ATMOSPHERE.dive.fogFar });
    expect(deep.sun).toBeCloseTo(ATMOSPHERE.dive.sun * DARKNESS.sunFloor);
    expect(deep.sky).toBeCloseTo(ATMOSPHERE.dive.sky * DARKNESS.skyFloor);
    expect(deep.sun).toBeLessThan(top.sun / 4);
    expect(deep.sky).toBeLessThan(top.sky / 4);
    expect(deep.sky).toBeGreaterThan(0);
    expect(deep.fogFar).toBeLessThan(top.fogFar);
    for (const axis of [0, 1, 2]) expect(deep.color[axis]).toBeCloseTo(DARKNESS.deepColor[axis]);
    expect(deep.fogNear).toBeGreaterThanOrEqual(5);
  });
  it('lights the diver at both depths and keeps the lamp off in the hub', () => {
    expect(airAt('dive', 0).lamp).toBeGreaterThan(0);
    expect(airAt('dive', SHIP.bottom).lamp).toBe(airAt('dive', 0).lamp);
    expect(airAt('result', SHIP.bottom).lamp).toBe(airAt('dive', 0).lamp);
    const hub = airAt('base', 403);
    expect(hub.lamp).toBe(0);
    expect(hub).toMatchObject({ sun: ATMOSPHERE.hub.sun, sky: ATMOSPHERE.hub.sky, fogFar: ATMOSPHERE.hub.fogFar });
    // 大厅不随高度变化。
    expect(airAt('base', -30)).toEqual(hub);
  });
  it('clears fog and uses neutral true-color lighting when night vision is enabled underwater', () => {
    const deep = airAt('dive', SHIP.bottom);
    const nv = airAt('dive', SHIP.bottom, true);
    expect(nv.fogNear).toBeGreaterThan(deep.fogNear);
    expect(nv.fogFar).toBeGreaterThan(deep.fogFar);
    expect(nv.exposure).toBeGreaterThanOrEqual(CAMERA_OUTPUT.exposure);
    expect(nv.sunColor).toEqual([1, 1, 1]);
    expect(nv.sun).toBeGreaterThan(deep.sun * 4);
    expect(nv.sky).toBeGreaterThan(deep.sky * 4);
    expect(nv.lamp).toBe(0);
    expect(nv.castShadow).toBe(false);
    // 基地大厅不受夜视仪影响。
    expect(airAt('base', 403, true)).toEqual(airAt('base', 403, false));
  });
});

describe('facing', () => {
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
  it('smoothly dims headlamp near walls and avoids sudden jumps', () => {
    expect(headlampScale(0)).toBeCloseTo(HEADLAMP.minScale);
    expect(headlampScale(HEADLAMP.farDist)).toBeCloseTo(1);
    const mid = headlampScale((HEADLAMP.nearDist + HEADLAMP.farDist) / 2);
    expect(mid).toBeGreaterThan(HEADLAMP.minScale);
    expect(mid).toBeLessThan(1);
    const dimmed = stepSmooth(1, HEADLAMP.minScale, 0.05);
    const brightened = stepSmooth(HEADLAMP.minScale, 1, 0.05);
    expect(1 - dimmed).toBeGreaterThan(brightened - HEADLAMP.minScale);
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
    expect(airAt('dive', SHIP.deck).castShadow).toBe(RENDER.sunShadow.castShadow);
  });
});
