import type { SaveData } from '../../src/logic/save.ts';
import { TREASURE_DRAW_OPTIONS, type TreasureBatch, type TreasureDrawCount } from '../../src/logic/treasure-gacha.ts';
import type { SingleFlightQueue } from './action-queue.ts';
import { renderContractBoard } from './contract-pages.ts';
import type { BasePage, GuideView, State } from './guide-view.ts';
import { waitForBackground, type LoadingTransitionOptions } from './loading-flow.ts';
import type { ModalSpec } from './modal-stack.ts';
import { sampleCubicBezier } from './pop-motion.ts';
import { LOADING_STATUSES } from './registry.ts';
import { createRouteMotion, type RouteDirection, type SpatialRoute } from './spatial-motion.ts';
import { COLORS, MOTION, TREASURE_MOTION } from './tokens.ts';
import { renderTreasureOverlay, renderTreasurePage, updateTreasurePage } from './treasure-page.ts';

export function syncCanvasVisibility(doc: Document, visible: boolean): void {
  const canvas = doc.querySelector<HTMLElement>('#app-shell > canvas#app');
  if (!canvas) return;
  const next = visible ? 'visible' : 'hidden';
  if (canvas.style.visibility !== next) canvas.style.visibility = next;
}

export interface SpatialRouterDeps {
  readonly latestState: State | null;
  readonly disposed: boolean;
  basePage: BasePage;
  deferRouteRender: boolean;
  launching3d: boolean;
  readonly transitionQueue: SingleFlightQueue;
  render(): void;
  post(message: Record<string, unknown>): void;
  pushModal(spec: ModalSpec): boolean;
  prepareEquipment(tab: 'gear' | 'shop'): void;
  cancelEquipmentTweens(): void;
  resetEquipmentMotion(): void;
  applyRouteBackground(): HTMLImageElement;
  syncCanvasVisibility(visible: boolean): void;
  checkLoadingReady(): void;
  cancelSweeps(): void;
  playArrowSweep(el: HTMLElement | null): Promise<boolean>;
  playDepartSheen(el: HTMLElement | null): Promise<boolean>;
  playSweepAnimation(el: HTMLElement | null, frames: Keyframe[], options: KeyframeAnimationOptions): Promise<boolean>;
  waitForLoadingState(ready: () => boolean): Promise<void>;
  nextLoadingFrame(): Promise<number>;
  playLoadingTransition(next: () => void, options: LoadingTransitionOptions): Promise<void>;
  persist(save: SaveData): void;
}

