import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { afterEach, expect, it, vi } from 'vitest';
import { createTutorialSignals } from '../../../src/logic/dive.ts';
import { TUTORIAL_COPY as copy } from '../../../src/data/tutorial-copy.ts';
import { publicSession } from '../../../src/logic/projection.ts';
import {
  createNewGame, applyPotentialCommand, applyTreasureCommand, completeTutorial, abortDive, applyEquipmentCommand, cancelFailedLaunch, launch, refreshBoard, returnToBase, selectOffer,
} from '../../../src/logic/session.ts';
import { toSave } from '../../../src/logic/save.ts';
import { createGuideUi } from '../guide-controller.ts';
import { MOTION, STAGE } from '../tokens.ts';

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
    setTimeout: (fn: () => void, ms: number) => setTimeout(fn, ms), clearTimeout: (id: number) => clearTimeout(id),
    cancelAnimationFrame: clearTimeout,
  }) });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('HTMLButtonElement', view.HTMLButtonElement);
  vi.stubGlobal('CSS', { escape: (s: string) => s });
  Object.defineProperty(doc.body, 'getBoundingClientRect', { value: () => STAGE });

  const session = createNewGame(11, 'normal');
  session.company.profile.merit = 25000;
  session.company.refreshTickets = 3;
  type UiAction = { action: string; offerId?: string; gates?: { allowAttack: boolean } };
  const actions: UiAction[] = [];
  let sceneReady = false;
  let sceneFailed = false;
  let lobby = false;
  let alert: string | null = null;
  let startSequence = 0;
  let lobbyStationSeq = 0;
  const flow = { diveAttempt: 1, waypointStage: 'none', waveState: 'idle', signals: createTutorialSignals() } as const;
  let bagOpen = false;
  const send = () => port.dispatchEvent(new MessageEvent('message', { data: {
    ...publicSession(session, flow), bagOpen, channel: 'salvage/state', saveLoaded: true, save: toSave(session, true),
    newGameSequence: 0, startSequence, alert, sceneMode: session.screen === 'dive' && !sceneFailed ? 'dive' : lobby ? 'lobby' : 'none',
    sceneCamera: 'ready', sceneReady, sceneFailed, position: [0, 0, 0], yaw: 0, pitch: 0,
    lobbyStationIndex: 0, lobbyStationSeq, lobbyTreasureSettled: session.lastTreasureBatch?.batchId,
    chart: { deck: 'L0', room: null, zone: null, explored: [] },
  } }));
  class UiPort extends EventTarget {
    start() {}
    postMessage(message: UiAction) {
      actions.push(message);
      queueMicrotask(() => {
        switch (message.action) {
          case 'tutorial-select-loot': flow.signals.selectedLoot++; break;
          case 'treasure-draw': applyTreasureCommand(session, message); break;
          case 'potential-upgrade':
          case 'potential-equip': applyPotentialCommand(session, message); break;
          case 'tutorial-complete': completeTutorial(session); break;
          case 'start': startSequence++; lobby = true; sceneReady = true; lobbyStationSeq++; break;
          case 'leave-lobby': lobby = false; sceneReady = false; break;
          case 'refresh-board': refreshBoard(session); break;
          case 'select-offer': alert = selectOffer(session, message.offerId!) ? null : 'cannotAfford'; break;
          case 'launch': alert = launch(session, message.offerId) ? null : 'cannotAfford'; break;
          case 'cancel-launch': cancelFailedLaunch(session); sceneFailed = false; lobbyStationSeq++; break;
          case 'abort': abortDive(session); break;
          case 'base': returnToBase(session); lobby = true; sceneReady = true; lobbyStationSeq++; break;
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
    session, flow, actions, slot, query, queryAll, click, key, visible, settled, doc, view,
    canvas: doc.querySelector<HTMLElement>('canvas#app')!,
    update: send,
    setBag(open: boolean) { bagOpen = open; send(); },
    resolveScene: (success: boolean) => {
      sceneReady = success;
      sceneFailed = !success;
      send();
      if (success) setTimeout(() => {
        for (let i = 0; i < MOTION.diveFrameCount; i++) emitFrame();
      }, 10);
    },
  };
}

it('guides real loadout transactions and waits for prep before departure', async () => {
  const v = await mount();
  const line = () => v.query('.tutorial-live').textContent;
  const wait = (text: string) => vi.waitFor(() => expect(line()).toBe(text), { interval: 10 });
  await wait(copy.intro1);
  for (const line of [copy.intro2, copy.intro3, copy.equipment]) {
    v.key('Space');
    await wait(line);
  }
  v.click('open-equipment');
  await wait(copy.repair);
  v.query('.equipment-repair-all').click();
  await wait(copy.autoRepair);
  v.key('Space');
  v.query('[data-equipment-tab="shop"]').click();
  await wait(copy.select);
  for (const id of ['crowbar', 'lance', 'harpoon', 'repair', 'goggles']) {
    v.query('[data-product-id="' + id + '"]').click();
    await Promise.resolve();
  }
  await wait(copy.buy);
  v.query('.equipment-buy').click();
  await wait(copy.back);
  expect(v.session.company.money).toBe(519_650);
  v.click('equipment-back');
  await wait(copy.contractIntro);
  v.key('Space');
  v.click('open-contracts');
  await wait(copy.sign);
  v.click('contract-select');
  await wait(copy.launch);
  expect(v.slot('prep').hidden).toBe(false);
  v.click('contract-depart');
  await vi.waitFor(() => expect(v.session.screen).toBe('dive'));
  v.resolveScene(true);
  await wait(copy.look);
  const entries = () => v.queryAll('.modal-stack-entry');
  const notice = () => entries().at(-1)!;
  v.key('Escape');
  const pause = v.query('.dive-esc-modal');
  expect(pause).not.toBeNull();
  v.click('open-abort-confirm');
  expect(entries()).toHaveLength(2);
  expect(notice().querySelector('.pop-confirm-message')?.textContent).toBe('正在新手教学中，不可直接放弃');
  const noticeActions = notice().querySelectorAll<HTMLElement>('[data-ui-action]');
  expect(Array.from(noticeActions, button => button.dataset.uiAction)).toEqual(['close-modal']);
  noticeActions[0].click();
  await vi.waitFor(() => expect(entries()).toHaveLength(1));
  expect(v.query('.dive-esc-modal')).toBe(pause);
  expect(v.actions.some(action => action.action === 'abort' || action.action === 'resume')).toBe(false);
  pause.querySelector<HTMLElement>('.dive-esc-btn--primary')!.click();
  await vi.waitFor(() => expect(entries()).toHaveLength(0));
  expect(v.actions.at(-1)?.action).toBe('resume');
  expect(v.session.screen).toBe('dive');
  v.key('Escape');
  expect(entries()).toHaveLength(1);
  v.key('Escape');
  await vi.waitFor(() => expect(entries()).toHaveLength(0));
  expect(v.actions.filter(action => action.action === 'resume')).toHaveLength(2);
  await wait(copy.look);
  const attackAllowed = () => v.actions.filter(action => action.action === 'tutorial-gate').at(-1)?.gates?.allowAttack;
  const signal = (key: keyof typeof v.flow.signals) => {
    v.flow.signals[key]++;
    v.update();
    vi.advanceTimersByTime(2000);
  };
  const project = (patch: Record<string, unknown>) => {
    Object.assign(v.flow, patch);
    v.update();
  };
  vi.useFakeTimers();
  try {
    v.flow.signals.lookMoved++;
    v.update();
    vi.advanceTimersByTime(1999);
    expect(line()).toBe(copy.look);
    vi.advanceTimersByTime(1);
    expect(line()).toBe(copy.direction);
    v.key('Space');
    signal('movedWasd');
    signal('verticalMove');
    v.key('Space');
    v.key('Space');
    signal('sprinted');
    project({ waypointStage: 'front' });
    project({ waypointStage: 'none' });
    expect(line()).toBe(copy.nv);
    signal('toggledNv');
    expect(line()).toBe(copy.switchTool);
    signal('switchedSlot');
    expect(line()).toBe(copy.switchTool);
    v.key('Space');
    expect(line()).toBe(copy.crowbar);
    expect(attackAllowed()).toBe(false);
    v.key('Space');
    expect(line()).toBe(copy.spear);
    expect(attackAllowed()).toBe(false);
    v.query('.tutorial-capture').dispatchEvent(Object.assign(new v.view.Event('click', { bubbles: true, cancelable: true }), { button: 0 }));
    expect(line()).toBe(copy.crossbow);
    expect(attackAllowed()).toBe(false);
    v.key('Space');
    expect(line()).toBe(copy.kit);
    expect(attackAllowed()).toBe(false);
    v.key('Space');
    expect(line()).toBe(copy.attack);
    expect(attackAllowed()).toBe(true);
    signal('attacked');
    expect(line()).toBe(copy.dummies);
    expect(attackAllowed()).toBe(true);
    project({ waveState: 'wave1' });
    project({ waveState: 'waiting_crab_brief' });
    expect(line()).toBe(copy.crab1);
    project({ diveAttempt: 2, waveState: 'wave1' });
    expect(line()).toBe(copy.fight);
    project({ waveState: 'waiting_crab_brief' });
    for (const text of [copy.crab1, copy.crab2, copy.crab3]) {
      expect(line()).toBe(text);
      v.key('Space');
    }
    expect(v.actions.filter(a => a.action === 'tutorial-spawn-crab')).toHaveLength(1);
    project({ waveState: 'cleared' });
    v.update();
    expect(line()).toBe(copy.chest);
  } finally {
    vi.useRealTimers();
  }
  v.session.dive.bag.items.push({ id: 'amber', antique: true, appraisal: 1 });
  v.update();
  expect(v.actions).toContainEqual(expect.objectContaining({ action: 'tutorial-waypoint', stage: 'safe-room' }));
  expect(line()).toBe('请前往标记点进入安全屋，按 F 以开门');
  v.key('KeyF');
  expect(line()).toBe(copy.safeDoor);
  v.session.dive.combat.safe = true;
  v.update();
  for (const text of [copy.safe1, copy.safe2, copy.safe3]) {
    expect(line()).toBe(text);
    v.key('Space');
  }
  expect(line()).toBe(copy.bag);
  v.setBag(true);
  await wait(copy.detail);
  const loot = v.query('[data-ui-action="open-item-detail"]');
  loot.dispatchEvent(Object.assign(new v.view.Event('pointerdown', { bubbles: true, cancelable: true }), { button: 0 }));
  v.session.dive.combat.loaded = 1;
  v.update();
  expect(v.query('[data-ui-action="open-item-detail"]')).toBe(loot);
  v.doc.defaultView!.dispatchEvent(new Event('pointerup'));
  loot.click();
  await vi.waitFor(() => expect(v.flow.signals.selectedLoot).toBe(1));
  v.click('drop');
  await vi.waitFor(() => expect(v.slot('modal-layer').textContent).toContain(copy.discard));
  expect(v.actions.some(a => a.action === 'drop')).toBe(false);
  v.key('Escape');
  await vi.waitFor(() => expect(v.queryAll('.modal-stack-entry')).toHaveLength(1));
  v.key('Escape');
  await vi.waitFor(() => expect(v.queryAll('.modal-stack-entry')).toHaveLength(0));
  v.setBag(false);
  await wait(copy.inspect);
  for (const text of [copy.oxygen, copy.loss, copy.extract]) {
    v.key('Space');
    expect(line()).toBe(text);
  }
  v.key('Space');
  expect(v.slot('tutorial-layer').querySelector('.tutorial-box')?.hasAttribute('hidden')).toBe(true);
  expect(v.actions).toContainEqual(expect.objectContaining({ action: 'tutorial-gate',
    gates: expect.objectContaining({ allowExtract: true, allowMove: true, allowDiscard: false }) }));
});

it('keeps frozen copy free of trailing full stops and preserves sentence punctuation', () => {
  expect(Object.values(copy).filter(text => text.endsWith('。'))).toEqual([]);
  expect(copy.crossbow).toContain('弹药。在');
  expect(copy.equipment.endsWith('……')).toBe(true);
});

it('uses the first ten-draw, requires carry and handles both free repairs before finishing', async () => {
  const v = await mount();
  const wait = (text: string) => vi.waitFor(() => expect(v.query('.tutorial-live').textContent).toBe(text), { interval: 10 });
  v.session.tutorialPhase = 'lobby_outro';
  applyEquipmentCommand(v.session, { action: 'equipment-repair' });
  v.update();
  await wait(copy.treasure);
  v.click('open-treasure');
  await wait(copy.draw);
  v.click('treasure-draw-ten');
  await vi.waitFor(() => expect(v.queryAll('[data-treasure-reward]')).toHaveLength(10));
  v.click('treasure-continue');
  await wait(copy.drawBack);
  v.query('[data-slot="treasure"] [data-ui-action="contract-back"]').click();
  await wait(copy.potential);
  v.click('open-potential');
  await wait(copy.activate);
  v.click('potential-focus');
  await Promise.resolve();
  v.click('potential-upgrade');
  await wait(copy.equip);
  v.click('potential-equip');
  await wait(copy.skill);
  expect(v.session.company.potential.equippedActive).toBe('surge');
  v.key('Space');
  v.query('[data-slot="potential"] [data-ui-action="contract-back"]').click();
  await vi.waitFor(() => expect(v.query('.potential-page').dataset.focused).toBe('false'));
  v.query('[data-slot="potential"] [data-ui-action="contract-back"]').click();
  await wait(copy.service);
  v.click('open-equipment');
  await wait(copy.fullGear);
  expect(v.query('.equipment-page').dataset.tab).toBe('gear');
  v.key('Space');
  v.query('[data-equipment-tab="shop"]').click();
  await wait(copy.fullTools);
  v.key('Space');
  v.query('[data-equipment-tab="bag"]').click();
  await Promise.resolve();
  v.key('Space');
  await wait(copy.back);
  v.click('equipment-back');
  await wait(copy.finish);
  v.key('Space');
  await vi.waitFor(() => expect(v.session.tutorialDone).toBe(true));
  expect(v.slot('tutorial-layer').hidden).toBe(true);
});
