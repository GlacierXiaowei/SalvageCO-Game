import { expect, it } from 'vitest';
import { stepDive } from '../../../src/logic/dive.ts';
import { EQUIPMENT_DURABILITY } from '../../../src/logic/equipment-bay.ts';
import { toSave } from '../../../src/logic/save.ts';
import { createNewGame } from '../../../src/logic/session.ts';
import { pluginFixture } from '../../shared/__tests__/plugin-fixture.ts';
import player from '../player.ts';

it.each(['start', 'new-game'] as const)('uses the correct skip preference on %s', async action => {
  const { world, ctx, assets } = await pluginFixture();
  class TestPort extends EventTarget {
    latest!: { tutorialFlow: { skipTutorial: boolean; canEditSkipTutorial: boolean } };
    postMessage(message: typeof this.latest & { channel: string }) {
      if (message.channel === 'salvage/state') this.latest = message;
    }
    start() {}
    send(data: Record<string, unknown>) {
      this.dispatchEvent(new MessageEvent('message', { data: { channel: 'salvage/ui', ...data } }));
    }
  }
  const port = new TestPort();
  world.insertResource('PhysicsWorld', { hasBody: () => false });
  ctx.provide('gameHost', { assets, app: { world, assets }, port, setPointerLockAllowed() {} } as never);
  try {
    await ctx.plugin(player).await();
    const { session } = ctx.salvagePlayer;
    port.send({ action: 'load', save: toSave(createNewGame(7)) });
    port.send({ action: 'set-skip-tutorial', value: true });
    expect(port.latest.tutorialFlow).toMatchObject({ skipTutorial: true, canEditSkipTutorial: true });
    expect(toSave(session).skipTutorial).toBe(false);
    port.send({ action });
    const skipped = action === 'new-game';
    expect(port.latest.tutorialFlow).toMatchObject({ skipTutorial: skipped, canEditSkipTutorial: false });
    expect(toSave(session)).toMatchObject({ skipTutorial: skipped, tutorialDone: skipped });
    expect(session.company.equipment.durability).toEqual(skipped
      ? EQUIPMENT_DURABILITY : { suit: 20, helmet: 20, oxygen: 15 });
    port.send({ action: 'set-skip-tutorial', value: !skipped });
    expect(port.latest.tutorialFlow.skipTutorial).toBe(skipped);
    if (skipped) {
      port.send({ action: 'return-title' });
      expect(port.latest.tutorialFlow).toMatchObject({ skipTutorial: true, canEditSkipTutorial: true });
      port.send({ action: 'set-skip-tutorial', value: false });
      expect(port.latest.tutorialFlow.skipTutorial).toBe(false);
      port.send({ action: 'start' });
      expect(port.latest.tutorialFlow).toMatchObject({ skipTutorial: true, canEditSkipTutorial: false });
      return;
    }

    port.send({ action: 'equipment-buy', pending: ['crowbar', 'lance', 'harpoon', 'repair', null, null, 'goggles', null] });
    const offerId = session.board[0].id;
    port.send({ action: 'select-offer', offerId });
    port.send({ action: 'launch', offerId });
    const dive = ctx.salvagePlayer;
    expect(session.screen).toBe('dive');
    expect(dive.loadout).toEqual(session.company.equipment.carried);
    expect(port.latest.tutorialFlow.canEditSkipTutorial).toBe(false);
    port.send({ action: 'set-skip-tutorial', value: true });
    expect(session.screen).toBe('dive');
    expect(session.skipTutorial).toBe(false);
    port.send({ action: 'tutorial-gate', gates: { allowBag: true, allowNv: true, allowAttack: true, allowSwitch: true } });
    port.send({ action: 'toggle-bag' });
    port.send({ action: 'swap-loadout', from: 6, to: 2 });
    port.send({ action: 'toggle-bag' });
    const pos = dive.position;
    stepDive(dive, 0, pos, null, false, false, { toolSlot: 2, attack: true, attackHeld: true });
    expect(dive.combat.hand).toBe('item');
    expect(dive.nightVisionActive).toBe(true);
    stepDive(dive, 0.2, pos, null, false, false, { attackHeld: true });
    expect(dive.nightVisionActive).toBe(true);
    stepDive(dive, 0.2, pos, null, false, false, { attack: true });
    expect(dive.nightVisionActive).toBe(false);
    expect(dive.combat.emptySwingAt).toBe(-1);
    expect(dive.combat.shotCount).toBe(0);
    expect(dive.combat.pendingStrike).toBeNull();
  } finally {
    await ctx.fiber.dispose();
  }
});
