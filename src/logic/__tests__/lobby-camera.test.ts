import { expect, it } from 'vitest';
import { LOBBY_CAMERAS } from '../../data/lobby-layout.ts';
import {
  createLobbyCameraTween, evalLobbyCameraPose, isCurrentLobbyRoute,
  sampleLobbyCameraEase, sampleLobbyCameraTween,
} from '../lobby-camera.ts';

it('samples the approved cubic bezier by elapsed time', () => {
  // The parametric midpoint of the CSS curve is at (0.365, 0.5).
  expect(sampleLobbyCameraEase(0.365)).toBeCloseTo(0.5, 6);
  expect(sampleLobbyCameraEase(0)).toBe(0);
  expect(sampleLobbyCameraEase(1)).toBe(1);
});

it('reverses from the live pose and returns 50% of the path in 500 ms', () => {
  const outbound = createLobbyCameraTween('hub', 'contracts', 100)!;
  expect(outbound.durationMs).toBe(1000);
  const midpoint = sampleLobbyCameraTween(outbound, 465).progress;
  const inbound = createLobbyCameraTween('hub', 'hub', 465, outbound)!;
  expect(inbound.durationMs).toBe(500);
  const eye = evalLobbyCameraPose('contracts', 'hub', sampleLobbyCameraTween(inbound, 465).progress).eye;
  evalLobbyCameraPose('hub', 'contracts', midpoint).eye.forEach((coord, i) => expect(eye[i]).toBeCloseTo(coord, 10));
  expect(sampleLobbyCameraTween(inbound, 964).done).toBe(false);
  expect(sampleLobbyCameraTween(inbound, 965)).toEqual({ progress: 1, done: true });
});

it('interpolates both eye and target for a pair of stations outside the original route', () => {
  const a = LOBBY_CAMERAS.prep;
  const b = LOBBY_CAMERAS.equipment;
  const middle = evalLobbyCameraPose('prep', 'equipment', 0.5);
  b.pos.forEach((v, i) => expect(middle.eye[i]).toBeCloseTo((a.pos[i] + v) / 2, 10));
  b.target.forEach((v, i) => expect(middle.look[i]).toBeCloseTo((a.target[i] + v) / 2, 10));
  expect(createLobbyCameraTween('prep', 'equipment', 0)!.durationMs).toBe(1000);
  expect(createLobbyCameraTween('equipment', 'prep', 0)!.durationMs).toBe(1000);
  expect(createLobbyCameraTween('equipment', 'launch', 0)).toBeNull();
});

it('uses the 360 ms focus curve in either direction and scales an interruption by remaining travel', () => {
  const push = createLobbyCameraTween('potential', 'potentialFocus', 0)!;
  expect(push.durationMs).toBe(360);
  // The midpoint of the parametric focus curve is (0.3125, 0.8375).
  const t = 360 * 0.3125;
  expect(sampleLobbyCameraTween(push, t).progress).toBeCloseTo(0.8375, 6);
  const reverse = createLobbyCameraTween('potential', 'potential', t, push)!;
  expect(reverse.durationMs).toBe(302);
  const reversed = sampleLobbyCameraTween(reverse, t).progress;
  expect(reversed).toBeCloseTo(1 - 0.8375, 6);
  expect(createLobbyCameraTween('potentialFocus', 'potential', 0)!.durationMs).toBe(360);
  expect(createLobbyCameraTween('potential', 'prep', t, push)).toBeNull();
});

it('rejects an old board entrance after Esc, a second reversal, or a debug jump', () => {
  expect(isCurrentLobbyRoute(1, 'contracts', 1, 'contracts')).toBe(true);
  expect(isCurrentLobbyRoute(1, 'contracts', 2, 'hub')).toBe(false);
  expect(isCurrentLobbyRoute(1, 'contracts', 3, 'contracts')).toBe(false);
  expect(isCurrentLobbyRoute(3, 'contracts', 4, null)).toBe(false);
});
