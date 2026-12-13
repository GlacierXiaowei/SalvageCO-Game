import { toSave } from '../../../src/logic/save.ts';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { afterEach, expect, it, vi } from 'vitest';
import { publicSession } from '../../../src/logic/projection.ts';
import { createSession } from '../../../src/logic/session.ts';
import { createGuideUi } from '../guide-controller.ts';
import { DIVE_HUD, MOTION, STAGE } from '../tokens.ts';

// ForgeaX UI already ships LinkeDOM for its importer. Use the same DOM in Node
// and supply only the browser clock and animation APIs the runtime needs.
const { parseHTML } = createRequire(import.meta.resolve('@forgeax/engine/ui'))('linkedom') as {
  parseHTML(html: string): Window & typeof globalThis;
};
const html = readFileSync(new URL('../../salvage.ui.html', import.meta.url), 'utf8');
let ui: Awaited<ReturnType<typeof createGuideUi>> | undefined;

afterEach(() => {
  vi.useRealTimers();
  ui?.dispose();
  ui = undefined;
  vi.unstubAllGlobals();
});

async function mount(reducedMotion = true, saved = true) {
  const view = parseHTML('<html><body></body></html>');
  const doc = view.document;
  const root = doc.body;
  Object.defineProperty(root, 'getBoundingClientRect', { value: () => STAGE });
  Object.defineProperty(doc, 'defaultView', { value: Object.assign(new EventTarget(), {
    performance: { now: () => clock },
    location: { search: '' },
    close() {},
    matchMedia: () => ({ matches: reducedMotion }),
    getComputedStyle(node: HTMLElement) {
      return { getPropertyValue: (name: string) =>
        animations.get(node)?.frame[name] ?? (node.style.getPropertyValue(name) || '0') };
    },
    requestAnimationFrame(tick: FrameRequestCallback) {
      nextFrame = tick;
      return 1;
    },
    cancelAnimationFrame() { nextFrame = undefined; },
  }) });
  let clock = 0;
  let nextFrame: FrameRequestCallback | undefined;
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
  vi.stubGlobal('CSS', { escape: (value: string) => value });
  vi.stubGlobal('HTMLButtonElement', view.HTMLButtonElement);
  const animations = new Map<HTMLElement, {
    frames: Keyframe[];
    timing: KeyframeAnimationOptions;
    frame: Record<string, string>;
    finish(): void;
  }>();
  Object.defineProperty(root.constructor.prototype, 'animate', {
    configurable: true,
    value(this: HTMLElement, frames: Keyframe[], timing: KeyframeAnimationOptions) {
      let finish!: () => void;
      let reject!: (error: Error) => void;
      const finished = new Promise<void>((resolve, fail) => { finish = resolve; reject = fail; });
      animations.set(this, { frames, timing, frame: {}, finish });
      return {
        finished,
        cancel: () => {
          animations.delete(this);
          reject(new Error('cancelled'));
        },
      };
    },
  });

  const actions: string[] = [];
  const rawActions: Array<Record<string, unknown>> = [];
  let startSequence = 0;
  class UiPort extends EventTarget {
    start() {}
    postMessage(message: Record<string, unknown>) {
      actions.push(String(message.action));
      rawActions.push(message);
      if (message.action === 'start') startSequence++;
    }
  }
  const port = new UiPort();
  const session = createSession(1);
  const store = { get: async () => saved ? toSave(session, true) : null, set: async () => {} };
  ui = await createGuideUi({ guid: 'modal-stack-fixture', html, css: '' }, {
    uiRoot: root,
    controlMode: { read: () => 'pointer', subscribe: () => () => {} },
    port: port as unknown as MessagePort,
  }, store);
  const shadow = ui.host.shadowRoot!;
  const slot = (name: string) => shadow.querySelector<HTMLElement>('[data-slot="' + name + '"]')!;
  const query = (selector: string, scope: ParentNode = shadow) => scope.querySelector<HTMLElement>(selector)!;
  const click = (selector: string, scope?: ParentNode) => query(selector, scope).click();
  const action = (name: string, scope?: ParentNode) => click('[data-ui-action="' + name + '"]', scope);
  const escape = () => doc.dispatchEvent(Object.assign(new view.Event('keydown'), { code: 'Escape' }));
  const key = (code: string) => doc.dispatchEvent(Object.assign(new view.Event('keydown'), { code }));
  const entries = () => [...shadow.querySelectorAll<HTMLElement>('.modal-stack-entry')];
  const scrims = () => [...shadow.querySelectorAll('.modal-stack-scrim')];
  const settle = async () => {
    // Flush controller callbacks after the Tween and Promise.all callbacks.
    for (let turn = 0; turn < 4; turn++) await Promise.resolve();
  };
  const finishMotion = async () => {
    for (const animation of animations.values()) animation.finish();
    await settle();
  };
  const state = (screen: typeof session.screen, patch: Record<string, unknown> = {}) => {
    session.screen = screen;
    port.dispatchEvent(new MessageEvent('message', { data: {
      ...publicSession(session), channel: 'salvage/state', saveLoaded: true, newGameSequence: 0, startSequence, save: {},
      position: [0, 0, 0], yaw: 0, pitch: 0, chart: null,
      sceneMode: screen === 'base' && startSequence ? 'lobby' : 'none',
      sceneCamera: 'ready', sceneReady: screen === 'base' && startSequence > 0, lobbyStationIndex: 0, lobbyStationSeq: 1,
      ...patch,
    } }));
  };
  const finishTransition = async () => {
    for (let frame = 0; frame < 12; frame++) {
      if (slot('loading-screen').hidden) return;
      await finishMotion();
      const callback = nextFrame;
      nextFrame = undefined;
      callback?.(clock += MOTION.loadingMinMs);
      await settle();
    }
    throw new Error('Loading did not finish');
  };
  state('base');
  await settle();
  await finishTransition();
  const enterHub = async () => {
    action('menu-enter');
    await finishMotion();
    await finishMotion();
    state('base');
    await settle();
    for (let frameId = 1; frameId <= MOTION.renderFrameCount; frameId++) doc.defaultView!.dispatchEvent(new CustomEvent('forgeax:frame-completed', { detail: {
      frameId, presentation: 'ready', barrelDistortion: { camera: {} },
    } }));
    await finishTransition();
    action('hub-menu');
  };
  return {
    actions,
    rawActions, session,
    slot, query, click, action, escape, key, entries, scrims, animations, settle, finishMotion, state, enterHub,
  };
}

