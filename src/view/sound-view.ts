import { AUDIO_ENGINE_RESOURCE_KEY, AudioSource, type AudioBackend } from '@forgeax/engine/audio';
import { FixedUpdate, Time, Update, type EntityHandle, type World } from '@forgeax/engine/ecs';
import type { Plugin } from '@forgeax/engine/plugin';
import { PROPAGATE_TRANSFORMS_SYSTEM, Transform } from '@forgeax/engine/scene';
import type { AssetHandle } from '@forgeax/engine/types';
import type { Point } from '../data/ship.ts';
import { SOUNDS, type AudioSettings, type SoundId } from '../data/sounds.ts';
import type { ArenaSandbox } from '../logic/monster-arena.ts';
import {
  createEelSlimeTracker,
  eelSpatialVolume,
  SOUND_DURATIONS,
  type AudioBox,
  type EelSlimeActor,
  type EelSlimeSound,
} from '../logic/sound-cues.ts';

export const SOUND_CONTROL_RESOURCE_KEY = 'salvage/sound';

export interface SoundControl {
  playUi(id: SoundId): void;
}

interface UiVoice {
  entity: EntityHandle;
  until: number;
}

interface EelVoice {
  entity: EntityHandle;
  pos: Point;
  volume: number;
}

const UI_VOICES_CAP = 2;

export function setAudioVolume(world: World, audio: AudioSettings): void {
  const backend = world.getResource<AudioBackend>(AUDIO_ENGINE_RESOURCE_KEY);
  backend.setBusVolume('music', audio.music);
  backend.setBusVolume('sfx', audio.sfx);
}

export function playUiSound(world: World, id: SoundId): void {
  if (!world.hasResource(SOUND_CONTROL_RESOURCE_KEY)) return;
  world.getResource<SoundControl>(SOUND_CONTROL_RESOURCE_KEY).playUi(id);
}

/**
 * 音效显示层：常驻挂载于场景宿主。
 * - 局外/局内 UI 音走非定位 2D 播放（spatialBlend: 0）；
 * - 异化电鳗粘液音按个体独立循环，并按三维直线距离与楼板隔挡做空间播放（spatialBlend: 1）。
 */
