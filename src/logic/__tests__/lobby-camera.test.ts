import { expect, it } from 'vitest';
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
  const outbound = createLobbyCameraTween(0, 1, 100);
  expect(outbound.durationMs).toBe(1000);
  const midpoint = sampleLobbyCameraTween(outbound, 465).progress;
  const inbound = createLobbyCameraTween(midpoint, 0, 465);
  expect(inbound.durationMs).toBe(500);
  expect(evalLobbyCameraPose(sampleLobbyCameraTween(inbound, 465).progress)).toEqual(evalLobbyCameraPose(midpoint));
  expect(sampleLobbyCameraTween(inbound, 964).done).toBe(false);
  expect(sampleLobbyCameraTween(inbound, 965)).toEqual({ progress: 0, done: true });
});

it('rejects an old board entrance after Esc, a second reversal, or a debug jump', () => {
  expect(isCurrentLobbyRoute(1, 'contracts', 1, 'contracts')).toBe(true);
  expect(isCurrentLobbyRoute(1, 'contracts', 2, 'hub')).toBe(false);
  expect(isCurrentLobbyRoute(1, 'contracts', 3, 'contracts')).toBe(false);
  expect(isCurrentLobbyRoute(3, 'contracts', 4, null)).toBe(false);
});
