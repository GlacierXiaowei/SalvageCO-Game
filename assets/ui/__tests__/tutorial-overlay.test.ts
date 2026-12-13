import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createUiFactoryContext } from '../components.ts';
import type { GuideView } from '../guide-view.ts';
import { createShowcase } from '../showcase.ts';
import type { SlotName } from '../slots.ts';
import { STAGE } from '../tokens.ts';
import { TUTORIAL_CSS_VARS, TUTORIAL_POSITIONS, TUTORIAL_TOKENS } from '../tokens/tutorial.ts';
import { createTutorialOverlay } from '../tutorial-overlay.ts';

const { parseHTML } = createRequire(import.meta.resolve('@forgeax/engine/ui'))('linkedom') as {
  parseHTML(html: string): Window & typeof globalThis;
};

type ResizeCallback = (entries: Array<{ target: Element }>) => void;

function createDomEnv(reducedMotion = false) {
  const view = parseHTML('<html><body><div data-slot="stage"></div></body></html>');
  const doc = view.document;
  const animateCalls: Array<{ el: HTMLElement; frames: Keyframe[]; timing: KeyframeAnimationOptions; cancelled: boolean }> = [];

  view.HTMLElement.prototype.animate = function (frames: Keyframe[], timing: KeyframeAnimationOptions) {
    const record = { el: this, frames, timing, cancelled: false };
    animateCalls.push(record);
    return {
      finished: new Promise<void>(() => {}),
      cancel() { record.cancelled = true; },
    } as unknown as Animation;
  };

  const win = Object.assign(new EventTarget(), {
    matchMedia: () => ({ matches: reducedMotion }),
    getComputedStyle: (node: HTMLElement) => node.style,
  }) as unknown as Window & typeof globalThis;
  Object.defineProperty(doc, 'defaultView', { value: win });

  const resizeListeners: Array<{ cb: ResizeCallback; targets: Set<Element> }> = [];
  class FakeResizeObserver {
    private readonly entry: { cb: ResizeCallback; targets: Set<Element> };
    constructor(cb: ResizeCallback) {
      this.entry = { cb, targets: new Set() };
      resizeListeners.push(this.entry);
    }
    observe(target: Element) { this.entry.targets.add(target); }
    unobserve(target: Element) { this.entry.targets.delete(target); }
    disconnect() { this.entry.targets.clear(); }
  }
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  vi.stubGlobal('getComputedStyle', (node: HTMLElement) => node.style);

  const stage = doc.querySelector<HTMLElement>('[data-slot="stage"]')!;
  Object.defineProperty(stage, 'getBoundingClientRect', {
    configurable: true,
    value: () => ({ left: 0, top: 0, width: STAGE.width, height: STAGE.height, right: STAGE.width, bottom: STAGE.height }),
  });

  const uiCtx = createUiFactoryContext(doc, src => src);
  const triggerResize = (target: Element) => {
    for (const listener of resizeListeners) {
      if (listener.targets.has(target)) listener.cb([{ target }]);
    }
  };

  return { view, doc, win, stage, uiCtx, animateCalls, triggerResize };
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('tutorial tokens & CSS profile', () => {
  it('exports --fx- prefixed CSS variables matching TUTORIAL_TOKENS', async () => {
    for (const [key, value] of Object.entries(TUTORIAL_CSS_VARS)) {
      expect(key.startsWith('--fx-tutorial-')).toBe(true);
      expect(value.length).toBeGreaterThan(0);
    }
    expect(TUTORIAL_CSS_VARS['--fx-tutorial-width']).toBe('560px');
    expect(TUTORIAL_CSS_VARS['--fx-tutorial-min-height']).toBe('112px');
    expect(TUTORIAL_CSS_VARS['--fx-tutorial-font-size']).toBe('20px');
    expect(TUTORIAL_CSS_VARS['--fx-tutorial-hint-font-size']).toBe('14px');
    expect(TUTORIAL_CSS_VARS['--fx-tutorial-em-color']).toBe('#FFD348');
    expect(TUTORIAL_CSS_VARS['--fx-tutorial-scrim-color']).toBe('rgba(11, 22, 34, 0.55)');
    expect(TUTORIAL_POSITIONS).toEqual({
      center: { x: 680, y: 470 },
      top: { x: 680, y: 44 },
      bottom: { x: 680, marginBottom: 36 },
      left: { x: 72, y: 470 },
      right: { x: 1288, y: 470 },
    });

    const css = await readFile(new URL('../styles/08-tutorial.css', import.meta.url), 'utf8');
    expect(css).not.toMatch(/backdrop-filter\s*:/);
    expect(css).not.toMatch(/position\s*:\s*sticky/);
    expect(css).not.toMatch(/outline-offset\s*:/);
    expect(css).not.toMatch(/clip-path\s*:[^;]*\b(evenodd|round|margin-box)\b/);
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
  });
});

describe('createTutorialOverlay', () => {
  it('attaches dynamically or binds an existing [data-slot="tutorial-layer"] and draws the dark dive plate', () => {
    const env = createDomEnv();
    const overlay = createTutorialOverlay({ uiCtx: env.uiCtx, stage: env.stage, doc: env.doc, win: env.win });
    expect(env.stage.querySelector('[data-slot="tutorial-layer"]')).toBe(overlay.root);
    expect(overlay.box.hidden).toBe(true);
    expect(overlay.box.querySelector('.pop-shadow')).toBeNull();
    expect(overlay.box.textContent).not.toMatch(/\d+\/\d+/);

    Object.defineProperties(overlay.box, {
      offsetWidth: { configurable: true, value: TUTORIAL_TOKENS.width },
      offsetHeight: { configurable: true, get: () => 136 },
    });
    overlay.show({ mode: 'info', text: '欢迎来到{{深海打捞公司}}', instant: true });
    const plate = overlay.box.querySelector<HTMLImageElement>('.pop-vector')!;
    const svg = decodeURIComponent(plate.src);
    expect(svg).toContain('#253047');
    expect(svg).toContain('#475569');
    expect(svg).toContain('stroke-width="3"');
    expect(svg).toContain('M0 0 L548 0 L560 12 L560 136 L12 136 L0 124 Z');

    // ResizeObserver updates the plate when text height expands.
    Object.defineProperty(overlay.box, 'offsetHeight', { configurable: true, value: 192 });
    env.triggerResize(overlay.box);
    expect(decodeURIComponent(plate.src)).toContain('L560 192 L12 192 L0 180 Z');

    overlay.dispose();
    expect(env.stage.querySelector('[data-slot="tutorial-layer"]')).toBeNull();

    // Pre-authored [data-slot="tutorial-layer"] is bound and preserved on dispose.
    const existing = env.doc.createElement('div');
    existing.dataset.slot = 'tutorial-layer';
    env.stage.append(existing);
    const bound = createTutorialOverlay({ uiCtx: env.uiCtx, stage: env.stage, doc: env.doc, win: env.win });
    expect(bound.root).toBe(existing);
    bound.dispose();
    expect(existing.isConnected).toBe(true);
  });

  it('supports 5 presets with dx/dy, tweens on move, and hides without destroying nodes', () => {
    const env = createDomEnv(false);
    const overlay = createTutorialOverlay({
      uiCtx: env.uiCtx, stage: env.stage, doc: env.doc, win: env.win, reducedMotion: () => false,
    });

    overlay.show({ mode: 'info', position: 'top', dx: 12, dy: -8, text: '顶部引导', instant: true });
    expect(overlay.box.style.left).toBe('692px');
    expect(overlay.box.style.top).toBe('36px');
    expect(env.animateCalls).toHaveLength(0);

    overlay.setPosition('right', -10, 5);
    expect(env.animateCalls).toHaveLength(1);
    const move = env.animateCalls[0];
    expect(move.el).toBe(overlay.box);
    expect(move.timing.duration).toBe(280);
    expect(move.frames.at(-1)).toEqual({ left: '1278px', top: '475px' });

    let boxHeight = 136;
    Object.defineProperty(overlay.box, 'offsetHeight', { configurable: true, get: () => boxHeight });
    overlay.setPosition('bottom');
    expect(env.animateCalls.at(-1)?.frames.at(-1)).toEqual({ left: '680px', top: '908px' });
    boxHeight = 192;
    env.triggerResize(overlay.box);
    expect(env.animateCalls.at(-1)?.frames.at(-1)).toEqual({ left: '680px', top: '852px' });

    overlay.hide();
    expect(overlay.box.hidden).toBe(true);
    expect(overlay.box.isConnected).toBe(true);
    expect(move.cancelled).toBe(true);
    overlay.dispose();
  });

  it('types at 32ms/char with zero-jitter sizer, completes on 1st click/Space, and advances on 2nd', () => {
    vi.useFakeTimers();
    const env = createDomEnv(false);
    const overlay = createTutorialOverlay({
      uiCtx: env.uiCtx, stage: env.stage, doc: env.doc, win: env.win, reducedMotion: () => false,
    });

    const onAdvance = vi.fn();
    let underlyingSpaceCount = 0;
    env.doc.addEventListener('keydown', (e: KeyboardEvent) => {
      if (e.code === 'Space') underlyingSpaceCount++;
    }, true);

    overlay.show({
      mode: 'info',
      text: '点击{{合同}}继续',
      onAdvance,
    });

    const sizer = overlay.root.querySelector<HTMLElement>('.tutorial-sizer')!;
    const live = overlay.root.querySelector<HTMLElement>('.tutorial-live')!;
    const hint = overlay.root.querySelector<HTMLElement>('.tutorial-hint')!;
    expect(hint.hidden).toBe(false);
    expect(hint.textContent).toBe('点击空白处或空格以继续');
    expect(sizer.textContent).toBe('点击合同继续');
    expect(sizer.querySelector('.tutorial-em')?.textContent).toBe('合同');
    expect(live.textContent).toBe('');
    expect(overlay.isTyping()).toBe(true);

    vi.advanceTimersByTime(32);
    expect(live.textContent).toBe('点');
    vi.advanceTimersByTime(32 * 2);
    expect(live.textContent).toBe('点击合');
    expect(live.querySelector('.tutorial-em')?.textContent).toBe('合');

    // 1st click on text inside box completes typing without advancing.
    live.dispatchEvent(Object.assign(new env.view.Event('click', { bubbles: true, cancelable: true }), { button: 0 }));
    expect(live.textContent).toBe('点击合同继续');
    expect(overlay.isTyping()).toBe(false);
    expect(onAdvance).not.toHaveBeenCalled();

    // 2nd trigger via capture-phase Space advances and blocks underlying listener.
    const spaceEvt = Object.assign(new env.view.Event('keydown', { cancelable: true }), { code: 'Space', repeat: false });
    env.doc.dispatchEvent(spaceEvt);
    expect(spaceEvt.defaultPrevented).toBe(true);
    expect(underlyingSpaceCount).toBe(0);
    expect(onAdvance).toHaveBeenCalledTimes(1);

    // Repeat Space while typing does not skip + advance; 1st Space completes, 2nd advances.
    const onAdvance2 = vi.fn();
    overlay.show({ mode: 'info', text: '测试空格', onAdvance: onAdvance2 });
    expect(overlay.isTyping()).toBe(true);
    env.doc.dispatchEvent(Object.assign(new env.view.Event('keydown', { cancelable: true }), { code: 'Space', repeat: true }));
    expect(overlay.isTyping()).toBe(true);
    env.doc.dispatchEvent(Object.assign(new env.view.Event('keydown', { cancelable: true }), { code: 'Space', repeat: false }));
    expect(overlay.isTyping()).toBe(false);
    expect(onAdvance2).not.toHaveBeenCalled();
    const capture = overlay.root.querySelector<HTMLElement>('.tutorial-capture')!;
    capture.dispatchEvent(Object.assign(new env.view.Event('click', { bubbles: true, cancelable: true }), { button: 0 }));
    expect(onAdvance2).toHaveBeenCalledTimes(1);

    overlay.dispose();
  });

  it('renders 4 scrims around scaled 1920x1080 target hole + highlight + pure-graphic cursor in guide mode', () => {
    const env = createDomEnv(false);
    // Simulate viewport zoomed to 0.5x (960x540) at offset (10, 20).
    Object.defineProperty(env.stage, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ left: 10, top: 20, width: 960, height: 540, right: 970, bottom: 560 }),
    });
    const targetBtn = env.doc.createElement('button');
    targetBtn.textContent = '目标按钮';
    env.stage.append(targetBtn);
    // Target logical rect: left=200, top=300, width=160, height=52 => viewport: left=110, top=170, width=80, height=26.
    Object.defineProperty(targetBtn, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ left: 110, top: 170, right: 190, bottom: 196, width: 80, height: 26 }),
    });

    const overlay = createTutorialOverlay({
      uiCtx: env.uiCtx, stage: env.stage, doc: env.doc, win: env.win, reducedMotion: () => false,
    });
    const cursor = overlay.root.querySelector<HTMLElement>('.tutorial-cursor')!;
    Object.defineProperties(cursor, {
      offsetWidth: { configurable: true, value: 44 },
      offsetHeight: { configurable: true, value: 44 },
    });

    overlay.show({
      mode: 'guide',
      position: 'bottom',
      text: '请点击{{目标按钮}}',
      target: targetBtn,
      instant: true,
    });

    // Target DOM parent is untouched.
    expect(targetBtn.parentElement).toBe(env.stage);
    expect(overlay.root.querySelector<HTMLElement>('.tutorial-hint')!.hidden).toBe(true);
    expect(overlay.root.querySelector('.tutorial-capture')!.hasAttribute('data-inactive')).toBe(true);
    expect(overlay.root.querySelector('.tutorial-scrim-group')!.hasAttribute('data-inactive')).toBe(false);

    // Hole = [200-6, 300-6, 360+6, 352+6] = [194, 294, 366, 358] => 172x64.
    const topScrim = overlay.root.querySelector<HTMLElement>('.tutorial-scrim--top')!;
    const bottomScrim = overlay.root.querySelector<HTMLElement>('.tutorial-scrim--bottom')!;
    const leftScrim = overlay.root.querySelector<HTMLElement>('.tutorial-scrim--left')!;
    const rightScrim = overlay.root.querySelector<HTMLElement>('.tutorial-scrim--right')!;
    const highlight = overlay.root.querySelector<HTMLElement>('.tutorial-highlight')!;

    expect([topScrim.style.left, topScrim.style.top, topScrim.style.width, topScrim.style.height])
      .toEqual(['0px', '0px', '1920px', '294px']);
    expect([bottomScrim.style.left, bottomScrim.style.top, bottomScrim.style.width, bottomScrim.style.height])
      .toEqual(['0px', '358px', '1920px', '722px']);
    expect([leftScrim.style.left, leftScrim.style.top, leftScrim.style.width, leftScrim.style.height])
      .toEqual(['0px', '294px', '194px', '64px']);
    expect([rightScrim.style.left, rightScrim.style.top, rightScrim.style.width, rightScrim.style.height])
      .toEqual(['366px', '294px', '1554px', '64px']);
    expect([highlight.style.left, highlight.style.top, highlight.style.width, highlight.style.height])
      .toEqual(['194px', '294px', '172px', '64px']);

    // Cursor painted via uiCtx.draw pure graphic.
    const cursorImg = cursor.querySelector<HTMLImageElement>('.pop-vector')!;
    expect(decodeURIComponent(cursorImg.src)).toContain('#FFD348');

    // Clicking scrim is blocked from reaching stage.
    let stageClicks = 0;
    env.stage.addEventListener('click', () => stageClicks++);
    topScrim.dispatchEvent(new env.view.Event('click', { bubbles: true, cancelable: true }));
    expect(stageClicks).toBe(0);

    // Clicking target inside hole works normally.
    targetBtn.click();
    expect(stageClicks).toBe(1);

    overlay.dispose();
  });

  it('mounts tutorial prototype preview controls in showcase dark zone', () => {
    const env = createDomEnv(true);
    const showcaseSlot = env.doc.createElement('section');
    showcaseSlot.dataset.slot = 'showcase';
    env.stage.append(showcaseSlot);

    const slot = (name: SlotName) => (name === 'showcase' ? showcaseSlot : env.stage);
    const rebuild: GuideView['rebuild'] = (name, key, build) => {
      const parent = slot(name);
      if (parent.getAttribute('data-key') === key) return;
      parent.setAttribute('data-key', key);
      parent.replaceChildren();
      build(parent);
    };
    const el: GuideView['el'] = (tag, className = '', content = '') => {
      const node = env.doc.createElement(tag);
      if (className) node.className = className;
      if (content) node.textContent = content;
      return node;
    };

    const { buildShowcase, updateShowcase } = createShowcase({
      slot,
      uiCtx: env.uiCtx,
      rebuild,
      el,
      resolveUrl: src => src,
      win: env.win,
      reducedMotion: () => true,
    }, null);

    buildShowcase();
    const posButtons = [...showcaseSlot.querySelectorAll<HTMLButtonElement>('[data-preview="tutorial-pos"]')];
    expect(posButtons.map(b => b.dataset.pos)).toEqual(['top', 'bottom', 'left', 'right', 'center']);

    const infoBtn = showcaseSlot.querySelector<HTMLButtonElement>('[data-preview="tutorial-info"]')!;
    const guideBtn = showcaseSlot.querySelector<HTMLButtonElement>('[data-preview="tutorial-guide"]')!;
    const hideBtn = showcaseSlot.querySelector<HTMLButtonElement>('[data-preview="tutorial-hide"]')!;
    const crowbarTarget = showcaseSlot.querySelector<HTMLElement>('[data-preview="tutorial-target"]')!;
    Object.defineProperty(crowbarTarget, 'getBoundingClientRect', {
      configurable: true,
      value: () => ({ left: 1000, top: 400, right: 1072, bottom: 472, width: 72, height: 72 }),
    });

    updateShowcase(infoBtn);
    const tutorialLayer = env.stage.querySelector<HTMLElement>('[data-slot="tutorial-layer"]')!;
    expect(tutorialLayer.hidden).toBe(false);
    expect(tutorialLayer.querySelector<HTMLElement>('.tutorial-box')!.dataset.mode).toBe('info');

    updateShowcase(posButtons[0]); // top
    expect(tutorialLayer.querySelector<HTMLElement>('.tutorial-box')!.style.top).toBe('44px');

    updateShowcase(guideBtn);
    expect(tutorialLayer.querySelector<HTMLElement>('.tutorial-box')!.dataset.mode).toBe('guide');
    expect(tutorialLayer.querySelector<HTMLElement>('.tutorial-highlight')!.style.left).toBe('994px');

    updateShowcase(crowbarTarget);
    expect(tutorialLayer.querySelector<HTMLElement>('.tutorial-box')!.hidden).toBe(true);

    updateShowcase(infoBtn);
    expect(tutorialLayer.hidden).toBe(false);
    updateShowcase(hideBtn);
    expect(tutorialLayer.querySelector<HTMLElement>('.tutorial-box')!.hidden).toBe(true);
  });
});
