import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { afterEach, expect, it, vi } from 'vitest';
import { warehouseEquipmentLoot } from '../../../src/logic/equipment-bay.ts';
import { publicSession } from '../../../src/logic/projection.ts';
import {
  abortDive, applyEquipmentCommand, cancelFailedLaunch, createSession, launch, refreshBoard, returnToBase, selectOffer,
} from '../../../src/logic/session.ts';
import { toSave } from '../../../src/logic/save.ts';
import { createGuideUi } from '../guide-controller.ts';
import { LOADING_STATUSES } from '../registry.ts';
import { CONTRACT_LAYOUT, MOTION, STAGE } from '../tokens.ts';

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

async function mount() {
  const view = parseHTML('<html><body><div id="app-shell"><canvas id="app"></canvas></div></body></html>');
  const doc = view.document;
  Object.defineProperty(doc, 'defaultView', { value: Object.assign(new EventTarget(), {
    location: { search: '' }, performance, matchMedia: () => ({ matches: true }),
    getComputedStyle: (node: HTMLElement) => node.style,
    requestAnimationFrame: (fn: FrameRequestCallback) => setTimeout(() => fn(performance.now()), 1),
    cancelAnimationFrame: clearTimeout,
    setTimeout, clearTimeout,
  }) });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('HTMLButtonElement', view.HTMLButtonElement);
  vi.stubGlobal('CSS', { escape: (s: string) => s });
  Object.defineProperty(doc.body, 'getBoundingClientRect', { value: () => STAGE });

  const session = createSession(11);
  session.contractGuideSeen = true;
  session.company.profile.merit = 25000;
  session.company.refreshTickets = 3;
  const actions: Array<{ action: string; offerId?: string }> = [];
  let sceneReady = false;
  let sceneFailed = false;
  let alert: string | null = null;
  let startSequence = 0;
  let lobbyStationSeq = 0;
  const send = () => port.dispatchEvent(new MessageEvent('message', { data: {
    ...publicSession(session), channel: 'salvage/state', saveLoaded: true, save: toSave(session, true),
    newGameSequence: 0, startSequence, alert,
    sceneMode: session.screen === 'base' && startSequence ? 'lobby' : session.screen === 'dive' && !sceneFailed ? 'dive' : 'none',
    sceneCamera: 'ready', sceneReady: session.screen === 'base' ? startSequence > 0 : sceneReady, sceneFailed, position: [0, 0, 0], yaw: 0, pitch: 0,
    lobbyStationIndex: 0, lobbyStationSeq,
    chart: { deck: 'L0', room: null, zone: null, explored: [] },
  } }));
  class UiPort extends EventTarget {
    start() {}
    postMessage(message: { action: string; offerId?: string }) {
      actions.push(message);
      queueMicrotask(() => {
        switch (message.action) {
          case 'start': startSequence++; lobbyStationSeq++; break;
          case 'lobby-camera-reset': lobbyStationSeq++; break;
          case 'refresh-board': refreshBoard(session); break;
          case 'select-offer': alert = selectOffer(session, message.offerId!) ? null : 'cannotAfford'; break;
          case 'launch': alert = launch(session, message.offerId) ? null : 'cannotAfford'; break;
          case 'cancel-launch': cancelFailedLaunch(session); sceneFailed = false; lobbyStationSeq++; break;
          case 'abort': abortDive(session); break;
          case 'base': returnToBase(session); lobbyStationSeq++; break;
          default: if (message.action.startsWith('equipment-')) applyEquipmentCommand(session, message);
        }
        send();
        if (message.action === 'start' || message.action === 'base') queueMicrotask(() => {
          for (let frameId = 1; frameId <= MOTION.renderFrameCount; frameId++) doc.defaultView!.dispatchEvent(new CustomEvent('forgeax:frame-completed', { detail: {
            frameId, presentation: 'ready', barrelDistortion: { camera: {} },
          } }));
        });
      });
    }
  }
  const port = new UiPort();
  ui = await createGuideUi({ guid: 'contract-flow', html, css: '' }, {
    uiRoot: doc.body,
    controlMode: { read: () => 'pointer', subscribe: () => () => {} },
    port: port as unknown as MessagePort,
  }, { get: async () => toSave(session, true), set: async () => {} });

  const shadow = ui.host.shadowRoot!;
  const query = <T extends HTMLElement = HTMLElement>(selector: string) => shadow.querySelector<T>(selector)!;
  const slot = (name: string) => query(`[data-slot="${name}"]`);
  const queryAll = <T extends HTMLElement = HTMLElement>(selector: string) => [...shadow.querySelectorAll<T>(selector)];
  const click = (action: string) => query(`[data-ui-action="${action}"]`).click();
  const key = (code: string) => {
    for (const type of ['keydown', 'keyup']) {
      doc.dispatchEvent(Object.assign(new view.Event(type, { cancelable: true }), { code }));
    }
  };
  const visible = (name: string) => vi.waitFor(() => expect(slot(name).hidden, name).toBe(false), { interval: 5 });
  const settled = () => vi.waitFor(() => expect(slot('loading-screen').hidden).toBe(true), { interval: 5 });
  await settled();
  click('menu-enter');
  await visible('hub');
  await settled();
  let frameId = 0;
  const emitFrame = () => doc.defaultView!.dispatchEvent(new CustomEvent('forgeax:frame-completed', { detail: {
    frameId: ++frameId, presentation: 'ready', barrelDistortion: { camera: { projection: 'perspective' } },
  } }));
  return {
    session, actions, slot, query, queryAll, click, key, visible, settled,
    canvas: doc.querySelector<HTMLElement>('canvas#app')!,
    update: send,
    resolveScene: (success: boolean) => {
      sceneReady = success;
      sceneFailed = !success;
      send();
      if (success) setTimeout(() => {
        for (let i = 0; i < MOTION.renderFrameCount; i++) emitFrame();
      }, 10);
    },
  };
}

