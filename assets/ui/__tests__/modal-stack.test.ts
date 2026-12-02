import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { afterEach, expect, it, vi } from 'vitest';
import { publicSession } from '../../../src/logic/projection.ts';
import { createSession } from '../../../src/logic/session.ts';
import { createGuideUi } from '../guide-controller.ts';
import { MOTION, STAGE } from '../tokens.ts';

// ForgeaX UI already ships LinkeDOM for its importer. Use the same DOM in Node
// and supply only the browser clock and animation APIs the runtime needs.
const { parseHTML } = createRequire(import.meta.resolve('@forgeax/engine/ui'))('linkedom') as {
  parseHTML(html: string): Window & typeof globalThis;
};
const html = readFileSync(new URL('../../salvage.ui.html', import.meta.url), 'utf8');
let ui: Awaited<ReturnType<typeof createGuideUi>> | undefined;

afterEach(() => {
  ui?.dispose();
  ui = undefined;
  vi.unstubAllGlobals();
});

async function mount(reducedMotion = true) {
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
  class UiPort extends EventTarget {
    start() {}
    postMessage(message: Record<string, unknown>) {
      actions.push(String(message.action));
      rawActions.push(message);
    }
  }
  const port = new UiPort();
  const store = { get: async () => null, set: async () => {} };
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
  const session = createSession(1);
  const state = (screen: typeof session.screen, patch: Record<string, unknown> = {}) => {
    session.screen = screen;
    port.dispatchEvent(new MessageEvent('message', { data: {
      ...publicSession(session), channel: 'salvage/state', saveLoaded: true, newGameSequence: 0, save: {},
      position: [0, 0, 0], yaw: 0, pitch: 0, chart: { deck: 1, room: null, zone: null, explored: [] },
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
    await finishTransition();
    action('hub-menu');
  };
  return {
    actions,
    rawActions,
    slot, query, click, action, escape, entries, scrims, animations, settle, finishMotion, state, enterHub,
  };
}

it('preserves settings tab and switch state beneath a prompt and restores its interaction', async () => {
  const view = await mount();
  view.action('menu-settings');
  await view.settle();
  expect(view.entries()).toHaveLength(1);
  const [settings] = view.entries();
  const tab = view.query('.start-settings-tab:nth-child(2)', settings);
  const sync = view.query('[role="switch"]', settings);
  tab.click();
  const oldSync = sync.getAttribute('aria-checked');
  sync.click();
  expect(sync.getAttribute('aria-checked')).not.toBe(oldSync);

  view.action('unfinished', settings);
  view.action('unfinished', settings); // A click from an already covered layer.
  await view.settle();
  const [under, prompt] = view.entries();
  expect(view.entries()).toHaveLength(2);
  expect(under).toBe(settings);
  expect(tab.getAttribute('aria-pressed')).toBe('true');
  expect(sync.getAttribute('aria-checked')).not.toBe(oldSync);
  expect(settings.inert).toBe(true);
  expect(view.slot('start-screen').inert).toBe(true);
  expect(view.scrims()).toHaveLength(2);

  view.action('close-modal', prompt);
  await view.settle();
  expect(view.entries()).toEqual([settings]);
  expect(settings.inert).toBe(false);
  sync.click();
  expect(sync.getAttribute('aria-checked')).toBe(oldSync);
});

it.each([
  ['设置', '.start-dialog--settings'],
  ['图鉴', '.pop-unfinished-modal'],
  ['使用说明', '.pop-unfinished-modal'],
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
  view.action('menu-settings-save', settings);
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
    bag: { items: [{ id: 'compass', antique: true, price: 37500, kg: 0.8 }] },
    safetyBox: { item: null },
  });
  await view.settle();

  // Open item detail from bag slot
  view.action('open-item-detail', view.slot('inventory'));
  await view.settle();
  expect(view.entries()).toHaveLength(1);
  const [detail] = view.entries();
  expect(detail.querySelector('.dive-detail-title')?.textContent).toBe('[古董] 航海罗盘');
  expect(detail.querySelector('.dive-detail-meta')?.textContent).toBe('0.8 kg    ¥ 37,500');
  expect(detail.querySelector('.dive-detail-desc')?.textContent).toContain('磁北');
  expect(detail.querySelector('.dive-detail-btn--drop')?.querySelector('.pop-shadow')).toBeNull();

  // Open safety box confirm from item detail and confirm -> posts safety-store and closes both modals
  view.action('open-safety-confirm', detail);
  await view.settle();
  expect(view.entries()).toHaveLength(2);
  const [, safeConfirm] = view.entries();
  expect(safeConfirm.querySelector('.pop-close-btn')).toBeNull();
  expect(safeConfirm.querySelector('.pop-panel-title')?.textContent).toBe('安全箱存入');
  expect(safeConfirm.querySelector('.pop-panel-subtitle')).toBeNull();
  expect(safeConfirm.querySelector('.pop-confirm-heading')?.textContent).toBe('是否指定该物品');
  expect(safeConfirm.querySelector('.pop-confirm-message')?.textContent)
    .toBe('指定该物品后，该物品将在本次探险结束后被带出，\n且其重量不再计入背包总重量。');
  view.action('confirm-safety-store', safeConfirm);
  await view.settle();
  expect(view.entries()).toHaveLength(0);
  expect(view.rawActions.at(-1)).toEqual({ channel: 'salvage/ui', action: 'safety-store', index: 0 });

  // Open item detail again and drop item
  view.action('open-item-detail', view.slot('inventory'));
  await view.settle();
  expect(view.entries()).toHaveLength(1);
  view.action('drop', view.entries()[0]);
  await view.settle();
  expect(view.entries()).toHaveLength(0);
  expect(view.rawActions.at(-1)).toEqual({ channel: 'salvage/ui', action: 'drop', index: 0 });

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
    .toBe('直接放弃将不予结算，损失全部普通背包物品\n（已指定存入安全箱的物品除外）。');
  expect(abortModal.querySelector('.pop-modal-confirm-btn .pop-btn-label')?.textContent).toBe('确认');
});
