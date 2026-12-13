import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { afterEach, expect, it, onTestFinished, vi } from 'vitest';
import { publicSession } from '../../../src/logic/projection.ts';
import { toSave } from '../../../src/logic/save.ts';
import { abortDive, createSession } from '../../../src/logic/session.ts';
import player from '../../player/player.ts';
import { pluginFixture } from '../../shared/__tests__/plugin-fixture.ts';
import { createUiFactoryContext } from '../components.ts';
import { createGuideUi } from '../guide-controller.ts';
import { renderLoadingPage } from '../loading-page.ts';
import { LOADING_STATUSES } from '../registry.ts';
import { MOTION, STAGE } from '../tokens.ts';
import type { UiAsset } from '@forgeax/engine/ui';

const { parseHTML } = createRequire(import.meta.resolve('@forgeax/engine/ui'))('linkedom') as {
  parseHTML(html: string): Window & typeof globalThis;
};
const html = readFileSync(new URL('../../salvage.ui.html', import.meta.url), 'utf8');
function deferred() {
  let resolve!: () => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<void>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}
const settle = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); };
let ui: Awaited<ReturnType<typeof createGuideUi>> | undefined;

afterEach(() => {
  vi.useRealTimers();
  ui?.dispose();
  ui = undefined;
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function createView(search = '', reduced = false) {
  const view = parseHTML('<html><body></body></html>');
  const doc = view.document;
  const frames = new Map<number, FrameRequestCallback>();
  const animations = new Map<HTMLElement, { timing: KeyframeAnimationOptions; finish(): void }>();
  let frameId = 0;
  let now = 0;
  Object.defineProperty(doc, 'defaultView', { value: Object.assign(new EventTarget(), {
    location: { search },
    performance: { now: () => now, timeOrigin: 0 },
    setTimeout: (...args: Parameters<typeof setTimeout>) => setTimeout(...args),
    clearTimeout: (id: ReturnType<typeof setTimeout>) => clearTimeout(id),
    matchMedia: () => ({ matches: reduced }),
    getComputedStyle: (node: HTMLElement) => node.style,
    requestAnimationFrame(callback: FrameRequestCallback) { frames.set(++frameId, callback); return frameId; },
    cancelAnimationFrame(id: number) { frames.delete(id); },
  }) });
  const unobserved: Element[] = [];
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve(node: Element) { unobserved.push(node); }
    disconnect() {}
  });
  vi.stubGlobal('HTMLButtonElement', view.HTMLButtonElement);
  vi.stubGlobal('CSS', { escape: (value: string) => value });
  Object.defineProperty(doc.body, 'getBoundingClientRect', { value: () => STAGE });
  Object.defineProperty(doc.body.constructor.prototype, 'animate', {
    configurable: true,
    value(this: HTMLElement, _frames: Keyframe[], timing: KeyframeAnimationOptions) {
      const { promise: finished, resolve: finish, reject } = deferred();
      animations.set(this, { timing, finish });
      return { finished, cancel: () => { animations.delete(this); reject(new DOMException('cancelled', 'AbortError')); } };
    },
  });
  const frame = async (elapsed = 16) => {
    now += elapsed;
    for (const [id, callback] of [...frames]) {
      frames.delete(id);
      callback(now);
    }
    await settle();
  };
  return { view, doc, animations, frame, unobserved };
}