it.each(['normal', 'fast'])('opens the shared mode dialog without a save and sends %s', async mode => {
  const v = await mount(true, false);
  v.action('menu-enter');
  await v.settle();
  const panel = v.query('.start-dialog--new');
  expect(panel.querySelector('.start-dialog-heading h2')?.textContent).toBe('新游戏');
  expect(panel.querySelector('.start-dialog-heading .pop-modal-pin-close')).toBeTruthy();
  expect(panel.querySelector('.start-dialog-warning')).toBeTruthy();
  expect([...panel.querySelectorAll('[data-mode]')].map(n => n.textContent)).toEqual(['普通', '快速']);
  v.click('[data-mode="' + mode + '"]', panel);
  await v.finishMotion();
  await v.finishMotion();
  expect(v.rawActions).toContainEqual(expect.objectContaining({ action: 'new-game', mode }));
});

it('uses the sync switch, protects the in-game value and shows the updated bindings', async () => {
  const v = await mount();
  v.action('menu-settings');
  await v.settle();
  const toggle = v.query('.start-setting-sync');
  expect(toggle.querySelector('.start-setting-sync-thumb')).toBeTruthy();
  toggle.click();
  expect(v.rawActions).toContainEqual(expect.objectContaining({ action: 'set-skip-tutorial', value: true }));
  v.session.pendingSkipTutorial = true;
  v.state('base');
  expect(toggle.getAttribute('aria-checked')).toBe('true');
  v.session.enteredGame = true;
  v.session.skipTutorial = true;
  v.state('base');
  toggle.click();
  expect(v.actions.filter(a => a === 'set-skip-tutorial')).toHaveLength(1);
  expect(v.entries()[1].textContent).toContain('该选项仅能在开始界面进行调整，且仅对新游戏生效');
  expect(toggle.getAttribute('aria-checked')).toBe('true');
  const labels = [...v.entries()[0].querySelectorAll('.start-settings-keys .start-setting-name')].map(n => n.textContent);
  expect(labels).toHaveLength(12);
  expect(labels).toEqual(expect.arrayContaining(['加速', '主动潜能', '交互', '拾取', '全部拾取', '开关夜视仪', '菜单']));
});

it('routes M, the minimap and map close controls without opening the pause menu', async () => {
  const view = await mount();
  const actions = () => view.rawActions.filter(a => a.action !== 'audio-play').map(a => a.action);
  view.state('dive', { mapOpen: false, pointerLocked: true, tutorialMode: true });
  view.key('KeyM');
  view.action('open-map');
  expect(actions().slice(-2)).toEqual(['toggle-map', 'open-map']);
  view.state('dive', { mapOpen: true, pointerLocked: false, tutorialMode: true });
  expect(view.slot('dive-map').hidden).toBe(false);
  view.key('KeyM');
  view.action('close-map', view.slot('dive-map'));
  view.escape();
  expect(actions().slice(-3)).toEqual(['toggle-map', 'close-map', 'close-map']);
  expect(view.entries()).toHaveLength(0);
  view.state('dive', { mapOpen: false, pointerLocked: false });
  expect(view.slot('dive-map').hidden).toBe(true);
  view.escape();
  expect(actions().at(-1)).toBe('pause');
});

