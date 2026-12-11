import { AUDIO_ENGINE_RESOURCE_KEY, AudioSource, type AudioBackend } from '@forgeax/engine/audio';
import { FixedUpdate, Time, Update, type EntityHandle, type World } from '@forgeax/engine/ecs';
import type { Plugin } from '@forgeax/engine/plugin';
import { PROPAGATE_TRANSFORMS_SYSTEM, Transform } from '@forgeax/engine/scene';
import type { AssetHandle } from '@forgeax/engine/types';
import type { Point } from '../data/ship.ts';
import { SOUNDS, type AudioSettings, type SoundId } from '../data/sounds.ts';
import type { CombatSandbox } from '../logic/combat-sandbox.ts';
import type { ArenaSandbox } from '../logic/monster-arena.ts';
import {
  createEelSlimeTracker,
  eelSpatialVolume,
  SOUND_DURATIONS,
  type AudioBox,
  type EelSlimeActor,
  type EelSlimeSound,
} from '../logic/sound-cues.ts';
import { createCombatAudioTracker } from './combat-audio.ts';
import { createDiveAudioTracker } from './dive-audio.ts';
import type { SalvagePlayer } from './types.ts';

export const SOUND_CONTROL_RESOURCE_KEY = 'salvage/sound';

export interface LoopOptions {
  readonly pos?: Point;
  readonly spatial?: boolean;
  readonly volume?: number;
  readonly playbackRate?: number;
}

export interface SoundControl {
  playUi(id: SoundId, playbackRate?: number): void;
  playSpatial(id: SoundId, pos: Point, volume?: number, playbackRate?: number): void;
  setLoop(key: string, id: SoundId | null, opts?: LoopOptions): void;
}

interface TimedVoice {
  entity: EntityHandle;
  until: number;
}

interface LoopVoice {
  id: SoundId;
  entity: EntityHandle;
  spatial: boolean;
  pos: Point;
  volume: number;
  rate: number;
}

interface PendingLoop {
  id: SoundId;
  spatial: boolean;
  pos: Point;
  volume: number;
  rate: number;
}

interface EelVoice {
  entity: EntityHandle;
  pos: Point;
  volume: number;
}

const UI_VOICES_CAP = 4;
const SPATIAL_VOICES_CAP = 16;

export function setAudioVolume(world: World, audio: AudioSettings): void {
  const backend = world.getResource<AudioBackend>(AUDIO_ENGINE_RESOURCE_KEY);
  backend.setBusVolume('music', audio.music);
  backend.setBusVolume('sfx', audio.sfx);
}

export function playUiSound(world: World, id: SoundId, playbackRate = 1): void {
  if (!world.hasResource(SOUND_CONTROL_RESOURCE_KEY)) return;
  world.getResource<SoundControl>(SOUND_CONTROL_RESOURCE_KEY).playUi(id, playbackRate);
}

export function playSpatialSound(world: World, id: SoundId, pos: Point, volume = 1, playbackRate = 1): void {
  if (!world.hasResource(SOUND_CONTROL_RESOURCE_KEY)) return;
  world.getResource<SoundControl>(SOUND_CONTROL_RESOURCE_KEY).playSpatial(id, pos, volume, playbackRate);
}

export function setLoopSound(world: World, key: string, id: SoundId | null, opts?: LoopOptions): void {
  if (!world.hasResource(SOUND_CONTROL_RESOURCE_KEY)) return;
  world.getResource<SoundControl>(SOUND_CONTROL_RESOURCE_KEY).setLoop(key, id, opts);
}

/**
 * 音效显示层：常驻挂载于场景宿主。
 * - 局外/局内 UI 音走非定位 2D 播放（spatialBlend: 0）；
 * - 门、武器、道具与怪物音走三维声源或循环管理；
 * - 异化电鳗粘液音按个体独立循环，并按三维直线距离与楼板隔挡做空间播放（spatialBlend: 1）。
 */
