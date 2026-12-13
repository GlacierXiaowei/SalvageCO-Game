import { popDivePlate, vectorPath } from './components.ts';
import { el, type UiFactoryContext } from './pop-plate.ts';
import { COLORS, STAGE, STROKES } from './tokens.ts';
import {
  TUTORIAL_CSS_VARS, TUTORIAL_POSITIONS, TUTORIAL_TOKENS, type TutorialPositionPreset,
} from './tokens/tutorial.ts';
import { cancelTweens, tweenTo } from './tween.ts';

export type TutorialMode = 'info' | 'guide';
export type TutorialTextSegment = string | { readonly text: string; readonly em?: boolean };
export type TutorialText = string | readonly TutorialTextSegment[];
export type TutorialTargetResolver = HTMLElement | (() => HTMLElement | null) | null;

export interface TutorialShowOptions {
  readonly mode: TutorialMode;
  readonly text: TutorialText;
  readonly position?: TutorialPositionPreset;
  readonly dx?: number;
  readonly dy?: number;
  readonly target?: TutorialTargetResolver;
  readonly onAdvance?: () => void;
  readonly instant?: boolean;
  readonly dim?: boolean;
  readonly freeInput?: boolean;
}

export interface TutorialOverlayDeps {
  readonly uiCtx: UiFactoryContext;
  readonly stage: HTMLElement;
  readonly container?: HTMLElement;
  readonly doc?: Document;
  readonly win?: Window;
  readonly reducedMotion?: () => boolean;
}

interface ParsedRun {
  readonly chars: readonly string[];
  readonly em: boolean;
}

function parseTutorialText(text: TutorialText): ParsedRun[] {
  const rawSegments: readonly TutorialTextSegment[] = typeof text === 'string' ? [text] : text;
  const runs: ParsedRun[] = [];
  for (const segment of rawSegments) {
    if (typeof segment === 'string') {
      const parts = segment.split(/(\{\{[^}]+\}\})/g);
      for (const part of parts) {
        if (!part) continue;
        if (part.startsWith('{{') && part.endsWith('}}') && part.length > 4) {
          runs.push({ chars: Array.from(part.slice(2, -2)), em: true });
        } else {
          runs.push({ chars: Array.from(part), em: false });
        }
      }
    } else if (segment.text) {
      runs.push({ chars: Array.from(segment.text), em: !!segment.em });
    }
  }
  return runs;
}

function renderRuns(doc: Document, container: HTMLElement, runs: readonly ParsedRun[], limit?: number): void {
  const nodes: Node[] = [];
  let remaining = limit ?? Number.POSITIVE_INFINITY;
  for (const run of runs) {
    if (remaining <= 0) break;
    const slice = remaining >= run.chars.length ? run.chars : run.chars.slice(0, remaining);
    const content = slice.join('');
    remaining -= slice.length;
    if (!content) continue;
    if (run.em) {
      const span = doc.createElement('span');
      span.className = 'tutorial-em';
      span.textContent = content;
      nodes.push(span);
    } else {
      nodes.push(doc.createTextNode(content));
    }
  }
  container.replaceChildren(...nodes);
}

function setRectStyle(node: HTMLElement, left: number, top: number, width: number, height: number): void {
  node.style.left = `${left}px`;
  node.style.top = `${top}px`;
  node.style.width = `${width}px`;
  node.style.height = `${height}px`;
}