it('only restores audio and render-scale defaults when the confirmation is accepted', async () => {
  const view = await mount();
  view.action('menu-settings');
  await view.settle();
  const [settings] = view.entries();
  const tabs = [...settings.querySelectorAll<HTMLButtonElement>('.start-settings-tab')];
  expect(tabs.map(t => t.textContent?.trim())).toEqual(['游戏', '画面', '音频', '按键', '关于']);
  expect(tabs.map(t => t.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false', 'false', 'false']);
  tabs[1].click();
  const resetBtn = view.query('.start-settings-reset', settings) as HTMLButtonElement;
  expect(resetBtn.hidden).toBe(false);
  const options = [...settings.querySelectorAll<HTMLButtonElement>('.start-setting-option')];
  expect(options.map(o => o.textContent?.trim())).toEqual(['720P', '1080P', '无上限']);
  expect(options.map(o => o.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false']);

  options[0].click();
  expect(options.map(o => o.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false']);
  expect(view.rawActions).toContainEqual(expect.objectContaining({ action: 'render-scale', maxRenderShortSide: 720 }));

  options[2].click();
  expect(options.map(o => o.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true']);
  expect(view.rawActions).toContainEqual(expect.objectContaining({ action: 'render-scale', maxRenderShortSide: 0 }));

  tabs[3].click();
  expect(resetBtn.hidden).toBe(true);
  tabs[2].click();
  expect(resetBtn.hidden).toBe(false);

  const slider = view.query('.start-setting-volume', settings) as HTMLInputElement;
  slider.value = '35';
  const input = slider.ownerDocument.createEvent('Event');
  input.initEvent('input', true, false);
  slider.dispatchEvent(input);
  view.action('menu-settings-reset', settings);
  await view.settle();
  view.action('close-modal', view.entries()[1]);
  await view.settle();
  expect(slider.value).toBe('35');
  expect(options.map(o => o.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true']);
  view.action('menu-settings-reset', settings);
  await view.settle();
  view.action('menu-settings-reset-confirm', view.entries()[1]);
  await view.settle();
  expect(slider.value).toBe('75');
  expect(options.map(o => o.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false']);
  expect(view.rawActions).toContainEqual(expect.objectContaining({ action: 'audio-volume', audio: { music: 0.75, sfx: 0.75 } }));
  expect(view.rawActions).toContainEqual(expect.objectContaining({ action: 'render-scale', maxRenderShortSide: 1080 }));
});

it.each([
  ['设置', '.start-dialog--settings'],
  ['潜水员档案', '.profile-panel[aria-label="潜水员档案"]'],
])('replaces the hub menu when opening %s and returns directly to the hub when closed', async (label, selector) => {
  const view = await mount();
  await view.enterHub();
  await view.settle();
  const [menu] = view.entries();
  view.click(`[aria-label="${label}"]`, menu);
  await view.settle();
  expect(menu.isConnected).toBe(false);
  expect(view.entries()).toHaveLength(1);
  expect(view.entries()[0].querySelector(selector)).not.toBeNull();
  expect(view.scrims()).toHaveLength(1);

  await view.settle();
  view.action('close-modal', view.entries()[0]);
  await view.settle();
  expect(view.entries()).toHaveLength(0);
  expect(view.slot('hub').inert).toBe(false);
});

it('finishes the hub menu leave motion even if the replacement is dismissed first', async () => {
  const view = await mount(false);
  await view.enterHub();
  await view.finishMotion();
  const [menu] = view.entries();
  const panel = view.query('.hub-menu-panel', menu);
  const scrim = view.query('.modal-stack-scrim', menu);
  view.action('menu-settings', menu);
  const [, settings] = view.entries();
  expect(view.entries().map(entry => entry.dataset.modalPhase)).toEqual(['leave', 'enter']);
  expect(panel.inert).toBe(true);
  expect(view.animations.get(panel)?.timing.delay).toBe(95);
  expect(view.animations.get(panel)?.frames.at(-1)).toEqual({ marginTop: '1080px', marginBottom: '-1080px' });
  expect(view.animations.get(scrim)?.frames.at(-1)).toEqual({ opacity: '0' });

  view.escape();
  view.animations.get(view.query('.start-dialog--settings', settings))!.finish();
  view.animations.get(view.query('.modal-stack-scrim', settings))!.finish();
  await view.settle();
  expect(view.entries()).toEqual([menu]);
  expect(menu.dataset.modalPhase).toBe('leave');
  expect(view.slot('hub').inert).toBe(true);
  view.action('hub-menu');
  expect(view.entries()).toEqual([menu]);

  await view.finishMotion();
  expect(view.entries()).toHaveLength(0);
  expect(view.animations.size).toBe(0);
  expect(view.slot('hub').inert).toBe(false);
});

it('reverses from the live enter frame and handles rapid Escape presses one layer at a time', async () => {
  const view = await mount(false);
  await view.enterHub();
  await view.finishMotion();
  expect(view.entries()).toHaveLength(1);
  const [menu] = view.entries();
  view.action('menu-settings', menu);
  await view.finishMotion();
  expect(view.entries()).toHaveLength(1);
  const [settings] = view.entries();
  view.action('menu-settings-reset', settings);
  const [, prompt] = view.entries();
  expect(view.entries().map(entry => entry.dataset.modalPhase)).toEqual(['open', 'enter']);
  view.action('close-modal', prompt);
  expect(prompt.dataset.modalPhase).toBe('enter');
  const panel = view.query('.pop-confirm-modal', prompt);
  const scrim = view.query('.modal-stack-scrim', prompt);
  view.animations.get(panel)!.frame = { 'margin-top': '412px', 'margin-bottom': '-412px' };
  view.animations.get(scrim)!.frame = { opacity: '0.35' };
  view.escape();
  expect(prompt.dataset.modalPhase).toBe('leave');
  expect(view.animations.get(panel)!.frames).toEqual([
    { marginTop: '412px', marginBottom: '-412px' },
    { marginTop: '1080px', marginBottom: '-1080px' },
  ]);
  expect(view.animations.get(scrim)!.frames[0]).toEqual({ opacity: '0.35' });

  view.escape();
  await view.finishMotion();
  expect(view.entries()).toEqual([settings]);
  expect(settings.dataset.modalPhase).toBe('leave');
  await view.finishMotion();
  expect(view.entries()).toHaveLength(0);
  expect(view.scrims()).toHaveLength(0);
  expect(view.animations.size).toBe(0);
  expect(view.slot('hub').inert).toBe(false);
});

it.each([
  ['profile-rewards', '等级与奖励', 'back button'],
  ['profile-details', '详细数据', 'Escape'],
  ['profile-details', '详细数据', 'back button'],
])('uses standard modal motion for %s and returns with %s (%s)', async (action, label, method) => {
  const view = await mount(false);
  await view.enterHub();
  await view.finishMotion();
  view.click('[aria-label="潜水员档案"]', view.entries()[0]);
  await view.finishMotion();
  const [profile] = view.entries();

  view.action(action, profile);
  view.action(action, profile);
  view.escape();
  expect(view.entries()).toEqual([profile]);
  expect(profile.dataset.modalPhase).toBe('leave');
  const leave = { delay: MOTION.modalFoldMs, duration: MOTION.modalLeave.duration };
  const panel = view.query('.pop-panel', profile);
  const pin = view.query('.pop-modal-pin-close', profile);
  const scrim = view.query('.modal-stack-scrim', profile);
  expect(view.animations.get(panel)?.timing).toMatchObject({ ...leave, easing: MOTION.modalLeave.easing });
  expect(view.animations.get(pin)?.timing).toMatchObject(leave);
  expect(view.animations.get(scrim)?.timing).toMatchObject({ ...leave, easing: MOTION.modalLeave.easing });
  expect(view.animations.get(scrim)?.frames).toEqual([{ opacity: '1' }, { opacity: '0' }]);
  expect(view.slot('hub').inert).toBe(true);
  await view.finishMotion();
  const [rewards] = view.entries();
  expect(profile.isConnected).toBe(false);
  expect(view.entries()).toHaveLength(1);
  expect(rewards.dataset.modalPhase).toBe('enter');
  const nextScrim = view.query('.modal-stack-scrim', rewards);
  expect(view.animations.get(nextScrim)?.frames).toEqual([{ opacity: '0' }, { opacity: '1' }]);
  expect(view.animations.get(nextScrim)?.timing).toMatchObject(MOTION.scrimEnter);
  expect(rewards.textContent).toContain(label);
  if (action === 'profile-details') {
    expect(rewards.querySelector('.profile-details-panel')).not.toBeNull();
    expect(rewards.querySelector('.pop-modal-pin-close')).toBeNull();
  }
  await view.finishMotion();

  if (method === 'back button') view.action('profile-back', rewards);
  else view.escape();
  view.escape();
  expect(view.entries()).toEqual([rewards]);
  expect(rewards.dataset.modalPhase).toBe('leave');
  await view.finishMotion();
  const [returned] = view.entries();
  expect(rewards.isConnected).toBe(false);
  expect(view.entries()).toHaveLength(1);
  expect(returned.dataset.modalPhase).toBe('enter');
  expect(returned.querySelector('[aria-label="潜水员档案"]')).not.toBeNull();
});

it('keeps underwater pause active when a child closes and resumes once after the last pop', async () => {
  const view = await mount();
  view.state('dive');
  view.action('toggle-bag');
  expect(view.actions).toContain('toggle-bag');
  view.escape();
  await view.settle();
  expect(view.entries()).toHaveLength(1);
  const [pause] = view.entries();
  expect(pause.querySelector('.dive-esc-modal')).not.toBeNull();
  expect([...pause.querySelectorAll('.dive-esc-btn .pop-btn-label')].map(n => n.textContent))
    .toEqual(['继续下潜', '设置', '直接放弃']);
  const primaryEscBtn = pause.querySelector<HTMLElement>('.dive-esc-btn--primary')!;
  expect(primaryEscBtn.classList.contains('pop-tier--m')).toBe(true);
  expect(primaryEscBtn.style.getPropertyValue('--fx-offset')).toBe('9px');
  view.action('menu-settings', pause);
  await view.settle();
  expect(view.entries()).toHaveLength(2);
  expect(view.entries()[1].querySelector('.start-dialog--settings')).not.toBeNull();
  view.escape();
  await view.settle();
  expect(view.entries()).toEqual([pause]);
  expect(view.actions.filter(action => action === 'resume')).toHaveLength(0);
  view.action('open-abort-confirm', pause);
  view.escape();
  await view.settle();
  expect(view.entries()).toEqual([pause]);
  expect(view.actions.filter(action => action === 'resume')).toHaveLength(0);
  view.escape();
  await view.settle();
  expect(view.entries()).toHaveLength(0);
  expect(view.actions.filter(action => action === 'pause' || action === 'resume')).toEqual(['pause', 'resume']);
});

it('clears every panel and scrim before completing a cross-screen confirmation', async () => {
  const view = await mount(false);
  view.state('dive');
  view.escape();
  await view.finishMotion();
  expect(view.entries()).toHaveLength(1);
  const [pause] = view.entries();
  view.action('open-abort-confirm', pause);
  await view.finishMotion();
  const [, confirm] = view.entries();
  view.action('confirm-abort', confirm);
  expect(view.actions).not.toContain('abort');
  await view.finishMotion();
  expect(view.entries()).toHaveLength(0);
  expect(view.scrims()).toHaveLength(0);
  expect(view.animations.size).toBe(0);
  expect(view.slot('modal-layer').hidden).toBe(true);
  expect(view.actions.filter(action => action === 'resume' || action === 'abort')).toEqual(['abort']);
});

it('opens item detail modal, drops item, confirms safety box storage, and matches abort confirm copy', async () => {
  const view = await mount();
  view.state('dive', {
    bagOpen: true,
    bag: { items: [{ id: 'amber', antique: true, price: 37500, kg: 0.8 }] },
    safetyBox: { item: null },
  });
  await view.settle();

  // Open item detail from bag slot
  view.action('open-item-detail', view.slot('inventory'));
  await view.settle();
  expect(view.entries()).toHaveLength(1);
  const [detail] = view.entries();
  expect(detail.querySelector('.dive-detail-title')?.textContent).toBe('[古董] 虫珀原石标本');
  expect(detail.querySelector('.dive-detail-meta')?.textContent).toBe('0.8 kg    37,500');
  expect(detail.querySelector('.dive-detail-desc')?.textContent).toContain('翅脉');
  expect(detail.querySelector('.dive-detail-btn--drop')?.querySelector('.pop-shadow')).toBeNull();

  // Item detail has no safety-store button; drag loot into safe slot stages it without opening confirm,
  // cancel keeps staged item for re-save, closing bag clears stage, and confirm posts safety-store.
  expect(detail.querySelector('[data-ui-action="open-safety-confirm"]')).toBeNull();
  view.escape();
  await view.settle();
  expect(view.entries()).toHaveLength(0);

  const stageFirstLoot = () => {
    const loot0 = view.query('.dive-inv-grid--loot [data-loot-slot="0"]', view.slot('inventory'));
    const safeBox = view.query('.dive-inv-section--safe', view.slot('inventory'));
    const rect = (left: number, top: number, size = 60) => () => ({
      left, top, right: left + size, bottom: top + size, width: size, height: size,
    });
    Object.defineProperty(loot0, 'getBoundingClientRect', { value: rect(100, 50), configurable: true });
    Object.defineProperty(safeBox, 'getBoundingClientRect', { value: rect(100, 400, 200), configurable: true });
    const ptr = (type: string, clientX: number, clientY: number) => {
      const event = loot0.ownerDocument.createEvent('Event');
      event.initEvent(type, true, true);
      return loot0.dispatchEvent(Object.assign(event, {
        button: 0, isPrimary: true, pointerId: 1, clientX, clientY,
      }));
    };
    ptr('pointerdown', 120, 70);
    ptr('pointermove', 150, 450);
    ptr('pointerup', 150, 450);
  };

  stageFirstLoot();
  await view.settle();
  expect(view.entries()).toHaveLength(0);
  expect(view.query('.dive-inv-safe-slot', view.slot('inventory')).classList.contains('dive-inv-slot--filled')).toBe(true);
  expect((view.query('.dive-inv-safe-btn', view.slot('inventory')) as HTMLButtonElement).disabled).toBe(false);

  // Open safety confirm -> cancel keeps staged state -> re-open -> close bag clears staged state.
  view.action('open-safety-confirm', view.slot('inventory'));
  await view.settle();
  expect(view.entries()).toHaveLength(1);
  view.escape();
  await view.finishMotion();
  expect(view.entries()).toHaveLength(0);
  expect(view.query('.dive-inv-safe-slot', view.slot('inventory')).classList.contains('dive-inv-slot--filled')).toBe(true);

  view.action('open-safety-confirm', view.slot('inventory'));
  await view.settle();
  expect(view.entries()).toHaveLength(1);
  view.state('dive', { bagOpen: false });
  await view.settle();
  expect(view.entries()).toHaveLength(0);
  view.state('dive', {
    bagOpen: true,
    bag: { items: [{ id: 'amber', antique: true, price: 37500, kg: 0.8 }] },
    safetyBox: { item: null },
  });
  await view.settle();
  expect(view.query('.dive-inv-safe-slot', view.slot('inventory')).classList.contains('dive-inv-slot--empty')).toBe(true);
  expect((view.query('.dive-inv-safe-btn', view.slot('inventory')) as HTMLButtonElement).disabled).toBe(true);

  // Re-stage and confirm -> posts safety-store.
  stageFirstLoot();
  await view.settle();
  view.action('open-safety-confirm', view.slot('inventory'));
  await view.settle();
  expect(view.entries()).toHaveLength(1);
  const [safeConfirm] = view.entries();
  expect(safeConfirm.querySelector('.pop-close-btn')).toBeNull();
  expect(safeConfirm.querySelector('.pop-panel-title')?.textContent).toBe('安全箱存入');
  expect(safeConfirm.querySelector('.pop-panel-subtitle')).toBeNull();
  expect(safeConfirm.querySelector('.pop-confirm-heading')?.textContent).toBe('是否指定该物品');
  expect(safeConfirm.querySelector('.pop-confirm-message')?.textContent)
    .toBe('指定该物品后，该物品将在本次探险结束后被带出，\n且其重量不再计入背包总重量。');
  view.action('confirm-safety-store', safeConfirm);
  await view.settle();
  expect(view.entries()).toHaveLength(0);
  expect(view.rawActions.filter(a => a.action !== 'audio-play').at(-1)).toEqual({ channel: 'salvage/ui', action: 'safety-store', index: 0 });
  expect(view.rawActions.filter(a => a.action === 'audio-play').slice(-2).map(a => a.id)).toEqual(['ui-confirm', 'ui-modal-close']);

  // Open item detail again and drop item
  view.action('open-item-detail', view.slot('inventory'));
  await view.settle();
  expect(view.entries()).toHaveLength(1);
  view.action('drop', view.entries()[0]);
  await view.settle();
  expect(view.entries()).toHaveLength(0);
  expect(view.rawActions.filter(a => a.action !== 'audio-play').at(-1)).toEqual({ channel: 'salvage/ui', action: 'drop', index: 0 });

  // Full bag safety-remove shows 取出失败 / 背包已满 for both button and slot, then succeeds after freeing 1 slot.
  const fullItems = Array.from({ length: 8 }, () => ({ id: 'chip' as const, antique: false, price: 800, kg: 0.5 }));
  view.state('dive', {
    bagOpen: true,
    bag: { items: fullItems },
    safetyBox: { item: { id: 'amber', antique: true, price: 37500, kg: 0.8 } },
  });
  await view.settle();
  const nonAudioCountBefore = view.rawActions.filter(a => a.action !== 'audio-play').length;
  view.query('.dive-inv-safe-btn', view.slot('inventory')).click();
  await view.settle();
  expect(view.rawActions.filter(a => a.action !== 'audio-play')).toHaveLength(nonAudioCountBefore);
  expect(view.rawActions.at(-1)).toMatchObject({ action: 'audio-play', id: 'ui-deny' });
  expect(view.entries()).toHaveLength(1);
  expect(view.entries()[0].querySelector('.pop-confirm-heading')?.textContent).toBe('取出失败');
  expect(view.entries()[0].querySelector('.pop-confirm-message')?.textContent).toBe('背包已满');
  view.escape();
  await view.finishMotion();

  view.query('.dive-inv-safe-slot', view.slot('inventory')).click();
  await view.settle();
  expect(view.rawActions.filter(a => a.action !== 'audio-play')).toHaveLength(nonAudioCountBefore);
  expect(view.rawActions.at(-1)).toMatchObject({ action: 'audio-play', id: 'ui-deny' });
  expect(view.entries()).toHaveLength(1);
  expect(view.entries()[0].querySelector('.pop-confirm-heading')?.textContent).toBe('取出失败');
  expect(view.entries()[0].querySelector('.pop-confirm-message')?.textContent).toBe('背包已满');
  view.escape();
  await view.finishMotion();

  view.state('dive', {
    bagOpen: true,
    bag: { items: fullItems.slice(0, 7) },
    safetyBox: { item: { id: 'amber', antique: true, price: 37500, kg: 0.8 } },
  });
  await view.settle();
  view.query('.dive-inv-safe-btn', view.slot('inventory')).click();
  await view.settle();
  expect(view.rawActions.at(-1)).toEqual({ channel: 'salvage/ui', action: 'safety-remove' });

  // Escape closes open bag instead of opening pause menu when no modal is open
  view.escape();
  await view.settle();
  expect(view.entries()).toHaveLength(0);
  expect(view.rawActions.at(-1)).toEqual({ channel: 'salvage/ui', action: 'toggle-bag' });

  // Abort confirm copy matches KzlvC > nW05D 1:1
  view.state('dive', { bagOpen: false });
  view.escape();
  await view.settle();
  view.action('open-abort-confirm', view.entries()[0]);
  await view.settle();
  const abortModal = view.entries()[1];
  expect(abortModal.querySelector('.pop-panel-title')?.textContent).toBe('直接放弃');
  expect(abortModal.querySelector('.pop-panel-subtitle')).toBeNull();
  expect(abortModal.querySelector('.pop-confirm-heading')?.textContent).toBe('确定放弃并呼叫紧急救援？');
  expect(abortModal.querySelector('.pop-confirm-message')?.textContent)
    .toBe('将失去普通背包物品及随身武器、道具，入场费不退。\n安全箱物品和四件核心装备保留。');
  expect(abortModal.querySelector('.pop-modal-confirm-btn .pop-btn-label')?.textContent).toBe('确认');
});

it('animates underwater bag open/close with shared three-beat + pin motion, blocks clicks during motion, and animates item-detail modal', async () => {
  const view = await mount(false);
  vi.useFakeTimers();
  const bagTravel = STAGE.height - DIVE_HUD.invY;
  const inv = view.slot('inventory');

  // 1. Open bag: no full-screen scrim, enters from STAGE.height - invY with inert = true and Plan A pin-close.
  view.state('dive', {
    bagOpen: true,
    bag: { items: [{ id: 'amber', antique: true, price: 25000, kg: 0.8 }] },
    safetyBox: { item: null },
  });
  await view.settle();
  expect(inv.hidden).toBe(false);
  expect(inv.classList.contains('pop-modal-host')).toBe(true);
  expect(inv.dataset.modalPhase).toBe('enter');
  expect(inv.dataset.modalReveal).toBe('hidden');
  expect(inv.dataset.hasPinClose).toBe('true');
  expect(inv.inert).toBe(true);
  expect(view.scrims()).toHaveLength(0);
  expect(view.animations.get(inv)?.frames).toEqual([
    { marginTop: `${bagTravel}px` },
    { marginTop: '0px' },
  ]);
  expect(view.animations.get(inv)?.timing).toMatchObject(MOTION.modalEnter);
  const bagPin = view.query('.pop-modal-pin-close', inv);
  expect(view.animations.get(bagPin)?.frames[0]).toMatchObject({
    left: `${MOTION.modalPin.dx.toFixed(2)}px`,
    top: `${(MOTION.modalPin.dy - bagTravel).toFixed(2)}px`,
    transform: `scale(${MOTION.modalPin.scale.toFixed(4)})`,
  });

  // Clicking an item during Beat 1 enter is blocked (inert = true).
  view.action('open-item-detail', inv);
  await view.settle();
  expect(view.entries()).toHaveLength(0);

  // Beat 1 settles -> unlocks immediately at open (content -> shadow -> settled).
  await view.finishMotion();
  expect(inv.dataset.modalPhase).toBe('open');
  expect(inv.dataset.modalReveal).toBe('content');
  expect(inv.inert).toBe(false);

  await vi.advanceTimersByTimeAsync(MOTION.modalRevealMs);
  expect(inv.dataset.modalReveal).toBe('shadow');
  await vi.advanceTimersByTimeAsync(MOTION.modalShadowMs);
  expect(inv.dataset.modalReveal).toBe('settled');

  // Updating bag items while already open does not replay the enter animation.
  view.state('dive', {
    bagOpen: true,
    bag: { items: [{ id: 'amber', antique: true, price: 37500, kg: 0.8 }] },
    safetyBox: { item: null },
  });
  await view.settle();
  expect(inv.dataset.modalPhase).toBe('open');
  expect(inv.dataset.modalReveal).toBe('settled');
  expect(view.animations.size).toBe(0);

  // 2. Clicking an item opens item-detail modal with full three-beat + pin animation and scrim.
  view.action('open-item-detail', inv);
  await view.settle();
  expect(view.entries()).toHaveLength(1);
  expect(view.scrims()).toHaveLength(1);
  const [detailEntry] = view.entries();
  const detailPanel = view.query('.dive-detail-modal', detailEntry);
  const detailPin = view.query('.dive-detail-close', detailEntry);
  expect(detailEntry.dataset.modalPhase).toBe('enter');
  expect(detailEntry.dataset.hasPinClose).toBe('true');
  expect(detailPanel.inert).toBe(true);
  expect(view.animations.get(detailPanel)?.timing).toMatchObject(MOTION.modalEnter);
  expect(view.animations.get(detailPin)?.timing).toMatchObject({ duration: MOTION.modalEnter.duration, easing: 'linear' });

  await view.finishMotion();
  expect(detailEntry.dataset.modalPhase).toBe('open');
  expect(detailEntry.dataset.modalReveal).toBe('content');
  expect(detailPanel.inert).toBe(false);
  await vi.advanceTimersByTimeAsync(MOTION.modalRevealMs + MOTION.modalShadowMs);
  expect(detailEntry.dataset.modalReveal).toBe('settled');

  // Closing item-detail plays leave animation and returns to the still-open bag.
  view.escape();
  expect(detailEntry.dataset.modalPhase).toBe('leave');
  expect(view.animations.get(detailPanel)?.timing).toMatchObject({
    delay: MOTION.modalFoldMs,
    duration: MOTION.modalLeave.duration,
    easing: MOTION.modalLeave.easing,
  });
  await view.finishMotion();
  expect(view.entries()).toHaveLength(0);
  expect(inv.hidden).toBe(false);
  expect(inv.inert).toBe(false);

  // 2b. Clicking permanent crowbar & reserve weapon/item opens tool detail modal without bottom action buttons.
  const bagSnapshot = {
    bag: { items: [{ id: 'amber', antique: true, price: 25000, kg: 0.8 }] },
    loadout: [
      { id: 'crowbar', name: '精密撬棍', category: 'weapon', icon: 'crowbar', key: 'fixed:crowbar' },
      { id: 'harpoon', name: '深海复合弓弩', category: 'weapon', icon: 'harpoon', key: 'fixed:harpoon' },
      null, null,
      { id: 'shockMine', name: '震荡水雷×4', category: 'item', icon: 'shockMine', key: 'product:shockMine' },
      null, null, null,
    ],
    spears: 16,
    mines: 4,
    safetyBox: { item: null },
  };
  view.state('dive', { bagOpen: true, ...bagSnapshot });
  await view.settle();
  const crowbarSlot = view.query('.dive-inv-slot[data-loadout-index="0"]', inv);
  crowbarSlot.click();
  await view.settle();
  expect(view.entries()).toHaveLength(1);
  const crowbarEntry = view.entries()[0];
  expect(crowbarEntry.querySelector('.dive-detail-title')?.textContent).toBe('精密撬棍');
  expect(crowbarEntry.querySelector('.dive-detail-meta')?.textContent).toBe('武器');
  expect(crowbarEntry.querySelector('.dive-detail-desc')?.textContent).toBe('除了攻击力不高，还可以打开一些意想不到的门');
  expect(crowbarEntry.querySelector('.dive-detail-actions [data-ui-action="inspect-tool"]')).not.toBeNull();
  expect(crowbarEntry.querySelector('[data-ui-action="drop"]')).toBeNull();
  expect(crowbarEntry.querySelector('.dive-detail-modal--tool.dive-detail-modal--has-actions')).not.toBeNull();
  await view.finishMotion();
  await vi.advanceTimersByTimeAsync(MOTION.modalRevealMs + MOTION.modalShadowMs);
  view.escape();
  await view.finishMotion();
  expect(view.entries()).toHaveLength(0);
  expect(inv.hidden).toBe(false);

  const mineSlot = view.query('.dive-inv-slot[data-loadout-index="4"]', inv);
  mineSlot.click();
  await view.settle();
  expect(view.entries()).toHaveLength(1);
  const mineEntry = view.entries()[0];
  expect(mineEntry.querySelector('.dive-detail-title')?.textContent).toBe('震荡水雷×4');
  expect(mineEntry.querySelector('.dive-detail-meta')?.textContent).toBe('道具    余量 ×4');
  expect(mineEntry.querySelector('.dive-detail-desc')).toBeNull();
  expect(mineEntry.querySelector('.dive-detail-modal--compact')).not.toBeNull();
  await view.finishMotion();
  await vi.advanceTimersByTimeAsync(MOTION.modalRevealMs + MOTION.modalShadowMs);
  view.escape();
  await view.finishMotion();
  expect(view.entries()).toHaveLength(0);

  // 3. Closing bag folds content/shadow (95ms), locks inert = true, slides down (165ms), and hides on finish.
  view.state('dive', { bagOpen: false, ...bagSnapshot });
  await view.settle();
  expect(inv.hidden).toBe(false);
  expect(inv.dataset.modalPhase).toBe('leave');
  expect(inv.dataset.modalReveal).toBe('hidden');
  expect(inv.inert).toBe(true);
  expect(view.animations.get(inv)?.frames).toEqual([
    { marginTop: '0px' },
    { marginTop: `${bagTravel}px` },
  ]);
  expect(view.animations.get(inv)?.timing).toMatchObject({
    delay: MOTION.modalFoldMs,
    duration: MOTION.modalLeave.duration,
    easing: MOTION.modalLeave.easing,
  });
  const liveBagPin = view.query('.pop-modal-pin-close', inv);
  expect(view.animations.get(liveBagPin)?.timing).toMatchObject({
    delay: MOTION.modalFoldMs,
    duration: MOTION.modalLeave.duration,
  });

  // Clicking an item during leave is blocked.
  view.action('open-item-detail', inv);
  await view.settle();
  expect(view.entries()).toHaveLength(0);

  // Reopening mid-leave reverses smoothly from the live margin-top without hiding or jumping.
  view.animations.get(inv)!.frame = { 'margin-top': '410px' };
  view.animations.get(liveBagPin)!.frame = { left: '16px', top: '-430px', transform: 'scale(1.2)' };
  view.state('dive', { bagOpen: true, ...bagSnapshot });
  await view.settle();
  expect(inv.hidden).toBe(false);
  expect(inv.dataset.modalPhase).toBe('enter');
  expect(inv.inert).toBe(true);
  expect(view.animations.get(inv)?.frames).toEqual([
    { marginTop: '410px' },
    { marginTop: '0px' },
  ]);
  const reversedBagPin = view.query('.pop-modal-pin-close', inv);
  expect(view.animations.get(reversedBagPin)?.frames[0]).toEqual({
    offset: 0,
    left: '16.00px',
    top: '-430.00px',
    transform: 'scale(1.2000)',
  });

  // Interrupting mid-enter to close immediately leaves with 0ms delay and hides pin shadow.
  view.animations.get(inv)!.frame = { 'margin-top': '280px' };
  view.state('dive', { bagOpen: false, ...bagSnapshot });
  await view.settle();
  expect(inv.dataset.modalPhase).toBe('leave');
  expect(inv.dataset.pinShadow).toBe('hidden');
  expect(view.animations.get(inv)?.frames).toEqual([
    { marginTop: '280px' },
    { marginTop: `${bagTravel}px` },
  ]);
  expect(view.animations.get(inv)?.timing).toMatchObject({
    delay: 0,
    duration: MOTION.modalLeave.duration,
    easing: MOTION.modalLeave.easing,
  });

  await view.finishMotion();
  expect(inv.hidden).toBe(true);
  expect(inv.dataset.modalPhase).toBeUndefined();
  expect(inv.style.getPropertyValue('margin-top')).toBe('');
  expect(view.animations.size).toBe(0);
});

it('inspects a collectible via item-detail button click or Y key and closes the modal', async () => {
  const view = await mount(true);

  view.state('dive', {
    bagOpen: true,
    bag: { items: [{ id: 'amber', antique: true, price: 37500, kg: 0.8 }] },
    safetyBox: { item: null },
  });
  await view.settle();

  view.action('open-item-detail', view.slot('inventory'));
  await view.settle();
  const [detail] = view.entries();
  expect(detail.querySelector('[data-ui-action="inspect-item"] .pop-btn-label')?.textContent).toBe('检视');
  expect(detail.querySelector('[data-ui-action="inspect-item"] .pop-btn-wedge .pop-keycap')?.textContent).toBe('Y');
  view.action('inspect-item', detail);
  await view.settle();
  expect(view.entries()).toHaveLength(0);
  expect(view.rawActions.filter(a => a.action !== 'audio-play').at(-1)).toEqual({ channel: 'salvage/ui', action: 'inspect-item', index: 0 });

  view.action('open-item-detail', view.slot('inventory'));
  await view.settle();
  view.key('KeyY');
  await view.settle();
  expect(view.entries()).toHaveLength(0);
  expect(view.rawActions.filter(a => a.action !== 'audio-play').at(-1)).toEqual({ channel: 'salvage/ui', action: 'inspect-item', index: 0 });

  // Tool detail inspect button + KeyY triggers inspect-tool for modeled tools
  view.state('dive', {
    bagOpen: true,
    loadout: [
      { id: 'crowbar', icon: 'crowbar', name: '精密撬棍', category: 'weapon' },
      { id: 'shellPack', icon: 'spareTool', name: '气动霰弹组', category: 'item', key: 'product:shellPack' },
      null, null, null, null, null, null,
    ],
  });
  await view.settle();
  view.slot('inventory').querySelector<HTMLElement>('.dive-inv-slot[data-loadout-index="0"]')?.click();
  await view.settle();
  const [toolDetail] = view.entries();
  expect(toolDetail.querySelector('[data-ui-action="inspect-tool"] .pop-btn-wedge .pop-keycap')?.textContent).toBe('Y');
  view.action('inspect-tool', toolDetail);
  await view.settle();
  expect(view.entries()).toHaveLength(0);
  expect(view.rawActions.filter(a => a.action !== 'audio-play').at(-1)).toEqual({ channel: 'salvage/ui', action: 'inspect-tool', index: 0 });

  view.slot('inventory').querySelector<HTMLElement>('.dive-inv-slot[data-loadout-index="0"]')?.click();
  await view.settle();
  view.key('KeyY');
  await view.settle();
  expect(view.entries()).toHaveLength(0);
  expect(view.rawActions.filter(a => a.action !== 'audio-play').at(-1)).toEqual({ channel: 'salvage/ui', action: 'inspect-tool', index: 0 });

  // Shell pack detail has no inspect button and ignores Y
  view.slot('inventory').querySelector<HTMLElement>('.dive-inv-slot[data-loadout-index="1"]')?.click();
  await view.settle();
  const [pouchDetail] = view.entries();
  expect(pouchDetail.querySelector('[data-ui-action="inspect-tool"]')).toBeNull();
  view.key('KeyY');
  await view.settle();
  expect(view.entries()).toHaveLength(1);
});

it('allows Space keydown on the start screen to bubble so WebAudio gesture unlock runs', async () => {
  const view = await mount();
  let bubbled = false;
  const doc = view.slot('start-screen').ownerDocument;
  doc.addEventListener('keydown', () => { bubbled = true; });
  view.key('Space');
  expect(bubbled).toBe(true);
});

it('plays pin and close sounds once, without playing them for a confirmation or silent clear', async () => {
  const view = await mount(false);
  const played = () => view.rawActions.filter(a => a.action === 'audio-play').map(a => a.id);

  // Opening menu-settings does not play before Beat 1 settles; plays once when Beat 1 lands.
  view.action('menu-settings');
  expect(played()).toEqual([]);
  await view.finishMotion();
  expect(played()).toEqual(['modal-pin-land']);

  // Tab switch plays book-flip-2 only; opening unfinished alert modal plays ui-deny (never modal-pin-land).
  const [settings] = view.entries();
  view.query('.start-settings-tab:nth-child(3)', settings).click();
  expect(played()).toEqual(['modal-pin-land', 'book-flip-2']);
  view.query('.start-settings-tab:nth-child(2)', settings).click();
  view.action('menu-settings-reset', settings);
  await view.finishMotion();
  expect(played()).toEqual(['modal-pin-land', 'book-flip-2', 'book-flip-2']);

  // Closing via Escape and closing settings via × emit ui-modal-close without replaying modal-pin-land.
  view.escape();
  await view.finishMotion();
  view.action('close-modal', settings);
  await view.finishMotion();
  expect(played()).toEqual(['modal-pin-land', 'book-flip-2', 'book-flip-2', 'ui-modal-close', 'ui-modal-close']);

  // Interrupting Beat 1 mid-enter with Escape plays ui-modal-close without modal-pin-land; the mode dialog has its own pin.
  view.action('menu-settings');
  expect(played()).toEqual(['modal-pin-land', 'book-flip-2', 'book-flip-2', 'ui-modal-close', 'ui-modal-close']);
  view.escape();
  await view.finishMotion();
  expect(played()).toEqual(['modal-pin-land', 'book-flip-2', 'book-flip-2', 'ui-modal-close', 'ui-modal-close', 'ui-modal-close']);

  view.action('menu-new');
  await view.finishMotion();
  expect(played()).toEqual(['modal-pin-land', 'book-flip-2', 'book-flip-2', 'ui-modal-close', 'ui-modal-close', 'ui-modal-close', 'modal-pin-land']);

  // Silent clearModalStack (screen change teardown) must NOT play ui-modal-close.
  view.state('dive');
  await view.settle();
  expect(view.entries()).toHaveLength(0);
  expect(played()).toEqual(['modal-pin-land', 'book-flip-2', 'book-flip-2', 'ui-modal-close', 'ui-modal-close', 'ui-modal-close', 'modal-pin-land']);

  // User confirm-abort plays ui-modal-close once.
  view.escape();
  await view.finishMotion();
  const [pause] = view.entries();
  view.action('open-abort-confirm', pause);
  await view.finishMotion();
  const [, abortConfirm] = view.entries();
  view.action('confirm-abort', abortConfirm);
  await view.finishMotion();
  expect(played()).toEqual(['modal-pin-land', 'book-flip-2', 'book-flip-2', 'ui-modal-close', 'ui-modal-close', 'ui-modal-close', 'modal-pin-land', 'modal-pin-land', 'ui-modal-close']);
});

it('shows the read-only about tab last, hides reset on it, and restores reset on display/audio tabs', async () => {
  const view = await mount(false);
  view.action('menu-settings');
  await view.finishMotion();
  const [settings] = view.entries();
  const tabs = [...settings.querySelectorAll<HTMLButtonElement>('.start-settings-tab')];
  expect(tabs.map(t => t.textContent?.trim())).toEqual(['游戏', '画面', '音频', '按键', '关于']);

  const reset = settings.querySelector<HTMLElement>('.start-settings-reset')!;
  const about = settings.querySelector<HTMLElement>('.start-settings-about')!;
  expect(about.hidden).toBe(true);

  tabs[1].click();
  expect(reset.hidden).toBe(false);
  expect(reset.style.display).toBe('');
  expect(about.hidden).toBe(true);

  tabs[4].click();
  expect(about.hidden).toBe(false);
  expect(reset.hidden).toBe(true);
  expect(reset.style.display).toBe('none');
  expect(about.querySelector('.start-about-studio-title')?.textContent).toBe("Glacier's Studio   冰川工作室");
  expect(about.textContent).toContain('所有背景音乐使用 Google Flow Music（Lyria 3.5）付费会员额度生成，依据相应服务条款适用于本作商业与展示用途。');
  expect(about.textContent).toContain('ForgeAX 天工引擎 v0.4.19（Apache 2.0）');
  expect(about.textContent).toContain('Barlow Condensed（SIL OFL 1.1）');
  expect(about.textContent).toContain('Kenney RPG Audio / Sci-Fi Sounds（CC0 1.0，Kenney.nl）');
  expect(about.textContent).not.toMatch(/·|Noto Sans SC|Lucide/);

  tabs[2].click();
  expect(about.hidden).toBe(true);
  expect(reset.hidden).toBe(false);
  expect(reset.style.display).toBe('');
});
