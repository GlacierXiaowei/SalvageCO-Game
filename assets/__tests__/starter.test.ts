import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { AssetGuid } from '@forgeax/engine/pack/guid';
import { AMBIENT_OCCLUSION_ALGORITHMS, AMBIENT_OCCLUSION_QUALITIES, ANTIALIAS_FXAA, BLOOM_DISABLED, TONEMAP_NEUTRAL } from '@forgeax/engine/render';
import { createUiImporter } from '@forgeax/engine/ui/importer';
import { CAMERA_OUTPUT, HEADLAMP, RENDER } from '../../src/data/config.ts';
import game from '../game.pack.ts';
import ui from '../ui/ui.pack.ts';
import geometry from '../geometry.pack.ts';
import { makeScene } from '../scene.pack.ts';
it('preserves native roots and builds real whitebox geometry', async () => {
  const manifest = JSON.parse(await readFile(new URL('../../forge.json', import.meta.url), 'utf8'));
  expect(manifest.roots.engine).toBe(AssetGuid.format(AssetGuid.derive(game.packageId, 'plugin/engine')));
  expect(manifest.roots.frontend).toBe(AssetGuid.format(AssetGuid.derive(ui.packageId, 'plugin/host')));
  const built = await geometry.build(undefined as never);
  expect(built.ok).toBe(true);
  if (built.ok) expect(built.value['mesh/box'].kind).toBe('mesh');
  const scene = makeScene();
  expect(scene.entities.player.components.CharacterController).toMatchObject({ snapToGroundDist: 0 });
  expect(scene.entities.player.components.RigidBody).toMatchObject({ type: 2, gravityScale: 0 });
  expect(scene.entities.camera.components.Camera).toMatchObject({
    antialias: ANTIALIAS_FXAA,
    tonemap: TONEMAP_NEUTRAL,
    exposure: CAMERA_OUTPUT.exposure,
    bloom: BLOOM_DISABLED,
    bloomIntensity: 0,
  });
  expect(scene.entities.sun.components.DirectionalLight).toMatchObject({ ...RENDER.sunShadow, ...RENDER.diveSunShadow });
  expect(scene.entities.headlamp.components.SpotLight).toMatchObject({ castShadow: false, range: HEADLAMP.range });
  const fillLight = scene.entities.headlampFill.components.PointLight as { range: number; intensity: number };
  expect(scene.entities.headlampFill.components.PointLightShadow).toBeUndefined();
  expect(fillLight.intensity).toBe(0);
  expect(fillLight.range).toBeGreaterThanOrEqual(4);
  expect(fillLight.range).toBeLessThanOrEqual(5);
  expect(AMBIENT_OCCLUSION_ALGORITHMS.indexOf(RENDER.ao.algorithm)).toBeGreaterThanOrEqual(0);
  expect(AMBIENT_OCCLUSION_QUALITIES.indexOf(RENDER.ao.quality)).toBeGreaterThanOrEqual(0);
});
it('imports the authored Chinese HUD and all SVG/PNG companions through the engine UI importer', async () => {
  const meta = JSON.parse(await readFile(new URL('../salvage.ui.html.meta.json', import.meta.url), 'utf8'));
  const assetsRoot = new URL('../', import.meta.url);
  const html = await readFile(new URL('../salvage.ui.html', import.meta.url));
  expect(html.toString('utf8')).toContain('data-slot="dive-minimap"');
  const imported = await createUiImporter().import({
    source: 'salvage.ui.html',
    subAssets: meta.subAssets,
    importSettings: meta.importSettings ?? {},
    readSource: async () => ({
      ok: true as const,
      value: new Uint8Array(html),
    }),
    readSibling: async (relPath: string) => {
      const normalized = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
      if (normalized.split('/').includes('..')) {
        throw new Error(`Invalid relative companion path: ${relPath}`);
      }
      const bytes = await readFile(new URL(normalized, assetsRoot));
      return { ok: true as const, value: new Uint8Array(bytes) };
    },
    decodeImage: async () => { throw new Error('UI keeps raw companions'); },
  });
  expect(imported.ok, imported.ok ? undefined : JSON.stringify(imported)).toBe(true);
});