export const soundView: Plugin.Object<{ clips: Record<SoundId, string> }> = {
  name: 'salvage/sound-view',
  inject: ['world', 'assets'],
  apply(ctx, config) {
    const { world, assets } = ctx;
    if (!assets) throw new Error('Salvage sound view requires assets');

    ctx.effect(function* () {
      const clips = new Map<SoundId, Promise<AssetHandle<'audio'> | undefined>>();
      const loadedClips = new Map<SoundId, AssetHandle<'audio'>>();
      let disposed = false;

      const requestClip = (id: SoundId) => {
        const existing = clips.get(id);
        if (existing) return existing;
        const pending = assets.load(assets.parseGuid(config.clips[id]), 'audio').then(result => {
          const clip = result.unwrap();
          loadedClips.set(id, clip);
          return clip;
        }).catch(error => {
          ctx.logger.error(`Salvage audio could not load ${id}`, error);
          return undefined;
        });
        clips.set(id, pending);
        return pending;
      };

      const ready = () => world.hasResource(AUDIO_ENGINE_RESOURCE_KEY);
      if (ready()) {
        for (const id of Object.keys(SOUNDS) as SoundId[]) {
          void requestClip(id);
        }
      }

      yield async () => {
        disposed = true;
        await Promise.all(clips.values());
        for (const clip of loadedClips.values()) assets.release(clip).unwrap();
      };

      const uiVoices = new Map<SoundId, UiVoice[]>();
      const eelVoices = new Map<string, EelVoice>();
      const pendingEels = new Map<string, { clip: EelSlimeSound; pos: Point; volume: number }>();
      const eelTracker = createEelSlimeTracker();
      let clock = 0;

      const spawnUi = (id: SoundId, clip: AssetHandle<'audio'>) => {
        const list = uiVoices.get(id) ?? [];
        uiVoices.set(id, list);
        while (list.length >= UI_VOICES_CAP) world.despawn(list.shift()!.entity).unwrap();
        const entity = world.spawn({
          component: AudioSource,
          data: { clip, playing: true, loop: false, volume: 1, playbackRate: 1, spatialBlend: 0, bus: 'sfx' },
        }).unwrap();
        list.push({ entity, until: clock + SOUND_DURATIONS[id] + 0.1 });
      };

      const playUi = (id: SoundId) => {
        if (!ready()) return;
        const clip = loadedClips.get(id);
        if (clip !== undefined) {
          spawnUi(id, clip);
          return;
        }
        void requestClip(id).then(loaded => {
          if (!disposed && loaded !== undefined) spawnUi(id, loaded);
        });
      };

      const spawnEel = (id: string, clip: AssetHandle<'audio'>, pos: Point, volume: number) => {
        const prev = eelVoices.get(id);
        if (prev) world.despawn(prev.entity).unwrap();
        const entity = world.spawn(
          { component: Transform, data: { pos: [...pos] } },
          {
            component: AudioSource,
            data: { clip, playing: true, loop: false, volume, playbackRate: 1, spatialBlend: 1, bus: 'sfx' },
          },
        ).unwrap();
        eelVoices.set(id, { entity, pos: [...pos], volume });
      };

      const stopEel = (id: string) => {
        pendingEels.delete(id);
        const voice = eelVoices.get(id);
        if (!voice) return;
        world.despawn(voice.entity).unwrap();
        eelVoices.delete(id);
      };

      const stopAll = () => {
        for (const list of uiVoices.values()) for (const voice of list) world.despawn(voice.entity).unwrap();
        uiVoices.clear();
        for (const voice of eelVoices.values()) world.despawn(voice.entity).unwrap();
        eelVoices.clear();
        pendingEels.clear();
        eelTracker.reset();
      };
      yield stopAll;

      world.insertResource(SOUND_CONTROL_RESOURCE_KEY, { playUi } satisfies SoundControl);
      yield () => { world.removeResource(SOUND_CONTROL_RESOURCE_KEY); };

      world.addSystem(Update, {
        name: 'salvage-sound-view',
        after: [FixedUpdate],
        before: [PROPAGATE_TRANSFORMS_SYSTEM],
        queries: [],
        fn() {
          const dt = world.getResource(Time).delta;
          clock += dt;

          for (const [id, list] of uiVoices) {
            while (list.length && list[0].until <= clock) world.despawn(list.shift()!.entity).unwrap();
            if (!list.length) uiVoices.delete(id);
          }

          if (!ready()) return;

          const sandbox = world.hasResource('salvage/combat-lab')
            ? world.getResource<Record<string, unknown>>('salvage/combat-lab')
            : undefined;
          const arena = sandbox && 'arena' in sandbox ? (sandbox as unknown as ArenaSandbox) : undefined;
          const eels: EelSlimeActor[] = [];
          const eelPos = new Map<string, Point>();
          let listener: Point = [0, 0, 0];
          let solids: readonly AudioBox[] = [];

          if (arena) {
            listener = arena.position;
            solids = arena.layout.solids;
            for (const t of arena.targets) {
              if (t.monster?.kind !== 'eel') continue;
              const alive = t.hp > 0 && t.monster.phase !== 'dead';
              const brain = arena.arena.ship?.brains.get(t.id);
              const chasing = alive && arena.arena.mode === 'active'
                && (brain ? brain.phase === 'chase' : t.monster.phase !== 'idle');
              eels.push({ id: t.id, pos: t.pos, alive, hp: t.hp, chasing });
              if (alive) eelPos.set(t.id, t.pos);
            }
          }

          for (const cmd of eelTracker.step(dt, eels)) {
            if (cmd.kind === 'stop') {
              stopEel(cmd.id);
              continue;
            }
            const volume = eelSpatialVolume(listener, cmd.pos, solids);
            const clip = loadedClips.get(cmd.clip);
            if (clip !== undefined) {
              pendingEels.delete(cmd.id);
              spawnEel(cmd.id, clip, cmd.pos, volume);
            } else {
              stopEel(cmd.id);
              const token = { clip: cmd.clip, pos: cmd.pos, volume };
              pendingEels.set(cmd.id, token);
              void requestClip(cmd.clip).then(loaded => {
                if (disposed || loaded === undefined) return;
                const current = pendingEels.get(cmd.id);
                if (current !== token) return;
                pendingEels.delete(cmd.id);
                spawnEel(cmd.id, loaded, current.pos, current.volume);
              });
            }
          }

          for (const [id, pending] of pendingEels) {
            const pos = eelPos.get(id);
            if (!pos) continue;
            pending.pos = pos;
            pending.volume = eelSpatialVolume(listener, pos, solids);
          }

          for (const [id, voice] of eelVoices) {
            const pos = eelPos.get(id);
            if (!pos) continue;
            if (pos[0] !== voice.pos[0] || pos[1] !== voice.pos[1] || pos[2] !== voice.pos[2]) {
              world.set(voice.entity, Transform, { pos: [...pos] }).unwrap();
              voice.pos = [...pos];
            }
            const nextVol = eelSpatialVolume(listener, pos, solids);
            if (Math.abs(nextVol - voice.volume) > 1e-4) {
              world.set(voice.entity, AudioSource, { volume: nextVol }).unwrap();
              voice.volume = nextVol;
            }
          }
        },
      }).unwrap();
      yield () => world.removeSystem(Update, 'salvage-sound-view').unwrap();
    });
  },
};
