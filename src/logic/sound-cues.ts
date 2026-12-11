import { RULES } from '../data/config.ts';
import type { Point } from '../data/ship.ts';
import type { SoundId } from '../data/sounds.ts';
import type { Session } from './session.ts';
import { repairUses } from './consumable-slots.ts';

/**
 * 音效只看这些量前后两次的变化。它们都是规则层和玩家插件已有的状态：
 * 音效不新增规则，也不反过来影响规则。
 */
export interface SoundSnapshot {
  screen: Session['screen']; panel: Session['panel']; contract: Session['contract']; money: number;
  alert: string | null; bagOpen: boolean;
  seed: number; phase: Session['dive']['phase'];
  oxygen: number; durability: number; full: boolean; bag: number; drops: number; opened: number;
  tool: string; swing: number; shots: number; hits: number; reloading: boolean; kits: number;
}

export function soundSnapshot(session: Session, view: { alert: string | null; bagOpen: boolean }): SoundSnapshot {
  const d = session.dive, c = d.combat;
  return {
    screen: session.screen, panel: session.panel, contract: session.contract, money: session.company.money,
    alert: view.alert, bagOpen: view.bagOpen,
    seed: d.seed, phase: d.phase, oxygen: d.oxygen, durability: d.durability, full: d.full,
    bag: d.bag.items.length, drops: d.dropCount, opened: d.containers.reduce((n, k) => n + Number(k.opening.done), 0),
    tool: c.tool, swing: c.swing, shots: c.shotCount, hits: c.hits, reloading: c.reloadLeft > 0,
    kits: d.loadout ? d.loadout.reduce((sum, key) => sum + repairUses(key), 0) : c.kits,
  };
}

export type SoundCue =
  | 'dive-succeeded' | 'dive-rescued' | 'panel-opened' | 'panel-closed' | 'action-confirmed' | 'action-denied'
  | 'tool-changed' | 'melee-swung' | 'shot-fired' | 'reload-started' | 'target-hit' | 'durability-lost'
  | 'repair-kit-spent' | 'container-opened' | 'item-dropped' | 'item-picked-up' | 'return-threshold-crossed';

/** 从 a 到 b 这一帧发生的音效事件；事件与采样分开。 */
export function soundCues(a: SoundSnapshot, b: SoundSnapshot): SoundCue[] {
  const cues: SoundCue[] = [];
  if (a.screen !== b.screen) {
    // 结算分撤离成功和紧急救援两种。
    if (b.screen === 'result') cues.push(b.phase === 'success' ? 'dive-succeeded' : 'dive-rescued');
    else if (a.screen === 'result') cues.push('panel-closed');
    return cues;
  }
  if (b.screen === 'base') {
    if (a.panel !== b.panel) cues.push(b.panel ? 'panel-opened' : 'panel-closed');
    // 接下合同；或在面板里花了钱（升级、买修复器、还款）。读档改钱时没有面板，不出声。
    if (b.contract !== null && a.contract !== b.contract) cues.push('action-confirmed');
    else if (b.panel && b.money < a.money) cues.push('action-confirmed');
    if (b.alert !== null && a.alert === null) cues.push('action-denied');
    return cues;
  }
  if (b.screen !== 'dive' || a.seed !== b.seed) return cues;
  if (a.bagOpen !== b.bagOpen) cues.push(b.bagOpen ? 'panel-opened' : 'panel-closed');
  if (a.tool !== b.tool) cues.push('tool-changed');
  if (b.swing > a.swing) cues.push('melee-swung');
  if (b.shots > a.shots) cues.push('shot-fired');
  if (b.reloading && !a.reloading) cues.push('reload-started');
  if (b.hits > a.hits) cues.push('target-hit');
  // 耐久只会被怪物咬掉（GDD §12.3）；修复器是往上加。
  if (b.durability < a.durability) cues.push('durability-lost');
  if (b.kits < a.kits) cues.push('repair-kit-spent');
  if (b.opened > a.opened) cues.push('container-opened');
  // 满包替换时件数不变，但有一件被换下（dropCount 增加）：算拾取。
  if (b.bag < a.bag) cues.push('item-dropped');
  else if (b.bag > a.bag || b.drops > a.drops) cues.push('item-picked-up');
  if (b.full && !a.full) cues.push('action-denied');
  // 返航警戒（GDD §五【暂定】）：只在越过那一刻响一次。分级提示在 GDD 里是【待定】，没有做。
  if (a.oxygen > RULES.warningSeconds && b.oxygen <= RULES.warningSeconds) cues.push('return-threshold-crossed');
  return cues;
}