async function mount(search = '', reduced = false, withEngineCover = false, withAppShell = false, warmup?: () => Promise<void>, resources?: UiAsset['resources'], probeMusic = false) {
  const dom = createView(search, reduced);
  const musicEvents: string[] = [];
  let musicGain = 0;
  if (probeMusic) {
    const gain = { connect() {}, disconnect() {}, gain: { setValueAtTime(value: number) { musicGain = value; } } };
    Object.assign(dom.doc.defaultView!, { AudioContext: class {
      state = 'running';
      currentTime = 0;
      destination = {};
      createGain() { return gain; }
      createMediaElementSource() { return { connect: () => gain, disconnect() {} }; }
      async close() {}
    } });
    const create = dom.doc.createElement.bind(dom.doc);
    vi.spyOn(dom.doc, 'createElement').mockImplementation((...args: Parameters<typeof create>) => {
      const el = create(...args);
      if (args[0] !== 'audio') return el;
      return Object.assign(el, {
        async play(this: HTMLMediaElement) { musicEvents.push('play ' + this.src); },
        pause(this: HTMLMediaElement) { musicEvents.push('pause ' + this.src); },
        load() {},
      });
    });
  }
  let canvas: HTMLElement | undefined;
  if (withAppShell) {
    const shell = dom.doc.createElement('div');
    shell.id = 'app-shell';
    canvas = dom.doc.createElement('canvas');
    canvas.id = 'app';
    shell.append(canvas);
    dom.doc.body.append(shell);
  }
  if (withEngineCover) {
    const engineCover = dom.doc.createElement('div');
    engineCover.id = 'forgeax-loading';
    engineCover.style.display = 'grid';
    dom.doc.body.append(engineCover);
  }
  const storageReady = deferred();
  const saveStore = { get: vi.fn(() => storageReady.promise.then(() => toSave(session, true))), set: vi.fn(async () => {}) };
  const actions: string[] = [];
  const sent: { action: string; warmup?: boolean }[] = [];
  class UiPort extends EventTarget {
    start() {}
    postMessage(message: { action: string; warmup?: boolean }) {
      actions.push(message.action);
      sent.push(message);
    }
  }
  const port = new UiPort();
  ui = await createGuideUi({ guid: 'loading-flow-fixture', html, css: '', resources }, {
    uiRoot: dom.doc.body,
    controlMode: { read: () => 'pointer', subscribe: () => () => {} },
    port: port as unknown as MessagePort,
  }, saveStore, warmup, probeMusic ? { async preload() {}, urlFor: id => id } : undefined);
  const audioPreloaded = () => port.dispatchEvent(new MessageEvent('message', { data: { channel: 'salvage/audio-preloaded' } }));
  const shadow = ui.host.shadowRoot!;
  const slot = (name: string) => shadow.querySelector<HTMLElement>('[data-slot="' + name + '"]')!;
  const query = (selector: string) => shadow.querySelector<HTMLElement>(selector)!;
  const click = (action: string) => query('[data-ui-action="' + action + '"]').click();
  const key = (code: string) => dom.doc.dispatchEvent(Object.assign(new dom.view.Event('keydown', { cancelable: true }), { code }));
  const finish = async (element: HTMLElement) => {
    dom.animations.get(element)!.finish();
    await settle();
  };
  const session = createSession(1);
  session.contractGuideSeen = true;
  session.company.sold = 25000;
  const state = (saveLoaded = true, screen: 'base' | 'result' | 'dive' = 'base', newGameSequence = 0,
    startSequence = actions.includes('start') ? 1 : 0,
    sceneMode: 'none' | 'dive' | 'lobby' = 'none',
    overrides: Partial<{
      selectedOfferId: string | null; sceneReady: boolean; sceneFailed: boolean; gallery: string | null;
      sceneLoadProgress: number; sceneLoadStage: string; diveWarmupRequested: boolean;
      sceneCamera: 'warming' | 'ready';
    }> = {}) => {
    const s = createSession(1);
    s.contractGuideSeen = true;
    s.company.sold = session.company.sold;
    s.board = session.board;
    if (screen === 'result') {
      s.screen = 'dive';
      abortDive(s);
    } else if (screen === 'dive') {
      s.screen = 'dive';
    }
    if (overrides.selectedOfferId !== undefined) s.selectedOfferId = overrides.selectedOfferId;
    port.dispatchEvent(new MessageEvent('message', { data: {
      ...publicSession(s), channel: 'salvage/state', saveLoaded, newGameSequence, startSequence, save: {},
      position: [0, 0, 0], yaw: 0, pitch: 0, chart: null,
      sceneMode, sceneReady: overrides.sceneReady ?? false, sceneFailed: overrides.sceneFailed ?? false,
      gallery: overrides.gallery ?? null,
      sceneLoadProgress: overrides.sceneLoadProgress, sceneLoadStage: overrides.sceneLoadStage,
      ...(sceneMode === 'lobby' ? { lobbyStationIndex: 0, lobbyStationSeq: 1 } : {}),
      diveWarmupRequested: overrides.diveWarmupRequested,
      sceneCamera: overrides.sceneCamera ?? (overrides.sceneReady && !overrides.diveWarmupRequested ? 'ready' : undefined),
    } }));
  };
  const emitFrame = (frameId: number, presentation = 'ready') => dom.doc.defaultView!.dispatchEvent(
    new CustomEvent('forgeax:frame-completed', { detail: {
      frameId, presentation,
    } }),
  );
  const curtain = () => slot('loading-screen');
  const lobby = async (newGameSequence = 0, startSequence = 1) => {
    state(true, 'base', newGameSequence, startSequence, 'lobby', { sceneReady: true });
    await settle();
    for (let i = 1; i <= MOTION.renderFrameCount; i++) emitFrame(i);
    await settle();
  };
  const status = () => query('.loading-page-label-text')?.textContent;
  const progress = () => query('[role="progressbar"]')!.getAttribute('aria-valuenow');
  const reachFadeOut = async () => {
    await dom.frame();
    await dom.frame(MOTION.loadingMinMs);
    expect(progress()).toBe('100');
    await dom.frame();
    await dom.frame();
  };
  const boot = async () => {
    storageReady.resolve();
    state();
    await settle();
    await reachFadeOut();
    if (!reduced) await finish(curtain());
    expect(curtain().hidden).toBe(true);
  };
  return { ...dom, canvas, session, storageReady, saveStore, actions, sent, slot, query, click, key, finish, state, emitFrame, curtain, status, progress, reachFadeOut, boot, lobby, audioPreloaded, musicEvents, get musicGain() { return musicGain; } };
}

