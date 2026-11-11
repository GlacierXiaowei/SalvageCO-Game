import assert from 'node:assert/strict';
import { EYE, createHelpers, hub } from './lib/helpers.mjs';

// 战斗一趟：跳过引导 → 装备台升级负重、买修复器 → 接 B 级合同（一只鮟鱇，巢在 3 号货舱）→ 下水
// → 鱼叉枪命中、换弹 → 被咬（只掉耐久）→ 撬棍打死 → 捡回叉子 → 用修复器 → 氧气耗尽的紧急救援。
// 运行：pnpm exec forgeax project play scripts/combat.mjs --json
// 会打开一个有界面的浏览器并占用鼠标，运行前要得到项目负责人允许。
// 巢的位置和路线上的点对应 src/data/ship.ts（缩船后的 80 × 14 米）。
const DEN = [10.5, -30.4, -5.4];

/** @param {import('@forgeax/engine/devkit').PlayContext} play */
export default async function combat(play) {
  const { state, lock, lookAt, walk, swim, button, use: attack } = createHelpers(play);
  let audio = null;
  /** 界面上某个反馈层（hurt / hit）被触发过几次：触发后 on 类一直留着，所以只看有没有。 */
  const flashed = async name => {
    await play.advance(0.15);
    return play.page.locator(`[data-slot="${name}"].on`).count();
  };
  /** 音效层累计触发的次数。只说明「该响的触发了、引擎没有报错」，证明不了喇叭里真的有声音。 */
  const sound = async () => {
    const heard = (await play.advance(0.1)).sound;
    assert(heard?.ready, 'the engine audio plugin is installed');
    assert.equal(heard.error, null, 'the audio backend reports no error');
    return { ...heard, count: id => heard.played[id] ?? 0 };
  };

  await play.step('skip-tutorial', async () => {
    const first = await play.waitFor(s => s.saveLoaded);
    assert.equal(first.coach, 'welcome');
    await button('跳过引导').click();
    await play.waitFor(s => s.coach === null);
    await lock();
  });

  await play.step('gear-upgrade-and-kit', async () => {
    const [x, , z] = hub([-7.4, 0, 2]);
    await walk(x, z);
    await lookAt(hub([-9.5, 1.4, 2]), EYE);
    await play.waitFor(s => s.station === 'gear');
    await play.keyboard.press('KeyF');
    await play.waitFor(s => s.panel === 'gear' && !s.pointerLocked);
    await button(/^升级/).first().click();
    const upgraded = await play.waitFor(s => s.company.upgrades.find(u => u.id === 'capacity').level === 1);
    assert.equal(upgraded.company.money, 100000 - 60000);
    await button(/^购买/).click();
    await play.waitFor(s => s.company.kits.count === 1);
    await play.screenshot('01-gear-after-upgrade');
    // 面板打开、鼠标已放开时按 Esc 关闭。
    await play.keyboard.press('Escape');
    await play.waitFor(s => s.panel === null);
    await lock();
  });

  await play.step('board-accept-b-and-launch', async () => {
    let [x, , z] = hub([-3, 0, -4.6]);
    await walk(x, z);
    await lookAt(hub([-3, 1.7, -6.8]), EYE);
    await play.waitFor(s => s.station === 'board');
    await play.keyboard.press('KeyF');
    await play.waitFor(s => s.panel === 'board' && !s.pointerLocked);
    await button('接下').nth(1).click();
    await play.waitFor(s => s.selected === 'B');
    await lock();
    await play.waitFor(s => s.panel === null);
    [x, , z] = hub([2.4, 0, 0.5]);
    await walk(x, z);
    await lookAt(hub([4.2, 1.1, 0.5]), EYE);
    await play.waitFor(s => s.station === 'dock');
    await play.keyboard.press('KeyF');
    const dive = await play.waitFor(s => s.screen === 'dive');
    assert.equal(dive.contract, 'B');
    assert.equal(dive.capacityKg, 20);
    assert.equal(dive.kits, 1);
    assert.equal(dive.company.money, 100000 - 60000 - 4000 - 5000);
  });

  await play.step('swim-to-hold-3', async () => {
    // 主舱口下到二层，沿中央走廊到船尾舱口，下到三层，再从舱门进 3 号货舱。
    // 进舱门后贴着走廊隔墙往船尾挪一段：离巢 6 米多，在察觉距离（4.5 米）之外，又看得见它。
    await swim([[0, -23.6, 4], [0, -23.6, 0], [0, -26.9, 0], [25.5, -26.9, 0], [25.5, -30.4, 0], [14.4, -30.4, 0], [14.4, -30.4, -2.1],
      [16, -30.4, -2.1]]);
    await lookAt(DEN);
    const s = await state();
    assert.equal(s.durability, s.maxDurability, 'the angler has not noticed the diver yet');
    // 探索地图：认得出现在在哪，且只记下了一路经过的舱室。
    assert.equal(s.chart.deck, 3);
    assert.equal(s.chart.zone, '3号货舱');
    assert(s.chart.explored.includes(s.chart.room), 'the current room is revealed');
    assert(s.chart.explored.length >= 5 && s.chart.explored.length < 12, `explored: ${s.chart.explored}`);
    assert(!s.chart.explored.some(id => /-s[123]-/.test(id)), 'the bow was never visited');
    await play.screenshot('02-angler-lure-in-the-dark');
  });

  await play.step('harpoon-hit-and-reload', async () => {
    await play.keyboard.press('Digit2');
    await play.waitFor(s => s.tool === 'harpoon' && s.loaded);
    await play.screenshot('03-hand-harpoon-loaded');
    await attack();
    const fired = await play.waitFor(s => s.hits === 1);
    assert.equal(fired.loaded, false);
    assert.equal(fired.spears, 5);
    assert.equal(await flashed('hurt'), 0, 'nothing has bitten the diver yet');
    assert.equal(await flashed('hit'), 1, 'a hit pulses the ring around the crosshair');
    await play.keyboard.press('KeyR');
    await play.waitFor(s => s.reloading);
    await play.screenshot('04-hand-harpoon-reloading');
    await play.advance(1.6);
    const ready = await state();
    assert.equal(ready.loaded, true);
    assert.equal(ready.spears, 5);
    const heard = await sound();
    // 这时鮟鱇已经在游过来，咬没咬到第一口取决于前面截图花了多少真实时间，所以这里不查 bite。
    assert.deepEqual(['tool', 'fire', 'hit', 'reload', 'swing'].map(heard.count), [1, 1, 1, 1, 0]);
  });

  const bitten = await play.step('bitten-then-crowbar-kill', async () => {
    await play.keyboard.press('Digit1');
    await play.waitFor(s => s.tool === 'crowbar');
    // 等它游过来咬到第一口：只掉装备耐久，氧气照常按时间走。
    let s = await state();
    for (let i = 0; i < 60 && s.durability === s.maxDurability; i++) s = await play.advance(0.25);
    assert(s.durability < s.maxDurability, 'the angler reached and bit the diver');
    assert.equal(s.phase, 'playing');
    // 站着不动约 8 秒就会被咬到耐久归零，而截图和界面查询都要花真实时间：
    // 这里先打，受击反馈放到打死之后再查（触发过的 on 标记会一直留着）。
    await lookAt(DEN);
    for (let i = 0; i < 12 && (await state()).hits < 3; i++) { await attack(); await play.advance(0.75); }
    const dead = await state();
    assert(dead.hits >= 3, `crowbar hits: ${dead.hits}`);
    assert.equal(await flashed('hurt'), 1, 'a bite flashes the edge of the screen');
    const calm = await play.advance(6);
    assert.equal(calm.durability, dead.durability, 'a dead angler stops biting');
    await play.screenshot('06-angler-dead');
    const heard = await sound();
    assert(heard.count('swing') >= 2, `swings: ${heard.count('swing')}`);
    assert.equal(heard.count('hit'), calm.hits);
    assert.equal(heard.count('bite'), (calm.maxDurability - calm.durability) / 18, 'one sound per bite');
    return calm.maxDurability - calm.durability;
  });

  await play.step('collect-spear-and-repair', async () => {
    // 叉子停在命中处，游近就捡回来。
    await swim([[11.9, -30.5, -4.8]], { sprint: false });
    await play.waitFor(s => s.spears === 6);
    const before = await state();
    await play.keyboard.press('Digit3');
    await play.waitFor(s => s.tool === 'repair');
    await play.screenshot('07-hand-repair-kit');
    await attack();
    const repaired = await play.waitFor(s => s.kits === 0);
    assert.equal(repaired.durability, Math.min(repaired.maxDurability, before.durability + 50));
    const heard = await sound();
    assert.equal(heard.count('repair'), 1);
    assert.equal(heard.count('warning'), 0);
  });

  await play.step('oxygen-runs-out-rescue', async () => {
    await play.keyboard.press('Tab');
    const open = await play.waitFor(s => s.bagOpen);
    await play.advance(open.oxygen - 170);
    assert((await state()).oxygen <= 180);
    await play.screenshot('08-oxygen-warning');
    await play.advance(175);
    const result = await play.waitFor(s => s.screen === 'result');
    assert.equal(result.settlement.outcome, 'failure');
    assert.equal(result.settlement.failure, 'oxygen');
    assert.equal(result.settlement.sales, 0);
    // 紧急救援只有一种结果：背包全失、入场费不退；维护账单照常，不另外罚款。
    assert.equal(result.bag.items.length, 0);
    assert.equal(result.company.money, 31000 - result.settlement.bill.total + result.settlement.deferred);
    assert(result.settlement.bill.total <= 9000);
    await play.screenshot('09-rescue-result');
    await play.advance(1);
    const heard = await sound();
    assert.equal(heard.count('warning'), 1, 'the return warning sounds once');
    assert.equal(heard.count('rescue'), 1);
    assert.equal(heard.count('success'), 0);
    assert.equal(heard.bed, 0);
    audio = { context: heard.context, active: heard.active, played: heard.played };
    await button('回到平台').click();
    await play.waitFor(s => s.screen === 'base');
    await lock();
  });
  return { bitten, kill: 'harpoon + crowbar', rescue: 'oxygen', audio };
}
