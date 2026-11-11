import assert from 'node:assert/strict';

// 完整一圈：开场 → 大厅步行 → 公告板接合同 → 装备台买修复器 → 月池下水 → 捡一件 → 游回小船 → 结算 → 回平台 → 重载读档。
// 只用真实键鼠输入；状态只从只读投影读取。运行：pnpm exec forgeax project play scripts/hub-loop.mjs --json
// 会打开一个有界面的浏览器并占用鼠标（Pointer Lock 需要窗口焦点），运行前要得到项目负责人允许。
const HUB = [0, 3, 400];
const hub = p => p.map((v, i) => v + HUB[i]);
const EYE = 1.25, WALK = 3.4, SENS = 0.0025;

/** @param {import('@forgeax/engine/devkit').PlayContext} play */
export default async function hubLoop(play) {
  let mx = 640, my = 360, hubSteps = 0, audio = null, activeInDive = null;
  const state = () => play.state('salvage');
  const lock = async () => {
    await play.mouse.click([0.03, 0.5]); mx = 640; my = 360;
    return play.waitFor(s => s.pointerLocked);
  };
  const aim = async (yaw, pitch) => {
    for (let i = 0; i < 4; i++) {
      const s = await state();
      const dyaw = Math.atan2(Math.sin(yaw - s.yaw), Math.cos(yaw - s.yaw)), dpitch = pitch - s.pitch;
      if (Math.abs(dyaw) < 0.006 && Math.abs(dpitch) < 0.006) return;
      mx += dyaw / SENS; my -= dpitch / SENS;
      await play.page.mouse.move(mx, my);
      await play.advance(0.08);
    }
    const s = await state();
    assert(Math.abs(Math.atan2(Math.sin(yaw - s.yaw), Math.cos(yaw - s.yaw))) < 0.02, `mouse yaw ${s.yaw} -> ${yaw}`);
    assert(Math.abs(pitch - s.pitch) < 0.02, `mouse pitch ${s.pitch} -> ${pitch}`);
  };
  const lookAt = async (pos, eye = 0) => {
    const s = await state(), from = [s.position[0], s.position[1] + eye, s.position[2]];
    const d = pos.map((v, i) => v - from[i]);
    await aim(Math.atan2(d[0], -d[2]), Math.atan2(d[1], Math.hypot(d[0], d[2])));
  };
  const hold = async (keys, seconds) => {
    for (const key of keys) await play.page.keyboard.down(key);
    try { await play.advance(seconds, { stepSeconds: 1 / 30 }); }
    finally { for (const key of keys) await play.page.keyboard.up(key); }
    await play.advance(0.05);
  };
  /** 大厅里走到 (x, z)：面朝 -z，先横移再前后。 */
  const walk = async (x, z) => {
    await aim(0, 0);
    for (const [axis, goal] of [[0, x], [2, z]]) {
      for (let attempt = 0; attempt < 3; attempt++) {
        const delta = goal - (await state()).position[axis];
        if (Math.abs(delta) < 0.15) break;
        const key = axis === 0 ? (delta > 0 ? 'KeyD' : 'KeyA') : (delta > 0 ? 'KeyS' : 'KeyW');
        await hold([key], Math.abs(delta) / WALK);
      }
      const after = await state();
      assert(Math.abs(after.position[axis] - goal) < 0.4, `walk to ${x},${z} axis ${axis}: ${JSON.stringify(after.position)}`);
    }
  };
  /** 水里逐轴游到一串点；加速游，和玩家返航时一样。 */
  const swim = async points => {
    await aim(0, 0);
    for (const point of points) for (const axis of [0, 1, 2]) {
      for (let attempt = 0; attempt < 3; attempt++) {
        const s = await state(), delta = point[axis] - s.position[axis];
        if (Math.abs(delta) < 0.22) break;
        assert.equal(s.phase, 'playing');
        const keys = axis === 0 ? ['KeyA', 'KeyD'] : axis === 1 ? ['KeyC', 'Space'] : ['KeyW', 'KeyS'];
        const sprint = s.stamina > 30 && !s.exhausted;
        await hold(sprint ? ['ShiftLeft', keys[Number(delta > 0)]] : [keys[Number(delta > 0)]],
          Math.min(Math.abs(delta) / (sprint ? 3.5 : 2), sprint ? 2 : 60));
      }
    }
    const s = await state(), goal = points.at(-1);
    assert(goal.every((v, i) => Math.abs(v - s.position[i]) < 0.6), `swim to ${goal}: ${JSON.stringify(s.position)}`);
  };
  const button = name => play.page.getByRole('button', { name });
  /**
   * 音效层的回报：各种声音累计触发了几次、水下底噪的音量、引擎音频后端的状态。
   * 这只说明「该响的触发了、引擎没有报错」，证明不了喇叭里真的有声音。
   */
  const sound = async () => {
    const heard = (await play.advance(0.1)).sound;
    assert(heard, 'the sound view reports into the projection');
    assert.equal(heard.ready, true, 'the engine audio plugin is installed');
    assert.equal(heard.error, null, 'the audio backend reports no error');
    return heard;
  };
  const count = (heard, id) => heard.played[id] ?? 0;
  const steps = heard => count(heard, 'step-0') + count(heard, 'step-1') + count(heard, 'step-2');

  await play.step('welcome-then-first-person-hub', async () => {
    const first = await play.waitFor(s => s.saveLoaded);
    assert.equal(first.screen, 'base');
    assert.equal(first.coach, 'welcome');
    assert.equal(first.company.money, 100000);
    await play.screenshot('01-welcome');
    // 开场不拦鼠标：点画面任意处开始，鼠标随之锁定。
    const started = await lock();
    assert.equal((await play.waitFor(s => s.coach === 'look')).screen, 'base');
    assert.equal(started.panel, null);
    await aim(0.7, 0);
    await aim(-0.7, 0);
    await play.waitFor(s => s.coach === 'walk');
    await play.screenshot('02-hub-coach-walk');
  });

  await play.step('board-accept-contract', async () => {
    const [x, , z] = hub([-3, 0, -4.6]);
    await walk(x, z);
    await play.waitFor(s => s.coach === 'board');
    await lookAt(hub([-3, 1.7, -6.8]), EYE);
    await play.waitFor(s => s.station === 'board');
    await play.screenshot('03-hub-board-in-reach');
    await play.keyboard.press('KeyF');
    const open = await play.waitFor(s => s.panel === 'board' && !s.pointerLocked);
    assert.equal(open.coach, 'accept');
    await play.screenshot('04-board-panel');
    await button('接下').first().click();
    const taken = await play.waitFor(s => s.selected === 'C');
    // 接合同不收钱；入场费到下水时才付。
    assert.equal(taken.company.money, 100000);
    await play.screenshot('05-board-accepted');
    // 点面板外的画面：鼠标重新锁定，面板随之关闭。
    await lock();
    await play.waitFor(s => s.panel === null && s.coach === 'launch');
    // 走了大约 11 米：有脚步声；面板开、接合同、面板关各一声。
    const heard = await sound();
    assert(steps(heard) >= 5 && steps(heard) <= 12, `footsteps: ${steps(heard)}`);
    assert.equal(count(heard, 'ui-open'), 1);
    assert.equal(count(heard, 'ui-confirm'), 1);
    assert.equal(count(heard, 'ui-close'), 1);
    assert.equal(heard.bed, 0, 'no underwater bed in the hub');
  });

  await play.step('gear-buy-repair-kit', async () => {
    const [x, , z] = hub([-7.4, 0, 2]);
    await walk(x, z);
    await lookAt(hub([-9.5, 1.4, 2]), EYE);
    await play.waitFor(s => s.station === 'gear');
    await play.screenshot('06-hub-gear-in-reach');
    await play.keyboard.press('KeyF');
    await play.waitFor(s => s.panel === 'gear' && !s.pointerLocked);
    await play.screenshot('07-gear-panel');
    await button(/^购买/).click();
    const bought = await play.waitFor(s => s.company.kits.count === 1);
    assert.equal(bought.company.money, 100000 - 4000);
    assert.equal(count(await sound(), 'ui-confirm'), 2);
    await button('关闭').click();
    await play.waitFor(s => s.panel === null);
    await lock();
  });

  await play.step('moon-pool-launch', async () => {
    const [x, , z] = hub([2.4, 0, 0.5]);
    await walk(x, z);
    await lookAt(hub([4.2, 1.1, 0.5]), EYE);
    await play.waitFor(s => s.station === 'dock');
    await play.screenshot('08-hub-dock-in-reach');
    await play.keyboard.press('KeyF');
    const dive = await play.waitFor(s => s.screen === 'dive');
    assert.equal(dive.contract, 'C');
    assert.equal(dive.kits, 1);
    assert.equal(dive.company.kits.count, 0);
    assert.equal(dive.oxygen, 600);
    assert.equal(dive.coach, 'swim');
    assert(dive.pointerLocked, 'launch keeps the mouse locked');
    assert(Math.abs(dive.position[2] - 4) < 0.5 && Math.abs(dive.position[1] - 0.7) < 0.5, JSON.stringify(dive.position));
    await play.screenshot('09-dive-start');
    // 下水：水下底噪淡入；付入场费和传送都不出声。
    await play.advance(1);
    const heard = await sound();
    assert.equal(heard.bed, 1, 'the underwater bed has faded in');
    assert.equal(count(heard, 'ui-confirm'), 2);
    hubSteps = steps(heard);
    // 只记录不断言：宿主回报的活动音源数会比引擎侧晚一帧以上，语义没有查实到可以当门槛用。
    activeInDive = heard.active;
  });

  const value = await play.step('dive-pick-and-return', async () => {
    const start = await sound();
    // 下潜到甲板上方：第一件散件就在主舱口边上。
    // 每个路点每轴最多试 3 次、每次最多加速 2 秒（约 7 米），24 米的下潜要分成两个路点。
    await swim([[0, -12, 4], [0, -23.6, 4.2]]);
    const item = (await state()).ground.find(i => i.uid === 'loose-0');
    await lookAt(item.pos);
    await play.waitFor(s => s.target?.type === 'item' && s.target.id === 'loose-0');
    await play.screenshot('10-dive-item-in-reach');
    await play.keyboard.press('KeyF');
    const carrying = await play.waitFor(s => s.bag.items.length === 1);
    assert.equal(carrying.coach, 'bag');
    await play.keyboard.press('Tab');
    await play.waitFor(s => s.bagOpen && !s.pointerLocked);
    await play.screenshot('11-dive-bag');
    await play.keyboard.press('Tab');
    await play.waitFor(s => !s.bagOpen);
    await lock();
    await play.keyboard.press('Digit2');
    await play.waitFor(s => s.tool === 'harpoon' && s.coach === 'return');
    const mid = await sound();
    assert.equal(count(mid, 'pickup'), 1);
    assert.equal(count(mid, 'tool'), 1);
    assert.equal(count(mid, 'ui-open'), count(start, 'ui-open') + 1, 'opening the bag');
    assert.equal(count(mid, 'ui-close'), count(start, 'ui-close') + 1, 'closing the bag');
    await swim([[0.3, -23.6, 2.4], [0.3, -12, 2.4], [0.3, -1.2, 2.4]]);
    await play.waitFor(s => s.target?.type === 'boat');
    await play.screenshot('12-dive-at-boat');
    await play.keyboard.press('KeyF');
    const result = await play.waitFor(s => s.screen === 'result');
    assert.equal(result.settlement.outcome, 'success');
    assert.equal(result.settlement.sales, 2500);
    assert.equal(result.company.money, 96000 + result.settlement.sales - result.settlement.bill.total + result.settlement.deferred);
    assert.equal(result.company.kits.count, 1);
    assert.equal(result.coach, null);
    assert.equal(result.pointerLocked, false);
    await play.screenshot('13-result');
    await play.advance(1);
    const end = await sound();
    assert.equal(count(end, 'success'), 1);
    assert.equal(count(end, 'rescue'), 0);
    assert.equal(end.bed, 0, 'the underwater bed fades out on the result screen');
    assert.equal(steps(end), hubSteps, 'no footsteps under water');
    audio = { context: end.context, activeInDive, activeAtResult: end.active, played: end.played };
    return result.settlement.sales;
  });

  await play.step('back-to-hub-and-saved', async () => {
    await button('回到平台').click();
    const back = await play.waitFor(s => s.screen === 'base');
    assert.equal(back.selected, 'C');
    assert.equal(back.company.sold, value);
    assert(Math.abs(back.position[2] - 403.5) < 0.5, JSON.stringify(back.position));
    const money = back.company.money;
    await play.waitFor(s => s.save.sold === value && s.save.tutorialDone);
    await play.wait(300);
    await play.reload();
    const restored = await play.waitFor(s => s.saveLoaded);
    assert.equal(restored.screen, 'base');
    assert.equal(restored.company.money, money);
    assert.equal(restored.company.sold, value);
    assert.equal(restored.company.kits.count, 1);
    // 去过的舱室跨潜水、跨重载保留（这一趟只到过甲板）。
    assert(restored.chart.explored.length >= 1, 'explored rooms survive a reload');
    assert(restored.chart.explored.every(id => id.startsWith('d1-')), `explored: ${restored.chart.explored}`);
    // 引导只在第一趟出现。
    assert.equal(restored.coach, null);
    await lock();
    await play.screenshot('14-hub-after-reload');
  });
  return { value, tutorial: 'finished', saved: true, audio };
}
