import { BGM, volumeToBusGain, type BgmId } from '../../src/data/sounds.ts';
import type { BasePage, State } from './guide-view.ts';

export interface BgmAssets {
  preload(): Promise<void>;
  urlFor(id: BgmId): string | undefined;
}

export function createGuideBgm(doc: Document, assets: BgmAssets) {
  const player = createBgmPlayer(doc, assets.urlFor);
  const dive = createDiveMusicTracker();
  function trackFor(state: State | null, page: BasePage): BgmId | null {
    if (state?.gallery || state?.roomLab || state?.combatLab || state?.lobbyPreview) return null;
    if (state?.screen === 'result') return state.settlement ? 'bgm-prep-result' : null;
    if (state?.screen === 'dive') {
      return state.sceneMode === 'dive' && state.sceneReady
        ? dive.update(state.oxygen, !!state.tutorialMode || state.tutorialFlow.isTutorialDive)
        : null;
    }
    if (page === 'start') return 'bgm-title';
    return page === 'prep' ? 'bgm-prep-result' : 'bgm-lobby';
  }
  return {
    ...player,
    preload: assets.preload,
    reveal: (state: State | null, page: BasePage) => player.cutTo(trackFor(state, page)),
    sync(state: State | null, page: BasePage, held: boolean) {
      if (state?.screen !== 'dive') dive.reset();
      if (!held) player.select(trackFor(state, page));
    },
  };
}

export function createDiveMusicTracker() {
  let late = false;
  return {
    update(oxygen: number, tutorial: boolean): BgmId {
      if (!tutorial && oxygen <= BGM['bgm-pursuit'].duration) late = true;
      return late && !tutorial ? 'bgm-pursuit' : 'bgm-exploration';
    },
    reset() { late = false; },
  };
}

interface Voice {
  setGain(value: number): void;
  play(): void;
  stop(): void;
}

interface Track {
  voice: Voice;
  gain: number;
  fade: { from: number; to: number; elapsed: number; duration: number } | null;
}

export function createBgmMixer(open: (id: BgmId) => Voice | undefined) {
  const tracks = new Map<BgmId, Track>();
  let target: BgmId | null = null;
  let unlocked = false;
  let volume = volumeToBusGain(0.75);

  function start(id: BgmId, gain: number) {
    const voice = open(id);
    if (!voice) return;
    const track: Track = { voice, gain, fade: null };
    tracks.set(id, track);
    voice.setGain(gain * volume);
    voice.play();
    return track;
  }

  function sync() {
    if (unlocked && target && !tracks.size) start(target, 1);
  }

  function fade(track: Track, to: number, duration: number) {
    track.fade = { from: track.gain, to, elapsed: 0, duration };
  }

  function stop(id: BgmId, track: Track) {
    track.voice.stop();
    tracks.delete(id);
  }

  return {
    fadeOut(duration: number) {
      target = null;
      for (const [id, track] of tracks) {
        if (duration === 0) {
          track.voice.setGain(0);
          stop(id, track);
        } else if (track.fade?.to !== 0 || track.fade.duration - track.fade.elapsed > duration) {
          fade(track, 0, duration);
        }
      }
    },
    cutTo(id: BgmId | null) {
      target = id;
      for (const [key, track] of tracks) {
        if (key === id) {
          track.fade = null;
          track.gain = 1;
          track.voice.setGain(volume);
        } else {
          track.voice.setGain(0);
          stop(key, track);
        }
      }
      sync();
    },
    select(id: BgmId | null) {
      if (id === target) return;
      const previous = target;
      target = id;
      if (!unlocked) return;
      const outgoing = tracks.get('bgm-exploration');
      if (id === 'bgm-pursuit' && previous === 'bgm-exploration' && outgoing && tracks.size === 1) {
        const incoming = start(id, 0);
        if (incoming) {
          fade(outgoing, 0, 1.5);
          fade(incoming, 1, 1.5);
          return;
        }
      }
      for (const [key, track] of tracks) {
        if (key === id) {
          track.fade = null;
          track.gain = 1;
          track.voice.setGain(volume);
        } else if (track.fade?.to !== 0 || track.fade.duration > 0.6) {
          fade(track, 0, 0.6);
        }
      }
      sync();
    },
    step(dt: number) {
      for (const [id, track] of tracks) {
        const f = track.fade;
        if (!f) continue;
        f.elapsed += dt;
        const t = Math.min(1, f.elapsed / f.duration);
        track.gain = f.from + (f.to - f.from) * t;
        track.voice.setGain(track.gain * volume);
        if (t < 1) continue;
        track.fade = null;
        if (f.to === 0) stop(id, track);
      }
      sync();
    },
    setVolume(value: number) {
      volume = volumeToBusGain(value);
      for (const track of tracks.values()) track.voice.setGain(track.gain * volume);
    },
    unlock() {
      unlocked = true;
      sync();
    },
    get fading() {
      return [...tracks.values()].some(track => track.fade !== null);
    },
    dispose() {
      for (const [id, track] of tracks) stop(id, track);
    },
  };
}

