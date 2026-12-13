import type { SoundId } from '../../src/data/sounds.ts';
import type { SaveData } from '../../src/logic/save.ts';
import { validateCarriedLoadout } from '../../src/logic/shell-packs.ts';
import {
  createLobbyCameraTween, isCurrentLobbyRoute, isLobbyFocusRoute, LOBBY_STATIONS, lobbyCameraNow,
  type LobbyCameraTween, type LobbyRoute,
} from '../../src/logic/lobby-camera.ts';
import type { SingleFlightQueue } from './action-queue.ts';
import { renderContractBoard } from './contract-pages.ts';
import type { BasePage, GuideView, State } from './guide-view.ts';
import { waitForBackground, type LoadingTransitionOptions } from './loading-flow.ts';
import type { ModalSpec } from './modal-stack.ts';
import { sampleCubicBezier } from './pop-motion.ts';
import { LOADING_STATUSES } from './registry.ts';
import { createRouteMotion, type RouteDirection, type SpatialRoute } from './spatial-motion.ts';
import { COLORS, MOTION } from './tokens.ts';
import { createPotentialFlow } from './potential-flow.ts';
import { createTreasureFlow } from './treasure-flow.ts';

export function syncCanvasVisibility(doc: Document, visible: boolean): void {
  const canvas = doc.querySelector<HTMLElement>('#app-shell > canvas#app');
  if (!canvas) return;
  const next = visible ? 'visible' : 'hidden';
  if (canvas.style.visibility !== next) canvas.style.visibility = next;
}

const LOBBY_PAGES = ['hub', 'contracts', 'equipment', 'treasure', 'potential', 'prep'] as const;
const lobbyPage = (station: LobbyRoute) => station === 'launch' ? null : station === 'potentialFocus' ? 'potential' : station;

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
  prepareLobbyEquipment(s: State): void;
  cancelEquipmentTweens(): void;
  resetEquipmentMotion(): void;
  applyRouteBackground(): HTMLImageElement;
  syncCanvasVisibility(visible: boolean): void;
  checkLoadingReady(): void;
  cancelSweeps(): void;
  fadeLobbyMusic(durationMs: number): void;
  revealLobbyMusic(page: BasePage): void;
  playArrowSweep(el: HTMLElement | null): Promise<boolean>;
  playDepartSheen(el: HTMLElement | null): Promise<boolean>;
  playSweepAnimation(el: HTMLElement | null, frames: Keyframe[], options: KeyframeAnimationOptions): Promise<boolean>;
  waitForLoadingState(ready: () => boolean): Promise<void>;
  nextLoadingFrame(): Promise<number>;
  playLoadingTransition(next: () => void, options: LoadingTransitionOptions): Promise<void>;
  persist(save: SaveData): void;
}

