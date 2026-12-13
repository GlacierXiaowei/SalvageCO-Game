import type { BrowserFrameCompleted } from '@forgeax/engine/app';
import { EQUIPMENT_ENTRY_ICONS } from './equipment-pages.ts';
import { renderLoadingPage } from './loading-page.ts';
import { LOADING_THEMES, MOTION, type LoadingThemeId } from './tokens.ts';
import { tweenTo, cancelTweens } from './tween.ts';
import type { GuideView, State } from './guide-view.ts';
import type { SceneCameraPhase } from '../../src/view/dive-render-warmup.ts';

const LOADING_PALETTE = Object.keys(LOADING_THEMES) as LoadingThemeId[];
export interface LoadingTransitionOptions {
  status: string;
  immediateCover?: boolean;
  holdAfterCover?: boolean;
  ready?: () => boolean;
  dive?: boolean;
  lobby?: boolean;
  afterReady?: () => Promise<void>;
  warmup?: () => Promise<void>;
}

export async function waitForBackground(img: HTMLImageElement): Promise<void> {
  if (!img.hasAttribute('src')) return;
  if (typeof img.decode === 'function') {
    try { await img.decode(); }
    catch (error) { console.warn('[salvage] 背景解码失败', img.alt, error); }
    return;
  }
  // LinkeDOM has neither a decoder nor a native image load lifecycle.
  if (img.complete !== false) return;
  await new Promise<void>(resolve => {
    const finish = () => {
      img.removeEventListener('load', finish);
      img.removeEventListener('error', finish);
      resolve();
    };
    img.addEventListener('load', finish);
    img.addEventListener('error', finish);
  });
}

interface LoadingDeps {
  readonly latestState: (State & { sceneCamera?: SceneCameraPhase }) | null;
  readonly disposed: boolean;
  deferRouteRender: boolean;
  render(): void;
  renderLocalModals(): void;
  clearModalStack(): void;
  applyRouteBackground(): HTMLImageElement;
  finishDiveWarmup(): void;
  beginReveal(durationMs: number): void;
  finishReveal(): void;
}
type LoadingView = Pick<GuideView, 'doc' | 'win' | 'reducedMotion' | 'uiCtx' | 'stage' | 'popMotion' | 'slot' | 'rebuild' | 'show'>;

