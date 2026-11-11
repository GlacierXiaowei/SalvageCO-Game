import assert from 'node:assert/strict';
/** @param {import('@forgeax/engine/devkit').PlayContext} play */
export default async function rehearsal(play) {
  const initial = await play.state();
  assert.equal(initial.oxygen, 600);
  await play.screenshot('day1-empty-scene-camera-ground');
  await play.mouse.click([0.5, 0.5]);
  await play.waitFor(s => s.pointerLocked);
  await play.keyboard.hold('KeyC', s => s.position[1] < -0.5);
  const underwater = await play.state();
  assert(underwater.oxygen < 600);
  await play.screenshot('day1-underwater-pointerlock');
  await play.keyboard.hold('KeyW', s => s.position[2] < 2.3);
  await play.keyboard.press('KeyF');
  const extracted = await play.waitFor(s => s.phase === 'success');
  await play.screenshot('day1-f-actual-return');
  await play.reload();
  const fresh = await play.state();
  assert.equal(fresh.phase, 'playing');
  const memory = await play.page.evaluate(() => ({
    jsHeap: performance.memory?.usedJSHeapSize ?? null,
    heapLimit: performance.memory?.jsHeapSizeLimit ?? null,
    note: 'JS heap only; browser process and shared GPU memory require OS measurement',
  }));
  return { extracted: extracted.position, memory };
}
