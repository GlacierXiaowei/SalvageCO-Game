import type { SoundId } from '../../src/data/sounds.ts';
import { money } from '../../src/data/zh.ts';
import { carriedToolView, emptyCarriedSlots, REPAIR_KIT_MAX, REPAIR_POINT_PRICE, SHOP_PRODUCTS, type CarriedSlot,
  type EquipmentBayView, type EquipmentGearView, type EquipmentId, type EquipmentStockView,
  type EquipmentToolView, type RepairableEquipmentId } from '../../src/logic/equipment-bay.ts';
import { GOGGLES_REPAIR_PER_MINUTE, REPAIR_USE_PRICE } from '../../src/logic/consumable-slots.ts';
import { creditAmount, popBackButton, popButton, popCashCapsule, popSidebarTab, popSquareSlot, type UiFactoryContext } from './components.ts';
import { lootIcon, toolIcon, TOOL_ICONS, UI_ICONS } from './registry.ts';
import { COLORS, CONTRACT_ART, EQUIPMENT_BAG_MIN_SLOTS, EQUIPMENT_COLORS, EQUIPMENT_DRAG_THRESHOLD, OFFSETS } from './tokens.ts';

type Tab = 'gear' | 'shop' | 'bag';
type BagCategory = 'all' | 'tools' | 'loot';
export interface EquipmentPageState {
  tab: Tab;
  gearId: EquipmentId;
  pending: CarriedSlot[];
  gogglesPending: boolean;
  moving: { from: number; to: number; key: string } | null;
  purchase: CarriedSlot[] | null;
  selectedLoot: string[];
  status: string;
  bagCategory: BagCategory;
  bagScroll: number;
}
export function createEquipmentPageState(): EquipmentPageState {
  return { tab: 'gear', gearId: 'suit', pending: emptyCarriedSlots(), gogglesPending: false, moving: null, purchase: null, selectedLoot: [], status: '',
    bagCategory: 'all', bagScroll: 0 };
}
export function clearEquipmentDraft(state: EquipmentPageState): void {
  state.tab = 'gear';
  clearEquipmentSelection(state);
}
function clearEquipmentSelection(state: EquipmentPageState): void {
  state.pending.fill(null);
  state.gogglesPending = false;
  state.status = '';
}
export function syncEquipmentTransactions(state: EquipmentPageState, view: EquipmentBayView): boolean {
  let purchased = false;
  if (state.purchase?.every((id, index) => id === null || view.carried[index]?.id === id)
    && (!state.gogglesPending || view.nightVision !== null)) {
    state.purchase = null;
    clearEquipmentSelection(state);
    purchased = true;
  }
  const move = state.moving;
  if (!move || view.carried[move.to]?.key !== move.key) return purchased;
  const { from, to } = move;
  [state.pending[from], state.pending[to]] = [state.pending[to], state.pending[from]];
  state.moving = null;
  return purchased;
}
const carryBusy = (state: EquipmentPageState) => state.moving !== null || state.purchase !== null;
export interface EquipmentPageActions {
  back(): void;
  redraw(): void;
  upgrade(id: EquipmentId): void;
  repair(id?: RepairableEquipmentId | 'portable' | 'goggles'): void;
  repairCarried?(): void;
  autoRepair(enabled: boolean): void;
  buy(pending: CarriedSlot[], goggles?: boolean): void;
  equip(key: string): void;
  unequip(slotIndex: number): void;
  move(fromIndex: number, toIndex: number): void;
  sell(keys: string[]): void;
  sort(): void;
}

const GEAR = {
  suit: ['潜水服', TOOL_ICONS.divingSuit], helmet: ['头盔照明', TOOL_ICONS.helmetLight],
  backpack: ['打捞背包', TOOL_ICONS.salvageBag], oxygen: ['氧气罐', TOOL_ICONS.oxygenTank],
} as const;
export const EQUIPMENT_ENTRY_ICONS = [
  ...Object.values(GEAR).map(([, icon]) => icon),
  UI_ICONS.arrowBack, UI_ICONS.chevronRight, UI_ICONS.checkStroke,
];
const TABS = { gear: '装备', shop: '购买', bag: '背包' } as const;
const CATEGORIES = { all: '全部', tools: '武器道具', loot: '战利品' } as const;
type Product = (typeof SHOP_PRODUCTS)[number];
type Ctx = UiFactoryContext;