it('fades the title track with the 300 ms lobby reveal and starts the lobby track as it finishes', async () => {
  const view = await mount('', false, false, true, undefined, undefined, true);
  await view.boot();
  view.key('Space');
  expect(view.musicEvents).toEqual(['play bgm-title']);
  await view.finish(view.query('.start-enter-arrows > .pop-vector'));
  await view.finish(view.curtain());
  await view.frame(800);
  expect(view.musicEvents).toEqual(['play bgm-title']);
  expect(view.musicGain).toBe(1);
  await view.lobby();
  await view.reachFadeOut();
  expect(view.animations.get(view.curtain())?.timing.duration).toBe(300);
  expect(view.musicGain).toBe(1);
  await view.frame(150);
  expect(view.musicGain).toBeCloseTo(0.5);
  await view.frame(149);
  expect(view.musicEvents).toEqual(['play bgm-title']);
  expect(view.musicGain).toBeCloseTo(1 / 300);
  await view.finish(view.curtain());
  expect(view.curtain().hidden).toBe(true);
  expect(view.musicEvents).toEqual(['play bgm-title', 'pause bgm-title', 'play bgm-lobby']);
  expect(view.musicGain).toBe(1);
});

it('fades at prep camera departure, starts at 760 ms, and discards a reversed entrance', async () => {
  vi.useFakeTimers();
  const view = await mount('', false, false, true, undefined, undefined, true);
  const prototype = view.doc.body.constructor.prototype;
  Object.defineProperty(prototype, 'getAnimations', { configurable: true, value: () => [] });
  onTestFinished(() => { Reflect.deleteProperty(prototype, 'getAnimations'); });
  const advance = async (ms: number) => {
    await view.frame(ms);
    await vi.advanceTimersByTimeAsync(ms);
  };
  await view.boot();
  view.key('Space');
  await view.finish(view.query('.start-enter-arrows > .pop-vector'));
  await view.finish(view.curtain());
  await view.lobby();
  await view.reachFadeOut();
  await view.frame(300);
  await view.finish(view.curtain());

  view.click('open-contracts');
  await advance(740);
  await advance(260);
  const sign = () => {
    view.click('contract-select');
    view.state(true, 'base', 0, 1, 'lobby', { selectedOfferId: view.session.board[0].id, sceneReady: true });
  };
  sign();
  await advance(300);
  expect(view.musicGain).toBeCloseTo(0.5);
  await advance(300);
  expect(view.musicEvents.at(-1)).toBe('pause bgm-lobby');
  await advance(159);
  expect(view.slot('prep').hidden).toBe(true);
  expect(view.musicEvents.at(-1)).toBe('pause bgm-lobby');
  await advance(1);
  expect(view.slot('prep').hidden).toBe(false);
  expect(view.musicEvents.at(-1)).toBe('play bgm-prep-result');
  expect(view.musicGain).toBe(1);
  await advance(240);

  view.key('Escape');
  await advance(300);
  expect(view.musicGain).toBeCloseTo(0.5);
  await advance(300);
  expect(view.musicEvents.at(-1)).toBe('pause bgm-prep-result');
  await advance(160);
  expect(view.musicEvents.at(-1)).toBe('play bgm-lobby');
  await advance(240);

  sign();
  await advance(400);
  view.key('Escape');
  await advance(1000);
  expect(view.slot('prep').hidden).toBe(true);
  expect(view.slot('contracts').hidden).toBe(false);
  expect(view.musicEvents.filter(event => event === 'play bgm-prep-result')).toHaveLength(1);
  expect(view.musicEvents.at(-1)).toBe('play bgm-lobby');
  expect(view.musicGain).toBe(1);
});

