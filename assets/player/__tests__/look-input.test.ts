import { expect, it } from 'vitest';
import { Update } from '@forgeax/engine/ecs';
import { createInputSnapshot, INPUT_SNAPSHOT_RESOURCE_KEY, INPUT_BACKEND_KEY, InputFrameStartScan, type InputBackendSample } from '@forgeax/engine/input';
import { Transform } from '@forgeax/engine/scene';
import { TUNING } from '../../../src/data/config.ts';
import { closePanel, openPanel } from '../../../src/logic/session.ts';
import { pluginFixture } from '../../shared/__tests__/plugin-fixture.ts';
import { camera } from '../../camera/camera.pack.ts';
import player from '../player.ts';

// Real game plugins and Engine scheduler; physical-device input is a separate check.
it.each([1 / 120, 1 / 30, 0.1])('consumes each Engine look delta once at dt=%s', async dt => {
  const { world, ctx, assets, entity } = await pluginFixture();
  world.insertResource(INPUT_SNAPSHOT_RESOURCE_KEY, createInputSnapshot());
  let sample: InputBackendSample = { downKeys: new Set(), upKeys: new Set(),
    buttons: [false, false, false], movementX: 0, movementY: 0, wheelDelta: 0,
    focused: true, pointerLocked: true };
  world.insertResource(INPUT_BACKEND_KEY, { sample: () => {
    const current = sample;
    sample = { ...sample, movementX: 0, movementY: 0 };
    return current;
  } });
  world.addSystem(Update, InputFrameStartScan).unwrap();
  world.insertResource('PhysicsWorld', { hasBody: () => false });
  ctx.provide('gameHost', { assets, app: { world, assets }, setPointerLockAllowed() {} } as never);
  try {
    await ctx.plugin(player).await();
    await ctx.plugin(camera).await();
    const state = ctx.salvagePlayer;
    const step = async (x: number, y: number, locked = true) => {
      sample = { ...sample, movementX: x, movementY: y, pointerLocked: locked };
      world.update(dt).unwrap();
    };
    // 没锁定鼠标时，大厅里移动鼠标不转视角。
    await step(500, 500, false);
    expect(state.yaw).toBe(0);
    expect(state.pitch).toBe(0);
    // 大厅是第一人称：锁定后鼠标转视角，和潜水时同一套积分。
    await step(40, -20);
    expect(state.yaw).toBeCloseTo(0.1);
    expect(state.pitch).toBeCloseTo(0.05);
    // 公告板或装备台面板打开时是鼠标界面，视角不动。
    expect(openPanel(state.session, 'board')).toBe(true);
    await step(500, 500);
    expect(state.yaw).toBeCloseTo(0.1);
    expect(state.pitch).toBeCloseTo(0.05);
    closePanel(state.session);
    expect(state.begin('C')).toBe(true);
    expect(state.yaw).toBe(0);
    expect(state.pitch).toBe(TUNING.initialPitch);
    await step(40, -20);
    expect(state.yaw).toBeCloseTo(0.1);
    expect(state.pitch).toBeCloseTo(TUNING.initialPitch + 0.05);
    const pose = Array.from(world.get(entity('camera'), Transform).unwrap().quat);
    for (let i = 0; i < 10; i++) await step(0, 0);
    expect(state.yaw).toBeCloseTo(0.1);
    expect(state.pitch).toBeCloseTo(TUNING.initialPitch + 0.05);
    expect(Array.from(world.get(entity('camera'), Transform).unwrap().quat)).toEqual(pose);
    await step(-40, 20);
    expect(state.yaw).toBeCloseTo(0);
    expect(state.pitch).toBeCloseTo(TUNING.initialPitch);
    await step(500, 500, false);
    await step(0, 0);
    expect(state.yaw).toBeCloseTo(0);
    expect(state.pitch).toBeCloseTo(TUNING.initialPitch);
    state.bagOpen = true;
    await step(500, 500);
    expect(state.yaw).toBeCloseTo(0);
    expect(state.pitch).toBeCloseTo(TUNING.initialPitch);
  } finally { await ctx.fiber.dispose(); }
});
