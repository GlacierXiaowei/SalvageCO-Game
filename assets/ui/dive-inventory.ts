import { packRounds, SHELL_PACK } from '../../src/logic/shell-packs.ts';
import { mineCount } from '../../src/logic/consumable-slots.ts';
import { ARSENAL } from '../../src/data/combat-arsenal.ts';
import { COMBAT, ITEMS, RULES } from '../../src/data/config.ts';
import { ZH, itemName, money } from '../../src/data/zh.ts';
import type { PublicItem } from '../../src/logic/projection.ts';
import type { SoundId } from '../../src/data/sounds.ts';
import { creditAmount, popButton, popCloseButton, popPanel, popSquareSlot, type UiFactoryContext } from './components.ts';
import { leavePanelMotion, preparePanelEnter, resetPanelMotion, startPanelEnter, type PanelMotionTarget } from './panel-motion.ts';
import { chamferPolygonPath, iconImg, plateFace } from './pop-plate.ts';
import type { PopMotionController } from './pop-motion.ts';
import { lootIcon, toolIcon, UI_ICONS } from './registry.ts';
import { COLORS, DIVE_HUD as hud, DIVE_PICKUP_QUALITY, EQUIPMENT_DRAG_THRESHOLD, STAGE, STROKES } from './tokens.ts';
import type { GuideView, State } from './guide-view.ts';

type DiveInventoryDeps = Pick<GuideView, 'uiCtx' | 'slot' | 'rebuild' | 'el' | 'show'> & {
  readonly popMotion?: PopMotionController;
  readonly reducedMotion?: () => boolean;
  readonly isDisposed?: () => boolean;
  readonly onOpenSafetyConfirm?: (index: number) => void;
  readonly onSwapLoadout?: (from: number, to: number) => void;
};

type DropTarget = {
  readonly hitEl: HTMLElement;
  readonly highlightEl: HTMLElement;
  readonly onDrop: () => void;
};

const toolsFallback: readonly { readonly id: string; readonly icon: string; readonly name: string; readonly category?: string }[] =
  COMBAT.tools.map(id => ({ id, icon: id, name: ZH.tools[id], category: id === 'repair' ? 'item' : 'weapon' }));

const TOOL_DESCS: Readonly<Record<string, string>> = {
  crowbar: '除了攻击力不高，还可以打开一些意想不到的门',
};

const INSPECTABLE_TOOL_IDS = new Set(['crowbar', 'lance', 'harpoon', 'shotgun', 'saw', 'shockMine', 'repair']);

export interface ToolDetailSpec {
  readonly index: number;
  readonly id: string;
  readonly icon: string;
  readonly name: string;
  readonly meta: string;
  readonly desc?: string;
  readonly inspectable?: boolean;
}

function formatLoadoutCount(s: State, item: { readonly id: string; readonly key?: string }): string | undefined {
  if (item.id === 'harpoon') return String(s.spears);
  if (item.id === SHELL_PACK && item.key) return String(packRounds(item.key));
  if (item.id === 'shotgun') return String(s.shotgunAmmo);
  if (item.id === 'shockMine') return `×${item.key ? mineCount(item.key) : s.mines}`;
  return undefined;
}

export function describeLoadoutDetail(s: State, slotIndex: number): ToolDetailSpec | null {
  if (!Number.isInteger(slotIndex) || slotIndex < 0) return null;
  const item = (s.loadout ?? toolsFallback)[slotIndex] ?? null;
  if (!item) return null;
  const kindLabel = item.category === 'item' ? '道具' : '武器';
  const countText = formatLoadoutCount(s, item as { id: string; key?: string });
  const extra = item.id === 'saw'
    ? `电量 ${Math.round(s.sawRatio * 100)}%`
    : countText !== undefined
      ? `余量 ${countText}`
      : undefined;
  return {
    index: slotIndex,
    id: item.id,
    icon: item.icon,
    name: item.name,
    meta: extra ? `${kindLabel}    ${extra}` : kindLabel,
    desc: TOOL_DESCS[item.id],
    inspectable: INSPECTABLE_TOOL_IDS.has(item.id),
  };
}