function node<K extends keyof HTMLElementTagNameMap>(ctx: Ctx, tag: K, classes: string, copy?: string) {
  const element = ctx.doc.createElement(tag);
  element.className = classes;
  if (copy !== undefined) element.textContent = copy;
  return element;
}
function image(ctx: Ctx, source: string, classes: string) {
  const img = node(ctx, 'img', classes);
  img.src = ctx.resolveUrl(source);
  img.alt = '';
  img.draggable = false;
  return img;
}
function itemIcon(item: Product | EquipmentStockView) {
  return item.category === 'loot' ? lootIcon(item) : toolIcon(item);
}
function button(ctx: Ctx, classes: string, label: string, onClick: () => void) {
  const btn = node(ctx, 'button', 'contract-control ' + classes);
  btn.type = 'button';
  btn.setAttribute('aria-label', label);
  btn.addEventListener('click', onClick);
  return btn;
}
function panel(ctx: Ctx, classes: string, label: string) {
  const root = node(ctx, 'section', 'equipment-panel ' + classes);
  root.setAttribute('aria-label', label);
  const body = ctx.drawPlate(root, 'l', {
    shadow: COLORS.accentCyan,
    decorate(w, h) {
      const dots = CONTRACT_ART.summaryDots;
      return dots.counts.flatMap((count, row) => Array.from({ length: count }, (_, col) =>
        `<circle cx="${w - dots.right + col * dots.gapX + row % 2 * dots.stagger}" cy="${h - dots.bottom + row * dots.gapY}" r="${dots.diameter / 2}" fill="${COLORS.halftoneDark}"/>`)).join('');
    },
  });
  return { root, body };
}
function amountButton(ctx: Ctx, label: string, amount: number | null, classes: string, onClick: () => void) {
  const btn = popButton(ctx, { label, ariaLabel: label, tier: 's', offset: OFFSETS.closeDark,
    className: 'equipment-amount ' + classes });
  if (amount !== null) {
    const value = node(ctx, 'span', 'equipment-amount-value');
    value.append(creditAmount(ctx, money(amount), 'dark'));
    btn.querySelector('.pop-btn-content')!.append(value);
  }
  btn.addEventListener('click', onClick);
  return btn;
}
function header(ctx: Ctx, view: EquipmentBayView, actions: EquipmentPageActions) {
  const bar = node(ctx, 'header', 'contracts-header equipment-header');
  const back = popBackButton(ctx, { action: 'equipment-back' });
  back.classList.add('contract-back');
  back.setAttribute('aria-label', '返回大厅');
  back.addEventListener('click', actions.back);
  bar.append(back, node(ctx, 'h1', 'contracts-heading', '整顿装备'),
    popCashCapsule(ctx, money(view.money), 'contracts-cash'));
  return bar;
}
function nav(ctx: Ctx, state: EquipmentPageState, actions: EquipmentPageActions) {
  const root = node(ctx, 'nav', 'equipment-nav');
  root.setAttribute('aria-label', '整顿装备');
  for (const tab of Object.keys(TABS) as Tab[]) {
    const btn = popSidebarTab(ctx, { label: TABS[tab], selected: tab === state.tab, dataset: { equipmentTab: tab } });
    btn.addEventListener('click', () => {
      if (state.tab === tab) return;
      clearEquipmentSelection(state);
      state.tab = tab;
      (ctx as Ctx & { playSfx?: (id: SoundId) => void }).playSfx?.('book-flip-2');
      actions.redraw();
    });
    root.append(btn);
  }
  return root;
}
function durability(ctx: Ctx, gear: EquipmentGearView) {
  const bar = node(ctx, 'span', 'equipment-durability');
  bar.setAttribute('role', 'meter');
  bar.setAttribute('aria-label', '耐久');
  bar.setAttribute('aria-valuemin', '0');
  bar.setAttribute('aria-valuemax', String(gear.durabilityMax));
  bar.setAttribute('aria-valuenow', String(gear.durability));
  const track = node(ctx, 'span', 'equipment-durability-track');
  const ratio = Math.min(1, gear.durability! / gear.durabilityMax!);
  if (ratio > 0) {
    const fill = node(ctx, 'span', 'equipment-durability-fill');
    fill.dataset.full = String(ratio >= 1);
    fill.style.width = String(ratio * 100) + '%';
    track.append(fill);
  }
  bar.append(track);
  return bar;
}
function gearRow(ctx: Ctx, gear: EquipmentGearView, state: EquipmentPageState, actions: EquipmentPageActions) {
  const [name, icon] = GEAR[gear.id];
  const btn = button(ctx, 'equipment-gear-row', name, () => { state.gearId = gear.id; actions.redraw(); });
  btn.dataset.gearId = gear.id;
  const selected = gear.id === state.gearId;
  btn.setAttribute('aria-pressed', String(selected));
  const face = ctx.drawPlate(btn, 'm', { shadow: selected ? COLORS.hazardYellow : COLORS.accentCyan,
    fill: selected ? COLORS.hazardYellow : COLORS.white });
  const box = node(ctx, 'span', 'equipment-gear-icon');
  ctx.drawPlate(box, 'xs', { fill: EQUIPMENT_COLORS.effect }).append(image(ctx, icon, 'equipment-gear-glyph'));
  let caption = `耐久 ${gear.durability} / ${gear.durabilityMax}`;
  if (gear.id === 'backpack') caption = `负重上限 ${gear.current.value} kg`;
  face.append(box, node(ctx, 'span', 'equipment-gear-name', name), node(ctx, 'span', 'equipment-gear-level', 'Lv.' + gear.level),
    node(ctx, 'span', 'equipment-gear-caption', caption), image(ctx, UI_ICONS.chevronRight, 'equipment-gear-arrow'));
  if (gear.durabilityMax !== null) face.append(durability(ctx, gear));
  return btn;
}
function effectText(gear: EquipmentGearView, next: boolean) {
  const level = next ? gear.next! : gear.current;
  const atMax = gear.level + Number(next) === gear.maxLevel;
  const plus = (delta: number, unit = '') => next ? ` (+${delta}${unit})` : '';
  if (gear.id === 'suit') {
    if (atMax) return `局内血量上限  ${level.value}（恒定满血）\n永久不掉耐久、免修`;
    const floor = next ? '耐久为 0 时血量上限' : '耐久为 0 时，血量上限';
    return `局内血量上限  ${level.value}${plus(level.value - gear.current.value)}\n${floor}  ${level.floor}${plus(level.floor - gear.current.floor)}`;
  }
  if (gear.id === 'backpack') {
    const unlock = next && atMax ? '\n解锁 1 格「备用安全箱」' : '';
    return `负重上限  ${level.value} kg${plus(level.value - gear.current.value, ' kg')}${unlock}`;
  }
  if (gear.id === 'helmet' && atMax) return '无限常亮\n永久免修';
  const label = gear.id === 'helmet' ? '照明' : '供氧';
  const floorLabel = next ? label + '时长' : label;
  const delta = gear.id === 'helmet' ? plus((level.value - gear.current.value) / 60, ' 分钟') : '';
  return `${label}时长  ${level.value / 60} 分钟${delta}\n耐久为 0 时${floorLabel}  ${level.floor / 60} 分钟`;
}
function effects(ctx: Ctx, gear: EquipmentGearView, next: boolean) {
  const root = node(ctx, 'div', 'equipment-effect' + (next ? ' equipment-effect--next' : ''));
  ctx.drawPlate(root, 's', { fill: next ? COLORS.hazardYellow : EQUIPMENT_COLORS.effect }).append(
    node(ctx, 'span', 'equipment-effect-label', next ? '下级效果' : '当前等级效果'),
    node(ctx, 'span', 'equipment-effect-content', next && !gear.next ? '已满级' : effectText(gear, next)));
  return root;
}
function gearPanels(ctx: Ctx, view: EquipmentBayView, state: EquipmentPageState, actions: EquipmentPageActions) {
  const left = panel(ctx, 'equipment-left', '身上装备');
  const rows = node(ctx, 'div', 'equipment-rows');
  rows.append(...view.gear.map(gear => gearRow(ctx, gear, state, actions)));
  const repairAll = amountButton(ctx, '一键修复', view.repairCost, 'equipment-repair-all', () => actions.repair());
  repairAll.disabled = view.repairCost === 0 || view.money < REPAIR_POINT_PRICE;
  if (view.repairCost > 0 && repairAll.disabled) repairAll.title = '信用点不足';
  const toggle = button(ctx, 'equipment-auto-repair', '每次下潜前自动修复', () => actions.autoRepair(!view.autoRepair));
  toggle.setAttribute('role', 'checkbox');
  toggle.setAttribute('aria-checked', String(view.autoRepair));
  const checkbox = node(ctx, 'span', 'equipment-checkbox');
  checkbox.setAttribute('aria-hidden', 'true');
  checkbox.append(image(ctx, UI_ICONS.checkStroke, 'equipment-checkbox-mark'));
  toggle.append(checkbox, node(ctx, 'span', 'equipment-toggle-label', '每次下潜前自动修复'));
  left.body.append(node(ctx, 'h2', 'equipment-section-title', '身上装备'), rows, repairAll, toggle);

  const gear = view.gear.find(row => row.id === state.gearId)!;
  const [name, src] = GEAR[gear.id];
  const right = panel(ctx, 'equipment-right equipment-details', name);
  const icon = node(ctx, 'span', 'equipment-detail-icon');
  const glyph = node(ctx, 'span', 'equipment-detail-glyph');
  glyph.style.maskImage = `url("${ctx.resolveUrl(src)}")`;
  icon.append(glyph);
  right.body.append(icon, node(ctx, 'h2', 'equipment-detail-title', name),
    node(ctx, 'span', 'equipment-detail-level', 'Lv.' + gear.level + (gear.next ? ' → Lv.' + (gear.level + 1) : '  已满级')),
    effects(ctx, gear, false), effects(ctx, gear, true));
  if (gear.id === 'backpack') {
    right.body.append(node(ctx, 'span', 'equipment-detail-durability', '当超出负重时，会降低游泳速度'));
  } else if (gear.durabilityMax !== null) {
    right.body.append(node(ctx, 'span', 'equipment-detail-durability', `当前耐久  ${gear.durability} / ${gear.durabilityMax}`),
      durability(ctx, gear));
  }
  const operations = node(ctx, 'footer', 'equipment-actions');
  const id = gear.id;
  if (id !== 'backpack') {
    const repair = amountButton(ctx, '修复', gear.repairCost, 'equipment-repair-one', () => actions.repair(id));
    repair.disabled = gear.repairCost === 0 || view.money < REPAIR_POINT_PRICE;
    if (gear.repairCost > 0 && repair.disabled) repair.title = '信用点不足';
    operations.append(repair);
  }
  const upgrade = amountButton(ctx, gear.next ? '升级' : '已满级', gear.next?.cost ?? null, 'equipment-upgrade', () => actions.upgrade(id));
  upgrade.disabled = !gear.next || view.money < gear.next.cost;
  if (gear.next && view.money < gear.next.cost) upgrade.title = '信用点不足';
  operations.append(upgrade);
  return [left.root, right.root, operations];
}

