import { describe, expect, it } from 'vitest';
import { parseAudioSettings } from '../save-store.ts';

describe('saved audio settings', () => {
  it('defaults to full volume for missing and malformed saves', () => {
    for (const saved of [null, {}, 'broken', { audio: null }, { audio: { music: '0.3', sfx: true } }]) {
      expect(parseAudioSettings(saved)).toEqual({ music: 1, sfx: 1 });
    }
  });

  it('retains valid values, including mute, and defaults each invalid bus independently', () => {
    expect(parseAudioSettings({ audio: { music: 0, sfx: 0.72 } })).toEqual({ music: 0, sfx: 0.72 });
    for (const invalid of [-0.01, 1.01, NaN, Infinity]) {
      expect(parseAudioSettings({ audio: { music: invalid, sfx: 0 } })).toEqual({ music: 1, sfx: 0 });
    }
  });
});