function drawFlatActionBtn(
  ctx: UiFactoryContext,
  label: string,
  fill: string,
  textColor: string,
  stroke: number,
  cut: number,
  className: string,
  opts: { readonly action?: string; readonly dataset?: Record<string, string>; readonly disabled?: boolean } = {},
): HTMLButtonElement {
  const btn = ctx.doc.createElement('button');
  btn.type = 'button';
  btn.className = `dive-inv-action-btn ${className}`;
  btn.disabled = !!opts.disabled;
  if (opts.action) btn.dataset.uiAction = opts.action;
  if (opts.dataset) Object.assign(btn.dataset, opts.dataset);
  ctx.draw(btn, (w, h) => plateFace(chamferPolygonPath(w, h, cut), fill, COLORS.ink, stroke));
  const span = ctx.doc.createElement('span');
  span.className = 'dive-inv-action-label';
  span.style.color = textColor;
  span.textContent = label;
  btn.append(span);
  return btn;
}

function renderDetailShell(
  ctx: UiFactoryContext,
  opts: {
    readonly className?: string;
    readonly iconSrc: string | undefined;
    readonly iconColor: string;
    readonly titleColor: string;
    readonly titleText: string;
    readonly metaText: string;
    readonly price?: number;
    readonly descText?: string;
    readonly actions?: HTMLElement;
  },
): HTMLElement {
  const root = ctx.doc.createElement('section');
  root.className = opts.className ? `dive-detail-modal ${opts.className}` : 'dive-detail-modal';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', '物品详情');

  const face = ctx.drawPlate(root, 'l', {
    fill: COLORS.darkPanel,
    border: COLORS.darkStroke,
    shadow: COLORS.hazardYellow,
    outline: (w, h) => chamferPolygonPath(w, h, hud.detailChamfer),
  });

  const close = popCloseButton(ctx, { theme: 'dark', action: 'close-modal', pin: true });
  close.classList.add('dive-detail-close');

  const iconBox = ctx.doc.createElement('div');
  iconBox.className = 'dive-detail-icon-box';
  if (opts.iconSrc?.endsWith('.png')) {
    iconBox.append(iconImg(ctx, opts.iconSrc, 'pop-slot-icon pop-slot-icon--photo dive-detail-icon'));
  } else if (opts.iconSrc) {
    const icon = ctx.doc.createElement('span');
    icon.className = 'pop-slot-icon pop-slot-icon--tinted dive-detail-icon';
    icon.style.maskImage = `url("${ctx.resolveUrl(opts.iconSrc)}")`;
    icon.style.backgroundColor = opts.iconColor;
    icon.setAttribute('aria-hidden', 'true');
    iconBox.append(icon);
  }

  const title = ctx.doc.createElement('h2');
  title.className = 'dive-detail-title';
  title.style.color = opts.titleColor;
  title.textContent = opts.titleText;

  const meta = ctx.doc.createElement('div');
  meta.className = 'dive-detail-meta';
  meta.textContent = opts.metaText;
  if (opts.price !== undefined) meta.append(creditAmount(ctx, money(opts.price), 'light'));

  face.append(close, iconBox, title, meta);
  if (opts.descText) {
    const desc = ctx.doc.createElement('p');
    desc.className = 'dive-detail-desc';
    desc.textContent = opts.descText;
    face.append(desc);
  }
  if (opts.actions) face.append(opts.actions);
  return root;
}

export function renderItemDetailModal(
  ctx: UiFactoryContext,
  item: PublicItem,
  index: number,
  _safetyUnlocked = false,
): HTMLElement {
  const qualityColor = DIVE_PICKUP_QUALITY[ITEMS[item.id].quality];
  const actions = ctx.doc.createElement('footer');
  actions.className = 'dive-detail-actions';
  actions.append(popButton(ctx, {
    label: ZH.drop,
    tier: 's',
    variant: 'dark-default',
    shadow: 'none',
    action: 'drop',
    dataset: { index: String(index) },
    className: 'pop-modal-cancel-btn dive-detail-btn--drop',
  }));
  actions.append(popButton(ctx, {
    label: ZH.inspect,
    tier: 'm',
    variant: 'dark-primary',
    shadow: 'yellow',
    wedgeKeycap: 'Y',
    action: 'inspect-item',
    dataset: { index: String(index) },
    className: 'pop-modal-confirm-btn dive-detail-btn--inspect',
  }));

  return renderDetailShell(ctx, {
    iconSrc: lootIcon(item),
    iconColor: qualityColor,
    titleColor: qualityColor,
    titleText: itemName(item),
    metaText: `${item.kg} kg    `,
    price: item.price,
    descText: ZH.itemDescs[item.id],
    actions,
  });
}

