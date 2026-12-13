import { describe, expect, it, vi } from 'vitest';
import { BGM, type BgmId } from '../../../src/data/sounds.ts';
import { createBgmMixer, createBgmPlayer, createDiveMusicTracker } from '../bgm-player.ts';

function fixture() {
  const playing = new Set<BgmId>();
  const gains = new Map<BgmId, number>();
  const events: string[] = [];
  const mixer = createBgmMixer(id => ({
    setGain: value => { gains.set(id, value); },
    play() { playing.add(id); events.push('play ' + id); },
    stop() { playing.delete(id); events.push('stop ' + id); },
  }));
  return { mixer, playing, gains, events };
}

describe('BGM mixer', () => {
  it('starts only the newest scene at full gain on audio unlock', () => {
    const { mixer, events, gains } = fixture();
    mixer.select('bgm-title');
    mixer.select('bgm-lobby');
    expect(events).toEqual([]);
    mixer.unlock();
    mixer.select('bgm-lobby');
    expect(events).toEqual(['play bgm-lobby']);
    expect(gains.get('bgm-lobby')).toBe(1);
  });

  it('completes a 600 ms fade before starting the latest destination without a fade-in', () => {
    const { mixer, events, gains, playing } = fixture();
    mixer.unlock();
    mixer.select('bgm-title');
    mixer.select(null);
    mixer.step(0.3);
    expect(gains.get('bgm-title')).toBeCloseTo(0.5);
    mixer.select('bgm-lobby');
    mixer.step(0.2);
    mixer.select('bgm-prep-result');
    expect(playing).toEqual(new Set(['bgm-title']));
    mixer.step(0.1);
    expect(events).toEqual(['play bgm-title', 'stop bgm-title', 'play bgm-prep-result']);
    expect(gains.get('bgm-prep-result')).toBe(1);
  });

  it('crossfades exploration and pursuit for 1500 ms, multiplying both by the live volume', () => {
    const { mixer, gains, playing } = fixture();
    mixer.unlock();
    mixer.select('bgm-exploration');
    mixer.select('bgm-pursuit');
    expect(gains.get('bgm-pursuit')).toBe(0);
    mixer.step(0.75);
    mixer.setVolume(1);
    expect(gains.get('bgm-exploration')).toBeCloseTo(0.625);
    expect(gains.get('bgm-pursuit')).toBeCloseTo(0.625);
    mixer.step(0.75);
    expect(playing).toEqual(new Set(['bgm-pursuit']));
    expect(gains.get('bgm-pursuit')).toBe(1.25);
  });

  it('holds silence through gesture unlock until the route reveal selects its actual track', () => {
    const { mixer, events, gains } = fixture();
    mixer.select('bgm-prep-result');
    mixer.fadeOut(0.3);
    mixer.unlock();
    expect(events).toEqual([]);
    mixer.cutTo('bgm-exploration');
    expect(events).toEqual(['play bgm-exploration']);
    expect(gains.get('bgm-exploration')).toBe(1);
  });

  it('finishes an interrupted crossfade within 600 ms', () => {
    const { mixer, playing, events } = fixture();
    mixer.unlock();
    mixer.select('bgm-exploration');
    mixer.select('bgm-pursuit');
    mixer.step(0.5);
    mixer.select('bgm-prep-result');
    mixer.step(0.599);
    expect(playing.has('bgm-prep-result')).toBe(false);
    mixer.step(0.001);
    expect(playing).toEqual(new Set(['bgm-prep-result']));
    mixer.select(null);
    mixer.step(0.6);
    expect(playing.size).toBe(0);
    expect(events.at(-1)).toBe('stop bgm-prep-result');
  });
});

it('plays on the first gesture and keeps playing through visibility and focus changes', () => {
  const audio = { play: vi.fn(async () => {}), pause: vi.fn(), load() {}, removeAttribute() {} };
  const source = { connect: () => gain, disconnect() {} };
  const gain = { gain: { setValueAtTime: vi.fn() }, connect() {}, disconnect() {} };
  const doc = Object.assign(new EventTarget(), {
    hidden: false,
    createElement: () => audio,
    defaultView: class {},
  });
  const window = Object.assign(new EventTarget(), {
    AudioContext: class {
      state = 'suspended';
      currentTime = 0;
      destination = {};
      resume = vi.fn(async () => { this.state = 'running'; });
      createMediaElementSource = () => source;
      createGain = () => gain;
      async close() {}
    },
  });
  const player = createBgmPlayer(Object.assign(doc, { defaultView: window }) as unknown as Document, () => 'blob:track');
  player.select('bgm-title');
  expect(audio.play).not.toHaveBeenCalled();
  doc.dispatchEvent(new Event('click'));
  expect(audio.play).toHaveBeenCalledOnce();
  doc.hidden = true;
  doc.dispatchEvent(new Event('visibilitychange'));
  window.dispatchEvent(new Event('blur'));
  doc.hidden = false;
  doc.dispatchEvent(new Event('visibilitychange'));
  window.dispatchEvent(new Event('focus'));
  expect(audio.pause).not.toHaveBeenCalled();
  expect(audio.play).toHaveBeenCalledOnce();
  player.dispose();
});

it('uses actual remaining oxygen, latches once per dive and skips tutorial dives', () => {
  const tracker = createDiveMusicTracker();
  const threshold = BGM['bgm-pursuit'].duration;
  expect(tracker.update(threshold + 0.001, false)).toBe('bgm-exploration');
  expect(tracker.update(threshold, true)).toBe('bgm-exploration');
  expect(tracker.update(threshold, false)).toBe('bgm-pursuit');
  expect(tracker.update(threshold + 50, false)).toBe('bgm-pursuit');
  tracker.reset();
  expect(tracker.update(threshold + 50, false)).toBe('bgm-exploration');
});
