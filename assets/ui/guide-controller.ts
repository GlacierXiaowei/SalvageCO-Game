import type { GameHost } from '@forgeax/engine/app';
import { mountUi, type UiAsset, type UiInstance } from '@forgeax/engine/ui';
import { COMBAT, ITEMS, QUALITY_COLORS, RULES, type ContainerKind, type ItemId } from '../../src/data/config.ts';
import { FREIGHTER_PREVIEW_X } from '../../src/data/room-modules.ts';
import { ZH, itemName, money, short, type KeyHint } from '../../src/data/zh.ts';
import type { publicChart } from '../../src/logic/minimap.ts';
import type { publicSession } from '../../src/logic/projection.ts';
import type { SaveData } from '../../src/logic/save.ts';
import type { TutorialStep } from '../../src/logic/tutorial.ts';
import {
  popBackButton, popButton, popCashCapsule, popCloseButton, popConfirmModal, popExpandButton,
  popFilterButton, popKeycap, popPagerButton, popPanel, popPotentialEntry, popProgressBar,
  popSidebarTab, popSquareSlot, popTopTimer, popUnfinishedModal, type UiFactoryContext,
} from './components.ts';
import {
  ALL_REGISTERED_RESOURCES, BG_PLATES, ITEM_ICONS, LOADING_PATTERNS, PLACEHOLDERS,
  TOOL_ICONS, UI_ICONS, applyBgPlate,
} from './registry.ts';
import { platformStore, type SaveStore } from './save-store.ts';
import type { SlotName } from './slots.ts';
import { LOADING_THEMES, STAGE, applyDesignTokens, computeStageScale } from './tokens.ts';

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
  save: SaveData;
  gallery: string | null;
  roomLab: boolean;
  roomLabSeed: number;
  nightVision?: boolean;
};