export function createSpatialRouter(
  view: Pick<GuideView, 'uiCtx' | 'slot' | 'show' | 'win' | 'rebuild' | 'popMotion' | 'reducedMotion' | 'animateHudValueHop'>,
  deps: SpatialRouterDeps,
) {
  const { uiCtx, slot, show, win, rebuild, popMotion, reducedMotion, animateHudValueHop } = view;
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
  let lobbyStationSeq = 0;
  let lobbyStation: LobbyRoute | null = null;
  let lobbyTween: LobbyCameraTween | null = null;
  let lobbyTimer: number | undefined;
  let lobbyPendingLaunch = false;
  let lobbyEquipmentPrepared = false;
  const lobbyLeaving = new Set<(typeof LOBBY_PAGES)[number]>();
  let lobbyReturning = false;
  let holdingLobbyMusic = false;
  let lobbyOfferId: string | null = null;
  const treasure = createTreasureFlow(view, deps);
  const potential = createPotentialFlow(view, deps);
  const playSfx = (id: SoundId) => (uiCtx as typeof uiCtx & { playSfx?: (id: SoundId) => void }).playSfx?.(id);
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
    && (action === 'open-equipment' || action === 'open-contracts' || action === 'open-treasure' || action === 'open-potential');
  const reversingPrepEnter = (action: string) => spatialBusy && spatialTarget === 'prep' && deps.basePage === 'prep'
    && (action === 'prep-open-gear' || action === 'prep-open-tools' || action === 'prep-open-potential');

  function allowsAction(action: string): boolean {
    return !spatialBusy || action === 'contract-back' || reversingHubEnter(action) || reversingPrepEnter(action);
  }

  function handleAction(action: string, target: HTMLElement): boolean {
    const data = target.dataset;
    if (action === 'open-equipment') {
      if (reversingHubEnter(action)) cancelSpatialTransition();
      prepareEquipment('gear');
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
    if (action === 'open-potential' || action === 'prep-open-potential') {
      const source = action === 'open-potential' ? 'hub' : 'prep';
      if (deps.basePage !== source) return true;
      if (reversingHubEnter(action) || reversingPrepEnter(action)) cancelSpatialTransition();
      potential.reset();
      subPageReturnRoute.potential = source;
      if (!deps.disposed) playSfx('force-field-004');
      void switchSpatialRoute(source, 'potential', 'forward');
      return true;
    }
    if (treasure.handleAction(action) || potential.handleAction(action)) return true;
    if (action === 'contract-info' && deps.basePage === 'contracts') {
      pushModal({ kind: 'contract-info' });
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
      if (offerId && deps.basePage === 'prep') {
        const issue = validateCarriedLoadout(deps.latestState!.company.equipment.carried.map(item => item?.key ?? null));
        if (issue) {
          pushModal({ kind: 'loadout-feedback', issue });
          return true;
        }
        playSfx('ui-confirm');
        transitionQueue.enqueue(() => departFromPrep(offerId));
      }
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

  function hideLobbyPage(page: (typeof LOBBY_PAGES)[number]): void {
    show(page, false);
    clearRouteInlineStyles(page);
    popMotion.resetScope(slot(page));
  }

  function cancelSpatialTransition(): void {
    resetSpatialTransition(false);
  }

  function resetSpatialTransition(keepPreparedEquipment: boolean): void {
    spatialRouteRunId++;
    holdingLobbyMusic = false;
    spatialBusy = false;
    spatialFrom = null;
    spatialTarget = null;
    deps.deferRouteRender = false;
    pendingOfferId = null;
    lobbyPendingLaunch = false;
    if (lobbyEquipmentPrepared && !keepPreparedEquipment) {
      lobbyEquipmentPrepared = false;
      show('equipment', false);
      slot('equipment').style.removeProperty('visibility');
      slot('equipment').style.removeProperty('opacity');
    }
    if (lobbyTimer !== undefined) {
      win.clearTimeout(lobbyTimer);
      lobbyTimer = undefined;
    }
    cancelSweeps();
    cancelTrackRoll();
    for (const page of lobbyLeaving) show(page, false);
    cancelRouteElements();
    for (const page of lobbyLeaving) hideLobbyPage(page);
    lobbyLeaving.clear();
    checkLoadingReady();
  }

  function receiveLobbyStation(s: State): boolean {
    if (!s.lobbyStationSeq || s.lobbyStationSeq === lobbyStationSeq) return false;
    lobbyStationSeq = s.lobbyStationSeq;
    lobbyStation = LOBBY_STATIONS[s.lobbyStationIndex!] ?? null;
    lobbyTween = null;
    const deferred = deps.deferRouteRender;
    cancelSpatialTransition();
    deps.deferRouteRender = deferred;
    cancelContractRefresh();
    treasure.cancel();
    potential.reset();
    subPageReturnRoute.equipment = 'hub';
    subPageReturnRoute.potential = 'hub';
    slot('potential').style.removeProperty('--fx-potential-focus-time');
    const page = lobbyStation && lobbyPage(lobbyStation);
    for (const route of LOBBY_PAGES) {
      show(route, !deferred && route === page);
      clearRouteInlineStyles(route);
      slot(route).style.removeProperty('visibility');
      slot(route).inert = false;
    }
    deps.basePage = page ?? 'start';
    if (lobbyStation === 'potentialFocus') potential.handleAction('potential-focus');
    return true;
  }

  function getLobbyOffer(s: State) {
    return s.lobbyPreview
      ? s.board.find(offer => offer.id === lobbyOfferId) ?? s.board[0]
      : s.board.find(offer => offer.id === s.selectedOfferId);
  }

  function handleLobbyAction(action: string, target: HTMLElement): void {
    if (lobbyDepartureLocked()) return;
    const station = lobbyTween?.toStation ?? lobbyStation;
    if (action === 'contract-back') { backFromLobby(); return; }
    if (action === 'open-contracts' && station === 'hub' && !slot('hub').hidden) {
      switchLobbyRoute('contracts', false, target.querySelector<HTMLElement>('.hub-contract-arrows > .pop-vector'));
      return;
    }
    if (action === 'potential-focus' && (station === 'potential' || station === 'potentialFocus') && !slot('potential').hidden) {
      switchLobbyRoute(station === 'potential' ? 'potentialFocus' : 'potential', station === 'potentialFocus');
      return;
    }
    if (spatialBusy || lobbyPendingLaunch || !station) return;
    const state = deps.latestState!;
    if (action === 'open-equipment' || action === 'prep-open-gear' || action === 'prep-open-tools') {
      if (station !== 'hub' && station !== 'prep') return;
      prepareEquipment(action === 'prep-open-tools' ? 'shop' : 'gear');
      subPageReturnRoute.equipment = station;
      switchLobbyRoute('equipment');
    } else if (action === 'open-potential' || action === 'prep-open-potential') {
      if (station !== 'hub' && station !== 'prep') return;
      subPageReturnRoute.potential = station;
      potential.reset();
      switchLobbyRoute('potential');
    } else if (action === 'open-treasure') {
      switchLobbyRoute('treasure');
    } else if (action === 'contract-select' && station === 'contracts' && !contractRefreshBusy && pendingOfferId === null) {
      const offer = state.board.find(entry => entry.id === target.dataset.offerId);
      if (!offer || state.company.money < offer.fee) {
        pushModal({ kind: 'contract-feedback', reason: 'funds' });
        return;
      }
      const arrows = target.querySelector<HTMLElement>('.contract-action-arrows > .pop-vector');
      if (state.lobbyPreview) {
        lobbyOfferId = offer.id;
        playSfx('ui-contract-stamp');
        switchLobbyRoute('prep', false, arrows);
      } else {
        void playLobbySweep(arrows);
        pendingOfferId = offer.id;
        post({ action: 'select-offer', offerId: offer.id });
      }
    } else if (action === 'contract-info' && station === 'contracts') {
      pushModal({ kind: 'contract-info' });
    } else if (action === 'contract-refresh' && station === 'contracts') {
      if (!state.refreshTickets) pushModal({ kind: 'contract-feedback', reason: 'tickets' });
      else void refreshContractBoard();
    } else if (action === 'contract-depart' && station === 'prep') {
      const offerId = state.selectedOfferId;
      if (!state.lobbyPreview) {
        if (!offerId) return;
        const issue = validateCarriedLoadout(state.company.equipment.carried.map(item => item?.key ?? null));
        if (issue) {
          pushModal({ kind: 'loadout-feedback', issue });
          return;
        }
        playSfx('ui-confirm');
      }
      const runId = ++spatialRouteRunId;
      lobbyPendingLaunch = true;
      void playLobbySweep(target.querySelector<HTMLElement>('.contract-action-arrows > .pop-vector')).then(finished => {
        if (deps.disposed || runId !== spatialRouteRunId || !lobbyPendingLaunch) return;
        lobbyPendingLaunch = false;
        if (finished) switchLobbyRoute('launch');
      });
    } else if (station === 'treasure') {
      treasure.handleAction(action);
    } else if (station === 'potential' || station === 'potentialFocus') {
      potential.handleAction(action);
    }
  }

  async function playLobbySweep(arrows: HTMLElement | null): Promise<boolean> {
    try {
      return await playArrowSweep(arrows);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return false;
      throw error;
    }
  }

  function lobbyDepartureLocked(): boolean {
    return lobbyPendingLaunch || (spatialBusy && lobbyTween?.toStation === 'launch') || transitionQueue.isBusy();
  }

  function canRenderLobbyPage(): boolean {
    return !spatialBusy || spatialTarget === deps.basePage;
  }

  function backFromLobby(launchOnly = false): boolean {
    if (lobbyDepartureLocked()) return true;
    const station = lobbyTween?.toStation ?? lobbyStation;
    if (!station || (launchOnly && station !== 'launch')) return false;
    if (treasure.handleBack()) return true;
    if (spatialBusy && lobbyTween) {
      if (!lobbyReturning) switchLobbyRoute(lobbyTween.fromStation, true);
      return true;
    }
    const back: Partial<Record<LobbyRoute, LobbyRoute>> = {
      contracts: 'hub', equipment: subPageReturnRoute.equipment, treasure: 'hub',
      potential: subPageReturnRoute.potential, potentialFocus: 'potential', prep: 'contracts', launch: 'prep',
    };
    if (station === 'hub') return false;
    switchLobbyRoute(back[station]!, true);
    return true;
  }

  function switchLobbyRoute(to: LobbyRoute, returning = false, arrows: HTMLElement | null = null): void {
    if (!lobbyStation || deps.disposed) return;
    const startMs = lobbyCameraNow(win.performance);
    const route = createLobbyCameraTween(lobbyStation, to, startMs, lobbyTween);
    if (!route) return;
    const instant = reducedMotion() && to !== 'launch';
    const tween = instant ? { ...route, durationMs: 0 } : route;
    lobbyTween = tween;
    lobbyReturning = returning;
    const endMs = startMs + tween.durationMs;
    const page = lobbyPage(to);
    const direction = returning ? 'backward' : 'forward';
    if (contractRefreshBusy) cancelContractRefresh();
    resetSpatialTransition(page === 'equipment');
    const runId = spatialRouteRunId;
    const current = () => !deps.disposed && isCurrentLobbyRoute(runId, to, spatialRouteRunId, lobbyTween?.toStation ?? null);
    spatialBusy = true;
    spatialTarget = page;
    const fromPage = lobbyPage(tween.fromStation);
    const changesMusic = to !== 'launch' && (fromPage === 'prep') !== (page === 'prep');
    holdingLobbyMusic = changesMusic;
    if (changesMusic) deps.fadeLobbyMusic(instant ? 0 : 600);
    if (fromPage !== page) {
      if (page === 'potential') playSfx('force-field-004');
      else if (fromPage === 'potential') playSfx('force-field-003');
    }
    post({ action: 'lobby-camera', target: to, startMs, stationSeq: lobbyStationSeq, instant });
    function settle() {
      if (!current()) return;
      for (const route of LOBBY_PAGES) show(route, route === page);
      cancelTrackRoll();
      cancelRouteElements();
      lobbyLeaving.clear();
      for (const route of LOBBY_PAGES) {
        clearRouteInlineStyles(route);
        slot(route).style.removeProperty('visibility');
        slot(route).inert = false;
      }
      lobbyStation = to;
      lobbyTween = null;
      spatialBusy = false;
      spatialTarget = null;
      lobbyTimer = undefined;
      deps.basePage = page ?? 'start';
      render();
    }
    if (isLobbyFocusRoute(tween.fromStation, to)) {
      slot('potential').style.setProperty('--fx-potential-focus-time', `${tween.durationMs}ms`);
      if (to === 'potentialFocus') potential.handleAction('potential-focus');
      else potential.handleBack();
      if (instant) settle();
      else lobbyTimer = win.setTimeout(settle, Math.max(0, endMs - lobbyCameraNow(win.performance)));
      return;
    }
    if (!reducedMotion() && arrows) void playLobbySweep(arrows);
    if (tween.fromStation === 'treasure') treasure.cancel();
    if (tween.fromStation === 'equipment') cancelEquipmentTweens();
    syncLobbyInteraction();
    for (const from of LOBBY_PAGES) {
      if (from === page || slot(from).hidden) continue;
      lobbyLeaving.add(from);
      void animateRouteElements(from, 'leave', direction, runId, true).then(() => {
        if (!current() || !lobbyLeaving.delete(from)) return;
        hideLobbyPage(from);
      });
    }
    if (to === 'launch') {
      const coverStart = endMs - MOTION.loadingFadeIn.duration;
      lobbyTimer = win.setTimeout(() => {
        if (!current()) return;
        lobbyTimer = undefined;
        const stationSeq = lobbyStationSeq;
        if (!deps.latestState!.lobbyPreview) {
          const offerId = deps.latestState!.selectedOfferId!;
          transitionQueue.enqueue(() => launchDive(offerId, stationSeq));
          return;
        }
        transitionQueue.enqueue(() => playLoadingTransition(() => {
          post({ action: 'lobby-preview-reset', stationSeq });
        }, {
          status: LOADING_STATUSES.toDive,
          holdAfterCover: true,
          ready: () => lobbyStationSeq !== stationSeq && lobbyStation === 'hub',
        }));
      }, Math.max(0, coverStart - lobbyCameraNow(win.performance)));
      return;
    }
    const enterMs = page === 'contracts' && !changesMusic ? MOTION.routeRailEnter.duration : MOTION.routeEnter.duration;
    if (page === 'equipment' && (lobbyEquipmentPrepared || slot(page).hidden)) prepareHiddenEquipment();
    function enter() {
      if (!current()) return;
      if (!page) return;
      const target = slot(page);
      const prepared = page === 'equipment' && lobbyEquipmentPrepared;
      if (prepared) {
        lobbyEquipmentPrepared = false;
        target.style.removeProperty('opacity');
      }
      const fromCurrent = !prepared && !target.hidden;
      deps.basePage = page;
      if (!fromCurrent) target.style.visibility = 'hidden';
      target.hidden = false;
      if (!prepared) render();
      if (reducedMotion()) {
        target.style.removeProperty('visibility');
      } else if (prepared) {
        const remaining = Math.max(1, endMs - lobbyCameraNow(win.performance));
        void animateRouteElements(page, 'enter', direction, runId, false, remaining);
      } else {
        const previous = new Set(target.getAnimations({ subtree: true }));
        void animateRouteElements(page, 'enter', direction, runId, fromCurrent);
        const remaining = Math.max(1, endMs - lobbyCameraNow(win.performance));
        // Fit the route animations to the camera deadline, including any stagger.
        for (const animation of target.getAnimations({ subtree: true })) {
          if (previous.has(animation) || !animation.effect) continue;
          const endTime = animation.effect.getComputedTiming().endTime as number;
          animation.playbackRate = Math.max(1, endTime / remaining);
        }
      }
      if (changesMusic) {
        deps.revealLobbyMusic(page);
        holdingLobbyMusic = false;
      }
      const remaining = endMs - lobbyCameraNow(win.performance);
      if (remaining <= 0) settle();
      else lobbyTimer = win.setTimeout(settle, remaining);
    }
    const wait = reducedMotion() ? 0 : endMs - enterMs - lobbyCameraNow(win.performance);
    if (wait > 0) lobbyTimer = win.setTimeout(enter, wait);
    else enter();
  }
  function prepareHiddenEquipment(): void {
    const target = slot('equipment');
    if (!lobbyEquipmentPrepared) {
      target.style.visibility = 'hidden';
      target.style.opacity = '0';
      target.inert = true;
      lobbyEquipmentPrepared = true;
    }
    show('equipment', true);
    deps.prepareLobbyEquipment(deps.latestState!);
  }

  function syncLobbyInteraction(): void {
    if (!spatialBusy && lobbyStation === 'hub' && deps.basePage === 'hub' && slot('equipment').hidden) {
      prepareEquipment('gear');
      prepareHiddenEquipment();
    }
    if (!spatialBusy || (lobbyTween && isLobbyFocusRoute(lobbyTween.fromStation, lobbyTween.toStation))) return;
    for (const route of LOBBY_PAGES) {
      slot(route).inert = !(route === 'hub' && spatialTarget === 'hub');
    }
  }

  function switchSpatialRoute(from: SpatialRoute, to: SpatialRoute, direction: RouteDirection): Promise<void> | void {
    if (deps.disposed || deps.basePage !== from) return;
    cancelContractRefresh();
    if (from === 'treasure' && to !== 'treasure') {
      treasure.cancel();
      treasure.render(true, deps.latestState);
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
          if (to === 'contracts' && deps.basePage === 'contracts') render();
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
        if (!deps.disposed) playSfx('ui-contract-stamp');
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
    if (deps.basePage === 'potential' && potential.handleBack()) return;
    if (spatialBusy) {
      if (spatialTarget === 'hub') return;
      if (spatialTarget === 'prep' && spatialFrom === deps.basePage
        && (spatialFrom === 'equipment' || spatialFrom === 'potential')) return;
      if (spatialTarget === 'contracts' && spatialFrom === 'prep' && deps.basePage === 'prep') return;
      const interruptedTarget = spatialTarget;
      const currentBase = deps.basePage;
      cancelSpatialTransition();
      if (interruptedTarget === 'equipment' || interruptedTarget === 'potential') {
        const source = subPageReturnRoute[interruptedTarget];
        if (interruptedTarget === 'potential' && !deps.disposed) playSfx('force-field-003');
        void switchSpatialRoute(currentBase === interruptedTarget ? interruptedTarget : source, source, 'backward');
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
    if (deps.basePage === 'equipment' || deps.basePage === 'potential') {
      if (deps.basePage === 'potential' && !deps.disposed) playSfx('force-field-003');
      void switchSpatialRoute(deps.basePage, subPageReturnRoute[deps.basePage], 'backward');
    } else if (deps.basePage === 'prep') {
      void switchSpatialRoute('prep', 'contracts', 'backward');
    } else if (deps.basePage === 'contracts' || deps.basePage === 'treasure') {
      if (treasure.handleBack()) return;
      void switchSpatialRoute(deps.basePage, 'hub', 'backward');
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

    await launchDive(offerId);
  }

  async function launchDive(offerId: string, stationSeq?: number) {
    const failure: { reason?: 'funds' | 'scene' } = {};
    deps.launching3d = true;
    try {
      await playLoadingTransition(() => {
        syncCanvasVisibility(true);
        post({ action: 'launch', offerId, warmup: true });
      }, {
        status: LOADING_STATUSES.toDive,
        dive: true,
        ready: () => {
          const s = deps.latestState!;
          return (s.screen === 'dive' && ((s.sceneMode === 'dive' && s.sceneReady) || s.sceneFailed)) ||
            (s.screen === 'base' && s.alert === 'cannotAfford');
        },
        afterReady: async () => {
          const s = deps.latestState!;
          if (s.screen === 'dive' && s.sceneMode === 'dive' && s.sceneReady) {
            if (stationSeq !== undefined) {
              cancelSpatialTransition();
              deps.deferRouteRender = true;
              lobbyTween = null;
            }
            deps.basePage = 'hub';
            persist(s.save);
            return;
          }
          deps.launching3d = false;
          deps.basePage = 'contracts';
          failure.reason = s.sceneFailed ? 'scene' : 'funds';
          if (s.sceneFailed) {
            post({ action: 'cancel-launch' });
            await waitForLoadingState(() => deps.latestState?.screen === 'base' &&
              (stationSeq === undefined || (deps.latestState.sceneMode === 'lobby' && deps.latestState.sceneReady)));
          } else if (stationSeq !== undefined) {
            post({ action: 'lobby-camera-reset', stationSeq });
            await waitForLoadingState(() => lobbyStationSeq !== stationSeq && lobbyStation === 'hub');
          }
        },
      });
    } finally {
      deps.launching3d = false;
    }
    if (!deps.disposed && failure.reason) pushModal({ kind: 'contract-feedback', reason: failure.reason });
  }

  function receive(s: State) {
    treasure.receive(s);
    if (!spatialBusy && pendingOfferId !== null && deps.basePage === 'contracts') {
      if (s.selectedOfferId === pendingOfferId) {
        pendingOfferId = null;
        if (s.sceneMode === 'lobby') {
          playSfx('ui-contract-stamp');
          switchLobbyRoute('prep');
        } else deps.basePage = 'prep';
      } else if (s.alert === 'cannotAfford') {
        pendingOfferId = null;
        pushModal({ kind: 'contract-feedback', reason: 'funds' });
      }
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
    allowsAction, handleAction, backFromContractPage, receive, renderContracts,
    receiveLobbyStation, handleLobbyAction, backFromLobby, getLobbyOffer, syncLobbyInteraction,
    lobbyDepartureLocked, canRenderLobbyPage, get holdingLobbyMusic() { return holdingLobbyMusic; },
    get lobbyStation() { return lobbyTween?.toStation ?? lobbyStation; },
    renderTreasure: treasure.render, cancelTreasure: treasure.cancel, rejectTreasure: treasure.reject,
    renderPotential: potential.render, rejectPotential: potential.reject,
    get spatialBusy() { return spatialBusy; },
    get spatialTarget() { return spatialTarget; },
    cancelContractRefresh, cancelSpatialTransition, clearRouteInlineStyles,
  };
}
