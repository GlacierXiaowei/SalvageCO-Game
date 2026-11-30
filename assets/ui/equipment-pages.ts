import type { ItemId } from '../../src/data/config.ts';
import { money } from '../../src/data/zh.ts';
import { quoteEquipmentSale, REPAIR_KIT_MAX, REPAIR_POINT_PRICE, SHOP_PRODUCTS, type EquipmentBayView, type EquipmentGearView, type EquipmentId,
  type EquipmentSaleFilter, type EquipmentStockView, type RepairableEquipmentId } from '../../src/logic/equipment-bay.ts';
import { popBackButton, popButton, popCashCapsule, popSidebarTab, popSquareSlot, type UiFactoryContext } from './components.ts';
import { ITEM_ICONS, TOOL_ICONS, UI_ICONS } from './registry.ts';
import { COLORS, CONTRACT_ART, EQUIPMENT_COLORS, OFFSETS } from './tokens.ts';

type Tab = 'gear' | 'shop' | 'bag';
type BagCategory = 'all' | 'tools' | 'loot';
export interface EquipmentPageState {
  tab: Tab;
  gearId: EquipmentId;
  productIds: string[];
  stockKey: string | null;
  bagCategory: BagCategory;
  saleFilter: EquipmentSaleFilter;
  bagScroll: number;
}
export function createEquipmentPageState(): EquipmentPageState {
  return { tab: 'gear', gearId: 'suit', productIds: [], stockKey: null,
    bagCategory: 'all', saleFilter: { category: 'all', quality: 'all' }, bagScroll: 0 };
}
export interface EquipmentPageActions {
  back(): void;
  redraw(): void;
  upgrade(id: EquipmentId): void;
  repair(id?: RepairableEquipmentId): void;
  autoRepair(enabled: boolean): void;
  buy(ids: string[]): void;
  carry(key: string, carried: boolean): void;
  sell(key: string): void;
  sort(): void;
  openFilter(): void;
  openSale(): void;
}

