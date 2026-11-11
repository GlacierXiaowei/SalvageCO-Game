import assert from 'node:assert/strict';

// 试玩脚本共用的操作：只发真实键鼠输入，状态只从只读投影读取。
// 数值与 src/data/config.ts、src/data/hub.ts 对应；改了那边要同步这里。
export const HUB_ORIGIN = [0, 3, 400];
/** 大厅局部坐标 → 世界坐标。 */
export const hub = p => p.map((v, i) => v + HUB_ORIGIN[i]);
/** 大厅里眼睛在碰撞球球心上方的高度（HUB.eye）。 */
export const EYE = 1.25;
const WALK = 3.4, SENS = 0.0025;

/** @param {import('@forgeax/engine/devkit').PlayContext} play */
export function createHelpers(play) {
  let mx = 640, my = 360;
  const state = () => play.state('salvage');
  /** 点画面左侧边缘锁定鼠标：那里没有任何面板。 */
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
  /** eye：大厅里传 EYE，潜水时眼睛就在球心，传 0。 */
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
  /** 水里逐轴游到一串点（面朝 -z）。有体力就加速，和玩家赶路时一样。 */
  const swim = async (points, { sprint = true } = {}) => {
    await aim(0, 0);
    for (const point of points) for (const axis of [0, 1, 2]) {
      for (let attempt = 0; attempt < 40; attempt++) {
        const s = await state(), delta = point[axis] - s.position[axis];
        if (Math.abs(delta) < 0.22) break;
        assert.equal(s.phase, 'playing');
        const keys = axis === 0 ? ['KeyA', 'KeyD'] : axis === 1 ? ['KeyC', 'Space'] : ['KeyW', 'KeyS'];
        const key = keys[Number(delta > 0)];
        const fast = sprint && s.stamina > 30 && !s.exhausted;
        const speed = (fast ? 3.5 : 2) * Math.max(0.4, 1 - Math.max(0, s.kg - s.capacityKg) * 0.025);
        await hold(fast ? ['ShiftLeft', key] : [key], Math.min(Math.abs(delta) / speed, fast ? 2 : 8));
      }
      const after = await state();
      assert(Math.abs(after.position[axis] - point[axis]) < 0.6,
        `swim to ${JSON.stringify(point)} axis ${axis}: ${JSON.stringify(after.position)}`);
    }
  };
  const button = name => play.page.getByRole('button', { name });
  /**
   * 鼠标已锁定时的左键：原地按下再松开。不能用 play.mouse.click(坐标)，移动到坐标会带出一段视角位移。
   * 按住期间让游戏按真实时间跑几帧（play.wait），不用 play.advance。
   * 原因是推测，未查实：用 advance 时出手偶尔不生效（11-11 01:28 那次 3 下撬棍一下没中，
   * 而同样的站位和朝向在规则层两下必中），怀疑按下和松开落在了暂停步进的间隙里。
   */
  const use = async () => {
    await play.page.mouse.down();
    await play.wait(120);
    await play.page.mouse.up();
    await play.wait(60);
  };
  return { state, lock, aim, lookAt, hold, walk, swim, button, use };
}
