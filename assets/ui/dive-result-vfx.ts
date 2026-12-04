import type { GuideView } from './guide-view.ts';
import { RESULT_MOTION } from './tokens.ts';
import { tweenFrames, type TweenHandle } from './tween.ts';

type VfxView = Pick<GuideView, 'el' | 'reducedMotion'>;
type SplashTone = 'white' | 'cyan' | 'aqua' | 'ice' | 'foam' | 'gold';
type RescueTone = 'magenta' | 'white' | 'rose';
type StreakTone = 'white' | 'cyan' | 'ice' | 'foam';

interface SplashSpec {
  readonly ox: number;
  readonly oy: number;
  readonly dx: number;
  readonly dy: number;
  readonly lift: number;
  readonly rot: number;
  readonly size: number;
  readonly delay: number;
  readonly duration: number;
  readonly tone: SplashTone;
  readonly tier: 'mid' | 'outer' | 'mist';
}

interface StreakSpec {
  readonly angle: number;
  readonly length: number;
  readonly thickness: number;
  readonly dist: number;
  readonly delay: number;
  readonly duration: number;
  readonly tone: StreakTone;
}

interface ShardSpec {
  readonly ox: number;
  readonly oy: number;
  readonly dx: number;
  readonly dy: number;
  readonly rot: number;
  readonly size: number;
  readonly delay: number;
  readonly duration: number;
  readonly tone: RescueTone;
}

const DEG = Math.PI / 180;
const SPLASH_TONES: readonly SplashTone[] = ['cyan', 'white', 'aqua', 'ice', 'foam', 'white', 'cyan', 'gold'];
const OUTER_TONES: readonly SplashTone[] = ['white', 'cyan', 'ice', 'foam', 'aqua', 'white', 'cyan', 'foam'];
const MIST_TONES: readonly SplashTone[] = ['foam', 'white', 'gold', 'aqua', 'foam', 'white'];
const STREAK_TONES: readonly StreakTone[] = ['white', 'cyan', 'foam', 'ice'];
const RESCUE_TONES: readonly RescueTone[] = ['magenta', 'white', 'rose', 'magenta', 'white'];

function buildSuccessStreaks(): readonly StreakSpec[] {
  const count = 18;
  const list: StreakSpec[] = [];
  for (let i = 0; i < count; i++) {
    const angle = (360 / count) * i + ((i % 3) - 1) * 4.5;
    const rad = angle * DEG;
    const ux = Math.cos(rad);
    const uy = Math.sin(rad);
    // Elliptical reach tailored to the 1920x1080 stage: ±580..±750 horizontal, ±260..±335 vertical.
    const rx = 610 + (i % 4) * 46;
    const ry = 268 + (i % 3) * 32;
    const dist = Math.round(Math.hypot(ux * rx, uy * ry));
    list.push({
      angle: Math.round(angle * 10) / 10,
      length: 62 + (i % 4) * 18,
      thickness: i % 3 === 0 ? 6 : 4,
      dist,
      delay: (i % 5) * 16,
      duration: RESULT_MOTION.vfxStreakMs + (i % 3) * 80 - 60,
      tone: STREAK_TONES[i % STREAK_TONES.length],
    });
  }
  return list;
}

