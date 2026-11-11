import { Context, inspectPluginFiber, type Plugin } from '@forgeax/engine/plugin';
import { expect, it } from 'vitest';
import { camera } from '../camera/camera.pack.ts';
import { player } from '../player/player.pack.ts';
import { ui } from '../ui/ui.pack.ts';
import { scene } from '../world/world.pack.ts';
for (const [plugin, missing, config] of [
  [camera, 'salvagePlayer', {}], [player, 'physics', {}],
  [scene, 'physics', { scene: '00000000-0000-4000-8000-000000000001', children: [] }],
  [ui, 'assets', {}],
] as [Plugin, string, unknown][]) {
  it(`defers ${String(plugin.name)} until ${missing} is available`, async () => {
    const ctx = new Context();
    for (const service of ['world', 'gameHost', 'salvagePlayer', 'gameScene', 'physics', 'assets', 'pluginPrograms']) {
      if (service !== missing && !(plugin === player && service === 'salvagePlayer') && !(plugin === scene && service === 'gameScene'))
        ctx.provide(service, {} as never);
    }
    try {
      const fork = ctx.plugin(plugin, config);
      await fork.await();
      expect(inspectPluginFiber(fork.ctx.fiber)).toMatchObject({ state: 'pending', missingServices: [missing] });
      await fork.dispose();
    } finally { await ctx.fiber.dispose(); }
  });
}