export function createLoadingFlow(view: LoadingView, deps: LoadingDeps) {
  const { doc, win, reducedMotion, uiCtx, stage, popMotion, slot, rebuild, show } = view;
  const { render, renderLocalModals, clearModalStack, applyRouteBackground } = deps;
  let loading = false;
  let checkLoadingReady: (() => void) | undefined;
  let cancelLoadingFrame: (() => void) | undefined;
  let cancelFrameWait: (() => void) | undefined;
  let syncFrameCamera: (() => void) | undefined;
  const decodedEquipmentIcons: HTMLImageElement[] = [];
  const activeSweeps = new Set<Animation>();

  async function decodeEquipmentIcons() {
    const images = EQUIPMENT_ENTRY_ICONS.map(path => {
      const image = doc.createElement('img');
      image.alt = path;
      image.src = uiCtx.resolveUrl(path);
      return image;
    });
    await Promise.all(images.map(waitForBackground));
    if (!deps.disposed) decodedEquipmentIcons.push(...images);
  }
  async function playSweepAnimation(
    element: HTMLElement | null,
    frames: Keyframe[],
    options: KeyframeAnimationOptions,
  ): Promise<boolean> {
    if (!element || reducedMotion() || typeof element.animate !== 'function') return true;
    const sweep = element.animate(frames, options);
    activeSweeps.add(sweep);
    try { await sweep.finished; }
    catch (error) { if (!deps.disposed) throw error; }
    finally {
      activeSweeps.delete(sweep);
      sweep.cancel();
    }
    return !deps.disposed;
  }

  function playArrowSweep(arrows: HTMLElement | null): Promise<boolean> {
    const { duration, easing, travel, wrap } = MOTION.startEnterSweep;
    return playSweepAnimation(arrows, [
      { offset: 0, transform: 'translateX(0)', opacity: 1, easing },
      { offset: wrap.exit, transform: `translateX(${travel}px)`, opacity: 1, easing },
      { offset: wrap.hide, transform: `translateX(${travel}px)`, opacity: 0, easing },
      { offset: wrap.jump, transform: `translateX(${-travel}px)`, opacity: 0, easing },
      { offset: wrap.show, transform: `translateX(${-travel}px)`, opacity: 1, easing },
      { offset: 1, transform: 'translateX(0)', opacity: 1 },
    ], { duration });
  }

  function playDepartSheen(sheen: HTMLElement | null): Promise<boolean> {
    const { duration, fromX, toX, easing } = MOTION.prepDepartSheen;
    return playSweepAnimation(sheen, [
      { offset: 0, transform: `translateX(${fromX}px)`, opacity: 0, easing },
      { offset: 0.25, opacity: 1, easing },
      { offset: 0.75, opacity: 1, easing },
      { offset: 1, transform: `translateX(${toX}px)`, opacity: 0 },
    ], { duration });
  }

  function waitForRenderFrames(scene: 'lobby' | 'dive', onProgress: (seen: number) => void): Promise<boolean> {
    const { renderFrameCount, renderFrameTimeoutMs } = MOTION;
    const canvas = doc.querySelector<HTMLCanvasElement>('#app-shell > canvas#app');
    let lastFrameId = canvas?.forgeaxFrameProgress?.submitted?.frameId ?? -1;
    let phase: SceneCameraPhase | undefined;
    let warmupAcknowledged = false;
    return new Promise(resolve => {
      const capture = { capture: true };
      let seen = 0;
      const finish = (complete: boolean) => {
        if (scene === 'dive' && phase !== 'ready' && !warmupAcknowledged) deps.finishDiveWarmup();
        win.removeEventListener('forgeax:frame-completed', onFrame, capture);
        clearTimeout(timer);
        cancelFrameWait = undefined;
        syncFrameCamera = undefined;
        resolve(complete);
      };
      const onFrame = (event: Event) => {
        const frame = (event as CustomEvent<BrowserFrameCompleted | undefined>).detail;
        if (!phase || !frame || !(frame.frameId > lastFrameId)) return;
        lastFrameId = frame.frameId;
        if (phase === 'warming') {
          if (!warmupAcknowledged && frame.presentation === 'ready') {
            warmupAcknowledged = true;
            deps.finishDiveWarmup();
          }
          return;
        }
        if (frame.presentation !== 'ready') {
          seen = 0;
          return;
        }
        seen += 1;
        onProgress(seen);
        if (seen === renderFrameCount) finish(true);
      };
      syncFrameCamera = () => {
        const s = deps.latestState;
        const next = s?.sceneMode === scene && s.sceneReady ? s.sceneCamera : undefined;
        if (next === phase) return;
        phase = next;
        seen = 0;
        lastFrameId = Math.max(lastFrameId, canvas?.forgeaxFrameProgress?.submitted?.frameId ?? -1);
      };
      cancelFrameWait = () => finish(false);
      win.addEventListener('forgeax:frame-completed', onFrame, capture);
      const timer = setTimeout(() => finish(false), renderFrameTimeoutMs);
      syncFrameCamera();
    });
  }

  function nextLoadingFrame(): Promise<number> {
    return new Promise(resolve => {
      const id = win.requestAnimationFrame(time => {
        cancelLoadingFrame = undefined;
        resolve(time);
      });
      cancelLoadingFrame = () => {
        win.cancelAnimationFrame(id);
        cancelLoadingFrame = undefined;
        resolve(0);
      };
    });
  }

  function waitForLoadingState(ready: () => boolean, onState?: () => void): Promise<void> {
    return new Promise(resolve => {
      checkLoadingReady = () => {
        if (!deps.disposed) {
          onState?.();
          if (!ready()) return;
        }
        checkLoadingReady = undefined;
        resolve();
      };
      checkLoadingReady();
    });
  }

  async function playLoadingTransition(
    next: () => void,
    { status, immediateCover = false, holdAfterCover = false, ready, dive = false, lobby = false, afterReady, warmup }: LoadingTransitionOptions,
  ): Promise<void> {
    if (deps.disposed) return;
    const curtain = slot('loading-screen');
    const minVisibleMs = reducedMotion() ? 0 : MOTION.loadingMinMs;
    let revealAt = win.performance.now() + minVisibleMs;
    const theme = LOADING_PALETTE[Math.floor(Math.random() * LOADING_PALETTE.length)];
    const page = renderLoadingPage(uiCtx, theme, status);
    let progress = 0;
    let shownStatus = status;
    const report = (value: number, stage: string) => {
      if (value < progress) return;
      if (value > progress) page.setProgress(progress = value);
      if (stage !== shownStatus) page.setStatus(shownStatus = stage);
    };
    const scene = lobby ? 'lobby' : dive ? 'dive' : undefined;
    let revealed = false;
    const syncSceneProgress = () => {
      const s = deps.latestState;
      if (!s || s.sceneMode !== scene || s.screen !== (lobby ? 'base' : 'dive')) return;
      const { sceneLoadProgress, sceneReady, sceneLoadStage } = s;
      if (sceneLoadProgress === undefined) {
        if (sceneReady) report(85, status);
      } else if (Number.isFinite(sceneLoadProgress)) {
        report(Math.max(0, Math.min(85, sceneLoadProgress)), sceneLoadStage || status);
      }
    };
    loading = deps.deferRouteRender = true;
    popMotion.resetScope(stage);
    curtain.style.opacity = immediateCover ? '1' : '0';
    curtain.append(page.element);
    show('loading-screen', true);
    renderLocalModals();

    try {
      if (!immediateCover && !await tweenTo(curtain, { opacity: 1 }, MOTION.loadingFadeIn).finished) return;
      if (deps.disposed) return;
      if (holdAfterCover) revealAt = win.performance.now() + minVisibleMs;

      clearModalStack();
      for (const name of ['start-screen', 'hub', 'prep', 'cockpit', 'result-card'] as const) rebuild(name, '', () => {});
      for (const name of ['start-screen', 'hub', 'contracts', 'prep', 'equipment', 'treasure', 'potential', 'cockpit', 'result', 'dive'] as const) show(name, false);
      if (!scene) page.setProgress(25);
      next();
      const readyState = ready ? waitForLoadingState(ready, scene ? syncSceneProgress : undefined) : undefined;
      // Wait for ForgeaX to hand off before issuing deferred resource requests.
      const engineCover = immediateCover && doc.getElementById('forgeax-loading');
      if (engineCover && win.getComputedStyle(engineCover).display !== 'none') {
        while (!deps.disposed && win.getComputedStyle(engineCover).display !== 'none') await nextLoadingFrame();
        revealAt = win.performance.now() + minVisibleMs;
      }
      if (deps.disposed) return;
      if (warmup) await Promise.all([readyState, warmup().then(decodeEquipmentIcons)]);
      else if (readyState) await readyState;
      if (deps.disposed) return;
      const renderStatus = lobby ? 'LOADING // 正在渲染作业平台' : 'LOADING // 正在渲染海底画面';
      const frames = scene && deps.latestState?.sceneReady && deps.latestState.sceneMode === scene
        ? waitForRenderFrames(scene, seen => {
          if (seen === MOTION.renderFrameCount) {
            report(100, lobby ? 'LOADING // 作业平台就绪' : 'LOADING // 作业海域就绪');
          } else {
            report(lobby ? 85 + Math.round(seen * 15 / MOTION.renderFrameCount) : 95, renderStatus);
          }
        }) : undefined;
      if (afterReady) await afterReady();
      if (deps.disposed) return;
      if (!scene) page.setProgress(50);

      const bgImg = applyRouteBackground();
      await waitForBackground(bgImg);
      if (deps.disposed) return;
      if (!scene) page.setProgress(75);
      if (frames && !await frames && !deps.disposed) report(100, renderStatus);
      if (deps.disposed) return;

      deps.deferRouteRender = false;
      render();
      await nextLoadingFrame();
      if (deps.disposed) return;
      await nextLoadingFrame();
      if (deps.disposed) return;

      if (!holdAfterCover && !frames) page.setProgress(100);
      let time = await nextLoadingFrame();
      while (!deps.disposed && time < revealAt) time = await nextLoadingFrame();
      if (deps.disposed) return;
      if (!dive && holdAfterCover) page.setProgress(100);
      await nextLoadingFrame();
      if (deps.disposed) return;
      const fade = MOTION.loadingFadeOut;
      const duration = reducedMotion() ? 0 : fade.duration;
      const reveal = tweenTo(curtain, { opacity: 0 }, { ...fade, duration });
      deps.beginReveal(duration);
      revealed = await reveal.finished;
    } finally {
      cancelFrameWait?.();
      if (!deps.disposed) {
        uiCtx.release(curtain);
        curtain.replaceChildren();
        show('loading-screen', false);
        loading = deps.deferRouteRender = false;
        if (revealed) deps.finishReveal();
        render();
      }
    }
  }

  function cancelSweeps() {
    for (const sweep of [...activeSweeps]) sweep.cancel();
    activeSweeps.clear();
  }
  function dispose() {
    decodedEquipmentIcons.length = 0;
    cancelTweens(slot('loading-screen'));
    cancelLoadingFrame?.();
    cancelFrameWait?.();
    checkLoadingReady?.();
  }
  return { get loading() { return loading; }, playSweepAnimation, playArrowSweep, playDepartSheen,
    nextLoadingFrame, waitForLoadingState, playLoadingTransition, checkLoadingReady() {
      checkLoadingReady?.();
      syncFrameCamera?.();
    },
    cancelSweeps, dispose };
}
