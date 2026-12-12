import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { afterEach, expect, it, vi } from 'vitest';
import { createSession, finishDive } from '../../../src/logic/session.ts';
import { publicSession } from '../../../src/logic/projection.ts';
import { plain } from '../../../src/logic/loot.ts';
import { toSave } from '../../../src/logic/save.ts';
import { createGuideUi } from '../guide-controller.ts';
import { createGuideView } from '../guide-view.ts';
import { createDiveResult, salesRollDuration } from '../dive-result.ts';
import { RESULT_LAYOUT, RESULT_MOTION, STAGE } from '../tokens.ts';
import { computeVeilAlpha, computeViewportHalfExtents, RESULT_VFX_BOUNDS } from '../../../src/view/result-vfx.ts';

const { parseHTML } = createRequire(import.meta.resolve('@forgeax/engine/ui'))('linkedom') as {
  parseHTML(html: string): Window & typeof globalThis;
};

interface AnimateRecord {
  el: HTMLElement;
  frames: Keyframe[];
  timing: KeyframeAnimationOptions;
  endAt: number;
  done: boolean;
  finish(): void;
}

function mount(reduced = false) {
  const win = parseHTML('<html><body></body></html>');
  const doc = win.document;
  let now = 0, id = 0, timerId = 0;
  const frames = new Map<number, FrameRequestCallback>();
  const timers = new Map<number, { at: number; cb: () => void }>();
  const animateCalls: AnimateRecord[] = [];
  if (!reduced) {
    win.HTMLElement.prototype.animate = function (keyframes: Keyframe[], timing: KeyframeAnimationOptions) {
      let settle!: () => void;
      const finished = new Promise<void>(resolve => { settle = resolve; });
      const delay = typeof timing.delay === 'number' ? timing.delay : 0;
      const duration = typeof timing.duration === 'number' ? timing.duration : 0;
      const rec: AnimateRecord = {
        el: this,
        frames: keyframes,
        timing,
        endAt: delay + duration,
        done: false,
        finish() {
          if (rec.done) return;
          rec.done = true;
          settle();
        },
      };
      animateCalls.push(rec);
      return {
        finished,
        cancel() {
          rec.done = true;
          settle();
        },
      } as unknown as Animation;
    };
  }
  Object.defineProperty(doc, 'defaultView', { value: Object.assign(new EventTarget(), {
    matchMedia: () => ({ matches: reduced }),
    performance: { now: () => now },
    getComputedStyle: (node: HTMLElement) => node.style,
    requestAnimationFrame(cb: FrameRequestCallback) { frames.set(++id, cb); return id; },
    cancelAnimationFrame(key: number) { frames.delete(key); },
    setTimeout(cb: () => void, ms = 0) { const key = ++timerId; timers.set(key, { at: now + ms, cb }); return key; },
    clearTimeout(key: number) { timers.delete(key); },
  }) });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  const host = doc.createElement('div');
  doc.body.append(host);
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = '<main data-slot="stage"><section data-slot="result-card"></section></main>';
  const view = createGuideView({ host, signal: new AbortController().signal, dispose() {}, resourceUrl: (src: string) => ({ ok: true, value: src }) }, doc.body, () => false);
  const played: string[] = [];
  Object.assign(view.uiCtx, { playSfx: (id: string) => played.push(id) });
  const onSlamImpact = vi.fn();
  const onCurtainCovered = vi.fn();
  const flow = createDiveResult(view, { onSlamImpact, onCurtainCovered });
  const root = view.slot('result-card');
  const text = (selector: string) => root.querySelector(selector)?.textContent;
  const settleMicro = async () => { for (let i = 0; i < 6; i++) await Promise.resolve(); };
  const frame = async (ms: number = RESULT_MOTION.levelMs) => {
    now += ms;
    for (const [key, item] of [...timers]) {
      if (item.at <= now) { timers.delete(key); item.cb(); }
    }
    for (const rec of animateCalls) {
      if (!rec.done && rec.endAt <= now) rec.finish();
    }
    await settleMicro();
    for (const [key, cb] of [...frames]) { frames.delete(key); cb(now); }
    await settleMicro();
  };
  return { flow, root, text, frame, frames, timers, animateCalls, onSlamImpact, onCurtainCovered, played };
}

