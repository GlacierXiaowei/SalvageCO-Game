import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { afterEach, expect, it, vi } from 'vitest';
import { warehouseEquipmentLoot } from '../../../src/logic/equipment-bay.ts';
import { publicSession } from '../../../src/logic/projection.ts';
import {
  abortDive, applyEquipmentCommand, applyPotentialCommand, cancelFailedLaunch, createSession, launch, refreshBoard, returnToBase, selectOffer,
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
  const actions: Array<{ action: string; id?: string; offerId?: string }> = [];
  let sceneReady = false;
  let sceneFailed = false;
  let alert: string | null = null;
  let startSequence = 0;
  const send = () => port.dispatchEvent(new MessageEvent('message', { data: {
    ...publicSession(session), channel: 'salvage/state', saveLoaded: true, save: toSave(session, true),
    newGameSequence: 0, startSequence, alert,
    sceneMode: session.screen === 'base' && startSequence ? 'lobby' : session.screen === 'dive' && !sceneFailed ? 'dive' : 'none',
    sceneCamera: 'ready', sceneReady: session.screen === 'base' ? startSequence > 0 : sceneReady, sceneFailed, position: [0, 0, 0],
    lobbyStationIndex: 0, lobbyStationSeq: startSequence,
  } }));
  class UiPort extends EventTarget {
    start() {}
    postMessage(message: { action: string; id?: string; offerId?: string }) {
      actions.push(message);
      if (message.action === 'audio-play') return;
      queueMicrotask(() => {
        switch (message.action) {
          case 'start': startSequence++; break;
          case 'potential-upgrade':
          case 'potential-equip': applyPotentialCommand(session, message); break;
          case 'refresh-board': refreshBoard(session); break;
          case 'select-offer': alert = selectOffer(session, message.offerId!) ? null : 'cannotAfford'; break;
          case 'launch': alert = launch(session, message.offerId) ? null : 'cannotAfford'; break;
          case 'cancel-launch': cancelFailedLaunch(session); sceneFailed = false; break;
          case 'abort': abortDive(session); break;
          case 'base': returnToBase(session); break;
          default: if (message.action.startsWith('equipment-')) applyEquipmentCommand(session, message);
        }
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
  ui = await createGuideUi({ guid: 'potential-flow', html, css: '' }, {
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

it('opens from the hub, keeps the three locked slots inert and steps back through focus', async () => {
  const v = await mount();
  const played = () => v.actions.filter(a => a.action === 'audio-play').map(a => a.id);
  v.click('open-potential');
  await v.visible('potential');
  expect(played()).toEqual(['ui-confirm', 'force-field-004']);
  expect(v.canvas.style.visibility).toBe('visible');
  expect(v.query('.potential-cash .pop-cash-value').textContent).toBe('' + v.session.company.money.toLocaleString('en-US'));
  expect(v.queryAll('.potential-node--locked')).toHaveLength(3);
  for (const node of v.queryAll<HTMLButtonElement>('.potential-node--locked')) {
    expect(node.disabled).toBe(true);
    expect(node.textContent).toMatch(/暂未开放.*LOCK/);
    expect(node.textContent).not.toMatch(/Lv\.\d.*解锁/i);
  }
  v.click('potential-info');
  const infoText = v.query('[data-modal-kind="potential-info"]').textContent!;
  expect(infoText).toContain('主动技能每次仅可携带 1 个');
  expect(infoText).toContain('首次升级核心潜能仅需 10,000 且不限保留信用点');
  expect(played()).toEqual(['ui-confirm', 'force-field-004', 'modal-pin-land']);
  v.key('Escape');
  await vi.waitFor(() => expect(v.query('[data-modal-kind="potential-info"]')).toBeNull(), { interval: 5 });
  expect(played()).toEqual(['ui-confirm', 'force-field-004', 'modal-pin-land', 'ui-modal-close']);
  v.click('potential-focus');
  expect(v.query('.potential-page').dataset.focused).toBe('true');
  expect(played()).toEqual(['ui-confirm', 'force-field-004', 'modal-pin-land', 'ui-modal-close', 'force-field-004']);
  v.key('Escape');
  expect(v.query('.potential-page').dataset.focused).toBe('false');
  expect(played()).toEqual(['ui-confirm', 'force-field-004', 'modal-pin-land', 'ui-modal-close', 'force-field-004', 'force-field-003']);
  v.key('Escape');
  await v.visible('hub');
  expect(played()).toEqual(['ui-confirm', 'force-field-004', 'modal-pin-land', 'ui-modal-close', 'force-field-004', 'force-field-003', 'force-field-003']);
});

it('switches detailed tabs, applies purchases, reports both failure reasons and returns to prep', async () => {
  const v = await mount();
  const played = () => v.actions.filter(a => a.action === 'audio-play').map(a => a.id);
  const moneyAfterUnlock = 549_999;
  v.session.company.money = moneyAfterUnlock + 10_000;
  v.update();
  v.click('open-contracts');
  await v.visible('contracts');
  v.click('contract-select');
  await v.visible('prep');
  expect(v.query('.pop-potential-entry').textContent).toContain('未装备潜能');
  v.click('prep-open-potential');
  await v.visible('potential');
  expect(played()).toEqual(['ui-confirm', 'ui-contract-stamp', 'force-field-004']);
  v.click('potential-focus');
  expect(played()).toEqual(['ui-confirm', 'ui-contract-stamp', 'force-field-004', 'force-field-004']);
  expect(v.query('.potential-effect:not(.potential-effect--next) .potential-effect-copy').textContent)
    .toBe('未激活（默认基础游泳速度）');
  expect(v.query('.potential-effect--next .potential-effect-copy').textContent).toContain('体力消耗 -17%');
  v.click('potential-details');
  const details = () => v.query('[data-modal-kind="potential-details"]');
  const waitOpen = (kind: string) => vi.waitFor(() => {
    expect(v.query('[data-modal-phase="open"] [data-modal-kind="' + kind + '"]')).toBeTruthy();
  }, { interval: 5 });
  const waitClosed = (kind: string) => vi.waitFor(() => {
    expect(v.query('[data-modal-kind="' + kind + '"]')).toBeNull();
  }, { interval: 5 });
  await waitOpen('potential-details');
  expect(played()).toEqual(['ui-confirm', 'ui-contract-stamp', 'force-field-004', 'force-field-004', 'modal-pin-land']);
  // Re-clicking active tab stays silent; switching tabs plays book-flip-2 once per switch.
  expect(details().querySelector('[data-potential-tab="levels"]:not([hidden])')?.textContent).toContain('31,250,000');
  expect(v.queryAll('.potential-level-copy').map(row => row.textContent!.match(/体力(?:消耗|恢复时间) -\d+%/g))).toEqual([
    ['体力消耗 -17%'],
    ['体力消耗 -29%', '体力恢复时间 -10%'],
    ['体力消耗 -38%', '体力恢复时间 -20%'],
    ['体力消耗 -44%', '体力恢复时间 -30%'],
    ['体力消耗 -50%', '体力恢复时间 -40%'],
  ]);
  v.query<HTMLButtonElement>('[data-potential-tab="levels"] [data-ui-action="potential-tab-levels"]').click();
  expect(played()).toEqual(['ui-confirm', 'ui-contract-stamp', 'force-field-004', 'force-field-004', 'modal-pin-land']);
  v.click('potential-tab-skill');
  const skillCopy = details().querySelector('[data-potential-tab="skill"]:not([hidden])')?.textContent;
  expect(skillCopy).toContain('初始等级冷却 30 秒），最多充能3次，开局默认充能两层');
  expect(skillCopy).toContain('按E向准星方向冲刺4.5米，持续0.28秒，可直接穿过怪物。释放期间免疫一切伤害，对路径上所有敌人各造成1次固定25点伤害');
  expect(played()).toEqual(['ui-confirm', 'ui-contract-stamp', 'force-field-004', 'force-field-004', 'modal-pin-land', 'book-flip-2']);
  v.query<HTMLButtonElement>('[data-potential-tab="skill"] [data-ui-action="potential-tab-levels"]').click();
  expect(details().querySelector('[data-potential-tab="levels"]:not([hidden])')).toBeTruthy();
  expect(played()).toEqual(['ui-confirm', 'ui-contract-stamp', 'force-field-004', 'force-field-004', 'modal-pin-land', 'book-flip-2', 'book-flip-2']);
  details().querySelector<HTMLButtonElement>('.pop-close-btn')!.click();
  await waitClosed('potential-details');
  expect(v.query('.potential-page').dataset.focused).toBe('true');
  expect(played()).toEqual(['ui-confirm', 'ui-contract-stamp', 'force-field-004', 'force-field-004', 'modal-pin-land', 'book-flip-2', 'book-flip-2', 'ui-modal-close']);
  v.click('potential-upgrade');
  await vi.waitFor(() => expect(v.session.company.potential.swimmerLevel).toBe(1), { interval: 5 });
  expect(v.query('.potential-effect--next .potential-effect-copy').textContent).toContain('体力消耗 -29%（体力恢复时间 -10%）');
  expect(v.session.company.money).toBe(moneyAfterUnlock);
  expect(played().at(-1)).toBe('ui-upgrade-done');
  v.click('potential-upgrade');
  const feedback = v.query('[data-modal-kind="potential-feedback"]');
  expect(feedback.textContent).toContain('资金不足');
  expect(feedback.textContent).toContain('升级扣费后，持有信用点须 ≥ 300,000 信用点');
  expect(v.query('[data-modal-kind="potential-feedback"] .pop-close-btn')).toBeNull();
  expect(v.session.company.money).toBe(moneyAfterUnlock);
  expect(played().at(-1)).toBe('ui-deny');
  v.key('Escape');
  await waitClosed('potential-feedback');
  v.session.company.money = 200_000;
  v.update();
  v.click('potential-upgrade');
  expect(v.query('[data-modal-kind="potential-feedback"]').textContent).toContain('信用点不足');
  expect(played().at(-1)).toBe('ui-deny');
  v.key('Escape');
  await waitClosed('potential-feedback');
  v.click('potential-equip');
  await vi.waitFor(() => expect(v.session.company.potential.equippedActive).toBe('surge'), { interval: 5 });
  const basePlayed = [
    'ui-confirm', 'ui-contract-stamp', 'force-field-004', 'force-field-004', 'modal-pin-land',
    'book-flip-2', 'book-flip-2', 'ui-modal-close', 'ui-upgrade-done', 'ui-deny', 'ui-modal-close', 'ui-deny', 'ui-modal-close',
  ];
  v.click('potential-focus');
  expect(v.query('.potential-page').dataset.focused).toBe('false');
  expect(played()).toEqual([...basePlayed, 'force-field-003']);
  v.click('potential-focus');
  expect(played()).toEqual([...basePlayed, 'force-field-003', 'force-field-004']);
  v.slot('potential').querySelector<HTMLButtonElement>('[data-ui-action="contract-back"]')!.click();
  expect(v.query('.potential-page').dataset.focused).toBe('false');
  expect(played()).toEqual([...basePlayed, 'force-field-003', 'force-field-004', 'force-field-003']);
  v.slot('potential').querySelector<HTMLButtonElement>('[data-ui-action="contract-back"]')!.click();
  await v.visible('prep');
  expect(played()).toEqual([...basePlayed, 'force-field-003', 'force-field-004', 'force-field-003', 'force-field-003']);
  expect(v.query('.pop-potential-entry').textContent).toContain('突飞猛进');
  expect(v.query('.pop-potential-bolt')).toBeTruthy();
});

it('displays first-upgrade 10,000 price at Lv.3 when discount is unused and restores full price after upgrade', async () => {
  const v = await mount();
  v.session.company.potential = { swimmerLevel: 3, equippedActive: 'surge', firstUpgradeDiscountUsed: false };
  v.session.company.money = 550_000;
  v.update();
  v.click('open-potential');
  await v.visible('potential');
  v.click('potential-focus');
  expect(v.query('.potential-upgrade-cost').textContent).toBe('10,000');
  v.click('potential-upgrade');
  await vi.waitFor(() => expect(v.session.company.potential.swimmerLevel).toBe(4), { interval: 5 });
  expect(v.session.company.money).toBe(540_000);
  expect(v.query('.potential-upgrade-cost').textContent).toBe('31,250,000');
});
