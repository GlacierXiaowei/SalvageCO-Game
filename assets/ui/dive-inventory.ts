import { packRounds, SHELL_PACK } from '../../src/logic/shell-packs.ts';
import { COMBAT, ITEMS, RULES } from '../../src/data/config.ts';
import { ZH, itemName, money } from '../../src/data/zh.ts';
import type { PublicItem } from '../../src/logic/projection.ts';
import { popCloseButton, popPanel, popSquareSlot, vectorPath, type UiFactoryContext } from './components.ts';
import { chamferPolygonPath, plateFace } from './pop-plate.ts';
import { ITEM_ICONS, TOOL_ICONS, UI_ICONS } from './registry.ts';
import { COLORS, DIVE_HUD as hud, DIVE_PICKUP_QUALITY, EQUIPMENT_DRAG_THRESHOLD, STROKES } from './tokens.ts';
import type { GuideView, State } from './guide-view.ts';

type DiveInventoryDeps = Pick<GuideView, 'uiCtx' | 'slot' | 'rebuild' | 'el'> & {
  readonly onOpenSafetyConfirm?: (index: number) => void;
  readonly onSwapLoadout?: (from: number, to: number) => void;
};

type DropTarget = {
  readonly hitEl: HTMLElement;
  readonly highlightEl: HTMLElement;
  readonly onDrop: () => void;
};

const toolsFallback = COMBAT.tools.map(id => ({ id, icon: id, name: ZH.tools[id] }));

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

export function renderItemDetailModal(
  ctx: UiFactoryContext,
  item: PublicItem,
  index: number,
  safetyUnlocked: boolean,
): HTMLElement {
  const qualityColor = DIVE_PICKUP_QUALITY[ITEMS[item.id].quality];
  const root = ctx.doc.createElement('section');
  root.className = 'dive-detail-modal';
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
  iconBox.style.borderColor = qualityColor;
  const icon = ctx.doc.createElement('span');
  icon.className = 'pop-slot-icon pop-slot-icon--tinted dive-detail-icon';
  icon.style.maskImage = `url("${ctx.resolveUrl(ITEM_ICONS[item.id])}")`;
  icon.style.backgroundColor = qualityColor;
  icon.setAttribute('aria-hidden', 'true');
  iconBox.append(icon);

  const title = ctx.doc.createElement('h2');
  title.className = 'dive-detail-title';
  title.style.color = qualityColor;
  title.textContent = itemName(item);

  const meta = ctx.doc.createElement('div');
  meta.className = 'dive-detail-meta';
  meta.textContent = `${item.kg} kg    ¥ ${money(item.price)}`;

  const desc = ctx.doc.createElement('p');
  desc.className = 'dive-detail-desc';
  desc.textContent = ZH.itemDescs[item.id];

  const actions = ctx.doc.createElement('footer');
  actions.className = 'dive-detail-actions';
  if (safetyUnlocked) {
    actions.append(drawFlatActionBtn(
      ctx, '存入安全箱', COLORS.hazardYellow, COLORS.ink, STROKES.control, hud.detailBtnCut,
      'dive-detail-btn dive-detail-btn--save', { action: 'open-safety-confirm', dataset: { index: String(index) } },
    ));
  }
  actions.append(drawFlatActionBtn(
    ctx, ZH.drop, COLORS.accentMagenta, COLORS.white, STROKES.control, hud.detailBtnCut,
    'dive-detail-btn dive-detail-btn--drop', { action: 'drop', dataset: { index: String(index) } },
  ));

  face.append(close, iconBox, title, meta, desc, actions);
  return root;
}