afterEach(() => vi.unstubAllGlobals());

it('animates 4-act settlement entrance, releases curtain once covered, slides pages horizontally, and eases through level-up bursts', async () => {
  const s = createSession(1);
  s.screen = 'dive';
  s.company.profile.merit = 15000;
  s.dive.phase = 'success';
  s.dive.bag.items = [{ id: 'amber', antique: true, appraisal: 3 }, ...Array.from({ length: 7 }, () => plain('knife'))];
  s.dive.safetyBox = { item: plain('watch') };
  finishDive(s);
  const r = publicSession(s).settlement!;
  expect([r.meritBefore, r.sales, r.meritAfter]).toEqual([15000, 94000, 109000]);

  const { flow, root, text, frame, frames, animateCalls, onSlamImpact, onCurtainCovered, played } = mount();
  root.dataset.resultCurtain = 'covered';
  root.dataset.resultSkip = 'true';
  root.dataset.resultIntro = 'settled';
  flow.enter(r);
  expect(root.dataset.resultActive).toBe('true');
  expect(root.dataset.resultCurtain).toBeUndefined();
  expect(root.dataset.resultShadow).toBeUndefined();
  expect(root.dataset.resultSkip).toBeUndefined();
  expect(root.dataset.resultIntro).toBeUndefined();
  expect(flow.isIntroPlaying()).toBe(true);
  expect(text('.result-title')).toBe('撤离成功');
  expect(text('.result-subtitle')).toBe('EXTRACTION COMPLETE');
  expect(root.querySelectorAll('.result-char')).toHaveLength('EXTRACTION COMPLETE'.length);
  expect([...root.querySelectorAll('.result-item-row')].map(row => row.childElementCount)).toEqual([5, 4]);
  expect(text('.result-item-name')).toBe('[古董] 虫珀原石标本');
  expect(text('.result-item-price')).toBe('75,000');
  expect(text('.result-sales')).toBe('带出总价值  0');
  expect(decodeURIComponent(root.querySelector<HTMLImageElement>('.result-sales .credit-star')!.src)).toContain('stroke="#000000"');

  // Corner stripes and halftone dot rows stay strictly hidden (visibility: hidden + opacity: 0) until curtain finishes rising.
  const stripeTl = root.querySelector<HTMLElement>('.result-stripe--tl')!;
  const stripeBr = root.querySelector<HTMLElement>('.result-stripe--br')!;
  const dotRows = [...root.querySelectorAll<HTMLElement>('.result-dot-row')];
  expect(dotRows).toHaveLength(6);
  for (const node of [stripeTl, stripeBr, ...dotRows]) {
    expect(node.style.getPropertyValue('visibility')).toBe('hidden');
    expect(node.style.getPropertyValue('opacity')).toBe('0');
  }
  expect(animateCalls.some(call => call.el.classList.contains('result-stripe') || call.el.classList.contains('result-dot-row'))).toBe(false);

  // HTML ocean veil and 2D VFX canvas are removed; 3D veil + 3D voxel VFX render behind the white curtain.
  expect(root.querySelector('.result-ocean-veil')).toBeNull();
  expect(root.querySelector('.result-vfx-canvas')).toBeNull();
  expect(onSlamImpact).not.toHaveBeenCalled();

  // Only the Z-axis title slam uses temporary scale transform (cleared on finish); all other text uses integer layout props.
  const itemCalls = animateCalls.filter(call => call.el.classList.contains('result-item'));
  expect(itemCalls).toHaveLength(9);
  expect(itemCalls[0].timing.delay).toBe(RESULT_MOTION.itemBaseDelayMs);
  expect(itemCalls[1].timing.delay).toBe(RESULT_MOTION.itemBaseDelayMs + RESULT_MOTION.itemStaggerMs);
  expect(animateCalls.some(call => call.el.classList.contains('result-item-accent'))).toBe(true);
  expect(animateCalls.some(call => call.el.classList.contains('result-curtain'))).toBe(true);
  const titleCalls = animateCalls.filter(call => call.el.classList.contains('result-title'));
  const titleSlam = titleCalls.find(call => call.frames.some(f => f.transform === `scale(${RESULT_MOTION.slamStartScale})`));
  const titleRise = titleCalls.find(call => call.frames.some(f => f.top !== undefined));
  expect(titleSlam).toBeDefined();
  expect(titleSlam?.frames.some(f => f.transform === `scale(${RESULT_MOTION.slamImpactScale})`)).toBe(true);
  expect(titleRise?.frames.every(f => f.transform === undefined && f.filter === undefined)).toBe(true);
  for (const call of animateCalls) {
    if (call.el.classList.contains('result-subtitle')
      || call.el.classList.contains('result-char') || call.el.classList.contains('result-sales')
      || call.el.classList.contains('result-item') || call.el.classList.contains('result-continue')) {
      expect(call.frames.every(f => f.transform === undefined && f.filter === undefined)).toBe(true);
    }
  }

  // Before curtain starts rising, text-shadow remains active; at curtainStartMs (when text begins rising & turning dark), shadow turns off early.
  await frame(RESULT_MOTION.curtainStartMs - 50);
  expect(root.dataset.resultShadow).toBeUndefined();
  await frame(50);
  expect(root.dataset.resultShadow).toBe('off');
  expect(root.dataset.resultCurtain).toBeUndefined();

  // Before white curtain reaches top, 3D scene is NOT released yet, slam impact fired once, title slam cleared its transform, stripes/dots stay hidden, and success has no shake.
  await frame(RESULT_MOTION.curtainMs - 50);
  expect(onSlamImpact).toHaveBeenCalledTimes(1);
  expect(onSlamImpact).toHaveBeenCalledWith('success');
  expect(played.filter(id => id === 'result-success')).toHaveLength(1);
  expect(played.filter(id => id === 'result-rescue')).toHaveLength(0);
  expect(animateCalls.some(call => call.el.classList.contains('result-title') && call.frames.some(f => f.marginLeft !== undefined))).toBe(false);
  expect(animateCalls.some(call => call.el.classList.contains('result-stripe') || call.el.classList.contains('result-dot-row'))).toBe(false);
  for (const node of [stripeTl, stripeBr, ...dotRows]) {
    expect(node.style.getPropertyValue('visibility')).toBe('hidden');
    expect(node.style.getPropertyValue('opacity')).toBe('0');
  }
  expect(onCurtainCovered).not.toHaveBeenCalled();
  expect(root.dataset.resultCurtain).toBeUndefined();
  expect(root.querySelector<HTMLElement>('.result-title')?.style.getPropertyValue('transform')).toBe('');

  // Curtain finishes covering -> triggers onCurtainCovered once and starts explicit corner stripe + dot-row entrance tweens.
  await frame(50);
  expect(onCurtainCovered).toHaveBeenCalledTimes(1);
  expect(root.dataset.resultCurtain).toBe('covered');
  const tlCall = animateCalls.find(call => call.el === stripeTl);
  const brCall = animateCalls.find(call => call.el === stripeBr);
  expect(tlCall?.frames[0]?.transform).toBe('translate(-100%, -100%)');
  expect(tlCall?.frames[0]?.opacity).toBe('0');
  expect(tlCall?.timing.duration).toBe(RESULT_MOTION.stripeMs);
  expect(brCall?.frames[0]?.transform).toBe('translate(100%, 100%)');
  expect(brCall?.timing.delay).toBe(RESULT_MOTION.stripeStaggerMs);
  const dotCalls = animateCalls.filter(call => call.el.classList.contains('result-dot-row'));
  expect(dotCalls).toHaveLength(6);
  expect(dotCalls[0].timing.delay).toBe(0);
  expect(dotCalls[1].timing.delay).toBe(RESULT_MOTION.dotsRowStaggerMs);
  expect(dotCalls[3].timing.delay).toBe(RESULT_MOTION.dotsBottomDelayMs);
  expect(dotCalls.every(call => call.frames.every(f => f.transform === undefined && f.filter === undefined))).toBe(true);

  // Sales node finishes slide-in BEFORE continue button settles -> keeps data-result-revealed="true" so CSS never re-hides it.
  const salesNode = root.querySelector<HTMLElement>('.result-sales')!;
  expect(salesNode.dataset.resultRevealed).toBeUndefined();
  await frame(RESULT_MOTION.headerMs);
  expect(root.dataset.resultIntro).toBeUndefined();
  expect(salesNode.dataset.resultRevealed).toBe('true');
  expect(salesNode.style.getPropertyValue('opacity')).toBe('');

  // Sales value rolls up ease-out over dynamic rollMs and hops in gold on settle.
  const rollMs = salesRollDuration(9, false);
  await frame(rollMs / 2 - RESULT_MOTION.headerMs);
  const midSales = Number((text('.result-sales') ?? '').replace(/[^\d]/g, ''));
  expect(midSales).toBeGreaterThan(r.sales / 2);
  expect(midSales).toBeLessThan(r.sales);
  await frame(rollMs / 2);
  expect(text('.result-sales')).toBe('带出总价值  94,000');
  expect(animateCalls.some(call => call.el.classList.contains('result-sales') && call.frames.some(f => f.marginTop === `-${RESULT_MOTION.salesHopOffset}px`))).toBe(true);
  await frame(RESULT_MOTION.salesHopMs + 300);
  expect(flow.isIntroPlaying()).toBe(false);

  // Page 1 -> Page 2 glides both full-stage sheets side by side along integer `left` after the 180ms pause.
  const persistentTitle = root.querySelector('.result-title');
  const persistentSales = root.querySelector('.result-sales');
  const persistentContinue = root.querySelector<HTMLButtonElement>('.result-continue');
  animateCalls.length = 0;
  flow.next();
  expect(root.querySelector('.result-title')).toBe(persistentTitle);
  expect(root.querySelector('.result-sales')).toBe(persistentSales);
  expect(root.querySelector('.result-continue')).toBe(persistentContinue);
  expect(persistentContinue?.dataset.uiAction).toBe('base');
  const itemsExit = animateCalls.find(call => call.el.classList.contains('result-items'));
  expect(itemsExit?.frames[0]?.left).toBe('0px');
  expect(itemsExit?.frames[1]?.left).toBe(`${-RESULT_MOTION.pageSlideWidth}px`);
  expect(itemsExit?.timing.delay).toBe(RESULT_MOTION.pageSwitchDelayMs);
  expect(itemsExit?.timing.duration).toBe(RESULT_MOTION.pageSwitchMs);
  expect(itemsExit?.frames.every(f => f.transform === undefined && f.opacity === undefined)).toBe(true);
  const rankEnter = animateCalls.find(call => call.el.classList.contains('result-rank'));
  expect(rankEnter?.frames[0]?.left).toBe(`${RESULT_MOTION.pageSlideWidth + RESULT_LAYOUT['card-x']}px`);
  expect(rankEnter?.frames[1]?.left).toBe(`${RESULT_LAYOUT['card-x']}px`);
  expect(rankEnter?.timing.delay).toBe(RESULT_MOTION.pageSwitchDelayMs);
  expect(rankEnter?.timing.duration).toBe(RESULT_MOTION.pageSwitchMs);
  expect(rankEnter?.frames.every(f => f.transform === undefined && f.opacity === undefined)).toBe(true);

  const caption = () => text('.profile-merit-number');
  const badge = () => text('.result-level');
  const rankCard = () => root.querySelector<HTMLElement>('.result-rank')!;
  expect(rankCard().dataset.zeroGain).toBeUndefined();
  expect(caption()).toBe('15,000 / 25,000');
  await frame(RESULT_MOTION.rankRollDelayMs);
  expect(caption()).toBe('15,000 / 25,000');

  // Non-linear ease-out midpoint exceeds linear midpoint (20,000).
  await frame(RESULT_MOTION.levelMs / 2);
  const midMerit = Number((caption() ?? '').split('/')[0].replace(/[^\d]/g, ''));
  expect(midMerit).toBeGreaterThan(20000);
  expect(midMerit).toBeLessThan(25000);

  // Reaches 100%, enters highlight pause before jumping to LV02.
  await frame(RESULT_MOTION.levelMs / 2);
  expect(root.querySelector('.profile-merit-fill')?.getAttribute('style')).toContain('100%');
  expect(rankCard().dataset.levelBurst).toBe('true');
  expect(badge()).toBe('LV01');
  await frame(RESULT_MOTION.levelUpPauseMs / 2);
  expect(badge()).toBe('LV01');
  animateCalls.length = 0;
  await frame(RESULT_MOTION.levelUpPauseMs / 2);
  expect(rankCard().dataset.levelBurst).toBeUndefined();
  expect(badge()).toBe('LV02');
  expect(root.querySelector('.profile-merit-fill')?.getAttribute('style')).toContain('width:0%');
  for (const cls of ['.result-level', '.result-rank-name', '.result-rank-path']) {
    const hop = animateCalls.find(call => call.el === root.querySelector(cls));
    expect(hop, cls).toBeDefined();
    expect(hop!.frames.every(f => f.transform === undefined)).toBe(true);
  }

  // Finishes LV02 -> LV03 jump.
  await frame(RESULT_MOTION.levelMs);
  await frame(RESULT_MOTION.levelUpPauseMs);
  await frame(RESULT_MOTION.levelMs);
  expect([badge(), text('.result-rank-name'), caption()]).toEqual(['LV03', '正式打捞员', '4,000 / 180,000']);
  expect(text('.result-rank-path')).toBe('LV01  →  LV03');
  expect(frames.size).toBe(0);
  expect(played.filter(id => id === 'result-merit-tick').length).toBeGreaterThan(0);
  expect(played.filter(id => id === 'result-level-up')).toHaveLength(2);

  // Interrupting Page 1 entrance mid-flight via skipIntro or leave cleans all frames and VFX.
  flow.leave();
  expect(root.dataset.resultActive).toBeUndefined();
  expect(frames.size).toBe(0);
});

