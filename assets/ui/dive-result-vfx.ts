import type { GuideView } from './guide-view.ts';
import { RESULT_MOTION } from './tokens.ts';
import { tweenFrames, type TweenHandle } from './tween.ts';

type VfxView = Pick<GuideView, 'el' | 'reducedMotion'>;

interface SplashParticle {
  readonly x: number;
  readonly y: number;
  readonly dx: number;
  readonly dy: number;
  readonly lift: number;
  readonly rot: number;
  readonly size: number;
  readonly delay: number;
  readonly tone: 'white' | 'cyan';
}

const SPLASH_PARTICLES: readonly SplashParticle[] = [
  { x: -210, y: -12, dx: -175, dy: 28, lift: 76, rot: -115, size: 16, delay: 0, tone: 'cyan' },
  { x: -245, y: 18, dx: -210, dy: 42, lift: 52, rot: -160, size: 12, delay: 18, tone: 'white' },
  { x: -180, y: -44, dx: -145, dy: -22, lift: 92, rot: -85, size: 10, delay: 28, tone: 'white' },
  { x: -270, y: -26, dx: -225, dy: 12, lift: 68, rot: -140, size: 14, delay: 36, tone: 'cyan' },
  { x: -155, y: 46, dx: -135, dy: 58, lift: 34, rot: -95, size: 12, delay: 44, tone: 'cyan' },
  { x: 210, y: -12, dx: 175, dy: 28, lift: 76, rot: 115, size: 16, delay: 0, tone: 'cyan' },
  { x: 245, y: 18, dx: 210, dy: 42, lift: 52, rot: 160, size: 12, delay: 18, tone: 'white' },
  { x: 180, y: -44, dx: 145, dy: -22, lift: 92, rot: 85, size: 10, delay: 28, tone: 'white' },
  { x: 270, y: -26, dx: 225, dy: 12, lift: 68, rot: 140, size: 14, delay: 36, tone: 'cyan' },
  { x: 155, y: 46, dx: 135, dy: 58, lift: 34, rot: 95, size: 12, delay: 44, tone: 'cyan' },
  { x: -95, y: -64, dx: -75, dy: -42, lift: 86, rot: -70, size: 10, delay: 12, tone: 'white' },
  { x: 95, y: -64, dx: 75, dy: -42, lift: 86, rot: 70, size: 10, delay: 12, tone: 'white' },
  { x: -30, y: -72, dx: -38, dy: -56, lift: 96, rot: -55, size: 8, delay: 30, tone: 'cyan' },
  { x: 30, y: -72, dx: 38, dy: -56, lift: 96, rot: 55, size: 8, delay: 30, tone: 'cyan' },
  { x: -120, y: 72, dx: -105, dy: 74, lift: 22, rot: -125, size: 14, delay: 52, tone: 'white' },
  { x: 120, y: 72, dx: 105, dy: 74, lift: 22, rot: 125, size: 14, delay: 52, tone: 'white' },
  { x: -315, y: 4, dx: -265, dy: 34, lift: 44, rot: -180, size: 8, delay: 62, tone: 'white' },
  { x: 315, y: 4, dx: 265, dy: 34, lift: 44, rot: 180, size: 8, delay: 62, tone: 'white' },
  { x: -235, y: 60, dx: -195, dy: 82, lift: 28, rot: -135, size: 10, delay: 68, tone: 'cyan' },
  { x: 235, y: 60, dx: 195, dy: 82, lift: 28, rot: 135, size: 10, delay: 68, tone: 'cyan' },
];

const RIPPLE_SPARKS: readonly { x: number; y: number; dx: number; dy: number; size: number; tone: 'magenta' | 'white' }[] = [
  { x: -275, y: -74, dx: -140, dy: -56, size: 12, tone: 'magenta' },
  { x: 275, y: -74, dx: 140, dy: -56, size: 12, tone: 'magenta' },
  { x: -275, y: 74, dx: -140, dy: 56, size: 12, tone: 'white' },
  { x: 275, y: 74, dx: 140, dy: 56, size: 12, tone: 'white' },
  { x: -310, y: 0, dx: -165, dy: 0, size: 10, tone: 'white' },
  { x: 310, y: 0, dx: 165, dy: 0, size: 10, tone: 'white' },
  { x: 0, y: -96, dx: 0, dy: -74, size: 10, tone: 'magenta' },
  { x: 0, y: 96, dx: 0, dy: 74, size: 10, tone: 'magenta' },
];