export function createDiveInventory(deps: DiveInventoryDeps) {
  const { uiCtx, slot, rebuild, el } = deps;
  let lastState: State | null = null;
  let lastSeed: number | null = null;
  let selectedBagIndex: number | null = null;
  let selectedLoadoutSlot: number | null = null;
  const lootSlots: Array<number | null> = Array(RULES.slots).fill(null);

  function reset(clearLayout = false) {
    selectedBagIndex = null;
    selectedLoadoutSlot = null;
    if (clearLayout) {
      lastSeed = null;
      lootSlots.fill(null);
    }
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
  }

  function renderSection(titleText: string, modifier: string) {
    const section = el('section', `dive-inv-section dive-inv-section--${modifier}`);
    section.append(el('h3', 'dive-inv-section-title', titleText));
    return section;
  }

  function renderLoadoutSlot(s: State, loadout: readonly ({ id: string; icon: string; name: string } | null)[], slotIndex: number, keycap?: string) {
    const item = loadout[slotIndex] ?? null;
    const canSwap = s.loadout !== null;
    const isSwapSelected = selectedLoadoutSlot === slotIndex;
    const isActive = s.activeSlot === slotIndex;
    const countText = item?.id === 'harpoon' ? String(s.spears)
      : item?.id === SHELL_PACK ? String(packRounds(s.loadout![slotIndex]!.key))
      : item?.id === 'shotgun' ? String(s.shotgunAmmo) : item?.id === 'shockMine' ? `×${s.mines}`
      : item?.id === 'repair' ? `×${s.kits}` : undefined;
    const durabilityRatio = item?.id === 'harpoon' ? s.harpoonReloadRatio : item?.id === 'saw' ? s.sawRatio : undefined;
    const node = popSquareSlot(uiCtx, {
      size: 'bag',
      theme: 'dark',
      iconSrc: item ? TOOL_ICONS[item.icon as keyof typeof TOOL_ICONS] : undefined,
      iconTint: item ? COLORS.white : undefined,
      label: item?.name,
      keycap,
      countText,
      durabilityRatio,
      action: canSwap ? 'dive-loadout-slot' : undefined,
      dataset: { loadoutIndex: String(slotIndex) },
    });
    node.classList.add(
      'dive-inv-slot',
      keycap ? 'dive-inv-slot--permanent' : 'dive-inv-slot--reserve',
      item ? 'dive-inv-slot--filled' : 'dive-inv-slot--empty',
    );
    if (isActive && item) node.classList.add('is-active-tool');
    if (isSwapSelected) node.classList.add('is-swap-selected');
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
    reconcileLootSlots(s.seed, s.bag.items.length);
    if (selectedBagIndex !== null && selectedBagIndex >= s.bag.items.length) selectedBagIndex = null;
    if (selectedLoadoutSlot !== null && !s.loadout) selectedLoadoutSlot = null;

    const key = JSON.stringify([
      s.seed, s.bag.items, lootSlots, s.safetyBox, s.loadout, s.activeSlot, s.spears, s.kits, s.shotgunAmmo, s.sawRatio, s.mines,
      s.harpoonReloadRatio, selectedBagIndex, selectedLoadoutSlot,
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
          iconSrc: ITEM_ICONS[item.id],
          iconTint: qualityColor,
          label: itemName(item),
          action: 'open-item-detail',
          dataset: { index: String(bagIndex), lootSlot: String(v) },
        });
        btn.classList.add('dive-inv-slot', 'dive-inv-slot--filled');
        btn.style.borderColor = qualityColor;
        lootSlotEls.push(btn);
        lootEntries.push({ node: btn, visualIndex: v, bagIndex });
        lootGrid.append(btn);
      }
      lootSection.append(lootGrid);

      // 2. 武器和道具（第 1 排 4 格备用槽 + 常驻物品小字 + 第 2 排 4 格常驻槽 1–4，支持点击与拖拽互换）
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
                selectedLoadoutSlot = null;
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
          iconSrc: ITEM_ICONS[safeItem.id],
          iconTint: qualityColor,
          label: '取出' + itemName(safeItem),
          action: 'safety-remove',
        });
        safeSlot.classList.add('dive-inv-slot', 'dive-inv-slot--filled', 'dive-inv-safe-slot');
        safeSlot.style.borderColor = qualityColor;
        safeHintText = itemName(safeItem);
        safeBtn = drawFlatActionBtn(
          uiCtx, '取出', COLORS.hazardYellow, COLORS.ink, STROKES.detail, hud.invSafeBtnCut,
          'dive-inv-safe-btn', { action: 'safety-remove' },
        );
      } else {
        safeSlot = popSquareSlot(uiCtx, { size: 'bag', theme: 'dark' });
        safeSlot.classList.add('dive-inv-slot', 'dive-inv-slot--safe-ready', 'dive-inv-safe-slot');
        const depositGlyph = el('span', 'pop-slot-icon dive-inv-safe-deposit');
        uiCtx.draw(depositGlyph, (w, h) => ({
          markup: `<g transform="scale(${w / 24} ${h / 24})">${vectorPath(hud.invSafeDepositPath, 'none', COLORS.hazardYellow, 2.2, 'round')}</g>`,
          stroke: 3,
        }));
        safeSlot.append(depositGlyph);
        safeHintText = '将藏品拖拽到此处';
        const storeIdx = selectedBagIndex !== null && selectedBagIndex < s.bag.items.length
          ? selectedBagIndex
          : (lootSlots.find((idx): idx is number => idx !== null) ?? 0);
        safeBtn = drawFlatActionBtn(
          uiCtx, '保存', COLORS.hazardYellow, COLORS.ink, STROKES.detail, hud.invSafeBtnCut,
          'dive-inv-safe-btn', { action: 'open-safety-confirm', dataset: { index: String(storeIdx) }, disabled: s.bag.items.length === 0 },
        );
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
          if (unlocked) {
            targets.push({
              hitEl: safeSection,
              highlightEl: safeSlot,
              onDrop: () => {
                selectedBagIndex = bagIndex;
                deps.onOpenSafetyConfirm?.(bagIndex);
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

  function handleAction(action: string, target: HTMLElement): boolean {
    if (action === 'open-item-detail') {
      const idx = Number(target.dataset.index);
      if (Number.isInteger(idx) && idx >= 0) selectedBagIndex = idx;
      return false;
    }
    if (action !== 'dive-loadout-slot') return false;
    if (!lastState?.loadout) return true;
    const idx = Number(target.dataset.loadoutIndex);
    if (!Number.isInteger(idx) || idx < 0 || idx >= lastState.loadout.length) return true;
    if (selectedLoadoutSlot === null) {
      if (lastState.loadout[idx] !== null) {
        selectedLoadoutSlot = idx;
        renderInventory(lastState);
      }
      return true;
    }
    if (selectedLoadoutSlot === idx) {
      selectedLoadoutSlot = null;
      renderInventory(lastState);
      return true;
    }
    const from = selectedLoadoutSlot;
    selectedLoadoutSlot = null;
    renderInventory(lastState);
    deps.onSwapLoadout?.(from, idx);
    return true;
  }

  return { renderInventory, handleAction, reset, notifyBagRemoved };
}