it('refreshes and reuses the same board on back, launches the selected offer and replaces the board after rescue', async () => {
  const v = await mount();
  v.session.company.refreshTickets = 3;
  v.update();
  v.key('Space');
  await v.visible('contracts');
  const old = v.session.board;
  v.click('contract-refresh');
  await vi.waitFor(() => expect(v.session.company.refreshTickets).toBe(2), { interval: 5 });
  expect(v.session.board).not.toEqual(old);
  const board = v.session.board;
  expect(board).toHaveLength(5);

  const cards = v.queryAll<HTMLButtonElement>('.contract-card');
  expect(cards.every(card => !card.hasAttribute('data-ui-action'))).toBe(true);
  expect(v.queryAll('.contract-details')).toHaveLength(0);
  cards[1].click();
  await Promise.resolve();
  expect(cards[0].hasAttribute('aria-current')).toBe(false);
  expect(cards[1].getAttribute('aria-current')).toBe('true');
  expect(v.query('.contracts-sign').dataset.offerId).toBe(board[1].id);
  expect(v.slot('contracts').hidden).toBe(false);
  expect(v.slot('prep').hidden).toBe(true);
  expect(v.actions.some(x => x.action === 'select-offer')).toBe(false);

  v.click('contract-select');
  await v.visible('prep');
  expect(v.session.selectedOfferId).toBe(board[1].id);
  const potential = v.query('.pop-potential-entry');
  expect(potential.textContent).toContain('未装备潜能');
  expect(potential.classList.contains('is-unequipped')).toBe(true);
  expect(potential.querySelector('.pop-potential-bolt')).toBeNull();
  expect(v.query('.prep-depart-pulse')).toBeTruthy();
  expect(CONTRACT_LAYOUT['prep-action-top'] + 120).toBe(
    CONTRACT_LAYOUT['board-operations-top'] + CONTRACT_LAYOUT['board-sign-height'],
  );
  v.key('Escape');
  await v.visible('contracts');
  expect(v.session.board).toBe(board);
  v.key('Escape');
  await v.visible('hub');
  v.click('open-contracts');
  const secondRoundCards = v.queryAll<HTMLButtonElement>('.contract-card');
  secondRoundCards[2].focus();
  secondRoundCards[2].click();
  v.key('Space');
  await v.visible('prep');
  expect(v.session.selectedOfferId).toBe(board[2].id);

  const offerId = v.session.selectedOfferId;
  v.click('contract-depart');
  expect(v.slot('cockpit').hidden).toBe(true);
  await vi.waitFor(() => expect(v.session.screen).toBe('dive'), { interval: 5 });
  expect(v.slot('loading-screen').hidden).toBe(false);
  expect(v.slot('loading-screen').textContent).toContain(LOADING_STATUSES.toDive);
  expect(v.slot('dive').hidden).toBe(true);
  expect(v.actions.filter(x => x.action === 'launch')).toEqual([expect.objectContaining({ offerId })]);
  v.resolveScene(true);
  await v.settled();
  await v.visible('dive');

  v.key('Escape');
  await vi.waitFor(() => expect(v.query('.pop-panel').classList.contains('pop-panel--dark')).toBe(true), { interval: 5 });
  expect(v.query('.pop-panel').classList.contains('pop-shadow--yellow')).toBe(true);
  v.click('close-modal');
  await vi.waitFor(() => expect(v.slot('modal-layer').hidden).toBe(true), { interval: 5 });

  abortDive(v.session);
  v.update();
  await v.visible('result');
  v.click('result-next');
  v.click('base');
  await v.settled();
  await v.visible('hub');
  expect(v.session.board).not.toEqual(board);
  expect(v.session.selectedOfferId).toBeNull();
  expect(v.session.company.refreshTickets).toBe(2);
});

it.each(['funds', 'scene'] as const)('recovers the board with feedback on a %s failure', async reason => {
  const v = await mount();
  v.session.company.refreshTickets = 1;
  v.update();
  v.click('open-contracts');
  v.click('contract-refresh');
  await vi.waitFor(() => expect(v.session.board[0].tier).toBe('B'), { interval: 5 });
  v.click('contract-select');
  await v.visible('prep');
  if (reason === 'funds') v.session.company.money = 0;
  const balance = v.session.company.money;
  v.click('contract-depart');
  if (reason === 'scene') {
    await vi.waitFor(() => expect(v.session.screen).toBe('dive'), { interval: 5 });
    v.resolveScene(false);
  }
  await v.settled();
  await v.visible('hub');
  await vi.waitFor(() => expect(v.query('.pop-confirm-heading').textContent)
    .toContain(reason === 'funds' ? '资金不足' : '作业海域加载失败'), { interval: 5 });
  expect(v.session.company.money).toBe(balance);
  expect(v.session.company.dives).toBe(0);
});

