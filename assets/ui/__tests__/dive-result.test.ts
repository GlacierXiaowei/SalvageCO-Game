import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { createSession, finishDive } from '../../../src/logic/session.ts';
import { publicSession } from '../../../src/logic/projection.ts';
import { plain } from '../../../src/logic/loot.ts';
import { toSave } from '../../../src/logic/save.ts';
import { createGuideUi } from '../guide-controller.ts';
import { createGuideView } from '../guide-view.ts';
import { createDiveResult } from '../dive-result.ts';
import { RESULT_MOTION, STAGE } from '../tokens.ts';

const { parseHTML } = createRequire(import.meta.resolve('@forgeax/engine/ui'))('linkedom') as {
  parseHTML(html: string): Window & typeof globalThis;
};

interface AnimateRecord {
  el: HTMLElement;
  frames: Keyframe[];
  timing: KeyframeAnimationOptions;
}

function mount(reduced = false) {
  const win = parseHTML('<html><body></body></html>');
  const doc = win.document;
  let now = 0, id = 0;
  const frames = new Map<number, FrameRequestCallback>();
  const animateCalls: AnimateRecord[] = [];
  if (!reduced) {
    win.HTMLElement.prototype.animate = function (keyframes: Keyframe[], timing: KeyframeAnimationOptions) {
      animateCalls.push({ el: this, frames: keyframes, timing });
      let settle!: () => void;
      const finished = new Promise<void>(resolve => { settle = resolve; });
      return {
        finished,
        cancel() { settle(); },
      } as unknown as Animation;
    };
  }
  Object.defineProperty(doc, 'defaultView', { value: Object.assign(new EventTarget(), {
    matchMedia: () => ({ matches: reduced }),
    performance: { now: () => now },
    getComputedStyle: (node: HTMLElement) => node.style,
    requestAnimationFrame(cb: FrameRequestCallback) { frames.set(++id, cb); return id; },
    cancelAnimationFrame(key: number) { frames.delete(key); },
  }) });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  const host = doc.createElement('div');
  doc.body.append(host);
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = '<main data-slot="stage"><section data-slot="result-card"></section></main>';
  const view = createGuideView({ host, signal: new AbortController().signal, dispose() {}, resourceUrl: (src: string) => ({ ok: true, value: src }) }, doc.body, () => false);
  const flow = createDiveResult(view);
  const root = view.slot('result-card');
  const text = (selector: string) => root.querySelector(selector)?.textContent;
  const frame = (ms: number = RESULT_MOTION.levelMs) => {
    now += ms;
    for (const [key, cb] of [...frames]) { frames.delete(key); cb(now); }
  };
  return { flow, root, text, frame, frames, animateCalls };
}

afterEach(() => vi.unstubAllGlobals());

