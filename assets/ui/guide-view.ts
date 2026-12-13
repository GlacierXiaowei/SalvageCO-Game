import type { SoundId } from '../../src/data/sounds.ts';
import type { combatHud } from '../../src/logic/combat-sandbox.ts';
import type { UiInstance } from '@forgeax/engine/ui';
import type { ZH } from '../../src/data/zh.ts';
import type { SaveData } from '../../src/logic/save.ts';
import type { publicChart } from '../../src/logic/minimap.ts';
import type { publicSession } from '../../src/logic/projection.ts';
import type { SceneMode } from '../../src/view/types.ts';
import { createUiFactoryContext } from './components.ts';
import { createPopMotion } from './pop-motion.ts';
import type { SlotName } from './slots.ts';
import { computeStageScale, DIVE_HUD, MOTION, STAGE } from './tokens.ts';
import { tweenFrames } from './tween.ts';

export type BasePage = 'start' | 'hub' | 'contracts' | 'prep' | 'cockpit' | 'equipment' | 'treasure' | 'potential';
export type State = ReturnType<typeof publicSession> & {
  channel: string;
  position: number[];
  yaw: number;
  pitch: number;
  bagOpen: boolean;
  mapOpen?: boolean;
  mapMonsters?: readonly { id: string; pos: readonly number[] }[];
  pauseOpen?: boolean;
  pointerLocked: boolean;
  alert: keyof typeof ZH.alerts | null;
  chart: ReturnType<typeof publicChart> | null;
  saveLoaded: boolean;
  startSequence?: number;
  newGameSequence: number;
  save: SaveData;
  gallery: string | null;
  combatLab?: ReturnType<typeof combatHud> | null;
  diveStun?: number;
  roomLab: boolean;
  roomLabSeed: number;
  lobbyPreview?: boolean;
  lobbyStationIndex?: number;
  lobbyStationSeq?: number;
  lobbyTreasureSettled?: number;
  sceneMode: SceneMode;
  sceneReady: boolean;
  diveWarmupRequested?: boolean;
  sceneFailed: boolean;
  sceneLoadProgress?: number;
  sceneLoadStage?: string;
  nightVision?: boolean;
  safe?: boolean;
  spearCharge?: number;
  diveToolProgress?: { label: string; ratio: number; recovering?: boolean };
  markAt?: number;
  mark?: string;
  combatTime?: number;
  extractionPoint?: readonly [number, number, number] | null;
  waypoints?: readonly { id: string; label?: string; pos: readonly [number, number, number] }[];
  tutorialMode?: boolean;
  tutorialAttempt?: number;
};

export function createGuideView(mounted: UiInstance, uiRoot: HTMLElement, isLocked: () => boolean) {
  const shadow = mounted.host.shadowRoot!;
  const doc = mounted.host.ownerDocument;
  const win = doc.defaultView!;
  const reducedMotion = () => win.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

  const resolveUrl = (reference: string): string => {
    const resolved = mounted.resourceUrl(reference);
    return resolved.ok ? resolved.value : reference;
  };
  const uiCtx = createUiFactoryContext(doc, resolveUrl);
  const playUiSfx = (id: SoundId) => (uiCtx as typeof uiCtx & { playSfx?: (id: SoundId) => void }).playSfx?.(id);
  const popMotion = createPopMotion(shadow, {
    isLocked,
    reducedMotion,
    onPress: () => playUiSfx('ui-btn-press'),
    onRelease: () => playUiSfx('ui-btn-release'),
  });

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
    const { left, top, width, height } = uiRoot.getBoundingClientRect();
    const scale = computeStageScale(width, height);
    stage.style.zoom = String(scale);
    const dpr = win.devicePixelRatio || 1;
    const factor = scale * dpr;
    if (factor > 0) {
      // 将准星对齐到屏幕整数物理像素，消除居中留黑边与非整倍 zoom 带来的边缘发虚。
      const originXPhys = left * dpr;
      const originYPhys = top * dpr;
      const heightPhys = Math.max(1, Math.round(DIVE_HUD.reticleHeight * factor));
      const legPhys = Math.max(1, Math.round(DIVE_HUD.reticleLeg * factor));
      const gapPhys = Math.max(2, Math.round((DIVE_HUD.reticleWidth - DIVE_HUD.reticleLeg * 2) * factor));
      const widthPhys = legPhys * 2 + gapPhys;
      const leftPhys = Math.round(originXPhys + (STAGE.width / 2) * factor - widthPhys / 2);
      const topPhys = Math.round(originYPhys + (STAGE.height / 2) * factor - heightPhys / 2);
      stage.style.setProperty('--fx-dive-reticle-x', `${(leftPhys - originXPhys) / factor}px`);
      stage.style.setProperty('--fx-dive-reticle-y', `${(topPhys - originYPhys) / factor}px`);
      stage.style.setProperty('--fx-dive-reticle-width', `${widthPhys / factor}px`);
      stage.style.setProperty('--fx-dive-reticle-height', `${heightPhys / factor}px`);
      stage.style.setProperty('--fx-dive-reticle-leg', `${legPhys / factor}px`);
    }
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
