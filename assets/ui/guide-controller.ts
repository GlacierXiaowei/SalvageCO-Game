import type { GameHost } from '@forgeax/engine/app';
import { mountUi, type UiAsset, type UiInstance } from '@forgeax/engine/ui';
import { COMBAT, ITEMS, QUALITY_COLORS, RULES, type ContainerKind, type ItemId } from '../../src/data/config.ts';
import { FREIGHTER_PREVIEW_X } from '../../src/data/room-modules.ts';
import { ZH, itemName, money, short, type KeyHint } from '../../src/data/zh.ts';
import type { publicChart } from '../../src/logic/minimap.ts';
import type { publicSession } from '../../src/logic/projection.ts';
import type { combatHud } from '../../src/logic/combat-sandbox.ts';
import { parseSave, type SaveData } from '../../src/logic/save.ts';
import type { TutorialStep } from '../../src/logic/tutorial.ts';
import {
  createUiFactoryContext, popBackButton, popButton, popCashCapsule, popCloseButton, popConfirmModal, popExpandButton,
  popFilterButton, popKeycap, popPagerButton, popPanel, popPotentialEntry, popProgressBar,
  popSidebarTab, popSquareSlot, popTopTimer, popUnfinishedModal, vectorPath,
} from './components.ts';
import {
  ALL_REGISTERED_RESOURCES, BG_PLATES, ITEM_ICONS, LOADING_PATTERNS, PLACEHOLDERS,
  TOOL_ICONS, UI_ICONS, applyBgPlate,
} from './registry.ts';
import { platformStore, type SaveStore } from './save-store.ts';
import { formatHubMoney, renderHubMenu, renderHubPage } from './hub-pages.ts';
import { renderLoadingPage } from './loading-page.ts';
import { renderStartOverlay, renderStartPage } from './start-pages.ts';
import type { SlotName } from './slots.ts';
import { COLORS, LOADING_THEMES, STROKES, applyDesignTokens, chamferPolygonPath, computeStageScale, type LoadingThemeId } from './tokens.ts';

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
  nightVision?: boolean;
  combatLab?: ReturnType<typeof combatHud> | null;
};