const GEAR = {
  suit: ['潜水服', TOOL_ICONS.divingSuit], helmet: ['头盔照明', TOOL_ICONS.helmetLight],
  backpack: ['打捞背包', TOOL_ICONS.salvageBag], oxygen: ['氧气罐', TOOL_ICONS.oxygenTank],
} as const;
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
  return item.category === 'loot' ? ITEM_ICONS[item.id as ItemId] : TOOL_ICONS[item.icon as keyof typeof TOOL_ICONS];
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
  if (amount !== null) btn.querySelector('.pop-btn-content')!.append(node(ctx, 'span', 'equipment-amount-value', '¥ ' + money(amount)));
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
    node(ctx, 'span', 'contracts-code', 'EQUIPMENT'), popCashCapsule(ctx, money(view.money), 'contracts-cash'));
  return bar;
}
function nav(ctx: Ctx, state: EquipmentPageState, actions: EquipmentPageActions) {
  const root = node(ctx, 'nav', 'equipment-nav');
  root.setAttribute('aria-label', '整顿装备');
  for (const tab of Object.keys(TABS) as Tab[]) {
    const btn = popSidebarTab(ctx, { label: TABS[tab], selected: tab === state.tab, dataset: { equipmentTab: tab } });
    btn.addEventListener('click', () => { if (state.tab !== tab) { state.tab = tab; actions.redraw(); } });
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
  const fill = node(ctx, 'span', 'equipment-durability-fill');
  fill.style.width = String(gear.durability! / gear.durabilityMax! * 100) + '%';
  bar.append(fill);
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
  if (gear.id === 'backpack') caption = `8 格 · 负重上限 ${gear.current.value} kg`;
  if (gear.id === 'oxygen') caption += ` · ${gear.current.value / 60} 分钟`;
  face.append(box, node(ctx, 'span', 'equipment-gear-name', name), node(ctx, 'span', 'equipment-gear-level', 'Lv.' + gear.level),
    node(ctx, 'span', 'equipment-gear-caption', caption), image(ctx, UI_ICONS.chevronRight, 'equipment-gear-arrow'));
  if (gear.durabilityMax !== null) face.append(durability(ctx, gear));
  return btn;
}
function effectText(gear: EquipmentGearView, next: boolean) {
  const level = next ? gear.next! : gear.current;
  const atMax = gear.level + Number(next) === gear.maxLevel;
  const plus = (value: number, was: number, unit = 1) => next ? ` (+${(value - was) / unit})` : '';
  if (gear.id === 'suit') return atMax ? '局内血量上限  ' + level.value + '\n永久免修' :
    `局内血量上限  ${level.value}${plus(level.value, gear.current.value)}\n0 耐久保底血量  ${level.floor}${plus(level.floor, gear.current.floor)}`;
  if (gear.id === 'backpack') return `8 格  负重上限 ${level.value} kg${plus(level.value, gear.current.value)}` +
    (atMax ? '\n解锁 1 格备用安全箱' : '');
  if (gear.id === 'helmet' && atMax) return '持续照明  无限\n整局常亮  永久免修';
  const label = gear.id === 'helmet' ? '持续照明' : '供氧时长';
  return `${label}  ${level.value / 60} 分钟${plus(level.value, gear.current.value, 60)}\n0 耐久保底  ${level.floor / 60} 分钟${plus(level.floor, gear.current.floor, 60)}`;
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
  if (view.repairCost > 0 && repairAll.disabled) repairAll.title = '现金不足';
  const toggle = button(ctx, 'equipment-auto-repair', '每次下潜前自动修复', () => actions.autoRepair(!view.autoRepair));
  toggle.setAttribute('role', 'switch');
  toggle.setAttribute('aria-checked', String(view.autoRepair));
  const track = node(ctx, 'span', 'equipment-toggle-track');
  track.append(node(ctx, 'span', 'equipment-toggle-thumb'));
  ctx.drawPlate(toggle, 'xs', { fill: EQUIPMENT_COLORS.effect }).append(node(ctx, 'span', 'equipment-toggle-label', '每次下潜前自动修复'), track);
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
  if (gear.durabilityMax !== null) right.body.append(node(ctx, 'span', 'equipment-detail-durability', `当前耐久  ${gear.durability} / ${gear.durabilityMax}`), durability(ctx, gear));
  const operations = node(ctx, 'footer', 'equipment-actions');
  const id = gear.id;
  if (id !== 'backpack') {
    const repair = amountButton(ctx, '修复', gear.repairCost, 'equipment-repair-one', () => actions.repair(id));
    repair.disabled = gear.repairCost === 0 || view.money < REPAIR_POINT_PRICE;
    if (gear.repairCost > 0 && repair.disabled) repair.title = '现金不足';
    operations.append(repair);
  }
  const upgrade = amountButton(ctx, gear.next ? '升级' : '已满级', gear.next?.cost ?? null, 'equipment-upgrade', () => actions.upgrade(id));
  upgrade.disabled = !gear.next || view.money < gear.next.cost;
  if (gear.next && view.money < gear.next.cost) upgrade.title = '现金不足';
  operations.append(upgrade);
  return [left.root, right.root, operations];
}

function stockSlot(ctx: Ctx, item: EquipmentStockView | undefined, selected: boolean, onSelect?: () => void) {
  const slot = popSquareSlot(ctx, { theme: 'light', selected, iconSrc: item && item.category !== 'loot' ? itemIcon(item) : undefined,
    countText: item && item.count > 1 ? String(item.count) : undefined, label: item?.name,
    action: onSelect ? 'equipment-stock' : undefined });
  slot.classList.add('equipment-slot');
  if (item) {
    slot.title = item.name;
    slot.dataset.quality = item.quality ?? 'tool';
    slot.dataset.carried = String(item.carried);
    if (item.category === 'loot') {
      const glyph = node(ctx, 'span', 'equipment-loot-glyph');
      glyph.style.maskImage = `url("${ctx.resolveUrl(itemIcon(item))}")`;
      slot.append(glyph);
      if (selected) slot.append(image(ctx, UI_ICONS.checkStroke, 'equipment-sale-check'));
    }
    if (onSelect) {
      slot.dataset.stockKey = item.key;
      slot.setAttribute('aria-pressed', String(selected));
      slot.addEventListener('click', onSelect);
    }
  } else {
    slot.classList.add('equipment-slot-empty');
    slot.setAttribute('aria-hidden', 'true');
  }
  return slot;
}
function carryPanel(ctx: Ctx, view: EquipmentBayView, selection?: HTMLElement) {
  const right = panel(ctx, 'equipment-right equipment-carried', '出击携带');
  const slots = node(ctx, 'div', 'equipment-carried-slots');
  for (let i = 0; i < view.carryMax; i++) slots.append(stockSlot(ctx, view.carried[i], false));
  right.body.append(node(ctx, 'h2', 'equipment-section-title', '出击携带'),
    node(ctx, 'span', 'equipment-carried-count', `${view.carried.length} / ${view.carryMax}`), slots);
  if (selection) right.body.append(selection);
  return right.root;
}
function productButton(ctx: Ctx, product: Product, state: EquipmentPageState, actions: EquipmentPageActions) {
  const selected = state.productIds.includes(product.id);
  const btn = button(ctx, 'equipment-product', product.name, () => {
    state.productIds = selected ? state.productIds.filter(id => id !== product.id) : [...state.productIds, product.id];
    actions.redraw();
  });
  btn.dataset.productId = product.id;
  btn.setAttribute('aria-pressed', String(selected));
  const tile = popSquareSlot(ctx, { theme: 'light', selected, iconSrc: itemIcon(product) });
  btn.append(tile, node(ctx, 'span', 'equipment-product-name', product.name),
    node(ctx, 'span', 'equipment-product-price', '¥ ' + money(product.price)));
  return btn;
}
function shopPanels(ctx: Ctx, view: EquipmentBayView, state: EquipmentPageState, actions: EquipmentPageActions) {
  const left = panel(ctx, 'equipment-left equipment-shop', '购买');
  for (const category of ['weapon', 'item'] as const) {
    const label = category === 'weapon' ? '武器' : '道具';
    const grid = node(ctx, 'div', 'equipment-products equipment-products--' + category);
    grid.setAttribute('aria-label', label);
    grid.append(...SHOP_PRODUCTS.filter(item => item.category === category).map(item => productButton(ctx, item, state, actions)));
    left.body.append(node(ctx, 'h2', 'equipment-section-title equipment-shop-title--' + category, label), grid);
  }
  const picked = SHOP_PRODUCTS.find(item => item.id === state.productIds.at(-1));
  const total = SHOP_PRODUCTS.reduce((sum, item) => state.productIds.includes(item.id) ? sum + item.price : sum, 0);
  const summary = node(ctx, 'div', 'equipment-selection');
  if (picked) summary.append(node(ctx, 'span', 'equipment-selected-name', picked.name),
    node(ctx, 'span', 'equipment-product-price', '¥ ' + money(picked.price)));
  const operations = node(ctx, 'footer', 'equipment-actions');
  const buy = amountButton(ctx, '购买', total, 'equipment-buy', () => actions.buy([...state.productIds]));
  const kitStock = view.stock.find(item => item.id === 'repair');
  const kitFull = state.productIds.includes('repair') && kitStock?.count === REPAIR_KIT_MAX;
  buy.disabled = !picked || total > view.money || kitFull;
  if (kitFull) buy.title = '便携修复器库存已满';
  else if (total > view.money) buy.title = '现金不足';
  operations.append(buy);
  return [left.root, carryPanel(ctx, view, summary), operations];
}
function bagSelection(ctx: Ctx, picked: EquipmentStockView, view: EquipmentBayView, actions: EquipmentPageActions) {
  const summary = node(ctx, 'div', 'equipment-selection');
  summary.append(node(ctx, 'span', 'equipment-selected-name', picked.name));
  if (picked.fixed) summary.append(node(ctx, 'span', 'equipment-stock-status', '固有装备  不可出售'));
  else if (picked.category !== 'loot') {
    const control = popButton(ctx, { label: picked.carried ? '卸下' : '携带', tier: 'xs', className: 'equipment-carry',
      disabled: !picked.carried && view.carried.length >= view.carryMax });
    if (control.disabled) control.title = '出击携带已满';
    control.addEventListener('click', () => actions.carry(picked.key, !picked.carried));
    summary.append(control);
  }
  return summary;
}
function bagPanels(ctx: Ctx, view: EquipmentBayView, state: EquipmentPageState, actions: EquipmentPageActions) {
  const left = panel(ctx, 'equipment-left equipment-bag', '背包');
  const categories = node(ctx, 'div', 'equipment-bag-tabs');
  for (const category of Object.keys(CATEGORIES) as BagCategory[]) {
    const selected = state.bagCategory === category;
    const tab = popButton(ctx, { label: CATEGORIES[category], variant: selected ? 'selected' : 'default', tier: 'xs' });
    tab.setAttribute('aria-pressed', String(selected));
    tab.dataset.bagCategory = category;
    tab.addEventListener('click', () => { state.bagCategory = category; state.bagScroll = 0; actions.redraw(); });
    categories.append(tab);
  }
  const stock = view.stock.filter(item => state.bagCategory === 'all' ||
    (state.bagCategory === 'loot' ? item.category === 'loot' : item.category !== 'loot'));
  const picked = stock.find(item => item.key === state.stockKey) ?? stock[0];
  const grid = node(ctx, 'div', 'equipment-bag-grid');
  grid.setAttribute('aria-label', '背包物品');
  for (const item of stock) {
    grid.append(stockSlot(ctx, item, item === picked, () => {
      state.stockKey = item.key; state.bagScroll = grid.scrollTop; actions.redraw();
    }));
  }
  for (let i = stock.length; i < 24; ++i) grid.append(stockSlot(ctx, undefined, false));
  grid.addEventListener('scroll', () => { state.bagScroll = grid.scrollTop; });
  if (state.bagScroll) queueMicrotask(() => { grid.scrollTop = state.bagScroll; });
  const sort = amountButton(ctx, '一键整理', null, 'equipment-sort', actions.sort);
  const sale = amountButton(ctx, '一键出售', null, 'equipment-sale', actions.openSale);
  sale.disabled = quoteEquipmentSale(view.stock, state.saleFilter).count === 0;
  if (sale.disabled) sale.title = '没有符合筛选的可售物品';
  const filter = popButton(ctx, { label: '', ariaLabel: '出售筛选', tier: 'flat', iconSrc: UI_ICONS.filter,
    className: 'pop-icon-only-btn pop-filter-btn equipment-filter' });
  filter.querySelector('.pop-btn-face')!.prepend(node(ctx, 'span', 'pop-filter-corner'));
  filter.addEventListener('click', actions.openFilter);
  left.body.append(categories, grid, sort, sale, filter);

  const operations = node(ctx, 'footer', 'equipment-actions');
  const sell = amountButton(ctx, '出售选中', picked?.price ?? null, 'equipment-sell', () => { if (picked) actions.sell(picked.key); });
  sell.disabled = !picked || picked.price === null || picked.fixed;
  if (picked && sell.disabled) sell.title = picked.fixed ? '固有装备不可出售' : '该物品不可出售';
  operations.append(sell);
  return [left.root, carryPanel(ctx, view, picked && bagSelection(ctx, picked, view, actions)), operations];
}

export function renderEquipmentPage(ctx: Ctx, view: EquipmentBayView, state: EquipmentPageState, actions: EquipmentPageActions): HTMLElement {
  const page = node(ctx, 'main', 'equipment-page');
  page.setAttribute('aria-label', '整顿装备');
  page.dataset.tab = state.tab;
  const content = state.tab === 'gear' ? gearPanels : state.tab === 'shop' ? shopPanels : bagPanels;
  page.append(header(ctx, view, actions), nav(ctx, state, actions), ...content(ctx, view, state, actions));
  return page;
}
