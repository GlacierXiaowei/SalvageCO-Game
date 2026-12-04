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
import { createDiveResultVfx } from '../dive-result-vfx.ts';
import { RESULT_LAYOUT, RESULT_MOTION, RESULT_VFX, STAGE } from '../tokens.ts';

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
  const onCurtainCovered = vi.fn();
  const flow = createDiveResult(view, { onCurtainCovered });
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
  return { flow, root, text, frame, frames, timers, animateCalls, onCurtainCovered };
}

afterEach(() => vi.unstubAllGlobals());

it('animates 4-act settlement entrance, releases curtain once covered, slides pages horizontally, and eases through level-up bursts', async () => {
  const s = createSession(1);
  s.screen = 'dive';
  s.company.profile.merit = 5000;
  s.dive.phase = 'success';
  s.dive.bag.items = [{ id: 'compass', antique: true, appraisal: 2 }, ...Array.from({ length: 7 }, () => plain('valve'))];
  s.dive.safetyBox = { item: plain('watch') };
  finishDive(s);
  const r = publicSession(s).settlement!;
  expect([r.meritBefore, r.sales, r.meritAfter]).toEqual([5000, 94000, 99000]);

  const { flow, root, text, frame, frames, animateCalls, onCurtainCovered } = mount();
  root.dataset.resultCurtain = 'covered';
  root.dataset.resultSkip = 'true';
  root.dataset.resultIntro = 'settled';
  flow.enter(r);
  expect(root.dataset.resultActive).toBe('true');
  expect(root.dataset.resultCurtain).toBeUndefined();
  expect(root.dataset.resultSkip).toBeUndefined();
  expect(root.dataset.resultIntro).toBeUndefined();
  expect(flow.isIntroPlaying()).toBe(true);
  expect(text('.result-title')).toBe('撤离成功');
  expect(text('.result-subtitle')).toBe('EXTRACTION COMPLETE');
  expect(root.querySelectorAll('.result-char')).toHaveLength('EXTRACTION COMPLETE'.length);
  expect([...root.querySelectorAll('.result-item-row')].map(row => row.childElementCount)).toEqual([5, 4]);
  expect(text('.result-item-name')).toBe('[古董] 航海罗盘');
  expect(text('.result-item-price')).toBe('¥ 75,000');
  expect(text('.result-sales')).toBe('带出总价值  ¥ 0');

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

  // Same-plane 2D VFX canvas sits directly between ocean veil and white curtain inside result-card.
  const vfxCanvas = root.querySelector<HTMLCanvasElement>('.result-vfx-canvas');
  expect(vfxCanvas).not.toBeNull();
  expect(vfxCanvas?.width).toBe(STAGE.width);
  expect(vfxCanvas?.height).toBe(STAGE.height);
  const children = [...root.children];
  const veilIdx = children.findIndex(el => el.classList.contains('result-ocean-veil'));
  const canvasIdx = children.findIndex(el => el.classList.contains('result-vfx-canvas'));
  const curtainIdx = children.findIndex(el => el.classList.contains('result-curtain'));
  expect(veilIdx).toBeGreaterThanOrEqual(0);
  expect(canvasIdx).toBe(veilIdx + 1);
  expect(curtainIdx).toBe(canvasIdx + 1);

  // Ocean veil uses a single continuous animation starting at opacity 0 (never snapping dark at t=0).
  const veilCalls = animateCalls.filter(call => call.el.classList.contains('result-ocean-veil'));
  expect(veilCalls).toHaveLength(1);
  expect(veilCalls[0].frames[0]?.opacity).toBe('0');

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

  // Before white curtain reaches top, 3D scene is NOT released yet, title slam cleared its transform, stripes/dots stay hidden, and success has no shake.
  await frame(RESULT_MOTION.curtainStartMs + RESULT_MOTION.curtainMs - 50);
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

  // Sales value rolls up ease-out over dynamic rollMs and hops in gold on settle.
  const rollMs = salesRollDuration(9, false);
  await frame(rollMs / 2);
  const midSales = Number((text('.result-sales') ?? '').replace(/[^\d]/g, ''));
  expect(midSales).toBeGreaterThan(r.sales / 2);
  expect(midSales).toBeLessThan(r.sales);
  await frame(rollMs / 2);
  expect(text('.result-sales')).toBe('带出总价值  ¥ 94,000');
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
  expect(caption()).toBe('5,000 / 25,000');
  await frame(RESULT_MOTION.rankRollDelayMs);
  expect(caption()).toBe('5,000 / 25,000');

  // Non-linear ease-out midpoint exceeds linear midpoint (15,000).
  await frame(RESULT_MOTION.levelMs / 2);
  const midMerit = Number((caption() ?? '').split('/')[0].replace(/[^\d]/g, ''));
  expect(midMerit).toBeGreaterThan(15000);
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
  expect([badge(), text('.result-rank-name'), caption()]).toEqual(['LV03', '正式打捞员', '99,000 / 180,000']);
  expect(text('.result-rank-path')).toBe('LV01  →  LV03');
  expect(frames.size).toBe(0);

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

  const { flow, root, text, frame, frames, timers, animateCalls, onCurtainCovered } = mount();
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

  // Slam impact triggers lightweight <= 5px 220ms 2D title bounce in rescue mode.
  await frame(RESULT_MOTION.introStartDelayMs + RESULT_MOTION.slamImpactMs);
  const shakeCall = animateCalls.find(call => call.el.classList.contains('result-title') && call.frames.some(f => f.marginLeft !== undefined));
  expect(shakeCall).toBeDefined();
  expect(shakeCall?.timing.duration).toBe(RESULT_MOTION.rescueShakeMs);
  expect(shakeCall?.frames.every(f => f.transform === undefined && f.filter === undefined)).toBe(true);

  // Fast-forward snaps curtain, fires onCurtainCovered once, clears timers, and keeps Page 1 open.
  flow.skipIntro();
  expect(flow.isIntroPlaying()).toBe(false);
  expect(onCurtainCovered).toHaveBeenCalledTimes(1);
  expect(root.dataset.resultCurtain).toBe('covered');
  expect(root.dataset.resultSkip).toBe('true');
  expect(text('.result-sales')).toBe('带出总价值  ¥ 1,500');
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
  s.dive.bag.items = [plain('silver')];
  if (failure === 'breach') {
    s.company.profile.merit = 9999000;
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

it('scatters dive HUD on entry, keeps 3D canvas visible without prompt until curtain/skip, and handles Space across pages', async () => {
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
      newGameSequence: 0, coach: null, sceneMode, sceneReady: sceneMode === 'dive', sceneFailed: false,
      pointerLocked: s.screen === 'dive', position: [0, 0, 0], yaw: 0, pitch: 0,
      chart: { deck: 1, room: null, zone: null, explored: [] }, bagOpen: false, alert: null,
      coachIndex: 0, coachTotal: 0, gallery: null, roomLab: false, roomLabSeed: 0,
    } }));

    // Boot loading curtain finishes on initial dive state.
    sendState('dive');
    await vi.waitFor(() => {
      for (const rec of [...animateRecords]) rec.finish();
      expect(shadow.querySelector<HTMLElement>('[data-slot="loading-screen"]')?.hidden).toBe(true);
    }, { interval: 5 });

    // Transition dive -> result while 3D scene is temporarily kept as backdrop.
    s.dive.phase = 'failure';
    s.dive.failure = 'oxygen';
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

    // First Space during opening fast-forwards intro, releases 3D scene, hides canvas & dive HUD, stays on Page 1.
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

it('renders bounded 2D planar voxel VFX within stage margins, enforces rescue ring contraction, and cleans up on stop or reduced motion', () => {
  let now = 0;
  let id = 0;
  const frames = new Map<number, FrameRequestCallback>();
  const win = {
    performance: { now: () => now },
    requestAnimationFrame(cb: FrameRequestCallback) { frames.set(++id, cb); return id; },
    cancelAnimationFrame(key: number) { frames.delete(key); },
  };

  let maxDx = 0;
  let maxDy = 0;
  let maxShake = 0;
  let clearCount = 0;
  let fillRectCount = 0;
  let polygonFillCount = 0;
  const mockCtx = {
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    lineWidth: 1,
    lineJoin: 'miter',
    setTransform() {},
    save() {},
    restore() {},
    translate(x: number, y: number) {
      maxShake = Math.max(maxShake, Math.abs(x), Math.abs(y));
    },
    clearRect(x: number, y: number, w: number, h: number) {
      if (x === 0 && y === 0 && w === STAGE.width && h === STAGE.height) clearCount++;
    },
    beginPath() {},
    closePath() {},
    moveTo(x: number, y: number) {
      maxDx = Math.max(maxDx, Math.abs(x - RESULT_VFX.centerX));
      maxDy = Math.max(maxDy, Math.abs(y - RESULT_VFX.centerY));
    },
    lineTo(x: number, y: number) {
      maxDx = Math.max(maxDx, Math.abs(x - RESULT_VFX.centerX));
      maxDy = Math.max(maxDy, Math.abs(y - RESULT_VFX.centerY));
    },
    fill() { polygonFillCount++; },
    stroke() {},
    fillRect(x: number, y: number, w: number, h: number) {
      fillRectCount++;
      maxDx = Math.max(maxDx, Math.abs(x + w * 0.5 - RESULT_VFX.centerX));
      maxDy = Math.max(maxDy, Math.abs(y + h * 0.5 - RESULT_VFX.centerY));
    },
  };
  const canvas = { width: 0, height: 0, getContext: () => mockCtx } as unknown as HTMLCanvasElement;
  let reduced = false;
  const vfx = createDiveResultVfx(canvas, win, () => reduced);

  const stepAll = (stepMs = 16, maxSteps = 180) => {
    let steps = 0;
    while (frames.size > 0 && steps < maxSteps) {
      now += stepMs;
      for (const [key, cb] of [...frames]) { frames.delete(key); cb(now); }
      steps++;
    }
  };

  // Success mode: zero shake, 3-facet cubes + hard-edged square bubbles, strictly bounded inside [0, 1920] x [0, 1080].
  vfx.trigger('success', 7);
  expect(vfx.isPlaying()).toBe(true);
  stepAll();
  expect(vfx.isPlaying()).toBe(false);
  expect(frames.size).toBe(0);
  expect(maxShake).toBe(0);
  expect(polygonFillCount).toBeGreaterThan(0);
  expect(fillRectCount).toBeGreaterThan(0);
  expect(maxDx).toBeLessThanOrEqual(790);
  expect(maxDy).toBeLessThanOrEqual(450);

  // Rescue mode: converged dual shockwave rings + shards + <= 5px 2D shake.
  maxDx = 0; maxDy = 0; maxShake = 0; fillRectCount = 0; polygonFillCount = 0;
  vfx.trigger('rescue', 11);
  expect(vfx.isPlaying()).toBe(true);
  stepAll();
  expect(vfx.isPlaying()).toBe(false);
  expect(frames.size).toBe(0);
  expect(maxShake).toBeGreaterThan(0);
  expect(maxShake).toBeLessThanOrEqual(5);
  expect(polygonFillCount).toBeGreaterThan(0);
  expect(fillRectCount).toBeGreaterThan(0);
  expect(maxDx).toBeLessThanOrEqual(660);
  expect(maxDy).toBeLessThanOrEqual(410);

  // Interrupting via stop() cancels rAF and clears the canvas immediately.
  vfx.trigger('success', 3);
  expect(vfx.isPlaying()).toBe(true);
  const clearsBeforeStop = clearCount;
  vfx.stop();
  expect(vfx.isPlaying()).toBe(false);
  expect(frames.size).toBe(0);
  expect(clearCount).toBeGreaterThan(clearsBeforeStop);

  // Reduced motion does not schedule rAF.
  reduced = true;
  vfx.trigger('rescue', 5);
  expect(vfx.isPlaying()).toBe(false);
  expect(frames.size).toBe(0);
});
