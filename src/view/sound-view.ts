import { AUDIO_ENGINE_RESOURCE_KEY, AudioSource, type AudioBackend } from '@forgeax/engine/audio';
import { FixedUpdate, Time, Update, type EntityHandle } from '@forgeax/engine/ecs';
import type { Plugin } from '@forgeax/engine/plugin';
import type { AssetHandle } from '@forgeax/engine/types';
import { AMBIENCE, SOUNDS, type Sound, type SoundId } from '../data/sounds.ts';
import { createStride, fadeToward, soundCues, soundSnapshot, stepStride, type SoundReport } from '../logic/sound-cues.ts';
import type {} from './types.ts';

interface Voice { entity: EntityHandle; until: number }

/**
 * 音效的显示层：每帧比较前后两次状态（src/logic/sound-cues.ts），该响的就生成一个带 AudioSource 的实体，播完删掉。
 * 全部是非空间声（spatialBlend 0），所以不需要 AudioListener。只读状态，不改规则。
 * 引擎的 audioPlugin() 由 DevKit 生成的启动代码装好（AudioSource 组件和 audio-tick 系统）；
 * 它没就绪时（比如适配层测试的最小世界）这里什么都不生成，只照常计数。
 */
export const soundView: Plugin.Object<{ clips: Record<string, string> }> = {
  name: 'salvage/sound-view', inject: ['world', 'assets', 'salvagePlayer'],
  apply(ctx, config) {
    const { world, assets, salvagePlayer: state } = ctx;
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
      yield async () => {
        disposed = true;
        await Promise.all(clips.values());
        for (const clip of loadedClips.values()) assets.release(clip).unwrap();
      };

      const voices = new Map<SoundId, Voice[]>();
      const report: SoundReport = { ready: false, played: {}, live: 0, bed: 0, context: 'unavailable', active: null, error: null };
      state.sound = report;
      yield () => { if (state.sound === report) delete state.sound; };
      let clock = 0, bed: EntityHandle | null = null, level = 0;
      const stride = createStride();
      let before = soundSnapshot(state.session, state), last = state.position;
      const ready = () => world.hasResource(AUDIO_ENGINE_RESOURCE_KEY);

      const playLoaded = (id: SoundId, clip: AssetHandle<'audio'>) => {
        const sound: Sound = SOUNDS[id], rate = sound.rate ?? 1, list = voices.get(id) ?? [];
        voices.set(id, list);
        // 同一种声音叠得太多时停掉最早的那个，而不是吞掉新的这一下。
        while (list.length >= (sound.voices ?? 1)) world.despawn(list.shift()!.entity);
        const entity = world.spawn({ component: AudioSource, data: { clip, playing: true, loop: false,
          volume: sound.volume, playbackRate: rate, spatialBlend: 0, bus: 'sfx' } }).unwrap();
        list.push({ entity, until: clock + sound.seconds / rate + 0.1 });
      };
      const play = (id: SoundId) => {
        report.played[id] = (report.played[id] ?? 0) + 1;
        if (!ready()) return;
        const clip = loadedClips.get(id);
        if (clip !== undefined) playLoaded(id, clip);
        else void requestClip(id).then(loaded => {
          if (!disposed && loaded !== undefined) playLoaded(id, loaded);
        }).catch(error => ctx.logger.error(`Salvage audio could not play ${id}`, error));
      };
      const stopAll = () => {
        for (const list of voices.values()) for (const voice of list) world.despawn(voice.entity);
        voices.clear();
        if (bed !== null) world.despawn(bed);
        bed = null; level = 0;
      };
      yield stopAll;

      /** 水下底噪：只在潜水时循环，进出水淡入淡出；淡到 0 就停掉，不留一个静音的音源。 */
      const updateBed = (dt: number) => {
        level = fadeToward(level, state.sceneReady && (state.session.screen === 'dive' || state.gallery !== null), dt);
        if (!ready()) return;
        const sound: Sound = SOUNDS[AMBIENCE.sound];
        if (level > 0 && bed === null) {
          const clip = loadedClips.get(AMBIENCE.sound);
          if (clip === undefined) { void requestClip(AMBIENCE.sound); return; }
          bed = world.spawn({ component: AudioSource, data: { clip, playing: true, loop: true,
            volume: 0, playbackRate: sound.rate ?? 1, spatialBlend: 0, bus: 'sfx' } }).unwrap();
        }
        if (bed === null) return;
        if (level === 0) { world.despawn(bed); bed = null; return; }
        world.set(bed, AudioSource, { volume: level * sound.volume }).unwrap();
      };

      world.addSystem(Update, {
        name: 'salvage-sound-view', after: [FixedUpdate], queries: [],
        fn() {
          const dt = world.getResource(Time).delta;
          clock += dt;
          const now = soundSnapshot(state.session, state);
          for (const id of soundCues(before, now)) play(id);
          // 脚步只在大厅里有：水里是游，不是走（体素样张预览场景也是水里）。
          const position = state.position;
          const step = now.screen === 'base' && before.screen === 'base' && !state.gallery
            ? stepStride(stride, Math.hypot(position[0] - last[0], position[2] - last[2])) : null;
          if (step) play(step);
          before = now; last = position;
          updateBed(dt);
          let live = 0;
          for (const [id, list] of voices) {
            while (list.length && list[0].until <= clock) world.despawn(list.shift()!.entity);
            if (list.length) live += list.length; else voices.delete(id);
          }
          report.ready = ready(); report.live = live; report.bed = level;
          if (report.ready) {
            const audio = world.getResource<AudioBackend>(AUDIO_ENGINE_RESOURCE_KEY).getState();
            report.context = audio.contextState; report.active = audio.activeSourceCount; report.error = audio.lastError?.code ?? null;
          }
        },
      }).unwrap();
      yield () => world.removeSystem(Update, 'salvage-sound-view').unwrap();
    });
  },
};
