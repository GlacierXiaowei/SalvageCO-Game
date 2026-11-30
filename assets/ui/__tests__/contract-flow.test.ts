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
  }) });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('HTMLButtonElement', view.HTMLButtonElement);
  vi.stubGlobal('CSS', { escape: (s: string) => s });
  Object.defineProperty(doc.body, 'getBoundingClientRect', { value: () => STAGE });

  const session = createSession(11);
  session.company.sold = 25000;
  const actions: Array<{ action: string; offerId?: string }> = [];
  let sceneReady = false;
  let sceneFailed = false;
  let alert: string | null = null;
  let coach = 'welcome';
  const send = () => port.dispatchEvent(new MessageEvent('message', { data: {
    ...publicSession(session), channel: 'salvage/state', saveLoaded: true, save: toSave(session, true),
    newGameSequence: 0, coach, alert, sceneMode: session.screen === 'dive' && !sceneFailed ? 'dive' : 'none',
    sceneReady, sceneFailed, position: [0, 0, 0],
  } }));
  class UiPort extends EventTarget {
    start() {}
    postMessage(message: { action: string; offerId?: string }) {
      actions.push(message);
      queueMicrotask(() => {
        switch (message.action) {
          case 'start': coach = 'look'; break;
          case 'refresh-board': refreshBoard(session); break;
          case 'select-offer': alert = selectOffer(session, message.offerId!) ? null : 'cannotAfford'; break;
          case 'launch': alert = launch(session, message.offerId) ? null : 'cannotAfford'; break;
          case 'cancel-launch': cancelFailedLaunch(session); sceneFailed = false; break;
          case 'abort': abortDive(session); break;
          case 'base': returnToBase(session); break;
          default: if (message.action.startsWith('equipment-')) applyEquipmentCommand(session, message);
        }
        send();
      });
    }
  }
  const port = new UiPort();
  ui = await createGuideUi({ guid: 'contract-flow', html, css: '' }, {
    uiRoot: doc.body,
    controlMode: { read: () => 'pointer', subscribe: () => () => {} },
    port: port as unknown as MessagePort,
  }, { get: async () => null, set: async () => {} });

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
        for (let i = 0; i < MOTION.diveFrameCount; i++) emitFrame();
      }, 10);
    },
  };
}

it('refreshes and reuses the same board on back, launches the selected offer and replaces the board after rescue', async () => {
  const v = await mount();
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
  await v.visible('cockpit');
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
  v.click('base');
  await v.settled();
  await v.visible('hub');
  expect(v.session.board).not.toEqual(board);
  expect(v.session.selectedOfferId).toBeNull();
  expect(v.session.company.refreshTickets).toBe(2);
});

it.each(['funds', 'scene'] as const)('recovers the board with feedback on a %s failure', async reason => {
  const v = await mount();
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
  await v.visible('contracts');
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
  session.company.sold = 25000;
  const port = new (class extends EventTarget {
    start() {}
    postMessage(message: { action: string; offerId?: string }) {
      queueMicrotask(() => {
        if (message.action === 'start') { /* noop */ }
        else if (message.action === 'select-offer') selectOffer(session, message.offerId!);
        port.dispatchEvent(new MessageEvent('message', { data: {
          ...publicSession(session), channel: 'salvage/state', saveLoaded: true, save: toSave(session, true),
          newGameSequence: 0, coach: 'look', alert: null, sceneMode: 'none', sceneReady: false, sceneFailed: false, position: [0, 0, 0],
        } }));
      });
    }
  })();

  ui = await createGuideUi({ guid: 'spatial-route', html, css: '' }, {
    uiRoot: doc.body,
    controlMode: { read: () => 'pointer', subscribe: () => () => {} },
    port: port as unknown as MessagePort,
  }, { get: async () => null, set: async () => {} });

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
    newGameSequence: 0, coach: 'look', alert: null, sceneMode: 'none', sceneReady: false, sceneFailed: false, position: [0, 0, 0],
  } }));
  shadow.querySelector<HTMLElement>('[data-ui-action="open-contracts"]')!.click();
  await vi.waitFor(() => expect(slot('contracts').hidden).toBe(false), { interval: 5 });
  const reopenedCards = [...shadow.querySelectorAll<HTMLButtonElement>('.contract-card')];
  expect(reopenedCards[2].getAttribute('aria-current')).toBe('true');

  view.HTMLElement.prototype.animate = origAnimate;
});