it('plays integer margin spatial transitions without transform on text and preserves rail index on back', async () => {
  const view = parseHTML('<html><body><div id="app-shell"><canvas id="app"></canvas></div></body></html>');
  const doc = view.document;
  const calls: Array<{ el: HTMLElement; frames: Keyframe[] }> = [];
  const origAnimate = view.HTMLElement.prototype.animate;
  view.HTMLElement.prototype.animate = function (frames: Keyframe[]) {
    calls.push({ el: this, frames });
    return { finished: Promise.resolve(), cancel() {} } as unknown as Animation;
  };
  Object.defineProperty(doc, 'defaultView', { value: Object.assign(new EventTarget(), {
    location: { search: '' }, performance, matchMedia: () => ({ matches: false }),
    getComputedStyle: (node: HTMLElement) => node.style,
    requestAnimationFrame: (fn: FrameRequestCallback) => setTimeout(() => fn(performance.now()), 1),
    cancelAnimationFrame: clearTimeout,
  }) });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('HTMLButtonElement', view.HTMLButtonElement);
  vi.stubGlobal('CSS', { escape: (s: string) => s });
  Object.defineProperty(doc.body, 'getBoundingClientRect', { value: () => STAGE });

  const session = createSession(11);
  session.contractGuideSeen = true;
  session.company.profile.merit = 25000;
  session.company.refreshTickets = 3;
  let startSeq = 0;
  const port = new (class extends EventTarget {
    start() {}
    postMessage(message: { action: string; offerId?: string }) {
      queueMicrotask(() => {
        if (message.action === 'start') startSeq++;
        else if (message.action === 'select-offer') selectOffer(session, message.offerId!);
        else if (message.action.startsWith('equipment-')) applyEquipmentCommand(session, message);
        port.dispatchEvent(new MessageEvent('message', { data: {
          ...publicSession(session), channel: 'salvage/state', saveLoaded: true, save: toSave(session, true),
          newGameSequence: 0, startSequence: startSeq, alert: null, sceneMode: 'none', sceneReady: false, sceneFailed: startSeq > 0, position: [0, 0, 0],
        } }));
      });
    }
  })();

  ui = await createGuideUi({ guid: 'spatial-route', html, css: '' }, {
    uiRoot: doc.body,
    controlMode: { read: () => 'pointer', subscribe: () => () => {} },
    port: port as unknown as MessagePort,
  }, { get: async () => toSave(session, true), set: async () => {} });

  const shadow = ui.host.shadowRoot!;
  const slot = (name: string) => shadow.querySelector<HTMLElement>(`[data-slot="${name}"]`)!;
  const settled = () => vi.waitFor(() => expect(slot('loading-screen').hidden).toBe(true), { interval: 5 });
  await settled();
  shadow.querySelector<HTMLElement>('[data-ui-action="menu-enter"]')!.click();
  await vi.waitFor(() => expect(slot('hub').hidden).toBe(false), { interval: 5 });
  await settled();

  calls.length = 0;
  shadow.querySelector<HTMLElement>('[data-ui-action="open-contracts"]')!.click();
  await vi.waitFor(() => expect(slot('contracts').hidden).toBe(false), { interval: 5 });
  await vi.waitFor(() => expect(calls.some(c => c.el.classList.contains('contracts-track'))).toBe(true), { interval: 5 });
  expect(calls.some(c => c.el.parentElement?.classList.contains('hub-contract-arrows'))).toBe(true);
  expect(calls.filter(c => !c.el.classList.contains('pop-vector')).every(c => c.frames.every(f => f.transform === undefined))).toBe(true);
  const prevAnim = calls.find(c => c.el.classList.contains('contracts-pager--prev'));
  expect(prevAnim?.frames.at(-1)?.opacity).toBe('0.45');

  const cards = [...shadow.querySelectorAll<HTMLButtonElement>('.contract-card')];
  cards[2].click();
  const track = shadow.querySelector<HTMLElement>('.contracts-track')!;
  const expectedShift = track.style.getPropertyValue('--fx-contract-rail-shift');

  calls.length = 0;
  shadow.querySelector<HTMLElement>('[data-ui-action="contract-select"]')!.click();
  await vi.waitFor(() => expect(slot('prep').hidden).toBe(false), { interval: 5 });
  await vi.waitFor(() => expect(calls.some(c => c.el.classList.contains('prep-summary'))).toBe(true), { interval: 5 });

  calls.length = 0;
  shadow.querySelector<HTMLElement>('[data-ui-action="contract-back"]')!.click();
  await vi.waitFor(() => expect(slot('contracts').hidden).toBe(false), { interval: 5 });
  expect(track.style.getPropertyValue('--fx-contract-rail-shift')).toBe(expectedShift);
  expect(cards[2].getAttribute('aria-current')).toBe('true');

  // Escape in hub opens hub-menu and Escape again closes it.
  doc.dispatchEvent(Object.assign(new view.Event('keydown', { cancelable: true }), { code: 'Escape' }));
  await vi.waitFor(() => expect(slot('hub').hidden).toBe(false), { interval: 5 });
  doc.dispatchEvent(Object.assign(new view.Event('keydown', { cancelable: true }), { code: 'Escape' }));
  await vi.waitFor(() => expect(shadow.querySelector('.hub-menu-panel')).toBeTruthy(), { interval: 5 });
  doc.dispatchEvent(Object.assign(new view.Event('keydown', { cancelable: true }), { code: 'Escape' }));
  await vi.waitFor(() => expect(shadow.querySelector('.hub-menu-panel')).toBeNull(), { interval: 5 });

  // Interrupting contracts enter mid-flight leaves from the frozen pose rather than snapping to 0px/1.
  let pendingAnimReject: (() => void) | undefined;
  let freezePose = false;
  view.HTMLElement.prototype.animate = function (frames: Keyframe[]) {
    calls.push({ el: this, frames });
    if (freezePose && this.classList.contains('contracts-header')) {
      this.style.setProperty('margin-top', '-60px');
      this.style.setProperty('opacity', '0.4');
      return {
        finished: new Promise<void>((_res, rej) => { pendingAnimReject = rej; }),
        cancel() { pendingAnimReject?.(); },
      } as unknown as Animation;
    }
    return { finished: Promise.resolve(), cancel() {} } as unknown as Animation;
  };
  freezePose = true;
  calls.length = 0;
  shadow.querySelector<HTMLElement>('[data-ui-action="open-contracts"]')!.click();
  await vi.waitFor(() => expect(calls.some(c => c.el.classList.contains('contracts-header'))).toBe(true), { interval: 5 });
  freezePose = false;
  calls.length = 0;
  doc.dispatchEvent(Object.assign(new view.Event('keydown', { cancelable: true }), { code: 'Escape' }));
  await vi.waitFor(() => expect(calls.some(c => c.el.classList.contains('contracts-header'))).toBe(true), { interval: 5 });
  const interruptLeave = calls.find(c => c.el.classList.contains('contracts-header'))!;
  expect(interruptLeave.frames[0]).toMatchObject({ marginTop: '-60px', opacity: '0.4' });
  await vi.waitFor(() => expect(slot('hub').hidden).toBe(false), { interval: 5 });

  // Reopening contracts after a money change (rebuild) still preserves the remembered card 2.
  session.company.money += 100;
  port.dispatchEvent(new MessageEvent('message', { data: {
    ...publicSession(session), channel: 'salvage/state', saveLoaded: true, save: toSave(session, true),
    newGameSequence: 0, startSequence: startSeq, alert: null, sceneMode: 'none', sceneReady: false, sceneFailed: false, position: [0, 0, 0],
  } }));
  shadow.querySelector<HTMLElement>('[data-ui-action="open-contracts"]')!.click();
  await vi.waitFor(() => expect(slot('contracts').hidden).toBe(false), { interval: 5 });
  const reopenedCards = [...shadow.querySelectorAll<HTMLButtonElement>('.contract-card')];
  expect(reopenedCards[2].getAttribute('aria-current')).toBe('true');

  // Return to hub and verify bidirectional hub <-> equipment spatial transitions and mid-flight Escape interruption.
  doc.dispatchEvent(Object.assign(new view.Event('keydown', { cancelable: true }), { code: 'Escape' }));
  await vi.waitFor(() => expect(slot('hub').hidden).toBe(false), { interval: 5 });

  calls.length = 0;
  shadow.querySelector<HTMLElement>('[data-ui-action="open-equipment"]')!.click();
  await vi.waitFor(() => expect(slot('equipment').hidden).toBe(false), { interval: 5 });
  await vi.waitFor(() => expect(calls.some(c => c.el.classList.contains('equipment-actions'))).toBe(true), { interval: 5 });
  expect(calls.some(c => c.el.classList.contains('hub-entrance--equipment') && c.frames.at(-1)?.opacity === '0')).toBe(true);
  const eqRight = calls.find(c => c.el.classList.contains('equipment-right'))!;
  expect(eqRight.frames[0]).toMatchObject({ translate: `${MOTION.routeSideOffset}px 0px`, opacity: '0' });
  expect(eqRight.frames.at(-1)).toMatchObject({ translate: '0px 0px', opacity: '1' });
  expect(calls.filter(c => !c.el.classList.contains('pop-vector')).every(c => c.frames.every(f => f.transform === undefined))).toBe(true);

  calls.length = 0;
  shadow.querySelector<HTMLElement>('[data-ui-action="contract-back"]')!.click();
  await vi.waitFor(() => expect(slot('hub').hidden).toBe(false), { interval: 5 });
  await vi.waitFor(() => expect(calls.some(c => c.el.classList.contains('hub-entrance--equipment') && c.frames.at(-1)?.opacity === '1')).toBe(true), { interval: 5 });
  expect(calls.some(c => c.el.classList.contains('equipment-left') && c.frames.at(-1)?.opacity === '0')).toBe(true);

  // Interrupt hub -> equipment mid-flight during hub leave -> seamlessly reverses hub back from frozen pose.
  let eqFreezeReject: (() => void) | undefined;
  let freezeMode: 'hub-leave' | 'eq-enter' | 'none' = 'hub-leave';
  view.HTMLElement.prototype.animate = function (frames: Keyframe[]) {
    calls.push({ el: this, frames });
    if (freezeMode === 'hub-leave' && this.classList.contains('hub-entrance--equipment')) {
      this.style.setProperty('margin-top', '96px');
      this.style.setProperty('opacity', '0.55');
      return {
        finished: new Promise<void>((_res, rej) => { eqFreezeReject = rej; }),
        cancel() { eqFreezeReject?.(); },
      } as unknown as Animation;
    }
    if (freezeMode === 'eq-enter' && this.classList.contains('equipment-left')) {
      this.style.setProperty('translate', '-210px 0px');
      this.style.setProperty('opacity', '0.5');
      return {
        finished: new Promise<void>((_res, rej) => { eqFreezeReject = rej; }),
        cancel() { eqFreezeReject?.(); },
      } as unknown as Animation;
    }
    return { finished: Promise.resolve(), cancel() {} } as unknown as Animation;
  };
  calls.length = 0;
  shadow.querySelector<HTMLElement>('[data-ui-action="open-equipment"]')!.click();
  await vi.waitFor(() => expect(calls.some(c => c.el.classList.contains('hub-entrance--equipment'))).toBe(true), { interval: 5 });
  freezeMode = 'none';
  calls.length = 0;
  doc.dispatchEvent(Object.assign(new view.Event('keydown', { cancelable: true }), { code: 'Escape' }));
  await vi.waitFor(() => expect(calls.some(c => c.el.classList.contains('hub-entrance--equipment'))).toBe(true), { interval: 5 });
  const hubResume = calls.find(c => c.el.classList.contains('hub-entrance--equipment'))!;
  expect(hubResume.frames[0]).toMatchObject({ marginTop: '96px', opacity: '0.55' });
  expect(hubResume.frames.at(-1)).toMatchObject({ marginTop: '0px', opacity: '1' });
  expect(slot('equipment').hidden).toBe(true);

  // Interrupt hub -> equipment mid-flight during equipment enter -> equipment leaves from frozen pose before hub returns.
  freezeMode = 'eq-enter';
  calls.length = 0;
  shadow.querySelector<HTMLElement>('[data-ui-action="open-equipment"]')!.click();
  await vi.waitFor(() => expect(calls.some(c => c.el.classList.contains('equipment-left'))).toBe(true), { interval: 5 });
  freezeMode = 'none';
  calls.length = 0;
  doc.dispatchEvent(Object.assign(new view.Event('keydown', { cancelable: true }), { code: 'Escape' }));
  await vi.waitFor(() => expect(calls.some(c => c.el.classList.contains('equipment-left'))).toBe(true), { interval: 5 });
  const eqResumeLeave = calls.find(c => c.el.classList.contains('equipment-left'))!;
  expect(eqResumeLeave.frames[0]).toMatchObject({ translate: '-210px 0px', opacity: '0.5' });
  expect(eqResumeLeave.frames.at(-1)).toMatchObject({ translate: `-${MOTION.routeSideOffset}px 0px`, opacity: '0' });
  await vi.waitFor(() => expect(slot('hub').hidden).toBe(false), { interval: 5 });
  await vi.waitFor(() => expect(slot('hub').style.getPropertyValue('visibility')).toBe(''), { interval: 5 });

  // Inside equipment bay: tab switch micro-motion, durability repair tween, and auto-repair checkbox pop.
  shadow.querySelector<HTMLElement>('[data-ui-action="open-equipment"]')!.click();
  await vi.waitFor(() => expect(slot('equipment').hidden).toBe(false), { interval: 5 });
  await vi.waitFor(() => expect(shadow.querySelector<HTMLElement>('.equipment-left')?.style.getPropertyValue('margin-left')).toBe(''), { interval: 5 });

  session.company.equipment.durability.suit = 15;
  port.dispatchEvent(new MessageEvent('message', { data: {
    ...publicSession(session), channel: 'salvage/state', saveLoaded: true, save: toSave(session, true),
    newGameSequence: 0, startSequence: startSeq, alert: null, sceneMode: 'none', sceneReady: false, sceneFailed: false, position: [0, 0, 0],
  } }));
  await vi.waitFor(() => expect(shadow.querySelector<HTMLElement>('.equipment-details .equipment-durability-fill')?.style.width).toBe('60%'), { interval: 5 });

  calls.length = 0;
  shadow.querySelector<HTMLElement>('.equipment-repair-one')!.click();
  await vi.waitFor(() => expect(calls.some(c => c.el.classList.contains('equipment-durability-fill'))).toBe(true), { interval: 5 });
  const fillTweens = calls.filter(c => c.el.classList.contains('equipment-durability-fill'));
  expect(fillTweens.length).toBeGreaterThanOrEqual(2);
  expect(fillTweens[0].frames[0]).toMatchObject({ width: '60%' });
  expect(fillTweens[0].frames.at(-1)).toMatchObject({ width: '100%' });

  calls.length = 0;
  shadow.querySelector<HTMLElement>('.equipment-auto-repair')!.click();
  await vi.waitFor(() => expect(calls.some(c => c.el.classList.contains('equipment-checkbox-mark'))).toBe(true), { interval: 5 });
  expect(calls.some(c => c.el.classList.contains('equipment-checkbox'))).toBe(true);

  calls.length = 0;
  shadow.querySelector<HTMLElement>('[data-equipment-tab="shop"]')!.click();
  await vi.waitFor(() => expect(calls.some(c => c.el.classList.contains('equipment-left'))).toBe(true), { interval: 5 });
  const tabLeft = calls.find(c => c.el.classList.contains('equipment-left'))!;
  const tabRight = calls.find(c => c.el.classList.contains('equipment-right'))!;
  expect(tabLeft.frames[0]).toMatchObject({ marginLeft: `-${MOTION.equipmentTabOffset}px`, opacity: '0' });
  expect(tabRight.frames[0]).toMatchObject({ marginLeft: `${MOTION.equipmentTabOffset}px`, opacity: '0' });

  // Shop prefill slot pops cleanly without transform on the slot container.
  calls.length = 0;
  shadow.querySelector<HTMLElement>('[data-product-id="repair"]')!.click();
  await vi.waitFor(() => expect(calls.some(c => c.el.dataset.carryIndex === '0')).toBe(true), { interval: 5 });
  const prefillSlotAnim = calls.find(c => c.el.dataset.carryIndex === '0')!;
  expect(prefillSlotAnim.frames[0]).toMatchObject({ marginTop: `-${MOTION.equipmentSlotPop.offset}px` });
  expect(prefillSlotAnim.frames.every(f => f.transform === undefined)).toBe(true);
  expect(calls.some(c => c.el.classList.contains('pop-slot-icon'))).toBe(true);

  // Bag loot toggle animates checkmark and loot glyph.
  warehouseEquipmentLoot(session.company, 99, [{ id: 'ruby', antique: false, face: 9000, value: 9000 }]);
  port.dispatchEvent(new MessageEvent('message', { data: {
    ...publicSession(session), channel: 'salvage/state', saveLoaded: true, save: toSave(session, true),
    newGameSequence: 0, startSequence: startSeq, alert: null, sceneMode: 'none', sceneReady: false, sceneFailed: false, position: [0, 0, 0],
  } }));
  shadow.querySelector<HTMLElement>('[data-equipment-tab="bag"]')!.click();
  await vi.waitFor(() => expect(shadow.querySelector('[data-stock-key="loot:99:0"]')).toBeTruthy(), { interval: 5 });
  calls.length = 0;
  shadow.querySelector<HTMLElement>('[data-stock-key="loot:99:0"]')!.click();
  await vi.waitFor(() => expect(calls.some(c => c.el.classList.contains('equipment-sale-check'))).toBe(true), { interval: 5 });
  expect(calls.some(c => c.el.classList.contains('equipment-loot-glyph'))).toBe(true);

  // Prep -> equipment (gear/shop tabs) returns to prep on back/Escape/mid-flight interrupt, and depart waits for arrow sweep.
  shadow.querySelector<HTMLElement>('[data-ui-action="equipment-back"]')!.click();
  await vi.waitFor(() => expect(slot('hub').hidden).toBe(false), { interval: 5 });
  shadow.querySelector<HTMLElement>('[data-ui-action="open-contracts"]')!.click();
  await vi.waitFor(() => expect(slot('contracts').hidden).toBe(false), { interval: 5 });
  shadow.querySelector<HTMLElement>('[data-ui-action="contract-select"]')!.click();
  await vi.waitFor(() => expect(slot('prep').hidden).toBe(false), { interval: 5 });
  expect(shadow.querySelector('.prep-panel--gear')?.getAttribute('data-ui-action')).toBe('prep-open-gear');
  expect(shadow.querySelector('.prep-panel--tools')?.getAttribute('data-ui-action')).toBe('prep-open-tools');
  expect(shadow.querySelector('.pop-potential-entry')?.getAttribute('data-ui-action')).toBe('prep-open-potential');
  shadow.querySelector<HTMLElement>('[data-ui-action="prep-open-potential"]')!.click();
  await vi.waitFor(() => expect(slot('potential').hidden).toBe(false), { interval: 5 });
  doc.dispatchEvent(Object.assign(new view.Event('keydown', { cancelable: true }), { code: 'Escape' }));
  await vi.waitFor(() => expect(slot('prep').hidden).toBe(false), { interval: 5 });

  shadow.querySelector<HTMLElement>('[data-ui-action="prep-open-gear"]')!.click();
  await vi.waitFor(() => expect(slot('equipment').hidden).toBe(false), { interval: 5 });
  expect(shadow.querySelector('[data-equipment-tab="gear"]')?.getAttribute('aria-pressed')).toBe('true');
  shadow.querySelector<HTMLElement>('[data-equipment-tab="bag"]')!.click();
  await vi.waitFor(() => expect(shadow.querySelector('[data-equipment-tab="bag"]')?.getAttribute('aria-pressed')).toBe('true'), { interval: 5 });
  shadow.querySelector<HTMLElement>('[data-ui-action="equipment-back"]')!.click();
  await vi.waitFor(() => expect(slot('prep').hidden).toBe(false), { interval: 5 });
  expect(slot('equipment').hidden).toBe(true);
  expect(slot('hub').hidden).toBe(true);

  shadow.querySelector<HTMLElement>('[data-ui-action="prep-open-tools"]')!.click();
  await vi.waitFor(() => expect(slot('equipment').hidden).toBe(false), { interval: 5 });
  expect(shadow.querySelector('[data-equipment-tab="shop"]')?.getAttribute('aria-pressed')).toBe('true');
  doc.dispatchEvent(Object.assign(new view.Event('keydown', { cancelable: true }), { code: 'Escape' }));
  await vi.waitFor(() => expect(slot('prep').hidden).toBe(false), { interval: 5 });
  expect(slot('equipment').hidden).toBe(true);

  // Mid-flight Escape during prep -> equipment returns cleanly to prep.
  freezeMode = 'eq-enter';
  calls.length = 0;
  shadow.querySelector<HTMLElement>('[data-ui-action="prep-open-gear"]')!.click();
  await vi.waitFor(() => expect(calls.some(c => c.el.classList.contains('equipment-left'))).toBe(true), { interval: 5 });
  freezeMode = 'none';
  doc.dispatchEvent(Object.assign(new view.Event('keydown', { cancelable: true }), { code: 'Escape' }));
  await vi.waitFor(() => expect(slot('prep').hidden).toBe(false), { interval: 5 });
  expect(slot('equipment').hidden).toBe(true);
  expect(slot('hub').hidden).toBe(true);

  // Depart keeps prep visible until the double-arrow sweep and prep leave animations complete, then enters cockpit.
  let resolveDepartSweep: (() => void) | undefined;
  let resolvePrepLeave: (() => void) | undefined;
  let departSweepStarted = false;
  let prepLeaveStarted = false;
  view.HTMLElement.prototype.animate = function (frames: Keyframe[]) {
    calls.push({ el: this, frames });
    if (this.parentElement?.classList.contains('contract-action-arrows') && this.closest('.prep-depart')) {
      departSweepStarted = true;
      return {
        finished: new Promise<void>(res => { resolveDepartSweep = res; }),
        cancel() { resolveDepartSweep?.(); },
      } as unknown as Animation;
    }
    if (departSweepStarted && this.classList.contains('prep-summary')) {
      prepLeaveStarted = true;
      return {
        finished: new Promise<void>(res => { resolvePrepLeave = res; }),
        cancel() { resolvePrepLeave?.(); },
      } as unknown as Animation;
    }
    return { finished: Promise.resolve(), cancel() {} } as unknown as Animation;
  };
  shadow.querySelector<HTMLElement>('[data-ui-action="contract-depart"]')!.click();
  await vi.waitFor(() => expect(departSweepStarted).toBe(true), { interval: 5 });
  await Promise.resolve();
  expect(slot('prep').hidden).toBe(false);
  expect(slot('cockpit').hidden).toBe(true);
  resolveDepartSweep?.();
  await vi.waitFor(() => expect(prepLeaveStarted).toBe(true), { interval: 5 });
  expect(slot('prep').hidden).toBe(false);
  expect(slot('cockpit').hidden).toBe(true);
  const prepSummaryLeave = calls.find(c => c.el.classList.contains('prep-summary'))!;
  expect(prepSummaryLeave.frames.at(-1)).toMatchObject({ opacity: '0' });
  resolvePrepLeave?.();
  await vi.waitFor(() => expect(slot('cockpit').hidden).toBe(false), { interval: 5 });
  expect(slot('prep').hidden).toBe(true);
  expect(slot('loading-screen').hidden).toBe(true);

  view.HTMLElement.prototype.animate = origAnimate;
});

