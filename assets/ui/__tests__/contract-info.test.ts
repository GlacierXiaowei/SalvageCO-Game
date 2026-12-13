import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { afterEach, expect, it, vi } from 'vitest';
import { CONTRACT_ORDER } from '../../../src/data/config.ts';
import { TUTORIAL_COPY as copy } from '../../../src/data/tutorial-copy.ts';
import { generateContractBoard } from '../../../src/logic/contract-board.ts';
import { publicSession } from '../../../src/logic/projection.ts';
import { toSave, type SaveData } from '../../../src/logic/save.ts';
import { applyEquipmentCommand, completeTutorial, createNewGame, createSession, markContractGuideSeen, type Session } from '../../../src/logic/session.ts';
import { createUiFactoryContext } from '../components.ts';
import { createGuideUi } from '../guide-controller.ts';
import { renderPotentialInfo } from '../potential-modals.ts';
import { COLORS, MOTION, STAGE } from '../tokens.ts';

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

async function mountBoardUi(options: { session?: Session; initialSave?: SaveData | Record<string, unknown> | null } = {}) {
  const view = parseHTML('<html><body><div id="app-shell"><canvas id="app"></canvas></div></body></html>');
  const doc = view.document;
  Object.defineProperty(doc, 'defaultView', {
    value: Object.assign(new EventTarget(), {
      location: { search: '' }, performance, matchMedia: () => ({ matches: true }),
      getComputedStyle: (node: HTMLElement) => node.style,
      requestAnimationFrame: (fn: FrameRequestCallback) => setTimeout(() => fn(performance.now()), 1),
      cancelAnimationFrame: clearTimeout,
      setTimeout, clearTimeout,
    }),
  });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('HTMLButtonElement', view.HTMLButtonElement);
  vi.stubGlobal('CSS', { escape: (s: string) => s });
  Object.defineProperty(doc.body, 'getBoundingClientRect', { value: () => STAGE });

  const session = options.session ?? createSession(11);
  const actions: Array<{ action: string; offerId?: string }> = [];
  const savedSnapshots: SaveData[] = [];
  let startSequence = 0;
  let lobbyStationSeq = 0;
  const send = () => port.dispatchEvent(new MessageEvent('message', {
    data: {
      ...publicSession(session),
      channel: 'salvage/state',
      saveLoaded: true,
      save: toSave(session),
      newGameSequence: 0,
      startSequence,
      alert: null,
      sceneMode: session.screen === 'base' && startSequence ? 'lobby' : 'none',
      sceneCamera: 'ready',
      sceneReady: session.screen === 'base' && startSequence > 0,
      sceneFailed: false,
      position: [0, 0, 0],
      yaw: 0,
      pitch: 0,
      lobbyStationIndex: 0,
      lobbyStationSeq,
    },
  }));
  class UiPort extends EventTarget {
    start() {}
    postMessage(message: { action: string }) {
      actions.push(message);
      queueMicrotask(() => {
        if (message.action === 'start') { startSequence++; lobbyStationSeq++; }
        else if (message.action === 'contract-guide-seen') markContractGuideSeen(session);
        else if (message.action.startsWith('equipment-')) applyEquipmentCommand(session, message);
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
  const initialSave = options.initialSave !== undefined ? options.initialSave : toSave(session);
  ui = await createGuideUi({ guid: 'contract-info-test', html, css: '' }, {
    uiRoot: doc.body,
    controlMode: { read: () => 'pointer', subscribe: () => () => {} },
    port: port as unknown as MessagePort,
  }, {
    get: async () => initialSave,
    set: async value => { savedSnapshots.push(value as SaveData); },
  });

  const shadow = ui.host.shadowRoot!;
  const query = <T extends HTMLElement = HTMLElement>(selector: string) => shadow.querySelector<T>(selector)!;
  const slot = (name: string) => query(`[data-slot="${name}"]`);
  const click = (action: string) => query(`[data-ui-action="${action}"]`).click();
  const key = (code: string) => {
    for (const type of ['keydown', 'keyup']) {
      doc.dispatchEvent(Object.assign(new view.Event(type, { cancelable: true }), { code }));
    }
  };
  await vi.waitFor(() => expect(slot('loading-screen').hidden).toBe(true), { interval: 5 });
  click('menu-enter');
  await vi.waitFor(() => expect(slot('hub').hidden).toBe(false), { interval: 5 });
  await vi.waitFor(() => expect(slot('loading-screen').hidden).toBe(true), { interval: 5 });
  return { session, actions, savedSnapshots, slot, query, click, key, send };
}

it('syncs contract board layer metadata for C/B and A-SSS tiers', () => {
  for (const tier of CONTRACT_ORDER) {
    const board = generateContractBoard(20261112, tier);
    const offer = board.find(candidate => candidate.tier === tier)!;
    expect(offer).toBeDefined();
    expect(offer.layers).toEqual(
      tier === 'C' || tier === 'B'
        ? ['L0', 'L+1', 'L+2']
        : ['L0', 'B1', 'B2', 'L+1', 'L+2'],
    );
  }
});

it('auto-opens once on first autonomous entry, renders verbatim copy with yellow shadow, persists seen state, and reopens manually', async () => {
  const skipped = createNewGame(11, 'normal', true);
  const v = await mountBoardUi({ session: skipped });

  v.click('open-contracts');
  await vi.waitFor(() => expect(v.slot('contracts').hidden).toBe(false), { interval: 5 });
  await vi.waitFor(() => expect(v.query('[data-modal-kind="contract-info"]')).not.toBeNull(), { interval: 5 });

  expect(v.query('.contract-info').textContent).toBe('合同说明');
  const modal = v.query('[data-modal-kind="contract-info"]');
  expect(modal.querySelector('.pop-panel-title')!.textContent).toBe('合同等级说明');
  const tags = [...modal.querySelectorAll('.potential-modal-tag')].map(el => el.textContent);
  expect(tags).toEqual(['探索范围', '水下威胁', '打捞收益', '入场费用']);
  const copies = [...modal.querySelectorAll('.potential-rule-copy')].map(el => el.textContent);
  expect(copies).toEqual([
    'B、C 级合同仅开放甲板及上层建筑；A 级及以上合同开放沉船的所有区域',
    '高等级合同将出现更危险的生物；随着探险的深入，生物也会不断刷新',
    '高等级合同更容易发现珍贵宝箱\nA 级合同及以上有概率刷新宝藏房，S 级合同及以上有概率刷新保险箱，均需使用撬棍开启',
    '合同费用将在出发时一次性扣除且不予退回',
  ]);
  expect(modal.textContent).not.toContain('红门');
  expect(modal.textContent).not.toContain('似乎需要使用撬棍');

  const confirm = modal.querySelector<HTMLButtonElement>('.treasure-info-confirm')!;
  expect(confirm.querySelector('.pop-btn-label')!.textContent).toBe('确认');
  expect(confirm.classList.contains('pop-shadow--yellow')).toBe(true);

  const selectedBefore = v.query('.contract-card[aria-current="true"]').dataset.offerId;
  await vi.waitFor(() => expect(v.query('[data-modal-phase="open"] [data-modal-kind="contract-info"]')).not.toBeNull(), { interval: 5 });
  confirm.click();
  await vi.waitFor(() => expect(v.query('[data-modal-kind="contract-info"]')).toBeNull(), { interval: 5 });

  expect(v.actions.some(a => a.action === 'contract-guide-seen')).toBe(true);
  expect(v.actions.some(a => a.action === 'select-offer' || a.action === 'refresh-board')).toBe(false);
  expect(v.query('.contract-card[aria-current="true"]').dataset.offerId).toBe(selectedBefore);
  await vi.waitFor(() => expect(v.session.contractGuideSeen).toBe(true), { interval: 5 });
  await vi.waitFor(() => expect(v.savedSnapshots.at(-1)?.contractGuideSeen).toBe(true), { interval: 5 });

  // Returning to hub and re-entering contracts does not auto-open again, while manual button still works.
  v.click('contract-back');
  await vi.waitFor(() => expect(v.slot('hub').hidden).toBe(false), { interval: 5 });
  v.click('open-contracts');
  await vi.waitFor(() => expect(v.slot('contracts').hidden).toBe(false), { interval: 5 });
  expect(v.query('[data-modal-kind="contract-info"]')).toBeNull();

  v.click('contract-info');
  await vi.waitFor(() => expect(v.query('[data-modal-phase="open"] [data-modal-kind="contract-info"]')).not.toBeNull(), { interval: 5 });
  v.click('close-modal');
  await vi.waitFor(() => expect(v.query('[data-modal-kind="contract-info"]')).toBeNull(), { interval: 5 });
});

it('marks contractGuideSeen and persists when closed via Escape or close button, and handles legacy saves missing the field', async () => {
  const session = createSession(11);
  const { contractGuideSeen: _dropped, ...legacySave } = toSave(session, true);
  const v = await mountBoardUi({ session, initialSave: legacySave });

  v.click('open-contracts');
  await vi.waitFor(() => expect(v.query('[data-modal-phase="open"] [data-modal-kind="contract-info"]')).not.toBeNull(), { interval: 5 });

  v.key('Escape');
  await vi.waitFor(() => expect(v.query('[data-modal-kind="contract-info"]')).toBeNull(), { interval: 5 });
  await vi.waitFor(() => expect(v.session.contractGuideSeen).toBe(true), { interval: 5 });
  await vi.waitFor(() => expect(v.savedSnapshots.at(-1)?.contractGuideSeen).toBe(true), { interval: 5 });

  v.click('contract-back');
  await vi.waitFor(() => expect(v.slot('hub').hidden).toBe(false), { interval: 5 });
  v.click('open-contracts');
  await vi.waitFor(() => expect(v.slot('contracts').hidden).toBe(false), { interval: 5 });
  expect(v.query('[data-modal-kind="contract-info"]')).toBeNull();
});

it('does not auto-open or mark seen during tutorial, then auto-opens once after tutorial completes', async () => {
  const guided = createNewGame(11, 'normal', false);
  const v = await mountBoardUi({ session: guided });
  const waitStep = (text: string) => vi.waitFor(() => expect(v.query('.tutorial-live')?.textContent).toBe(text), { interval: 10 });

  await waitStep(copy.intro1);
  for (const text of [copy.intro2, copy.intro3, copy.equipment]) {
    v.key('Space');
    await waitStep(text);
  }
  v.click('open-equipment');
  await waitStep(copy.repair);
  v.query('.equipment-repair-all').click();
  await waitStep(copy.autoRepair);
  v.key('Space');
  v.query('[data-equipment-tab="shop"]').click();
  await waitStep(copy.select);
  for (const id of ['crowbar', 'lance', 'harpoon', 'repair', 'goggles']) {
    v.query('[data-product-id="' + id + '"]').click();
    await Promise.resolve();
  }
  await waitStep(copy.buy);
  v.query('.equipment-buy').click();
  await waitStep(copy.back);
  v.click('equipment-back');
  await waitStep(copy.contractIntro);
  v.key('Space');

  v.click('open-contracts');
  await waitStep(copy.sign);
  expect(v.slot('contracts').hidden).toBe(false);
  expect(v.query('[data-modal-kind="contract-info"]')).toBeNull();
  expect(v.session.contractGuideSeen).toBe(false);
  expect(v.actions.some(a => a.action === 'contract-guide-seen')).toBe(false);

  completeTutorial(guided);
  v.send();
  await vi.waitFor(() => expect(v.query('[data-modal-phase="open"] [data-modal-kind="contract-info"]')).not.toBeNull(), { interval: 5 });
  v.query('[data-modal-kind="contract-info"] .pop-close-btn')!.click();
  await vi.waitFor(() => expect(v.query('[data-modal-kind="contract-info"]')).toBeNull(), { interval: 5 });
  await vi.waitFor(() => expect(v.session.contractGuideSeen).toBe(true), { interval: 5 });
});

it('gives potential info confirm button a yellow shadow matching treasure info', () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  const view = parseHTML('<html><body></body></html>');
  const ctx = createUiFactoryContext(view.document, ref => ref);
  const modal = renderPotentialInfo(ctx);
  const confirm = modal.querySelector<HTMLButtonElement>('.treasure-info-confirm')!;
  expect(confirm.classList.contains('pop-shadow--yellow')).toBe(true);
});