it('animates layered page-1 entrance, switches cleanly without rebuilding frame, and eases through level-up bursts', () => {
  const s = createSession(1);
  s.screen = 'dive';
  s.company.profile.merit = 5000;
  s.dive.phase = 'success';
  s.dive.bag.items = [{ id: 'compass', antique: true, appraisal: 2 }, ...Array.from({ length: 7 }, () => plain('valve'))];
  s.dive.safetyBox = { item: plain('watch') };
  finishDive(s);
  const r = publicSession(s).settlement!;
  expect([r.meritBefore, r.sales, r.meritAfter]).toEqual([5000, 94000, 99000]);

  const { flow, root, text, frame, frames, animateCalls } = mount();
  flow.enter(r);
  expect(root.dataset.resultActive).toBe('true');
  expect(text('.result-title')).toBe('撤离成功');
  expect([...root.querySelectorAll('.result-item-row')].map(row => row.childElementCount)).toEqual([5, 4]);
  expect(text('.result-item-name')).toBe('[古董] 航海罗盘');
  expect(text('.result-item-price')).toBe('¥ 75,000');
  expect(text('.result-sales')).toBe('带出总价值  ¥ 0');

  // Text-containing elements never receive transform or filter animations; item staggers by itemStaggerMs.
  const itemCalls = animateCalls.filter(call => call.el.classList.contains('result-item'));
  expect(itemCalls).toHaveLength(9);
  expect(itemCalls[0].timing.delay).toBe(RESULT_MOTION.itemBaseDelayMs);
  expect(itemCalls[1].timing.delay).toBe(RESULT_MOTION.itemBaseDelayMs + RESULT_MOTION.itemStaggerMs);
  expect(animateCalls.some(call => call.el.classList.contains('result-item-accent'))).toBe(true);
  for (const call of animateCalls) {
    if (call.el.classList.contains('result-title') || call.el.classList.contains('result-subtitle')
      || call.el.classList.contains('result-sales') || call.el.classList.contains('result-item')
      || call.el.classList.contains('result-continue')) {
      expect(call.frames.every(f => f.transform === undefined && f.filter === undefined)).toBe(true);
    }
  }

  // Sales value rolls up ease-out and hops on settle.
  frame(RESULT_MOTION.salesDelayMs);
  frame(RESULT_MOTION.salesRollMs / 2);
  const midSales = Number((text('.result-sales') ?? '').replace(/[^\d]/g, ''));
  expect(midSales).toBeGreaterThan(r.sales / 2);
  expect(midSales).toBeLessThan(r.sales);
  frame(RESULT_MOTION.salesRollMs / 2);
  expect(text('.result-sales')).toBe('带出总价值  ¥ 94,000');
  expect(animateCalls.some(call => call.el.classList.contains('result-sales') && call.frames.some(f => f.marginTop === `-${RESULT_MOTION.salesHopOffset}px`))).toBe(true);

  // Page 1 -> Page 2 keeps header/dots/continue DOM nodes intact while swapping middle content.
  const persistentTitle = root.querySelector('.result-title');
  const persistentSales = root.querySelector('.result-sales');
  const persistentContinue = root.querySelector<HTMLButtonElement>('.result-continue');
  animateCalls.length = 0;
  flow.next();
  expect(root.querySelector('.result-title')).toBe(persistentTitle);
  expect(root.querySelector('.result-sales')).toBe(persistentSales);
  expect(root.querySelector('.result-continue')).toBe(persistentContinue);
  expect(persistentContinue?.dataset.uiAction).toBe('base');
  expect(animateCalls.some(call => call.el.classList.contains('result-items'))).toBe(true);
  expect(animateCalls.some(call => call.el.classList.contains('result-rank') && call.frames.every(f => f.transform === undefined))).toBe(true);

  const caption = () => text('.profile-merit-number');
  const badge = () => text('.result-level');
  const rankCard = () => root.querySelector<HTMLElement>('.result-rank')!;
  expect(rankCard().dataset.zeroGain).toBeUndefined();
  expect(caption()).toBe('5,000 / 25,000');
  frame(RESULT_MOTION.rankRollDelayMs);
  expect(caption()).toBe('5,000 / 25,000');

  // Non-linear ease-out midpoint exceeds linear midpoint (15,000).
  frame(RESULT_MOTION.levelMs / 2);
  const midMerit = Number((caption() ?? '').split('/')[0].replace(/[^\d]/g, ''));
  expect(midMerit).toBeGreaterThan(15000);
  expect(midMerit).toBeLessThan(25000);

  // Reaches 100%, enters highlight pause (120-160ms) before jumping to LV02.
  frame(RESULT_MOTION.levelMs / 2);
  expect(root.querySelector('.profile-merit-fill')?.getAttribute('style')).toContain('100%');
  expect(rankCard().dataset.levelBurst).toBe('true');
  expect(badge()).toBe('LV01');
  frame(RESULT_MOTION.levelUpPauseMs / 2);
  expect(badge()).toBe('LV01');
  animateCalls.length = 0;
  frame(RESULT_MOTION.levelUpPauseMs / 2);
  expect(rankCard().dataset.levelBurst).toBeUndefined();
  expect(badge()).toBe('LV02');
  expect(root.querySelector('.profile-merit-fill')?.getAttribute('style')).toContain('width:0%');
  for (const cls of ['.result-level', '.result-rank-name', '.result-rank-path']) {
    const hop = animateCalls.find(call => call.el === root.querySelector(cls));
    expect(hop, cls).toBeDefined();
    expect(hop!.frames.every(f => f.transform === undefined)).toBe(true);
  }

  // Finishes LV02 -> LV03 jump.
  frame(RESULT_MOTION.levelMs);
  frame(RESULT_MOTION.levelUpPauseMs);
  frame(RESULT_MOTION.levelMs);
  expect([badge(), text('.result-rank-name'), caption()]).toEqual(['LV03', '正式打捞员', '99,000 / 180,000']);
  expect(text('.result-rank-path')).toBe('LV01  →  LV03');
  expect(frames.size).toBe(0);

  // Interrupting Page 1 entrance mid-flight snaps sales cleanly and leaves zero dangling frames after leave().
  flow.leave();
  expect(root.dataset.resultActive).toBeUndefined();
  flow.enter(r);
  expect(text('.result-sales')).toBe('带出总价值  ¥ 0');
  flow.next();
  expect(text('.result-sales')).toBe('带出总价值  ¥ 94,000');
  flow.leave();
  expect(frames.size).toBe(0);
  flow.enter(r);
  expect(root.querySelector('[data-ui-action="result-next"]')).not.toBeNull();
});