it('triggers lightweight 2D title micro-shake on rescue slam impact, animates rescue heading via margin-top, and supports guarded skipIntro', async () => {
  const s = createSession(4);
  s.screen = 'dive';
  s.dive.phase = 'failure';
  s.dive.failure = 'oxygen';
  s.dive.safetyBox = { item: plain('watch') };
  finishDive(s);
  const r = publicSession(s).settlement!;

  const { flow, root, text, frame, frames, timers, animateCalls, onSlamImpact, onCurtainCovered, played } = mount();
  flow.enter(r);
  const headingCall = animateCalls.find(call => call.el.classList.contains('result-items-heading'));
  expect(headingCall).toBeDefined();
  expect(headingCall?.frames.every(f => f.top === undefined)).toBe(true);
  expect(headingCall?.frames[0]?.marginTop).toBe(`${RESULT_MOTION.salesOffset}px`);
  expect(flow.isIntroPlaying()).toBe(true);
  expect(onCurtainCovered).not.toHaveBeenCalled();

  // Early residual click during guard window does not skip intro.
  root.click();
  expect(flow.isIntroPlaying()).toBe(true);
  expect(onCurtainCovered).not.toHaveBeenCalled();

  // Slam impact triggers onSlamImpact('rescue') + result-rescue + lightweight <= 5px 220ms 2D title bounce in rescue mode.
  await frame(RESULT_MOTION.introStartDelayMs + RESULT_MOTION.slamImpactMs);
  expect(onSlamImpact).toHaveBeenCalledTimes(1);
  expect(onSlamImpact).toHaveBeenCalledWith('rescue');
  expect(played).toEqual(['result-rescue']);
  const shakeCall = animateCalls.find(call => call.el.classList.contains('result-title') && call.frames.some(f => f.marginLeft !== undefined));
  expect(shakeCall).toBeDefined();
  expect(shakeCall?.timing.duration).toBe(RESULT_MOTION.rescueShakeMs);
  expect(shakeCall?.frames.every(f => f.transform === undefined && f.filter === undefined)).toBe(true);

  root.click();
  expect(flow.isIntroPlaying()).toBe(true);
  expect(onCurtainCovered).not.toHaveBeenCalled();

  // The first act ends once the curtain has fully covered the dive.
  const curtain = animateCalls.find(call => call.el.classList.contains('result-curtain'))!;
  await frame(curtain.endAt - RESULT_MOTION.introStartDelayMs - RESULT_MOTION.slamImpactMs);
  expect(onCurtainCovered).toHaveBeenCalledTimes(1);
  root.click();
  expect(flow.isIntroPlaying()).toBe(false);
  expect(onCurtainCovered).toHaveBeenCalledTimes(1);
  expect(root.dataset.resultCurtain).toBe('covered');
  expect(root.dataset.resultSkip).toBe('true');
  expect(text('.result-sales')).toBe('带出总价值  1,500');
  expect(root.querySelector('[data-ui-action="result-next"]')).not.toBeNull();
  expect(frames.size).toBe(0);
  expect(timers.size).toBe(0);

  flow.leave();
  expect(frames.size).toBe(0);
  expect(timers.size).toBe(0);
});

