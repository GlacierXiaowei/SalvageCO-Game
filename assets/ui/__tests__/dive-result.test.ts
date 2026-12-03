import { createRequire } from 'node:module';
import { afterEach, expect, it, vi } from 'vitest';
import { createSession, finishDive } from '../../../src/logic/session.ts';
import { publicSession } from '../../../src/logic/projection.ts';
import { plain } from '../../../src/logic/loot.ts';
import { createGuideView } from '../guide-view.ts';
import { createDiveResult } from '../dive-result.ts';
import { RESULT_MOTION } from '../tokens.ts';

const { parseHTML } = createRequire(import.meta.resolve('@forgeax/engine/ui'))('linkedom');
function mount(reduced = false) {
  const doc: Document = parseHTML('<html><body></body></html>').document;
  let now = 0, id = 0;
  const frames = new Map<number, FrameRequestCallback>();
  Object.defineProperty(doc, 'defaultView', { value: Object.assign(new EventTarget(), {
    matchMedia: () => ({ matches: reduced }), performance: { now: () => now },
    requestAnimationFrame(cb: FrameRequestCallback) { frames.set(++id, cb); return id; },
    cancelAnimationFrame(key: number) { frames.delete(key); },
  }) });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  const host = doc.createElement('div');
  doc.body.append(host);
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = '<main data-slot="stage"><section data-slot="result-card"></section></main>';
  const view = createGuideView({ host, signal: new AbortController().signal, dispose() {}, resourceUrl: (src: string) => ({ ok: true, value: src }) }, doc.body, () => false);
  const flow = createDiveResult(view);
  const root = view.slot('result-card');
  const text = (selector: string) => root.querySelector(selector)?.textContent;
  const frame = (ms: number = RESULT_MOTION.levelMs) => {
    now += ms;
    for (const [key, cb] of [...frames]) { frames.delete(key); cb(now); }
  };
  return { flow, root, text, frame, frames };
}

afterEach(() => vi.unstubAllGlobals());

it('shows appraised loot in two rows, then fills every crossed level and settles on real merit', () => {
  const s = createSession(1);
  s.screen = 'dive';
  s.company.profile.merit = 5000;
  s.dive.phase = 'success';
  s.dive.bag.items = [{ id: 'compass', antique: true, appraisal: 2 }, ...Array.from({ length: 7 }, () => plain('valve'))];
  s.dive.safetyBox = { item: plain('watch') };
  finishDive(s);
  const r = publicSession(s).settlement!;
  expect([r.meritBefore, r.sales, r.meritAfter]).toEqual([5000, 94000, 99000]);
  const { flow, root, text, frame, frames } = mount();
  flow.enter(r);
  expect(text('.result-title')).toBe('撤离成功');
  expect([...root.querySelectorAll('.result-item-row')].map(row => row.childElementCount)).toEqual([5, 4]);
  expect(text('.result-item-name')).toBe('[古董] 航海罗盘');
  expect(text('.result-item-price')).toBe('¥ 75,000');
  flow.next();
  const caption = () => text('.profile-merit-number');
  const badge = () => text('.result-level');
  expect(caption()).toBe('5,000 / 25,000');
  frame(RESULT_MOTION.levelMs / 2);
  expect(caption()).toBe('15,000 / 25,000');
  frame(RESULT_MOTION.levelMs / 2);
  expect(root.querySelector('.profile-merit-fill')?.getAttribute('style')).toContain('100%');
  frame(16);
  expect(badge()).toBe('LV02');
  expect(root.querySelector('.profile-merit-fill')?.getAttribute('style')).toContain('width:0%');
  frame(); frame(16); frame();
  expect([badge(), text('.result-rank-name'), caption()]).toEqual(['LV03', '正式打捞员', '99,000 / 180,000']);
  expect(text('.result-rank-path')).toBe('LV01  →  LV03');
  expect(frames.size).toBe(0);
  flow.leave(); flow.enter(r); flow.next(); flow.leave();
  expect(frames.size).toBe(0);
  flow.enter(r);
  expect(root.querySelector('[data-ui-action="result-next"]')).not.toBeNull();
});

it.each(['oxygen', 'breach'] as const)('settles %s with only the actual recovered items', failure => {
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
  const { flow, root, text, frames } = mount(true);
  flow.enter(publicSession(s).settlement!);
  expect(text('.result-title')).toBe(failure === 'breach' ? '装备密封破损' : '氧气耗尽');
  expect(text('.result-subtitle')).toBe('你呼叫了紧急救援');
  if (failure === 'breach') {
    expect(root.querySelectorAll('.pop-slot--result-rescue')).toHaveLength(1);
    expect([text('.result-item-name'), text('.result-item-price')]).toEqual(['船员旧怀表', '¥ 1,500']);
    expect(root.textContent).not.toContain('安全箱');
  } else expect(text('.result-empty')).toBe('未带出藏品');
  flow.next();
  expect([text('.result-rank-path'), text('.profile-merit-number')]).toEqual(failure === 'breach'
    ? ['LV09  →  LV10', 'MAX · 已满级'] : ['潜水等级 +0', '0 / 25,000']);
  expect(root.querySelector('[data-ui-action="base"]')).not.toBeNull();
  expect(frames.size).toBe(0);
});

