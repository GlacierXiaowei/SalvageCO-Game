import { expect, it } from 'vitest';
import player from '../player/player.ts';
import { pluginFixture } from '../shared/__tests__/plugin-fixture.ts';
it('releases the read projection and pointer-lock gate when player fiber ends', async () => {
  const { world, ctx, assets } = await pluginFixture();
  let reads = 0;
  let gate = false;
  // 真实游戏里物理插件先于玩家插件就绪；这里与 look-input 测试一样提供无刚体的替身。
  world.insertResource('PhysicsWorld', { hasBody: () => false });
  ctx.provide('gameHost', {
    assets, app: { world, assets },
    setPointerLockAllowed: (allowed: boolean) => { gate = allowed; },
    gameProjection: { registerRead: () => { reads++; return () => { reads--; }; } },
  } as never);
  try {
    const fork = ctx.plugin(player);
    await fork.await();
    expect(reads).toBe(1);
    // 新版 2D 大厅不锁鼠；进入潜水才开启 Pointer Lock，结算关门。
    expect(gate).toBe(false);
    const state = ctx.salvagePlayer;
    expect(state.begin('C')).toBe(true);
    expect(gate).toBe(true);
    state.phase = 'success';
    state.session.screen = 'result';
    world.update(1 / 60).unwrap();
    expect(gate).toBe(false);
    await fork.dispose();
    expect(reads).toBe(0);
    expect(gate).toBe(false);
  } finally { await ctx.fiber.dispose(); }
});