function buildSuccessSplash(): readonly SplashSpec[] {
  const list: SplashSpec[] = [];
  // Tier 1: 16 mid-field bold splash cubes bursting from the title core.
  for (let i = 0; i < 16; i++) {
    const angle = i * 22.5 + ((i % 2 === 0 ? 1 : -1) * 5);
    const rad = angle * DEG;
    const rx = 310 + (i % 4) * 68;
    const ry = 170 + (i % 3) * 42;
    const dx = Math.round(Math.cos(rad) * rx);
    const dy = Math.round(Math.sin(rad) * ry + 54);
    list.push({
      ox: Math.round(Math.cos(rad) * 10),
      oy: Math.round(Math.sin(rad) * 6),
      dx,
      dy,
      lift: 64 + (i % 4) * 24,
      rot: (dx < 0 ? -1 : 1) * (110 + (i % 5) * 36),
      size: 13 + (i % 4) * 3,
      delay: (i % 6) * 14,
      duration: RESULT_MOTION.vfxSplashMs - 80 + (i % 4) * 45,
      tone: SPLASH_TONES[i % SPLASH_TONES.length],
      tier: 'mid',
    });
  }
  // Tier 2: 16 wide-field outer droplets sweeping across ±580..±780px × -340..+320px.
  for (let i = 0; i < 16; i++) {
    const angle = i * 22.5 + 11.25 + ((i % 3) - 1) * 4;
    const rad = angle * DEG;
    const rx = 590 + (i % 4) * 62;
    const ry = 258 + (i % 3) * 36;
    const dx = Math.round(Math.cos(rad) * rx);
    const rawY = Math.round(Math.sin(rad) * ry);
    const dy = Math.max(-340, Math.min(320, rawY + 38));
    list.push({
      ox: Math.round(Math.cos(rad) * 14),
      oy: Math.round(Math.sin(rad) * 8),
      dx,
      dy,
      lift: 48 + (i % 4) * 18,
      rot: (dx < 0 ? -1 : 1) * (150 + (i % 4) * 42),
      size: 8 + (i % 4) * 2,
      delay: 18 + (i % 5) * 18,
      duration: RESULT_MOTION.vfxSplashOuterMs - 60 + (i % 3) * 35,
      tone: OUTER_TONES[i % OUTER_TONES.length],
      tier: 'outer',
    });
  }
  // Tier 3: 12 lingering sea-foam mist & sparkling star-motes hanging up to 1900ms.
  for (let i = 0; i < 12; i++) {
    const angle = i * 30 + 7 + (i % 2) * 8;
    const rad = angle * DEG;
    const rx = 430 + (i % 4) * 108;
    const ry = 225 + (i % 3) * 46;
    const dx = Math.round(Math.cos(rad) * rx);
    const dy = Math.max(-335, Math.min(315, Math.round(Math.sin(rad) * ry + 18)));
    list.push({
      ox: Math.round(Math.cos(rad) * 8),
      oy: Math.round(Math.sin(rad) * 6),
      dx,
      dy,
      lift: 32 + (i % 3) * 16,
      rot: (dx < 0 ? -1 : 1) * (95 + (i % 4) * 35),
      size: 5 + (i % 3) * 2,
      delay: 36 + (i % 6) * 22,
      duration: RESULT_MOTION.vfxMistMs - (i % 3) * 40,
      tone: MIST_TONES[i % MIST_TONES.length],
      tier: 'mist',
    });
  }
  return list;
}

function buildRescueShards(): readonly ShardSpec[] {
  const count = 22;
  const list: ShardSpec[] = [];
  for (let i = 0; i < count; i++) {
    const angle = (360 / count) * i + ((i % 3) - 1) * 4;
    const rad = angle * DEG;
    const rx = 460 + (i % 4) * 88;
    const ry = 215 + (i % 3) * 44;
    const dx = Math.round(Math.cos(rad) * rx);
    const dy = Math.round(Math.sin(rad) * ry);
    list.push({
      ox: Math.round(Math.cos(rad) * 12),
      oy: Math.round(Math.sin(rad) * 8),
      dx,
      dy,
      rot: (dx < 0 ? -1 : 1) * (85 + (i % 4) * 40),
      size: 7 + (i % 4) * 3,
      delay: 16 + (i % 5) * 26,
      duration: RESULT_MOTION.vfxShardMs - 60 + (i % 4) * 40,
      tone: RESCUE_TONES[i % RESCUE_TONES.length],
    });
  }
  return list;
}

const SUCCESS_STREAKS = buildSuccessStreaks();
const SUCCESS_SPLASH = buildSuccessSplash();
const RESCUE_SHARDS = buildRescueShards();