function stockSlot(ctx: Ctx, item: EquipmentStockView | null, selected: boolean, onSelect?: () => void) {
  const slot = popSquareSlot(ctx, { theme: 'light', selected, iconSrc: item ? itemIcon(item) : undefined,
    label: item?.name, durabilityRatio: item?.category === 'loot' ? undefined : item?.durabilityRatio,
    action: onSelect ? 'equipment-stock' : undefined });
  slot.classList.add('equipment-slot');
  if (!item) {
    slot.classList.add('equipment-slot-empty');
    slot.setAttribute('aria-hidden', 'true');
    return slot;
  }
  slot.title = item.name;
  if (item.category === 'loot') {
    slot.dataset.quality = item.quality;
    slot.querySelector('.pop-slot-icon')?.classList.add('equipment-loot-glyph');
    if (selected) slot.append(image(ctx, UI_ICONS.checkStroke, 'equipment-sale-check'));
    slot.setAttribute('aria-pressed', String(selected));
  }
  if (onSelect) slot.addEventListener('click', onSelect);
  return slot;
}

const shopProducts = new Map(SHOP_PRODUCTS.map(product => [product.id, product]));
function carryPanel(ctx: Ctx, view: EquipmentBayView, state: EquipmentPageState, actions: EquipmentPageActions) {
  const right = panel(ctx, 'equipment-right equipment-carried', '出击携带');
  const grid = node(ctx, 'div', 'equipment-carried-slots');
  grid.addEventListener('dragstart', event => event.preventDefault());
  const shop = state.tab === 'shop';
  const move = (from: number, to: number) => {
    if (carryBusy(state)) return;
    state.status = '';
    const source = view.carried[from];
    const target = view.carried[to];
    if (source?.key === target?.key) {
      if (shop) [state.pending[from], state.pending[to]] = [state.pending[to], state.pending[from]];
      actions.redraw();
      return;
    }
    state.moving = source ? { from, to, key: source.key } : { from: to, to: from, key: target!.key };
    actions.move(state.moving.from, state.moving.to);
  };
  const slots = view.carried.map((carried, index) => {
    const pending = state.pending[index];
    const item: EquipmentToolView | null = pending === null ? carried : { ...carriedToolView('product:' + pending), key: pending };
    let suppressClick = false;
    const select = item ? () => {
      if (suppressClick) { suppressClick = false; return; }
      if (carryBusy(state)) return;
      if (!shop) actions.unequip(index);
      else if (pending !== null) {
        state.pending[index] = null;
        state.status = '';
        actions.redraw();
      }
    } : undefined;
    const slot = stockSlot(ctx, item, false, select);
    slot.dataset.carryIndex = String(index);
    if (item) {
      slot.dataset.carryKey = item.key;
      slot.setAttribute('aria-label', pending !== null ? '取消待购 ' + item.name : shop ? item.name : '卸回背包 ' + item.name);
    }
    if (pending !== null) {
      slot.dataset.pendingProduct = pending;
      slot.append(node(ctx, 'span', 'equipment-pending-badge', '待购'));
    }
    if (!item) return slot;
    slot.addEventListener('pointerdown', start => {
      if (start.button !== 0 || !start.isPrimary) return;
      suppressClick = false;
      const { pointerId, clientX, clientY } = start;
      let dragging = false;
      const clearDragState = () => {
        slot.removeEventListener('pointermove', track);
        slot.removeEventListener('pointerup', end);
        slot.removeEventListener('pointercancel', end);
        slot.removeEventListener('lostpointercapture', end);
        ctx.doc.defaultView?.removeEventListener('blur', cancelCapture);
        delete slot.dataset.dragging;
        for (const candidate of slots) delete candidate.dataset.dropTarget;
        if (slot.hasPointerCapture?.(pointerId)) {
          try { slot.releasePointerCapture(pointerId); } catch {}
        }
      };
      const cancelCapture = () => {
        clearDragState();
      };
      try { slot.setPointerCapture?.(pointerId); } catch {}
      const track = (event: PointerEvent) => {
        if (event.pointerId !== pointerId) return;
        if (!dragging && Math.hypot(event.clientX - clientX, event.clientY - clientY) < EQUIPMENT_DRAG_THRESHOLD) return;
        dragging = true;
        slot.dataset.dragging = 'true';
        const hovered = slots.findIndex(candidate => {
          const { left, top, right, bottom } = candidate.getBoundingClientRect();
          return event.clientX >= left && event.clientX < right && event.clientY >= top && event.clientY < bottom;
        });
        for (let i = 0; i < slots.length; i++) {
          if (i !== index && i === hovered) slots[i].dataset.dropTarget = 'true';
          else delete slots[i].dataset.dropTarget;
        }
      };
      const end = (event: PointerEvent) => {
        if (event.pointerId !== pointerId) return;
        clearDragState();
        if (event.type !== 'pointerup' || !dragging) return;
        suppressClick = true;
        const target = slots.findIndex(candidate => {
          const { left, top, right, bottom } = candidate.getBoundingClientRect();
          return event.clientX >= left && event.clientX < right && event.clientY >= top && event.clientY < bottom;
        });
        if (target >= 0 && target !== index) move(index, target);
      };
      slot.addEventListener('pointermove', track);
      slot.addEventListener('pointerup', end);
      slot.addEventListener('pointercancel', end);
      slot.addEventListener('lostpointercapture', end);
      ctx.doc.defaultView?.addEventListener('blur', cancelCapture);
    });
    return slot;
  });
  grid.append(...slots);
  const count = slots.filter(slot => slot.dataset.carryKey !== undefined).length;
  const status = node(ctx, 'div', 'equipment-selection', state.status);
  status.setAttribute('role', 'status');
  right.body.append(node(ctx, 'h2', 'equipment-section-title', '出击携带'),
    node(ctx, 'span', 'equipment-carried-count', `${count} / ${view.carryMax}`), grid, status);
  return right.root;
}

