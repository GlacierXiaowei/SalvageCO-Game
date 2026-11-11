import assert from 'node:assert/strict';

// 体素样张预览场景：网址带 ?gallery 时直接进深水那份，按 1 到浅水那份。不锁鼠标、不占焦点，可以无头跑。
// 运行：pnpm exec forgeax project play scripts/gallery.mjs --headless true --json
/** @param {import('@forgeax/engine/devkit').PlayContext} play */
export default async function gallery(play) {
  // 用 play.reload 重新载入（它会重新接上读状态的通道），网址先原地改好。
  await play.page.evaluate(() => {
    const url = new URL(location.href);
    url.searchParams.set('gallery', '');
    history.replaceState(null, '', url);
  });
  await play.reload();
  const deep = await play.waitFor(s => s.gallery === 'deep', { read: 'salvage', timeoutMs: 60000 });
  assert.equal(deep.screen, 'base', '预览不改变游戏画面');
  assert(deep.position[0] < -390 && deep.position[1] < -20, `在深水那份：${deep.position}`);
  await play.screenshot('gallery-deep');
  await play.keyboard.press('Digit1');
  const shallow = await play.waitFor(s => s.gallery === 'shallow', { read: 'salvage', timeoutMs: 10000 });
  assert(shallow.position[1] > -10, `在浅水那份：${shallow.position}`);
  await play.screenshot('gallery-shallow');
}