it('repairs and upgrades gear with the checkbox, fitted meters and revised copy', async () => {
  const v = await mount();
  const company = v.session.company;
  company.equipment.durability = { suit: 20, helmet: 0, oxygen: 20 };
  v.update();
  v.click('open-equipment');
  await v.visible('equipment');
  expect(v.canvas.style.visibility).toBe('visible');
  expect(v.queryAll('.equipment-gear-row [role="meter"]')).toHaveLength(3);
  expect(v.query('.equipment-gear-row').dataset.popLayered).toBe('true');
  expect(v.query('.equipment-details .equipment-durability-fill').style.width).toBe('80%');
  expect(v.query('[data-gear-id="helmet"] .equipment-durability-fill')).toBeNull();
  const effects = () => v.queryAll('.equipment-effect-content').map(node => node.textContent);
  expect(effects()).toEqual(['局内血量上限  100\n耐久为 0 时，血量上限  75', '局内血量上限  105 (+5)\n耐久为 0 时血量上限  80 (+5)']);
  v.query('[data-gear-id="oxygen"]').click();
  expect(effects()).toEqual(['供氧时长  6 分钟\n耐久为 0 时供氧  4.5 分钟', '供氧时长  6.5 分钟\n耐久为 0 时供氧时长  5 分钟']);
  v.query('[data-gear-id="helmet"]').click();
  expect(effects()).toEqual(['照明时长  10 分钟\n耐久为 0 时照明  7.5 分钟', '照明时长  11.5 分钟 (+1.5 分钟)\n耐久为 0 时照明时长  8.625 分钟']);
  v.query('[data-gear-id="backpack"]').click();
  expect(effects()).toEqual(['负重上限  15 kg', '负重上限  20 kg (+5 kg)']);
  expect(v.query('.equipment-detail-durability').textContent).toBe('当超出负重时，会降低游泳速度');

  const played = () => v.actions.filter(a => a.action === 'audio-play').map((a: Record<string, unknown>) => a.id);
  v.query('[data-gear-id="suit"]').click();
  const cash = company.money;
  v.query('.equipment-upgrade').click();
  await vi.waitFor(() => expect(company.money).toBe(cash - 5000));
  expect(played()).toContain('ui-upgrade-done');
  expect(v.query('.equipment-detail-level').textContent).toContain('Lv.2');
  v.query('.equipment-repair-all').click();
  await vi.waitFor(() => expect(company.equipment.durability.suit).toBe(25));
  expect(played()).toContain('ui-equip-repair');
  const full = v.query('.equipment-details .equipment-durability-fill');
  expect(full.dataset.full).toBe('true');
  expect(full.style.width).toBe('100%');
  const checkbox = v.query('.equipment-auto-repair');
  expect(checkbox.getAttribute('role')).toBe('checkbox');
  expect(checkbox.querySelector('.equipment-checkbox-mark')).toBeTruthy();
  checkbox.click();
  await vi.waitFor(() => expect(v.query('.equipment-auto-repair').getAttribute('aria-checked')).toBe('true'));
});