export const soundView: Plugin.Object<{ clips: Record<SoundId, string> }> = {
  name: 'salvage/sound-view',
  inject: ['world', 'assets', 'gameHost'],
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
      const port = ctx.gameHost?.port;
      const receive = async (event: MessageEvent) => {
        if (event.data?.channel !== 'salvage/ui' || event.data.action !== 'audio-preload') return;
        if (ready()) await Promise.all((Object.keys(SOUNDS) as SoundId[]).map(requestClip));
        // BGM preload belongs here once a music asset is registered.
        if (!disposed) port?.postMessage({ channel: 'salvage/audio-preloaded' });
      };
      port?.addEventListener('message', receive);
      yield () => port?.removeEventListener('message', receive);

      yield async () => {
        disposed = true;
        await Promise.all(clips.values());
        for (const clip of loadedClips.values()) assets.release(clip).unwrap();
      };

      const uiVoices = new Map<SoundId, TimedVoice[]>();
      const spatialVoices: TimedVoice[] = [];
      const loopVoices = new Map<string, LoopVoice>();
      const pendingLoops = new Map<string, PendingLoop>();
      const eelVoices = new Map<string, EelVoice>();
      const pendingEels = new Map<string, { clip: EelSlimeSound; pos: Point; volume: number }>();
      const eelTracker = createEelSlimeTracker();
      const diveAudio = createDiveAudioTracker();
      const combatAudio = createCombatAudioTracker();
      let clock = 0;

      const spawnUi = (id: SoundId, clip: AssetHandle<'audio'>, playbackRate: number) => {
        const list = uiVoices.get(id) ?? [];
        uiVoices.set(id, list);
        while (list.length >= UI_VOICES_CAP) world.despawn(list.shift()!.entity).unwrap();
        const rate = Math.max(0.25, playbackRate);
        const entity = world.spawn({
          component: AudioSource,
          data: { clip, playing: true, loop: false, volume: 1, playbackRate: rate, spatialBlend: 0, bus: 'sfx' },
        }).unwrap();
        list.push({ entity, until: clock + SOUND_DURATIONS[id] / rate + 0.1 });
      };

      const playUi = (id: SoundId, playbackRate = 1) => {
        if (!ready()) return;
        const clip = loadedClips.get(id);
        if (clip !== undefined) {
          spawnUi(id, clip, playbackRate);
          return;
        }
        void requestClip(id).then(loaded => {
          if (!disposed && loaded !== undefined) spawnUi(id, loaded, playbackRate);
        });
      };

      const spawnSpatial = (id: SoundId, clip: AssetHandle<'audio'>, pos: Point, volume: number, playbackRate: number) => {
        while (spatialVoices.length >= SPATIAL_VOICES_CAP) world.despawn(spatialVoices.shift()!.entity).unwrap();
        const rate = Math.max(0.25, playbackRate);
        const entity = world.spawn(
          { component: Transform, data: { pos: [...pos] } },
          {
            component: AudioSource,
            data: { clip, playing: true, loop: false, volume, playbackRate: rate, spatialBlend: 1, bus: 'sfx' },
          },
        ).unwrap();
        spatialVoices.push({ entity, until: clock + SOUND_DURATIONS[id] / rate + 0.1 });
      };

      const playSpatial = (id: SoundId, pos: Point, volume = 1, playbackRate = 1) => {
        if (!ready()) return;
        const clip = loadedClips.get(id);
        if (clip !== undefined) {
          spawnSpatial(id, clip, pos, volume, playbackRate);
          return;
        }
        const snapPos: Point = [...pos];
        void requestClip(id).then(loaded => {
          if (!disposed && loaded !== undefined) spawnSpatial(id, loaded, snapPos, volume, playbackRate);
        });
      };

      const stopLoop = (key: string) => {
        pendingLoops.delete(key);
        const voice = loopVoices.get(key);
        if (!voice) return;
        world.despawn(voice.entity).unwrap();
        loopVoices.delete(key);
      };

      const spawnLoop = (key: string, pending: PendingLoop, clip: AssetHandle<'audio'>) => {
        stopLoop(key);
        const audioData = {
          clip,
          playing: true,
          loop: true,
          volume: pending.volume,
          playbackRate: pending.rate,
          spatialBlend: pending.spatial ? 1 : 0,
          bus: 'sfx' as const,
        };
        const entity = pending.spatial
          ? world.spawn({ component: Transform, data: { pos: [...pending.pos] } }, { component: AudioSource, data: audioData }).unwrap()
          : world.spawn({ component: AudioSource, data: audioData }).unwrap();
        loopVoices.set(key, {
          id: pending.id,
          entity,
          spatial: pending.spatial,
          pos: [...pending.pos],
          volume: pending.volume,
          rate: pending.rate,
        });
      };

      const setLoop = (key: string, id: SoundId | null, opts: LoopOptions = {}) => {
        if (id === null) {
          stopLoop(key);
          return;
        }
        const spatial = opts.spatial ?? false;
        const pos: Point = opts.pos ?? [0, 0, 0];
        const volume = opts.volume ?? 1;
        const rate = Math.max(0.25, opts.playbackRate ?? 1);
        const existing = loopVoices.get(key);
        if (existing && existing.id === id && existing.spatial === spatial) {
          if (spatial && (pos[0] !== existing.pos[0] || pos[1] !== existing.pos[1] || pos[2] !== existing.pos[2])) {
            world.set(existing.entity, Transform, { pos: [...pos] }).unwrap();
            existing.pos = [...pos];
          }
          if (Math.abs(volume - existing.volume) > 1e-4 || Math.abs(rate - existing.rate) > 1e-4) {
            world.set(existing.entity, AudioSource, { volume, playbackRate: rate }).unwrap();
            existing.volume = volume;
            existing.rate = rate;
          }
          return;
        }
        if (!ready()) return;
        const next: PendingLoop = { id, spatial, pos: [...pos], volume, rate };
        const clip = loadedClips.get(id);
        if (clip !== undefined) {
          spawnLoop(key, next, clip);
          return;
        }
        stopLoop(key);
        pendingLoops.set(key, next);
        void requestClip(id).then(loaded => {
          if (disposed || loaded === undefined) return;
          const current = pendingLoops.get(key);
          if (current !== next) return;
          pendingLoops.delete(key);
          spawnLoop(key, current, loaded);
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
        for (const voice of spatialVoices) world.despawn(voice.entity).unwrap();
        spatialVoices.length = 0;
        for (const voice of loopVoices.values()) world.despawn(voice.entity).unwrap();
        loopVoices.clear();
        pendingLoops.clear();
        for (const voice of eelVoices.values()) world.despawn(voice.entity).unwrap();
        eelVoices.clear();
        pendingEels.clear();
        eelTracker.reset();
        diveAudio.reset();
        combatAudio.reset();
      };
      yield stopAll;

      const control: SoundControl = { playUi, playSpatial, setLoop };
      world.insertResource(SOUND_CONTROL_RESOURCE_KEY, control);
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
          for (let i = spatialVoices.length - 1; i >= 0; i--) {
            if (spatialVoices[i].until <= clock) {
              world.despawn(spatialVoices[i].entity).unwrap();
              spatialVoices.splice(i, 1);
            }
          }

          if (!ready()) return;

          const player = world.hasResource('salvage/player')
            ? world.getResource<SalvagePlayer>('salvage/player')
            : undefined;
          const diveActive = !!player && player.session.screen === 'dive' && !player.roomLab && !player.gallery;
          for (const cmd of diveAudio.step(player ?? null, diveActive)) {
            if (cmd.kind === 'ui') playUi(cmd.id, cmd.rate);
            else playSpatial(cmd.id, cmd.pos, 1, cmd.rate);
          }

          const sandbox = world.hasResource('salvage/combat-lab')
            ? world.getResource<Record<string, unknown>>('salvage/combat-lab')
            : undefined;
          const combatSource = sandbox
            ? (sandbox as unknown as CombatSandbox | ArenaSandbox)
            : diveActive
              ? player!.combat
              : null;
          for (const cmd of combatAudio.step(dt, combatSource, combatSource !== null)) {
            if (cmd.kind === 'ui') playUi(cmd.id, cmd.rate);
            else if (cmd.kind === 'spatial') playSpatial(cmd.id, cmd.pos, cmd.volume, cmd.rate);
            else setLoop(cmd.key, cmd.id, { spatial: cmd.spatial, pos: cmd.pos, volume: cmd.volume });
          }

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
