import assert from 'node:assert/strict';

/** Continuous trusted browser input; no direct writes to the game state. */
export default async function lookCheck(play) {
  await play.mouse.click([0.5, 0.5]);
  await play.waitFor(s => s.pointerLocked);
  // 锁定请求必须经过原始输入包装；'adjusted' 表示浏览器不支持原始输入而回退。
  const lockMode = await play.page.evaluate(() => document.querySelector('canvas')?.dataset.mouseLock ?? null);
  assert(lockMode === 'raw' || lockMode === 'adjusted', `pointer lock bypassed the raw-input wrapper: ${lockMode}`);
  let x = 640, y = 360;
  const samples = [];
  for (const [dx, dy] of [[120, 0], [-120, 0], [0, -120], [0, 120], [480, 0], [-480, 0], [0, -480], [0, 480]]) {
    const before = await play.state();
    x += dx; y += dy;
    await play.page.mouse.move(x, y, { steps: 24 });
    const expectedYaw = before.yaw + dx * 0.0025;
    const expectedPitch = Math.max(-1.48, Math.min(1.48, before.pitch - dy * 0.0025));
    const after = await play.waitFor(s => Math.abs(s.yaw - expectedYaw) < 0.006 && Math.abs(s.pitch - expectedPitch) < 0.006);
    await play.advance(0.2);
    const idle = await play.state();
    assert(Math.abs(idle.yaw - after.yaw) < 0.006, 'no continued yaw after stopping the mouse');
    assert(Math.abs(idle.pitch - after.pitch) < 0.006, 'no continued pitch after stopping the mouse');
    samples.push({ dx, dy, yaw: idle.yaw, pitch: idle.pitch });
  }
  await play.keyboard.press('Tab');
  await play.waitFor(s => s.bagOpen && !s.pointerLocked);
  const unlocked = await play.state();
  await play.page.mouse.move(300, 200, { steps: 12 });
  await play.advance(0.2);
  assert.equal((await play.state()).yaw, unlocked.yaw);
  assert.equal((await play.state()).pitch, unlocked.pitch);
  await play.keyboard.press('Tab');
  await play.mouse.click([0.5, 0.5]);
  await play.waitFor(s => s.pointerLocked);
  const relocked = await play.state();
  assert.equal(relocked.yaw, unlocked.yaw);
  assert.equal(relocked.pitch, unlocked.pitch);
  await play.page.mouse.move(700, 360, { steps: 12 });
  await play.waitFor(s => Math.abs(s.yaw - relocked.yaw - 0.15) < 0.006 && Math.abs(s.pitch - relocked.pitch) < 0.006);
  await play.screenshot('look-continuous-axes-and-relock');
  return { lockMode, samples, axesIndependent: true, stationaryAfterStop: true, relockNoJump: true };
}