export function createTutorialOverlay(deps: TutorialOverlayDeps) {
  const { uiCtx, stage } = deps;
  const doc = deps.doc ?? uiCtx.doc;
  const win = deps.win ?? doc.defaultView ?? undefined;
  const reducedMotion = deps.reducedMotion ?? (() => win?.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true);

  let ownedContainer = false;
  let layer = deps.container ?? stage.querySelector<HTMLElement>('[data-slot="tutorial-layer"]') ?? null;
  if (!layer) {
    layer = doc.createElement('div');
    layer.dataset.slot = 'tutorial-layer';
    stage.append(layer);
    ownedContainer = true;
  }
  layer.classList.add('tutorial-layer');
  layer.hidden = true;
  layer.replaceChildren();
  for (const [name, value] of Object.entries(TUTORIAL_CSS_VARS)) {
    layer.style.setProperty(name, value);
  }

  const captureLayer = el(uiCtx, 'div', 'tutorial-capture');
  captureLayer.dataset.inactive = '';

  const scrimGroup = el(uiCtx, 'div', 'tutorial-scrim-group');
  scrimGroup.dataset.inactive = '';
  const scrimTop = el(uiCtx, 'div', 'tutorial-scrim tutorial-scrim--top');
  const scrimBottom = el(uiCtx, 'div', 'tutorial-scrim tutorial-scrim--bottom');
  const scrimLeft = el(uiCtx, 'div', 'tutorial-scrim tutorial-scrim--left');
  const scrimRight = el(uiCtx, 'div', 'tutorial-scrim tutorial-scrim--right');
  const highlightEl = el(uiCtx, 'div', 'tutorial-highlight');
  highlightEl.hidden = true;
  highlightEl.setAttribute('aria-hidden', 'true');
  const cursorEl = el(uiCtx, 'div', 'tutorial-cursor');
  cursorEl.hidden = true;
  cursorEl.setAttribute('aria-hidden', 'true');
  uiCtx.draw(cursorEl, (w, h) => {
    const sx = w / 44;
    const sy = h / 44;
    const pt = (x: number, y: number) => `${(x * sx).toFixed(1)} ${(y * sy).toFixed(1)}`;
    const d = `M${pt(4, 4)} L${pt(38, 17)} L${pt(23, 22)} L${pt(17, 38)} Z`;
    return {
      stroke: STROKES.detail,
      markup: vectorPath(d, COLORS.hazardYellow, COLORS.ink, STROKES.detail),
    };
  });
  scrimGroup.append(scrimTop, scrimBottom, scrimLeft, scrimRight, highlightEl, cursorEl);

  const box = el(uiCtx, 'section', 'tutorial-box');
  box.hidden = true;
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-live', 'polite');
  popDivePlate(uiCtx, box, TUTORIAL_TOKENS.chamfer, COLORS.darkControl, COLORS.darkStroke, STROKES.detail);

  const bodyEl = el(uiCtx, 'div', 'tutorial-body');
  const sizerEl = el(uiCtx, 'div', 'tutorial-sizer');
  sizerEl.setAttribute('aria-hidden', 'true');
  const liveEl = el(uiCtx, 'div', 'tutorial-live');
  bodyEl.append(sizerEl, liveEl);

  const hintEl = el(uiCtx, 'div', 'tutorial-hint', TUTORIAL_TOKENS.hintText);
  box.append(bodyEl, hintEl);
  layer.append(captureLayer, scrimGroup, box);

  let disposed = false;
  let visible = false;
  let hideTimer: ReturnType<typeof setTimeout> | undefined;
  let currentMode: TutorialMode = 'info';
  let currentX: number = TUTORIAL_POSITIONS.center.x;
  let currentY: number = TUTORIAL_POSITIONS.center.y;
  let placement: [position: TutorialPositionPreset, dx: number, dy: number] = ['center', 0, 0];
  let currentRuns: ParsedRun[] = [];
  let totalChars = 0;
  let revealedChars = 0;
  let typing = false;
  let typeTimer: ReturnType<typeof setInterval> | null = null;
  let currentTarget: TutorialTargetResolver = null;
  let currentOnAdvance: (() => void) | undefined;
  let targetObserver: ResizeObserver | null = null;
  let observedTarget: HTMLElement | null = null;
  const handledKeyEvents = new WeakSet<Event>();

  function stopTypewriter(): void {
    if (typeTimer !== null) {
      clearInterval(typeTimer);
      typeTimer = null;
    }
    typing = false;
  }

  function disconnectTargetObserver(): void {
    targetObserver?.disconnect();
    observedTarget = null;
  }

  function completeTyping(): boolean {
    if (!typing) return false;
    stopTypewriter();
    revealedChars = totalChars;
    renderRuns(doc, liveEl, currentRuns);
    uiCtx.refresh(box);
    return true;
  }

  function resolveTargetElement(): HTMLElement | null {
    const resolved = typeof currentTarget === 'function' ? currentTarget() : currentTarget;
    if (!resolved || !resolved.isConnected) return null;
    return resolved;
  }

  function clearTarget(): void {
    for (const node of [highlightEl, cursorEl]) {
      node.hidden = true;
      for (const property of ['left', 'top', 'width', 'height']) node.style.removeProperty(property);
    }
    setRectStyle(scrimTop, 0, 0, STAGE.width, STAGE.height);
    setRectStyle(scrimBottom, 0, STAGE.height, STAGE.width, 0);
    setRectStyle(scrimLeft, 0, 0, 0, 0);
    setRectStyle(scrimRight, STAGE.width, 0, 0, 0);
  }

  function refreshTarget(): void {
    if (!visible || currentMode !== 'guide' || scrimGroup.hasAttribute('data-inactive') || disposed) return;
    const targetEl = resolveTargetElement();
    if (!targetEl) {
      clearTarget();
      return;
    }

    if (typeof ResizeObserver !== 'undefined' && observedTarget !== targetEl) {
      if (!targetObserver) {
        targetObserver = new ResizeObserver(() => refreshTarget());
      } else {
        targetObserver.disconnect();
      }
      targetObserver.observe(stage);
      targetObserver.observe(targetEl);
      observedTarget = targetEl;
    }

    const stageRect = stage.getBoundingClientRect();
    const scaleX = stageRect.width > 0 ? stageRect.width / STAGE.width : 1;
    const scaleY = stageRect.height > 0 ? stageRect.height / STAGE.height : scaleX;
    const originX = stageRect.width > 0 ? stageRect.left : 0;
    const originY = stageRect.height > 0 ? stageRect.top : 0;
    const targetRect = targetEl.getBoundingClientRect();

    if (targetRect.width <= 0 && targetRect.height <= 0) {
      clearTarget();
      return;
    }

    const pad = TUTORIAL_TOKENS.holePadding;
    const holeLeft = Math.max(0, Math.round((targetRect.left - originX) / scaleX - pad));
    const holeTop = Math.max(0, Math.round((targetRect.top - originY) / scaleY - pad));
    const holeRight = Math.min(STAGE.width, Math.round((targetRect.right - originX) / scaleX + pad));
    const holeBottom = Math.min(STAGE.height, Math.round((targetRect.bottom - originY) / scaleY + pad));
    const holeWidth = Math.max(0, holeRight - holeLeft);
    const holeHeight = Math.max(0, holeBottom - holeTop);

    setRectStyle(scrimTop, 0, 0, STAGE.width, holeTop);
    setRectStyle(scrimBottom, 0, holeBottom, STAGE.width, Math.max(0, STAGE.height - holeBottom));
    setRectStyle(scrimLeft, 0, holeTop, holeLeft, holeHeight);
    setRectStyle(scrimRight, holeRight, holeTop, Math.max(0, STAGE.width - holeRight), holeHeight);

    highlightEl.hidden = false;
    setRectStyle(highlightEl, holeLeft, holeTop, holeWidth, holeHeight);

    cursorEl.hidden = false;
    const cursorSize = TUTORIAL_TOKENS.cursorSize;
    const cursorLeft = Math.min(STAGE.width - cursorSize, Math.max(0, holeRight - 10));
    const cursorTop = Math.min(STAGE.height - cursorSize, Math.max(0, holeBottom - 10));
    cursorEl.style.left = `${cursorLeft}px`;
    cursorEl.style.top = `${cursorTop}px`;
    uiCtx.refresh(cursorEl);
  }

  function applyBoxPosition(position: TutorialPositionPreset = 'center', dx = 0, dy = 0, animate = visible): void {
    placement = [position, dx, dy];
    const preset = TUTORIAL_POSITIONS[position];
    const nextX = Math.round(preset.x + dx);
    const y = 'marginBottom' in preset
      ? STAGE.height - preset.marginBottom - Math.max(box.offsetHeight, TUTORIAL_TOKENS.minHeight)
      : preset.y;
    const nextY = Math.round(y + dy);
    if (!animate) {
      cancelTweens(box, TUTORIAL_TOKENS.moveChannel);
      box.style.left = `${nextX}px`;
      box.style.top = `${nextY}px`;
    } else if (nextX !== currentX || nextY !== currentY) {
      tweenTo(box, { x: nextX, y: nextY }, {
        mode: 'offset',
        channel: TUTORIAL_TOKENS.moveChannel,
        duration: TUTORIAL_TOKENS.moveDurationMs,
        easing: TUTORIAL_TOKENS.moveEasing,
      });
    }
    currentX = nextX;
    currentY = nextY;
  }

  function advanceInfo(): void {
    if (!visible || currentMode !== 'info' || disposed) return;
    if (typing) {
      completeTyping();
      return;
    }
    currentOnAdvance?.();
  }

  const onInfoClick = (event: MouseEvent) => {
    if (!visible || disposed) return;
    if (event.button !== 0) return;
    event.preventDefault();
    event.stopPropagation();
    if (currentMode === 'info') {
      advanceInfo();
    } else if (typing) {
      completeTyping();
    }
  };

  const onScrimBlock = (event: Event) => {
    if (!visible || currentMode !== 'guide' || disposed) return;
    event.preventDefault();
    event.stopPropagation();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (!visible || disposed) return;
    if (event.code !== 'Space' || (currentMode === 'guide' && scrimGroup.hasAttribute('data-inactive'))) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    event.stopPropagation();
    if (event.repeat || handledKeyEvents.has(event)) return;
    handledKeyEvents.add(event);
    if (currentMode === 'info') {
      advanceInfo();
    } else if (typing) {
      completeTyping();
    }
  };

  const onResize = () => refreshTarget();
  const boxObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => {
    if (visible && placement[0] === 'bottom') applyBoxPosition(...placement);
  });
  boxObserver?.observe(box);

  captureLayer.addEventListener('click', onInfoClick);
  box.addEventListener('click', onInfoClick);
  for (const scrim of [scrimTop, scrimBottom, scrimLeft, scrimRight]) {
    scrim.addEventListener('pointerdown', onScrimBlock);
    scrim.addEventListener('click', onScrimBlock);
  }
  win?.addEventListener('keydown', onKeyDown, true);
  doc.addEventListener('keydown', onKeyDown, true);
  win?.addEventListener('resize', onResize);

  function show(options: TutorialShowOptions): void {
    if (disposed) return;
    clearTimeout(hideTimer);
    const wasVisible = visible;
    visible = true;
    layer!.hidden = false;
    box.hidden = false;

    currentMode = options.mode;
    currentTarget = options.target ?? null;
    currentOnAdvance = options.onAdvance;
    box.dataset.mode = currentMode;
    captureLayer.classList.toggle('tutorial-capture--dim', !!options.dim);
    captureLayer.toggleAttribute('data-inactive', currentMode !== 'info');
    scrimGroup.toggleAttribute('data-inactive', currentMode !== 'guide' || !!options.freeInput);
    layer!.classList.toggle('tutorial-free', !!options.freeInput);

    if (currentMode === 'info') {
      hintEl.hidden = false;
      disconnectTargetObserver();
    } else {
      if (options.freeInput) disconnectTargetObserver();
      hintEl.hidden = true;
    }

    stopTypewriter();
    currentRuns = parseTutorialText(options.text);
    totalChars = currentRuns.reduce((sum, run) => sum + run.chars.length, 0);
    renderRuns(doc, sizerEl, currentRuns);

    const instant = options.instant || reducedMotion() || totalChars === 0;
    if (instant) {
      revealedChars = totalChars;
      typing = false;
      renderRuns(doc, liveEl, currentRuns);
    } else {
      revealedChars = 0;
      typing = true;
      renderRuns(doc, liveEl, currentRuns, 0);
      typeTimer = setInterval(() => {
        if (disposed || !visible) {
          stopTypewriter();
          return;
        }
        revealedChars += 1;
        renderRuns(doc, liveEl, currentRuns, revealedChars);
        if (revealedChars >= totalChars) {
          stopTypewriter();
        }
      }, TUTORIAL_TOKENS.charIntervalMs);
    }

    applyBoxPosition(options.position ?? 'center', options.dx ?? 0, options.dy ?? 0, wasVisible);
    uiCtx.refresh(box);
    if (currentMode === 'guide' && !options.freeInput) refreshTarget();
    else clearTarget();
  }

  function hide(): void {
    visible = false;
    clearTimeout(hideTimer);
    if (disposed || reducedMotion()) layer!.hidden = true;
    else hideTimer = setTimeout(() => { layer!.hidden = true; }, TUTORIAL_TOKENS.scrimFadeMs);
    captureLayer.classList.remove('tutorial-capture--dim');
    captureLayer.dataset.inactive = '';
    scrimGroup.dataset.inactive = '';
    clearTarget();
    box.hidden = true;
    stopTypewriter();
    cancelTweens(box);
    disconnectTargetObserver();
    currentOnAdvance = undefined;
    currentTarget = null;
  }

  function setPosition(position: TutorialPositionPreset, dx = 0, dy = 0): void {
    if (disposed) return;
    applyBoxPosition(position, dx, dy, visible);
  }

  function dispose(): void {
    if (disposed) return;
    disposed = true;
    hide();
    captureLayer.removeEventListener('click', onInfoClick);
    box.removeEventListener('click', onInfoClick);
    for (const scrim of [scrimTop, scrimBottom, scrimLeft, scrimRight]) {
      scrim.removeEventListener('pointerdown', onScrimBlock);
      scrim.removeEventListener('click', onScrimBlock);
    }
    win?.removeEventListener('keydown', onKeyDown, true);
    doc.removeEventListener('keydown', onKeyDown, true);
    win?.removeEventListener('resize', onResize);
    boxObserver?.disconnect();
    (uiCtx as UiFactoryContext & { release?: (parent: HTMLElement) => void }).release?.(layer!);
    if (ownedContainer) {
      layer!.remove();
    } else {
      layer!.replaceChildren();
    }
  }

  return {
    root: layer,
    box,
    show,
    hide,
    setPosition,
    advanceInfo,
    completeTyping,
    refreshTarget,
    isTyping: () => typing,
    isVisible: () => visible,
    dispose,
  };
}

export type TutorialOverlay = ReturnType<typeof createTutorialOverlay>;