type ReturnModal = 'esc-menu' | 'settings' | 'hub-menu';
const MENU_MODALS = new Map<string, 'settings' | 'new' | 'exit' | 'hub-menu'>([
  ['menu-settings', 'settings'], ['menu-new', 'new'], ['menu-exit', 'exit'], ['hub-menu', 'hub-menu'],
]);
const LOADING_PALETTE = Object.keys(LOADING_THEMES) as LoadingThemeId[];
const LOADING_DURATION_MS = 1500;
type ActiveModal =
  | { readonly kind: 'unfinished'; readonly feature?: string; readonly theme: 'light' | 'dark'; readonly returnTo: ReturnModal | null }
  | { readonly kind: 'settings' | 'new' | 'exit' | 'hub-menu' | 'exit-browser' }
  | { readonly kind: 'confirm-light' }
  | { readonly kind: 'confirm-dark' }
  | { readonly kind: 'abort-confirm' }
  | { readonly kind: 'esc-menu' }
  | null;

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
  let activeModal: ActiveModal = null;
  let latestState: State | null = null;
  let basePage: 'start' | 'hub' = 'start';
  let loading = false;
  let loadingFrame = 0;
  let loadingRun = 0;
  let showcasePage = 1;
  let showcaseClicks = 0;
  let showcaseFilter = false;
  let showcaseExpanded = false;

  const openPause = () => {
    activeModal = { kind: 'esc-menu' };
    post({ action: 'pause' });
    renderLocalModals();
  };

  const closeModal = () => {
    const closing = activeModal;
    if (closing?.kind === 'unfinished' && closing.returnTo) activeModal = { kind: closing.returnTo };
    else if (closing?.kind === 'settings' && basePage === 'hub') activeModal = { kind: 'hub-menu' };
    else activeModal = null;
    if (closing?.kind === 'esc-menu' || closing?.kind === 'abort-confirm') post({ action: 'resume' });
    renderLocalModals();
  };
  const openUnfinished = (feature?: string, theme: 'light' | 'dark' = 'light') => {
    const kind = activeModal?.kind;
    const returnTo = kind === 'settings' || kind === 'hub-menu' || kind === 'esc-menu' ? kind : null;
    activeModal = { kind: 'unfinished', feature, theme, returnTo };
    renderLocalModals();
  };

  const result = mountUi(asset, {
    root: uiRoot,
    layer: 50,
    onAction(action, event) {
      const target = (event.target as Element).closest<HTMLElement>('[data-ui-action]')!;
      const data = target.dataset;
      if (loading) return;
      if (action === 'menu-enter' || action === 'menu-new-confirm') {
        enterHub(action === 'menu-new-confirm');
        return;
      }
      if (action === 'menu-start') {
        basePage = 'start';
        activeModal = null;
        render();
        return;
      }
      const menuModal = MENU_MODALS.get(action);
      if (menuModal) {
        activeModal = { kind: menuModal };
        renderLocalModals();
        return;
      }
      if (action === 'menu-exit-confirm') {
        win.close();
        activeModal = { kind: 'exit-browser' };
        renderLocalModals();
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
        activeModal = { kind: 'confirm-light' };
        renderLocalModals();
        return;
      }
      if (action === 'preview-confirm-dark') {
        activeModal = { kind: 'confirm-dark' };
        renderLocalModals();
        return;
      }
      if (action === 'open-esc') {
        openPause();
        return;
      }
      if (action === 'open-abort-confirm') {
        activeModal = { kind: 'abort-confirm' };
        renderLocalModals();
        return;
      }
      if (action === 'confirm-abort') {
        activeModal = null;
        post({ action: 'abort' });
        renderLocalModals();
        return;
      }
      if (action === 'close-modal') {
        closeModal();
        return;
      }
      if (action === 'accept') post({ action, contract: data.contract });
      else if (action === 'launch') post({ action, contract: data.contract });
      else if (action === 'upgrade') post({ action, id: data.id });
      else if (action === 'repay') post({ action, amount: Number(data.amount) });
      else if (action === 'drop') post({ action, index: Number(data.index) });
      else if (action === 'panel') post({ action, panel: data.panel });
      else if (action === 'base') playLoadingTransition(() => {
        basePage = 'hub';
        post({ action });
      }, () => latestState?.screen === 'base');
      else if (action === 'kit' || action === 'close') {
        post({ action });
      }
    },
  });
  if (!result.ok) throw result.error;
  const mounted = result.value;
  applyDesignTokens(mounted.host);

  const shadow = mounted.host.shadowRoot!;
  const combatOverlay=shadow.querySelector<HTMLElement>('.combat-lab-overlay')!;
  const combatSpearBar=combatOverlay.querySelector<HTMLElement>('[data-combat-spear-bar]')!;
  const combatSpearFill=combatOverlay.querySelector<HTMLElement>('[data-combat-spear-fill]')!;
  const combatAction=combatOverlay.querySelector<HTMLElement>('[data-combat-action]')!;
  const combatLabel=combatOverlay.querySelector<HTMLElement>('[data-combat-label]')!;
  const combatBar=combatOverlay.querySelector<HTMLElement>('[data-combat-bar]')!;
  const combatHit=combatOverlay.querySelector<HTMLElement>('[data-combat-hit]')!;
  const combatHurt=combatOverlay.querySelector<HTMLElement>('[data-combat-hurt]')!;
  const combatStun=combatOverlay.querySelector<HTMLElement>('[data-combat-stun]')!;
  const combatStunVeil=combatOverlay.querySelector<HTMLElement>('[data-combat-stun-veil]')!;
  const combatMark=combatOverlay.querySelector<HTMLElement>('[data-combat-hitmark]')!;
  const combatReticle=combatOverlay.querySelector<HTMLElement>('.combat-lab-reticle')!;
  let lastHurtAt=-10, lastMarkAt=-10;
  const doc = mounted.host.ownerDocument;
  const win = doc.defaultView!;
  const rawSearch = win.location.search;
  const searchParams = new URLSearchParams(rawSearch);
  const wantGallery = searchParams.has('gallery');
  const wantRoomLab = searchParams.has('room-lab');
  const kitTheme = searchParams.get('ui-kit');
  const isPreview = wantGallery || wantRoomLab;
  // 实怪场的 F1–F6 是刷怪键：拦下浏览器默认行为（F5 刷新、F1 帮助、F3 查找）。
  const arenaLab = searchParams.get('room-lab') === 'arena';
  if (searchParams.get('ui-preview') === '1') showcaseOpen = true;

  const resolveUrl = (reference: string): string => {
    const resolved = mounted.resourceUrl(reference);
    return resolved.ok ? resolved.value : reference;
  };
  const uiCtx = createUiFactoryContext(doc, resolveUrl);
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
    uiCtx.release(parent);
    parent.replaceChildren();
    build(parent);
  };

  const stage = slot('stage');
  const updateStageScale = () => {
    const { width, height } = uiRoot.getBoundingClientRect();
    const scale = computeStageScale(width, height);
    stage.style.transform = `translate(-50%, -50%) scale(${scale})`;
  };
  updateStageScale();
  const stageObserver = new ResizeObserver(updateStageScale);
  stageObserver.observe(uiRoot);

  let diving = false;
  const onKeyDown = (event: KeyboardEvent) => {
    if (arenaLab && /^F[1-6]$/.test(event.code)) event.preventDefault();
    if (loading) return;
    if (latestState?.screen === 'base' && !isPreview && !activeModal && !showcaseOpen &&
        !event.repeat && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey) {
      const space = event.code === 'Space' && !(shadow.activeElement instanceof HTMLButtonElement);
      if (basePage === 'start' && space && latestState.saveLoaded) {
        event.preventDefault();
        enterHub(false);
      } else if (basePage === 'hub' && (space || event.code === 'KeyE')) {
        event.preventDefault();
        openUnfinished(event.code === 'Space' ? '签署合同' : '整顿装备');
      }
    }
    if (event.code === 'Tab' && diving && !activeModal) event.preventDefault();
    if (event.code !== 'Escape' || event.repeat) return;
    if (activeModal) {
      closeModal();
    } else if (showcaseOpen) {
      showcaseOpen = false;
      renderLocalModals();
    } else if (diving) {
      openPause();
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

  function renderLocalModals() {
    const hiddenFor3dPreview = isPreview || !!(latestState?.gallery || latestState?.roomLab);
    const showShowcase = showcaseOpen && !hiddenFor3dPreview;
    const modal = hiddenFor3dPreview || loading ? null : activeModal;
    show('showcase', showShowcase && !loading);
    if (showShowcase) buildShowcase();
    show('modal-layer', modal !== null);
    show('scrim', modal !== null);

    const background = modal !== null || showShowcase;
    const start = basePage === 'start' && (!latestState || latestState.screen === 'base');
    show('start-screen', start && !showShowcase && !hiddenFor3dPreview && !loading);
    for (const name of ['start-screen', 'hub', 'dive', 'result'] as const) {
      const screen = slot(name);
      if (screen.inert !== background) screen.inert = background;
    }
    const showcase = slot('showcase');
    if (showcase.inert !== (modal !== null)) showcase.inert = modal !== null;

    rebuild('modal-layer', JSON.stringify(modal), modalLayer => {
      if (!modal) return;
      if (modal.kind === 'settings' || modal.kind === 'new' || modal.kind === 'exit') {
        modalLayer.append(renderStartOverlay(uiCtx, modal.kind));
      } else if (modal.kind === 'hub-menu') {
        modalLayer.append(renderHubMenu(uiCtx));
      } else if (modal.kind === 'exit-browser') {
        modalLayer.append(popConfirmModal(uiCtx, {
          title: '退出游戏',
          subtitle: 'EXIT',
          heading: '请关闭浏览器标签页退出游戏',
          message: '',
          showCancel: false,
          confirmAction: 'close-modal',
          cancelAction: 'close-modal',
        }));
      } else if (modal.kind === 'unfinished') {
        modalLayer.append(popUnfinishedModal(uiCtx, { feature: modal.feature, theme: modal.theme }));
      } else if (modal.kind === 'confirm-light') {
        modalLayer.append(popConfirmModal(uiCtx, {
          theme: 'light',
          title: '确认操作',
          subtitle: 'CONFIRM',
          heading: '确定要执行此操作吗？',
          message: '二次确认补充说明槽位',
          showClose: true,
          confirmAction: 'close-modal',
          cancelAction: 'close-modal',
        }));
      } else if (modal.kind === 'confirm-dark') {
        modalLayer.append(popConfirmModal(uiCtx, {
          theme: 'dark',
          title: '确认操作',
          subtitle: 'CONFIRM',
          heading: '确定要执行此操作吗？',
          message: '二次确认补充说明槽位',
          showClose: true,
          confirmAction: 'close-modal',
          cancelAction: 'close-modal',
        }));
      } else if (modal.kind === 'abort-confirm') {
        modalLayer.append(popConfirmModal(uiCtx, {
          theme: 'dark',
          title: '直接放弃',
          subtitle: 'EMERGENCY RESCUE',
          heading: '确认呼叫紧急救援？',
          message: '背包内未存入安全箱的打捞品将会全部遗失，入场费不退还。',
          showClose: true,
          confirmLabel: '确认放弃',
          confirmAction: 'confirm-abort',
          cancelAction: 'close-modal',
        }));
      } else if (modal.kind === 'esc-menu') {
        const { root, body } = popPanel(uiCtx, {
          theme: 'light',
          shadow: 'cyan',
          title: '菜单',
          subtitle: 'MENU',
          closeAction: 'close-modal',
        });
        const actions = el('div', 'showcase-row');
        actions.append(
          popButton(uiCtx, {
            label: '设置',
            tier: 'm',
            variant: 'default',
            iconSrc: UI_ICONS.settingsGear,
            action: 'unfinished',
            dataset: { feature: '设置', theme: 'light' },
          }),
          popButton(uiCtx, {
            label: '直接放弃',
            tier: 'm',
            variant: 'default',
            shadow: 'cyan',
            iconSrc: UI_ICONS.warning,
            action: 'open-abort-confirm',
          }),
          popButton(uiCtx, {
            label: '继续下潜',
            tier: 'm',
            variant: 'primary',
            action: 'close-modal',
          }),
        );
        body.append(actions);
        modalLayer.append(root);
      }
    });
    if (latestState && (modal?.kind === 'hub-menu' || basePage === 'hub')) {
      const value = formatHubMoney(latestState.company.money);
      for (const node of shadow.querySelectorAll('[data-company-money]')) {
        if (node.textContent !== value) node.textContent = value;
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
    rebuild('dive-tools', `${s.tool}|${s.spears}|${s.kits}`, parent => {
      COMBAT.tools.forEach((tool, idx) => {
        const count = tool === 'harpoon' ? s.spears : tool === 'repair' ? s.kits : null;
        parent.append(popSquareSlot(uiCtx, {
          size: 'hud',
          theme: 'dark',
          iconSrc: TOOL_ICONS[tool],
          keycap: String(idx + 1),
          selected: s.tool === tool,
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
    if (!loading && (basePage === 'hub' || s.screen !== 'base')) persist(s.save);
  }

  function enterHub(reset: boolean) {
    if (!latestState?.saveLoaded) return;
    const sequence = latestState.newGameSequence;
    playLoadingTransition(() => {
      post({ action: reset ? 'new-game' : 'start' });
      basePage = 'hub';
    }, reset ? () => latestState!.newGameSequence !== sequence : undefined);
  }

  // Hides the source screen, dispatches its intent, then reveals the next screen once its state has arrived.
  function playLoadingTransition(next: () => void, ready?: () => boolean) {
    loading = true;
    activeModal = null;
    const theme = LOADING_PALETTE[Math.floor(Math.random() * LOADING_PALETTE.length)];
    const page = renderLoadingPage(uiCtx, theme);
    rebuild('loading-screen', String(++loadingRun), parent => parent.append(page.element));
    render();
    next();
    let begin: number | undefined;
    const tick = (time: number) => {
      begin ??= time;
      const progress = Math.floor((time - begin) / LOADING_DURATION_MS * 100);
      const complete = progress >= 100 && (!ready || ready());
      page.setProgress(complete ? 100 : Math.min(progress, 99));
      if (complete) {
        loadingFrame = win.requestAnimationFrame(() => {
          loading = false;
          rebuild('loading-screen', '', () => {});
          render();
        });
      } else loadingFrame = win.requestAnimationFrame(tick);
    };
    loadingFrame = win.requestAnimationFrame(tick);
  }

  const receive = (event: MessageEvent) => {
    const s = event.data as State | undefined;
    if (s?.channel !== 'salvage/state') return;
    if (latestState && s.newGameSequence !== latestState.newGameSequence) persist(s.save);
    latestState = s;

    if (wantGallery && !s.gallery) post({ action: 'gallery' });
    if (wantRoomLab && !s.roomLab) post({ action: 'room-lab', search: rawSearch });
    render();
  };

  function render() {
    const s = latestState;
    show('nv-vignette', !!s?.nightVision && (s.roomLab || !!s.gallery || s.screen === 'dive'));
    show('lab-location', !!s?.roomLab);
    const combat=s?.combatLab;
    combatOverlay.hidden=!combat;
    slot('lab-location').classList.toggle('combat',!!combat);
    if(combat) {
      // 楼梯井安全区内不可攻击：隐藏准心。
      combatReticle.style.visibility=combat.safe?'hidden':'';
      combatSpearBar.hidden=!combat.spear.active;
      combatSpearFill.style.width=(combat.spear.progress*100)+'%';
      combatAction.hidden=!combat.bar;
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
      combatHit.textContent=combat.hit;
      // 被怪物打中：屏幕边缘红闪（重放 CSS 动画）。
      if(combat.hurtAt!==lastHurtAt){
        if(combat.hurtAt>lastHurtAt && combat.time-combat.hurtAt<0.3){
          combatHurt.classList.remove('active'); void combatHurt.offsetWidth; combatHurt.classList.add('active');
        }
        lastHurtAt=combat.hurtAt;
      }
      // 打中目标：准星中央 ✕ 闪一下（白 = 血肉，灰蓝 = 护盾挡下，红 = 击杀）。
      if(combat.markAt!==lastMarkAt){
        if(combat.markAt>lastMarkAt && combat.time-combat.markAt<0.3){
          combatMark.classList.remove('active','shell','kill'); void combatMark.offsetWidth;
          if(combat.mark!=='flesh') combatMark.classList.add(combat.mark);
          combatMark.classList.add('active');
        }
        lastMarkAt=combat.markAt;
      }
      // 眩晕：屏幕中上方显示「眩晕 1.1s」，边缘失焦暗角持续脉动。
      const stunned=combat.stun>0;
      combatStun.hidden=!stunned; combatStunVeil.hidden=!stunned;
      if(stunned) combatStun.textContent='眩晕 '+combat.stun.toFixed(1)+'s';
      text('lab-location',combat.status+'\n'+combat.keys+'　N '+(s!.nightVision?'夜视':'头灯'));
    } else if (s?.roomLab) {
      const [x, y, z] = s.position;
      const nvLabel = s.nightVision ? '夜视仪: 开' : '夜视仪: 关(头灯)';
      text('lab-location', `种子 ${s.roomLabSeed}   X ${(x - FREIGHTER_PREVIEW_X).toFixed(2)}   Y ${y.toFixed(2)}   Z ${z.toFixed(2)} m   |   ${nvLabel} [按N切换]`);
    }

    const bgLayer = slot('bg-layer');
    const bgImg = slot('bg-image') as HTMLImageElement;

    if (isPreview || s?.gallery || s?.roomLab) {
      diving = false;
      renderLocalModals();
      applyBgPlate(bgLayer, bgImg, null, resolveUrl);
      for (const name of ['start-screen', 'loading-screen', 'hub', 'dive', 'result', 'inventory', 'scrim', 'modal-layer', 'showcase', 'reticle', 'focus', 'coach'] as const) {
        show(name, false);
      }
      show('prompt', !!(s?.roomLab || s?.gallery) && !s.pointerLocked);
      text('prompt', ZH.resume);
      return;
    }

    if (s) syncSave(s);
    const base = !s || s.screen === 'base';
    const start = base && basePage === 'start' && !loading;
    const hub = base && basePage === 'hub' && !loading;
    const dive = s?.screen === 'dive' && !loading;
    const resultScreen = s?.screen === 'result' && !loading;
    diving = dive;

    applyBgPlate(bgLayer, bgImg, start ? BG_PLATES.mothershipMenu : hub ? BG_PLATES.salvageHub : null, resolveUrl);
    show('loading-screen', loading);
    show('hub', hub);
    show('dive', dive);
    show('result', resultScreen);
    show('inventory', !!(dive && s?.bagOpen));
    if (start) rebuild('start-screen', String(hasSave), parent => parent.append(renderStartPage(uiCtx, hasSave)));
    if (hub && s) rebuild('hub', 'hub', parent => parent.append(renderHubPage(uiCtx, s.company.money)));

    const overlay = activeModal !== null || showcaseOpen || (dive && s?.bagOpen);
    const firstPerson = !!(dive && s?.pointerLocked && !overlay && !s.pauseOpen);
    show('reticle', firstPerson);
    show('prompt', !!(dive && s && !s.pointerLocked && !overlay && !s.pauseOpen));
    text('prompt', dive && s?.enteredWater ? `${ZH.resume}  ${ZH.bagRunning}` : ZH.resume);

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

    if (dive && s) renderDive(s, firstPerson);
    else if (resultScreen && s) renderResult(s);
    renderLocalModals();
    for (const button of shadow.querySelectorAll<HTMLButtonElement>('[data-ui-action="menu-enter"], [data-ui-action="menu-new-confirm"]')) {
      button.disabled = !s?.saveLoaded;
    }
  }

  render();
  port?.addEventListener('message', receive);
  port?.start();

  return {
    ...mounted,
    dispose() {
      disposed = true;
      win.cancelAnimationFrame(loadingFrame);
      stageObserver.disconnect();
      doc.removeEventListener('keydown', onKeyDown, true);
      port?.removeEventListener('message', receive);
      uiCtx.dispose();
      mounted.dispose();
    },
  };
}
