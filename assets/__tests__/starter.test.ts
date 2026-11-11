import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { AssetGuid } from '@forgeax/engine/pack/guid';
import { createUiImporter } from '@forgeax/engine/ui/importer';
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
});
it('imports the authored Chinese HUD through the engine UI importer', async () => {
  const meta = JSON.parse(await readFile(new URL('../salvage.ui.html.meta.json', import.meta.url), 'utf8'));
  const imported = await createUiImporter().import({
    source: 'salvage.ui.html', subAssets: meta.subAssets, importSettings: {},
    readSource: async () => ({ ok: true as const, value: new TextEncoder().encode(await readFile(new URL('../salvage.ui.html', import.meta.url), 'utf8')) }),
    readSibling: async () => ({ ok: true as const, value: new TextEncoder().encode(await readFile(new URL('../salvage.ui.css', import.meta.url), 'utf8')) }),
    decodeImage: async () => { throw new Error('HUD has no images'); },
  });
  expect(imported.ok, JSON.stringify(imported)).toBe(true);
});