export function createResultVfx(
  view: VfxView,
  layer: HTMLElement,
  track: (handle: TweenHandle) => TweenHandle,
) {
  function spawnNode(
    className: string,
    frames: Keyframe[],
    duration: number,
    delay: number,
    setup?: (node: HTMLElement) => void,
  ) {
    const node = view.el('span', className);
    setup?.(node);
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
    // Layer 1a: Central impact bloom core
    spawnNode('result-vfx-core', [
      { transform: 'scale(0.18)', opacity: '0', easing: RESULT_MOTION.enterEasing },
      { offset: 0.18, transform: 'scale(1.15)', opacity: '0.92', easing: RESULT_MOTION.enterEasing },
      { transform: 'scale(2.5)', opacity: '0' },
    ], RESULT_MOTION.vfxCoreMs, baseDelay);

    // Layer 1b: 2 concentric luminous chamfered shock rings
    const shocks: readonly { tone: 'white' | 'cyan'; maxScale: number; duration: number; delay: number }[] = [
      { tone: 'white', maxScale: 3.35, duration: RESULT_MOTION.vfxShockMs, delay: 0 },
      { tone: 'cyan', maxScale: 4.15, duration: RESULT_MOTION.vfxShockOuterMs, delay: RESULT_MOTION.vfxShockStaggerMs },
    ];
    for (const shock of shocks) {
      spawnNode(`result-vfx-shock result-vfx-shock--${shock.tone}`, [
        { transform: 'scale(0.16)', opacity: '0', easing: RESULT_MOTION.enterEasing },
        { offset: 0.14, transform: 'scale(0.72)', opacity: '0.95', easing: RESULT_MOTION.enterEasing },
        { offset: 0.52, transform: `scale(${(shock.maxScale * 0.76).toFixed(2)})`, opacity: '0.52', easing: RESULT_MOTION.pageSwitchEasing },
        { transform: `scale(${shock.maxScale})`, opacity: '0' },
      ], shock.duration, baseDelay + shock.delay);
    }

    // Layer 2: 18 high-speed radial water jets/streaks
    for (const s of SUCCESS_STREAKS) {
      const rot = `rotate(${s.angle}deg)`;
      spawnNode(`result-vfx-streak result-vfx-streak--${s.tone}`, [
        { transform: `${rot} translateX(8px) scaleX(0.22) scaleY(1.25)`, opacity: '0', easing: RESULT_MOTION.enterEasing },
        { offset: 0.12, transform: `${rot} translateX(${Math.round(s.dist * 0.24)}px) scaleX(1.38) scaleY(1.05)`, opacity: '1', easing: RESULT_MOTION.enterEasing },
        { offset: 0.46, transform: `${rot} translateX(${Math.round(s.dist * 0.68)}px) scaleX(1.02) scaleY(0.76)`, opacity: '0.84', easing: RESULT_MOTION.pageSwitchEasing },
        { transform: `${rot} translateX(${s.dist}px) scaleX(0.24) scaleY(0.36)`, opacity: '0' },
      ], s.duration, baseDelay + s.delay, node => {
        node.style.width = `${s.length}px`;
        node.style.height = `${s.thickness}px`;
        node.style.marginTop = `${Math.round(-s.thickness / 2)}px`;
      });
    }

    // Layer 3: 44 multi-tier luminous splash voxels & sea-foam mist
    for (const p of SUCCESS_SPLASH) {
      const peakX = Math.round(p.dx * 0.22);
      const peakY = Math.round(p.dy * 0.16 - p.lift * 0.62);
      const midX = Math.round(p.dx * 0.64);
      const midY = Math.round(p.dy * 0.56 - p.lift * 0.42);
      const peakScale = p.tier === 'mist' ? 1.25 : 1.15;
      const tailOpacity = p.tier === 'mist' ? '0.78' : '0.88';
      spawnNode(`result-vfx-voxel result-vfx-voxel--${p.tone}${p.tier === 'mist' ? ' result-vfx-voxel--mist' : ''}`, [
        { transform: 'translate(0px, 0px) scale(0.25) rotate(0deg)', opacity: '0', easing: RESULT_MOTION.enterEasing },
        { offset: 0.12, transform: `translate(${peakX}px, ${peakY}px) scale(${peakScale}) rotate(${Math.round(p.rot * 0.22)}deg)`, opacity: '1', easing: RESULT_MOTION.enterEasing },
        { offset: 0.52, transform: `translate(${midX}px, ${midY}px) scale(0.95) rotate(${Math.round(p.rot * 0.62)}deg)`, opacity: tailOpacity, easing: RESULT_MOTION.pageSwitchEasing },
        { transform: `translate(${p.dx}px, ${p.dy}px) scale(0.28) rotate(${p.rot}deg)`, opacity: '0' },
      ], p.duration, baseDelay + p.delay, node => {
        node.style.width = `${p.size}px`;
        node.style.height = `${p.size}px`;
        node.style.marginLeft = `${Math.round(p.ox - p.size / 2)}px`;
        node.style.marginTop = `${Math.round(p.oy - p.size / 2)}px`;
      });
    }
  }

  function spawnRescueRipples(baseDelay: number) {
    const rings: readonly { tone: 'magenta' | 'white'; maxScale: number; delay: number }[] = [
      { tone: 'magenta', maxScale: 2.45, delay: 0 },
      { tone: 'white', maxScale: 2.72, delay: RESULT_MOTION.vfxRippleStaggerMs },
      { tone: 'magenta', maxScale: 3.0, delay: RESULT_MOTION.vfxRippleStaggerMs * 2 },
      { tone: 'white', maxScale: 3.22, delay: RESULT_MOTION.vfxRippleStaggerMs * 3 },
    ];
    for (const ring of rings) {
      spawnNode(`result-vfx-ring result-vfx-ring--${ring.tone}`, [
        { transform: 'scale(0.28)', opacity: '0', easing: RESULT_MOTION.enterEasing },
        { offset: 0.14, transform: 'scale(0.84)', opacity: '0.96', easing: RESULT_MOTION.enterEasing },
        { offset: 0.58, transform: `scale(${(ring.maxScale * 0.78).toFixed(2)})`, opacity: '0.58', easing: RESULT_MOTION.pageSwitchEasing },
        { transform: `scale(${ring.maxScale})`, opacity: '0' },
      ], RESULT_MOTION.vfxRippleMs, baseDelay + ring.delay);
    }

    for (const shard of RESCUE_SHARDS) {
      spawnNode(`result-vfx-voxel result-vfx-voxel--${shard.tone}`, [
        { transform: 'translate(0px, 0px) scale(0.35) rotate(0deg)', opacity: '0', easing: RESULT_MOTION.enterEasing },
        { offset: 0.16, transform: `translate(${Math.round(shard.dx * 0.28)}px, ${Math.round(shard.dy * 0.28)}px) scale(1.15) rotate(${Math.round(shard.rot * 0.28)}deg)`, opacity: '1', easing: RESULT_MOTION.enterEasing },
        { offset: 0.56, transform: `translate(${Math.round(shard.dx * 0.72)}px, ${Math.round(shard.dy * 0.72)}px) scale(0.92) rotate(${Math.round(shard.rot * 0.68)}deg)`, opacity: '0.78', easing: RESULT_MOTION.pageSwitchEasing },
        { transform: `translate(${shard.dx}px, ${shard.dy}px) scale(0.32) rotate(${shard.rot}deg)`, opacity: '0' },
      ], shard.duration, baseDelay + shard.delay, node => {
        node.style.width = `${shard.size}px`;
        node.style.height = `${shard.size}px`;
        node.style.marginLeft = `${Math.round(shard.ox - shard.size / 2)}px`;
        node.style.marginTop = `${Math.round(shard.oy - shard.size / 2)}px`;
      });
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