export function createBgmPlayer(doc: Document, urlFor: (id: BgmId) => string | undefined) {
  const win = doc.defaultView! as Window & typeof globalThis;
  const events = ['click', 'keydown', 'touchstart'] as const;
  let context: AudioContext | undefined;
  let disposed = false;
  let frame = 0;
  let lastTime = 0;
  let blockedPlay: (() => void) | undefined;

  const mixer = createBgmMixer(id => {
    const url = urlFor(id);
    if (!url) return;
    const audio = doc.createElement('audio');
    audio.loop = true;
    audio.src = url;
    const source = context!.createMediaElementSource(audio);
    const gain = context!.createGain();
    source.connect(gain).connect(context!.destination);
    let stopped = false;
    const play = () => {
      void audio.play().catch((error: DOMException) => {
        if (stopped || error.name === 'AbortError') return;
        if (error.name === 'NotAllowedError') blockedPlay = play;
        else console.warn('[salvage] BGM playback failed', id, error);
      });
    };
    return {
      play,
      setGain: value => gain.gain.setValueAtTime(value, context!.currentTime),
      stop() {
        stopped = true;
        if (blockedPlay === play) blockedPlay = undefined;
        audio.pause();
        audio.removeAttribute('src');
        audio.load();
        source.disconnect();
        gain.disconnect();
      },
    };
  });

  function tick(now: number) {
    frame = 0;
    mixer.step((now - lastTime) / 1000);
    lastTime = now;
    if (mixer.fading) frame = win.requestAnimationFrame(tick);
  }

  function schedule() {
    if (!frame && mixer.fading) {
      lastTime = win.performance.now();
      frame = win.requestAnimationFrame(tick);
    }
  }

  function unlock() {
    context ??= new win.AudioContext();
    if (context.state !== 'running') {
      void context.resume().catch(error => {
        if (!disposed) console.warn('[salvage] BGM unlock failed', error);
      });
    }
    // Request both context resume and media playback in the trusted gesture.
    mixer.unlock();
    schedule();
    const retry = blockedPlay;
    blockedPlay = undefined;
    retry?.();
  }

  for (const event of events) doc.addEventListener(event, unlock, true);

  return {
    select(id: BgmId | null) {
      mixer.select(id);
      schedule();
    },
    fadeOut(durationMs: number) {
      mixer.fadeOut(durationMs / 1000);
      schedule();
    },
    cutTo: mixer.cutTo,
    setVolume: mixer.setVolume,
    dispose() {
      disposed = true;
      for (const event of events) doc.removeEventListener(event, unlock, true);
      if (frame) win.cancelAnimationFrame(frame);
      mixer.dispose();
      if (context) void context.close();
    },
  };
}

