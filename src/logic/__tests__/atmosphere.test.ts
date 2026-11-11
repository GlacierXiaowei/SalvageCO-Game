import { describe, expect, it } from 'vitest';
import { ATMOSPHERE, DARKNESS, HEADLAMP, TUNING } from '../../data/config.ts';
import { SHIP } from '../../data/ship.ts';
import { airAt, darkness, facingQuat, forwardOf } from '../atmosphere.ts';

describe('darkness', () => {
  it('is bright at the boat, fully dark by the wreck deck, and never brightens with depth', () => {
    expect(darkness(TUNING.spawn[1])).toBe(0);
    expect(darkness(DARKNESS.brightAt)).toBe(0);
    expect(darkness(SHIP.deck)).toBe(1);
    expect(darkness(SHIP.bottom)).toBe(1);
    let last = 0;
    for (let y = 2; y >= SHIP.bottom; y -= 0.5) {
      const k = darkness(y);
      expect(k).toBeGreaterThanOrEqual(last);
      last = k;
    }
  });
  it('dims the sun and sky, pulls the fog in, and keeps a little floor light at the bottom', () => {
    const top = airAt('dive', 0), deep = airAt('dive', SHIP.bottom);
    expect(top).toMatchObject({ sun: ATMOSPHERE.dive.sun, sky: ATMOSPHERE.dive.sky,
      fogNear: ATMOSPHERE.dive.fogNear, fogFar: ATMOSPHERE.dive.fogFar });
    expect(deep.sun).toBeCloseTo(ATMOSPHERE.dive.sun * DARKNESS.sunFloor);
    expect(deep.sky).toBeCloseTo(ATMOSPHERE.dive.sky * DARKNESS.skyFloor);
    expect(deep.sun).toBeGreaterThan(0);
    expect(deep.sky).toBeGreaterThan(0);
    expect(deep.fogFar).toBeLessThan(top.fogFar);
    for (const axis of [0, 1, 2]) expect(deep.color[axis]).toBeCloseTo(DARKNESS.deepColor[axis]);
    // 雾的尽头仍在头灯射程附近：灯照得到的地方不该已经被雾吃掉。
    // 射程从光源算起，光源在眼睛后方 setback 处。
    expect(deep.fogFar).toBeGreaterThanOrEqual(HEADLAMP.range - HEADLAMP.setback);
  });
  it('keeps the headlamp on for the whole dive and off in the hub', () => {
    expect(airAt('dive', 0).lamp).toBe(HEADLAMP.intensity);
    expect(airAt('dive', SHIP.bottom).lamp).toBe(HEADLAMP.intensity);
    expect(airAt('result', SHIP.bottom).lamp).toBe(HEADLAMP.intensity);
    const hub = airAt('base', 403);
    expect(hub.lamp).toBe(0);
    expect(hub).toMatchObject({ sun: ATMOSPHERE.hub.sun, sky: ATMOSPHERE.hub.sky, fogFar: ATMOSPHERE.hub.fogFar });
    // 大厅不随高度变化。
    expect(airAt('base', -30)).toEqual(hub);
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
});