export function createResultVfx(
  view: VfxView,
  layer: HTMLElement,
  track: (handle: TweenHandle) => TweenHandle,
) {
  function spawnVoxel(
    x: number,
    y: number,
    size: number,
    tone: 'white' | 'cyan' | 'magenta',
    frames: Keyframe[],
    duration: number,
    delay: number,
  ) {
    const node = view.el('span', `result-vfx-voxel result-vfx-voxel--${tone}`);
    node.style.width = `${size}px`;
    node.style.height = `${size}px`;
    node.style.marginLeft = `${Math.round(x - size / 2)}px`;
    node.style.marginTop = `${Math.round(y - size / 2)}px`;
    layer.append(node);
    const handle = track(tweenFrames(node, ['transform', 'opacity'], frames, {
      channel: 'result-vfx',
      duration,
      delay,
      end: { opacity: '0' },
    }));
    void handle.finished.then(() => node.remove());
  }

  function spawnSuccessSplash(baseDelay: number) {
    for (const p of SPLASH_PARTICLES) {
      const midX = Math.round(p.dx * 0.56);
      const midY = Math.round(p.dy * 0.35 - p.lift);
      const halfRot = Math.round(p.rot * 0.52);
      spawnVoxel(p.x, p.y, p.size, p.tone, [
        { transform: 'translate(0px, 0px) scale(0.4) rotate(0deg)', opacity: '0', easing: RESULT_MOTION.enterEasing },
        { offset: 0.14, transform: `translate(${Math.round(p.dx * 0.16)}px, ${Math.round(-p.lift * 0.5)}px) scale(1.15) rotate(${Math.round(p.rot * 0.18)}deg)`, opacity: '1', easing: RESULT_MOTION.enterEasing },
        { offset: 0.5, transform: `translate(${midX}px, ${midY}px) scale(1) rotate(${halfRot}deg)`, opacity: '0.92', easing: RESULT_MOTION.pageSwitchEasing },
        { transform: `translate(${p.dx}px, ${p.dy}px) scale(0.45) rotate(${p.rot}deg)`, opacity: '0' },
      ], RESULT_MOTION.vfxSplashMs, baseDelay + p.delay);
    }
  }

  function spawnRescueRipples(baseDelay: number) {
    const rings: readonly { tone: 'magenta' | 'white'; maxScale: number; delay: number }[] = [
      { tone: 'magenta', maxScale: 1.46, delay: 0 },
      { tone: 'white', maxScale: 1.56, delay: RESULT_MOTION.vfxRippleStaggerMs },
      { tone: 'magenta', maxScale: 1.66, delay: RESULT_MOTION.vfxRippleStaggerMs * 2 },
    ];
    for (const ring of rings) {
      const node = view.el('span', `result-vfx-ring result-vfx-ring--${ring.tone}`);
      layer.append(node);
      const handle = track(tweenFrames(node, ['transform', 'opacity'], [
        { transform: 'scale(0.76)', opacity: '0', easing: RESULT_MOTION.enterEasing },
        { offset: 0.16, transform: 'scale(0.94)', opacity: '0.95', easing: RESULT_MOTION.enterEasing },
        { transform: `scale(${ring.maxScale})`, opacity: '0' },
      ], {
        channel: 'result-vfx',
        duration: RESULT_MOTION.vfxRippleMs,
        delay: baseDelay + ring.delay,
        end: { opacity: '0' },
      }));
      void handle.finished.then(() => node.remove());
    }
    for (const spark of RIPPLE_SPARKS) {
      spawnVoxel(spark.x, spark.y, spark.size, spark.tone, [
        { transform: 'translate(0px, 0px) scale(0.5)', opacity: '0', easing: RESULT_MOTION.enterEasing },
        { offset: 0.2, transform: `translate(${Math.round(spark.dx * 0.25)}px, ${Math.round(spark.dy * 0.25)}px) scale(1.1)`, opacity: '1', easing: RESULT_MOTION.enterEasing },
        { transform: `translate(${spark.dx}px, ${spark.dy}px) scale(0.5)`, opacity: '0' },
      ], RESULT_MOTION.vfxRippleMs, baseDelay + 40);
    }
  }

  return {
    trigger(outcome: 'success' | 'rescue', delay: number) {
      if (view.reducedMotion()) return;
      if (outcome === 'success') spawnSuccessSplash(delay);
      else spawnRescueRipples(delay);
    },
    clear() {
      layer.replaceChildren();
    },
  };
}