export function renderToolDetailModal(ctx: UiFactoryContext, detail: ToolDetailSpec): HTMLElement {
  const iconSrc = toolIcon(detail);
  let actions: HTMLElement | undefined;
  if (detail.inspectable) {
    actions = ctx.doc.createElement('footer');
    actions.className = 'dive-detail-actions';
    actions.append(popButton(ctx, {
      label: ZH.inspect,
      tier: 'm',
      variant: 'dark-primary',
      shadow: 'yellow',
      wedgeKeycap: 'Y',
      action: 'inspect-tool',
      dataset: { index: String(detail.index) },
      className: 'pop-modal-confirm-btn dive-detail-btn--inspect',
    }));
  }
  const baseClass = detail.desc ? 'dive-detail-modal--tool' : 'dive-detail-modal--compact';
  return renderDetailShell(ctx, {
    className: actions ? `${baseClass} dive-detail-modal--has-actions` : baseClass,
    iconSrc,
    iconColor: COLORS.white,
    titleColor: COLORS.hazardYellow,
    titleText: detail.name,
    metaText: detail.meta,
    descText: detail.desc,
    actions,
  });
}

export function createDiveInventory(deps: DiveInventoryDeps) {
  const { uiCtx, slot, rebuild, el, show } = deps;
  const inventoryHost = slot('inventory');
  const stageElement = uiCtx.doc.defaultView ? inventoryHost.closest<HTMLElement>('[data-slot="stage"]') : null;
  const reducedMotion = () => deps.reducedMotion?.()
    ?? (uiCtx.doc.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true);
  const bagTravel = STAGE.height - hud.invY;
  let lastState: State | null = null;
  let lastSeed: number | null = null;
  let selectedBagIndex: number | null = null;
  let stagedBagIndex: number | null = null;
  let bagOpenVisual = false;
  let bagMotion: PanelMotionTarget | null = null;
  let bagRunId = 0;
  let lootPress = false;
  const lootSlots: Array<number | null> = Array(RULES.slots).fill(null);

  function reset(clearLayout = false) {
    selectedBagIndex = null;
    stagedBagIndex = null;
    if (clearLayout) {
      lastSeed = null;
      lootSlots.fill(null);
    }
  }

  function cancelMotion(hide = true) {
    lootPress = false;
    bagRunId++;
    bagOpenVisual = false;
    if (bagMotion) {
      resetPanelMotion(bagMotion, deps.popMotion);
      bagMotion = null;
    }
    if (hide) show('inventory', false);
  }

  function reconcileLootSlots(seed: number, count: number) {
    if (lastSeed !== seed) {
      lastSeed = seed;
      lootSlots.fill(null);
    }
    const placed = new Set<number>();
    for (let i = 0; i < lootSlots.length; i++) {
      const idx = lootSlots[i];
      if (idx === null || idx < 0 || idx >= count || placed.has(idx)) lootSlots[i] = null;
      else placed.add(idx);
    }
    for (let idx = 0; idx < count; idx++) {
      if (placed.has(idx)) continue;
      const empty = lootSlots.indexOf(null);
      if (empty === -1) break;
      lootSlots[empty] = idx;
      placed.add(idx);
    }
  }

  function notifyBagRemoved(removedIndex: number) {
    if (!Number.isInteger(removedIndex) || removedIndex < 0) return;
    for (let i = 0; i < lootSlots.length; i++) {
      const idx = lootSlots[i];
      if (idx === null) continue;
      if (idx === removedIndex) lootSlots[i] = null;
      else if (idx > removedIndex) lootSlots[i] = idx - 1;
    }
    if (selectedBagIndex === removedIndex) selectedBagIndex = null;
    else if (selectedBagIndex !== null && selectedBagIndex > removedIndex) selectedBagIndex--;
    if (stagedBagIndex === removedIndex) stagedBagIndex = null;
    else if (stagedBagIndex !== null && stagedBagIndex > removedIndex) stagedBagIndex--;
  }

  function renderSection(titleText: string, modifier: string) {
    const section = el('section', `dive-inv-section dive-inv-section--${modifier}`);
    section.append(el('h3', 'dive-inv-section-title', titleText));
    return section;
  }

  function renderLoadoutSlot(s: State, loadout: readonly ({ id: string; icon: string; name: string; key?: string } | null)[], slotIndex: number, keycap?: string) {
    const item = loadout[slotIndex] ?? null;
    const isActive = s.activeSlot === slotIndex;
    const countText = item ? formatLoadoutCount(s, item) : undefined;
    const durabilityRatio = item?.id === 'goggles' ? s.nightVisionRatio
      : item?.id === 'harpoon' ? s.harpoonReloadRatio : item?.id === 'saw' ? s.sawRatio
      : item?.id === 'crowbar' ? s.loadout?.[slotIndex]?.durabilityRatio
      : item?.id === 'repair' ? (s.loadout ? s.loadout[slotIndex]?.durabilityRatio : s.kits / ARSENAL.repair.capacity)
      : undefined;
    const node = popSquareSlot(uiCtx, {
      size: 'bag',
      theme: 'dark',
      iconSrc: item ? toolIcon(item) : undefined,
      iconTint: item ? COLORS.white : undefined,
      label: item?.name,
      keycap,
      countText,
      durabilityRatio,
      action: item ? 'open-tool-detail' : undefined,
      dataset: { loadoutIndex: String(slotIndex) },
    });
    node.classList.add(
      'dive-inv-slot',
      keycap ? 'dive-inv-slot--permanent' : 'dive-inv-slot--reserve',
      item ? 'dive-inv-slot--filled' : 'dive-inv-slot--empty',
    );
    if (isActive && item) node.classList.add('is-active-tool');
    return node;
  }

  function bindSlotDrag(source: HTMLElement, getTargets: () => readonly DropTarget[]) {
    let suppressClick = false;
    source.addEventListener('click', event => {
      if (!suppressClick) return;
      suppressClick = false;
      event.stopPropagation();
      event.preventDefault();
    });
    source.addEventListener('pointerdown', start => {
      if (start.button !== 0 || !start.isPrimary) return;
      suppressClick = false;
      const { pointerId, clientX, clientY } = start;
      let dragging = false;
      const targets = getTargets();
      const findTarget = (x: number, y: number) => targets.find(({ hitEl }) => {
        const box = hitEl.getBoundingClientRect();
        return x >= box.left && x < box.right && y >= box.top && y < box.bottom;
      });
      const clear = () => {
        source.removeEventListener('pointermove', track);
        source.removeEventListener('pointerup', end);
        source.removeEventListener('pointercancel', end);
        source.removeEventListener('lostpointercapture', end);
        uiCtx.doc.defaultView?.removeEventListener('blur', clear);
        delete source.dataset.dragging;
        for (const target of targets) delete target.highlightEl.dataset.dropTarget;
        if (source.hasPointerCapture?.(pointerId)) {
          try { source.releasePointerCapture(pointerId); } catch {}
        }
      };
      try { source.setPointerCapture?.(pointerId); } catch {}
      const track = (event: PointerEvent) => {
        if (event.pointerId !== pointerId) return;
        if (!dragging && Math.hypot(event.clientX - clientX, event.clientY - clientY) < EQUIPMENT_DRAG_THRESHOLD) return;
        dragging = true;
        source.dataset.dragging = 'true';
        const hit = findTarget(event.clientX, event.clientY);
        for (const target of targets) {
          if (target === hit) target.highlightEl.dataset.dropTarget = 'true';
          else delete target.highlightEl.dataset.dropTarget;
        }
      };
      const end = (event: PointerEvent) => {
        if (event.pointerId !== pointerId) return;
        clear();
        if (event.type !== 'pointerup' || !dragging) return;
        suppressClick = true;
        findTarget(event.clientX, event.clientY)?.onDrop();
      };
      source.addEventListener('pointermove', track);
      source.addEventListener('pointerup', end);
      source.addEventListener('pointercancel', end);
      source.addEventListener('lostpointercapture', end);
      uiCtx.doc.defaultView?.addEventListener('blur', clear);
    });
  }

  function renderInventory(s: State) {
    lastState = s;
    if (lootPress) return;
    reconcileLootSlots(s.seed, s.bag.items.length);
    if (selectedBagIndex !== null && selectedBagIndex >= s.bag.items.length) selectedBagIndex = null;
    if (s.safetyBox === null || s.safetyBox.item !== null || (stagedBagIndex !== null && stagedBagIndex >= s.bag.items.length)) {
      stagedBagIndex = null;
    }

    const key = JSON.stringify([
      s.seed, s.bag.items, lootSlots, s.safetyBox, s.loadout, s.activeSlot, s.spears, s.kits, s.shotgunAmmo, s.sawRatio, s.mines,
      s.harpoonReloadRatio, selectedBagIndex, stagedBagIndex,
    ]);
    rebuild('inventory', key, parent => {
      const { root, body } = popPanel(uiCtx, {
        theme: 'dark',
        shadow: 'yellow',
        tier: 'l',
        title: ZH.bag,
        headerWedge: [hud.invHeaderWedgeTop, hud.invHeaderWedgeBottom],
        closeAction: 'toggle-bag',
        className: 'dive-inventory-panel',
      });
      root.setAttribute('aria-label', ZH.bag);
      root.addEventListener('dragstart', event => event.preventDefault());

      // 1. 藏品（8 格：2 排 × 4 列，支持拖拽重排与拖入安全箱）
      const lootSection = renderSection('藏品', 'loot');
      const lootGrid = el('div', 'dive-inv-grid dive-inv-grid--loot');
      const lootSlotEls: HTMLElement[] = [];
      const lootEntries: Array<{ node: HTMLElement; visualIndex: number; bagIndex: number }> = [];
      for (let v = 0; v < RULES.slots; v++) {
        const bagIndex = lootSlots[v];
        const item = bagIndex !== null ? s.bag.items[bagIndex] : undefined;
        if (!item || bagIndex === null) {
          const empty = popSquareSlot(uiCtx, { size: 'bag', theme: 'dark' });
          empty.classList.add('dive-inv-slot', 'dive-inv-slot--empty');
          empty.dataset.lootSlot = String(v);
          lootSlotEls.push(empty);
          lootGrid.append(empty);
          continue;
        }
        const qualityColor = DIVE_PICKUP_QUALITY[ITEMS[item.id].quality];
        const btn = popSquareSlot(uiCtx, {
          size: 'bag',
          theme: 'dark',
          iconSrc: lootIcon(item),
          iconTint: qualityColor,
          label: itemName(item),
          action: 'open-item-detail',
          dataset: { index: String(bagIndex), lootSlot: String(v) },
        });
        btn.classList.add('dive-inv-slot', 'dive-inv-slot--filled');
        if (s.tutorialFlow?.isTutorialDive) btn.addEventListener('pointerdown', event => {
          if (event.button !== 0 || lootPress) return;
          lootPress = true;
          const win = uiCtx.doc.defaultView!;
          const release = () => {
            win.removeEventListener('pointerup', release, true);
            win.removeEventListener('pointercancel', release, true);
            win.removeEventListener('blur', release);
            win.requestAnimationFrame(() => { lootPress = false; });
          };
          win.addEventListener('pointerup', release, true);
          win.addEventListener('pointercancel', release, true);
          win.addEventListener('blur', release);
        });
        lootSlotEls.push(btn);
        lootEntries.push({ node: btn, visualIndex: v, bagIndex });
        lootGrid.append(btn);
      }
      lootSection.append(lootGrid);

      // 2. 武器和道具（第 1 排 4 格备用槽 + 常驻物品小字 + 第 2 排 4 格常驻槽 1–4，点击查看详情、拖拽互换位置）
      const toolsSection = renderSection('武器和道具', 'tools');
      const loadout = s.loadout ?? toolsFallback;
      const toolSlotEls: HTMLElement[] = Array(hud.toolSlots * 2);
      const reserveGrid = el('div', 'dive-inv-grid dive-inv-grid--reserve');
      for (let i = hud.toolSlots; i < hud.toolSlots * 2; i++) {
        const node = renderLoadoutSlot(s, loadout, i);
        toolSlotEls[i] = node;
        reserveGrid.append(node);
      }
      const permLabel = el('div', 'dive-inv-permanent-label', '常驻物品');
      const permGrid = el('div', 'dive-inv-grid dive-inv-grid--permanent');
      for (let i = 0; i < hud.toolSlots; i++) {
        const node = renderLoadoutSlot(s, loadout, i, String(i + 1));
        toolSlotEls[i] = node;
        permGrid.append(node);
      }
      toolsSection.append(reserveGrid, permLabel, permGrid);

      if (s.loadout !== null) {
        for (let fromIdx = 0; fromIdx < toolSlotEls.length; fromIdx++) {
          if (!s.loadout[fromIdx]) continue;
          const source = toolSlotEls[fromIdx];
          bindSlotDrag(source, () => toolSlotEls
            .map((targetEl, toIdx): DropTarget | null => toIdx === fromIdx ? null : {
              hitEl: targetEl,
              highlightEl: targetEl,
              onDrop: () => {
                deps.onSwapLoadout?.(fromIdx, toIdx);
              },
            })
            .filter((entry): entry is DropTarget => entry !== null));
        }
      }

      // 3. 保险箱（1 格槽位 + 右侧提示文案 + 右侧明黄 保存/取出 按钮）
      const safeSection = renderSection('保险箱', 'safe');
      const unlocked = s.safetyBox !== null;
      const safeItem = s.safetyBox?.item ?? null;
      let safeSlot: HTMLElement;
      let safeHintText: string;
      let safeBtn: HTMLButtonElement;

      if (!unlocked) {
        safeSlot = popSquareSlot(uiCtx, {
          size: 'bag',
          theme: 'dark',
          iconSrc: UI_ICONS.potentialLocked,
          iconTint: COLORS.darkCooldownStroke,
          label: 'Lv.5 背包解锁',
        });
        safeSlot.classList.add('dive-inv-slot', 'dive-inv-slot--empty', 'dive-inv-safe-slot', 'is-locked');
        safeHintText = 'Lv.5 背包解锁';
        safeBtn = drawFlatActionBtn(
          uiCtx, '保存', COLORS.hazardYellow, COLORS.ink, STROKES.detail, hud.invSafeBtnCut,
          'dive-inv-safe-btn', { disabled: true },
        );
      } else if (safeItem) {
        const qualityColor = DIVE_PICKUP_QUALITY[ITEMS[safeItem.id].quality];
        safeSlot = popSquareSlot(uiCtx, {
          size: 'bag',
          theme: 'dark',
          iconSrc: lootIcon(safeItem),
          iconTint: qualityColor,
          label: '取出' + itemName(safeItem),
          action: 'safety-remove',
        });
        safeSlot.classList.add('dive-inv-slot', 'dive-inv-slot--filled', 'dive-inv-safe-slot');
        safeHintText = itemName(safeItem);
        safeBtn = drawFlatActionBtn(
          uiCtx, '取出', COLORS.hazardYellow, COLORS.ink, STROKES.detail, hud.invSafeBtnCut,
          'dive-inv-safe-btn', { action: 'safety-remove' },
        );
      } else {
        const stagedItem = stagedBagIndex !== null ? s.bag.items[stagedBagIndex] : undefined;
        if (stagedItem) {
          const qualityColor = DIVE_PICKUP_QUALITY[ITEMS[stagedItem.id].quality];
          safeSlot = popSquareSlot(uiCtx, {
            size: 'bag',
            theme: 'dark',
            iconSrc: lootIcon(stagedItem),
            iconTint: qualityColor,
            label: itemName(stagedItem),
          });
          safeSlot.classList.add('dive-inv-slot', 'dive-inv-slot--filled', 'dive-inv-safe-slot');
          safeHintText = itemName(stagedItem);
          safeBtn = drawFlatActionBtn(
            uiCtx, '保存', COLORS.hazardYellow, COLORS.ink, STROKES.detail, hud.invSafeBtnCut,
            'dive-inv-safe-btn', { action: 'open-safety-confirm', dataset: { index: String(stagedBagIndex) } },
          );
        } else {
          safeSlot = popSquareSlot(uiCtx, { size: 'bag', theme: 'dark' });
          safeSlot.classList.add('dive-inv-slot', 'dive-inv-slot--empty', 'dive-inv-safe-slot');
          safeHintText = '将藏品拖拽到此处';
          safeBtn = drawFlatActionBtn(
            uiCtx, '保存', COLORS.hazardYellow, COLORS.ink, STROKES.detail, hud.invSafeBtnCut,
            'dive-inv-safe-btn', { disabled: true },
          );
        }
      }

      const safeHint = el('span', 'dive-inv-safe-hint', safeHintText);
      safeSection.append(safeSlot, safeHint, safeBtn);

      for (const { node, visualIndex, bagIndex } of lootEntries) {
        bindSlotDrag(node, () => {
          const targets: DropTarget[] = [];
          for (let v2 = 0; v2 < lootSlotEls.length; v2++) {
            if (v2 === visualIndex) continue;
            const targetEl = lootSlotEls[v2];
            targets.push({
              hitEl: targetEl,
              highlightEl: targetEl,
              onDrop: () => {
                [lootSlots[visualIndex], lootSlots[v2]] = [lootSlots[v2], lootSlots[visualIndex]];
                if (lastState) renderInventory(lastState);
              },
            });
          }
          if (unlocked && !safeItem) {
            targets.push({
              hitEl: safeSection,
              highlightEl: safeSlot,
              onDrop: () => {
                selectedBagIndex = bagIndex;
                stagedBagIndex = bagIndex;
                if (lastState) renderInventory(lastState);
              },
            });
          }
          return targets;
        });
      }

      body.append(lootSection, toolsSection, safeSection);
      parent.append(root);
    });
  }

  function sync(s: State | null, open: boolean) {
    if (s && open) {
      renderInventory(s);
      if (bagOpenVisual) return;
      bagOpenVisual = true;
      bagRunId++;
      const reversingLeave = inventoryHost.dataset.modalPhase === 'leave' && !inventoryHost.hidden;
      const target: PanelMotionTarget = bagMotion ?? {
        host: inventoryHost,
        motionTarget: inventoryHost,
        interactionTarget: inventoryHost,
        stageElement,
        panelTravel: bagTravel,
        balanceMargin: false,
      };
      bagMotion = { ...target, fromCurrent: reversingLeave, pinOrigin: bagMotion?.pinOrigin };
      preparePanelEnter(bagMotion);
      show('inventory', true);
      startPanelEnter(bagMotion, {
        isDisposed: deps.isDisposed,
        reducedMotion,
        popMotion: deps.popMotion,
        onPinLand: () => (uiCtx as typeof uiCtx & { playSfx?: (id: SoundId) => void }).playSfx?.('modal-pin-land'),
      });
      return;
    }

    const leaveDive = !s || s.screen !== 'dive';
    if (!bagOpenVisual) {
      if (leaveDive) {
        cancelMotion(true);
        reset(true);
      } else if (!bagMotion) {
        show('inventory', false);
        reset(false);
      }
      return;
    }

    bagOpenVisual = false;
    stagedBagIndex = null;
    if (leaveDive || !bagMotion) {
      cancelMotion(true);
      reset(leaveDive);
      return;
    }

    const runId = ++bagRunId;
    const leavingTarget = bagMotion;
    void leavePanelMotion(leavingTarget, {
      reducedMotion,
      popMotion: deps.popMotion,
    }, () => {
      if (runId !== bagRunId || bagOpenVisual) return;
      show('inventory', false);
      resetPanelMotion(leavingTarget, deps.popMotion);
      if (bagMotion === leavingTarget) bagMotion = null;
      reset(false);
    });
  }

  function handleAction(action: string, target: HTMLElement): boolean {
    if (inventoryHost.inert) return true;
    if (action === 'open-item-detail') {
      const idx = Number(target.dataset.index);
      if (Number.isInteger(idx) && idx >= 0) selectedBagIndex = idx;
      return false;
    }
    return false;
  }

  return { renderInventory, sync, cancelMotion, handleAction, reset, notifyBagRemoved };
}