it.each(['oxygen', 'breach'] as const)('settles %s immediately in reduced-motion with muted zero-gain styling and recovered items', failure => {
  const s = createSession(2);
  s.screen = 'dive';
  s.dive.phase = 'failure';
  s.dive.failure = failure;
  s.dive.bag.items = [plain('telescope')];
  if (failure === 'breach') {
    s.company.profile.merit = 18_864_000;
    s.dive.safetyBox = { item: plain('watch') };
  }
  finishDive(s);
  const { flow, root, text, frames, onCurtainCovered } = mount(true);
  flow.enter(publicSession(s).settlement!);
  expect(flow.isIntroPlaying()).toBe(false);
  expect(onCurtainCovered).toHaveBeenCalledTimes(1);
  expect(root.dataset.resultCurtain).toBe('covered');
  expect(text('.result-title')).toBe(failure === 'breach' ? '装备密封破损' : '氧气耗尽');
  expect(text('.result-subtitle')).toBe('你呼叫了紧急救援');
  if (failure === 'breach') {
    expect(root.querySelectorAll('.pop-slot--result-rescue')).toHaveLength(1);
    expect([text('.result-item-name'), text('.result-item-price')]).toEqual(['船员旧怀表', '1,500']);
    expect(root.textContent).not.toContain('安全箱');
  } else expect(text('.result-empty')).toBe('未带出藏品');
  flow.next();
  const card = root.querySelector<HTMLElement>('.result-rank')!;
  expect(card.dataset.zeroGain).toBe(failure === 'oxygen' ? 'true' : undefined);
  expect([text('.result-rank-path'), text('.profile-merit-number')]).toEqual(failure === 'breach'
    ? ['LV09  →  LV10', 'MAX 已满级'] : ['潜水等级 +0', '0 / 25,000']);
  expect(root.querySelector('[data-ui-action="base"]')).not.toBeNull();
  expect(frames.size).toBe(0);
});

