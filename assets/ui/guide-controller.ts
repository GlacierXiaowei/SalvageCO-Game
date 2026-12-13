import { createTutorialFlowController } from './tutorial-flow-controller.ts';
import { previewParams } from '../shared/preview-route.ts';
import type { GameHost } from '@forgeax/engine/app';
import { mountUi, type UiAsset, type UiInstance } from '@forgeax/engine/ui';
import { encodeBase64 } from '@forgeax/engine/types';
import { FREIGHTER_PREVIEW_X } from '../../src/data/room-modules.ts';
import type { SoundId } from '../../src/data/sounds.ts';
import { ZH } from '../../src/data/zh.ts';
import { parseSave, type SaveData } from '../../src/logic/save.ts';
import { validateCarriedLoadout } from '../../src/logic/shell-packs.ts';
import { createSingleFlightQueue } from './action-queue.ts';
import { loadUserSettings, parseUserSettings, platformStore, saveUserSettings, type SaveStore } from './save-store.ts';
import { clearEquipmentDraft, createEquipmentPageState, syncEquipmentTransactions } from './equipment-pages.ts';
import { createContractGuideTracker, renderCockpitPage, renderDivePrep } from './contract-pages.ts';
import { renderHubPage } from './hub-pages.ts';
import { renderStartPage, type SettingsAudioControls, type SettingsGraphicsControls } from './start-pages.ts';
import { vectorPath } from './components.ts';
import { applyDesignTokens, COLORS, STROKES, chamferPolygonPath } from './tokens.ts';
import { BG_PLATES, LOADING_STATUSES, applyBgPlate } from './registry.ts';
import { createGuideView, type BasePage, type GuideView, type State } from './guide-view.ts';
import { createShowcase } from './showcase.ts';
import { createDiveResult } from './dive-result.ts';
import { createDiveHud, syncHurtFlash } from './dive-hud.ts';
import { createLoadingFlow } from './loading-flow.ts';
import { createEquipmentView } from './equipment-view.ts';
import { createModalStack, type ModalEntry } from './modal-stack.ts';
import { createSpatialRouter, syncCanvasVisibility } from './spatial-router.ts';
import { createGuideBgm, type BgmAssets } from './bgm-player.ts';
export async function createGuideUi(
  asset: UiAsset,
  host: Pick<GameHost, 'uiRoot' | 'controlMode' | 'port' | 'presentationPort'>,
  store?: SaveStore,
  hydrateDeferredSvg?: () => Promise<void>,
  music?: BgmAssets,
): Promise<UiInstance> {
  const uiRoot = host.uiRoot;
  if (!uiRoot) throw new Error('Salvage UI requires frontend root');
  const port = host.presentationPort ?? host.port;
  const post = (message: Record<string, unknown>) => port?.postMessage({ channel: 'salvage/ui', ...message });
  let latestState: State | null = null;
  let basePage: BasePage = 'start';
  let launching3d = false;
  let deferRouteRender = false;
  let diving = false;
  let resultCurtainCovered = false;
  let prevScreen: State['screen'] | null = null;
  const contractGuide = createContractGuideTracker(post);
  const equipmentPage = createEquipmentPageState();
  const transitionQueue = createSingleFlightQueue();
  const result = mountUi(asset, {
    root: uiRoot,
    layer: 50,
    onAction(action, event) {
      if (transitionQueue.isBusy()) return;
      const lobby = wantLobbyPreview || latestState?.sceneMode === 'lobby';
      if ((!lobby && !router.allowsAction(action)) || (lobby && router.lobbyDepartureLocked())) return;
      const target = (event.target as Element).closest<HTMLElement>('[data-ui-action]')!;
      const top = topModal();
      if (!top && modals.leavingHubMenu) return;
      if (top && (top.element.dataset.modalPhase !== 'open' || !top.panel.contains(target))) return;
      if (lobby && !(top && action === 'menu-start' && !wantLobbyPreview)) {
        if (top && action === 'menu-start') modals.escape(top);
        else if (top) {
          if (action === 'close-modal') onModalClose(top.spec.kind);
          modals.handleAction(action, target);
        } else if (!router.spatialBusy && router.lobbyStation === 'hub'
          && (action === 'hub-menu' || action === 'open-profile')) modals.handleAction(action, target);
        else router.handleLobbyAction(action, target);
        return;
      }
      if (!top && slot('inventory').contains(target) && slot('inventory').inert) return;
      if (action === 'open-map' || action === 'close-map') {
        if (diving && !top && !showcaseOpen) post({ action });
        return;
      }
      const data = target.dataset;
      if (action === 'menu-enter') { enterHub(false); return; }
      if (top && action === 'menu-new-confirm') { enterHub(true, top, data.mode); return; }
      if (top && action === 'menu-start') {
        transitionQueue.enqueue(async () => {
          if (await leaveModal(top)) {
            await playLoadingTransition(() => {
              basePage = 'start';
              post({ action: 'leave-lobby' });
            }, { status: LOADING_STATUSES.toStart, ready: () => latestState?.sceneMode === 'none' });
          }
        });
        return;
      }
      if (handleInventoryAction(action, target)) return;
      if (top && action === 'close-modal') onModalClose(top.spec.kind);
      if (modals.handleAction(action, target)) return;
      if (action === 'toggle-showcase') { showcaseOpen = !showcaseOpen; renderLocalModals(); return; }
      if (action === 'showcase-feedback') { updateShowcase(target); return; }
      if (action === 'open-equipment' && basePage === 'hub') {
        clearEquipmentDraft(equipmentPage);
        equipmentPage.tab = 'gear';
      }
      if (router.handleAction(action, target)) return;
      if (action === 'result-next') {
        if (diveResult.isIntroPlaying()) {
          diveResult.skipIntro();
        } else {
          playSfx('ui-confirm');
          diveResult.next();
        }
      }
      else if (action === 'accept') post({ action, contract: data.contract });
      else if (action === 'launch') transitionQueue.enqueue(async () => {
        launching3d = true;
        try {
          await playLoadingTransition(() => {
            syncCanvasVisibility(doc, true);
            post({ action, contract: data.contract, warmup: true });
          }, {
            status: LOADING_STATUSES.toDive,
            dive: true,
            ready: () => !!latestState &&
              ((latestState.screen === 'dive' && (latestState.sceneReady || latestState.sceneFailed)) ||
               (latestState.screen === 'base' && !!latestState.alert) ||
               latestState.screen === 'result'),
          });
        } finally {
          launching3d = false;
        }
      });
      else if (action === 'upgrade') post({ action, id: data.id });
      else if (action === 'repay') post({ action, amount: Number(data.amount) });
      else if (action === 'drop' || action === 'safety-store') post({ action, index: Number(data.index) });
      else if (action === 'panel') post({ action, panel: data.panel });
      else if (action === 'base') {
        playSfx('ui-confirm');
        transitionQueue.enqueue(() => playLoadingTransition(() => {
          diveHud.cancelExit();
          resultCurtainCovered = false;
          diveResult.leave();
          basePage = 'hub';
          post({ action });
        }, { status: LOADING_STATUSES.returnHub, lobby: true, ready: lobbyReady }));
      }
      else if (action === 'kit' || action === 'close' || action === 'toggle-bag') {
        post({ action });
      }
    },
  });
  if (!result.ok) throw result.error;
  const svgUrls = new Map<string, string>();
  const streamedSvg = Object.entries(asset.resources ?? {}).flatMap(([path, resource]) =>
    resource.mediaType === 'image/svg+xml' && 'url' in resource ? [{ path, previous: resource.url }] : []);
  const mounted: UiInstance = {
    ...result.value,
    resourceUrl(reference) {
      const [path, fragment] = reference.split('#', 2);
      const url = svgUrls.get(path);
      return url === undefined ? result.value.resourceUrl(reference)
        : { ok: true, value: fragment === undefined ? url : url + '#' + fragment };
    },
  };
  const hydrateAndRefreshSvg = hydrateDeferredSvg && (async () => {
    await hydrateDeferredSvg();
    if (mounted.signal.aborted) return;
    const replacements = new Map<string, string>();
    for (const { path, previous } of streamedSvg) {
      const resource = asset.resources![path];
      if (!('bytes' in resource)) continue;
      const url = `data:${resource.mediaType};base64,${encodeBase64(resource.bytes)}`;
      svgUrls.set(path, url);
      replacements.set(previous, url);
    }
    for (const img of mounted.host.shadowRoot!.querySelectorAll('img[src]')) {
      const src = img.getAttribute('src')!;
      const [url, fragment] = src.split('#', 2);
      const replacement = replacements.get(url);
      if (replacement !== undefined) img.setAttribute('src', fragment === undefined ? replacement : replacement + '#' + fragment);
    }
  });
  applyDesignTokens(mounted.host);

  const view: GuideView = createGuideView(mounted, uiRoot, () => loadingFlow.loading);
  const { shadow, doc, win, uiCtx, slot, text, show, rebuild, resolveUrl, popMotion, stageObserver } = view;
  const diveResult = createDiveResult(view, {
    onSlamImpact(outcome) {
      if (disposed || latestState?.screen !== 'result') return;
      post({ action: 'result-vfx', outcome });
    },
    onCurtainCovered() {
      if (disposed || latestState?.screen !== 'result') return;
      resultCurtainCovered = true;
      post({ action: 'result-release-scene' });
      applyRouteBackground();
    },
    onSkipHudExit() {
      if (diveHud.isExiting()) {
        diveHud.cancelExit();
        show('dive', false);
      }
    },
  });
  const combatOverlay=shadow.querySelector<HTMLElement>('.combat-lab-overlay')!;
  const combatAction=combatOverlay.querySelector<HTMLElement>('[data-combat-action]')!;
  const combatLabel=combatOverlay.querySelector<HTMLElement>('[data-combat-label]')!;
  const combatBar=combatOverlay.querySelector<HTMLElement>('[data-combat-bar]')!;
  const combatHit=combatOverlay.querySelector<HTMLElement>('[data-combat-hit]')!;
  combatHit.hidden = true;
  const combatHurt=combatOverlay.querySelector<HTMLElement>('[data-combat-hurt]')!;
  const combatStun=combatOverlay.querySelector<HTMLElement>('[data-combat-stun]')!;
  const combatStunVeil=combatOverlay.querySelector<HTMLElement>('[data-combat-stun-veil]')!;
  let lastHurtAt=-10;
  let combatBarRatio = 0;
  let combatBarColor: string = COLORS.hazardYellow;
  let lastCombatBarKey = '';
  uiCtx.draw(combatBar, (w, h) => {
    const outline = chamferPolygonPath(w, h, 7);
    const pad = 5;
    const fillH = h - pad * 2;
    const fillWidth = (w - pad * 2 - 4) * combatBarRatio;
    const tip = Math.min(8, fillWidth / 2);
    const cut = Math.min(4, fillWidth - tip, fillH);
    const fill = fillWidth > 0 ? vectorPath(
      `M${pad} ${pad} h${fillWidth} l${-tip} ${fillH} H${pad + cut} l${-cut} ${-cut} Z`,
      combatBarColor,
    ) : '';
    return {
      stroke: STROKES.detail,
      markup: vectorPath(outline, COLORS.darkTrack, COLORS.darkCooldownStroke, STROKES.detail) + fill,
    };
  });

  const searchParams = previewParams(win.location.search);
  const testAccount = searchParams.getAll('test-account').includes('1');
  const slotStore = store ?? platformStore;
  const rawSearch = searchParams.toString();
  const wantGallery = searchParams.has('gallery');
  const wantRoomLab = searchParams.has('room-lab');
  const wantLobbyPreview = searchParams.get('room-lab') === 'lobby';
  const wantInspectLab = searchParams.has('inspect-lab');
  const wantDropLab = searchParams.has('drop-lab');
  const wantTutorialLab = searchParams.has('tutorial-lab');
  const showLabHitDetails = searchParams.get('hit-details') === '1';
  const previewModeParam = searchParams.get('mode');
  const previewMode = !testAccount && (previewModeParam === 'fast' || previewModeParam === 'normal') ? previewModeParam : null;
  const previewDamaged = searchParams.get('damaged') === '1';
  const kitTheme = searchParams.get('ui-kit');
  const isPreview = wantGallery || wantRoomLab || wantInspectLab || wantDropLab || wantTutorialLab;
  let previewRequestPending = isPreview;
  const wantShowcase = searchParams.get('ui-preview') === '1';
  const bgm = music && !isPreview && !wantShowcase ? createGuideBgm(doc, music) : undefined;
  let showcaseOpen = wantShowcase;
  const { buildShowcase, updateShowcase, dispose: disposeShowcase } = createShowcase(view, kitTheme);
  const diveHud = createDiveHud({
    ...view,
    isDisposed: () => disposed,
    onOpenSafetyConfirm(index) {
      if (diving && latestState?.bagOpen && latestState.safetyBox !== null && latestState.bag.items[index]) {
        pushModal({ kind: 'safety-confirm', index });
      }
    },
    onSwapLoadout(from, to) {
      post({ action: 'swap-loadout', from, to });
    },
  });
  const { renderHud, renderPrompt, handleInventoryAction, notifyBagRemoved } = diveHud;
  const loadingFlow: ReturnType<typeof createLoadingFlow> = createLoadingFlow(view, {
    get latestState() { return latestState; },
    get disposed() { return disposed; },
    get deferRouteRender() { return deferRouteRender; },
    set deferRouteRender(value) { deferRouteRender = value; },
    render, applyRouteBackground,
    finishDiveWarmup: () => post({ action: 'dive-warmup-finished' }),
    beginReveal: durationMs => bgm?.fadeOut(durationMs), finishReveal: () => bgm?.reveal(latestState, basePage),
    renderLocalModals: () => renderLocalModals(),
    clearModalStack: () => clearModalStack(),
  });
  const { playLoadingTransition, playArrowSweep, checkLoadingReady } = loadingFlow;
  const modals = createModalStack(view, {
    get latestState() { return latestState; },
    get basePage() { return basePage; },
    get disposed() { return disposed; },
    get diving() { return diving; },
    get previewRequestPending() { return previewRequestPending; },
    get showcaseOpen() { return showcaseOpen; },
    get loading() { return loadingFlow.loading; },
    get deferRouteRender() { return deferRouteRender; },
    render, buildShowcase, post,
    onBagItemRemoved: index => notifyBagRemoved(index),
  });
  const { topModal, leaveModal, pushModal, openPause, openUnfinished, clearModalStack, renderLocalModals } = modals;
  const onModalClose = (kind?: string) => contractGuide.onClose(kind, latestState, isPreview || wantShowcase);
  const maybeAutoOpenContractGuide = (s: State | null) => { if (contractGuide.shouldAutoOpen(s, basePage, isPreview || wantShowcase || loadingFlow.loading || router.spatialBusy || transitionQueue.isBusy() || !!topModal())) pushModal({ kind: 'contract-info' }); };
  const router: ReturnType<typeof createSpatialRouter> = createSpatialRouter(view, {
    get latestState() { return latestState; },
    get disposed() { return disposed; },
    get basePage() { return basePage; },
    set basePage(value) { basePage = value; },
    get deferRouteRender() { return deferRouteRender; },
    set deferRouteRender(value) { deferRouteRender = value; },
    get launching3d() { return launching3d; },
    set launching3d(value) { launching3d = value; },
    render, post, pushModal, persist: save => { if (!wantLobbyPreview) persist(save); }, applyRouteBackground, transitionQueue,
    syncCanvasVisibility: visible => syncCanvasVisibility(doc, visible),
    checkLoadingReady, playLoadingTransition, playArrowSweep,
    fadeLobbyMusic: durationMs => bgm?.fadeOut(durationMs), revealLobbyMusic: page => bgm?.reveal(latestState, page),
    playDepartSheen: loadingFlow.playDepartSheen,
    playSweepAnimation: loadingFlow.playSweepAnimation,
    nextLoadingFrame: loadingFlow.nextLoadingFrame,
    waitForLoadingState: loadingFlow.waitForLoadingState,
    cancelSweeps: loadingFlow.cancelSweeps,
    cancelEquipmentTweens: () => equipment.cancelEquipmentTweens(),
    resetEquipmentMotion: () => equipment.resetEquipmentMotion(),
    prepareLobbyEquipment: s => equipment.prepareLobbyEquipment(s),
    prepareEquipment(tab) {
      clearEquipmentDraft(equipmentPage);
      equipmentPage.tab = tab;
    },
  });
  const backFromContractPage = () => {
    if (wantLobbyPreview || latestState?.sceneMode === 'lobby') router.backFromLobby();
    else router.backFromContractPage();
  };
  const equipment = createEquipmentView(view, {
    equipmentPage, render, post, backFromContractPage,
    get basePage() { return basePage; },
    get spatialBusy() { return router.spatialBusy; },
    get spatialTarget() { return router.spatialTarget; },
    cancelSpatialTransition: router.cancelSpatialTransition,
    clearRouteInlineStyles: router.clearRouteInlineStyles,
  });

  const tutorial = createTutorialFlowController(view, {
    get page() { return basePage; },
    get busy() { return loadingFlow.loading || router.spatialBusy || transitionQueue.isBusy(); },
    get modal() { return topModal()?.spec.kind; },
    post,
  });

  const blockTransitionKey = (event: KeyboardEvent) => {
    if (wantLobbyPreview || latestState?.sceneMode === 'lobby') {
      if (router.lobbyDepartureLocked()) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
      return;
    }
    if (diving && topModal() && (event.code === 'Tab' || event.code === 'KeyI')) {
      event.preventDefault();
      event.stopImmediatePropagation();
      return;
    }
    if (!transitionQueue.isBusy() && !(router.spatialBusy && event.code !== 'Escape')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  // Keyup still reaches the engine so keys held before the transition can be released.
  win.addEventListener('keydown', blockTransitionKey, true);

  const onKeyDown = (event: KeyboardEvent) => {
    if (wantLobbyPreview || latestState?.sceneMode === 'lobby') {
      if (router.lobbyDepartureLocked()) return;
      if (event.repeat || !router.lobbyStation) return;
      const top = topModal();
      if (event.code === 'Escape') {
        event.preventDefault();
        if (top) { onModalClose(top.spec.kind); modals.escape(top); }
        else if (!modals.leavingHubMenu && !router.backFromLobby()) pushModal({ kind: 'hub-menu' });
      } else if (wantLobbyPreview && event.code === 'Digit7' && router.backFromLobby(true)) {
        event.preventDefault();
      } else if ((event.code === 'Space' || (event.code === 'KeyE' && router.lobbyStation === 'hub'))
        && !top && !modals.leavingHubMenu
        && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
        const station = router.lobbyStation;
        const button = station === 'hub' ? slot('hub').querySelector<HTMLButtonElement>(
          event.code === 'KeyE' ? '.hub-entrance--equipment' : '.hub-entrance--contract')
          : station === 'contracts' ? slot('contracts').querySelector<HTMLButtonElement>('.contracts-sign')
          : station === 'prep' ? slot('prep').querySelector<HTMLButtonElement>('.prep-depart') : null;
        if (button) {
          event.preventDefault();
          if (wantLobbyPreview) button.click();
          else popMotion.pressKey(button, event.code, () => button.click());
        }
      }
      return;
    }
    if (latestState?.roomLab && searchParams.get('room-lab') === 'arena' && /^F[1-6]$/.test(event.code)) event.preventDefault();
    if (transitionQueue.isBusy()) return;
    if (router.spatialBusy) {
      if (event.code === 'Escape' && !event.repeat) backFromContractPage();
      return;
    }
    const top = topModal();
    if (!top && modals.leavingHubMenu) return;
    if (latestState?.screen === 'base' && !latestState.gallery && !latestState.roomLab && !top && !showcaseOpen &&
        !event.repeat && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      const activeButton = shadow.activeElement instanceof HTMLButtonElement ? shadow.activeElement : null;
      const allowSpace = !activeButton
        || activeButton.classList.contains('contract-card')
        || activeButton.classList.contains('contracts-sign')
        || activeButton.classList.contains('prep-depart');
      const space = event.code === 'Space' && allowSpace;
      if (basePage === 'start' && space && latestState.saveLoaded) {
        event.preventDefault();
        const enterBtn = slot('start-screen').querySelector<HTMLButtonElement>('.start-enter');
        if (enterBtn) popMotion.tapKey(enterBtn);
        enterHub(false);
      } else if (basePage === 'hub' && (space || event.code === 'KeyE')) {
        event.preventDefault();
        const selector = event.code === 'Space' ? '.hub-entrance--contract' : '.hub-entrance--equipment';
        const targetBtn = slot('hub').querySelector<HTMLButtonElement>(selector);
        const feature = event.code === 'Space' ? '选择合同' : '整顿装备';
        if (targetBtn) {
          popMotion.pressKey(targetBtn, event.code, () => targetBtn.click());
        } else {
          openUnfinished(feature);
        }
      } else if (space && (basePage === 'contracts' || basePage === 'prep')) {
        event.preventDefault();
        const selector = basePage === 'contracts' ? '.contracts-sign' : '.prep-depart';
        const button = slot(basePage).querySelector<HTMLButtonElement>(selector)!;
        popMotion.pressKey(button, event.code, () => button.click());
      }
    } else if (latestState?.screen === 'result' && !latestState.gallery && !latestState.roomLab && !top && !showcaseOpen &&
        !event.repeat && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      if (diveResult.isIntroPlaying()) {
        if (event.code === 'Space') {
          event.preventDefault();
          diveResult.skipIntro();
        }
      } else {
        const activeButton = shadow.activeElement instanceof HTMLButtonElement ? shadow.activeElement : null;
        const allowSpace = !activeButton || activeButton.classList.contains('result-continue');
        if (event.code === 'Space' && allowSpace) {
          const button = slot('result-card').querySelector<HTMLButtonElement>('.result-continue');
          if (button) {
            event.preventDefault();
            popMotion.pressKey(button, event.code, () => button.click());
          }
        }
      }
    }
    if (event.code === 'KeyY' && !event.repeat && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey
        && (top?.spec.kind === 'item-detail' || top?.spec.kind === 'tool-detail')) {
      const btn = top.panel.querySelector<HTMLButtonElement>('[data-ui-action="inspect-item"], [data-ui-action="inspect-tool"]');
      if (btn) {
        event.preventDefault();
        popMotion.pressKey(btn, event.code, () => btn.click());
      }
      return;
    }
    if (event.code === 'KeyM' && diving && !top && !showcaseOpen) {
      if (!event.repeat && !event.altKey && !event.ctrlKey && !event.metaKey && !latestState?.bagOpen && !latestState?.pauseOpen) {
        event.preventDefault();
        post({ action: 'toggle-map' });
      }
      return;
    }
    if (event.code === 'Tab' && diving && !top && !latestState?.mapOpen) event.preventDefault();
    if (event.code !== 'Escape' || event.repeat) return;
    if (latestState?.roomLab || latestState?.gallery) {
      if (!latestState.pointerLocked) post({ action: 'base' });
      return;
    }
    if (top) { onModalClose(top.spec.kind); modals.escape(top); }
    else if (showcaseOpen) {
      showcaseOpen = false;
      renderLocalModals();
    } else if (diving) {
      if (latestState?.mapOpen) {
        event.preventDefault();
        post({ action: 'close-map' });
      } else if (latestState?.bagOpen) post({ action: 'toggle-bag' });
      else openPause();
    } else if (basePage === 'contracts' || basePage === 'prep' || basePage === 'equipment' || basePage === 'treasure' || basePage === 'potential') {
      backFromContractPage();
    } else if (basePage === 'hub') {
      pushModal({ kind: 'hub-menu' });
    }
  };
  doc.addEventListener('keydown', onKeyDown, true);

  // 存档同步
  let disposed = false, fetched = false, hasSave = testAccount, stored: SaveData | null = null, written = '', lastDiveSaveSig = '';
  let needsChartSaveMigration = false;
  let userSettings = parseUserSettings(null);
  let audioTouched = false;
  let graphicsTouched = false;
  let savingSettings = Promise.resolve();
  function sendAudio() {
    bgm?.setVolume(userSettings.audio.music);
    post({ action: 'audio-volume', audio: userSettings.audio });
  }
  const settingsReady = loadUserSettings().then(saved => {
    if (disposed) return;
    if (!audioTouched) {
      userSettings = { ...userSettings, audio: saved.audio };
      sendAudio();
    }
    if (!graphicsTouched) {
      userSettings = { ...userSettings, graphics: saved.graphics };
      post({ action: 'render-scale', maxRenderShortSide: userSettings.graphics.renderShortSide });
    }
    if (audioTouched || graphicsTouched) {
      const snapshot = userSettings;
      savingSettings = savingSettings.then(() => saveUserSettings(snapshot));
    }
  });
  const playSfx = (id: SoundId, rate?: number) => { post({ action: 'audio-play', id, rate }); };
  const setSfxLoop = (key: string, id: SoundId | null, volume?: number) => { post({ action: 'audio-loop', key, id, volume }); };
  Object.assign(uiCtx, {
    playSfx,
    setSfxLoop,
    audioControls: {
      ready: settingsReady,
      read: () => userSettings.audio,
      set(bus, volume) {
        audioTouched = true;
        userSettings = { ...userSettings, audio: { ...userSettings.audio, [bus]: volume } };
        sendAudio();
        const snapshot = userSettings;
        savingSettings = savingSettings.then(() => saveUserSettings(snapshot));
      },
      reset() {
        audioTouched = true;
        userSettings = { ...userSettings, audio: parseUserSettings(null).audio };
        sendAudio();
        const snapshot = userSettings;
        savingSettings = savingSettings.then(() => saveUserSettings(snapshot));
      },
    } satisfies SettingsAudioControls,
    graphicsControls: {
      ready: settingsReady,
      read: () => userSettings.graphics,
      setRenderShortSide(value) {
        graphicsTouched = true;
        userSettings = { ...userSettings, graphics: { renderShortSide: value } };
        post({ action: 'render-scale', maxRenderShortSide: value });
        const snapshot = userSettings;
        savingSettings = savingSettings.then(() => saveUserSettings(snapshot));
      },
      reset() {
        graphicsTouched = true;
        userSettings = { ...userSettings, graphics: parseUserSettings(null).graphics };
        post({ action: 'render-scale', maxRenderShortSide: userSettings.graphics.renderShortSide });
        const snapshot = userSettings;
        savingSettings = savingSettings.then(() => saveUserSettings(snapshot));
      },
    } satisfies SettingsGraphicsControls,
  });
  function sendLoad() {
    post({
      action: 'load',
      save: stored,
      ...(testAccount ? { testAccount } : {}),
      ...(previewMode ? { mode: previewMode, damaged: previewDamaged } : {}),
    });
  }

  const saveReady = testAccount ? Promise.resolve(null) : slotStore.get();
  void saveReady.then(value => {
    stored = previewMode ? null : parseSave(value);
    hasSave = testAccount || stored !== null;
    needsChartSaveMigration = hasSave && typeof value === 'object' && value !== null && Object.hasOwn(value, 'explored');
    fetched = true;
    if (!disposed) {
      sendLoad();
      checkLoadingReady();
      render();
    }
  });
  function persist(save: SaveData) {
    if (testAccount) return;
    const next = JSON.stringify(save);
    if (next === written) return;
    written = next;
    hasSave = true;
    void slotStore.set(save);
  }

  function syncSave(s: State) {
    if (!s.saveLoaded) {
      if (fetched) sendLoad();
      return;
    }
    if (loadingFlow.loading || (basePage === 'start' && s.screen === 'base')) return;
    if (s.screen === 'dive' && s.save) {
      const doneFlag = s.save.tutorial?.completed ?? s.save.tutorialDone ?? false;
      const sig = `${s.save.kits ?? 0}|${s.save.gameMode ?? ''}|${doneFlag ? 1 : 0}|${s.save.money ?? 0}|${s.save.dives ?? 0}`;
      if (sig === lastDiveSaveSig) return;
      lastDiveSaveSig = sig;
    } else {
      lastDiveSaveSig = '';
    }
    persist(s.save);
  }
  const lobbyReady = () => latestState?.screen === 'base' &&
    ((latestState.sceneMode === 'lobby' && latestState.sceneReady) || latestState.sceneFailed);
  function enterHub(reset: boolean, modal?: ModalEntry, mode?: string) {
    if (basePage !== 'start' || !latestState?.saveLoaded) return;
    if (!reset && !hasSave) {
      pushModal({ kind: 'new' });
      return;
    }
    const sequence = latestState.newGameSequence;
    const startSeq = latestState.startSequence ?? 0;
    playSfx('ui-confirm');
    transitionQueue.enqueue(async () => {
      const arrows = slot('start-screen').querySelector<HTMLElement>('.start-enter-arrows > .pop-vector');
      const finished = modal ? await leaveModal(modal) : await playArrowSweep(arrows);
      if (!finished) return;
      await playLoadingTransition(() => {
        basePage = 'hub';
        if (!reset && needsChartSaveMigration && stored) persist(stored);
        needsChartSaveMigration = false;
        post({
          action: reset ? 'new-game' : 'start',
          ...(reset ? { mode: mode ?? (testAccount ? 'normal' : previewMode) } : {}),
        });
      }, {
        status: reset ? LOADING_STATUSES.newGame : LOADING_STATUSES.toHub,
        lobby: true,
        ready: () => !!latestState?.saveLoaded && lobbyReady()
          && (reset ? latestState.newGameSequence !== sequence : (latestState.startSequence ?? 0) !== startSeq),
      });
    });
  }
  function applyRouteBackground(): HTMLImageElement {
    const image = slot('bg-image') as HTMLImageElement;
    const s = latestState;
    const plate = s && (s.lobbyPreview || s.sceneMode === 'lobby' || s.screen !== 'base') ? null
      : {
        start: BG_PLATES.mothershipMenu,
        hub: BG_PLATES.salvageHub,
        contracts: BG_PLATES.contractBoard,
        equipment: BG_PLATES.equipmentBay,
        treasure: BG_PLATES.treasureSlot,
        potential: BG_PLATES.corePotential,
        prep: BG_PLATES.divePrep,
        cockpit: BG_PLATES.cockpitTransition,
      }[basePage];
    const background = slot('bg-layer');
    applyBgPlate(background, image, plate, resolveUrl);
    if (plate !== BG_PLATES.corePotential) delete background.dataset.potentialFocused;
    const hideCanvas = !launching3d && !previewRequestPending && (
      (plate !== null && plate.mode === 'image' && (!s || (!s.gallery && !s.roomLab && s.sceneMode === 'none')))
      || (s?.screen === 'result' && (resultCurtainCovered || s.sceneMode === 'none'))
    );
    syncCanvasVisibility(doc, !hideCanvas);
    return image;
  }
  let finishAudioWarmup: (() => void) | undefined;
  const warmup = hydrateAndRefreshSvg && (async () => {
    const audio = port && new Promise<void>(resolve => {
      finishAudioWarmup = resolve;
      post({ action: 'audio-preload' });
    });
    await Promise.all([hydrateAndRefreshSvg(), audio, bgm?.preload()]);
  });
  const receive = (event: MessageEvent) => {
    if (event.data?.channel === 'salvage/audio-preloaded') {
      finishAudioWarmup?.();
      finishAudioWarmup = undefined;
      return;
    }
    if (event.data?.channel === 'salvage/treasure-rejected') {
      router.rejectTreasure(event.data.code);
      return;
    }
    if (event.data?.channel === 'salvage/potential-rejected') {
      router.rejectPotential(event.data.result);
      return;
    }
    const s = event.data as State | undefined;
    if (s?.channel !== 'salvage/state') return;
    if (!s.lobbyPreview && latestState && s.newGameSequence !== latestState.newGameSequence) { contractGuide.reset(); persist(s.save); }
    else contractGuide.syncState(s.contractGuideSeen);
    if (!loadingFlow.loading && latestState && s.screen !== latestState.screen) clearModalStack();
    else if (!s.bagOpen && (topModal()?.spec.kind === 'item-detail' || topModal()?.spec.kind === 'tool-detail' || topModal()?.spec.kind === 'safety-confirm' || topModal()?.spec.kind === 'safety-full')) {
      clearModalStack();
    }
    if (s.screen !== 'result' || s.gallery || s.roomLab) {
      resultCurtainCovered = false;
      diveResult.leave();
    }
    if (s.tutorialMode && latestState?.tutorialAttempt !== s.tutorialAttempt) {
      clearModalStack();
      diveHud.resetAttempt();
    }
    latestState = s;
    if (s.screen === 'base' && syncEquipmentTransactions(equipmentPage, s.company.equipment)) {
      const issue = validateCarriedLoadout(s.company.equipment.carried.map(item => item?.key ?? null));
      if (issue) pushModal({ kind: 'loadout-feedback', issue });
    }
    router.receive(s);

    if (s.lobbyPreview || (s.sceneMode === 'lobby' && s.sceneReady)) {
      if (s.lobbyPreview) previewRequestPending = false;
      if (router.receiveLobbyStation(s)) clearModalStack();
    }
    checkLoadingReady();
    if (previewRequestPending) {
      previewRequestPending = false;
      if (wantInspectLab && s.screen !== 'dive') post({ action: 'inspect-lab', search: rawSearch });
      else if (wantDropLab && s.screen !== 'dive') post({ action: 'drop-lab', search: rawSearch });
      else if (wantTutorialLab && s.screen !== 'dive') post({ action: 'tutorial-lab', search: rawSearch });
      else if (wantRoomLab && !s.roomLab) post({ action: 'room-lab', search: rawSearch });
      else if (wantGallery && !s.gallery) post({ action: 'gallery' });
    }
    render();
  };
  function render() {
    const s = latestState;
    bgm?.sync(s, basePage, loadingFlow.loading || router.holdingLobbyMusic);
    if (deferRouteRender) {
      if (latestState) syncSave(latestState);
      return;
    }
    const nvActive = s?.screen === 'dive' && !s.roomLab && !s.gallery ? !!(s.nightVisionActive ?? s.nightVision) : !!s?.nightVision;
    show('nv-vignette', nvActive && (!!s?.roomLab || !!s?.gallery || s?.screen === 'dive'));
    show('lab-location', !!s?.roomLab);
    const combat=s?.combatLab;
    const stun = combat?.stun ?? s?.diveStun ?? 0;
    combatOverlay.hidden = !combat && stun <= 0;
    combatStun.hidden = combatStunVeil.hidden = stun <= 0;
    if (stun > 0) combatStun.textContent = '眩晕 ' + stun.toFixed(1) + 's';
    combatAction.hidden = !combat?.bar;
    combatHit.hidden = !combat || !showLabHitDetails || !combat.hit;
    combatHurt.hidden = !combat;
    slot('lab-location').classList.toggle('combat',!!combat);
    if(combat) {
      if(combat.bar) {
        combatLabel.textContent=combat.bar.label;
        combatBarRatio=Math.max(0,Math.min(1,combat.bar.progress));
        combatBarColor=combat.bar.tone==='white'?COLORS.white:COLORS.hazardYellow;
        const barKey=`${combatBarRatio.toFixed(4)}|${combatBarColor}`;
        if(barKey!==lastCombatBarKey){
          lastCombatBarKey=barKey;
          uiCtx.refresh(combatBar);
        }
      } else {
        lastCombatBarKey='';
      }
      combatHit.textContent = showLabHitDetails ? combat.hit : '';
      lastHurtAt = syncHurtFlash(combatHurt, combat.hurtAt, combat.time, lastHurtAt);
      text('lab-location',combat.status+'\n'+combat.keys+'　N '+(s!.nightVision?'夜视':'头灯'));
    } else if (s?.roomLab) {
      const [x, y, z] = s.position;
      const nvLabel = s.nightVision ? '夜视仪: 开' : '夜视仪: 关(头灯)';
      text('lab-location', `种子 ${s.roomLabSeed}   X ${(x - FREIGHTER_PREVIEW_X).toFixed(2)}   Y ${y.toFixed(2)}   Z ${z.toFixed(2)} m   |   ${nvLabel} [按N切换]`);
    }

    const bgLayer = slot('bg-layer');
    const bgImg = slot('bg-image') as HTMLImageElement;

    if (s && (s.lobbyPreview || s.sceneMode === 'lobby')) {
      if (!s.lobbyPreview) syncSave(s);
      diving = false;
      prevScreen = 'base';
      syncCanvasVisibility(doc, true);
      applyBgPlate(bgLayer, bgImg, null, resolveUrl);
      renderPrompt(false, ZH.resume);
      if (!router.spatialBusy && basePage !== 'start') show(basePage, true);
      if (basePage === 'hub') rebuild('hub', 'hub', parent => parent.append(renderHubPage(uiCtx, s.company.money)));
      if (basePage === 'contracts') router.renderContracts(true, s);
      if (basePage === 'equipment') equipment.renderEquipment(true, s);
      if (router.canRenderLobbyPage()) {
        if (basePage === 'treasure') router.renderTreasure(true, s);
        if (basePage === 'potential') router.renderPotential(true, s);
      }
      const offer = basePage === 'prep' ? router.getLobbyOffer(s) : undefined;
      if (offer) {
        const surgeEquipped = s.potential.equippedActive === 'surge';
        rebuild('prep', JSON.stringify([offer.id, s.company.equipment.gear, s.company.equipment.carried, surgeEquipped]),
          parent => parent.append(renderDivePrep(uiCtx, offer, s.company, surgeEquipped)));
      }
      renderLocalModals();
      router.syncLobbyInteraction();
      maybeAutoOpenContractGuide(s);
      if (!s.lobbyPreview && !isPreview && !wantShowcase) tutorial.sync(s);
      return;
    }

    if (previewRequestPending || s?.gallery || s?.roomLab) {
      diving = false;
      diveHud.cancelExit();
      diveHud.cancelBagMotion();
      resultCurtainCovered = false;
      prevScreen = s?.screen ?? null;
      router.cancelTreasure();
      clearModalStack();
      renderLocalModals();
      syncCanvasVisibility(doc, true);
      applyBgPlate(bgLayer, bgImg, null, resolveUrl);
      for (const name of ['start-screen', 'loading-screen', 'hub', 'contracts', 'equipment', 'treasure', 'potential', 'prep', 'cockpit', 'dive', 'result', 'inventory', 'scrim', 'modal-layer', 'showcase', 'focus'] as const) {
        show(name, false);
      }
      diveHud.renderAim(combat ? {
        safe: combat.safe, spearCharge: combat.spear.active ? combat.spear.progress : undefined,
        markAt: combat.markAt, mark: combat.mark, combatTime: combat.time,
      } : null, !!(combat && s?.pointerLocked));
      renderPrompt(!!(s?.roomLab || s?.gallery) && !s.pointerLocked, ZH.resume);
      return;
    }

    if (s) syncSave(s);
    const base = !s || s.screen === 'base';
    const start = base && basePage === 'start';
    const hub = base && basePage === 'hub';
    const dive = s?.screen === 'dive';
    const resultScreen = s?.screen === 'result';
    diving = dive;
    if (!resultScreen) resultCurtainCovered = false;
    if (resultScreen && prevScreen === 'dive' && !view.reducedMotion()) {
      show('dive', true);
      diveHud.startExit(() => {
        if (!disposed && latestState?.screen !== 'dive') show('dive', false);
      });
    } else if (dive) {
      diveHud.cancelExit();
      show('dive', true);
    } else if (!diveHud.isExiting()) {
      show('dive', false);
    }
    prevScreen = s?.screen ?? null;

    applyRouteBackground();
    show('hub', hub);
    show('contracts', base && basePage === 'contracts');
    show('equipment', base && basePage === 'equipment');
    show('prep', base && basePage === 'prep');
    show('cockpit', base && basePage === 'cockpit');
    if (resultScreen && s.settlement) diveResult.enter(s.settlement);
    show('result', resultScreen);
    if (start) rebuild('start-screen', String(hasSave), parent => parent.append(renderStartPage(uiCtx, hasSave)));
    if (hub && s) rebuild('hub', 'hub', parent => parent.append(renderHubPage(uiCtx, s.company.money)));

    router.renderContracts(base, s);
    router.renderTreasure(base, s);
    router.renderPotential(base, s);
    equipment.renderEquipment(base, s);
    if (base && basePage === 'prep' && s) {
      const offer = s.board.find(candidate => candidate.id === s.selectedOfferId)!;
      const surgeEquipped = s.potential.equippedActive === 'surge';
      rebuild('prep', JSON.stringify([offer.id, s.company.equipment.gear, s.company.equipment.carried, surgeEquipped]),
        parent => parent.append(renderDivePrep(uiCtx, offer, s.company, surgeEquipped)));
    }
    if (base && basePage === 'cockpit') {
      rebuild('cockpit', 'cockpit', parent => parent.append(renderCockpitPage(uiCtx)));
    }

    renderHud(s, !!topModal() || showcaseOpen || !!(dive && s?.bagOpen));
    renderLocalModals();
    maybeAutoOpenContractGuide(s);
    if (s && !isPreview && !wantShowcase) tutorial.sync(s);
    if (base && (start || topModal()?.spec.kind === 'new')) {
      for (const button of shadow.querySelectorAll<HTMLButtonElement>('[data-ui-action="menu-enter"], [data-ui-action="menu-new-confirm"]')) {
        button.disabled = !s?.saveLoaded;
      }
    }
  }
  port?.addEventListener('message', receive);
  if (isPreview || wantShowcase) {
    if (hydrateAndRefreshSvg) await hydrateAndRefreshSvg();
    render();
  }
  else transitionQueue.enqueue(() => playLoadingTransition(() => {}, {
    status: LOADING_STATUSES.boot,
    immediateCover: true,
    warmup,
    ready: () => fetched && latestState?.saveLoaded === true,
  }));
  port?.start();

  return {
    ...mounted,
    dispose() {
      disposed = true;
      bgm?.dispose();
      tutorial.dispose();
      finishAudioWarmup?.();
      diveHud.cancelExit();
      diveHud.cancelBagMotion();
      diveResult.leave();
      win.removeEventListener('keydown', blockTransitionKey, true);
      router.cancelContractRefresh();
      router.cancelTreasure();
      router.cancelSpatialTransition();
      equipment.cancelEquipmentTweens();
      loadingFlow.cancelSweeps();
      popMotion.dispose();
      disposeShowcase();
      loadingFlow.dispose();
      clearModalStack();
      stageObserver.disconnect();
      modals.dispose();
      doc.removeEventListener('keydown', onKeyDown, true);
      port?.removeEventListener('message', receive);
      doc.querySelector<HTMLElement>('#app-shell > canvas#app')?.style.removeProperty('visibility');
      uiCtx.dispose();
      mounted.dispose();
    },
  };
}
