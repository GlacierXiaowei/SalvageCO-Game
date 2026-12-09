import { ITEMS } from '../data/config.ts';
import type { Point } from '../data/ship.ts';
import type { SoundId } from '../data/sounds.ts';
import type { Dive } from '../logic/dive.ts';
import type { Loot } from '../logic/loot.ts';

export type DiveAudioCommand =
  | { kind: 'ui'; id: SoundId; rate?: number }
  | { kind: 'spatial'; id: SoundId; pos: Point; rate?: number };

const RATCHET_STEP = 0.16;
const PROGRESS_EPS = 1e-6;
const STEP_EPS = 1e-9;

function isRareLoot(item: Pick<Loot, 'id' | 'antique'>): boolean {
  if (item.antique) return true;
  const quality = ITEMS[item.id].quality;
  return quality === 'purple' || quality === 'gold' || quality === 'red';
}

function ratchetBucket(progress: number): number {
  return Math.floor(progress / RATCHET_STEP + STEP_EPS);
}

interface ContainerAudioState {
  progress: number;
  done: boolean;
  lastRatchetProgress: number;
}

interface BagSnapshotItem {
  id: Loot['id'];
  antique: boolean;
}

interface DiveAudioSnapshot {
  seed: number;
  bagItems: BagSnapshotItem[];
  dropCount: number;
  damageTaken: number;
  full: boolean;
  containers: Map<string, ContainerAudioState>;
}

function snapshotBag(dive: Dive): BagSnapshotItem[] {
  return dive.bag.items.map(item => ({ id: item.id, antique: item.antique }));
}

function snapshotContainers(dive: Dive): Map<string, ContainerAudioState> {
  const map = new Map<string, ContainerAudioState>();
  for (const c of dive.containers) {
    map.set(c.id, {
      progress: c.opening.progress,
      done: c.opening.done,
      lastRatchetProgress: c.opening.progress,
    });
  }
  return map;
}

function findSwappedInItem(dive: Dive, prevItems: readonly BagSnapshotItem[]): Pick<Loot, 'id' | 'antique'> | undefined {
  for (let i = 0; i < dive.bag.items.length; i++) {
    const cur = dive.bag.items[i];
    const old = prevItems[i];
    if (!old || cur.id !== old.id || cur.antique !== old.antique) return cur;
  }
  return dive.notice?.taken ?? dive.bag.items.at(-1);
}

/**
 * 追踪潜水中背包拾取/丢弃/满包与容器开启进度变化，输出纯音频命令列表。
 * 不依赖 ECS World，便于单测及由显示层统一播放。
 */
export function createDiveAudioTracker() {
  let prev: DiveAudioSnapshot | null = null;

  function reset(): void {
    prev = null;
  }

  function step(dive: Dive | null, active: boolean): DiveAudioCommand[] {
    if (!active || !dive) {
      reset();
      return [];
    }
    if (!prev || prev.seed !== dive.seed) {
      prev = {
        seed: dive.seed,
        bagItems: snapshotBag(dive),
        dropCount: dive.dropCount,
        damageTaken: dive.damageTaken,
        full: dive.full,
        containers: snapshotContainers(dive),
      };
      return [];
    }

    const commands: DiveAudioCommand[] = [];
    const prevBagLen = prev.bagItems.length;
    const bagLen = dive.bag.items.length;

    if (dive.phase === 'playing') {
      if (bagLen > prevBagLen) {
        const added = dive.bag.items.slice(prevBagLen);
        commands.push({ kind: 'ui', id: added.some(isRareLoot) ? 'item-pickup-rare' : 'item-pickup' });
      } else if (bagLen === prevBagLen && dive.dropCount > prev.dropCount) {
        const swapped = findSwappedInItem(dive, prev.bagItems);
        commands.push({ kind: 'ui', id: swapped && isRareLoot(swapped) ? 'item-pickup-rare' : 'item-pickup' });
      } else if (bagLen < prevBagLen) {
        commands.push({ kind: 'ui', id: 'item-drop' });
      }
      if (dive.full && !prev.full) {
        commands.push({ kind: 'ui', id: 'ui-deny' });
      }
      if (dive.damageTaken > prev.damageTaken) {
        commands.push({ kind: 'ui', id: 'player-hurt' });
      }
    }

    for (const c of dive.containers) {
      const state = prev.containers.get(c.id);
      if (!state) {
        prev.containers.set(c.id, {
          progress: c.opening.progress,
          done: c.opening.done,
          lastRatchetProgress: c.opening.progress,
        });
        continue;
      }
      if (c.opening.done && !state.done) {
        commands.push({
          kind: 'spatial',
          id: c.contents.some(isRareLoot) ? 'container-open-rare' : 'container-open',
          pos: [...c.pos],
        });
      } else if (!c.opening.done) {
        if (c.opening.progress > state.progress + PROGRESS_EPS) {
          if (ratchetBucket(c.opening.progress) > ratchetBucket(state.lastRatchetProgress)) {
            commands.push({
              kind: 'spatial',
              id: 'container-ratchet',
              pos: [...c.pos],
              rate: 0.94 + c.opening.progress * 0.30,
            });
            state.lastRatchetProgress = c.opening.progress;
          }
        } else if (c.opening.progress < state.progress - PROGRESS_EPS) {
          state.lastRatchetProgress = Math.min(state.lastRatchetProgress, c.opening.progress);
        }
      }
      state.progress = c.opening.progress;
      state.done = c.opening.done;
    }

    prev.bagItems = snapshotBag(dive);
    prev.dropCount = dive.dropCount;
    prev.damageTaken = dive.damageTaken;
    prev.full = dive.full;
    return commands;
  }

  return { step, reset };
}