it.each(['oxygen', 'breach'] as const)('settles %s with muted zero-gain styling and actual recovered items', failure => {
  const s = createSession(2);
  s.screen = 'dive';
  s.dive.phase = 'failure';
  s.dive.failure = failure;
  s.dive.bag.items = [plain('silver')];
  if (failure === 'breach') {
    s.company.profile.merit = 9999000;
    s.dive.safetyBox = { item: plain('watch') };
  }
  finishDive(s);
  const { flow, root, text, frames } = mount(true);
  flow.enter(publicSession(s).settlement!);
  expect(text('.result-title')).toBe(failure === 'breach' ? '装备密封破损' : '氧气耗尽');
  expect(text('.result-subtitle')).toBe('你呼叫了紧急救援');
  if (failure === 'breach') {
    expect(root.querySelectorAll('.pop-slot--result-rescue')).toHaveLength(1);
    expect([text('.result-item-name'), text('.result-item-price')]).toEqual(['船员旧怀表', '¥ 1,500']);
    expect(root.textContent).not.toContain('安全箱');
  } else expect(text('.result-empty')).toBe('未带出藏品');
  flow.next();
  const card = root.querySelector<HTMLElement>('.result-rank')!;
  expect(card.dataset.zeroGain).toBe(failure === 'oxygen' ? 'true' : undefined);
  expect([text('.result-rank-path'), text('.profile-merit-number')]).toEqual(failure === 'breach'
    ? ['LV09  →  LV10', 'MAX · 已满级'] : ['潜水等级 +0', '0 / 25,000']);
  expect(root.querySelector('[data-ui-action="base"]')).not.toBeNull();
  expect(frames.size).toBe(0);
});

it('activates result continue with Space pressKey motion across both pages', async () => {
  const win = parseHTML('<html><body><div id="app-shell"><canvas id="app"></canvas></div></body></html>');
  const doc = win.document;
  const startedAt = performance.now();
  const animateCalls: AnimateRecord[] = [];
  win.HTMLElement.prototype.animate = function (keyframes: Keyframe[], timing: KeyframeAnimationOptions) {
    animateCalls.push({ el: this, frames: keyframes, timing });
    return { finished: Promise.resolve(), cancel() {} } as unknown as Animation;
  };
  Object.defineProperty(doc, 'defaultView', { value: Object.assign(new EventTarget(), {
    location: { search: '' },
    performance: { now: () => (performance.now() - startedAt) * 12 },
    matchMedia: () => ({ matches: false }),
    getComputedStyle: (node: HTMLElement) => node.style,
    requestAnimationFrame: (fn: FrameRequestCallback) => setTimeout(() => fn((performance.now() - startedAt) * 12), 1),
    cancelAnimationFrame: clearTimeout,
  }) });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('HTMLButtonElement', win.HTMLButtonElement);
  Object.defineProperty(doc.body, 'getBoundingClientRect', { value: () => STAGE });

  const s = createSession(3);
  s.screen = 'dive';
  s.dive.phase = 'failure';
  s.dive.failure = 'oxygen';
  finishDive(s);
  const posted: Array<Record<string, unknown>> = [];
  const port = new EventTarget();
  Object.assign(port, {
    start() {},
    postMessage(msg: Record<string, unknown>) { posted.push(msg); },
  });
  const html = await readFile(new URL('../../salvage.ui.html', import.meta.url), 'utf8');
  const ui = await createGuideUi({ guid: 'result-space-test', html, css: '' }, {
    uiRoot: doc.body,
    controlMode: { read: () => 'pointer', subscribe: () => () => {} },
    port: port as unknown as MessagePort,
  }, { get: async () => null, set: async () => {} });

  try {
    const shadow = ui.host.shadowRoot!;
    const sendState = () => port.dispatchEvent(new MessageEvent('message', { data: {
      ...publicSession(s), channel: 'salvage/state', saveLoaded: true, save: toSave(s, true),
      newGameSequence: 0, coach: null, sceneMode: 'none',
    } }));
    sendState();
    await vi.waitFor(() => expect(shadow.querySelector<HTMLElement>('[data-slot="loading-screen"]')?.hidden).toBe(true), { interval: 5 });
    sendState();

    const btn = shadow.querySelector<HTMLButtonElement>('[data-ui-action="result-next"]')!;
    expect(btn).not.toBeNull();
    doc.dispatchEvent(Object.assign(new win.Event('keydown', { cancelable: true }), { code: 'Space' }));
    expect(btn.classList.contains('is-key-pressed')).toBe(true);
    doc.dispatchEvent(Object.assign(new win.Event('keyup', { cancelable: true }), { code: 'Space' }));
    await vi.waitFor(() => expect(btn.dataset.uiAction).toBe('base'), { interval: 5 });
    expect(posted.some(m => m.action === 'base')).toBe(false);

    doc.dispatchEvent(Object.assign(new win.Event('keydown', { cancelable: true }), { code: 'Space' }));
    expect(btn.classList.contains('is-key-pressed')).toBe(true);
    doc.dispatchEvent(Object.assign(new win.Event('keyup', { cancelable: true }), { code: 'Space' }));
    await vi.waitFor(() => expect(posted.some(m => m.action === 'base')).toBe(true), { interval: 5 });
  } finally {
    ui.dispose();
  }
});
