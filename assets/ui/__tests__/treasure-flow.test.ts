import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { afterEach, expect, it, vi } from 'vitest';
import { publicSession } from '../../../src/logic/projection.ts';
import { toSave } from '../../../src/logic/save.ts';
import { applyTreasureCommand, createSession, setSessionGameMode } from '../../../src/logic/session.ts';
import { createGuideUi } from '../guide-controller.ts';
import { MOTION, STAGE, TREASURE_MOTION } from '../tokens.ts';

const { parseHTML } = createRequire(import.meta.resolve('@forgeax/engine/ui'))('linkedom') as {
  parseHTML(html: string): Window & typeof globalThis;
};
const html = readFileSync(new URL('../../salvage.ui.html', import.meta.url), 'utf8');
let ui: Awaited<ReturnType<typeof createGuideUi>> | undefined;

afterEach(() => {
  ui?.dispose();
  ui = undefined;
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function mount(reduced = true, lobbyPreview = false) {
  const view = parseHTML('<html><body><div id="app-shell"><canvas id="app"></canvas></div></body></html>');
  const doc = view.document;
  Object.defineProperty(doc, 'defaultView', { value: Object.assign(new EventTarget(), {
    location: { search: lobbyPreview ? '?room-lab=lobby' : '' }, performance, matchMedia: () => ({ matches: reduced }),
    getComputedStyle: (node: HTMLElement) => node.style,
    requestAnimationFrame: (fn: FrameRequestCallback) => setTimeout(() => fn(performance.now()), 1),
    cancelAnimationFrame: clearTimeout,
    setTimeout,
    clearTimeout,
  }) });
  Object.defineProperty(doc.body, 'getBoundingClientRect', { value: () => STAGE });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('HTMLButtonElement', view.HTMLButtonElement);
  vi.stubGlobal('CSS', { escape: (value: string) => value });

  const session = createSession(11);
  const actions: Record<string, unknown>[] = [];
  let startSequence = 0;
  let lobbyTreasureSettled: number | undefined;
  const send = () => port.dispatchEvent(new MessageEvent('message', { data: {
    ...publicSession(session), channel: 'salvage/state', saveLoaded: true, save: toSave(session, true),
    newGameSequence: 0, startSequence, alert: null, sceneMode: lobbyPreview ? 'room-lab' : startSequence && reduced ? 'lobby' : 'none',
    sceneCamera: 'ready', sceneReady: !lobbyPreview && startSequence > 0 && reduced, sceneFailed: !reduced && !lobbyPreview && startSequence > 0, position: [0, 0, 0],
    ...(!lobbyPreview && reduced ? { lobbyStationIndex: 0, lobbyStationSeq: startSequence, lobbyTreasureSettled } : {}),
    ...(lobbyPreview ? { lobbyPreview, lobbyStationIndex: 3, lobbyStationSeq: 1, lobbyTreasureSettled } : {}),
  } }));
  class UiPort extends EventTarget {
    start() {}
    postMessage(message: Record<string, unknown>) {
      actions.push(message);
      queueMicrotask(() => {
        if (message.action === 'start') startSequence++;
        applyTreasureCommand(session, message);
        if (message.action === 'treasure-draw' && !lobbyPreview && reduced) lobbyTreasureSettled = session.lastTreasureBatch?.batchId;
        send();
        if (message.action === 'start') queueMicrotask(() => {
          for (let frameId = 1; frameId <= MOTION.renderFrameCount; frameId++) doc.defaultView!.dispatchEvent(new CustomEvent('forgeax:frame-completed', { detail: {
            frameId, presentation: 'ready', barrelDistortion: { camera: {} },
          } }));
        });
      });
    }
  }
  const port = new UiPort();
  ui = await createGuideUi({ guid: 'treasure-flow', html, css: '' }, {
    uiRoot: doc.body,
    controlMode: { read: () => 'pointer', subscribe: () => () => {} },
    port: port as unknown as MessagePort,
  }, { get: async () => toSave(session, true), set: async () => {} });
  const shadow = ui.host.shadowRoot!;
  const slot = (name: string) => shadow.querySelector<HTMLElement>('[data-slot="' + name + '"]')!;
  const click = (action: string) => {
    const button = [...shadow.querySelectorAll<HTMLElement>('[data-ui-action="' + action + '"]')]
      .find(node => !node.closest('[hidden]'));
    expect(button, action).toBeDefined();
    button!.click();
  };
  const esc = () => {
    for (const type of ['keydown', 'keyup']) {
      doc.dispatchEvent(Object.assign(new view.Event(type, { cancelable: true }), { code: 'Escape' }));
    }
  };
  const wait = (fn: () => void) => vi.waitFor(fn, { timeout: 3000, interval: 10 });
  const rewards = () => [...slot('treasure').querySelectorAll('[data-treasure-reward]')];
  const modal = () => shadow.querySelector<HTMLElement>('[role="dialog"]:not([hidden])');
  await wait(() => expect(slot('loading-screen').hidden).toBe(true));
  if (lobbyPreview) send();
  else click('menu-enter');
  await wait(() => {
    expect(slot(lobbyPreview ? 'treasure' : 'hub').hidden).toBe(false);
    expect(slot('loading-screen').hidden).toBe(true);
  });

  return {
    session, slot, click, esc, wait, rewards, modal, send, actions, canvas: doc.querySelector('canvas')!,
    settleDraw(batchId: number) { lobbyTreasureSettled = batchId; send(); },
  };
}

it('keeps the 3D preview clear and waits for the paid spin to settle before revealing rewards', async () => {
  const v = await mount(true, true);
  v.session.company.money = 100_000_000;
  v.send();
  expect(v.slot('treasure').querySelector('.treasure-reels')).toBeNull();
  v.click('treasure-draw-ten');
  await v.wait(() => expect(v.session.lastTreasureBatch?.count).toBe(10));
  const batchId = v.session.lastTreasureBatch!.batchId;
  v.settleDraw(batchId - 1);
  expect(v.rewards()).toHaveLength(0);
  v.settleDraw(batchId);
  await v.wait(() => expect(v.rewards()).toHaveLength(10));
  v.click('treasure-continue');
  v.click('contract-back');
  await v.wait(() => expect(v.slot('treasure').hidden).toBe(true));
  v.send();
  expect(v.slot('treasure').hidden).toBe(true);
  await v.wait(() => expect(v.slot('hub').hidden).toBe(false));
  expect(v.slot('treasure').hidden).toBe(true);
});

it('routes through the treasure machine, explains the rules and blocks underfunded draws', async () => {
  const v = await mount();
  v.click('open-treasure');
  await v.wait(() => expect(v.slot('treasure').hidden).toBe(false));
  expect(v.slot('hub').hidden).toBe(true);
  expect(v.canvas.style.visibility).toBe('visible');
  v.click('treasure-info');
  const info = v.modal()!.textContent!;
  for (const label of ['开启条件', '单次消耗', '保底机制', '白色品质', '蓝色品质', '紫色品质', '金色品质', '红色品质', '30,000', '200,000', '1,200,000', '80,000,000（0.4%）', '500,000', '（68.0%）', '（24.0%，含刷新券 10.0%）', '（6.0%）', '（1.6%）', '奖池产出均为游戏内虚拟货币和道具，无真实价值', '每 30 抽必出紫色及以上品质物品', '每 60 抽必出金色及以上品质物品']) {
    expect(info).toContain(label);
  }
  expect(info).not.toContain('皮肤');
  expect(info.match(/\d+\.\d%/g)).toEqual(['68.0%', '24.0%', '10.0%', '6.0%', '1.6%', '0.4%']);
  v.esc();
  await v.wait(() => expect(v.modal()).toBeNull());

  const money = v.session.company.money;
  v.click('treasure-draw-single');
  expect(v.modal()!.textContent).toContain('300,000');
  expect(v.actions.filter(a => a.action === 'audio-play').at(-1)?.id).toBe('ui-deny');
  v.esc();
  await v.wait(() => expect(v.modal()).toBeNull());
  v.click('treasure-draw-ten');
  expect(v.modal()!.textContent).toContain('500,000');
  expect(v.actions.filter(action => action.action === 'treasure-draw')).toHaveLength(0);
  expect(v.session.company.money).toBe(money);
  v.esc();
  await v.wait(() => expect(v.modal()).toBeNull());
  v.esc();
  await v.wait(() => expect(v.slot('hub').hidden).toBe(false));
  expect(v.slot('treasure').hidden).toBe(true);
});

it.each(['normal', 'fast'] as const)('accepts a first ten-draw with the %s starting balance', async mode => {
  const v = await mount();
  setSessionGameMode(v.session, mode);
  expect(v.session.company.money).toBe(580_000);
  v.send();
  v.click('open-treasure');
  await v.wait(() => expect(v.slot('treasure').hidden).toBe(false));
  v.click('treasure-draw-ten');
  await v.wait(() => expect(v.rewards()).toHaveLength(10));
  expect(v.actions.filter(action => action.action === 'treasure-draw').map(action => action.count)).toEqual([10]);
  v.click('treasure-continue');
  v.click('treasure-draw-ten');
  expect(v.modal()?.textContent).toContain('800,000');
});

it('settles one and ten draws, locks repeat clicks and does not replay a batch after returning', async () => {
  const v = await mount();
  v.session.company.money = 2_000_000;
  v.send();
  v.click('open-treasure');
  await v.wait(() => expect(v.slot('treasure').hidden).toBe(false));
  v.click('treasure-draw-single');
  v.click('treasure-draw-single');
  await v.wait(() => expect(v.rewards()).toHaveLength(1));
  expect(v.actions.filter(action => action.action === 'treasure-draw').map(action => action.count)).toEqual([1]);
  v.click('treasure-continue');
  await v.wait(() => expect(v.rewards()).toHaveLength(0));

  v.click('treasure-draw-ten');
  await v.wait(() => expect(v.rewards()).toHaveLength(10));
  expect(v.session.company.profile.stats.treasureSpent).toBe(550_000);
  v.esc();
  await v.wait(() => expect(v.rewards()).toHaveLength(0));
  v.esc();
  await v.wait(() => expect(v.slot('hub').hidden).toBe(false));
  v.click('open-treasure');
  await v.wait(() => expect(v.slot('treasure').hidden).toBe(false));
  expect(v.rewards()).toHaveLength(0);
});

it('plays staged reel spin, two-step reward reveal, exit transition and ESC cancellation', async () => {
  vi.useFakeTimers();
  const v = await mount(false);
  v.session.company.money = 2_000_000;
  v.send();
  v.click('open-treasure');
  await vi.advanceTimersByTimeAsync(50);
  expect(v.slot('treasure').hidden).toBe(false);

  const reels = v.slot('treasure').querySelector<HTMLElement>('.treasure-reels')!;
  const singleBtn = v.slot('treasure').querySelector<HTMLButtonElement>('.treasure-draw--single')!;
  expect(reels.querySelectorAll('.treasure-reel-frame')).toHaveLength((TREASURE_MOTION.reelCycles * 3 + 1) * 3);

  const loops = () => v.actions.filter(a => a.action === 'audio-loop').map(a => ({ key: a.key, id: a.id }));
  const plays = () => v.actions.filter(a => a.action === 'audio-play').map(a => a.id);

  v.click('treasure-draw-ten');
  await vi.advanceTimersByTimeAsync(10);
  expect(reels.dataset.rolling).toBe('true');
  expect(singleBtn.disabled).toBe(true);
  expect(loops()).toEqual([{ key: 'treasure-spin', id: 'gacha-spin-10' }]);

  await vi.advanceTimersByTimeAsync(TREASURE_MOTION.spinMs - 60);
  expect(reels.dataset.rolling).toBe('true');
  expect(v.rewards()).toHaveLength(0);

  await vi.advanceTimersByTimeAsync(60);
  expect(reels.dataset.rolling).toBe('false');
  expect(v.rewards()).toHaveLength(10);
  expect(v.rewards().filter(node => !node.hasAttribute('hidden'))).toHaveLength(0);
  expect(loops()).toEqual([
    { key: 'treasure-spin', id: 'gacha-spin-10' },
    { key: 'treasure-spin', id: null },
  ]);

  const revealsBefore = plays().filter(id => id === 'gacha-reveal').length;
  await vi.advanceTimersByTimeAsync(TREASURE_MOTION.revealLeadMs);
  expect(v.rewards().filter(node => !node.hasAttribute('hidden'))).toHaveLength(1);
  expect(plays().filter(id => id === 'gacha-reveal')).toHaveLength(revealsBefore + 1);
  await vi.advanceTimersByTimeAsync(TREASURE_MOTION.revealMs);
  expect(v.rewards().filter(node => !node.hasAttribute('hidden'))).toHaveLength(2);
  expect(plays().filter(id => id === 'gacha-reveal')).toHaveLength(revealsBefore + 2);

  // Batch skip plays gacha-reveal once for the remaining 8 rewards (never stacked 8x).
  v.click('treasure-continue');
  expect(v.rewards().filter(node => !node.hasAttribute('hidden'))).toHaveLength(10);
  expect(plays().filter(id => id === 'gacha-reveal')).toHaveLength(revealsBefore + 3);
  const overlay = v.slot('treasure').querySelector<HTMLElement>('.treasure-overlay')!;
  expect(overlay.dataset.closing).toBeUndefined();

  v.click('treasure-continue');
  expect(overlay.dataset.closing).toBe('true');
  expect(singleBtn.disabled).toBe(true);
  v.click('treasure-continue');

  await vi.advanceTimersByTimeAsync(TREASURE_MOTION.overlayExitMs + 40);
  expect(v.slot('treasure').querySelector('.treasure-overlay')).toBeNull();
  expect(singleBtn.disabled).toBe(false);

  // Single draw uses gacha-spin-1; ESC mid-spin immediately stops the spin loop without leaking.
  const loopsBeforeSingle = loops().length;
  v.click('treasure-draw-single');
  await vi.advanceTimersByTimeAsync(20);
  expect(loops().slice(loopsBeforeSingle)).toEqual([{ key: 'treasure-spin', id: 'gacha-spin-1' }]);
  v.esc();
  await vi.advanceTimersByTimeAsync(50);
  expect(v.slot('hub').hidden).toBe(false);
  expect(loops().slice(loopsBeforeSingle)).toEqual([
    { key: 'treasure-spin', id: 'gacha-spin-1' },
    { key: 'treasure-spin', id: null },
  ]);

  // Re-enter treasure and complete a full single draw.
  v.click('open-treasure');
  await vi.advanceTimersByTimeAsync(50);
  v.click('treasure-draw-single');
  await vi.advanceTimersByTimeAsync(TREASURE_MOTION.spinMs + TREASURE_MOTION.revealLeadMs + 10);
  expect(v.rewards().filter(node => !node.hasAttribute('hidden'))).toHaveLength(1);
  v.click('treasure-continue');
  expect(v.slot('treasure').querySelector<HTMLElement>('.treasure-overlay')?.dataset.closing).toBe('true');
  v.esc();
  await vi.advanceTimersByTimeAsync(50);
  expect(v.slot('treasure').querySelector('.treasure-overlay')).toBeNull();
  expect(v.slot('hub').hidden).toBe(false);
});