it.each(['success', 'failure'] as const)('keeps the 3D canvas visible until the %s settlement curtain covers it', async phase => {
  const win = parseHTML('<html><body><div id="app-shell"><canvas id="app"></canvas></div></body></html>');
  const doc = win.document;
  const startedAt = performance.now();
  const animateRecords: Array<{ el: HTMLElement; frames: Keyframe[]; timing: KeyframeAnimationOptions; finish(): void }> = [];
  win.HTMLElement.prototype.animate = function (keyframes: Keyframe[], timing: KeyframeAnimationOptions) {
    let settle!: () => void;
    const finished = new Promise<void>(resolve => { settle = resolve; });
    const rec = { el: this, frames: keyframes, timing, finish() { settle(); } };
    animateRecords.push(rec);
    return { finished, cancel() { settle(); } } as unknown as Animation;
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
    const canvas = doc.querySelector<HTMLElement>('canvas#app')!;
    const sendState = (sceneMode: 'dive' | 'none') => port.dispatchEvent(new MessageEvent('message', { data: {
      ...publicSession(s), channel: 'salvage/state', saveLoaded: true, save: toSave(s, true),
      newGameSequence: 0, startSequence: 1, sceneMode, sceneReady: sceneMode === 'dive', sceneFailed: false,
      pointerLocked: s.screen === 'dive', position: [0, 0, 0], yaw: 0, pitch: 0,
      chart: null, bagOpen: false, alert: null,
      gallery: null, roomLab: false, roomLabSeed: 0,
    } }));

    // Boot loading curtain finishes on initial dive state.
    sendState('dive');
    await vi.waitFor(() => {
      for (const rec of [...animateRecords]) rec.finish();
      expect(shadow.querySelector<HTMLElement>('[data-slot="loading-screen"]')?.hidden).toBe(true);
    }, { interval: 5 });

    // Transition dive -> result while 3D scene is temporarily kept as backdrop.
    s.dive.phase = phase;
    if (phase === 'failure') s.dive.failure = 'oxygen';
    finishDive(s);
    animateRecords.length = 0;
    sendState('dive');

    const diveSlot = shadow.querySelector<HTMLElement>('[data-slot="dive"]')!;
    const promptSlot = shadow.querySelector<HTMLElement>('[data-slot="prompt"]')!;
    expect(diveSlot.hidden).toBe(false);
    expect(diveSlot.dataset.hudExiting).toBe('true');
    expect(canvas.style.visibility).toBe('visible');
    expect(promptSlot.hidden).toBe(true);
    expect(posted.some(m => m.action === 'result-release-scene')).toBe(false);
    expect(animateRecords.some(r => r.el.classList.contains('dive-timer') && r.frames[1]?.marginTop === `${RESULT_MOTION.hudTopExitOffset}px`)).toBe(true);
    expect(animateRecords.some(r => r.el.classList.contains('dive-health') && r.frames[1]?.marginTop === `${RESULT_MOTION.hudBottomExitOffset}px`)).toBe(true);
    expect(animateRecords.some(r => r.el.classList.contains('reticle') && r.frames[1]?.marginLeft === `${RESULT_MOTION.hudCenterExitOffset}px`)).toBe(true);

    // Space cannot skip the opening act. It can finish the white items page.
    doc.dispatchEvent(Object.assign(new win.Event('keydown', { cancelable: true }), { code: 'Space' }));
    expect(posted.some(m => m.action === 'result-release-scene')).toBe(false);
    animateRecords.find(rec => rec.el.classList.contains('result-curtain'))!.finish();
    await vi.waitFor(() => expect(canvas.style.visibility).toBe('hidden'), { interval: 5 });
    doc.dispatchEvent(Object.assign(new win.Event('keydown', { cancelable: true }), { code: 'Space' }));
    expect(posted.some(m => m.action === 'result-release-scene')).toBe(true);
    expect(canvas.style.visibility).toBe('hidden');
    expect(diveSlot.hidden).toBe(true);
    expect(promptSlot.hidden).toBe(true);

    const btn = shadow.querySelector<HTMLButtonElement>('[data-ui-action="result-next"]')!;
    expect(btn).not.toBeNull();

    // Second Space triggers pressKey -> switches to Page 2.
    doc.dispatchEvent(Object.assign(new win.Event('keydown', { cancelable: true }), { code: 'Space' }));
    expect(btn.classList.contains('is-key-pressed')).toBe(true);
    doc.dispatchEvent(Object.assign(new win.Event('keyup', { cancelable: true }), { code: 'Space' }));
    await vi.waitFor(() => {
      for (const rec of [...animateRecords]) rec.finish();
      expect(btn.dataset.uiAction).toBe('base');
    }, { interval: 5 });
    expect(posted.some(m => m.action === 'base')).toBe(false);

    // Third Space triggers pressKey -> posts base.
    doc.dispatchEvent(Object.assign(new win.Event('keydown', { cancelable: true }), { code: 'Space' }));
    expect(btn.classList.contains('is-key-pressed')).toBe(true);
    doc.dispatchEvent(Object.assign(new win.Event('keyup', { cancelable: true }), { code: 'Space' }));
    await vi.waitFor(() => {
      for (const rec of [...animateRecords]) rec.finish();
      expect(posted.some(m => m.action === 'base')).toBe(true);
    }, { interval: 5 });
  } finally {
    ui.dispose();
  }
});

