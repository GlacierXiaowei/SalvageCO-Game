import type { BrowserFrameCompleted, GameHost } from '@forgeax/engine/app';
import { mountUi, type UiAsset, type UiInstance } from '@forgeax/engine/ui';
import { COMBAT, ITEMS, QUALITY_COLORS, RULES, type ContainerKind, type ItemId } from '../../src/data/config.ts';
import { FREIGHTER_PREVIEW_X } from '../../src/data/room-modules.ts';
import { ZH, itemName, money, short, type KeyHint } from '../../src/data/zh.ts';
import type { publicChart } from '../../src/logic/minimap.ts';
import type { publicSession } from '../../src/logic/projection.ts';
import { parseSave, type SaveData } from '../../src/logic/save.ts';
import type { SceneMode } from '../../src/view/types.ts';
import type { TutorialStep } from '../../src/logic/tutorial.ts';
import {
  createUiFactoryContext, popBackButton, popButton, popCashCapsule, popCloseButton, popConfirmModal, popExpandButton,
  popFilterButton, popKeycap, popPagerButton, popPanel, popPotentialEntry, popProgressBar,
  popSidebarTab, popSquareSlot, popTopTimer, popUnfinishedModal,
} from './components.ts';
import {
  ALL_REGISTERED_RESOURCES, BG_PLATES, ITEM_ICONS, LOADING_PATTERNS, PLACEHOLDERS,
  LOADING_STATUSES, TOOL_ICONS, UI_ICONS, applyBgPlate,
} from './registry.ts';
import { createSingleFlightQueue } from './action-queue.ts';
import { platformStore, type SaveStore } from './save-store.ts';
import type { EquipmentId, RepairableEquipmentId } from '../../src/logic/equipment-bay.ts';
import {
  clearEquipmentDraft, createEquipmentPageState, renderEquipmentPage, syncEquipmentTransactions,
  type EquipmentPageActions, type EquipmentPageState,
} from './equipment-pages.ts';
import { renderCockpitPage, renderContractBoard, renderDivePrep } from './contract-pages.ts';
import { formatHubMoney, renderHubMenu, renderHubPage, syncHubProfile } from './hub-pages.ts';
import { renderLoadingPage } from './loading-page.ts';
import {
  renderDiverProfile, renderLevelRewards, renderProfileEditor,
  syncDiverProfile, syncProfileAvatarEditor,
} from './profile-pages.ts';
import { DIVER_AVATAR_IDS } from '../../src/logic/diver-profile.ts';
import { renderStartOverlay, renderStartPage } from './start-pages.ts';
import type { SlotName } from './slots.ts';
import { COLORS, LOADING_THEMES, MOTION, OFFSETS, STAGE, applyDesignTokens, computeStageScale, type LoadingThemeId } from './tokens.ts';
import {
  buildModalPinKeyframes, buildModalPinLeaveKeyframes, computePinLeaveTarget, createPopMotion,
  readPinOrigin, readPinScale, sampleCubicBezier, type PinOrigin,
} from './pop-motion.ts';
import { cancelTweens, tweenFrames, tweenTo, type TweenHandle } from './tween.ts';

type State = ReturnType<typeof publicSession> & {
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
  roomLab: boolean;
  roomLabSeed: number;
  sceneMode: SceneMode;
  sceneReady: boolean;
  sceneFailed: boolean;
  sceneLoadProgress?: number;
  sceneLoadStage?: string;
  nightVision?: boolean;
};

const MENU_MODALS = new Map<string, 'settings' | 'new' | 'exit' | 'hub-menu'>([
  ['menu-settings', 'settings'], ['menu-new', 'new'], ['menu-exit', 'exit'], ['hub-menu', 'hub-menu'],
]);
const LOADING_PALETTE = Object.keys(LOADING_THEMES) as LoadingThemeId[];
interface LoadingTransitionOptions {
  status: string;
  immediateCover?: boolean;
  ready?: () => boolean;
  dive?: boolean;
  afterReady?: () => Promise<void>;
}

