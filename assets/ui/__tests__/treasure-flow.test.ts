import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { afterEach, expect, it, vi } from 'vitest';
import { publicSession } from '../../../src/logic/projection.ts';
import { toSave } from '../../../src/logic/save.ts';
import { applyTreasureCommand, createSession } from '../../../src/logic/session.ts';
import { createGuideUi } from '../guide-controller.ts';
import { STAGE } from '../tokens.ts';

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
  Object.defineProperty(doc.body, 'getBoundingClientRect', { value: () => STAGE });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('HTMLButtonElement', view.HTMLButtonElement);
  vi.stubGlobal('CSS', { escape: (value: string) => value });

  const session = createSession(11);
  const actions: Record<string, unknown>[] = [];
  let coach = 'welcome';
  const send = () => port.dispatchEvent(new MessageEvent('message', { data: {
    ...publicSession(session), channel: 'salvage/state', saveLoaded: true, save: toSave(session, true),
    newGameSequence: 0, coach, alert: null, sceneMode: 'none',
    sceneReady: false, sceneFailed: false, position: [0, 0, 0],
  } }));
  class UiPort extends EventTarget {
    start() {}
    postMessage(message: Record<string, unknown>) {
      actions.push(message);
      queueMicrotask(() => {
        if (message.action === 'start') coach = 'look';
        applyTreasureCommand(session, message);
        send();
      });
    }
  }
  const port = new UiPort();
  ui = await createGuideUi({ guid: 'treasure-flow', html, css: '' }, {
    uiRoot: doc.body,
    controlMode: { read: () => 'pointer', subscribe: () => () => {} },
    port: port as unknown as MessagePort,
  }, { get: async () => null, set: async () => {} });
  const shadow = ui.host.shadowRoot!;
  const slot = (name: string) => shadow.querySelector<HTMLElement>('[data-slot="' + name + '"]')!;
  const click = (action: string) => {
    const button = [...shadow.querySelectorAll<HTMLElement>('[data-ui-action="' + action + '"]')]
      .find(node => !node.closest('[hidden]'));
    expect(button, action).toBeDefined();
    button!.click();
  };
  const esc = () => {
    for (const type of ['keydown', 'keyup']) {
      doc.dispatchEvent(Object.assign(new view.Event(type, { cancelable: true }), { code: 'Escape' }));
    }
  };
  const wait = (fn: () => void) => vi.waitFor(fn, { timeout: 3000, interval: 10 });
  const rewards = () => [...slot('treasure').querySelectorAll('[data-treasure-reward]')];
  const modal = () => shadow.querySelector<HTMLElement>('[role="dialog"]:not([hidden])');
  await wait(() => expect(slot('loading-screen').hidden).toBe(true));
  click('menu-enter');
  await wait(() => {
    expect(slot('hub').hidden).toBe(false);
    expect(slot('loading-screen').hidden).toBe(true);
  });

  return { session, slot, click, esc, wait, rewards, modal, send, actions, canvas: doc.querySelector('canvas')! };
}

it('routes through the treasure machine, explains the rules and blocks underfunded draws', async () => {
  const v = await mount();
  v.click('open-treasure');
  await v.wait(() => expect(v.slot('treasure').hidden).toBe(false));
  expect(v.slot('hub').hidden).toBe(true);
  expect(v.canvas.style.visibility).toBe('hidden');
  v.click('treasure-info');
  const info = v.modal()!.textContent!;
  for (const label of ['开启条件', '单次消耗', '保底机制', '白色品质', '蓝及以上']) {
    expect(info).toContain(label);
  }
  expect(info).not.toMatch(/\d\s*[%％]/);
  v.esc();
  await v.wait(() => expect(v.modal()).toBeNull());

  const money = v.session.company.money;
  v.click('treasure-draw-single');
  expect(v.modal()!.textContent).toContain('300,000');
  v.esc();
  await v.wait(() => expect(v.modal()).toBeNull());
  v.click('treasure-draw-ten');
  expect(v.modal()!.textContent).toContain('800,000');
  expect(v.actions.filter(action => action.action === 'treasure-draw')).toHaveLength(0);
  expect(v.session.company.money).toBe(money);
  v.esc();
  await v.wait(() => expect(v.modal()).toBeNull());
  v.esc();
  await v.wait(() => expect(v.slot('hub').hidden).toBe(false));
  expect(v.slot('treasure').hidden).toBe(true);
});

it('settles one and ten draws, locks repeat clicks and does not replay a batch after returning', async () => {
  const v = await mount();
  v.session.company.money = 2_000_000;
  v.send();
  v.click('open-treasure');
  await v.wait(() => expect(v.slot('treasure').hidden).toBe(false));
  v.click('treasure-draw-single');
  v.click('treasure-draw-single');
  await v.wait(() => expect(v.rewards()).toHaveLength(1));
  expect(v.actions.filter(action => action.action === 'treasure-draw').map(action => action.count)).toEqual([1]);
  v.click('treasure-continue');
  await v.wait(() => expect(v.rewards()).toHaveLength(0));

  v.click('treasure-draw-ten');
  await v.wait(() => expect(v.rewards()).toHaveLength(10));
  expect(v.session.company.profile.stats.treasureSpent).toBe(550_000);
  v.esc();
  await v.wait(() => expect(v.rewards()).toHaveLength(0));
  v.esc();
  await v.wait(() => expect(v.slot('hub').hidden).toBe(false));
  v.click('open-treasure');
  await v.wait(() => expect(v.slot('treasure').hidden).toBe(false));
  expect(v.rewards()).toHaveLength(0);
});
