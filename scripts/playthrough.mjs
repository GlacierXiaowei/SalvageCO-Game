import assert from 'node:assert/strict';

// Real keyboard/mouse input only. Read projection never exposes hidden contents or write actions.
/** @param {import('@forgeax/engine/devkit').PlayContext} play */
export default async function playthrough(play) {
  let mx = 640, my = 360;
  const opened = [];
  const state = () => play.state('salvage');
  const lock = async () => {
    await play.mouse.click([0.5, 0.5]); mx = 640; my = 360;
    await play.waitFor(s => s.pointerLocked);
  };
  const aim = async (yaw, pitch) => {
    for (let i = 0; i < 3; i++) {
      const s = await state();
      const dyaw = Math.atan2(Math.sin(yaw - s.yaw), Math.cos(yaw - s.yaw));
      const dpitch = pitch - s.pitch;
      if (Math.abs(dyaw) < 0.006 && Math.abs(dpitch) < 0.006) return;
      mx += dyaw / 0.0025; my -= dpitch / 0.0025;
      await play.page.mouse.move(mx, my);
      await play.advance(0.08);
    }
    const s = await state();
    assert(Math.abs(Math.atan2(Math.sin(yaw - s.yaw), Math.cos(yaw - s.yaw))) < 0.02, 'mouse yaw');
    assert(Math.abs(pitch - s.pitch) < 0.02, 'mouse pitch');
  };
  const lookAt = async pos => {
    const s = await state(), d = pos.map((v, i) => v - s.position[i]);
    await aim(Math.atan2(d[0], -d[2]), Math.atan2(d[1], Math.hypot(d[0], d[2])));
  };
  const travel = async points => {
    await aim(0, 0);
    for (const point of points) for (const axis of [0, 1, 2]) {
      for (let attempt = 0; attempt < 3; attempt++) {
        const s = await state(), delta = point[axis] - s.position[axis];
        if (Math.abs(delta) < 0.22) break;
        assert.equal(s.phase, 'playing');
        const keys = axis === 0 ? ['KeyA', 'KeyD'] : axis === 1 ? ['KeyC', 'Space'] : ['KeyW', 'KeyS'];
        const key = keys[Number(delta > 0)], speed = 3.5 * Math.max(0.4, 1 - Math.max(0, s.kg - 15) * 0.025);
        await play.page.keyboard.down('ShiftLeft');
        await play.page.keyboard.down(key);
        try { await play.advance(Math.abs(delta) / speed, { stepSeconds: 1 / 30 }); }
        finally { await play.page.keyboard.up(key); await play.page.keyboard.up('ShiftLeft'); }
        await play.advance(0.05);
      }
      const after = await state();
      assert(Math.abs(after.position[axis] - point[axis]) < 0.5, `route ${JSON.stringify(point)} axis ${axis}: ${JSON.stringify(after.position)}`);
    }
  };
  const pick = async uid => {
    const before = await state(), item = before.ground.find(i => i.uid === uid);
    assert(item, `ground item ${uid}`);
    await lookAt(item.pos);
    await play.waitFor(s => s.target?.type === 'item' && s.target.id === uid);
    await play.keyboard.press('KeyF');
    const after = await play.waitFor(s => s.bag.items.length === before.bag.items.length + 1);
    assert(!after.ground.some(i => i.uid === uid));
  };
  const open = async id => {
    const s = await state(), c = s.containers.find(c => c.id === id);
    const [x, y, z] = c.pos, lane = y + 1.4;
    // Enter each room through its actual doorway, then look around the ordinary container.
    await travel([[x, lane, 0], [x, lane, 5], [x + 1.8, lane, 5], [x + 1.8, lane, z - 1.5]]);
    const h = c.kind === 'locker' ? 2 : 0.9;
    await lookAt([x, y + h / 2, z]);
    await play.waitFor(s => s.target?.type === 'container' && s.target.id === id);
    if (c.kind === 'small' || c.kind === 'locker') {
      await play.keyboard.press('KeyF');
      await play.advance(c.kind === 'locker' ? 1.6 : 0.6);
    } else {
      await play.page.keyboard.down('KeyF');
      try { await play.advance(c.kind === 'platinum' ? 3.6 : c.kind === 'safe' || c.kind === 'ruby' ? 5.1 : 2.1); }
      finally { await play.page.keyboard.up('KeyF'); }
      await play.advance(0.5);
    }
    const after = await state(), done = after.containers.find(c => c.id === id);
    assert.equal(done.opening.done, true, id);
    assert.equal(done.lid, 1, `${id} lid`);
    assert(after.ground.some(i => i.uid.startsWith(`${id}-`)), `${id} drops`);
    opened.push(c.kind);
    if (c.kind === 'small' || c.kind === 'gold' || c.kind === 'ruby') await play.screenshot(`opened-${c.kind}-physical-loot`);
    const drops = after.ground.filter(i => i.uid.startsWith(`${id}-`));
    const distance = item => Math.hypot(...item.pos.map((v, i) => v - after.position[i]));
    for (const item of drops.sort((a, b) => distance(a) - distance(b))) await pick(item.uid);
    await travel([[x + 1.8, lane, 5], [x, lane, 5], [x, lane, 0]]);
  };
  const dive = async () => {
    await lock();
    await travel([[0, -23.6, 4], [0, -23.6, 0], [0, -30.6, 0]]);
  };
  const extract = async () => {
    const before = await state();
    await play.waitFor(s => s.target?.type === 'boat');
    await play.keyboard.press('KeyF');
    const end = await play.waitFor(s => s.phase === 'success');
    assert.deepEqual(end.bag.items, before.bag.items);
    assert.equal(end.value, before.value);
    assert(end.value > 0);
    return end.value;
  };
  const restart = async () => {
    const seed = (await state()).seed;
    await play.page.getByRole('button', { name: '再次下潜' }).click();
    await play.waitFor(s => s.phase === 'playing' && s.seed !== seed);
    // 结算面板随下一次 HUD 刷新才消失；像玩家一样等它消失，否则锁定点击会落在面板上。
    await play.page.getByRole('button', { name: '再次下潜' }).waitFor({ state: 'hidden' });
    assert.equal((await state()).bag.items.length, 0);
  };
  await play.step('deck-loot-and-small-container', async () => {
    const initial = await state();
    assert.equal(initial.oxygen, 600);
    assert.equal(initial.containers.filter(c => c.test).length, 7);
    await lock();
    await travel([[0, -23.6, 4], [0, -23.6, 7.5]]);
    await lookAt([0, -24.65, 6]);
    await play.screenshot('whitebox-deck-first-loot');
    await pick('loose-0');
    await open('test-small');
  });
  await play.step('bow-holds-and-side-hole', async () => {
    await travel([[0, -23.6, 0], [0, -30.6, 0], [-60, -30.6, 0], [-60, -37.6, 0]]);
    await open('test-bronze');
    await open('test-gold');
    await travel([[-31.5, -37.6, -8], [-30, -37.6, -8], [-30, -37.6, -16], [-30, -20, -16], [0, -20, -16], [0, -20, 2], [0, -1, 2]]);
    await play.keyboard.press('Tab');
    await play.waitFor(s => s.bagOpen);
    await play.screenshot('inventory-real-items');
    const oxygen = (await state()).oxygen;
    await play.advance(2);
    assert((await state()).oxygen < oxygen - 1);
    await play.keyboard.press('Tab');
    await lock();
  });
  const firstValue = await play.step('actual-return-settlement', extract);
  await play.screenshot('success-retained-loot-and-total');
  await play.step('stern-locker-safe-platinum-ruby', async () => {
    await restart(); await dive();
    await travel([[31.5, -30.6, 0]]); await open('test-locker');
    await travel([[80, -30.6, 0]]); await open('test-safe');
    await travel([[60, -30.6, 0], [60, -37.6, 0]]);
    await open('test-platinum'); await open('test-ruby');
    await travel([[60, -37.6, 0], [60, -30.6, 0], [0, -30.6, 0], [0, -23.6, 0], [0, -23.6, 2], [0, -1, 2]]);
    await extract();
  });
  await play.step('oxygen-warning-and-emergency-rescue', async () => {
    await restart(); await lock();
    await travel([[0, -23.6, 4], [0, -23.6, 7.5]]);
    await pick('loose-0');
    await play.keyboard.press('Tab');
    await play.waitFor(s => s.bagOpen);
    await play.advance((await state()).oxygen - 179);
    assert((await state()).oxygen <= 180);
    await play.screenshot('oxygen-return-warning');
    await play.advance(180);
    const failed = await state();
    assert.equal(failed.phase, 'failure');
    assert.equal(failed.bag.items.length, 0);
    assert.equal(failed.value, 0);
    await play.screenshot('rescue-empty-backpack');
  });
  await play.step('reload-retains-playable-scene', async () => {
    await play.reload(); await lock();
    await travel([[0, -23.6, 4], [0, -23.6, 7.5]]);
    await pick('loose-0');
    await play.screenshot('reload-playable-cargo-deck');
  });
  assert.deepEqual([...opened].sort(), ['small', 'locker', 'bronze', 'gold', 'platinum', 'safe', 'ruby'].sort());
  return { opened, firstValue, success: true, rescue: true, actualHoleRoute: true, reloadPickup: true };
}