it('previews, rearranges and buys stock at its slot, then moves equipment and sells toggled loot', async () => {
  const v = await mount();
  const company = v.session.company;
  applyEquipmentCommand(v.session, { action: 'equipment-buy', pending: ['crowbar', 'harpoon', null, null, null, null, null, null] });
  const crowbarKey = company.equipment.carried[0]!;
  warehouseEquipmentLoot(company, 12, [
    { id: 'telescope', antique: false, face: 5000, value: 5000 },
    { id: 'knife', antique: false, face: 2500, value: 2500 },
    { id: 'watch', antique: false, face: 1500, value: 1500 },
  ]);
  v.update();
  v.click('open-equipment');
  await v.visible('equipment');
  const tab = (name: string) => v.query(`[data-equipment-tab="${name}"]`).click();
  const carry = (i: number) => v.query(`[data-carry-index="${i}"]`);
  const product = (id: string) => v.query(`[data-product-id="${id}"]`);
  const stock = (key: string) => v.query(`[data-stock-key="${key}"]`);
  const drag = (from: number, to: number) => {
    const origin = carry(from);
    Object.defineProperty(origin, 'setPointerCapture', { value() {} });
    v.queryAll('[data-carry-index]').forEach((slot, i) => {
      Object.defineProperty(slot, 'getBoundingClientRect', { configurable: true, value: () => ({
        left: i * 70, right: i * 70 + 59, top: 15, bottom: 74,
      }) });
    });
    for (const [type, index] of [['pointerdown', from], ['pointermove', to], ['pointerup', to]] as const) {
      const event = origin.ownerDocument.createEvent('Event');
      event.initEvent(type, true, true);
      origin.dispatchEvent(Object.assign(event, { pointerId: 1, isPrimary: true, button: 0, clientX: index * 70 + 20, clientY: 35 }));
    }
    origin.click();
  };

  const played = () => v.actions.filter(a => a.action === 'audio-play').map((a: Record<string, unknown>) => a.id);
  expect(played()).toEqual(['ui-confirm']);
  tab('gear');
  expect(played()).toEqual(['ui-confirm']);
  tab('shop');
  expect(played()).toEqual(['ui-confirm', 'book-flip-2']);
  expect(v.queryAll('.equipment-product')).toHaveLength(9);
  expect(v.queryAll('[data-carry-index]')).toHaveLength(8);
  product('repair').click();
  product('repair').click();
  product('goggles').click();
  expect(carry(2).dataset.pendingProduct).toBe('repair');
  expect(carry(3).dataset.pendingProduct).toBe('repair');
  expect(carry(4).querySelector('.equipment-pending-badge')?.textContent).toBe('待购');
  expect(v.query('.equipment-buy').textContent).toContain('33,000');
  drag(4, 7);
  expect(carry(7).dataset.pendingProduct).toBe('goggles');
  carry(7).click();
  expect(product('goggles').getAttribute('aria-pressed')).toBe('false');
  expect(v.query('.equipment-buy').textContent).toContain('8,000');
  carry(0).click();
  expect(company.equipment.carried[0]).toBe(crowbarKey);
  drag(2, 0);
  product('lance').click();
  await vi.waitFor(() => expect(carry(2).dataset.carryKey).toBe(crowbarKey));
  expect(v.queryAll('[data-pending-product="lance"]')).toHaveLength(0);
  expect(v.query('.equipment-buy').textContent).toContain('8,000');
  expect(carry(0).dataset.pendingProduct).toBe('repair');
  drag(3, 7);
  expect(carry(7).dataset.pendingProduct).toBe('repair');
  v.query('.equipment-buy').click();
  product('lance').click();
  await vi.waitFor(() => expect(carry(7).dataset.carryKey).toMatch(/^inst:repair:\d+$/));
  expect(played()).toEqual(['ui-confirm', 'book-flip-2', 'ui-equip-buy']);
  expect(company.kits).toBe(2);
  const repairKey0 = company.equipment.carried[0]!;
  company.equipment.instances![repairKey0].uses = 3;
  v.update();
  await vi.waitFor(() => expect(carry(0).querySelector<HTMLElement>('.pop-slot-bar-fill')?.style.width).toMatch(/^50(?:\.0)?%$/));
  expect(carry(1).querySelector('.pop-slot-bar')).toBeNull();
  expect(repairKey0).toMatch(/^inst:repair:\d+$/);
  expect(v.queryAll('[data-pending-product]')).toHaveLength(0);

  product('lance').click();
  drag(2, 6);
  await vi.waitFor(() => expect(carry(6).dataset.carryKey).toBe(crowbarKey));
  tab('bag');
  expect(played()).toEqual(['ui-confirm', 'book-flip-2', 'ui-equip-buy', 'book-flip-2']);
  const bagTab = (cat: string) => v.query(`[data-bag-category="${cat}"]`).click();
  bagTab('all');
  expect(played()).toEqual(['ui-confirm', 'book-flip-2', 'ui-equip-buy', 'book-flip-2']);
  bagTab('tools');
  expect(played()).toEqual(['ui-confirm', 'book-flip-2', 'ui-equip-buy', 'book-flip-2', 'book-flip-2']);
  bagTab('loot');
  expect(played()).toEqual(['ui-confirm', 'book-flip-2', 'ui-equip-buy', 'book-flip-2', 'book-flip-2', 'book-flip-2']);
  bagTab('loot');
  bagTab('all');
  expect(played()).toEqual(['ui-confirm', 'book-flip-2', 'ui-equip-buy', 'book-flip-2', 'book-flip-2', 'book-flip-2', 'book-flip-2']);
  expect(v.query('.equipment-left').textContent).toContain('一键整理');
  expect(v.query('.equipment-page').textContent).not.toMatch(/一键出售|出售筛选|固有装备不可出售/);
  expect(v.query('.equipment-filter, .equipment-sale, .equipment-carry')).toBeNull();
  expect(v.query<HTMLButtonElement>('.equipment-sell').disabled).toBe(true);
  expect(stock(repairKey0)).toBeNull();
  carry(0).click();
  await vi.waitFor(() => expect(stock(repairKey0)).toBeTruthy());
  expect(carry(0).dataset.carryKey).toBeUndefined();
  stock(repairKey0).click();
  await vi.waitFor(() => expect(carry(0).dataset.carryKey).toBe(repairKey0));
  expect(stock(repairKey0)).toBeNull();
  drag(6, 7);
  await vi.waitFor(() => expect(carry(7).dataset.carryKey).toBe(crowbarKey));
  expect(carry(6).dataset.carryKey).toMatch(/^inst:repair:\d+$/);

  stock('loot:12:0').click();
  stock('loot:12:1').click();
  stock('loot:12:2').click();
  stock('loot:12:1').click();
  expect(stock('loot:12:1').getAttribute('aria-pressed')).toBe('false');
  expect(v.query('.equipment-sell').textContent).toContain('6,500');
  const beforeSale = company.money;
  v.query('.equipment-sell').click();
  await vi.waitFor(() => expect(company.money).toBe(beforeSale + 6500));
  expect(company.equipment.loot.map(item => item.id)).toEqual(['knife']);
  expect(v.query<HTMLButtonElement>('.equipment-sell').disabled).toBe(true);

  tab('shop');
  expect(v.queryAll('[data-pending-product]')).toHaveLength(0);
  product('lance').click();
  v.key('Escape');
  await v.visible('hub');
  v.click('open-equipment');
  await v.visible('equipment');
  expect(v.query('[data-equipment-tab="gear"]').getAttribute('aria-pressed')).toBe('true');
  expect(v.queryAll('[data-pending-product]')).toHaveLength(0);
  v.key('Escape');
  await v.visible('hub');
  v.click('open-contracts');
  await v.visible('contracts');
  v.query('.contract-card').click();
  v.click('contract-select');
  await v.visible('prep');
  const prep = v.queryAll('.prep-panel--tools .prep-slot').map(slot => slot.title);
  expect(prep).toHaveLength(8);
  expect(prep[6]).toBe('便携修复器 6/6');
  expect(prep[7]).toBe('精密撬棍');

  // Entering equipment from prep syncs updates back to prep, and entering from hub still returns to hub.
  v.click('prep-open-gear');
  await v.visible('equipment');
  expect(v.query('[data-equipment-tab="gear"]').getAttribute('aria-pressed')).toBe('true');
  v.query('.equipment-upgrade').click();
  await vi.waitFor(() => expect(company.equipment.levels.suit).toBe(2));
  tab('bag');
  v.click('equipment-back');
  await v.visible('prep');
  expect(v.queryAll('.prep-panel--gear .prep-slot')[0].title).toContain('Lv.2');

  v.click('prep-open-tools');
  await v.visible('equipment');
  expect(v.query('[data-equipment-tab="shop"]').getAttribute('aria-pressed')).toBe('true');
  product('shockMine').click();
  v.query('.equipment-buy').click();
  await vi.waitFor(() => expect(company.equipment.carried.includes('product:shockMine')).toBe(true));
  expect(v.query('[data-equipment-tab="shop"]').getAttribute('aria-pressed')).toBe('true');
  tab('gear');
  v.key('Escape');
  await v.visible('prep');
  expect(v.queryAll('.prep-panel--tools .prep-slot').some(slot => slot.title.startsWith('震荡水雷'))).toBe(true);

  v.key('Escape');
  await v.visible('contracts');
  v.key('Escape');
  await v.visible('hub');
  v.click('open-equipment');
  await v.visible('equipment');
  v.key('Escape');
  await v.visible('hub');
});