function productButton(ctx: Ctx, product: Product, view: EquipmentBayView, state: EquipmentPageState, actions: EquipmentPageActions) {
  const isGoggles = product.id === 'goggles';
  const selected = isGoggles ? state.gogglesPending : state.pending.includes(product.id);
  const btn = button(ctx, 'equipment-product', product.name, () => {
    if (carryBusy(state)) return;
    if (product.id === 'goggles') {
      state.gogglesPending = !state.gogglesPending;
      actions.redraw();
      return;
    }
    const slot = view.carried.findIndex((item, i) => item === null && state.pending[i] === null);
    if (slot === -1) state.status = '出击携带已满';
    else if (product.id === 'repair' && view.kitStock + state.pending.filter(id => id === 'repair').length >= REPAIR_KIT_MAX) {
      state.status = '便携修复器库存已满';
    } else {
      state.pending[slot] = product.id;
      state.status = '';
    }
    actions.redraw();
  });
  btn.dataset.productId = product.id;
  if (product.id === 'goggles') btn.disabled = view.nightVision !== null || view.money < product.price;
  const highlighted = product.id === 'goggles' ? !!state.gogglesPending : selected;
  btn.setAttribute('aria-pressed', String(highlighted));
  const tile = popSquareSlot(ctx, { theme: 'light', selected: highlighted, iconSrc: itemIcon(product) });
  const price = node(ctx, 'span', 'equipment-product-price');
  price.append(creditAmount(ctx, money(product.price), 'dark'));
  btn.append(tile, node(ctx, 'span', 'equipment-product-name', product.name), price);
  return btn;
}
function shopPanels(ctx: Ctx, view: EquipmentBayView, state: EquipmentPageState, actions: EquipmentPageActions) {
  const left = panel(ctx, 'equipment-left equipment-shop', '购买');
  for (const category of ['weapon', 'item'] as const) {
    const label = category === 'weapon' ? '武器' : '道具';
    const grid = node(ctx, 'div', 'equipment-products equipment-products--' + category);
    grid.setAttribute('aria-label', label);
    grid.append(...SHOP_PRODUCTS.filter(item => item.category === category).map(item => productButton(ctx, item, view, state, actions)));
    left.body.append(node(ctx, 'h2', 'equipment-section-title equipment-shop-title--' + category, label), grid);
  }
  const total = state.pending.reduce((sum, id) => id === null ? sum : sum + shopProducts.get(id)!.price,
    state.gogglesPending ? shopProducts.get('goggles')!.price : 0);
  const operations = node(ctx, 'footer', 'equipment-actions');
  const repairAll = amountButton(ctx, '一键修复', view.carriedRepairCost, 'equipment-shop-repair-all', () => {
    actions.repairCarried?.();
  });
  repairAll.disabled = view.carriedRepairCost === 0 || (view.carriedRepairMinUnit > 0 && view.money < view.carriedRepairMinUnit);
  if (view.carriedRepairCost > 0 && repairAll.disabled) repairAll.title = '信用点不足';
  const buy = amountButton(ctx, '购买', total, 'equipment-buy', () => {
    if (carryBusy(state)) return;
    state.purchase = [...state.pending];
    actions.buy(state.purchase, state.gogglesPending);
  });
  buy.disabled = total === 0 || total > view.money;
  if (total > view.money) buy.title = '信用点不足';
  operations.append(repairAll, buy);
  return [left.root, carryPanel(ctx, view, state, actions), operations];
}