it('ignores account and mode flags and reads and writes the normal save through the 3D lobby flow', async () => {
  const view = await mount('?test-account=1&mode=fast&damaged=1', true, false, true);
  await view.boot();
  expect(view.sent.find(message => message.action === 'load')).toEqual({
    channel: 'salvage/ui', action: 'load', save: expect.objectContaining({ tutorialDone: true }),
  });
  expect(view.slot('start-screen').hidden).toBe(false);
  expect(view.query('.start-enter-label').textContent).toBe('继续');
  expect(view.canvas!.style.visibility).toBe('hidden');
  expect(view.actions).not.toContain('start');

  view.click('menu-enter');
  await settle();
  expect(view.status()).toBe(LOADING_STATUSES.toHub);
  expect(view.actions.filter(action => action === 'start')).toHaveLength(1);
  await view.lobby();
  await view.reachFadeOut();
  expect(view.slot('hub').hidden).toBe(false);
  expect(view.canvas!.style.visibility).toBe('visible');
  view.state(true, 'base', 0, 1, 'lobby', { sceneReady: true });
  expect(view.saveStore.get).toHaveBeenCalled();
  expect(view.saveStore.set).toHaveBeenCalled();
});

it('starts a fresh temporary profile on boot and resets to the normal preset on new game', async () => {
  const { ctx, world, assets } = await pluginFixture();
  const postMessage = vi.fn();
  const port = Object.assign(new EventTarget(), { start() {}, postMessage });
  world.insertResource('PhysicsWorld', { hasBody: () => false });
  ctx.provide('gameHost', { port, assets, app: { world, assets }, setPointerLockAllowed() {} } as never);
  const send = (action: string, fields = {}) => {
    port.dispatchEvent(new MessageEvent('message', { data: { channel: 'salvage/ui', action, ...fields } }));
    return postMessage.mock.lastCall?.[0];
  };
  try {
    await ctx.plugin(player).await();
    expect(send('load', { testAccount: true, save: toSave(createSession(1)) })).toMatchObject({
      saveLoaded: true, sceneMode: 'none', save: { money: 100_000_000, tutorialDone: true },
    });
    expect(ctx.salvagePlayer.desiredStage()).toBe('none');
    expect(send('start')).toMatchObject({ startSequence: 1, sceneMode: 'lobby' });
    expect(send('leave-lobby')).toMatchObject({ sceneMode: 'none' });
    expect(send('new-game', { mode: 'normal' })).toMatchObject({
      newGameSequence: 1, save: { money: 580_000, tutorialDone: false, profile: { merit: 0 } },
    });
  } finally { await ctx.fiber.dispose(); }
});

it('repaints the layered status plate and updates the accessible label when copy changes', () => {
  const { doc } = createView();
  const ctx = createUiFactoryContext(doc, String);
  const page = renderLoadingPage(ctx, 'orange', 'LOADING // 短');
  const label = page.element.querySelector<HTMLElement>('.loading-page-label')!;
  const meter = page.element.querySelector<HTMLElement>('[role="progressbar"]')!;
  let width = 320;
  Object.defineProperties(label, { offsetWidth: { get: () => width }, offsetHeight: { value: 54 } });
  vi.stubGlobal('getComputedStyle', (node: HTMLElement) => node.style);
  ctx.refresh(label);
  const svg = () => label.querySelector('img.pop-shadow')!.getAttribute('src');
  const before = svg();
  width = 740;
  const longer = 'LOADING // 正在预解码目标作业平台背景与界面资源';
  page.setStatus(longer);
  expect(label.textContent).toBe(longer);
  expect(meter.getAttribute('aria-label')).toBe(longer);
  expect(svg()).not.toBe(before);
  for (const node of [label, meter]) {
    expect(node.querySelector(':scope > .pop-shadow')).not.toBeNull();
    expect(node.querySelector(':scope > .pop-face > .pop-face-vector')).not.toBeNull();
  }
  ctx.dispose();
});