it('keeps salesNode and empty label visible via data-result-revealed before continue settles on zero-item extraction, and verifies 3D veil & FOV bounds', async () => {
  const s = createSession(9);
  s.screen = 'dive';
  s.dive.phase = 'success';
  s.dive.bag.items = [];
  finishDive(s);
  const r = publicSession(s).settlement!;
  expect(r.sales).toBe(0);
  expect(r.items).toHaveLength(0);

  const { flow, root, text, frame } = mount();
  flow.enter(r);
  const salesNode = root.querySelector<HTMLElement>('.result-sales')!;
  const emptyNode = root.querySelector<HTMLElement>('.result-empty')!;
  expect(text('.result-sales')).toBe('带出总价值  0');
  expect(salesNode.dataset.resultRevealed).toBeUndefined();
  expect(emptyNode.dataset.resultRevealed).toBeUndefined();

  await frame(RESULT_MOTION.salesDelayMs + RESULT_MOTION.headerMs);
  expect(root.dataset.resultIntro).toBeUndefined();
  expect(salesNode.dataset.resultRevealed).toBe('true');
  expect(salesNode.style.getPropertyValue('opacity')).toBe('');

  await frame(RESULT_MOTION.rescueItemDelayMs + RESULT_MOTION.rescueItemMs - (RESULT_MOTION.salesDelayMs + RESULT_MOTION.headerMs));
  expect(root.dataset.resultIntro).toBeUndefined();
  expect(emptyNode.dataset.resultRevealed).toBe('true');
  expect(emptyNode.style.getPropertyValue('opacity')).toBe('');

  flow.leave();

  // Verify 3D ocean veil curve (0.14s delay -> 0.62s fade to 0.34 -> hold to 2.80s -> 0.96s fade out) and FOV bounds.
  expect(computeVeilAlpha(0)).toBe(0);
  expect(computeVeilAlpha(0.14)).toBe(0);
  expect(computeVeilAlpha(0.45)).toBeGreaterThan(0);
  expect(computeVeilAlpha(0.45)).toBeLessThan(0.34);
  expect(computeVeilAlpha(0.76)).toBeCloseTo(0.34, 6);
  expect(computeVeilAlpha(2.80)).toBeCloseTo(0.34, 6);
  expect(computeVeilAlpha(3.28)).toBeGreaterThan(0);
  expect(computeVeilAlpha(3.28)).toBeLessThan(0.34);
  expect(computeVeilAlpha(3.76)).toBe(0);

  const fov70 = (70 * Math.PI) / 180;
  const { halfW, halfH } = computeViewportHalfExtents(fov70, RESULT_VFX_BOUNDS.planeZ);
  expect(halfH).toBeCloseTo(Math.abs(RESULT_VFX_BOUNDS.planeZ) * Math.tan(fov70 * 0.5), 6);
  expect(halfW).toBeCloseTo(halfH * (16 / 9), 6);
  expect(RESULT_VFX_BOUNDS.veilZ).toBeLessThan(RESULT_VFX_BOUNDS.planeZ);
  expect(RESULT_VFX_BOUNDS.planeZ).toBeLessThan(RESULT_VFX_BOUNDS.particleZ);
  expect(RESULT_VFX_BOUNDS.successOuterMax).toBeLessThanOrEqual(0.80);
  expect(RESULT_VFX_BOUNDS.successParticleMax).toBeLessThanOrEqual(0.82);
  expect(RESULT_VFX_BOUNDS.rescueRing0Ratio).toBe(0.54);
  expect(RESULT_VFX_BOUNDS.rescueRing1Ratio).toBe(0.64);
  expect(RESULT_VFX_BOUNDS.rescueParticleMax).toBeLessThanOrEqual(0.68);
});
