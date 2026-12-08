import { describe, expect, it } from 'vitest';
import { ATMOSPHERE } from '../../data/config.ts';
import { SHIP_SHELLS } from '../../data/room-modules.ts';
import {
  canToggleCaustics, causticsTarget, parseCausticsParam, quantizeCaustics, stepCausticsMix, toggleCaustics,
  type CausticsSituation,
} from '../../view/underwater-caustics.ts';

// 船内：L0 层的上层建筑内；船外：远离船体的开阔海底。
const { L0, 'L+1': L1 } = SHIP_SHELLS;
const inside: [number, number, number] = [(L1.minX + L1.maxX) / 2, L0.floor + 1, 0];
const outside: [number, number, number] = [L1.maxX + 500, L0.floor + 1, 500];

const dive = (patch: Partial<CausticsSituation> = {}): CausticsSituation => ({
  enabled: true, screen: 'dive', roomLab: false, gallery: false, nightVision: false, position: outside, ...patch,
});

describe('parseCausticsParam', () => {
  it('reads ?caustics=1 / ?caustics=0 and defaults to off', () => {
    expect(parseCausticsParam('?caustics=1')).toBe(true);
    expect(parseCausticsParam('?foo=2&caustics=1')).toBe(true);
    expect(parseCausticsParam('?caustics=0')).toBe(false);
    expect(parseCausticsParam('')).toBe(false);
    expect(parseCausticsParam(undefined)).toBe(false);
    expect(parseCausticsParam('?nv=1')).toBe(false);
    expect(parseCausticsParam('?caustics=yes')).toBe(false);
  });
  it('lets an explicit param override the fallback', () => {
    expect(parseCausticsParam('', true)).toBe(true);
    expect(parseCausticsParam('?caustics=0', true)).toBe(false);
  });
});

describe('KeyC toggle', () => {
  it('flips only when pressed in dive / gallery / room-lab', () => {
    expect(toggleCaustics(false, true, dive())).toBe(true);
    expect(toggleCaustics(true, true, dive())).toBe(false);
    expect(toggleCaustics(false, false, dive())).toBe(false);
    expect(toggleCaustics(false, true, dive({ screen: 'base', roomLab: true }))).toBe(true);
    expect(toggleCaustics(false, true, dive({ screen: 'base', gallery: true }))).toBe(true);
  });
  it('ignores the key in base and result screens', () => {
    expect(canToggleCaustics({ screen: 'base', roomLab: false, gallery: false })).toBe(false);
    expect(canToggleCaustics({ screen: 'result', roomLab: false, gallery: false })).toBe(false);
    expect(toggleCaustics(false, true, dive({ screen: 'base' }))).toBe(false);
  });
});

describe('causticsTarget', () => {
  it('is active outside the ship while diving', () => {
    expect(causticsTarget(dive())).toBe(1);
  });
  it('is zero inside the enclosed ship (including B2 lower deck)', () => {
    expect(causticsTarget(dive({ position: inside }))).toBe(0);
    expect(causticsTarget(dive({ position: [-7.52, -33.17, 1.5] }))).toBe(0);
  });
  it('is zero when disabled, in base, in result, or with night vision', () => {
    expect(causticsTarget(dive({ enabled: false }))).toBe(0);
    expect(causticsTarget(dive({ screen: 'base' }))).toBe(0);
    expect(causticsTarget(dive({ screen: 'result' }))).toBe(0);
    expect(causticsTarget(dive({ nightVision: true }))).toBe(0);
  });
  it('follows the toggle directly in room-lab and gallery previews even when session stays on base, still off with night vision', () => {
    expect(causticsTarget(dive({ screen: 'base', roomLab: true, position: inside }))).toBe(1);
    expect(causticsTarget(dive({ screen: 'base', gallery: true, position: inside }))).toBe(1);
    expect(causticsTarget(dive({ screen: 'base', roomLab: true, nightVision: true }))).toBe(0);
  });
});

describe('smooth transition', () => {
  it('approaches the target with the ~0.6s camera time constant and snaps when close', () => {
    const tau = ATMOSPHERE.dive.transitionSeconds;
    const one = stepCausticsMix(0, 1, tau);
    expect(one).toBeCloseTo(1 - Math.exp(-1), 6);
    let mix = 1;
    for (let i = 0; i < 600; i++) mix = stepCausticsMix(mix, 0, 1 / 60);
    expect(mix).toBe(0);
    mix = 0;
    for (let i = 0; i < 600; i++) mix = stepCausticsMix(mix, 1, 1 / 60);
    expect(mix).toBe(1);
  });
  it('is monotonic and never overshoots', () => {
    let mix = 0, last = 0;
    for (let i = 0; i < 120; i++) {
      mix = stepCausticsMix(mix, 1, 1 / 60);
      expect(mix).toBeGreaterThanOrEqual(last);
      expect(mix).toBeLessThanOrEqual(1);
      last = mix;
    }
  });
  it('quantizes to 1/64 steps inside [0, 1]', () => {
    expect(quantizeCaustics(0)).toBe(0);
    expect(quantizeCaustics(1)).toBe(1);
    expect(quantizeCaustics(2)).toBe(1);
    expect(quantizeCaustics(-1)).toBe(0);
    expect(quantizeCaustics(0.5)).toBe(0.5);
  });
});