export function createSpatialRouter(
  view: Pick<GuideView, 'uiCtx' | 'slot' | 'win' | 'rebuild' | 'popMotion' | 'reducedMotion' | 'animateHudValueHop'>,
  deps: SpatialRouterDeps,
) {
  const { uiCtx, slot, win, rebuild, popMotion, reducedMotion, animateHudValueHop } = view;
  const {
    transitionQueue, render, post, pushModal, prepareEquipment, cancelEquipmentTweens, resetEquipmentMotion,
    applyRouteBackground, syncCanvasVisibility, checkLoadingReady, cancelSweeps, playArrowSweep, playDepartSheen,
    playSweepAnimation, waitForLoadingState, nextLoadingFrame, playLoadingTransition, persist,
  } = deps;
  let pendingOfferId: string | null = null;
  let rememberedBoardOfferId: string | null = null;
  let rememberedBoardSignature = '';
  let contractRefreshRunId = 0;
  let contractRefreshBusy = false;
  let refreshSpinStartedAt: number | null = null;
  let lastContractsHeaderState: { money: number; tickets: number } | null = null;
  let spatialRouteRunId = 0;
  let spatialBusy = false;
  let spatialFrom: SpatialRoute | null = null;
  let spatialTarget: SpatialRoute | null = null;
  let treasurePage: HTMLElement | null = null;
  let treasureRequest: { previousBatchId: number | undefined; count: TreasureDrawCount; sequence: number } | null = null;
  let treasureRolling = false;
  let treasureBatch: TreasureBatch | null = null;
  let treasureOverlay: HTMLElement | null = null;
  let treasureTimer: number | undefined;
  type ReturnSourceRoute = 'hub' | 'prep';
  type SharedSubPage = 'equipment' | 'potential';
  const subPageReturnRoute: Record<SharedSubPage, ReturnSourceRoute> = {
    equipment: 'hub',
    potential: 'hub',
  };
  const {
    clearContractTrackInlineStyles, clearRouteInlineStyles, animateContractTrackRoll, animateRouteElements,
    cancelTrackRoll, cancelRouteElements,
  } = createRouteMotion(view, () => deps.disposed, runId => runId === spatialRouteRunId);

  const reversingHubEnter = (action: string) => spatialBusy && spatialTarget === 'hub' && deps.basePage === 'hub'
    && (action === 'open-equipment' || action === 'open-contracts' || action === 'open-treasure');
  const reversingPrepEnter = (action: string) => spatialBusy && spatialTarget === 'prep' && deps.basePage === 'prep'
    && (action === 'prep-open-gear' || action === 'prep-open-tools');

  function allowsAction(action: string): boolean {
    return !spatialBusy || action === 'contract-back' || reversingHubEnter(action) || reversingPrepEnter(action);
  }

  function handleAction(action: string, target: HTMLElement): boolean {
    const data = target.dataset;
    if (action === 'open-equipment') {
      if (reversingHubEnter(action)) cancelSpatialTransition();
      subPageReturnRoute.equipment = 'hub';
      void switchSpatialRoute('hub', 'equipment', 'forward');
      return true;
    }
    if (action === 'prep-open-gear' || action === 'prep-open-tools') {
      if (deps.basePage !== 'prep') return true;
      if (reversingPrepEnter(action)) cancelSpatialTransition();
      prepareEquipment(action === 'prep-open-gear' ? 'gear' : 'shop');
      subPageReturnRoute.equipment = 'prep';
      void switchSpatialRoute('prep', 'equipment', 'forward');
      return true;
    }
    if (action === 'open-contracts') {
      if (reversingHubEnter(action)) cancelSpatialTransition();
      if (!reducedMotion()) {
        void playArrowSweep(slot('hub').querySelector<HTMLElement>('.hub-contract-arrows > .pop-vector'));
      }
      void switchSpatialRoute('hub', 'contracts', 'forward');
      return true;
    }
    if (action === 'open-treasure') {
      if (reversingHubEnter(action)) cancelSpatialTransition();
      void switchSpatialRoute('hub', 'treasure', 'forward');
      return true;
    }
    if (deps.basePage === 'treasure' && action === 'treasure-info') {
      if (!treasureRolling && !treasureOverlay) pushModal({ kind: 'treasure-info' });
      return true;
    }
    if (deps.basePage === 'treasure' && (action === 'treasure-draw-single' || action === 'treasure-draw-ten')) {
      startTreasureDraw(action === 'treasure-draw-single' ? 1 : 10);
      return true;
    }
    if (action === 'treasure-continue') {
      continueTreasureReveal();
      return true;
    }
    if (action === 'contract-back') {
      backFromContractPage();
      return true;
    }
    if (action === 'contract-refresh') {
      if (pendingOfferId !== null || contractRefreshBusy || deps.basePage !== 'contracts') return true;
      if (deps.latestState!.refreshTickets === 0) pushModal({ kind: 'contract-feedback', reason: 'tickets' });
      else void refreshContractBoard();
      return true;
    }
    if (action === 'contract-select' && data.offerId && pendingOfferId === null && !contractRefreshBusy) {
      const offer = deps.latestState!.board.find(candidate => candidate.id === data.offerId);
      if (offer && deps.latestState!.company.money >= offer.fee) {
        pendingOfferId = offer.id;
        void selectAndEnterPrep(offer.id);
      } else {
        pushModal({ kind: 'contract-feedback', reason: 'funds' });
      }
      return true;
    }
    if (action === 'contract-depart') {
      const offerId = deps.latestState!.selectedOfferId;
      if (offerId && deps.basePage === 'prep') transitionQueue.enqueue(() => departFromPrep(offerId));
      return true;
    }
    return false;
  }

  function cancelContractRefresh(): void {
    contractRefreshRunId++;
    contractRefreshBusy = false;
    deps.deferRouteRender = false;
    refreshSpinStartedAt = null;
    cancelTrackRoll();
    clearContractTrackInlineStyles();
    checkLoadingReady();
  }

  async function refreshContractBoard(): Promise<void> {
    if (deps.disposed || deps.basePage !== 'contracts' || !deps.latestState) return;
    if (reducedMotion()) {
      rememberedBoardOfferId = null;
      post({ action: 'refresh-board' });
      return;
    }
    const runId = ++contractRefreshRunId;
    contractRefreshBusy = true;
    refreshSpinStartedAt = win.performance.now();
    const refreshIcon = slot('contracts').querySelector<HTMLElement>('.contracts-refresh .pop-btn-icon');
    if (refreshIcon) {
      void playSweepAnimation(refreshIcon, [
        { transform: 'rotate(0deg)' },
        { transform: 'rotate(360deg)' },
      ], { duration: MOTION.contractRefreshSpinMs, easing: MOTION.modalEnter.easing });
    }
    try {
      const left = await animateContractTrackRoll(
        'leave',
        'forward',
        () => !deps.disposed && runId === contractRefreshRunId && deps.basePage === 'contracts',
        true,
      );
      if (!left || deps.disposed || runId !== contractRefreshRunId || deps.basePage !== 'contracts') return;
      const previousBoardSignature = deps.latestState.board.map(offer => offer.id).join('|');
      rememberedBoardOfferId = null;
      deps.deferRouteRender = true;
      post({ action: 'refresh-board' });
      await waitForLoadingState(() =>
        deps.disposed || runId !== contractRefreshRunId || deps.basePage !== 'contracts'
        || deps.latestState?.board.map(offer => offer.id).join('|') !== previousBoardSignature);
      if (deps.disposed || runId !== contractRefreshRunId || deps.basePage !== 'contracts') return;
      deps.deferRouteRender = false;
      render();
      await animateContractTrackRoll(
        'enter',
        'forward',
        () => !deps.disposed && runId === contractRefreshRunId && deps.basePage === 'contracts',
        false,
      );
    } finally {
      if (runId === contractRefreshRunId) {
        contractRefreshBusy = false;
        deps.deferRouteRender = false;
        refreshSpinStartedAt = null;
        clearContractTrackInlineStyles();
      }
    }
  }

  function cancelSpatialTransition(): void {
    spatialRouteRunId++;
    spatialBusy = false;
    spatialFrom = null;
    spatialTarget = null;
    deps.deferRouteRender = false;
    pendingOfferId = null;
    cancelSweeps();
    cancelTrackRoll();
    cancelRouteElements();
    checkLoadingReady();
  }

  function switchSpatialRoute(from: SpatialRoute, to: SpatialRoute, direction: RouteDirection): Promise<void> | void {
    if (deps.disposed || deps.basePage !== from) return;
    cancelContractRefresh();
    if (from === 'treasure' && to !== 'treasure') {
      cancelTreasure();
      renderTreasure(true, deps.latestState);
    }
    if (reducedMotion()) {
      deps.basePage = to;
      render();
      return;
    }
    const runId = ++spatialRouteRunId;
    spatialBusy = true;
    spatialFrom = from;
    spatialTarget = to;
    if (from === 'equipment') cancelEquipmentTweens();
    return (async () => {
      try {
        if (from !== to) {
          const left = await animateRouteElements(from, 'leave', direction, runId, true);
          if (!left) return;
          slot(from).hidden = true;
          clearRouteInlineStyles(from);
          popMotion.resetScope(slot(from));
          deps.basePage = to;
          if (from === 'equipment') resetEquipmentMotion();
          deps.deferRouteRender = true;
          const bgImg = applyRouteBackground();
          await waitForBackground(bgImg);
          if (deps.disposed || runId !== spatialRouteRunId || deps.basePage !== to) return;
          deps.deferRouteRender = false;
          slot(to).style.visibility = 'hidden';
          render();
        }
        await animateRouteElements(to, 'enter', direction, runId, from === to);
      } finally {
        if (runId === spatialRouteRunId) {
          slot(to).style.removeProperty('visibility');
          spatialBusy = false;
          spatialFrom = null;
          spatialTarget = null;
          deps.deferRouteRender = false;
        }
      }
    })();
  }

  async function selectAndEnterPrep(offerId: string): Promise<void> {
    const runId = ++spatialRouteRunId;
    spatialBusy = true;
    spatialFrom = 'contracts';
    spatialTarget = 'prep';
    try {
      if (!reducedMotion()) {
        const arrows = slot('contracts').querySelector<HTMLElement>('.contracts-sign .contract-action-arrows > .pop-vector');
        void playArrowSweep(arrows);
      }
      deps.deferRouteRender = true;
      post({ action: 'select-offer', offerId });
      await waitForLoadingState(() => deps.disposed || runId !== spatialRouteRunId || deps.latestState?.selectedOfferId === offerId || deps.latestState?.alert === 'cannotAfford');
      if (deps.disposed || runId !== spatialRouteRunId) return;
      if (deps.latestState?.selectedOfferId === offerId) {
        pendingOfferId = null;
        if (!reducedMotion()) {
          const left = await animateRouteElements('contracts', 'leave', 'forward', runId, true);
          if (!left) return;
          slot('contracts').hidden = true;
          clearRouteInlineStyles('contracts');
        }
        deps.basePage = 'prep';
        if (!reducedMotion()) {
          const bgImg = applyRouteBackground();
          await waitForBackground(bgImg);
          if (deps.disposed || runId !== spatialRouteRunId) return;
          slot('prep').style.visibility = 'hidden';
        }
        deps.deferRouteRender = false;
        render();
        if (!reducedMotion()) await animateRouteElements('prep', 'enter', 'forward', runId, false);
        return;
      }
      pendingOfferId = null;
      deps.deferRouteRender = false;
      if (deps.latestState?.alert === 'cannotAfford') {
        pushModal({ kind: 'contract-feedback', reason: 'funds' });
      }
      render();
    } finally {
      if (runId === spatialRouteRunId) {
        slot('prep').style.removeProperty('visibility');
        pendingOfferId = null;
        deps.deferRouteRender = false;
        spatialBusy = false;
        spatialFrom = null;
        spatialTarget = null;
      }
    }
  }

  function backFromContractPage() {
    if (transitionQueue.isBusy()) return;
    cancelContractRefresh();
    const equipmentBackTarget = subPageReturnRoute.equipment;
    if (spatialBusy) {
      if (spatialTarget === 'hub') return;
      if (spatialTarget === 'prep' && spatialFrom === 'equipment' && deps.basePage === 'equipment') return;
      if (spatialTarget === 'contracts' && spatialFrom === 'prep' && deps.basePage === 'prep') return;
      const interruptedTarget = spatialTarget;
      const currentBase = deps.basePage;
      cancelSpatialTransition();
      if (interruptedTarget === 'equipment') {
        if (currentBase === 'equipment') {
          void switchSpatialRoute('equipment', equipmentBackTarget, 'backward');
        } else {
          void switchSpatialRoute(equipmentBackTarget, equipmentBackTarget, 'backward');
        }
        return;
      }
      if (interruptedTarget === 'prep') {
        if (currentBase === 'prep') {
          void switchSpatialRoute('prep', 'contracts', 'backward');
        } else {
          void switchSpatialRoute('contracts', 'contracts', 'backward');
        }
        return;
      }
      if (interruptedTarget === 'contracts' || interruptedTarget === 'treasure') {
        if (currentBase === interruptedTarget) {
          void switchSpatialRoute(interruptedTarget, 'hub', 'backward');
        } else {
          void switchSpatialRoute('hub', 'hub', 'backward');
        }
        return;
      }
      return;
    }
    pendingOfferId = null;
    if (deps.basePage === 'equipment') {
      void switchSpatialRoute('equipment', equipmentBackTarget, 'backward');
    } else if (deps.basePage === 'prep') {
      void switchSpatialRoute('prep', 'contracts', 'backward');
    } else if (deps.basePage === 'contracts' || deps.basePage === 'treasure') {
      if (deps.basePage === 'treasure' && treasureOverlay) {
        cancelTreasure();
        render();
      } else {
        void switchSpatialRoute(deps.basePage, 'hub', 'backward');
      }
    }
  }

  async function departFromPrep(offerId: string) {
    const runId = ++spatialRouteRunId;
    if (!reducedMotion()) {
      const prep = slot('prep');
      const arrows = prep.querySelector<HTMLElement>('.prep-depart .contract-action-arrows > .pop-vector');
      const sheen = prep.querySelector<HTMLElement>('.prep-depart-sheen > .pop-vector');
      const [arrowsFinished] = await Promise.all([playArrowSweep(arrows), playDepartSheen(sheen)]);
      if (!arrowsFinished || deps.disposed || runId !== spatialRouteRunId) return;

      const left = await animateRouteElements('prep', 'leave', 'forward', runId, true);
      if (!left || deps.disposed || runId !== spatialRouteRunId) return;
      slot('prep').hidden = true;
      clearRouteInlineStyles('prep');
      popMotion.resetScope(slot('prep'));

      deps.basePage = 'cockpit';
      deps.deferRouteRender = true;
      try {
        const bgImg = applyRouteBackground();
        await waitForBackground(bgImg);
        if (deps.disposed || runId !== spatialRouteRunId) return;
      } finally {
        deps.deferRouteRender = false;
      }
      render();
    } else {
      deps.basePage = 'cockpit';
      render();
    }

    const cockpit = slot('cockpit');
    cockpit.dataset.phase = 'hold';
    await waitForBackground(slot('bg-image') as HTMLImageElement);
    if (deps.disposed || runId !== spatialRouteRunId) return;
    const holdMs = reducedMotion() ? 0 : Math.max(MOTION.cockpitEnterMs, MOTION.cockpitSweepMs) + MOTION.cockpitHoldMs;
    const revealAt = win.performance.now() + holdMs;
    while (!deps.disposed && runId === spatialRouteRunId && win.performance.now() < revealAt) await nextLoadingFrame();
    if (deps.disposed || runId !== spatialRouteRunId) return;
    cockpit.dataset.phase = 'loading';

    const failure: { reason?: 'funds' | 'scene' } = {};
    deps.launching3d = true;
    try {
      await playLoadingTransition(() => {
        syncCanvasVisibility(true);
        post({ action: 'launch', offerId });
      }, {
        status: LOADING_STATUSES.toDive,
        dive: true,
        ready: () => {
          const s = deps.latestState!;
          return (s.screen === 'dive' && (s.sceneReady || s.sceneFailed)) ||
            (s.screen === 'base' && s.alert === 'cannotAfford');
        },
        afterReady: async () => {
          const s = deps.latestState!;
          if (s.screen === 'dive' && s.sceneReady) {
            deps.basePage = 'hub';
            persist(s.save);
            return;
          }
          deps.launching3d = false;
          deps.basePage = 'contracts';
          failure.reason = s.sceneFailed ? 'scene' : 'funds';
          if (s.sceneFailed) {
            post({ action: 'cancel-launch' });
            await waitForLoadingState(() => deps.latestState?.screen === 'base');
          }
        },
      });
    } finally {
      deps.launching3d = false;
    }
    if (!deps.disposed && failure.reason) pushModal({ kind: 'contract-feedback', reason: failure.reason });
  }

  function receive(s: State) {
    if (treasureRequest) {
      const batch = s.treasure.lastBatch;
      if (s.newGameSequence !== treasureRequest.sequence || s.screen !== 'base') {
        treasureRequest = null;
        cancelTreasure();
      } else if (batch && batch.batchId !== treasureRequest.previousBatchId && batch.count === treasureRequest.count) {
        treasureRequest = null;
        if (treasureRolling) {
          treasureBatch = batch;
          if (treasureTimer === undefined) showTreasureRewards();
        }
      }
    }
    if (!spatialBusy && pendingOfferId !== null && deps.basePage === 'contracts') {
      if (s.selectedOfferId === pendingOfferId) {
        pendingOfferId = null;
        deps.basePage = 'prep';
      } else if (s.alert === 'cannotAfford') {
        pendingOfferId = null;
        pushModal({ kind: 'contract-feedback', reason: 'funds' });
      }
    }
  }

  function renderTreasure(base: boolean, s: State | null) {
    const visible = base && deps.basePage === 'treasure' && !!s;
    const container = slot('treasure');
    container.hidden = !visible;
    if (!visible) {
      cancelTreasure();
      return;
    }
    if (!treasurePage) {
      treasurePage = renderTreasurePage(uiCtx, s.company.money, s.refreshTickets);
      container.append(treasurePage);
    }
    treasurePage.inert = !!treasureOverlay;
    updateTreasurePage(treasurePage, s.company.money, s.refreshTickets,
      !!treasureRequest || treasureRolling || !!treasureOverlay, treasureRolling);
  }

  function clearTreasureTimer() {
    if (treasureTimer !== undefined) win.clearTimeout(treasureTimer);
    treasureTimer = undefined;
  }

  function cancelTreasure() {
    clearTreasureTimer();
    treasureRolling = false;
    treasureBatch = null;
    if (treasureOverlay) {
      uiCtx.release(treasureOverlay);
      treasureOverlay.remove();
      treasureOverlay = null;
    }
    if (treasurePage) treasurePage.inert = false;
  }

  function startTreasureDraw(count: TreasureDrawCount) {
    const s = deps.latestState!;
    if (treasureRequest || treasureRolling || treasureOverlay || s.screen !== 'base') return;
    if (s.company.money < TREASURE_DRAW_OPTIONS[count].threshold) {
      pushModal({ kind: 'treasure-threshold', count });
      return;
    }
    treasureRequest = { previousBatchId: s.treasure.lastBatch?.batchId, count, sequence: s.newGameSequence };
    treasureRolling = true;
    if (!reducedMotion()) {
      treasureTimer = win.setTimeout(() => {
        treasureTimer = undefined;
        showTreasureRewards();
      }, TREASURE_MOTION.spinMs);
    }
    render();
    post({ action: 'treasure-draw', count });
  }

  function rejectTreasure(code: unknown) {
    if (!treasureRequest || code !== TREASURE_DRAW_OPTIONS[treasureRequest.count].failure) return;
    const { count } = treasureRequest;
    const showFeedback = treasureRolling;
    treasureRequest = null;
    cancelTreasure();
    if (showFeedback) pushModal({ kind: 'treasure-threshold', count });
    render();
  }

  function showTreasureRewards() {
    if (!treasureBatch) return;
    treasureRolling = false;
    const overlay = renderTreasureOverlay(uiCtx, treasureBatch);
    treasureBatch = null;
    treasureOverlay = overlay;
    slot('treasure').append(overlay);
    const rewards = Array.from(overlay.querySelectorAll<HTMLElement>('[data-treasure-reward]'));
    if (reducedMotion()) {
      for (const reward of rewards) reward.hidden = false;
    } else {
      let next = 0;
      const reveal = () => {
        treasureTimer = undefined;
        rewards[next++].hidden = false;
        if (next < rewards.length) treasureTimer = win.setTimeout(reveal, TREASURE_MOTION.revealMs);
      };
      reveal();
    }
    render();
  }

  function continueTreasureReveal() {
    if (!treasureOverlay) return;
    const hiddenRewards = treasureOverlay.querySelectorAll<HTMLElement>('[data-treasure-reward][hidden]');
    if (hiddenRewards.length) {
      clearTreasureTimer();
      for (const reward of hiddenRewards) reward.hidden = false;
    } else {
      cancelTreasure();
      render();
    }
  }

  function renderContracts(base: boolean, s: State | null) {
    if (!base || deps.basePage !== 'contracts') {
      lastContractsHeaderState = null;
    }
    if (base && deps.basePage === 'contracts' && s) {
      const boardSignature = s.board.map(offer => offer.id).join('|');
      if (boardSignature !== rememberedBoardSignature) {
        rememberedBoardSignature = boardSignature;
        rememberedBoardOfferId = s.selectedOfferId ?? null;
      }
      const prevContractsHeader = lastContractsHeaderState;
      const contractsKey = JSON.stringify([s.board.map(offer => offer.id), s.refreshTickets, s.company.money]);
      const contractsChanged = slot('contracts').getAttribute('data-key') !== contractsKey;
      rebuild('contracts', contractsKey,
        parent => parent.append(renderContractBoard(
          uiCtx, s.board, s.company.money, s.refreshTickets,
          rememberedBoardOfferId, offerId => { rememberedBoardOfferId = offerId; },
        )));
      lastContractsHeaderState = { money: s.company.money, tickets: s.refreshTickets };
      if (contractsChanged && prevContractsHeader) {
        if (s.company.money !== prevContractsHeader.money) {
          const cashEl = slot('contracts').querySelector<HTMLElement>('.contracts-cash .pop-cash-value');
          if (cashEl) animateHudValueHop(cashEl, COLORS.hazardYellow);
        }
        if (s.refreshTickets !== prevContractsHeader.tickets) {
          const ticketEl = slot('contracts').querySelector<HTMLElement>('.contracts-tickets .contracts-ticket-count');
          if (ticketEl) animateHudValueHop(ticketEl, COLORS.accentCyan);
        }
      }
      if (refreshSpinStartedAt !== null) {
        const elapsed = win.performance.now() - refreshSpinStartedAt;
        const remaining = MOTION.contractRefreshSpinMs - elapsed;
        refreshSpinStartedAt = null;
        if (remaining > 16) {
          const progress = Math.min(1, Math.max(0, elapsed / MOTION.contractRefreshSpinMs));
          const startDeg = Math.round(sampleCubicBezier(MOTION.modalEnter.easing, progress) * 360);
          const refreshIcon = slot('contracts').querySelector<HTMLElement>('.contracts-refresh .pop-btn-icon');
          if (refreshIcon && startDeg < 360) {
            void playSweepAnimation(refreshIcon, [
              { transform: `rotate(${startDeg}deg)` },
              { transform: 'rotate(360deg)' },
            ], { duration: remaining, easing: 'ease-out' });
          }
        }
      }
    }
  }

  return {
    allowsAction, handleAction, backFromContractPage, receive, renderContracts, renderTreasure, cancelTreasure, rejectTreasure,
    get spatialBusy() { return spatialBusy; },
    get spatialTarget() { return spatialTarget; },
    cancelContractRefresh, cancelSpatialTransition, clearRouteInlineStyles,
  };
}