export const SOUND_DURATIONS: Record<SoundId, number> = {
  "book-flip-2": 0.4304,
  "container-open-rare": 0.55,
  "container-open": 0.42,
  "container-ratchet": 0.08,
  "door-close": 0.48,
  "door-open": 0.55,
  "door-pry": 0.5,
  "force-field-003": 0.9559,
  "force-field-004": 0.9544,
  "gacha-reveal": 0.18,
  "gacha-spin-1": 0.6,
  "gacha-spin-10": 0.8,
  "harpoon-fire": 0.28,
  "harpoon-reload": 0.4,
  "harpoon-retrieve": 0.16,
  "harpoon-stick": 0.18,
  "hit-flesh": 0.18,
  "hit-shell": 0.22,
  "hit-shield-break": 0.42,
  "item-drop": 0.26,
  "item-pickup-rare": 0.28,
  "item-pickup": 0.18,
  "lance-charge-loop": 0.8,
  "lance-stab": 0.24,
  "lance-thrust": 0.42,
  "melee-swing": 0.22,
  "mine-blast": 0.72,
  "mine-throw": 0.22,
  "modal-pin-land": 0.12,
  "mon-drowned-scratch": 0.35,
  "mon-eel-charge": 0.48,
  "mon-eel-discharge": 0.42,
  "mon-juggernaut-slam": 0.65,
  "mon-spider-bite": 0.26,
  "mon-spider-scrape": 0.28,
  "monster-death": 0.55,
  "move-dash": 0.38,
  "nv-toggle": 0.14,
  "player-hurt": 0.28,
  "repair-done": 0.28,
  "repair-loop": 0.65,
  "repair-start": 0.2,
  "result-level-up": 0.4,
  "result-merit-tick": 0.045,
  "result-rescue": 0.8,
  "result-success": 0.65,
  "saw-cut-flesh-loop": 0.55,
  "saw-cut-shell-loop": 0.55,
  "saw-idle-loop": 0.6,
  "saw-overheat": 0.55,
  "saw-start": 0.3,
  "shotgun-fire": 0.42,
  "shotgun-knockback": 0.38,
  "shotgun-reload": 0.52,
  "slime-001-a": 1.85,
  "slime-001-b": 1.05,
  "slime-001-c": 1.8098,
  "slime-001-hit": 0.5,
  "tool-switch-down": 0.07,
  "tool-switch-up": 0.08,
  "ui-btn-press": 0.055,
  "ui-btn-release": 0.05,
  "ui-confirm": 0.11,
  "ui-contract-stamp": 0.2,
  "ui-deny": 0.15,
  "ui-equip-buy": 0.18,
  "ui-equip-repair": 0.28,
  "ui-modal-close": 0.09,
  "ui-upgrade-done": 0.32,
};

export const EEL_SLIME_CLIPS = ['slime-001-a', 'slime-001-b', 'slime-001-c'] as const;
export type EelSlimeClip = (typeof EEL_SLIME_CLIPS)[number];
export const EEL_SLIME_HIT_CLIP = 'slime-001-hit' as const;
export type EelSlimeSound = EelSlimeClip | typeof EEL_SLIME_HIT_CLIP;
export const EEL_SLIME_WAIT = { min: 5, max: 15 } as const;
export const EEL_SLIME_CHASE_WAIT = { min: 3, max: 5 } as const;
export const EEL_SLIME_MAX_DISTANCE = 8;

export interface EelSlimeActor {
  readonly id: string;
  readonly pos: Point;
  readonly alive: boolean;
  readonly hp: number;
  readonly chasing: boolean;
}

export type EelSlimeCommand =
  | { readonly id: string; readonly kind: 'start'; readonly clip: EelSlimeSound; readonly pos: Point }
  | { readonly id: string; readonly kind: 'stop' };

interface EelSlimeState {
  mode: 'waiting' | 'ambient' | 'hit';
  remaining: number;
  clip: EelSlimeSound | null;
  lastHp: number;
  wasChasing: boolean;
}

function randomWait(rng: () => number, chasing: boolean): number {
  const range = chasing ? EEL_SLIME_CHASE_WAIT : EEL_SLIME_WAIT;
  return range.min + rng() * (range.max - range.min);
}

