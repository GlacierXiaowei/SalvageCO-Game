import type { combatHud } from '../../src/logic/combat-sandbox.ts';
import type { UiInstance } from '@forgeax/engine/ui';
import type { ZH } from '../../src/data/zh.ts';
import type { SaveData } from '../../src/logic/save.ts';
import type { publicChart } from '../../src/logic/minimap.ts';
import type { publicSession } from '../../src/logic/projection.ts';
import type { SceneMode } from '../../src/view/types.ts';
import type { TutorialStep } from '../../src/logic/tutorial.ts';
import { createUiFactoryContext } from './components.ts';
import { createPopMotion } from './pop-motion.ts';
import type { SlotName } from './slots.ts';
import { computeStageScale, MOTION } from './tokens.ts';
import { tweenFrames } from './tween.ts';

export type BasePage = 'start' | 'hub' | 'contracts' | 'prep' | 'cockpit' | 'equipment' | 'treasure' | 'potential';
export type State = ReturnType<typeof publicSession> & {
  channel: string;
  position: number[];
  yaw: number;
  pitch: number;
  bagOpen: boolean;
  pauseOpen?: boolean;
  pointerLocked: boolean;
  alert: keyof typeof ZH.alerts | null;
  chart: ReturnType<typeof publicChart>;
  coach: TutorialStep | null;
  coachIndex: number;
  coachTotal: number;
  saveLoaded: boolean;
  newGameSequence: number;
  save: SaveData;
  gallery: string | null;
  combatLab?: ReturnType<typeof combatHud> | null;
  roomLab: boolean;
  roomLabSeed: number;
  sceneMode: SceneMode;
  sceneReady: boolean;
  sceneFailed: boolean;
  sceneLoadProgress?: number;
  sceneLoadStage?: string;
  nightVision?: boolean;
  surgeCharges?: number;
  spearCharge?: number;
  diveToolProgress?: { label: string; ratio: number; recovering?: boolean };
};

export function createGuideView(mounted: UiInstance, uiRoot: HTMLElement, isLocked: () => boolean) {
  const shadow = mounted.host.shadowRoot!;
  const doc = mounted.host.ownerDocument;
  const win = doc.defaultView!;
  const reducedMotion = () => win.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  const popMotion = createPopMotion(shadow, {
    isLocked,
    reducedMotion,
  });

  const resolveUrl = (reference: string): string => {
    const resolved = mounted.resourceUrl(reference);
    return resolved.ok ? resolved.value : reference;
  };
  const uiCtx = createUiFactoryContext(doc, resolveUrl);

  const slots = new Map<SlotName, HTMLElement>();
  const slot = (name: SlotName): HTMLElement => {
    let node = slots.get(name);
    if (!node) {
      node = shadow.querySelector<HTMLElement>(`[data-slot="${name}"]`) ?? undefined;
      if (!node) throw new Error(`salvage.ui.html is missing data-slot="${name}"`);
      slots.set(name, node);
    }
    return node;
  };
  const text = (name: SlotName, value: string) => { const node = slot(name); if (node.textContent !== value) node.textContent = value; };
  const show = (name: SlotName, visible: boolean) => { const node = slot(name); if (node.hidden === visible) node.hidden = !visible; };
  const width = (name: SlotName, ratio: number) => { slot(name).style.width = `${Math.max(0, Math.min(1, ratio)) * 100}%`; };
  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className = '', content = '') => {
    const node = doc.createElement(tag);
    if (className) node.className = className;
    if (content) node.textContent = content;
    return node;
  };
  const rebuild = (name: SlotName, key: string, build: (parent: HTMLElement) => void) => {
    const parent = slot(name);
    if (parent.getAttribute('data-key') === key) return;
    parent.setAttribute('data-key', key);
    popMotion.resetScope(parent);
    uiCtx.release(parent);
    parent.replaceChildren();
    build(parent);
  };

  const stage = slot('stage');
  const updateStageScale = () => {
    const { width, height } = uiRoot.getBoundingClientRect();
    const scale = computeStageScale(width, height);
    stage.style.zoom = String(scale);
  };
  updateStageScale();
  const stageObserver = new ResizeObserver(updateStageScale);
  stageObserver.observe(uiRoot);

  function animateHudValueHop(node: HTMLElement, highlightColor: string) {
    if (reducedMotion()) return;
    const { duration, offset, easing } = MOTION.hudValueHop;
    const handle = tweenFrames(node, ['margin-top', 'color'], [
      { marginTop: '0px', color: highlightColor, easing },
      { offset: 0.35, marginTop: `-${offset}px`, color: highlightColor, easing },
      { marginTop: '0px' },
    ], {
      channel: 'hud-hop',
      duration,
    });
    void handle.finished.then(completed => {
      if (!completed || !node.isConnected) return;
      node.style.removeProperty('margin-top');
      node.style.removeProperty('color');
    });
  }

  return { shadow, doc, win, reducedMotion, popMotion, uiCtx, resolveUrl, slot, text, show, width,
    el, rebuild, stage, stageObserver, animateHudValueHop };
}
export type GuideView = ReturnType<typeof createGuideView>;