type ActiveModal =
  | { readonly kind: 'unfinished'; readonly feature?: string; readonly theme: 'light' | 'dark' }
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
  if (!host.uiRoot) throw new Error('Salvage UI requires frontend root');
  const port = host.presentationPort ?? host.port;
  const post = (message: Record<string, unknown>) => port?.postMessage({ channel: 'salvage/ui', ...message });

  let showcaseOpen = false;
  let activeModal: ActiveModal = null;
  let latestState: State | null = null;
  const renderLocalModalsRef = { current: () => {} };

  const result = mountUi(asset, {
    root: host.uiRoot,
    layer: 50,
    onAction(action, event) {
      const target = (event.target as Element | null)?.closest<HTMLElement>('[data-ui-action]');
      const data = target?.dataset ?? {};
      if (action === 'toggle-showcase') {
        showcaseOpen = !showcaseOpen;
        renderLocalModalsRef.current();
        return;
      }
      if (action === 'unfinished') {
        activeModal = { kind: 'unfinished', feature: data.feature, theme: data.theme === 'dark' ? 'dark' : 'light' };
        renderLocalModalsRef.current();
        return;
      }
      if (action === 'preview-confirm-light') {
        activeModal = { kind: 'confirm-light' };
        renderLocalModalsRef.current();
        return;
      }
      if (action === 'preview-confirm-dark') {
        activeModal = { kind: 'confirm-dark' };
        renderLocalModalsRef.current();
        return;
      }
      if (action === 'open-esc') {
        activeModal = { kind: 'esc-menu' };
        post({ action: 'pause' });
        renderLocalModalsRef.current();
        return;
      }
      if (action === 'open-abort-confirm') {
        activeModal = { kind: 'abort-confirm' };
        renderLocalModalsRef.current();
        return;
      }
      if (action === 'confirm-abort') {
        activeModal = null;
        post({ action: 'abort' });
        renderLocalModalsRef.current();
        return;
      }
      if (action === 'close-modal') {
        const wasDiveMenu = activeModal?.kind === 'esc-menu' || activeModal?.kind === 'abort-confirm';
        activeModal = null;
        if (wasDiveMenu) post({ action: 'resume' });
        renderLocalModalsRef.current();
        return;
      }
      if (action === 'accept') post({ action, contract: data.contract });
      else if (action === 'launch') post({ action, contract: data.contract });
      else if (action === 'upgrade') post({ action, id: data.id });
      else if (action === 'repay') post({ action, amount: Number(data.amount) });
      else if (action === 'drop') post({ action, index: Number(data.index) });
      else if (action === 'panel') post({ action, panel: data.panel });
      else if (action === 'kit' || action === 'close' || action === 'start' || action === 'skip' || action === 'base') {
        post({ action });
      }
    },
  });
  if (!result.ok) throw result.error;
  const mounted = result.value;
  applyDesignTokens(mounted.host);

  const shadow = mounted.host.shadowRoot!;
  const doc = mounted.host.ownerDocument;
  const win = doc.defaultView;
  const rawSearch = win?.location.search ?? '';
  const searchParams = new URLSearchParams(rawSearch);
  const wantGallery = searchParams.has('gallery');
  const wantRoomLab = searchParams.has('room-lab');
  if (searchParams.get('ui-preview') === '1') showcaseOpen = true;

  const resolveUrl = (reference: string): string => {
    const resolved = mounted.resourceUrl(reference);
    return resolved.ok ? resolved.value : reference;
  };
  const uiCtx: UiFactoryContext = { doc, resolveUrl };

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
    parent.replaceChildren();
    build(parent);
  };

  // 1920×1080 等比缩放适配
  const updateStageScale = () => {
    const w = win?.innerWidth || STAGE.width;
    const h = win?.innerHeight || STAGE.height;
    const scale = computeStageScale(w, h);
    slot('stage').style.transform = `translate(-50%, -50%) scale(${scale.toFixed(6)})`;
  };
  updateStageScale();
  win?.addEventListener('resize', updateStageScale);

  let diving = false;
  const onKeyDown = (event: KeyboardEvent) => {
    if (diving && event.code === 'Tab') event.preventDefault();
    if (event.code === 'Escape' && activeModal) {
      const wasDiveMenu = activeModal.kind === 'esc-menu' || activeModal.kind === 'abort-confirm';
      activeModal = null;
      if (wasDiveMenu) post({ action: 'resume' });
      renderLocalModals();
    }
  };
  doc.addEventListener('keydown', onKeyDown, true);

  const buildShowcase = () => {
    rebuild('showcase', 'pop-component-showcase-v1', parent => {
      const header = el('div', 'showcase-header');
      const titleGroup = el('div');
      titleGroup.append(
        el('span', 'showcase-title', '波普 UI 工程底座 & 公共组件样板'),
        el('span', 'showcase-sub', 'POP UI COMPONENTS // 63 SVGS & 8 PLATES'),
      );
      header.append(titleGroup, popCloseButton(uiCtx, { theme: 'dark', action: 'toggle-showcase' }));

      const grid = el('div', 'showcase-grid');

      // 左区：浅色主组件库 pZJ7i
      const lightZone = el('div', 'showcase-zone showcase-zone--light');
      lightZone.append(el('div', 'showcase-zone-title', 'pZJ7i // 浅色波普组件库'));

      const row1 = el('div', 'showcase-row');
      row1.append(
        popBackButton(uiCtx, { action: 'toggle-showcase' }),
        popCloseButton(uiCtx, { theme: 'light', action: 'toggle-showcase' }),
        popSidebarTab(uiCtx, { label: '装备', selected: false }),
        popSidebarTab(uiCtx, { label: '购买', selected: true }),
        popPagerButton(uiCtx, 'prev'),
        popPagerButton(uiCtx, 'next'),
        popExpandButton(uiCtx, false),
        popFilterButton(uiCtx),
      );

      const row2 = el('div', 'showcase-row');
      row2.append(
        popButton(uiCtx, { label: 'XS 迷你签', tier: 'xs', variant: 'default' }),
        popButton(uiCtx, { label: 'S 常规钮', tier: 's', variant: 'selected' }),
        popButton(uiCtx, { label: '确认主钮', tier: 's', variant: 'primary', action: 'preview-confirm-light' }),
        popCashCapsule(uiCtx, '100,000'),
        popKeycap(uiCtx, 'SPACE', 'dark'),
        popKeycap(uiCtx, 'E', 'yellow'),
      );

      const row3 = el('div', 'showcase-row');
      row3.append(
        popPotentialEntry(uiCtx, '突飞猛进', 'unfinished'),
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

      lightZone.append(row1, row2, row3, loadingBar, themeRow);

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
        popSquareSlot(uiCtx, { size: 'hud', theme: 'dark', iconSrc: TOOL_ICONS.crowbar, keycap: '1', selected: true, durabilityRatio: 1 }),
        popSquareSlot(uiCtx, { size: 'hud', theme: 'dark', iconSrc: TOOL_ICONS.harpoon, keycap: '2', countText: '6', durabilityRatio: 0.8 }),
        popSquareSlot(uiCtx, { size: 'hud', theme: 'dark', iconSrc: TOOL_ICONS.repair, keycap: '3', countText: '2' }),
        popSquareSlot(uiCtx, { size: 'hud', theme: 'dark', iconSrc: UI_ICONS.potentialSkillBolt, keycap: 'E', countText: '2/3' }),
        popSquareSlot(uiCtx, { size: 'bag', theme: 'dark', iconSrc: ITEM_ICONS.ruby }),
        popSquareSlot(uiCtx, { size: 'bag', theme: 'dark', iconSrc: ITEM_ICONS.crown }),
      );

      const darkRow4 = el('div', 'showcase-row');
      darkRow4.append(
        popButton(uiCtx, { label: '取消', tier: 's', variant: 'dark-default', keycap: 'ESC', action: 'preview-confirm-dark' }),
        popButton(uiCtx, { label: '深色确认', tier: 's', variant: 'dark-primary', action: 'preview-confirm-dark' }),
        popButton(uiCtx, {
          label: '深色未完成弹窗',
          tier: 's',
          variant: 'dark-default',
          action: 'unfinished',
          dataset: { feature: '水下设置', theme: 'dark' },
        }),
      );

      darkZone.append(darkRow1, darkRow2, darkRow3, darkRow4);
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
    const s = latestState;
    const hideUi = !!s && (!!s.gallery || s.roomLab);
    if (hideUi) {
      show('showcase', false);
      show('modal-layer', false);
      show('scrim', false);
      return;
    }
    show('showcase', showcaseOpen);
    if (showcaseOpen) buildShowcase();

    const modalLayer = slot('modal-layer');
    modalLayer.replaceChildren();
    if (!activeModal) {
      show('modal-layer', false);
      show('scrim', false);
      return;
    }

    show('scrim', true);
    show('modal-layer', true);
    if (activeModal.kind === 'unfinished') {
      modalLayer.append(popUnfinishedModal(uiCtx, { feature: activeModal.feature, theme: activeModal.theme }));
    } else if (activeModal.kind === 'confirm-light') {
      modalLayer.append(popConfirmModal(uiCtx, {
        theme: 'light',
        title: '确认操作',
        subtitle: 'CONFIRM',
        heading: '确定要执行此操作吗？',
        message: '公共组件 G5hkjv 浅色弹窗预览。',
        confirmAction: 'close-modal',
        cancelAction: 'close-modal',
      }));
    } else if (activeModal.kind === 'confirm-dark') {
      modalLayer.append(popConfirmModal(uiCtx, {
        theme: 'dark',
        title: '确认操作',
        subtitle: 'CONFIRM',
        heading: '确定要执行此操作吗？',
        message: '公共组件 pd50u 深色弹窗预览。',
        confirmAction: 'close-modal',
        cancelAction: 'close-modal',
      }));
    } else if (activeModal.kind === 'abort-confirm') {
      modalLayer.append(popConfirmModal(uiCtx, {
        theme: 'dark',
        title: '直接放弃',
        subtitle: 'EMERGENCY RESCUE',
        heading: '确认呼叫紧急救援？',
        message: '背包内未存入安全箱的打捞品将会全部遗失，入场费不退还。',
        confirmLabel: '确认放弃',
        confirmAction: 'confirm-abort',
        cancelAction: 'close-modal',
      }));
    } else if (activeModal.kind === 'esc-menu') {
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
  }
  renderLocalModalsRef.current = renderLocalModals;

  function renderHub(s: State) {
    const { company } = s;
    rebuild('hub-brand', 'brand', parent => {
      const logo = el('img', 'pop-btn-icon');
      logo.src = resolveUrl(UI_ICONS.helmContract);
      logo.alt = ZH.company;
      parent.append(logo, el('span', '', ZH.company));
    });
    rebuild('hub-cash', String(company.money), parent => {
      parent.append(popCashCapsule(uiCtx, money(company.money)));
    });
    const selected = company.contracts.find(c => c.id === s.selected);
    rebuild('hub-contract', selected ? `${selected.id}|${selected.fee}` : 'none', parent => {
      if (!selected) {
        parent.textContent = ZH.contractNone;
        return;
      }
      parent.textContent = `${ZH.contractTaken}  ${selected.id}  ${selected.fee ? short(selected.fee) : ZH.free}`;
    });
    rebuild('hub-actions', `${s.selected ?? 'none'}|${company.money}`, parent => {
      const left = el('div', 'hub-actions-group');
      for (const id of ['C', 'B', 'A'] as const) {
        const contract = company.contracts.find(c => c.id === id);
        if (!contract) continue;
        left.append(popButton(uiCtx, {
          label: `${id} 级合同`,
          tier: 's',
          variant: s.selected === id ? 'selected' : 'default',
          action: 'accept',
          dataset: { contract: id },
          disabled: !contract.affordable && s.selected !== id,
        }));
      }
      left.append(popButton(uiCtx, {
        label: '直接下潜',
        tier: 'm',
        variant: 'primary',
        iconSrc: UI_ICONS.helmContract,
        action: 'launch',
        dataset: { contract: s.selected ?? 'C' },
      }));

      const right = el('div', 'hub-actions-group');
      right.append(
        popButton(uiCtx, {
          label: '潜水员档案',
          tier: 's',
          variant: 'default',
          iconSrc: UI_ICONS.avatarDefault,
          action: 'unfinished',
          dataset: { feature: '潜水员档案', theme: 'light' },
        }),
        popButton(uiCtx, {
          label: '深海秘宝',
          tier: 's',
          variant: 'default',
          iconSrc: UI_ICONS.chestTreasure,
          action: 'unfinished',
          dataset: { feature: '深海秘宝', theme: 'light' },
        }),
        popButton(uiCtx, {
          label: '核心潜能',
          tier: 's',
          variant: 'default',
          iconSrc: UI_ICONS.dnaPotential,
          action: 'unfinished',
          dataset: { feature: '核心潜能', theme: 'light' },
        }),
        popButton(uiCtx, {
          label: '公共组件样板',
          tier: 's',
          variant: 'selected',
          iconSrc: UI_ICONS.settingsGear,
          action: 'toggle-showcase',
        }),
      );
      parent.append(left, right);
    });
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

  function renderWelcome(s: State) {
    const visible = s.screen === 'base' && s.coach === 'welcome' && s.saveLoaded;
    show('welcome', visible);
    if (!visible) return;
    rebuild('welcome-card', 'welcome-v1', parent => {
      const { root, body } = popPanel(uiCtx, {
        theme: 'light',
        shadow: 'cyan',
        title: ZH.welcome.title,
        subtitle: 'DEEP SALVAGE CO.',
      });
      const lines = el('div', 'welcome-body');
      for (const line of ZH.welcome.body) lines.append(el('p', '', line));
      const foot = el('div', 'welcome-foot');
      foot.append(
        popButton(uiCtx, { label: ZH.welcome.skip, tier: 's', variant: 'default', action: 'skip' }),
        popButton(uiCtx, { label: '开始上工', tier: 's', variant: 'primary', action: 'start' }),
      );
      body.append(lines, foot);
      parent.append(root);
    });
  }

  // 存档同步
  let disposed = false, fetched = false, stored: unknown = null, written = '';
  void store.get().then(value => {
    stored = value ?? null;
    fetched = true;
    if (!disposed) post({ action: 'load', save: stored });
  });
  function syncSave(s: State) {
    if (!s.saveLoaded) { if (fetched) post({ action: 'load', save: stored }); return; }
    const next = JSON.stringify(s.save);
    if (next === written) return;
    written = next;
    void store.set(s.save);
  }

  const receive = (event: MessageEvent) => {
    const s = event.data as State | undefined;
    if (s?.channel !== 'salvage/state') return;
    latestState = s;

    if (wantGallery && !s.gallery) post({ action: 'gallery' });
    if (wantRoomLab && !s.roomLab) post({ action: 'room-lab', search: rawSearch });

    show('nv-vignette', !!s.nightVision && (s.roomLab || !!s.gallery || s.screen === 'dive'));
    show('lab-location', !!s.roomLab);
    if (s.roomLab) {
      const [x, y, z] = s.position;
      const nvLabel = s.nightVision ? '夜视仪: 开' : '夜视仪: 关(头灯)';
      text('lab-location', `种子 ${s.roomLabSeed}   X ${(x - FREIGHTER_PREVIEW_X).toFixed(2)}   Y ${y.toFixed(2)}   Z ${z.toFixed(2)} m   |   ${nvLabel} [按N切换]`);
    }

    const bgLayer = slot('bg-layer');
    const bgImg = slot('bg-image') as HTMLImageElement;

    if (s.gallery || s.roomLab) {
      applyBgPlate(bgLayer, bgImg, null, resolveUrl);
      for (const name of ['hub', 'dive', 'result', 'inventory', 'welcome', 'scrim', 'modal-layer', 'showcase', 'reticle', 'focus', 'coach'] as const) {
        show(name, false);
      }
      show('prompt', !s.pointerLocked);
      text('prompt', ZH.resume);
      return;
    }

    syncSave(s);
    const base = s.screen === 'base';
    const dive = s.screen === 'dive';
    const resultScreen = s.screen === 'result';
    diving = dive;

    applyBgPlate(bgLayer, bgImg, base ? BG_PLATES.salvageHub : null, resolveUrl);
    show('hub', base);
    show('dive', dive);
    show('result', resultScreen);
    show('inventory', dive && s.bagOpen);

    const overlay = activeModal !== null || showcaseOpen || (dive && s.bagOpen) || (base && s.coach === 'welcome');
    const firstPerson = dive && s.pointerLocked && !overlay && !s.pauseOpen;
    show('reticle', firstPerson);
    show('prompt', dive && !s.pointerLocked && !overlay && !s.pauseOpen);
    text('prompt', dive && s.enteredWater ? `${ZH.resume}  ${ZH.bagRunning}` : ZH.resume);

    const showCoach = !!s.coach && s.coach !== 'welcome' && !resultScreen && !overlay;
    show('coach', showCoach);
    if (showCoach && s.coach) {
      rebuild('coach-card', s.coach, parent => {
        const copy = ZH.coach[s.coach!];
        parent.append(
          el('div', 'coach-step', ZH.coachStep(s.coachIndex, s.coachTotal - 1)),
          el('div', 'coach-title', copy.title),
          el('div', 'coach-body', copy.body),
        );
      });
    }

    renderWelcome(s);
    if (base) renderHub(s);
    else if (dive) renderDive(s, firstPerson);
    else renderResult(s);
    renderLocalModals();
  };

  port?.addEventListener('message', receive);
  port?.start();

  return {
    ...mounted,
    dispose() {
      disposed = true;
      win?.removeEventListener('resize', updateStageScale);
      doc.removeEventListener('keydown', onKeyDown, true);
      port?.removeEventListener('message', receive);
      mounted.dispose();
    },
  };
}