it('rolls only .contracts-track on refresh with tickets, locks reentrancy, blocks 0 tickets, and aborts cleanly on Escape', async () => {
  const view = parseHTML('<html><body><div id="app-shell"><canvas id="app"></canvas></div></body></html>');
  const doc = view.document;
  const calls: Array<{ el: HTMLElement; frames: Keyframe[]; timing: KeyframeAnimationOptions }> = [];
  let freezeLeaveReject: (() => void) | undefined;
  let freezeRefreshLeave = false;
  view.HTMLElement.prototype.animate = function (frames: Keyframe[], timing: KeyframeAnimationOptions) {
    calls.push({ el: this, frames, timing });
    if (freezeRefreshLeave && this.classList.contains('contracts-track') && frames.at(-1)?.marginLeft === `-${MOTION.routeRailOffset}px`) {
      this.style.setProperty('margin-left', '-420px');
      this.style.setProperty('opacity', '0.65');
      return {
        finished: new Promise<void>((_res, rej) => { freezeLeaveReject = rej; }),
        cancel() { freezeLeaveReject?.(); },
      } as unknown as Animation;
    }
    return { finished: Promise.resolve(), cancel() {} } as unknown as Animation;
  };
  Object.defineProperty(doc, 'defaultView', { value: Object.assign(new EventTarget(), {
    location: { search: '' }, performance, matchMedia: () => ({ matches: false }),
    getComputedStyle: (node: HTMLElement) => node.style,
    requestAnimationFrame: (fn: FrameRequestCallback) => setTimeout(() => fn(performance.now()), 1),
    cancelAnimationFrame: clearTimeout,
  }) });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('HTMLButtonElement', view.HTMLButtonElement);
  vi.stubGlobal('CSS', { escape: (s: string) => s });
  Object.defineProperty(doc.body, 'getBoundingClientRect', { value: () => STAGE });

  const session = createSession(11);
  session.contractGuideSeen = true;
  session.company.profile.merit = 25000;
  session.company.refreshTickets = 3;
  const sentActions: string[] = [];
  let startSequence = 0;
  const send = () => port.dispatchEvent(new MessageEvent('message', { data: {
    ...publicSession(session), channel: 'salvage/state', saveLoaded: true, save: toSave(session, true),
    newGameSequence: 0, startSequence, alert: null, sceneMode: 'none', sceneReady: false, sceneFailed: startSequence > 0, position: [0, 0, 0],
  } }));
  const port = new (class extends EventTarget {
    start() {}
    postMessage(message: { action: string }) {
      sentActions.push(message.action);
      queueMicrotask(() => {
        if (message.action === 'start') startSequence++;
        else if (message.action === 'refresh-board') refreshBoard(session);
        send();
      });
    }
  })();

  ui = await createGuideUi({ guid: 'contract-refresh-roll', html, css: '' }, {
    uiRoot: doc.body,
    controlMode: { read: () => 'pointer', subscribe: () => () => {} },
    port: port as unknown as MessagePort,
  }, { get: async () => toSave(session, true), set: async () => {} });

  const shadow = ui.host.shadowRoot!;
  const slot = (name: string) => shadow.querySelector<HTMLElement>(`[data-slot="${name}"]`)!;
  await vi.waitFor(() => expect(slot('loading-screen').hidden).toBe(true), { interval: 5 });
  shadow.querySelector<HTMLElement>('[data-ui-action="menu-enter"]')!.click();
  await vi.waitFor(() => expect(slot('hub').hidden).toBe(false), { interval: 5 });
  await vi.waitFor(() => expect(slot('loading-screen').hidden).toBe(true), { interval: 5 });

  shadow.querySelector<HTMLElement>('[data-ui-action="open-contracts"]')!.click();
  await vi.waitFor(() => expect(slot('contracts').hidden).toBe(false), { interval: 5 });
  await vi.waitFor(() => expect(shadow.querySelector<HTMLElement>('.contracts-track')?.style.getPropertyValue('margin-left')).toBe(''), { interval: 5 });

  // Select card 2 first, then refresh: old track slides left, header/actions stay still, new track slides in from right with card 0 selected.
  const firstBatch = session.board;
  shadow.querySelectorAll<HTMLButtonElement>('.contract-card')[2].click();
  calls.length = 0;
  sentActions.length = 0;
  const refreshBtn = shadow.querySelector<HTMLElement>('[data-ui-action="contract-refresh"]')!;
  refreshBtn.click();
  refreshBtn.click(); // Rapid second click must be locked out during refresh.
  await vi.waitFor(() => expect(session.board).not.toBe(firstBatch), { interval: 5 });
  await vi.waitFor(() => expect(calls.some(c => c.el.classList.contains('contracts-track') && c.frames[0]?.marginLeft === `${MOTION.routeRailOffset}px`)).toBe(true), { interval: 5 });
  expect(sentActions.filter(a => a === 'refresh-board')).toHaveLength(1);
  expect(calls.some(c => c.el.classList.contains('contracts-header'))).toBe(false);
  expect(calls.some(c => c.el.classList.contains('contracts-actions'))).toBe(false);
  expect(calls.some(c => c.el.classList.contains('pop-btn-icon'))).toBe(true);
  expect(calls.some(c => c.el.classList.contains('contracts-ticket-count'))).toBe(true);
  expect(calls.some(c => c.el.classList.contains('contracts-track') && c.frames.at(-1)?.marginLeft === `-${MOTION.routeRailOffset}px`)).toBe(true);
  expect(shadow.querySelectorAll('.contract-card')[0].getAttribute('aria-current')).toBe('true');
  expect(shadow.querySelector<HTMLElement>('.contracts-track')!.style.getPropertyValue('margin-left')).toBe('');

  // Zero tickets opens feedback modal without animating .contracts-track.
  session.company.refreshTickets = 0;
  send();
  calls.length = 0;
  shadow.querySelector<HTMLElement>('[data-ui-action="contract-refresh"]')!.click();
  await vi.waitFor(() => expect(shadow.querySelector('.pop-confirm-heading')?.textContent).toContain('刷新券不足'), { interval: 5 });
  expect(calls.some(c => c.el.classList.contains('contracts-track'))).toBe(false);
  doc.dispatchEvent(Object.assign(new view.Event('keydown', { cancelable: true }), { code: 'Escape' }));
  await vi.waitFor(() => expect(slot('modal-layer').hidden).toBe(true), { interval: 5 });

  // Mid-flight Escape during refresh leave aborts refresh-board, clears .contracts-track inline styles, and returns to hub.
  session.company.refreshTickets = 1;
  send();
  sentActions.length = 0;
  freezeRefreshLeave = true;
  shadow.querySelector<HTMLElement>('[data-ui-action="contract-refresh"]')!.click();
  await vi.waitFor(() => expect(shadow.querySelector<HTMLElement>('.contracts-track')?.style.getPropertyValue('margin-left')).toBe('-420px'), { interval: 5 });
  freezeRefreshLeave = false;
  doc.dispatchEvent(Object.assign(new view.Event('keydown', { cancelable: true }), { code: 'Escape' }));
  await vi.waitFor(() => expect(slot('hub').hidden).toBe(false), { interval: 5 });
  expect(sentActions).not.toContain('refresh-board');
  expect(shadow.querySelector<HTMLElement>('.contracts-track')!.style.getPropertyValue('margin-left')).toBe('');
});

