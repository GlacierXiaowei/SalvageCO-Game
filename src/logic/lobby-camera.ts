import { LOBBY_CAMERAS } from '../data/lobby-layout.ts';
import type { V3 } from '../data/voxel-shapes.ts';

export const LOBBY_CAMERA_DURATION_MS = 1000;
export const LOBBY_CAMERA_EASING = 'cubic-bezier(0.42, 0, 0.22, 1)';
export const LOBBY_CAMERA_BEZIER = [0.42, 0, 0.22, 1] as const;

export type LobbyRoute = 'hub' | 'contracts';

export function lobbyCameraNow(clock: Performance = performance): number {
  return clock.timeOrigin + clock.now();
}

export function isCurrentLobbyRoute(runId: number, target: LobbyRoute, currentId: number, currentTarget: string | null): boolean {
  return runId === currentId && target === currentTarget;
}

export interface LobbyCameraTween {
  readonly from: number;
  readonly to: 0 | 1;
  readonly startMs: number;
  readonly durationMs: number;
}

export interface LobbyCameraPose {
  readonly eye: V3;
  readonly look: V3;
  readonly yaw: number;
  readonly pitch: number;
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function bezierAxis(p1: number, p2: number, t: number): number {
  const inv = 1 - t;
  return 3 * inv * inv * t * p1 + 3 * inv * t * t * p2 + t * t * t;
}

function bezierSlope(p1: number, p2: number, t: number): number {
  const inv = 1 - t;
  return 3 * inv * inv * p1 + 6 * inv * t * (p2 - p1) + 3 * t * t * (1 - p2);
}

/** Evaluates `cubic-bezier(0.42, 0, 0.22, 1)` for normalized time `u` in `[0, 1]`. */
export function sampleLobbyCameraEase(u: number): number {
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  const [x1, y1, x2, y2] = LOBBY_CAMERA_BEZIER;
  let lo = 0;
  let hi = 1;
  let t = u;
  for (let i = 0; i < 12; i++) {
    const err = bezierAxis(x1, x2, t) - u;
    if (Math.abs(err) < 1e-7) break;
    if (err < 0) lo = t;
    else hi = t;
    const dx = bezierSlope(x1, x2, t);
    t = Math.abs(dx) > 1e-6 ? t - err / dx : (lo + hi) / 2;
    if (t <= lo || t >= hi) t = (lo + hi) / 2;
  }
  return bezierAxis(y1, y2, t);
}

/** Computes remaining transition duration in ms proportional to distance along `[0, 1]`. */
export function lobbyCameraDurationMs(fromProgress: number, toProgress: 0 | 1): number {
  return Math.round(LOBBY_CAMERA_DURATION_MS * Math.abs(toProgress - clamp01(fromProgress)));
}

export function createLobbyCameraTween(
  fromProgress: number,
  toProgress: 0 | 1,
  startMs: number,
): LobbyCameraTween {
  const from = clamp01(fromProgress);
  return {
    from,
    to: toProgress,
    startMs,
    durationMs: lobbyCameraDurationMs(from, toProgress),
  };
}

export function sampleLobbyCameraTween(
  tween: LobbyCameraTween,
  nowMs: number,
): { readonly progress: number; readonly done: boolean } {
  if (tween.durationMs <= 0) return { progress: tween.to, done: true };
  const u = clamp01((nowMs - tween.startMs) / tween.durationMs);
  if (u >= 1) return { progress: tween.to, done: true };
  const eased = sampleLobbyCameraEase(u);
  return {
    progress: tween.from + (tween.to - tween.from) * eased,
    done: false,
  };
}

/** Evaluates reversible 3D camera eye/look/yaw/pitch along `1 (hub) <-> 2 (contracts)`. */
export function evalLobbyCameraPose(progress: number): LobbyCameraPose {
  const p = clamp01(progress);
  const a = LOBBY_CAMERAS.hub;
  const b = LOBBY_CAMERAS.contracts;
  const eye: V3 = [
    a.pos[0] + (b.pos[0] - a.pos[0]) * p,
    a.pos[1] + (b.pos[1] - a.pos[1]) * p,
    a.pos[2] + (b.pos[2] - a.pos[2]) * p,
  ];
  const look: V3 = [
    a.target[0] + (b.target[0] - a.target[0]) * p,
    a.target[1] + (b.target[1] - a.target[1]) * p,
    a.target[2] + (b.target[2] - a.target[2]) * p,
  ];
  const dx = look[0] - eye[0];
  const dy = look[1] - eye[1];
  const dz = look[2] - eye[2];
  return {
    eye,
    look,
    yaw: Math.atan2(dx, -dz),
    pitch: Math.atan2(dy, Math.hypot(dx, dz)),
  };
}