function bagPanels(ctx: Ctx, view: EquipmentBayView, state: EquipmentPageState, actions: EquipmentPageActions) {
  const left = panel(ctx, 'equipment-left equipment-bag', '背包');
  const categories = node(ctx, 'div', 'equipment-bag-tabs');
  for (const category of Object.keys(CATEGORIES) as BagCategory[]) {
    const selected = state.bagCategory === category;
    const tab = popButton(ctx, { label: CATEGORIES[category], variant: selected ? 'selected' : 'default', tier: 'xs' });
    tab.setAttribute('aria-pressed', String(selected));
    tab.dataset.bagCategory = category;
    tab.addEventListener('click', () => {
      if (state.bagCategory === category) return;
      state.bagCategory = category;
      state.bagScroll = 0;
      (ctx as Ctx & { playSfx?: (id: SoundId) => void }).playSfx?.('book-flip-2');
      actions.redraw();
    });
    categories.append(tab);
  }
  const stock = view.stock.filter(item => state.bagCategory === 'all' ||
    (state.bagCategory === 'loot' ? item.category === 'loot' : item.category !== 'loot'));
  const grid = node(ctx, 'div', 'equipment-bag-grid');
  grid.setAttribute('aria-label', '背包物品');
  for (const item of stock) {
    const selected = state.selectedLoot.includes(item.key);
    const slot = stockSlot(ctx, item, selected, () => {
      state.bagScroll = grid.scrollTop;
      if (item.category === 'loot') {
        state.selectedLoot = selected ? state.selectedLoot.filter(key => key !== item.key) : [...state.selectedLoot, item.key];
        actions.redraw();
      } else if (carryBusy(state)) {
        return;
      } else if (view.carried.includes(null)) {
        state.status = '';
        actions.equip(item.key);
      } else {
        state.status = '出击携带已满';
        actions.redraw();
      }
    });
    slot.dataset.stockKey = item.key;
    grid.append(slot);
  }
  for (let i = stock.length; i < EQUIPMENT_BAG_MIN_SLOTS; ++i) grid.append(stockSlot(ctx, null, false));
  grid.addEventListener('scroll', () => { state.bagScroll = grid.scrollTop; });
  if (state.bagScroll) queueMicrotask(() => { grid.scrollTop = state.bagScroll; });
  left.body.append(categories, grid, amountButton(ctx, '一键整理', null, 'equipment-sort', actions.sort));

  const loot = view.stock.filter(item => item.category === 'loot').filter(item => state.selectedLoot.includes(item.key));
  const total = loot.reduce((sum, item) => sum + item.price, 0);
  const operations = node(ctx, 'footer', 'equipment-actions');
  const sell = amountButton(ctx, '出售选中', total, 'equipment-sell', () => {
    state.selectedLoot = [];
    actions.sell(loot.map(item => item.key));
  });
  sell.disabled = loot.length === 0;
  if (view.portableRepairCost) {
    const repair = amountButton(ctx, '补充便携修复器', view.portableRepairCost, 'equipment-repair-one', () => actions.repair('portable'));
    repair.disabled = view.money < REPAIR_USE_PRICE;
    operations.append(repair);
  }
  if (view.gogglesRepairCost) {
    const repair = amountButton(ctx, '修复夜视仪', view.gogglesRepairCost, 'equipment-repair-one', () => actions.repair('goggles'));
    repair.disabled = view.money < GOGGLES_REPAIR_PER_MINUTE / 60;
    operations.append(repair);
  }
  operations.append(sell);
  return [left.root, carryPanel(ctx, view, state, actions), operations];
}

export function renderEquipmentPage(ctx: Ctx, view: EquipmentBayView, state: EquipmentPageState, actions: EquipmentPageActions): HTMLElement {
  const page = node(ctx, 'main', 'equipment-page');
  page.setAttribute('aria-label', '整顿装备');
  page.dataset.tab = state.tab;
  const content = state.tab === 'gear' ? gearPanels : state.tab === 'shop' ? shopPanels : bagPanels;
  page.append(header(ctx, view, actions), nav(ctx, state, actions), ...content(ctx, view, state, actions));
  return page;
}