it('shows loadout-feedback modal after buying invalid shell pack config and blocks contract-depart until fixed', async () => {
  const v = await mount();
  const company = v.session.company;
  company.money = 500_000;
  v.update();
  v.click('open-equipment');
  await v.visible('equipment');
  v.query('[data-equipment-tab="shop"]').click();

  // Buy 1 shell pack without a shotgun -> modal warns about missing shotgun.
  v.query('[data-product-id="shellPack"]').click();
  v.query('.equipment-buy').click();
  await vi.waitFor(() => expect(v.query('.pop-confirm-heading')?.textContent).toBe('请调整背包配置'));
  expect(v.query('.pop-confirm-message').textContent).toBe('必须要携带气动喷子才能够携带气动喷子弹药袋');
  v.click('close-modal');
  await vi.waitFor(() => expect(v.slot('modal-layer').hidden).toBe(true));

  // Buy a shotgun + 2 more shell packs (total 3) -> modal warns about 2-pack limit.
  v.query('[data-product-id="shotgun"]').click();
  v.query('[data-product-id="shellPack"]').click();
  v.query('[data-product-id="shellPack"]').click();
  v.query('.equipment-buy').click();
  await vi.waitFor(() => expect(v.query('.pop-confirm-heading')?.textContent).toBe('请调整背包配置'));
  expect(v.query('.pop-confirm-message').textContent).toBe('一局游戏最多携带两个气动喷子弹药袋');
  v.click('close-modal');
  await vi.waitFor(() => expect(v.slot('modal-layer').hidden).toBe(true));

  // Leave equipment, go to contracts -> prep -> try contract-depart: blocked with same modal without launching.
  v.key('Escape');
  await v.visible('hub');
  v.click('open-contracts');
  await v.visible('contracts');
  v.query('.contract-card').click();
  v.click('contract-select');
  await v.visible('prep');
  const beforeScreen = v.session.screen;
  const audioCountBeforeDepart = v.actions.filter(a => a.action === 'audio-play').length;
  v.click('contract-depart');
  await vi.waitFor(() => expect(v.query('.pop-confirm-heading')?.textContent).toBe('请调整背包配置'));
  expect(v.query('.pop-confirm-message').textContent).toBe('一局游戏最多携带两个气动喷子弹药袋');
  expect(v.session.screen).toBe(beforeScreen);
  expect(v.actions.filter(a => a.action === 'audio-play').slice(audioCountBeforeDepart).map((a: Record<string, unknown>) => a.id)).toEqual(['ui-deny']);
});