/** 每只活电鳗独立循环随机叫声（平时 5–15s、追击 3–5s）并响应受击短音（播完才重新计时）。 */
export function createEelSlimeTracker(rng: () => number = Math.random) {
  const states = new Map<string, EelSlimeState>();

  function step(dt: number, actors: readonly EelSlimeActor[]): EelSlimeCommand[] {
    const commands: EelSlimeCommand[] = [];
    const live = new Set<string>();
    for (const actor of actors) if (actor.alive) live.add(actor.id);

    for (const [id, entry] of states) {
      if (live.has(id)) continue;
      if (entry.mode !== 'waiting') commands.push({ id, kind: 'stop' });
      states.delete(id);
    }

    for (const actor of actors) {
      if (!actor.alive) continue;
      const entry = states.get(actor.id);
      if (!entry) {
        states.set(actor.id, {
          mode: 'waiting',
          remaining: randomWait(rng, actor.chasing),
          clip: null,
          lastHp: actor.hp,
          wasChasing: actor.chasing,
        });
        continue;
      }

      const tookDamage = actor.hp < entry.lastHp;
      const enteredChase = actor.chasing && !entry.wasChasing;
      entry.lastHp = actor.hp;
      entry.wasChasing = actor.chasing;
      entry.remaining -= dt;

      if (entry.mode === 'hit') {
        if (entry.remaining <= 1e-6) {
          entry.mode = 'waiting';
          entry.clip = null;
          entry.remaining = randomWait(rng, actor.chasing);
          commands.push({ id: actor.id, kind: 'stop' });
        }
        continue;
      }

      if (tookDamage) {
        entry.mode = 'hit';
        entry.clip = EEL_SLIME_HIT_CLIP;
        entry.remaining = SOUND_DURATIONS[EEL_SLIME_HIT_CLIP];
        commands.push({ id: actor.id, kind: 'start', clip: EEL_SLIME_HIT_CLIP, pos: actor.pos });
        continue;
      }

      if (entry.mode === 'ambient') {
        if (entry.remaining <= 1e-6) {
          entry.mode = 'waiting';
          entry.clip = null;
          entry.remaining = randomWait(rng, actor.chasing);
          commands.push({ id: actor.id, kind: 'stop' });
        }
        continue;
      }

      if (enteredChase) {
        entry.remaining = randomWait(rng, true);
      } else if (entry.remaining <= 1e-6) {
        const clip = EEL_SLIME_CLIPS[Math.min(EEL_SLIME_CLIPS.length - 1, Math.floor(rng() * EEL_SLIME_CLIPS.length))];
        entry.mode = 'ambient';
        entry.clip = clip;
        entry.remaining = SOUND_DURATIONS[clip];
        commands.push({ id: actor.id, kind: 'start', clip, pos: actor.pos });
      }
    }
    return commands;
  }

  function reset(): EelSlimeCommand[] {
    const commands: EelSlimeCommand[] = [];
    for (const [id, entry] of states) {
      if (entry.mode !== 'waiting') commands.push({ id, kind: 'stop' });
    }
    states.clear();
    return commands;
  }

  return { step, reset };
}

export type AudioBox = { readonly min: Point; readonly max: Point };

const SLAB_RAY_OFFSETS: readonly (readonly [number, number])[] = [[0, 0], [0.2, 0], [-0.2, 0], [0, 0.2], [0, -0.2]];

/** 识别水平板厚候选盒（含 0.125m B1 嵌板与局部风化凹坑条，排除立墙与高箱）。 */
export function isFloorSlab(box: AudioBox): boolean {
  const dy = box.max[1] - box.min[1];
  return dy > 0 && dy <= 0.85;
}

function segmentIntersectsBox(a: Point, b: Point, box: AudioBox): boolean {
  let tMin = 0;
  let tMax = 1;
  for (let axis = 0; axis < 3; axis++) {
    const delta = b[axis] - a[axis];
    if (Math.abs(delta) < 1e-12) {
      if (a[axis] < box.min[axis] || a[axis] > box.max[axis]) return false;
      continue;
    }
    const inv = 1 / delta;
    let lo = (box.min[axis] - a[axis]) * inv;
    let hi = (box.max[axis] - a[axis]) * inv;
    if (lo > hi) [lo, hi] = [hi, lo];
    tMin = Math.max(tMin, lo);
    tMax = Math.min(tMax, hi);
    if (tMin > tMax) return false;
  }
  return true;
}

/** 仅当玩家与声源分居水平楼板上下两侧，且 5 条平行射线至少 3 条被板厚盒挡住时判为完整楼板隔挡。 */
export function isBlockedByFloorSlab(listener: Point, source: Point, solids: readonly AudioBox[]): boolean {
  const lowY = Math.min(listener[1], source[1]);
  const highY = Math.max(listener[1], source[1]);
  const slabs: AudioBox[] = [];
  for (const box of solids) {
    if (!isFloorSlab(box)) continue;
    if (lowY <= box.min[1] + 0.05 && highY >= box.max[1] - 0.05) slabs.push(box);
  }
  if (!slabs.length) return false;
  let hits = 0;
  for (const [ox, oz] of SLAB_RAY_OFFSETS) {
    const a: Point = [listener[0] + ox, listener[1], listener[2] + oz];
    const b: Point = [source[0] + ox, source[1], source[2] + oz];
    if (slabs.some(box => segmentIntersectsBox(a, b, box))) {
      if (++hits >= 3) return true;
    }
  }
  return false;
}

/** 配合 Web Audio 默认 inverse 衰减：6–8m 线性收尾至严格 0，≥ 8m 静音。 */
export function eelDistanceGain(distance: number): number {
  if (distance >= EEL_SLIME_MAX_DISTANCE) return 0;
  if (distance <= 6) return 1;
  return (EEL_SLIME_MAX_DISTANCE - distance) / 2;
}

export function eelSpatialVolume(listener: Point, source: Point, solids: readonly AudioBox[]): number {
  const dist = Math.hypot(source[0] - listener[0], source[1] - listener[1], source[2] - listener[2]);
  if (dist >= EEL_SLIME_MAX_DISTANCE) return 0;
  if (isBlockedByFloorSlab(listener, source, solids)) return 0;
  return eelDistanceGain(dist);
}