async function waitForBackground(img: HTMLImageElement): Promise<void> {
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
type ProfileField = 'nickname' | 'signature' | 'avatarId';
type ModalSpec =
  | { readonly kind: 'unfinished'; readonly feature?: string; readonly theme: 'light' | 'dark' }
  | { readonly kind: 'settings' | 'new' | 'exit' | 'hub-menu' | 'exit-browser' }
  | { readonly kind: 'confirm-light' | 'confirm-dark' }
  | { readonly kind: 'contract-feedback'; readonly reason: 'tickets' | 'funds' | 'scene' }
  | { readonly kind: 'abort-confirm' }
  | { readonly kind: 'diver-profile' }
  | { readonly kind: 'profile-rewards' }
  | { readonly kind: 'profile-details' }
  | { readonly kind: 'profile-editor'; readonly field: ProfileField }
  | { readonly kind: 'esc-menu' };

interface ModalEntry {
  readonly id: number;
  readonly spec: ModalSpec;
  readonly element: HTMLElement;
  readonly panel: HTMLElement;
  readonly scrim: HTMLElement;
  readonly rewards?: ReturnType<typeof renderLevelRewards>;
  pinOrigin?: PinOrigin;
  revealTimer?: ReturnType<typeof setTimeout>;
  contentTweens?: TweenHandle[];
}

const modalSlide = { mode: 'margin', balanceMargin: true } as const;

/**
 * 波普工业风 2D UI 控制器：
 * - 单点 Token 注入与 1920×1080 等比自适应缩放
 * - 全部 SVG / PNG 通过注册表 + mounted.resourceUrl 解析
 * - 无走动 2D 大厅 + 公共组件样板预览与「该功能尚未完成」通用弹窗
 */
export async function createGuideUi(
  asset: UiAsset,
  host: Pick<GameHost, 'uiRoot' | 'controlMode' | 'port' | 'presentationPort'>,
  store: SaveStore = platformStore,
): Promise<UiInstance> {
  const uiRoot = host.uiRoot;
  if (!uiRoot) throw new Error('Salvage UI requires frontend root');
  const port = host.presentationPort ?? host.port;
  const post = (message: Record<string, unknown>) => port?.postMessage({ channel: 'salvage/ui', ...message });

  let showcaseOpen = false;
  const modalStack: ModalEntry[] = [];
  const topModal = () => modalStack.at(-1);
  let leavingHubMenu: ModalEntry | undefined;
  let modalSequence = 0;
  let pendingEscapePops = 0;
  let latestState: State | null = null;
  let basePage: 'start' | 'hub' | 'contracts' | 'prep' | 'cockpit' | 'equipment' = 'start';
  let profileAvatarDraft = 0;
  const equipmentPage = createEquipmentPageState();
  let pendingOfferId: string | null = null;
  let rememberedBoardOfferId: string | null = null;
  let rememberedBoardSignature = '';
  let contractRefreshRunId = 0;
  let contractRefreshBusy = false;
  let activeTrackRollHandle: TweenHandle | null = null;
  let refreshSpinStartedAt: number | null = null;
  let lastContractsHeaderState: { money: number; tickets: number } | null = null;
  let lastEquipmentHeaderMoney: number | null = null;
  let launching3d = false;
  let loading = false;
  let deferRouteRender = false;
  let checkLoadingReady: (() => void) | undefined;
  let cancelLoadingFrame: (() => void) | undefined;
  let cancelFrameWait: (() => void) | undefined;
  const activeSweeps = new Set<Animation>();
  const activeSpatialHandles = new Set<{ el: HTMLElement; prop: RouteSlideSpec['prop']; handle: TweenHandle }>();
  const activeEquipmentTweens = new Set<TweenHandle>();
  let lastEquipmentTab: EquipmentPageState['tab'] | null = null;
  let lastEquipmentGear: {
    gearId: EquipmentId;
    ratios: Partial<Record<RepairableEquipmentId, number>>;
    autoRepair: boolean;
  } | null = null;
  let lastEquipmentCarried: { tab: EquipmentPageState['tab']; slots: (string | null)[] } | null = null;
  let lastEquipmentLoot: { tab: EquipmentPageState['tab']; keys: Set<string> } | null = null;
  let spatialRouteRunId = 0;
  let spatialBusy = false;
  let spatialFrom: SpatialRoute | null = null;
  let spatialTarget: SpatialRoute | null = null;
  type ReturnSourceRoute = 'hub' | 'prep';
  type SharedSubPage = 'equipment' | 'potential';
  const subPageReturnRoute: Record<SharedSubPage, ReturnSourceRoute> = {
    equipment: 'hub',
    potential: 'hub',
  };
  const transitionQueue = createSingleFlightQueue();
  let showcasePage = 1;
  let showcaseClicks = 0;
  let showcaseFilter = false;
  let showcaseExpanded = false;

  const openPause = () => {
    if (pushModal({ kind: 'esc-menu' })) post({ action: 'pause' });
  };

  const openUnfinished = (feature?: string, theme: 'light' | 'dark' = 'light') =>
    pushModal({ kind: 'unfinished', feature, theme });

  const result = mountUi(asset, {
    root: uiRoot,
    layer: 50,
    onAction(action, event) {
      if (transitionQueue.isBusy()) return;
      const reversingHubEnter = spatialBusy && spatialTarget === 'hub' && basePage === 'hub'
        && (action === 'open-equipment' || action === 'open-contracts');
      const reversingPrepEnter = spatialBusy && spatialTarget === 'prep' && basePage === 'prep'
        && (action === 'prep-open-gear' || action === 'prep-open-tools');
      if (spatialBusy && action !== 'contract-back' && !reversingHubEnter && !reversingPrepEnter) return;
      const target = (event.target as Element).closest<HTMLElement>('[data-ui-action]')!;
      const top = topModal();
      if (!top && leavingHubMenu) return;
      if (top && (top.element.dataset.modalPhase !== 'open' || !top.panel.contains(target))) return;
      const data = target.dataset;
      if (action === 'menu-enter') {
        enterHub(false);
        return;
      }
      if (top && action === 'menu-new-confirm') {
        enterHub(true, top);
        return;
      }
      if (top && action === 'menu-start') {
        transitionQueue.enqueue(async () => {
          if (await leaveModal(top)) {
            await playLoadingTransition(() => { basePage = 'start'; }, { status: LOADING_STATUSES.toStart });
          }
        });
        return;
      }
      if (top && action === 'confirm-abort') {
        leaveModal(top, () => {
          clearModalStack();
          post({ action: 'abort' });
          render();
        });
        return;
      }
      const menuModal = MENU_MODALS.get(action);
      if (menuModal) {
        pushModal({ kind: menuModal });
        return;
      }
      if (action === 'menu-exit-confirm') {
        win.close();
        pushModal({ kind: 'exit-browser' });
        return;
      }
      if (action === 'menu-settings-save' || action === 'menu-settings-reset') {
        openUnfinished(action === 'menu-settings-save' ? '保存设置' : '重置设置');
        return;
      }
      if (action === 'toggle-showcase') {
        showcaseOpen = !showcaseOpen;
        renderLocalModals();
        return;
      }
      if (action === 'showcase-feedback') {
        updateShowcase(target);
        return;
      }
      if (action === 'unfinished') {
        openUnfinished(data.feature, data.theme === 'dark' ? 'dark' : 'light');
        return;
      }
      if (action === 'preview-confirm-light') {
        pushModal({ kind: 'confirm-light' });
        return;
      }
      if (action === 'preview-confirm-dark') {
        pushModal({ kind: 'confirm-dark' });
        return;
      }
      if (action === 'open-esc') {
        openPause();
        return;
      }
      if (action === 'open-abort-confirm') {
        pushModal({ kind: 'abort-confirm' });
        return;
      }
      if (action === 'close-modal') {
        if (top) popModal(top);
        return;
      }
      if (action === 'open-profile' && basePage === 'hub') {
        pushModal({ kind: 'diver-profile' });
        return;
      }
      if (top?.spec.kind === 'diver-profile') {
        if (action === 'profile-cover-menu-toggle') {
          const menu = top.panel.querySelector<HTMLElement>('.profile-cover-menu');
          if (menu) setCoverMenuOpen(top.panel, Boolean(menu.hidden));
        } else if (action === 'profile-edit') {
          setCoverMenuOpen(top.panel, false);
          const { field } = data;
          if (field === 'nickname' || field === 'signature' || field === 'avatarId') {
            profileAvatarDraft = latestState!.company.profile.avatarId;
            pushModal({ kind: 'profile-editor', field });
          }
        } else if (action === 'profile-rewards') {
          setCoverMenuOpen(top.panel, false);
          replaceProfileModal(top, { kind: 'profile-rewards' });
        } else if (action === 'profile-details') {
          setCoverMenuOpen(top.panel, false);
          replaceProfileModal(top, { kind: 'profile-details' });
        }
        return;
      }
      if (top?.spec.kind === 'profile-editor') {
        const { field } = top.spec;
        if (action === 'profile-avatar-select' && field === 'avatarId') {
          const id = DIVER_AVATAR_IDS.find(id => id === Number(data.avatarId));
          if (id !== undefined) {
            profileAvatarDraft = id;
            syncProfileAvatarEditor(uiCtx, top.panel, id);
          }
        } else if (action === 'profile-save') {
          if (field === 'avatarId') {
            post({ action: 'profile-update', avatarId: profileAvatarDraft });
          } else {
            const input = top.panel.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[name="${field}"]`)!;
            const value = input.value.trim();
            if (field === 'nickname' && !value) {
              input.focus();
              return;
            }
            post({ action: 'profile-update', [field]: value });
          }
          popModal(top);
        }
        return;
      }
      if (top?.spec.kind === 'profile-rewards' || top?.spec.kind === 'profile-details') {
        if (action === 'profile-back') {
          replaceProfileModal(top, { kind: 'diver-profile' });
        } else if (top.rewards) {
          if (action === 'profile-reward-page') top.rewards.page(Number(data.delta));
          else if (action === 'profile-reward-select') top.rewards.select(Number(data.level));
          else if (action === 'profile-claim') post({ action, level: Number(data.level) });
        }
        return;
      }
      if (action === 'open-equipment') {
        if (reversingHubEnter) cancelSpatialTransition();
        subPageReturnRoute.equipment = 'hub';
        void switchSpatialRoute('hub', 'equipment', 'forward');
        return;
      }
      if (action === 'prep-open-gear' || action === 'prep-open-tools') {
        if (basePage !== 'prep') return;
        if (reversingPrepEnter) cancelSpatialTransition();
        clearEquipmentDraft(equipmentPage);
        equipmentPage.tab = action === 'prep-open-gear' ? 'gear' : 'shop';
        subPageReturnRoute.equipment = 'prep';
        void switchSpatialRoute('prep', 'equipment', 'forward');
        return;
      }
      if (action === 'open-contracts') {
        if (reversingHubEnter) cancelSpatialTransition();
        if (!reducedMotion()) {
          void playArrowSweep(slot('hub').querySelector<HTMLElement>('.hub-contract-arrows > .pop-vector'));
        }
        void switchSpatialRoute('hub', 'contracts', 'forward');
        return;
      }
      if (action === 'contract-back') {
        backFromContractPage();
        return;
      }
      if (action === 'contract-refresh') {
        if (pendingOfferId !== null || contractRefreshBusy || basePage !== 'contracts') return;
        if (latestState!.refreshTickets === 0) pushModal({ kind: 'contract-feedback', reason: 'tickets' });
        else void refreshContractBoard();
        return;
      }
      if (action === 'contract-select' && data.offerId && pendingOfferId === null && !contractRefreshBusy) {
        const offer = latestState!.board.find(candidate => candidate.id === data.offerId);
        if (offer && latestState!.company.money >= offer.fee) {
          pendingOfferId = offer.id;
          void selectAndEnterPrep(offer.id);
        } else {
          pushModal({ kind: 'contract-feedback', reason: 'funds' });
        }
        return;
      }
      if (action === 'contract-depart') {
        const offerId = latestState!.selectedOfferId;
        if (offerId && basePage === 'prep') transitionQueue.enqueue(() => departFromPrep(offerId));
        return;
      }
      if (action === 'accept') post({ action, contract: data.contract });
      else if (action === 'launch') transitionQueue.enqueue(async () => {
        launching3d = true;
        try {
          await playLoadingTransition(() => {
            syncCanvasVisibility(true);
            post({ action, contract: data.contract });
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
      else if (action === 'safety-remove') post({ action });
      else if (action === 'panel') post({ action, panel: data.panel });
      else if (action === 'base') transitionQueue.enqueue(() => playLoadingTransition(() => {
        basePage = 'hub';
        post({ action });
      }, { status: LOADING_STATUSES.returnHub, ready: () => latestState?.screen === 'base' && latestState.sceneMode === 'none' }));
      else if (action === 'kit' || action === 'close') {
        post({ action });
      }
    },
  });
  if (!result.ok) throw result.error;
  const mounted = result.value;
  applyDesignTokens(mounted.host);

  const shadow = mounted.host.shadowRoot!;
  const doc = mounted.host.ownerDocument;
  const win = doc.defaultView!;
  const rawSearch = win.location.search;
  const searchParams = new URLSearchParams(rawSearch);
  const wantGallery = searchParams.has('gallery');
  const wantRoomLab = searchParams.has('room-lab');
  const kitTheme = searchParams.get('ui-kit');
  const isPreview = wantGallery || wantRoomLab;
  let previewRequestPending = isPreview;
  const wantShowcase = searchParams.get('ui-preview') === '1';
  showcaseOpen = wantShowcase;
  const reducedMotion = () => win.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
  const popMotion = createPopMotion(shadow, {
    isLocked: () => loading,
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

  const blockTransitionKey = (event: KeyboardEvent) => {
    if (!transitionQueue.isBusy() && !(spatialBusy && event.code !== 'Escape')) return;
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  // Keyup still reaches the engine so keys held before the transition can be released.
  win.addEventListener('keydown', blockTransitionKey, true);

  let diving = false;
  const onKeyDown = (event: KeyboardEvent) => {
    if (transitionQueue.isBusy()) return;
    if (spatialBusy) {
      if (event.code === 'Escape' && !event.repeat) backFromContractPage();
      return;
    }
    const top = topModal();
    if (!top && leavingHubMenu) return;
    if (latestState?.screen === 'base' && !isPreview && !top && !showcaseOpen &&
        !event.repeat && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      const activeButton = shadow.activeElement instanceof HTMLButtonElement ? shadow.activeElement : null;
      const allowSpace = !activeButton
        || activeButton.classList.contains('contract-card')
        || activeButton.classList.contains('contracts-sign')
        || activeButton.classList.contains('prep-depart');
      const space = event.code === 'Space' && allowSpace;
      if (basePage === 'start' && space && latestState.saveLoaded) {
        event.preventDefault();
        event.stopPropagation();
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
    }
    if (event.code === 'Tab' && diving && !top) event.preventDefault();
    if (event.code !== 'Escape' || event.repeat) return;
    if (top) {
      if (top.element.dataset.modalPhase === 'leave') {
        pendingEscapePops = Math.min(pendingEscapePops + 1, modalStack.length - 1);
      } else if (top.spec.kind === 'diver-profile' && setCoverMenuOpen(top.panel, false)) {
        return;
      } else if (top.spec.kind === 'profile-rewards' || top.spec.kind === 'profile-details') {
        replaceProfileModal(top, { kind: 'diver-profile' });
      } else popModal(top);
    } else if (showcaseOpen) {
      showcaseOpen = false;
      renderLocalModals();
    } else if (diving) {
      openPause();
    } else if (basePage === 'contracts' || basePage === 'prep' || basePage === 'equipment') {
      backFromContractPage();
    } else if (basePage === 'hub') {
      pushModal({ kind: 'hub-menu' });
    }
  };
  doc.addEventListener('keydown', onKeyDown, true);

  function updateShowcase(target: HTMLElement) {
    const showcase = slot('showcase');
    const feedback = showcase.querySelector<HTMLElement>('.showcase-feedback')!;
    const { preview } = target.dataset;
    const label = target.getAttribute('aria-label') || target.textContent?.trim();
    let message = label ? `已点击 ${label}` : '';
    if (preview === 'equipment' || preview === 'buy') {
      for (const tab of showcase.querySelectorAll<HTMLButtonElement>('.pop-sidebar-tab')) {
        const selected = tab === target;
        tab.classList.toggle('pop-btn--selected', selected);
        tab.classList.toggle('pop-btn--default', !selected);
        tab.classList.toggle('pop-shadow--yellow', selected);
        tab.classList.toggle('pop-shadow--cyan', !selected);
        tab.setAttribute('aria-pressed', String(selected));
        uiCtx.refresh(tab);
      }
      message = `已切换到${label}`;
    } else if (preview === 'prev' || preview === 'next') {
      showcasePage = (showcasePage - 1 + (preview === 'next' ? 1 : 2)) % 3 + 1;
      showcase.querySelector('.showcase-page')!.textContent = `${showcasePage} / 3`;
      message = `已翻到第 ${showcasePage} 页`;
    } else if (preview === 'expand') {
      showcaseExpanded = !showcaseExpanded;
      target.classList.toggle('is-expanded', showcaseExpanded);
      target.setAttribute('aria-expanded', String(showcaseExpanded));
      showcase.querySelector<HTMLElement>('.showcase-details')!.hidden = !showcaseExpanded;
      message = showcaseExpanded ? '已展开示例说明' : '已折叠示例说明';
    } else if (preview === 'filter') {
      showcaseFilter = !showcaseFilter;
      target.setAttribute('aria-pressed', String(showcaseFilter));
      target.classList.toggle('pop-btn--selected', showcaseFilter);
      target.classList.toggle('pop-btn--default', !showcaseFilter);
      for (const control of showcase.querySelectorAll<HTMLElement>('.pop-tier--xs')) {
        control.hidden = showcaseFilter;
      }
      uiCtx.refresh(target);
      message = showcaseFilter ? '已开启样板筛选' : '已关闭样板筛选';
    }
    feedback.textContent = `${message} · ${++showcaseClicks}`;
  }

  const buildShowcase = () => {
    rebuild('showcase', 'pop-component-showcase-v1', parent => {
      const header = el('div', 'showcase-header');
      const titleGroup = el('div');
      titleGroup.append(
        el('span', 'showcase-title', '波普 UI 工程底座 & 公共组件样板'),
        el('span', 'showcase-sub', 'POP UI COMPONENTS // 63 SVGS & 8 PLATES'),
      );
      const feedback = el('output', 'showcase-feedback', '点击控件可查看反馈');
      feedback.setAttribute('role', 'status');
      header.append(titleGroup, feedback, popCloseButton(uiCtx, { theme: 'dark', action: 'toggle-showcase' }));

      const oneTheme = kitTheme === 'light' || kitTheme === 'dark';
      const grid = el('div', oneTheme ? 'showcase-grid showcase-grid--single' : 'showcase-grid');

      // 左区：浅色主组件库 pZJ7i
      const lightZone = el('div', 'showcase-zone showcase-zone--light');
      lightZone.append(el('div', 'showcase-zone-title', 'pZJ7i // 浅色波普组件库'));

      const row1 = el('div', 'showcase-row');
      const prev = popPagerButton(uiCtx, 'prev', 'showcase-feedback');
      const next = popPagerButton(uiCtx, 'next', 'showcase-feedback');
      const expand = popExpandButton(uiCtx, false, 'showcase-feedback');
      const filter = popFilterButton(uiCtx, 'showcase-feedback');
      prev.dataset.preview = 'prev';
      next.dataset.preview = 'next';
      expand.dataset.preview = 'expand';
      filter.dataset.preview = 'filter';
      filter.setAttribute('aria-pressed', 'false');
      expand.setAttribute('aria-controls', 'pop-showcase-details');
      row1.append(
        popBackButton(uiCtx, { action: 'toggle-showcase' }),
        popCloseButton(uiCtx, { theme: 'light', action: 'toggle-showcase' }),
        popSidebarTab(uiCtx, { label: '装备', selected: false, action: 'showcase-feedback', dataset: { preview: 'equipment' } }),
        popSidebarTab(uiCtx, { label: '购买', selected: true, action: 'showcase-feedback', dataset: { preview: 'buy' } }),
        prev, el('span', 'showcase-page', '1 / 3'), next, expand, filter,
      );

      const row2 = el('div', 'showcase-row');
      row2.append(
        popButton(uiCtx, { label: 'XS 迷你签', tier: 'xs', variant: 'default', action: 'showcase-feedback' }),
        popButton(uiCtx, { label: 'S 常规钮', tier: 's', variant: 'selected', action: 'showcase-feedback' }),
        popButton(uiCtx, { label: '确认主钮', tier: 's', variant: 'primary', action: 'preview-confirm-light', className: 'pop-modal-confirm-btn' }),
        popButton(uiCtx, { label: '取消', tier: 's', variant: 'default', shadow: 'none', keycap: 'ESC', action: 'preview-confirm-light', className: 'pop-modal-cancel-btn' }),
        popCashCapsule(uiCtx, '100,000'),
        popKeycap(uiCtx, 'SPACE', 'dark'),
        popKeycap(uiCtx, 'E', 'yellow'),
      );

      const row3 = el('div', 'showcase-row');
      row3.append(
        popPotentialEntry(uiCtx, '突飞猛进', 'showcase-feedback'),
        popButton(uiCtx, {
          label: '打开「尚未完成」弹窗',
          tier: 's',
          variant: 'default',
          iconSrc: UI_ICONS.settingsGear,
          action: 'unfinished',
          dataset: { feature: '深海秘宝', theme: 'light' },
        }),
      );

      const loadingBar = popProgressBar(uiCtx, { variant: 'loading', ratio: 0.74, badgeText: '74%' });

      const themeRow = el('div', 'showcase-row');
      for (const [id, theme] of Object.entries(LOADING_THEMES)) {
        const chip = el('span', `showcase-theme-chip showcase-theme-chip--${id}`);
        const img = el('img');
        img.src = resolveUrl(LOADING_PATTERNS.helm);
        img.alt = theme.name;
        chip.append(img, el('span', '', theme.name));
        themeRow.append(chip);
      }

      const details = el('p', 'showcase-details', '此处展示展开与折叠状态。');
      details.id = 'pop-showcase-details';
      details.hidden = true;
      lightZone.append(row1, details, row2, row3, loadingBar, themeRow);

      // 右区：深色水下组件库 e9Ow3
      const darkZone = el('div', 'showcase-zone showcase-zone--dark');
      darkZone.append(el('div', 'showcase-zone-title', 'e9Ow3 // 深色水下组件库'));

      const darkRow1 = el('div', 'showcase-row');
      darkRow1.append(
        popTopTimer(uiCtx, '09:42', false),
        popTopTimer(uiCtx, '02:15', true),
        popCloseButton(uiCtx, { theme: 'dark', action: 'toggle-showcase' }),
        popKeycap(uiCtx, 'I', 'yellow'),
      );

      const darkRow2 = el('div', 'showcase-row');
      darkRow2.append(
        popProgressBar(uiCtx, { variant: 'health', ratio: 1.0, badgeText: '100/100', fillTone: 'white' }),
        popProgressBar(uiCtx, { variant: 'health', ratio: 0.38, badgeText: '38/100', fillTone: 'magenta' }),
      );

      const darkRow3 = el('div', 'showcase-row');
      darkRow3.append(
        popSquareSlot(uiCtx, { size: 'hud', theme: 'dark' }),
        popSquareSlot(uiCtx, { size: 'hud', theme: 'dark', label: '撬棍', action: 'showcase-feedback', iconSrc: TOOL_ICONS.crowbar, keycap: '1', selected: true, durabilityRatio: 1 }),
        popSquareSlot(uiCtx, { size: 'hud', theme: 'dark', label: '鱼叉枪', action: 'showcase-feedback', iconSrc: TOOL_ICONS.harpoon, keycap: '2', countText: '6', durabilityRatio: 0.8 }),
        popSquareSlot(uiCtx, { size: 'hud', theme: 'dark', label: '维修包', action: 'showcase-feedback', iconSrc: TOOL_ICONS.repair, keycap: '3', countText: '2' }),
        popSquareSlot(uiCtx, { size: 'hud', theme: 'dark', label: '核心潜能', action: 'showcase-feedback', iconSrc: UI_ICONS.potentialSkillBolt, keycap: 'E', countText: '2/3' }),
        popSquareSlot(uiCtx, { size: 'bag', theme: 'dark', label: '红宝石', action: 'showcase-feedback', iconSrc: ITEM_ICONS.ruby }),
        popSquareSlot(uiCtx, { size: 'bag', theme: 'dark', label: '王冠', action: 'showcase-feedback', iconSrc: ITEM_ICONS.crown }),
      );

      const darkRow4 = el('div', 'showcase-row');
      darkRow4.append(
        popButton(uiCtx, { label: '取消', tier: 's', variant: 'dark-default', keycap: 'ESC', action: 'preview-confirm-dark', className: 'pop-modal-cancel-btn' }),
        popButton(uiCtx, { label: '深色确认', tier: 's', variant: 'dark-primary', action: 'preview-confirm-dark', className: 'pop-modal-confirm-btn' }),
        popButton(uiCtx, {
          label: '深色未完成弹窗',
          tier: 's',
          variant: 'dark-default',
          action: 'unfinished',
          dataset: { feature: '水下设置', theme: 'dark' },
        }),
      );

      darkZone.append(darkRow1, darkRow2, darkRow3, darkRow4);
      lightZone.hidden = kitTheme === 'dark';
      darkZone.hidden = kitTheme === 'light';
      grid.append(lightZone, darkZone);

      // 底部全量 63 枚 SVG 图标验收条
      const iconPaths = ALL_REGISTERED_RESOURCES.filter(p => p.endsWith('.svg'));
      const iconsBar = el('div', 'showcase-icons-bar');
      iconsBar.append(el('div', 'showcase-zone-title', `SVG REGISTRY CHECK // ${iconPaths.length} ICONS LOADED`));
      const iconsGrid = el('div', 'showcase-icons-grid');
      for (const path of iconPaths) {
        const cell = el('div', 'showcase-icon-cell');
        cell.title = path;
        const img = el('img');
        img.src = resolveUrl(path);
        img.alt = path;
        cell.append(img);
        iconsGrid.append(cell);
      }
      iconsBar.append(iconsGrid);

      parent.append(header, grid, iconsBar);
    });
  };

  function cancelRevealTimer(entry: ModalEntry) {
    if (entry.revealTimer === undefined) return;
    clearTimeout(entry.revealTimer);
    entry.revealTimer = undefined;
  }

  function clearPinInline(pinButton: HTMLElement) {
    pinButton.style.removeProperty('left');
    pinButton.style.removeProperty('top');
    pinButton.style.removeProperty('transform');
  }

  function cancelProfileModalContentMotion(entry: ModalEntry) {
    if (!entry.contentTweens?.length) return;
    for (const handle of entry.contentTweens) handle.cancel();
    entry.contentTweens = undefined;
    for (const node of entry.panel.querySelectorAll<HTMLElement>('.profile-id-card, .profile-summary, .profile-stats, .profile-stat-metric')) {
      node.style.removeProperty('margin-left');
      node.style.removeProperty('margin-top');
      node.style.removeProperty('opacity');
    }
  }

  function playProfileModalContentMotion(entry: ModalEntry) {
    const kind = entry.spec.kind;
    if (kind !== 'diver-profile' && kind !== 'profile-rewards') return;
    const handles: TweenHandle[] = [];
    const track = (handle: TweenHandle) => {
      handles.push(handle);
      return handle;
    };
    const {
      duration, easing, cardOffsetX, summaryOffsetY, summaryDelay,
      statsOffsetY, statsDelay, metricOffsetY, metricBaseDelay, metricStepDelay, metricDuration,
      meritFillDuration, meritFillDelay,
    } = MOTION.profileEnterStagger;

    if (kind === 'diver-profile') {
      const slideBlock = (selector: string, prop: 'margin-left' | 'margin-top', fromPx: number, delay: number, ms = duration) => {
        const node = entry.panel.querySelector<HTMLElement>(selector);
        if (!node) return;
        const end = { [prop]: '0px', opacity: '1' };
        const handle = track(tweenFrames(node, [prop, 'opacity'], [
          { [prop]: `${fromPx}px`, opacity: '0', easing },
          end,
        ], { channel: 'profile-stagger', duration: ms, delay, end }));
        void handle.finished.then(completed => {
          if (!completed || !node.isConnected) return;
          node.style.removeProperty(prop);
          node.style.removeProperty('opacity');
        });
      };
      slideBlock('.profile-id-card', 'margin-left', cardOffsetX, 0);
      slideBlock('.profile-summary', 'margin-top', summaryOffsetY, summaryDelay);
      slideBlock('.profile-stats', 'margin-top', statsOffsetY, statsDelay);
      entry.panel.querySelectorAll<HTMLElement>('.profile-stat-metric').forEach((metric, index) => {
        const end = { marginTop: '0px', opacity: '1' };
        const handle = track(tweenFrames(metric, ['margin-top', 'opacity'], [
          { marginTop: `${metricOffsetY}px`, opacity: '0', easing },
          end,
        ], {
          channel: 'profile-stagger',
          duration: metricDuration,
          delay: metricBaseDelay + index * metricStepDelay,
          end,
        }));
        void handle.finished.then(completed => {
          if (!completed || !metric.isConnected) return;
          metric.style.removeProperty('margin-top');
          metric.style.removeProperty('opacity');
        });
      });
    }

    for (const fill of entry.panel.querySelectorAll<HTMLElement>('.profile-merit-fill')) {
      const ratio = Number(fill.dataset.targetRatio);
      if (!Number.isFinite(ratio)) continue;
      const targetWidth = `${(Math.max(0, Math.min(1, ratio)) * 100).toFixed(2)}%`;
      track(tweenFrames(fill, ['width'], [
        { width: '0%', easing },
        { width: targetWidth },
      ], {
        channel: 'profile-merit',
        duration: meritFillDuration,
        delay: kind === 'diver-profile' ? meritFillDelay : summaryDelay,
        end: { width: targetWidth },
      }));
    }

    if (handles.length) entry.contentTweens = handles;
  }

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

  function pushModal(spec: ModalSpec, opts?: { immediateScrim?: boolean }): boolean {
    const previous = topModal();
    if (previous && JSON.stringify(previous.spec) === JSON.stringify(spec)) return false;

    const element = el('div', 'modal-stack-entry');
    const scrim = el('div', 'modal-stack-scrim');
    const rewards = spec.kind === 'profile-rewards' ? renderLevelRewards(uiCtx, latestState!.company.profile) : undefined;
    const panel = spec.kind === 'profile-rewards' ? rewards!.root : buildModalPanel(spec);
    const entry: ModalEntry = { id: ++modalSequence, spec, element, panel, scrim, rewards };
    const pinButton = panel.querySelector<HTMLElement>('.pop-modal-pin-close');
    element.dataset.modalId = String(entry.id);
    element.dataset.modalPhase = 'enter';
    element.dataset.modalReveal = 'hidden';
    if (panel.dataset.modalKind === 'confirm') element.dataset.modalKind = 'confirm';
    if (pinButton) element.dataset.hasPinClose = 'true';
    scrim.setAttribute('aria-hidden', 'true');
    panel.inert = true;
    element.append(scrim, panel);
    tweenTo(panel, { y: STAGE.height }, { ...modalSlide, duration: 0 });
    tweenTo(scrim, { opacity: opts?.immediateScrim ? 1 : 0 }, { duration: 0 });
    for (const name of ['start-screen', 'hub', 'contracts', 'prep', 'dive', 'result', 'showcase'] as const) {
      popMotion.resetScope(slot(name), false);
    }
    if (previous) popMotion.resetScope(previous.panel);
    if (previous?.spec.kind === 'hub-menu') {
      modalStack.pop();
      leavingHubMenu = previous;
      leaveModal(previous, () => {
        releaseModal(previous);
        leavingHubMenu = undefined;
        renderLocalModals();
      });
    }
    modalStack.push(entry);
    slot('modal-layer').append(element);
    render();
    rewards?.revealSelection();

    const slide = tweenTo(panel, { y: 0 }, { ...modalSlide, ...MOTION.modalEnter });
    if (!opts?.immediateScrim) tweenTo(scrim, { opacity: 1 }, MOTION.scrimEnter);
    if (pinButton) {
      const origin = readPinOrigin(pinButton);
      entry.pinOrigin = origin;
      const pinTween = tweenFrames(
        pinButton,
        ['left', 'top', 'transform'],
        buildModalPinKeyframes(MOTION.modalPin.samples, STAGE.height, origin),
        {
          channel: 'pin',
          duration: MOTION.modalEnter.duration,
          easing: 'linear',
        },
      );
      void pinTween.finished.then(completed => {
        if (completed && element.dataset.modalPhase === 'enter') clearPinInline(pinButton);
      });
    }
    void slide.finished.then(completed => {
      if (!completed || element.dataset.modalPhase !== 'enter') return;
      if (pinButton) {
        cancelTweens(pinButton, 'pin');
        clearPinInline(pinButton);
      }
      element.dataset.modalPhase = 'open';
      panel.inert = false;
      if (entry.spec.kind === 'profile-editor' && entry.spec.field !== 'avatarId') {
        const input = panel.querySelector<HTMLInputElement | HTMLTextAreaElement>('.profile-editor-input');
        if (input) {
          input.focus();
          const end = input.value.length;
          input.setSelectionRange?.(end, end);
        }
      }
      if (reducedMotion()) {
        element.dataset.modalReveal = 'settled';
        popMotion.syncHover(panel);
        return;
      }
      element.dataset.modalReveal = 'content';
      playProfileModalContentMotion(entry);
      entry.revealTimer = setTimeout(() => {
        if (disposed || element.dataset.modalPhase !== 'open') return;
        element.dataset.modalReveal = 'shadow';
        entry.revealTimer = setTimeout(() => {
          entry.revealTimer = undefined;
          if (disposed || element.dataset.modalPhase !== 'open') return;
          element.dataset.modalReveal = 'settled';
          popMotion.syncHover(panel);
        }, MOTION.modalShadowMs);
      }, MOTION.modalRevealMs);
    });
    return true;
  }

  function leaveModal(entry: ModalEntry, finish?: () => void, opts?: { replace?: boolean }): Promise<boolean> {
    const { element, panel, scrim } = entry;
    const wasEntering = element.dataset.modalPhase === 'enter';
    const delay = wasEntering ? 0 : (opts?.replace ? MOTION.modalReplaceFoldMs : MOTION.modalFoldMs);
    const leaveTiming = opts?.replace ? MOTION.modalReplaceLeave : MOTION.modalLeave;
    cancelRevealTimer(entry);
    cancelProfileModalContentMotion(entry);
    const coverMenu = panel.querySelector<HTMLElement>('.profile-cover-menu');
    if (coverMenu) {
      cancelTweens(coverMenu);
      const menuShadow = coverMenu.querySelector<HTMLElement>(':scope > .pop-shadow');
      if (menuShadow) cancelTweens(menuShadow);
    }
    popMotion.resetScope(panel);
    if (wasEntering) element.dataset.pinShadow = 'hidden';
    element.dataset.modalPhase = 'leave';
    element.dataset.modalReveal = 'hidden';
    panel.inert = true;

    cancelTweens(panel);
    const rawPanelY = panel.style.getPropertyValue('margin-top')
      || panel.ownerDocument.defaultView?.getComputedStyle(panel).getPropertyValue('margin-top')
      || '0';
    const panelStartY = Number.parseFloat(rawPanelY) || 0;
    const slide = tweenTo(panel, { y: STAGE.height }, { ...modalSlide, ...leaveTiming, delay });
    const fade = opts?.replace
      ? { finished: Promise.resolve(true) }
      : tweenTo(scrim, { opacity: 0 }, { ...leaveTiming, delay });

    const pinButton = panel.querySelector<HTMLElement>('.pop-modal-pin-close');
    if (pinButton && !reducedMotion()) {
      cancelTweens(pinButton, 'pin');
      const origin = entry.pinOrigin ?? readPinOrigin(pinButton);
      const parsePx = (raw: string, fallback: number) => (raw && raw !== 'auto' ? Number.parseFloat(raw) || 0 : fallback);
      const style = pinButton.ownerDocument.defaultView?.getComputedStyle(pinButton);
      const startLeft = parsePx(pinButton.style.getPropertyValue('left') || style?.getPropertyValue('left') || '', origin.x);
      const startTop = parsePx(pinButton.style.getPropertyValue('top') || style?.getPropertyValue('top') || '', origin.y);
      const startScale = readPinScale(pinButton);
      const endScale = Math.max(startScale, MOTION.modalPinLeave.scale);
      const startScreenX = startLeft - origin.x;
      const startScreenY = (startTop - origin.y) + panelStartY;
      const target = computePinLeaveTarget(
        pinButton,
        slot('stage'),
        startScreenX,
        startScreenY,
        startScale,
        endScale,
      );
      const leaveFrames = buildModalPinLeaveKeyframes({
        origin,
        startLeft,
        startTop,
        startScale,
        panelStartY,
        endScreenX: target.dx,
        endScreenY: target.dy,
        endScale,
      });
      tweenFrames(pinButton, ['left', 'top', 'transform'], leaveFrames, {
        channel: 'pin',
        duration: MOTION.modalLeave.duration,
        easing: 'linear',
        delay,
      });
    }

    return Promise.all([slide.finished, fade.finished]).then(([slid, faded]) => {
      if (slid && faded) finish?.();
      return slid && faded;
    });
  }

  function releaseModal(entry: ModalEntry) {
    const { element, panel, scrim } = entry;
    cancelRevealTimer(entry);
    cancelProfileModalContentMotion(entry);
    const coverMenu = panel.querySelector<HTMLElement>('.profile-cover-menu');
    if (coverMenu) {
      cancelTweens(coverMenu);
      const menuShadow = coverMenu.querySelector<HTMLElement>(':scope > .pop-shadow');
      if (menuShadow) cancelTweens(menuShadow);
    }
    popMotion.resetScope(panel);
    const pinButton = panel.querySelector<HTMLElement>('.pop-modal-pin-close');
    if (pinButton) {
      cancelTweens(pinButton);
      clearPinInline(pinButton);
    }
    cancelTweens(panel);
    cancelTweens(scrim);
    uiCtx.release(element);
    element.remove();
  }

  function popModal(entry: ModalEntry) {
    leaveModal(entry, () => {
      modalStack.pop();
      releaseModal(entry);
      const revealed = topModal();
      if (revealed && pendingEscapePops > 0) {
        pendingEscapePops--;
        popModal(revealed);
      } else if (!revealed && entry.spec.kind === 'esc-menu' && diving) post({ action: 'resume' });
      render();
    });
  }

  function clearModalStack() {
    for (const entry of modalStack) releaseModal(entry);
    if (leavingHubMenu) {
      releaseModal(leavingHubMenu);
      leavingHubMenu = undefined;
    }
    modalStack.length = 0;
    pendingEscapePops = 0;
  }

  function setCoverMenuOpen(panel: HTMLElement, open: boolean): boolean {
    const menu = panel.querySelector<HTMLElement>('.profile-cover-menu');
    const toggle = panel.querySelector<HTMLElement>('.profile-cover-more');
    if (!menu || !toggle) return false;
    const wasOpen = toggle.getAttribute('aria-expanded') === 'true'
      || (!menu.hidden && menu.dataset.menuPhase !== 'leave');
    if (wasOpen === open) return false;
    const menuShadow = menu.querySelector<HTMLElement>(':scope > .pop-shadow');
    const clearMenuInline = () => {
      menu.style.removeProperty('margin-top');
      menu.style.removeProperty('opacity');
      if (menuShadow) {
        menuShadow.style.removeProperty('margin-left');
        menuShadow.style.removeProperty('margin-top');
        menuShadow.style.removeProperty('opacity');
      }
    };
    toggle.setAttribute('aria-expanded', String(open));
    cancelTweens(menu, 'cover-menu');
    if (menuShadow) cancelTweens(menuShadow, 'cover-menu-shadow');

    if (open) {
      menu.hidden = false;
      menu.dataset.menuPhase = 'open';
      uiCtx.refresh(menu);
      for (const item of menu.querySelectorAll<HTMLElement>('.profile-cover-menu-item')) uiCtx.refresh(item);
      if (reducedMotion()) {
        clearMenuInline();
        return true;
      }
      const startTop = menu.style.getPropertyValue('margin-top') || `-${MOTION.profileCoverMenuOffset}px`;
      const startOpacity = menu.style.getPropertyValue('opacity') || '0';
      const bodyEnd = { marginTop: '0px', opacity: '1' };
      const bodyTween = tweenFrames(menu, ['margin-top', 'opacity'], [
        { marginTop: startTop, opacity: startOpacity, easing: MOTION.profileCoverMenuEnter.easing },
        bodyEnd,
      ], {
        channel: 'cover-menu',
        duration: MOTION.profileCoverMenuEnter.duration,
        end: bodyEnd,
      });
      if (menuShadow) {
        const shadowLeft = menuShadow.style.getPropertyValue('margin-left') || '0px';
        const shadowTop = menuShadow.style.getPropertyValue('margin-top') || '0px';
        const shadowOpacity = menuShadow.style.getPropertyValue('opacity') || '0';
        const shadowEnd = { marginLeft: `${OFFSETS.m}px`, marginTop: `${OFFSETS.m}px`, opacity: '1' };
        const shadowTween = tweenFrames(menuShadow, ['margin-left', 'margin-top', 'opacity'], [
          { marginLeft: shadowLeft, marginTop: shadowTop, opacity: shadowOpacity, easing: MOTION.profileCoverMenuShadow.easing },
          shadowEnd,
        ], {
          channel: 'cover-menu-shadow',
          duration: MOTION.profileCoverMenuShadow.duration,
          delay: MOTION.profileCoverMenuShadowDelay,
          end: shadowEnd,
        });
        void Promise.all([bodyTween.finished, shadowTween.finished]).then(([b, s]) => {
          if (b && s && menu.isConnected && menu.dataset.menuPhase === 'open') clearMenuInline();
        });
      } else {
        void bodyTween.finished.then(completed => {
          if (completed && menu.isConnected && menu.dataset.menuPhase === 'open') clearMenuInline();
        });
      }
      return true;
    }

    for (const item of menu.querySelectorAll<HTMLElement>('.profile-cover-menu-item')) {
      if (item.dataset.hovered) {
        delete item.dataset.hovered;
        uiCtx.refresh(item);
      }
    }
    if (reducedMotion()) {
      clearMenuInline();
      menu.hidden = true;
      delete menu.dataset.menuPhase;
      return true;
    }
    menu.dataset.menuPhase = 'leave';
    const bodyEnd = { marginTop: `-${MOTION.profileCoverMenuOffset}px`, opacity: '0' };
    const bodyTween = tweenFrames(menu, ['margin-top', 'opacity'], [
      {
        marginTop: menu.style.getPropertyValue('margin-top') || '0px',
        opacity: menu.style.getPropertyValue('opacity') || '1',
        easing: MOTION.profileCoverMenuLeave.easing,
      },
      bodyEnd,
    ], {
      channel: 'cover-menu',
      duration: MOTION.profileCoverMenuLeave.duration,
      end: bodyEnd,
    });
    const shadowTween = menuShadow
      ? tweenFrames(menuShadow, ['margin-left', 'margin-top', 'opacity'], [
        {
          marginLeft: menuShadow.style.getPropertyValue('margin-left') || `${OFFSETS.m}px`,
          marginTop: menuShadow.style.getPropertyValue('margin-top') || `${OFFSETS.m}px`,
          opacity: menuShadow.style.getPropertyValue('opacity') || '1',
          easing: MOTION.profileCoverMenuShadowLeave.easing,
        },
        { marginLeft: '0px', marginTop: '0px', opacity: '0' },
      ], {
        channel: 'cover-menu-shadow',
        duration: MOTION.profileCoverMenuShadowLeave.duration,
        end: { marginLeft: '0px', marginTop: '0px', opacity: '0' },
      })
      : { finished: Promise.resolve(true) };
    void Promise.all([bodyTween.finished, shadowTween.finished]).then(([b, s]) => {
      if (!b || !s || !menu.isConnected || menu.dataset.menuPhase !== 'leave') return;
      menu.hidden = true;
      delete menu.dataset.menuPhase;
      clearMenuInline();
    });
    return true;
  }

  function replaceProfileModal(entry: ModalEntry, next: ModalSpec) {
    if (entry.element.dataset.modalPhase === 'leave') return;
    leaveModal(entry, () => {
      modalStack.pop();
      releaseModal(entry);
      pushModal(next, { immediateScrim: true });
    }, { replace: true });
  }

  function renderLocalModals() {
    const hiddenFor3dPreview = previewRequestPending || !!(latestState?.gallery || latestState?.roomLab);
    const showShowcase = showcaseOpen && !hiddenFor3dPreview;
    const top = topModal();
    const modalVisible = !!top || !!leavingHubMenu;
    for (const entry of modalStack) entry.element.inert = entry !== top;
    if (leavingHubMenu) leavingHubMenu.element.inert = !!top;
    show('showcase', showShowcase);
    if (showShowcase) buildShowcase();
    show('modal-layer', modalVisible);

    const background = modalVisible || showShowcase || loading;
    const start = basePage === 'start' && (!latestState || latestState.screen === 'base');
    if (!deferRouteRender) show('start-screen', start && !showShowcase && !hiddenFor3dPreview);
    for (const name of ['start-screen', 'hub', 'contracts', 'equipment', 'prep', 'cockpit', 'dive', 'result'] as const) {
      const screen = slot(name);
      if (screen.inert !== background) screen.inert = background;
    }
    slot('showcase').inert = modalVisible || loading;
    slot('modal-layer').inert = loading;

    if (latestState && basePage === 'hub') {
      const { money, profile } = latestState.company;
      const value = formatHubMoney(money);
      for (const node of shadow.querySelectorAll<HTMLElement>('[data-company-money]')) {
        if (node.textContent !== value) {
          const hadValue = node.textContent !== '';
          node.textContent = value;
          if (hadValue) animateHudValueHop(node, COLORS.accentCyan);
        }
      }
      syncHubProfile(uiCtx, shadow, profile);
      for (const entry of modalStack) {
        if (entry.spec.kind === 'diver-profile') syncDiverProfile(uiCtx, entry.panel, profile, money);
        entry.rewards?.sync(profile);
      }
    }
  }


  function buildModalPanel(modal: Exclude<ModalSpec, { kind: 'profile-rewards' }>): HTMLElement {
    switch (modal.kind) {
      case 'settings':
      case 'new':
      case 'exit':
        return renderStartOverlay(uiCtx, modal.kind);
      case 'hub-menu':
        return renderHubMenu(uiCtx);
      case 'diver-profile':
        return renderDiverProfile(uiCtx, latestState!.company.profile, latestState!.company.money);
      case 'profile-editor':
        return renderProfileEditor(uiCtx, latestState!.company.profile, modal.field, profileAvatarDraft);
      case 'profile-details':
        return popUnfinishedModal(uiCtx, { feature: '查看详细数据', closeAction: 'profile-back' });
      case 'exit-browser':
        return popConfirmModal(uiCtx, {
          title: '退出游戏',
          subtitle: 'EXIT',
          heading: '请关闭浏览器标签页退出游戏',
          message: '',
          showCancel: false,
          confirmAction: 'close-modal',
          cancelAction: 'close-modal',
        });
      case 'unfinished':
        return popUnfinishedModal(uiCtx, { feature: modal.feature, theme: modal.theme });
      case 'confirm-light':
      case 'confirm-dark':
        return popConfirmModal(uiCtx, {
          theme: modal.kind === 'confirm-light' ? 'light' : 'dark',
          title: '确认操作',
          subtitle: 'CONFIRM',
          heading: '确定要执行此操作吗？',
          message: '二次确认补充说明槽位',
          confirmAction: 'close-modal',
          cancelAction: 'close-modal',
        });
      case 'contract-feedback': {
        const { reason } = modal;
        const title = reason === 'tickets' ? '刷新合同' : reason === 'scene' ? '下潜失败' : '签署合同';
        const heading = reason === 'tickets' ? '刷新券不足' : reason === 'scene' ? '作业海域加载失败' : ZH.cannotAfford;
        return popConfirmModal(uiCtx, {
          title,
          heading,
          message: '',
          showCancel: false,
          confirmAction: 'close-modal',
          cancelAction: 'close-modal',
        });
      }
      case 'abort-confirm':
        return popConfirmModal(uiCtx, {
          theme: 'dark',
          title: '直接放弃',
          subtitle: 'EMERGENCY RESCUE',
          heading: '确认呼叫紧急救援？',
          message: '背包内未存入安全箱的打捞品将会全部遗失，入场费不退还。',
          confirmLabel: '确认放弃',
          confirmAction: 'confirm-abort',
          cancelAction: 'close-modal',
        });
      case 'esc-menu': {
        const { root, body } = popPanel(uiCtx, {
          theme: 'dark',
          shadow: 'yellow',
          title: '菜单',
          subtitle: 'MENU',
          closeAction: 'close-modal',
        });
        const actions = el('div', 'showcase-row');
        actions.append(
          popButton(uiCtx, {
            label: '设置',
            tier: 'm',
            variant: 'dark-default',
            iconSrc: UI_ICONS.settingsGear,
            action: 'unfinished',
            dataset: { feature: '设置', theme: 'dark' },
          }),
          popButton(uiCtx, {
            label: '直接放弃',
            tier: 'm',
            variant: 'dark-default',
            iconSrc: UI_ICONS.warning,
            action: 'open-abort-confirm',
          }),
          popButton(uiCtx, {
            label: '继续下潜',
            tier: 'm',
            variant: 'dark-primary',
            action: 'close-modal',
          }),
        );
        body.append(actions);
        return root;
      }
    }
  }

  function renderDive(s: State, firstPerson: boolean) {
    const seconds = Math.ceil(s.oxygen);
    const low = seconds <= RULES.warningSeconds;
    const clockText = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    rebuild('dive-timer', `${clockText}|${low}`, parent => {
      parent.append(popTopTimer(uiCtx, clockText, low));
    });
    rebuild('dive-cash', String(s.value), parent => {
      parent.append(popCashCapsule(uiCtx, money(s.value)));
    });
    const hp = Math.ceil(s.durability);
    const hpMax = Math.ceil(s.maxDurability);
    rebuild('dive-health', `${hp}|${hpMax}`, parent => {
      parent.append(popProgressBar(uiCtx, {
        variant: 'health',
        ratio: hpMax > 0 ? hp / hpMax : 0,
        badgeText: `${hp}/${hpMax}`,
      }));
    });
    rebuild('dive-tools', JSON.stringify([s.loadout, s.activeSlot, s.tool, s.spears, s.kits]), parent => {
      const tools = s.loadout ?? COMBAT.tools.map(tool => ({ id: tool, icon: tool, name: ZH.tools[tool] }));
      tools.forEach((item, idx) => {
        const count = item?.id === 'harpoon' ? s.spears : !s.loadout && item?.id === 'repair' ? s.kits : null;
        parent.append(popSquareSlot(uiCtx, {
          size: 'hud',
          theme: 'dark',
          iconSrc: item ? TOOL_ICONS[item.icon as keyof typeof TOOL_ICONS] : undefined,
          label: item?.name,
          keycap: String(idx + 1),
          selected: s.loadout ? idx === s.activeSlot : s.tool === item?.id,
          countText: count !== null ? String(count) : undefined,
        }));
      });
    });
    rebuild('dive-esc', 'esc-btn', parent => {
      parent.append(popButton(uiCtx, {
        label: '菜单',
        tier: 's',
        variant: 'dark-default',
        keycap: 'ESC',
        action: 'open-esc',
      }));
    });

    // 准星下交互提示
    let title = '', meta = '', color = '', note = '', progress: number | null = null;
    let keys: KeyHint[] = [];
    if (firstPerson) {
      const target = s.target;
      const item = target?.type === 'item' ? s.ground.find(i => i.uid === target.id) : undefined;
      const c = target?.type === 'container' ? s.containers.find(x => x.id === target.id) : undefined;
      if (item) {
        title = itemName(item);
        color = QUALITY_COLORS[ITEMS[item.id].quality];
        meta = `${short(item.price)}  ${item.kg} kg`;
        keys = [['F', ZH.actions.pickup], ['G', ZH.actions.takeAll]];
        if (s.full) note = ZH.full;
      } else if (c) {
        title = ZH.containers[c.kind as ContainerKind];
        if (c.opening.done) meta = ZH.opened;
        else {
          keys = [['F', c.kind === 'locker' || c.kind === 'small' ? ZH.actions.open : ZH.actions.hold]];
          if (c.opening.started) progress = c.opening.progress;
        }
      } else if (target?.type === 'boat') {
        keys = [['F', ZH.actions.extract]];
      }
    }
    rebuild('target', `${title}|${meta}|${color}`, parent => {
      parent.textContent = title;
      parent.style.color = color;
      if (meta) parent.append(el('span', 'meta', meta));
    });
    rebuild('actions', keys.map(k => k.join(':')).join(','), parent => {
      for (const [key, label] of keys) {
        const chip = el('span', 'act');
        chip.append(popKeycap(uiCtx, key, 'yellow'));
        if (label) chip.append(el('span', '', label));
        parent.append(chip);
      }
    });
    show('open-bar', progress !== null);
    width('open-fill', progress ?? 0);
    text('message', note);
    slot('reticle').classList.toggle('hot', keys.length > 0);
  }

  function renderInventory(s: State) {
    rebuild('bag-slots', JSON.stringify([s.bag.items, s.safetyBox]), parent => {
      for (let index = 0; index < RULES.slots; index++) {
        const item = s.bag.items[index];
        const label = item ? itemName(item) : '';
        const slot = popSquareSlot(uiCtx, { size: 'bag', iconSrc: item ? ITEM_ICONS[item.id] : undefined,
          label: s.safetyBox && item ? '存入备用安全箱：' + label : label,
          action: s.safetyBox && item ? 'safety-store' : undefined, dataset: { index: String(index) } });
        parent.append(slot);
      }
      if (s.safetyBox) {
        const item = s.safetyBox.item;
        const slot = popSquareSlot(uiCtx, { size: 'bag', iconSrc: item ? ITEM_ICONS[item.id] : undefined,
          label: item ? '取出' + itemName(item) : '备用安全箱', action: item ? 'safety-remove' : undefined });
        slot.title = '备用安全箱';
        parent.append(slot);
      }
    });
    text('bag-total', '¥ ' + money(s.value));
  }

  function renderResult(s: State) {
    const r = s.settlement;
    if (!r) return;
    const key = `${s.seed}|${r.outcome}|${r.failure}|${r.sales}|${r.items.length}`;
    rebuild('result-card', key, parent => {
      const ok = r.outcome === 'success';
      const title = ok ? ZH.success : r.failure === 'breach' ? '装备密封破损' : '氧气耗尽';
      const sub = ok ? 'EXTRACTION COMPLETE' : 'EMERGENCY RESCUE';
      const { root, body } = popPanel(uiCtx, {
        theme: 'light',
        shadow: 'cyan',
        title,
        subtitle: sub,
      });
      body.append(
        el('p', 'pop-confirm-heading', `带出总价值  ¥ ${money(r.sales)}`),
        el('p', 'pop-confirm-message', ok ? ZH.recovered : '你呼叫了紧急救援'),
      );
      const grid = el('div', 'showcase-row');
      for (const item of r.items) {
        grid.append(popSquareSlot(uiCtx, {
          size: ok ? 'result-success' : 'result-rescue',
          theme: 'light',
          iconSrc: ITEM_ICONS[item.id as ItemId],
          label: itemName(item),
        }));
      }
      const rankRow = el('p', 'pop-confirm-message', `LV0${PLACEHOLDERS.resultRank.fromLevel} → LV0${PLACEHOLDERS.resultRank.toLevel}  ${PLACEHOLDERS.resultRank.title}`);
      const footer = el('div', 'pop-confirm-footer');
      footer.append(popButton(uiCtx, { label: '继续', tier: 's', variant: 'primary', action: 'base' }));
      body.append(grid, rankRow, footer);
      parent.append(root);
    });
  }

  // 存档同步
  let disposed = false, fetched = false, hasSave = false, stored: unknown = null, written = '';
  void store.get().then(value => {
    stored = parseSave(value);
    hasSave = stored !== null;
    fetched = true;
    if (!disposed) {
      post({ action: 'load', save: stored });
      checkLoadingReady?.();
      render();
    }
  });
  function persist(save: SaveData) {
    const next = JSON.stringify(save);
    if (next === written) return;
    written = next;
    hasSave = true;
    void store.set(save);
  }

  function syncSave(s: State) {
    if (!s.saveLoaded) { if (fetched) post({ action: 'load', save: stored }); return; }
    if (!loading && (basePage !== 'start' || s.screen !== 'base')) persist(s.save);
  }

  function enterHub(reset: boolean, modal?: ModalEntry) {
    if (basePage !== 'start' || !latestState?.saveLoaded) return;
    const sequence = latestState.newGameSequence;
    transitionQueue.enqueue(async () => {
      const arrows = slot('start-screen').querySelector<HTMLElement>('.start-enter-arrows > .pop-vector');
      const finished = modal ? await leaveModal(modal) : await playArrowSweep(arrows);
      if (!finished) return;
      await playLoadingTransition(() => {
        basePage = 'hub';
        post({ action: reset ? 'new-game' : 'start' });
      }, {
        status: reset ? LOADING_STATUSES.newGame : LOADING_STATUSES.toHub,
        ready: () => !!latestState?.saveLoaded && latestState.screen === 'base'
          && (reset ? latestState.newGameSequence !== sequence : latestState.coach !== 'welcome'),
      });
    });
  }

  type SpatialRoute = 'hub' | 'contracts' | 'prep' | 'equipment';
  type RouteDirection = 'forward' | 'backward';
  interface RouteSlideSpec {
    readonly selector: string;
    readonly prop: 'margin-top' | 'margin-bottom' | 'margin-left' | 'margin-right' | 'opacity';
    readonly delta?: number;
    readonly duration?: number;
    readonly easing?: string;
    readonly delay?: number;
  }

  function routeSlideSpecs(route: SpatialRoute, phase: 'enter' | 'leave', direction: RouteDirection): RouteSlideSpec[] {
    if (route === 'hub') {
      return [
        { selector: '.hub-ticker--news', prop: 'margin-top', delta: -80 },
        { selector: '.hub-profile--badge', prop: 'margin-top', delta: -230 },
        { selector: '.hub-entrance--contract', prop: 'margin-top', delta: 380 },
        { selector: '.hub-entrance--equipment', prop: 'margin-top', delta: 240 },
        { selector: '.hub-dock-card--treasure', prop: 'margin-top', delta: 310 },
        { selector: '.hub-dock-card--potential', prop: 'margin-top', delta: 310 },
        { selector: '.hub-ticker--tips', prop: 'margin-bottom', delta: -90 },
      ];
    }
    if (route === 'equipment') {
      const stagger = phase === 'enter' ? MOTION.routeEquipmentStagger : { left: 0, right: 0, actions: 0 };
      return [
        { selector: '.equipment-header', prop: 'margin-top', delta: MOTION.routeHeaderOffset },
        {
          selector: '.equipment-nav',
          prop: 'margin-left',
          delta: -MOTION.routeSideOffset,
          duration: phase === 'enter' ? MOTION.routeRailEnter.duration : MOTION.routeLeave.duration,
          easing: phase === 'enter' ? MOTION.routeRailEnter.easing : MOTION.routeLeave.easing,
        },
        { selector: '.equipment-left', prop: 'margin-left', delta: -MOTION.routeSideOffset, delay: stagger.left },
        { selector: '.equipment-right', prop: 'margin-left', delta: MOTION.routeSideOffset, delay: stagger.right },
        { selector: '.equipment-actions', prop: 'margin-top', delta: MOTION.routeSideOffset, delay: stagger.actions },
      ];
    }
    if (route === 'contracts') {
      return [
        { selector: '.contracts-header', prop: 'margin-top', delta: -100 },
        { selector: '.contracts-actions', prop: 'margin-top', delta: 180 },
        { selector: '.contracts-pager--prev', prop: 'opacity', delay: phase === 'enter' ? 100 : 0 },
        { selector: '.contracts-pager--next', prop: 'opacity', delay: phase === 'enter' ? 100 : 0 },
      ];
    }
    return [
      { selector: '.contract-back', prop: 'margin-top', delta: -80 },
      { selector: '.prep-depart', prop: 'margin-top', delta: 190 },
      { selector: '.prep-panel--gear', prop: 'margin-left', delta: -MOTION.routeSideOffset },
      { selector: '.prep-panel--tools', prop: 'margin-left', delta: -MOTION.routeSideOffset },
      { selector: '.pop-potential-entry', prop: 'margin-left', delta: -MOTION.routeSideOffset },
      { selector: '.prep-summary', prop: 'margin-right', delta: -MOTION.routeSideOffset },
    ];
  }

  function buildContractTrackRollSpec(phase: 'enter' | 'leave', direction: RouteDirection): RouteSlideSpec {
    const delta = phase === 'enter'
      ? (direction === 'forward' ? MOTION.routeRailOffset : -MOTION.routeRailOffset)
      : (direction === 'forward' ? -MOTION.routeRailOffset : MOTION.routeRailOffset);
    return {
      selector: '.contracts-track',
      prop: 'margin-left',
      delta,
      duration: phase === 'enter' ? MOTION.routeRailEnter.duration : MOTION.routeLeave.duration,
      easing: phase === 'enter' ? MOTION.routeRailEnter.easing : MOTION.routeLeave.easing,
    };
  }

  function clearContractTrackInlineStyles(): void {
    const track = slot('contracts').querySelector<HTMLElement>('.contracts-track');
    if (!track) return;
    track.style.removeProperty('margin-left');
    track.style.removeProperty('opacity');
  }

  function clearRouteInlineStyles(route: SpatialRoute): void {
    const container = slot(route);
    for (const spec of routeSlideSpecs(route, 'enter', 'forward')) {
      const el = container.querySelector<HTMLElement>(spec.selector);
      if (!el) continue;
      el.style.removeProperty(spec.prop);
      el.style.removeProperty('opacity');
    }
    if (route === 'contracts') clearContractTrackInlineStyles();
  }

  function readCurrentRouteValue(el: HTMLElement, prop: string, fallback: string): string {
    const inline = el.style.getPropertyValue(prop).trim();
    if (inline) return inline;
    const computed = win.getComputedStyle(el).getPropertyValue(prop).trim();
    return computed && computed !== 'auto' ? computed : fallback;
  }

  function animateRouteSlideSpec(
    container: HTMLElement,
    spec: RouteSlideSpec,
    phase: 'enter' | 'leave',
    fromCurrent: boolean,
  ): { el: HTMLElement; prop: RouteSlideSpec['prop']; handle: TweenHandle } | null {
    const el = container.querySelector<HTMLElement>(spec.selector);
    if (!el) return null;
    if (!fromCurrent) {
      el.style.removeProperty(spec.prop);
      el.style.removeProperty('opacity');
    }
    const timing = phase === 'enter' ? MOTION.routeEnter : MOTION.routeLeave;
    const duration = spec.duration ?? timing.duration;
    const easing = spec.easing ?? timing.easing;
    const restingOpacity = (el as HTMLButtonElement).disabled ? '0.45' : '1';
    const defaultFromOpacity = phase === 'enter' ? '0' : restingOpacity;
    const fromOpacity = fromCurrent
      ? readCurrentRouteValue(el, 'opacity', defaultFromOpacity)
      : defaultFromOpacity;
    const toOpacity = phase === 'enter' ? restingOpacity : '0';
    if (spec.prop === 'opacity') {
      const end = { opacity: toOpacity };
      const handle = tweenFrames(el, ['opacity'], [
        { opacity: fromOpacity, easing },
        end,
      ], { channel: 'route-slide', duration, delay: spec.delay, end });
      return { el, prop: spec.prop, handle };
    }
    const defaultFromVal = phase === 'enter' ? `${spec.delta ?? 0}px` : '0px';
    const fromVal = fromCurrent
      ? readCurrentRouteValue(el, spec.prop, defaultFromVal)
      : defaultFromVal;
    const toVal = phase === 'enter' ? '0px' : `${spec.delta ?? 0}px`;
    const end = { [spec.prop]: toVal, opacity: toOpacity };
    const handle = tweenFrames(el, [spec.prop, 'opacity'], [
      { [spec.prop]: fromVal, opacity: fromOpacity, easing },
      end,
    ], { channel: 'route-slide', duration, delay: spec.delay, end });
    return { el, prop: spec.prop, handle };
  }

  async function animateContractTrackRoll(
    phase: 'enter' | 'leave',
    direction: RouteDirection,
    shouldContinue: () => boolean,
    fromCurrent = phase === 'leave',
  ): Promise<boolean> {
    if (reducedMotion()) return true;
    const container = slot('contracts');
    const entry = animateRouteSlideSpec(container, buildContractTrackRollSpec(phase, direction), phase, fromCurrent);
    if (!entry) return true;
    activeTrackRollHandle = entry.handle;
    const completed = await entry.handle.finished;
    if (activeTrackRollHandle === entry.handle) activeTrackRollHandle = null;
    if (disposed || !shouldContinue()) return false;
    if (phase === 'enter') clearContractTrackInlineStyles();
    return completed;
  }

  async function animateRouteElements(
    route: SpatialRoute,
    phase: 'enter' | 'leave',
    direction: RouteDirection,
    runId: number,
    fromCurrent = phase === 'leave',
  ): Promise<boolean> {
    if (reducedMotion()) return true;
    const container = slot(route);
    const specs = routeSlideSpecs(route, phase, direction);
    const handles: Array<{ el: HTMLElement; prop: RouteSlideSpec['prop']; handle: TweenHandle }> = [];
    for (const spec of specs) {
      const entry = animateRouteSlideSpec(container, spec, phase, fromCurrent);
      if (!entry) continue;
      handles.push(entry);
      activeSpatialHandles.add(entry);
    }
    if (phase === 'enter') container.style.removeProperty('visibility');
    const trackRoll = route === 'contracts'
      ? animateContractTrackRoll(phase, direction, () => !disposed && runId === spatialRouteRunId, fromCurrent)
      : Promise.resolve(true);
    const [results, trackCompleted] = await Promise.all([
      Promise.all(handles.map(h => h.handle.finished)),
      trackRoll,
    ]);
    for (const entry of handles) activeSpatialHandles.delete(entry);
    if (disposed || runId !== spatialRouteRunId) return false;
    if (phase === 'enter') clearRouteInlineStyles(route);
    return trackCompleted && results.every(Boolean);
  }

  function cancelContractRefresh(): void {
    contractRefreshRunId++;
    contractRefreshBusy = false;
    deferRouteRender = false;
    refreshSpinStartedAt = null;
    activeTrackRollHandle?.cancel();
    activeTrackRollHandle = null;
    clearContractTrackInlineStyles();
    checkLoadingReady?.();
  }

  async function refreshContractBoard(): Promise<void> {
    if (disposed || basePage !== 'contracts' || !latestState) return;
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
        () => !disposed && runId === contractRefreshRunId && basePage === 'contracts',
        true,
      );
      if (!left || disposed || runId !== contractRefreshRunId || basePage !== 'contracts') return;
      const previousBoardSignature = latestState.board.map(offer => offer.id).join('|');
      rememberedBoardOfferId = null;
      deferRouteRender = true;
      post({ action: 'refresh-board' });
      await waitForLoadingState(() =>
        disposed || runId !== contractRefreshRunId || basePage !== 'contracts'
        || latestState?.board.map(offer => offer.id).join('|') !== previousBoardSignature);
      if (disposed || runId !== contractRefreshRunId || basePage !== 'contracts') return;
      deferRouteRender = false;
      render();
      await animateContractTrackRoll(
        'enter',
        'forward',
        () => !disposed && runId === contractRefreshRunId && basePage === 'contracts',
        false,
      );
    } finally {
      if (runId === contractRefreshRunId) {
        contractRefreshBusy = false;
        deferRouteRender = false;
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
    deferRouteRender = false;
    pendingOfferId = null;
    for (const sweep of [...activeSweeps]) sweep.cancel();
    activeTrackRollHandle?.cancel();
    activeTrackRollHandle = null;
    for (const entry of [...activeSpatialHandles]) {
      entry.handle.cancel();
      activeSpatialHandles.delete(entry);
    }
    checkLoadingReady?.();
  }

  function trackEquipmentTween(handle: TweenHandle): TweenHandle {
    activeEquipmentTweens.add(handle);
    void handle.finished.finally(() => activeEquipmentTweens.delete(handle));
    return handle;
  }

  function cancelEquipmentTweens(): void {
    for (const handle of [...activeEquipmentTweens]) {
      handle.cancel();
      activeEquipmentTweens.delete(handle);
    }
  }

  function resetEquipmentMotion(): void {
    cancelEquipmentTweens();
    lastEquipmentTab = null;
    lastEquipmentGear = null;
    lastEquipmentCarried = null;
    lastEquipmentLoot = null;
  }

  function switchSpatialRoute(from: SpatialRoute, to: SpatialRoute, direction: RouteDirection): Promise<void> | void {
    if (disposed || basePage !== from) return;
    cancelContractRefresh();
    if (reducedMotion()) {
      basePage = to;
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
          basePage = to;
          if (from === 'equipment') resetEquipmentMotion();
          deferRouteRender = true;
          const bgImg = applyRouteBackground();
          await waitForBackground(bgImg);
          if (disposed || runId !== spatialRouteRunId || basePage !== to) return;
          deferRouteRender = false;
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
          deferRouteRender = false;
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
      deferRouteRender = true;
      post({ action: 'select-offer', offerId });
      await waitForLoadingState(() => disposed || runId !== spatialRouteRunId || latestState?.selectedOfferId === offerId || latestState?.alert === 'cannotAfford');
      if (disposed || runId !== spatialRouteRunId) return;
      if (latestState?.selectedOfferId === offerId) {
        pendingOfferId = null;
        if (!reducedMotion()) {
          const left = await animateRouteElements('contracts', 'leave', 'forward', runId, true);
          if (!left) return;
          slot('contracts').hidden = true;
          clearRouteInlineStyles('contracts');
        }
        basePage = 'prep';
        if (!reducedMotion()) {
          const bgImg = applyRouteBackground();
          await waitForBackground(bgImg);
          if (disposed || runId !== spatialRouteRunId) return;
          slot('prep').style.visibility = 'hidden';
        }
        deferRouteRender = false;
        render();
        if (!reducedMotion()) await animateRouteElements('prep', 'enter', 'forward', runId, false);
        return;
      }
      pendingOfferId = null;
      deferRouteRender = false;
      if (latestState?.alert === 'cannotAfford') {
        pushModal({ kind: 'contract-feedback', reason: 'funds' });
      }
      render();
    } finally {
      if (runId === spatialRouteRunId) {
        slot('prep').style.removeProperty('visibility');
        pendingOfferId = null;
        deferRouteRender = false;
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
      if (spatialTarget === 'prep' && spatialFrom === 'equipment' && basePage === 'equipment') return;
      if (spatialTarget === 'contracts' && spatialFrom === 'prep' && basePage === 'prep') return;
      const interruptedTarget = spatialTarget;
      const currentBase = basePage;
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
      if (interruptedTarget === 'contracts') {
        if (currentBase === 'contracts') {
          void switchSpatialRoute('contracts', 'hub', 'backward');
        } else {
          void switchSpatialRoute('hub', 'hub', 'backward');
        }
        return;
      }
      return;
    }
    pendingOfferId = null;
    if (basePage === 'equipment') {
      void switchSpatialRoute('equipment', equipmentBackTarget, 'backward');
    } else if (basePage === 'prep') {
      void switchSpatialRoute('prep', 'contracts', 'backward');
    } else if (basePage === 'contracts') {
      void switchSpatialRoute('contracts', 'hub', 'backward');
    }
  }

  async function departFromPrep(offerId: string) {
    const runId = ++spatialRouteRunId;
    if (!reducedMotion()) {
      const prep = slot('prep');
      const arrows = prep.querySelector<HTMLElement>('.prep-depart .contract-action-arrows > .pop-vector');
      const sheen = prep.querySelector<HTMLElement>('.prep-depart-sheen > .pop-vector');
      const [arrowsFinished] = await Promise.all([playArrowSweep(arrows), playDepartSheen(sheen)]);
      if (!arrowsFinished || disposed || runId !== spatialRouteRunId) return;

      const left = await animateRouteElements('prep', 'leave', 'forward', runId, true);
      if (!left || disposed || runId !== spatialRouteRunId) return;
      slot('prep').hidden = true;
      clearRouteInlineStyles('prep');
      popMotion.resetScope(slot('prep'));

      basePage = 'cockpit';
      deferRouteRender = true;
      try {
        const bgImg = applyRouteBackground();
        await waitForBackground(bgImg);
        if (disposed || runId !== spatialRouteRunId) return;
      } finally {
        deferRouteRender = false;
      }
      render();
    } else {
      basePage = 'cockpit';
      render();
    }

    const cockpit = slot('cockpit');
    cockpit.dataset.phase = 'hold';
    await waitForBackground(slot('bg-image') as HTMLImageElement);
    if (disposed || runId !== spatialRouteRunId) return;
    const holdMs = reducedMotion() ? 0 : Math.max(MOTION.cockpitEnterMs, MOTION.cockpitSweepMs) + MOTION.cockpitHoldMs;
    const revealAt = win.performance.now() + holdMs;
    while (!disposed && runId === spatialRouteRunId && win.performance.now() < revealAt) await nextLoadingFrame();
    if (disposed || runId !== spatialRouteRunId) return;
    cockpit.dataset.phase = 'loading';

    const failure: { reason?: 'funds' | 'scene' } = {};
    launching3d = true;
    try {
      await playLoadingTransition(() => {
        syncCanvasVisibility(true);
        post({ action: 'launch', offerId });
      }, {
        status: LOADING_STATUSES.toDive,
        dive: true,
        ready: () => {
          const s = latestState!;
          return (s.screen === 'dive' && (s.sceneReady || s.sceneFailed)) ||
            (s.screen === 'base' && s.alert === 'cannotAfford');
        },
        afterReady: async () => {
          const s = latestState!;
          if (s.screen === 'dive' && s.sceneReady) {
            basePage = 'hub';
            persist(s.save);
            return;
          }
          launching3d = false;
          basePage = 'contracts';
          failure.reason = s.sceneFailed ? 'scene' : 'funds';
          if (s.sceneFailed) {
            post({ action: 'cancel-launch' });
            await waitForLoadingState(() => latestState?.screen === 'base');
          }
        },
      });
    } finally {
      launching3d = false;
    }
    if (!disposed && failure.reason) pushModal({ kind: 'contract-feedback', reason: failure.reason });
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
    catch (error) { if (!disposed) throw error; }
    finally {
      activeSweeps.delete(sweep);
      sweep.cancel();
    }
    return !disposed;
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

  function waitForRenderFrames(count: number, timeoutMs: number, onProgress: (seen: number) => void): Promise<void> {
    if (disposed) return Promise.resolve();
    const canvas = doc.querySelector<HTMLCanvasElement>('#app-shell > canvas#app');
    let lastFrameId = canvas?.forgeaxFrameProgress?.submitted?.frameId ?? -1;
    return new Promise(resolve => {
      let seen = 0;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const finish = () => {
        win.removeEventListener('forgeax:frame-completed', onFrame, true);
        if (timer !== undefined) clearTimeout(timer);
        if (cancelFrameWait === finish) cancelFrameWait = undefined;
        resolve();
      };
      const onFrame = (event: Event) => {
        const frame = (event as CustomEvent<BrowserFrameCompleted | undefined>).detail;
        if (!frame || frame.frameId <= lastFrameId) return;
        lastFrameId = frame.frameId;
        // ForgeaX also reports clear-only frames as ready. Require the camera attached to the receipt.
        if (frame.presentation !== 'ready' || !frame.barrelDistortion?.camera) {
          seen = 0;
          return;
        }
        seen += 1;
        if (seen === 1) onProgress(1);
        if (seen === count) {
          onProgress(count);
          finish();
        }
      };
      cancelFrameWait = finish;
      win.addEventListener('forgeax:frame-completed', onFrame, true);
      timer = setTimeout(finish, timeoutMs);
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
        if (!disposed) {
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
    { status, immediateCover = false, ready, dive = false, afterReady }: LoadingTransitionOptions,
  ): Promise<void> {
    if (disposed) return;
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
    const syncDiveProgress = () => {
      const s = latestState;
      if (s?.screen !== 'dive' || s.sceneMode !== 'dive') return;
      const { sceneLoadProgress, sceneReady, sceneLoadStage } = s;
      if (sceneLoadProgress === undefined) {
        if (sceneReady) report(85, status);
      } else if (Number.isFinite(sceneLoadProgress)) {
        report(Math.max(0, Math.min(85, sceneLoadProgress)), sceneLoadStage || status);
      }
    };
    loading = deferRouteRender = true;
    popMotion.resetScope(stage);
    curtain.style.opacity = immediateCover ? '1' : '0';
    curtain.append(page.element);
    show('loading-screen', true);
    renderLocalModals();

    try {
      if (!immediateCover && !await tweenTo(curtain, { opacity: 1 }, MOTION.loadingFadeIn).finished) return;
      if (disposed) return;

      clearModalStack();
      for (const name of ['start-screen', 'hub', 'prep', 'cockpit', 'result-card'] as const) rebuild(name, '', () => {});
      for (const name of ['start-screen', 'hub', 'contracts', 'prep', 'cockpit', 'result', 'dive'] as const) show(name, false);
      if (!dive) page.setProgress(25);
      next();
      if (ready) await waitForLoadingState(ready, dive ? syncDiveProgress : undefined);
      if (disposed) return;
      const frames = dive && latestState?.screen === 'dive' && latestState.sceneReady
        ? waitForRenderFrames(MOTION.diveFrameCount, MOTION.diveFrameTimeoutMs, seen => {
          if (seen === MOTION.diveFrameCount) report(100, 'LOADING // 作业海域就绪');
          else report(95, 'LOADING // 正在渲染海底画面');
        }) : undefined;
      if (afterReady) await afterReady();
      if (disposed) return;
      if (!dive) page.setProgress(50);

      const bgImg = applyRouteBackground();
      await waitForBackground(bgImg);
      if (disposed) return;
      if (!dive) page.setProgress(75);
      if (frames) await frames;
      if (disposed) return;

      deferRouteRender = false;
      render();
      await nextLoadingFrame();
      if (disposed) return;
      await nextLoadingFrame();
      if (disposed) return;

      if (!dive) page.setProgress(100);
      // The generated ForgeaX shell stays above the UI until its first frame fades in.
      const engineCover = immediateCover && doc.getElementById('forgeax-loading');
      if (engineCover && win.getComputedStyle(engineCover).display !== 'none') {
        while (!disposed && win.getComputedStyle(engineCover).display !== 'none') await nextLoadingFrame();
        if (disposed) return;
        revealAt = win.performance.now() + minVisibleMs;
      }
      let time = await nextLoadingFrame();
      while (!disposed && time < revealAt) time = await nextLoadingFrame();
      if (disposed) return;
      await nextLoadingFrame();
      if (disposed) return;
      await tweenTo(curtain, { opacity: 0 }, MOTION.loadingFadeOut).finished;
    } finally {
      cancelFrameWait?.();
      if (!disposed) {
        uiCtx.release(curtain);
        curtain.replaceChildren();
        show('loading-screen', false);
        loading = deferRouteRender = false;
        render();
      }
    }
  }

  function syncCanvasVisibility(visible: boolean): void {
    const canvas = doc.querySelector<HTMLElement>('#app-shell > canvas#app');
    if (!canvas) return;
    const next = visible ? 'visible' : 'hidden';
    if (canvas.style.visibility !== next) canvas.style.visibility = next;
  }

  function applyRouteBackground(): HTMLImageElement {
    const image = slot('bg-image') as HTMLImageElement;
    const s = latestState;
    const plate = s && s.screen !== 'base' ? null
      : {
        start: BG_PLATES.mothershipMenu,
        hub: BG_PLATES.salvageHub,
        contracts: BG_PLATES.contractBoard,
        equipment: BG_PLATES.equipmentBay,
        prep: BG_PLATES.divePrep,
        cockpit: BG_PLATES.cockpitTransition,
      }[basePage];
    applyBgPlate(slot('bg-layer'), image, plate, resolveUrl);
    const hideCanvas = !launching3d && !wantGallery && !wantRoomLab &&
      plate !== null && plate.mode === 'image' &&
      (!s || (!s.gallery && !s.roomLab && s.sceneMode === 'none'));
    syncCanvasVisibility(!hideCanvas);
    return image;
  }

  const receive = (event: MessageEvent) => {
    const s = event.data as State | undefined;
    if (s?.channel !== 'salvage/state') return;
    if (latestState && s.newGameSequence !== latestState.newGameSequence) persist(s.save);
    if (!loading && latestState && s.screen !== latestState.screen) clearModalStack();
    latestState = s;
    syncEquipmentTransactions(equipmentPage, s.company.equipment);
    checkLoadingReady?.();
    if (!spatialBusy && pendingOfferId !== null && basePage === 'contracts') {
      if (s.selectedOfferId === pendingOfferId) {
        pendingOfferId = null;
        basePage = 'prep';
      } else if (s.alert === 'cannotAfford') {
        pendingOfferId = null;
        pushModal({ kind: 'contract-feedback', reason: 'funds' });
      }
    }

    if (previewRequestPending) {
      previewRequestPending = false;
      if (wantRoomLab && !s.roomLab) post({ action: 'room-lab', search: rawSearch });
      else if (wantGallery && !s.gallery) post({ action: 'gallery' });
    }
    render();
  };

  function render() {
    if (deferRouteRender) {
      if (latestState) syncSave(latestState);
      return;
    }
    const s = latestState;
    show('nv-vignette', !!s?.nightVision && (s.roomLab || !!s.gallery || s.screen === 'dive'));
    show('lab-location', !!s?.roomLab);
    if (s?.roomLab) {
      const [x, y, z] = s.position;
      const nvLabel = s.nightVision ? '夜视仪: 开' : '夜视仪: 关(头灯)';
      text('lab-location', `种子 ${s.roomLabSeed}   X ${(x - FREIGHTER_PREVIEW_X).toFixed(2)}   Y ${y.toFixed(2)}   Z ${z.toFixed(2)} m   |   ${nvLabel} [按N切换]`);
    }

    const bgLayer = slot('bg-layer');
    const bgImg = slot('bg-image') as HTMLImageElement;

    if (previewRequestPending || s?.gallery || s?.roomLab) {
      diving = false;
      clearModalStack();
      renderLocalModals();
      syncCanvasVisibility(true);
      applyBgPlate(bgLayer, bgImg, null, resolveUrl);
      for (const name of ['start-screen', 'loading-screen', 'hub', 'contracts', 'equipment', 'prep', 'cockpit', 'dive', 'result', 'inventory', 'scrim', 'modal-layer', 'showcase', 'reticle', 'focus', 'coach'] as const) {
        show(name, false);
      }
      show('prompt', !!(s?.roomLab || s?.gallery) && !s.pointerLocked);
      text('prompt', ZH.resume);
      return;
    }

    if (s) syncSave(s);
    const base = !s || s.screen === 'base';
    const start = base && basePage === 'start';
    const hub = base && basePage === 'hub';
    const dive = s?.screen === 'dive';
    const resultScreen = s?.screen === 'result' && s.sceneMode === 'none';
    diving = dive;

    applyRouteBackground();
    show('hub', hub);
    show('contracts', base && basePage === 'contracts');
    show('equipment', base && basePage === 'equipment');
    show('prep', base && basePage === 'prep');
    show('cockpit', base && basePage === 'cockpit');
    show('dive', dive);
    show('result', resultScreen);
    show('inventory', !!(dive && s?.bagOpen));
    if (start) rebuild('start-screen', String(hasSave), parent => parent.append(renderStartPage(uiCtx, hasSave)));
    if (hub && s) rebuild('hub', 'hub', parent => parent.append(renderHubPage(uiCtx, s.company.money)));

    if (!base || basePage !== 'contracts') {
      lastContractsHeaderState = null;
    }
    if (base && basePage === 'contracts' && s) {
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
    if (!base || basePage !== 'equipment') {
      clearEquipmentDraft(equipmentPage);
      resetEquipmentMotion();
      lastEquipmentHeaderMoney = null;
    }
    if (base && basePage === 'equipment' && s && !(spatialBusy && spatialTarget !== 'equipment')) {
      const bay = s.company.equipment;
      const actions: EquipmentPageActions = {
        back: backFromContractPage,
        redraw: render,
        upgrade: id => post({ action: 'equipment-upgrade', id }),
        repair: id => post({ action: 'equipment-repair', id }),
        autoRepair: enabled => post({ action: 'equipment-auto-repair', enabled }),
        buy: pending => post({ action: 'equipment-buy', pending }),
        equip: key => post({ action: 'equipment-equip', key }),
        unequip: slotIndex => post({ action: 'equipment-unequip', slotIndex }),
        move: (fromIndex, toIndex) => post({ action: 'equipment-move', fromIndex, toIndex }),
        sell: keys => post({ action: 'equipment-sell', keys }),
        sort: () => post({ action: 'equipment-sort' }),
      };
      const { bagScroll: _, moving: __, purchase: ___, ...selection } = equipmentPage;
      const nextKey = JSON.stringify([selection, bay]);
      const equipRoot = slot('equipment');
      const nextRatios: Partial<Record<RepairableEquipmentId, number>> = {};
      for (const gear of bay.gear) {
        if (gear.durabilityMax !== null && gear.durability !== null) {
          nextRatios[gear.id as RepairableEquipmentId] = Math.min(1, gear.durability / gear.durabilityMax);
        }
      }
      const nextGear = { gearId: equipmentPage.gearId, ratios: nextRatios, autoRepair: bay.autoRepair };
      const nextCarriedSlots = bay.carried.map((item, idx) => {
        const pending = equipmentPage.pending[idx];
        return pending !== null ? `pending:${pending}` : (item?.key ?? null);
      });
      const nextCarried = { tab: equipmentPage.tab, slots: nextCarriedSlots };
      const nextLoot = { tab: equipmentPage.tab, keys: new Set(equipmentPage.selectedLoot) };

      if (equipRoot.getAttribute('data-key') !== nextKey) {
        const wasVisible = !equipRoot.hidden && lastEquipmentTab !== null;
        const prevMoney = lastEquipmentHeaderMoney;
        if (wasVisible && spatialBusy && spatialTarget === 'equipment') {
          cancelSpatialTransition();
          clearRouteInlineStyles('equipment');
          equipRoot.style.removeProperty('visibility');
        }
        const prevTab = lastEquipmentTab;
        const prevGear = lastEquipmentGear;
        const prevCarried = lastEquipmentCarried;
        const prevLoot = lastEquipmentLoot;

        cancelEquipmentTweens();
        rebuild('equipment', nextKey, parent => {
          parent.append(renderEquipmentPage(uiCtx, bay, equipmentPage, actions));
        });

        lastEquipmentTab = equipmentPage.tab;
        lastEquipmentGear = nextGear;
        lastEquipmentCarried = nextCarried;
        lastEquipmentLoot = nextLoot;
        lastEquipmentHeaderMoney = s.company.money;
        if (wasVisible && prevMoney !== null && s.company.money !== prevMoney) {
          const cashEl = equipRoot.querySelector<HTMLElement>('.contracts-cash .pop-cash-value');
          if (cashEl) animateHudValueHop(cashEl, COLORS.hazardYellow);
        }

        if (wasVisible && !reducedMotion()) {
          if (prevTab !== equipmentPage.tab) {
            const { duration, easing, rightDelay, actionsDelay, actionsOffset } = MOTION.equipmentTabEnter;
            const slideTabSection = (selector: string, prop: 'margin-left' | 'margin-top', fromPx: number, delay: number) => {
              const target = equipRoot.querySelector<HTMLElement>(selector);
              if (!target) return;
              const end = { [prop]: '0px', opacity: '1' };
              const handle = trackEquipmentTween(tweenFrames(target, [prop, 'opacity'], [
                { [prop]: `${fromPx}px`, opacity: '0', easing },
                end,
              ], { channel: 'equipment-tab', duration, delay, end }));
              void handle.finished.then(completed => {
                if (!completed || !target.isConnected) return;
                target.style.removeProperty(prop);
                target.style.removeProperty('opacity');
              });
            };
            slideTabSection('.equipment-left', 'margin-left', -MOTION.equipmentTabOffset, 0);
            slideTabSection('.equipment-right', 'margin-left', MOTION.equipmentTabOffset, rightDelay);
            slideTabSection('.equipment-actions', 'margin-top', actionsOffset, actionsDelay);
          } else if (equipmentPage.tab === 'gear') {
            if (prevGear) {
              const { duration, easing } = MOTION.equipmentDurability;
              const animateMeter = (fill: HTMLElement | null, oldRatio: number, newRatio: number) => {
                if (!fill) return;
                const endWidth = `${newRatio * 100}%`;
                if (newRatio >= 1) fill.dataset.full = 'false';
                const handle = trackEquipmentTween(tweenFrames(fill, ['width'], [
                  { width: `${oldRatio * 100}%`, easing },
                  { width: endWidth },
                ], { channel: 'equipment-durability', duration, easing, end: { width: endWidth } }));
                void handle.finished.then(completed => {
                  if (completed && fill.isConnected) fill.dataset.full = String(newRatio >= 1);
                });
              };
              for (const gear of bay.gear) {
                if (gear.durabilityMax === null) continue;
                const id = gear.id as RepairableEquipmentId;
                const oldRatio = prevGear.ratios[id];
                const newRatio = nextRatios[id];
                if (oldRatio === undefined || newRatio === undefined || newRatio === oldRatio || newRatio <= 0) continue;
                animateMeter(
                  equipRoot.querySelector<HTMLElement>(`.equipment-gear-row[data-gear-id="${id}"] .equipment-durability-fill`),
                  oldRatio,
                  newRatio,
                );
                if (prevGear.gearId === equipmentPage.gearId && gear.id === equipmentPage.gearId) {
                  animateMeter(
                    equipRoot.querySelector<HTMLElement>('.equipment-details .equipment-durability-fill'),
                    oldRatio,
                    newRatio,
                  );
                }
              }
            }
            if (prevGear && prevGear.autoRepair !== bay.autoRepair) {
              const checkbox = equipRoot.querySelector<HTMLElement>('.equipment-auto-repair .equipment-checkbox');
              const mark = equipRoot.querySelector<HTMLElement>('.equipment-auto-repair .equipment-checkbox-mark');
              const timing = bay.autoRepair ? MOTION.equipmentCheckIn : MOTION.equipmentCheckOut;
              if (checkbox) {
                const endBg = bay.autoRepair ? COLORS.hazardYellow : COLORS.white;
                const fromBg = bay.autoRepair ? COLORS.white : COLORS.hazardYellow;
                const bgHandle = trackEquipmentTween(tweenFrames(checkbox, ['background-color'], [
                  { backgroundColor: fromBg, easing: timing.easing },
                  { backgroundColor: endBg },
                ], { channel: 'equipment-check', duration: timing.duration, easing: timing.easing, end: { 'background-color': endBg } }));
                void bgHandle.finished.then(completed => {
                  if (completed && checkbox.isConnected) checkbox.style.removeProperty('background-color');
                });
              }
              if (mark) {
                if (bay.autoRepair) {
                  const markHandle = trackEquipmentTween(tweenFrames(mark, ['transform', 'opacity'], [
                    { transform: 'scale(0.35)', opacity: '0', easing: timing.easing },
                    { offset: 0.65, transform: 'scale(1.16)', opacity: '1', easing: timing.easing },
                    { transform: 'scale(1)', opacity: '1' },
                  ], { channel: 'equipment-check', duration: timing.duration, end: { transform: 'scale(1)', opacity: '1' } }));
                  void markHandle.finished.then(completed => {
                    if (!completed || !mark.isConnected) return;
                    mark.style.removeProperty('transform');
                    mark.style.removeProperty('opacity');
                  });
                } else {
                  mark.style.setProperty('visibility', 'visible');
                  const markHandle = trackEquipmentTween(tweenFrames(mark, ['transform', 'opacity'], [
                    { transform: 'scale(1)', opacity: '1', easing: timing.easing },
                    { transform: 'scale(0.35)', opacity: '0' },
                  ], { channel: 'equipment-check', duration: timing.duration, end: { transform: 'scale(0.35)', opacity: '0' } }));
                  void markHandle.finished.then(() => {
                    if (!mark.isConnected) return;
                    mark.style.removeProperty('visibility');
                    mark.style.removeProperty('transform');
                    mark.style.removeProperty('opacity');
                  });
                }
              }
            }
          } else {
            if (prevCarried && prevCarried.tab === equipmentPage.tab) {
              const { duration, offset, easing } = MOTION.equipmentSlotPop;
              for (let i = 0; i < nextCarriedSlots.length; i++) {
                const prevSlotKey = prevCarried.slots[i];
                const nextSlotKey = nextCarriedSlots[i];
                if (!nextSlotKey || prevSlotKey === nextSlotKey) continue;
                if (prevSlotKey?.startsWith('pending:') && nextSlotKey === `product:${prevSlotKey.slice(8)}`) continue;
                const carrySlot = equipRoot.querySelector<HTMLElement>(`[data-carry-index="${i}"]`);
                if (!carrySlot) continue;
                const slotHandle = trackEquipmentTween(tweenFrames(carrySlot, ['margin-top', 'margin-bottom', 'opacity'], [
                  { marginTop: `${-offset}px`, marginBottom: `${offset}px`, opacity: '0.65', easing },
                  { marginTop: '0px', marginBottom: '0px', opacity: '1' },
                ], { channel: 'equipment-slot', duration, end: { 'margin-top': '0px', 'margin-bottom': '0px', opacity: '1' } }));
                void slotHandle.finished.then(completed => {
                  if (!completed || !carrySlot.isConnected) return;
                  carrySlot.style.removeProperty('margin-top');
                  carrySlot.style.removeProperty('margin-bottom');
                  carrySlot.style.removeProperty('opacity');
                });
                const slotIcon = carrySlot.querySelector<HTMLElement>('.pop-slot-icon');
                if (slotIcon) {
                  const iconHandle = trackEquipmentTween(tweenFrames(slotIcon, ['transform', 'opacity'], [
                    { transform: 'scale(0.72)', opacity: '0.4', easing },
                    { offset: 0.65, transform: 'scale(1.1)', opacity: '1', easing },
                    { transform: 'scale(1)', opacity: '1' },
                  ], { channel: 'equipment-slot-icon', duration, end: { transform: 'scale(1)', opacity: '1' } }));
                  void iconHandle.finished.then(completed => {
                    if (!completed || !slotIcon.isConnected) return;
                    slotIcon.style.removeProperty('transform');
                    slotIcon.style.removeProperty('opacity');
                  });
                }
              }
            }
            if (equipmentPage.tab === 'bag' && prevLoot && prevLoot.tab === 'bag') {
              const { duration, easing } = MOTION.equipmentLootToggle;
              for (const stockEl of equipRoot.querySelectorAll<HTMLElement>('.equipment-bag-grid [data-stock-key]')) {
                const key = stockEl.dataset.stockKey;
                if (!key) continue;
                const wasSelected = prevLoot.keys.has(key);
                const isSelected = nextLoot.keys.has(key);
                if (wasSelected === isSelected) continue;
                const glyph = stockEl.querySelector<HTMLElement>('.equipment-loot-glyph');
                if (glyph) {
                  const frames: Keyframe[] = isSelected
                    ? [{ transform: 'scale(1)', easing }, { offset: 0.55, transform: 'scale(1.12)', easing }, { transform: 'scale(1)' }]
                    : [{ transform: 'scale(0.9)', easing }, { transform: 'scale(1)' }];
                  const glyphHandle = trackEquipmentTween(tweenFrames(glyph, ['transform'], frames, {
                    channel: 'equipment-loot-glyph', duration, end: { transform: 'scale(1)' },
                  }));
                  void glyphHandle.finished.then(completed => {
                    if (completed && glyph.isConnected) glyph.style.removeProperty('transform');
                  });
                }
                if (isSelected) {
                  const check = stockEl.querySelector<HTMLElement>('.equipment-sale-check');
                  if (check) {
                    const checkHandle = trackEquipmentTween(tweenFrames(check, ['transform', 'opacity'], [
                      { transform: 'scale(0.35)', opacity: '0', easing },
                      { offset: 0.65, transform: 'scale(1.16)', opacity: '1', easing },
                      { transform: 'scale(1)', opacity: '1' },
                    ], { channel: 'equipment-loot-check', duration, end: { transform: 'scale(1)', opacity: '1' } }));
                    void checkHandle.finished.then(completed => {
                      if (!completed || !check.isConnected) return;
                      check.style.removeProperty('transform');
                      check.style.removeProperty('opacity');
                    });
                  }
                }
              }
            }
          }
        }
      } else if (lastEquipmentTab === null) {
        lastEquipmentTab = equipmentPage.tab;
        lastEquipmentGear = nextGear;
        lastEquipmentCarried = nextCarried;
        lastEquipmentLoot = nextLoot;
        lastEquipmentHeaderMoney = s.company.money;
      }
    }
    if (base && basePage === 'prep' && s) {
      const offer = s.board.find(candidate => candidate.id === s.selectedOfferId)!;
      rebuild('prep', JSON.stringify([offer.id, s.company.equipment.gear, s.company.equipment.carried]),
        parent => parent.append(renderDivePrep(uiCtx, offer, s.company)));
    }
    if (base && basePage === 'cockpit') {
      rebuild('cockpit', 'cockpit', parent => parent.append(renderCockpitPage(uiCtx)));
    }

    const overlay = modalStack.length > 0 || showcaseOpen || (dive && s?.bagOpen);
    const firstPerson = !!(dive && s?.pointerLocked && !overlay && !s.pauseOpen);
    show('reticle', firstPerson);
    show('prompt', !!(dive && s && !s.pointerLocked && !overlay && !s.pauseOpen));
    text('prompt', s?.sceneFailed ? '作业海域加载失败，请按 Esc 打开菜单'
      : dive && s?.enteredWater ? `${ZH.resume}  ${ZH.bagRunning}` : ZH.resume);

    const showCoach = dive && !!s?.coach && s.coach !== 'welcome' && !overlay;
    show('coach', showCoach);
    if (showCoach && s?.coach) {
      rebuild('coach-card', s.coach, parent => {
        const copy = ZH.coach[s.coach!];
        parent.append(
          el('div', 'coach-step', ZH.coachStep(s.coachIndex, s.coachTotal - 1)),
          el('div', 'coach-title', copy.title),
          el('div', 'coach-body', copy.body),
        );
      });
    }

    if (dive && s) {
      renderDive(s, firstPerson);
      if (s.bagOpen) renderInventory(s);
    }
    else if (resultScreen && s) renderResult(s);
    renderLocalModals();
    for (const button of shadow.querySelectorAll<HTMLButtonElement>('[data-ui-action="menu-enter"], [data-ui-action="menu-new-confirm"]')) {
      button.disabled = !s?.saveLoaded;
    }
  }

  const onModalOutsideClick = (event: MouseEvent) => {
    const top = topModal();
    if (top?.spec.kind !== 'diver-profile' || top.element.dataset.modalPhase !== 'open') return;
    const target = event.target as { closest?: (selector: string) => Element | null } | null;
    if (target?.closest?.('.profile-cover-menu, .profile-cover-more')) return;
    setCoverMenuOpen(top.panel, false);
  };
  slot('modal-layer').addEventListener('click', onModalOutsideClick);

  port?.addEventListener('message', receive);
  if (isPreview || wantShowcase) render();
  else transitionQueue.enqueue(() => playLoadingTransition(() => {}, {
    status: LOADING_STATUSES.boot,
    immediateCover: true,
    ready: () => fetched && latestState?.saveLoaded === true,
  }));
  port?.start();

  return {
    ...mounted,
    dispose() {
      disposed = true;
      win.removeEventListener('keydown', blockTransitionKey, true);
      cancelContractRefresh();
      cancelSpatialTransition();
      cancelEquipmentTweens();
      for (const sweep of [...activeSweeps]) sweep.cancel();
      activeSweeps.clear();
      popMotion.dispose();
      cancelTweens(slot('loading-screen'));
      cancelLoadingFrame?.();
      cancelFrameWait?.();
      checkLoadingReady?.();
      clearModalStack();
      stageObserver.disconnect();
      slot('modal-layer').removeEventListener('click', onModalOutsideClick);
      doc.removeEventListener('keydown', onKeyDown, true);
      port?.removeEventListener('message', receive);
      doc.querySelector<HTMLElement>('#app-shell > canvas#app')?.style.removeProperty('visibility');
      uiCtx.dispose();
      mounted.dispose();
    },
  };
}