it('previews goggles in carried slots, buys both in place and blocks departure if both are carried', async () => {
  const v = await mount();
  const company = v.session.company;
  company.money = 100_000;
  company.equipment.legacyFixed = ['fixed:crowbar'];
  company.equipment.carried[0] = 'fixed:crowbar';
  company.equipment.instances = { 'fixed:crowbar': { id: 'crowbar', uses: 1 } }; // 240 (120 min unit)
  v.update();
  v.click('open-equipment');
  await v.visible('equipment');
  v.query('[data-equipment-tab="shop"]').click();

  const actionsEl = v.query('.equipment-actions');
  const buttons = [...actionsEl.children] as HTMLButtonElement[];
  expect(buttons.map(b => b.classList.contains('equipment-shop-repair-all') ? 'repair' : b.classList.contains('equipment-buy') ? 'buy' : 'other')).toEqual(['repair', 'buy']);
  const repairBtn = buttons[0];
  expect(repairBtn.disabled).toBe(false);
  expect(repairBtn.textContent).toContain('一键修复');
  expect(repairBtn.textContent).toContain('240');

  // Cash below min unit (¥120) disables the repair button.
  company.money = 119;
  v.update();
  expect(v.query<HTMLButtonElement>('.equipment-shop-repair-all').disabled).toBe(true);

  company.money = 50_000;
  v.update();
  v.query('[data-product-id="goggles"]').click();
  expect(v.query('[data-product-id="goggles"]').getAttribute('aria-pressed')).toBe('true');
  expect(v.query('[data-carry-index="1"]').dataset.pendingProduct).toBe('goggles');
  expect(v.query('.equipment-carried-count').textContent).toBe('2 / 8');
  expect(v.query('.equipment-buy').textContent).toContain('25,000');
  v.query('[data-product-id="goggles"]').click();
  expect(v.query('.equipment-buy').textContent).toContain('50,000');
  v.query('.equipment-buy').click();
  const warning = () => expect(v.query('.pop-confirm-message').textContent).toBe('一局游戏最多携带一个全景夜视仪');
  await vi.waitFor(warning);
  const keys = company.equipment.carried.slice(1, 3);
  expect(keys).toEqual([expect.stringMatching(/^inst:goggles:/), expect.stringMatching(/^inst:goggles:/)]);
  expect(keys[0]).not.toBe(keys[1]);
  expect(v.query('.equipment-carried-count').textContent).toBe('3 / 8');
  expect(v.query('[data-carry-index="2"] .pop-slot-bar-fill').style.width).toMatch(/^100(?:\.0)?%$/);
  expect(company.money).toBe(0);
  v.click('close-modal');
  await vi.waitFor(() => expect(v.slot('modal-layer').hidden).toBe(true));
  v.key('Escape');
  await v.visible('hub');
  v.click('open-contracts');
  await v.visible('contracts');
  v.query('.contract-card').click();
  v.click('contract-select');
  await v.visible('prep');
  v.click('contract-depart');
  await vi.waitFor(warning);
  expect(v.session.screen).toBe('base');
  expect(company.equipment.carried.slice(1, 3)).toEqual(keys);
});
