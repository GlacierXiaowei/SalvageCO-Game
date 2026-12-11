import { TUNING } from '../data/config.ts';

export interface Opening {
  progress: number;
  done: boolean;
  started: boolean;
  tapCooldown: number;
  minimumRemaining: number;
}

export const createOpening = (): Opening => ({
  progress: 0, done: false, started: false, tapCooldown: 0, minimumRemaining: 0,
});

export function stepOpening(o: Opening, dt: number, pressed: boolean, seconds: number): Opening {
  if (o.done) return o;
  if (seconds === 0) {
    if (pressed) {
      o.started = true;
      o.progress = 1;
      o.done = true;
    }
    return o;
  }

  const { tapInterval, rollbackRate } = TUNING.opening;
  o.tapCooldown = Math.max(0, o.tapCooldown - dt);
  o.minimumRemaining = Math.max(0, o.minimumRemaining - dt);
  if (pressed && o.tapCooldown <= 1e-9) {
    if (!o.started) o.minimumRemaining = seconds;
    const next = o.progress + tapInterval / seconds;
    // The first tap moves the bar immediately; the final tap still waits for the full opening time.
    if (next < 1 - 1e-9 || o.minimumRemaining <= 1e-9) {
      o.started = true;
      o.tapCooldown = tapInterval;
      o.done = next >= 1 - 1e-9;
      o.progress = o.done ? 1 : next;
      return o;
    }
  }
  o.progress = Math.max(0, o.progress - rollbackRate * dt);
  if (o.progress === 0) o.started = false;
  return o;
}
