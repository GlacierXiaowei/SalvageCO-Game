import { describe, expect, it } from 'vitest';
import { createInputSnapshot, INPUT_SNAPSHOT_RESOURCE_KEY } from '@forgeax/engine/input';
import { AmbientOcclusion, Camera, CameraView } from '@forgeax/engine/render';
import { camera } from '../../camera/camera.pack.ts';
import player from '../../player/player.ts';
import { makeScene } from '../../scene.pack.ts';
import { volumeToBusGain } from '../../../src/data/sounds.ts';
import { pluginFixture } from '../../shared/__tests__/plugin-fixture.ts';
import { parseAudioSettings, parseUserSettings } from '../save-store.ts';

describe('saved audio settings', () => {
  it('defaults both buses to 75% for missing and malformed saves', () => {
    for (const saved of [null, {}, 'broken', { audio: null }, { audio: { music: '0.3', sfx: true } }]) {
      expect(parseAudioSettings(saved)).toEqual({ music: 0.75, sfx: 0.75 });
    }
  });

  it('retains valid values, including mute, and defaults each invalid bus independently', () => {
    expect(parseAudioSettings({ audio: { music: 0, sfx: 0.72 } })).toEqual({ music: 0, sfx: 0.72 });
    for (const invalid of [-0.01, 1.01, NaN, Infinity]) {
      expect(parseAudioSettings({ audio: { music: invalid, sfx: 0 } })).toEqual({ music: 0.75, sfx: 0 });
    }
  });
  it('maps mute, default and maximum to the requested native gains', () => {
    expect([0, 0.375, 0.75, 0.875, 1].map(volumeToBusGain)).toEqual([0, 0.5, 1, 1.125, 1.25]);
  });
});

describe('saved user settings (audio + graphics)', () => {
  it('defaults renderShortSide to 1080 for legacy audio-only and malformed saves', () => {
    for (const saved of [
      null,
      {},
      'broken',
      { audio: { music: 0.4, sfx: 0.9 } },
      { graphics: null },
      { graphics: { renderShortSide: '720P' } },
      { graphics: { renderShortSide: 900 } },
      { graphics: { renderShortSide: -720 } },
    ]) {
      expect(parseUserSettings(saved).graphics).toEqual({ renderShortSide: 1080 });
    }
    expect(parseUserSettings({ audio: { music: 0.4, sfx: 0.9 } })).toEqual({
      audio: { music: 0.4, sfx: 0.9 },
      graphics: { renderShortSide: 1080 },
    });
  });

  it('retains valid renderShortSide presets 720, 1080, and 0 (uncapped)', () => {
    for (const preset of [720, 1080, 0] as const) {
      expect(parseUserSettings({ graphics: { renderShortSide: preset } })).toEqual({
        audio: { music: 0.75, sfx: 0.75 },
        graphics: { renderShortSide: preset },
      });
    }
  });
});

describe('CameraView renderShortSide sync', () => {
  it('defaults scene camera to 1080P and syncs render-scale messages onto CameraView', async () => {
    expect(makeScene().entities.camera.components.CameraView).toEqual({ maxRenderShortSide: 1080 });

    const { world, ctx, assets, entity } = await pluginFixture();
    world.components.register(Camera).unwrap();
    world.components.register(CameraView).unwrap();
    world.components.register(AmbientOcclusion).unwrap();
    const camEntity = entity('camera');
    world.addComponent(camEntity, { component: Camera, data: {} }).unwrap();
    world.insertResource(INPUT_SNAPSHOT_RESOURCE_KEY, createInputSnapshot());
    world.insertResource('PhysicsWorld', { hasBody: () => false });
    const pair = new MessageChannel();
    ctx.provide('gameHost', { assets, app: { world, assets }, port: pair.port1, setPointerLockAllowed() {} } as never);
    try {
      await ctx.plugin(player).await();
      await ctx.plugin(camera).await();

      expect(world.get(camEntity, CameraView).unwrap().maxRenderShortSide).toBe(1080);

      pair.port2.postMessage({ channel: 'salvage/ui', action: 'render-scale', maxRenderShortSide: 720 });
      await new Promise(resolve => setTimeout(resolve, 10));
      world.update(1 / 30).unwrap();
      expect(world.get(camEntity, CameraView).unwrap().maxRenderShortSide).toBe(720);

      pair.port2.postMessage({ channel: 'salvage/ui', action: 'render-scale', maxRenderShortSide: 0 });
      await new Promise(resolve => setTimeout(resolve, 10));
      world.update(1 / 30).unwrap();
      expect(world.get(camEntity, CameraView).unwrap().maxRenderShortSide).toBe(0);

      pair.port2.postMessage({ channel: 'salvage/ui', action: 'render-scale', maxRenderShortSide: 999 });
      await new Promise(resolve => setTimeout(resolve, 10));
      world.update(1 / 30).unwrap();
      expect(world.get(camEntity, CameraView).unwrap().maxRenderShortSide).toBe(0);
    } finally {
      pair.port1.close();
      pair.port2.close();
      await ctx.fiber.dispose();
    }
  });
});