it('covers boot immediately and waits for both the store and engine save state', async () => {
  const view = await mount();
  expect(view.status()).toBe(LOADING_STATUSES.boot);
  expect(view.curtain().style.opacity).toBe('1');
  expect(view.slot('start-screen').hidden).toBe(true);
  view.state(false);
  await view.frame(1000);
  expect(view.actions).not.toContain('load');
  view.storageReady.resolve();
  await settle();
  expect(view.actions).toContain('load');
  expect(view.slot('start-screen').childElementCount).toBe(0);
  view.state();
  await settle();
  await view.reachFadeOut();
  expect(view.slot('start-screen').hidden).toBe(false);
  await view.finish(view.curtain());
  expect(view.curtain().childElementCount).toBe(0);
  expect(view.query('[data-ui-action="menu-enter"]').hasAttribute('disabled')).toBe(false);
});

it('starts SVG and audio warmup after the engine handoff and waits for both', async () => {
  const svg = deferred();
  const svgPath = 'ui/icons/close.svg';
  const streamedUrl = '/assets/close.svg.bin';
  const resources: Record<string, NonNullable<UiAsset['resources']>[string]> = {
    [svgPath]: { url: streamedUrl, mediaType: 'image/svg+xml' },
  };
  const hydrate = vi.fn(async () => {
    await svg.promise;
    resources[svgPath] = { bytes: new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'), mediaType: 'image/svg+xml' };
  });
  const view = await mount('', false, true, false, hydrate, resources);
  const close = view.query('[data-ui-action="close-map"] .pop-close-icon');
  expect(close.getAttribute('src')).toBe(streamedUrl);
  view.storageReady.resolve();
  view.state();
  await settle();
  await view.frame();
  await view.frame();
  await view.frame(1000);
  expect(hydrate).not.toHaveBeenCalled();
  expect(view.actions).not.toContain('audio-preload');
  expect(view.curtain().style.opacity).toBe('1');
  expect(view.animations.has(view.curtain())).toBe(false);
  view.doc.getElementById('forgeax-loading')!.style.display = 'none';
  await view.frame();
  expect(hydrate).toHaveBeenCalledOnce();
  expect(view.actions).toContain('audio-preload');
  svg.resolve();
  await settle();
  expect(close.getAttribute('src')).toMatch(/^data:image\/svg\+xml;base64,/);
  expect(ui!.resourceUrl(svgPath)).toEqual({ ok: true, value: close.getAttribute('src') });
  expect(view.slot('start-screen').hidden).toBe(true);
  view.audioPreloaded();
  await settle();
  await view.reachFadeOut();
  await view.finish(view.curtain());
  expect(view.curtain().hidden).toBe(true);
});

it.each([
  '?gallery', '?room-lab=lobby&station=treasure', '?ui-preview=1&ui-kit=dark',
  '?combat-lab', '?monster-lab', '?container-lab', '?render-lab', '?inspect-lab&hit-details=1',
  '?drop-lab&nv=1', '?tutorial-lab=1', '?mode=fast&damaged=1',
  '?room-lab=arena&seed=7&variant=deck&room=RM-S02&collision-debug=1&collision-lines=1&ai-debug=1&caustics=0',
])('boots the title with normal saves when the URL contains %s', async search => {
  const view = await mount(search, true);
  await view.boot();
  expect(view.slot('start-screen').hidden).toBe(false);
  expect(view.saveStore.get).toHaveBeenCalled();
  expect(view.sent.find(message => message.action === 'load')).toEqual({
    channel: 'salvage/ui', action: 'load', save: expect.objectContaining({ tutorialDone: true }),
  });
  expect(view.actions).not.toContain('start');
  expect(view.actions.filter(action => /lab|gallery/.test(action))).toEqual([]);
});

it.each(['click', 'Space'])('runs one arrow sweep and gates the route swap and reveal on real readiness (%s)', async input => {
  const view = await mount('', false, false, true);
  await view.boot();
  const start = view.slot('start-screen');
  const background = view.slot('bg-image') as HTMLImageElement;
  const source = background.getAttribute('src');
  const decoded = deferred();
  const decode = vi.fn(() => decoded.promise);
  Object.defineProperty(background, 'decode', { value: decode });
  for (let i = 0; i < 3; i++) {
    if (input === 'click') view.click('menu-enter');
    else view.key('Space');
  }
  const arrows = view.query('.start-enter-arrows > .pop-vector');
  const arrowLayer = arrows.parentElement;
  expect(view.animations.get(arrows)?.timing.duration).toBe(MOTION.startEnterSweep.duration);
  expect(view.curtain().hidden).toBe(true);
  expect(view.actions).not.toContain('start');
  await view.finish(arrows);
  expect(view.status()).toBe(LOADING_STATUSES.toHub);
  expect(view.curtain().style.opacity).toBe('0');
  view.state();
  view.key('Escape');
  expect(start.hidden).toBe(false);
  expect(start.inert).toBe(true);
  expect(background.getAttribute('src')).toBe(source);
  expect(view.actions).not.toContain('start');
  await view.finish(view.curtain());
  expect(start.childElementCount).toBe(0);
  expect(view.unobserved).toContain(arrowLayer);
  expect(view.actions.filter(action => action === 'start')).toHaveLength(1);
  view.state(true, 'base', 0, 0);
  await settle();
  expect(decode).not.toHaveBeenCalled();
  view.state(true, 'base', 0, 1, 'lobby');
  await settle();
  expect(background.getAttribute('src')).toBe(source);
  expect(view.progress()).toBe('0');
  for (const sceneLoadProgress of [10, 20, 55, 72]) {
    view.state(true, 'base', 0, 1, 'lobby', { sceneLoadProgress });
    expect(view.progress()).toBe(String(sceneLoadProgress));
  }
  view.state(true, 'base', 0, 1, 'lobby', { sceneReady: true });
  await settle();
  expect(view.progress()).toBe('85');
  for (let i = 1; i < MOTION.renderFrameCount; i++) {
    view.emitFrame(i);
    expect(view.progress()).toBe(String(85 + Math.round(i * 15 / MOTION.renderFrameCount)));
  }
  await view.frame(1000);
  expect(view.curtain().hidden).toBe(false);
  expect(view.curtain().style.opacity).toBe('1');
  view.emitFrame(MOTION.renderFrameCount);
  await settle();
  await view.reachFadeOut();
  expect(view.slot('bg-layer').hidden).toBe(true);
  expect(view.canvas!.style.visibility).toBe('visible');
  expect(view.slot('hub').hidden).toBe(false);
  expect(view.slot('hub').inert).toBe(true);
  await view.finish(view.curtain());
  expect(view.curtain().hidden).toBe(true);
  expect(view.curtain().childElementCount).toBe(0);
  expect(view.slot('hub').inert).toBe(false);
  expect(view.actions.filter(action => action === 'start')).toHaveLength(1);
});

it('waits for the hub menu exit before covering and releasing the hub', async () => {
  const view = await mount();
  await view.boot();
  view.click('menu-enter');
  await view.finish(view.query('.start-enter-arrows > .pop-vector'));
  await view.finish(view.curtain());
  await view.lobby();
  await view.reachFadeOut();
  await view.finish(view.curtain());
  view.click('hub-menu');
  const menu = view.query('.hub-menu-panel');
  const scrim = view.query('.modal-stack-scrim');
  await view.finish(menu);
  await view.finish(scrim);
  view.click('menu-start');
  expect(view.curtain().hidden).toBe(true);
  await view.finish(menu);
  await view.finish(scrim);
  expect(view.status()).toBe(LOADING_STATUSES.toStart);
  expect(view.slot('hub').hidden).toBe(false);
  expect(view.actions).not.toContain('leave-lobby');
  await view.finish(view.curtain());
  expect(view.slot('hub').childElementCount).toBe(0);
  expect(view.actions).toContain('leave-lobby');
  await view.frame(1000);
  expect(view.curtain().hidden).toBe(false);
  view.state();
  await settle();
  await view.reachFadeOut();
  await view.finish(view.curtain());
  expect(view.slot('start-screen').hidden).toBe(false);
});

it.each(['', '?test-account=1'])('waits for the new save sequence after the confirmation leaves (%s)', async search => {
  const view = await mount(search, true);
  await view.boot();
  view.click('menu-new');
  await settle();
  view.click('menu-new-confirm');
  await settle();
  expect(view.status()).toBe(LOADING_STATUSES.newGame);
  expect(view.actions.filter(action => action === 'new-game')).toHaveLength(1);
  expect(view.sent.find(message => message.action === 'new-game')).toHaveProperty('mode', 'normal');
  view.state();
  await view.frame(1000);
  expect(view.slot('hub').childElementCount).toBe(0);
  await view.lobby(1);
  await view.reachFadeOut();
  expect(view.slot('hub').hidden).toBe(false);
  expect(view.curtain().hidden).toBe(true);
  expect(view.saveStore.set).toHaveBeenCalled();
});

it('unmounts settlement and waits for the engine to return to base', async () => {
  const view = await mount('', true);
  await view.boot();
  view.state(true, 'result');
  view.click('result-next');
  expect(view.actions).not.toContain('base');
  expect(view.curtain().hidden).toBe(true);
  view.state(true, 'result');
  view.click('base');
  expect(view.status()).toBe(LOADING_STATUSES.returnHub);
  await settle();
  expect(view.actions).toContain('base');
  expect(view.slot('result-card').childElementCount).toBe(0);
  await view.frame(1000);
  expect(view.slot('hub').childElementCount).toBe(0);
  view.state(true, 'base', 0, 1, 'dive');
  await view.frame(1000);
  expect(view.progress()).toBe('0');
  view.state(true, 'base', 0, 1, 'none');
  await view.frame(1000);
  expect(view.progress()).toBe('0');
  await view.lobby();
  await view.reachFadeOut();
  expect(view.slot('hub').hidden).toBe(false);
  expect(view.curtain().hidden).toBe(true);
});

it('paints equipment plates before the lobby uncovers and reuses them for the entrance', async () => {
  vi.useFakeTimers();
  const view = await mount();
  vi.stubGlobal('getComputedStyle', (node: HTMLElement) => node.style);
  const elements = view.doc.body.constructor.prototype;
  Object.defineProperties(elements, {
    offsetWidth: { configurable: true, get: () => 300 },
    offsetHeight: { configurable: true, get: () => 100 },
  });
  onTestFinished(() => {
    Reflect.deleteProperty(elements, 'offsetWidth');
    Reflect.deleteProperty(elements, 'offsetHeight');
  });
  await view.boot();
  view.click('menu-enter');
  await view.finish(view.query('.start-enter-arrows > .pop-vector'));
  await view.finish(view.curtain());
  await view.lobby();
  await view.reachFadeOut();
  const equipment = view.slot('equipment');
  Object.defineProperty(equipment, 'getAnimations', { value: () => [] });
  const mountedPage = equipment.firstElementChild;
  expect(mountedPage).not.toBeNull();
  const plates = equipment.querySelectorAll<HTMLImageElement>('.pop-vector, .pop-shadow, .pop-face-vector');
  expect(plates.length).toBeGreaterThan(0);
  const sources = Array.from(plates, plate => plate.getAttribute('src'));
  expect(sources.every(src => src?.startsWith('data:image/svg+xml,'))).toBe(true);
  await view.finish(view.curtain());
  view.click('open-equipment');
  expect(equipment.firstElementChild).toBe(mountedPage);
  expect(equipment.style.visibility).toBe('hidden');
  expect(equipment.inert).toBe(true);
  const enterAt = 1000 - MOTION.routeEnter.duration;
  await view.frame(enterAt);
  await vi.advanceTimersByTimeAsync(enterAt);
  expect(equipment.style.visibility).not.toBe('hidden');
  expect(equipment.firstElementChild).toBe(mountedPage);
  expect(Array.from(plates, plate => plate.getAttribute('src'))).toEqual(sources);
});

it('shows dive milestones and holds the curtain for 10 consecutive presentable camera frames', async () => {
  vi.useFakeTimers();
  const view = await mount('', true, false, true);
  await view.boot();
  expect(view.canvas!.style.visibility).toBe('hidden');

  view.click('menu-enter');
  await settle();
  await view.lobby();
  await view.reachFadeOut();
  expect(view.canvas!.style.visibility).toBe('visible');

  view.click('open-contracts');
  await settle();
  expect(view.canvas!.style.visibility).toBe('visible');
  view.click('contract-select');
  await settle();
  const offerId = view.session.board[0].id;
  view.state(true, 'base', 0, 1, 'lobby', { selectedOfferId: offerId, sceneReady: true });
  await settle();
  expect(view.slot('prep').hidden).toBe(false);
  expect(view.canvas!.style.visibility).toBe('visible');

  view.click('contract-depart');
  expect(view.slot('cockpit').hidden).toBe(true);
  await settle();
  view.key('Escape');
  await vi.advanceTimersByTimeAsync(599);
  expect(view.curtain().hidden).toBe(true);
  expect(view.actions).not.toContain('launch');
  await vi.advanceTimersByTimeAsync(1);
  await settle();
  expect(view.status()).toBe(LOADING_STATUSES.toDive);
  expect(view.sent.filter(message => message.action === 'launch')).toEqual([expect.objectContaining({ offerId, warmup: true })]);
  expect(view.canvas!.style.visibility).toBe('visible');

  expect(view.progress()).toBe('0');
  const report = (sceneLoadProgress: number, sceneLoadStage: string, sceneReady = false) =>
    view.state(true, 'dive', 0, 1, 'dive', { selectedOfferId: offerId, sceneReady, sceneLoadProgress, sceneLoadStage, diveWarmupRequested: true });
  for (const [progress, copy] of [
    [15, '正在定位作业海域'], [35, '正在构建海底沉船'], [45, '正在校准水下视角'],
    [45, '正在部署打捞物资'], [51, '正在部署打捞物资'], [65, '正在部署打捞物资'],
    [65, '正在载入深海装备'], [74, '正在载入深海装备'], [80, '正在载入深海装备'],
  ] as const) {
    report(progress, `LOADING // ${copy}`);
    expect(view.progress()).toBe(String(progress));
    expect(view.query('.loading-page-meter-value').textContent).toBe(`${progress}%`);
    expect(view.status()).toBe(`LOADING // ${copy}`);
  }
  report(65, 'LOADING // 正在部署打捞物资');
  expect(view.progress()).toBe('80');
  expect(view.status()).toBe('LOADING // 正在载入深海装备');
  view.emitFrame(1);
  expect(view.progress()).toBe('80');
  report(85, 'LOADING // 正在预热海底光影', true);
  await settle();
  expect(view.progress()).toBe('85');
  expect(view.status()).toBe('LOADING // 正在预热海底光影');
  expect(view.curtain().hidden).toBe(false);

  view.emitFrame(2);
  expect(view.actions).not.toContain('dive-warmup-finished');
  expect(view.progress()).toBe('85');
  view.state(true, 'dive', 0, 1, 'dive', {
    selectedOfferId: offerId, sceneReady: true, diveWarmupRequested: true, sceneCamera: 'warming',
  });
  view.emitFrame(3, 'pending');
  expect(view.progress()).toBe('85');
  view.emitFrame(4);
  expect(view.progress()).toBe('85');
  expect(view.actions.filter(action => action === 'dive-warmup-finished')).toHaveLength(1);
  view.emitFrame(4);
  expect(view.progress()).toBe('85');
  view.state(true, 'dive', 0, 1, 'dive', { selectedOfferId: offerId, sceneReady: true, sceneCamera: 'ready' });
  view.emitFrame(5);
  await settle();
  await view.frame();
  expect(view.progress()).toBe('95');
  expect(view.status()).toBe('LOADING // 正在渲染海底画面');
  expect(view.curtain().hidden).toBe(false);

  view.emitFrame(5);
  view.emitFrame(6, 'pending');
  for (let id = 7; id < 6 + MOTION.renderFrameCount; id++) view.emitFrame(id);
  expect(view.progress()).toBe('95');
  expect(view.curtain().hidden).toBe(false);
  expect(view.slot('dive').hidden).toBe(true);
  view.emitFrame(6 + MOTION.renderFrameCount);
  await settle();
  expect(view.progress()).toBe('100');
  expect(view.status()).toBe('LOADING // 作业海域就绪');
  await view.reachFadeOut();
  expect(view.curtain().hidden).toBe(true);
  expect(view.slot('dive').hidden).toBe(false);
  expect(view.canvas!.style.visibility).toBe('visible');
});

it('finishes after the render timeout without reporting confirmed GPU readiness', async () => {
  vi.useFakeTimers();
  const view = await mount('', true, false, true);
  await view.boot();
  view.click('menu-enter');
  await settle();
  await view.lobby();
  await view.reachFadeOut();
  view.click('open-contracts');
  await settle();
  view.click('contract-select');
  await settle();
  const offerId = view.session.board[0].id;
  view.state(true, 'base', 0, 1, 'lobby', { selectedOfferId: offerId, sceneReady: true });
  await settle();
  view.click('contract-depart');
  await settle();
  await vi.advanceTimersByTimeAsync(600);
  await view.frame();
  await settle();

  view.state(true, 'dive', 0, 1, 'dive', { selectedOfferId: offerId, sceneReady: true, diveWarmupRequested: true });
  await settle();
  expect(view.progress()).toBe('85');
  expect(view.curtain().hidden).toBe(false);

  await vi.advanceTimersByTimeAsync(MOTION.renderFrameTimeoutMs - 10);
  await settle();
  expect(view.progress()).toBe('85');

  view.emitFrame(1, 'pending');
  await vi.advanceTimersByTimeAsync(20);
  await settle();
  await view.frame();
  await view.frame();
  expect(view.progress()).toBe('100');
  expect(view.status()).not.toBe('LOADING // 作业海域就绪');
  await view.frame(MOTION.loadingMinMs);
  await view.frame();
  await view.frame();
  expect(view.curtain().hidden).toBe(true);
  expect(view.slot('dive').hidden).toBe(false);
});