it('runs equipment actions and filtered warehouse sales, then shows the carried item in dive prep', async () => {
  const v = await mount();
  const company = v.session.company;
  company.equipment.durability = { suit: 20, helmet: 24, oxygen: 20 };
  warehouseEquipmentLoot(company, 12, [
    { id: 'silver', antique: false, face: 5000, value: 5000 },
    { id: 'valve', antique: false, face: 2500, value: 2500 },
    { id: 'watch', antique: false, face: 1500, value: 1500 },
  ]);
  v.update();
  v.click('open-equipment');
  await v.visible('equipment');
  expect(v.canvas.style.visibility).toBe('hidden');
  expect(v.queryAll('.equipment-gear-row')).toHaveLength(4);
  expect(v.queryAll('.equipment-gear-row [role="meter"]')).toHaveLength(3);
  expect(v.query('.equipment-gear-row').dataset.popLayered).toBe('true');
  const cash = company.money;
  v.query('.equipment-upgrade').click();
  await vi.waitFor(() => expect(company.money).toBe(cash - 5000));
  expect(v.query('.equipment-detail-level').textContent).toContain('Lv.2');
  v.query('.equipment-repair-all').click();
  await vi.waitFor(() => expect(company.equipment.durability.suit).toBe(25));
  v.query('.equipment-auto-repair').click();
  await vi.waitFor(() => expect(v.query('.equipment-auto-repair').getAttribute('aria-checked')).toBe('true'));

  v.query('[data-equipment-tab="shop"]').click();
  expect(v.queryAll('.equipment-product')).toHaveLength(20);
  v.query('[data-product-id="repair"]').click();
  v.query('[data-product-id="shockMine"]').click();
  expect(v.query('.equipment-buy').textContent).toContain('¥ 1,600');
  v.query('.equipment-buy').click();
  await vi.waitFor(() => expect(company.kits).toBe(1));
  expect(company.equipment.owned.shockMine).toBe(1);

  v.query('[data-equipment-tab="bag"]').click();
  v.query('[data-stock-key="fixed:crowbar"]').click();
  expect(v.query<HTMLButtonElement>('.equipment-sell').disabled).toBe(true);
  v.query('[data-bag-category="tools"]').click();
  expect(v.queryAll('[data-stock-key^="loot:"]')).toHaveLength(0);
  v.query('[data-stock-key="product:repair"]').click();
  v.query('.equipment-carry').click();
  await vi.waitFor(() => expect(company.equipment.carried).toContain('product:repair'));
  v.query('[data-bag-category="loot"]').click();
  expect(v.query('[data-stock-key="product:repair"]')).toBeNull();

  v.query('.equipment-filter').click();
  await vi.waitFor(() => expect(v.query('.modal-stack-entry').dataset.modalPhase).toBe('open'));
  v.query('[data-filter-kind="quality"][data-filter-value="blue"]').click();
  v.key('Escape');
  await vi.waitFor(() => expect(v.query('.modal-stack-entry')).toBeNull());
  expect(v.slot('equipment').hidden).toBe(false);
  v.query('.equipment-sale').click();
  await vi.waitFor(() => expect(v.query('.modal-stack-entry').dataset.modalPhase).toBe('open'));
  expect(v.query('.pop-confirm-message').textContent).toContain('1 件');
  expect(v.query('.pop-confirm-message').textContent).toContain('¥ 5,000');
  expect(v.query('.pop-modal-cancel-btn').textContent).toContain('取消');
  expect(v.query('.pop-modal-pin-close')).toBeNull();
  const beforeSale = company.money;
  v.click('equipment-sale-confirm');
  await vi.waitFor(() => expect(company.money).toBe(beforeSale + 5000));
  await vi.waitFor(() => expect(v.query('.modal-stack-entry')).toBeNull());
  expect(company.equipment.loot.map(item => item.id)).toEqual(['valve', 'watch']);
  v.query('[data-stock-key="loot:12:1"]').click();
  v.query('.equipment-sell').click();
  await vi.waitFor(() => expect(company.money).toBe(beforeSale + 7500));

  v.key('Escape');
  await v.visible('hub');
  v.click('open-contracts');
  await v.visible('contracts');
  v.query('.contract-card').click();
  v.click('contract-select');
  await v.visible('prep');
  expect(v.query('.prep-panel--tools [title="便携修复器"]')).toBeTruthy();
  expect(v.query('.prep-panel--gear [title*="潜水服 Lv.2"]')).toBeTruthy();
});
