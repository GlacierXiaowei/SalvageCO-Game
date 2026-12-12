import { ITEMS, type ItemId } from '../../src/data/config.ts';
import { ZH } from '../../src/data/zh.ts';

import type { ContractOffer } from '../../src/logic/contract-board.ts';
import type { EquipmentId } from '../../src/logic/equipment-bay.ts';
import type { publicCompany } from '../../src/logic/projection.ts';
import {
  creditAmount, popBackButton, popButton, popCashCapsule, popKeycap, popPagerButton, popPanel, popPotentialEntry,
  popSquareSlot, vectorPath, type UiFactoryContext,
} from './components.ts';
import { ITEM_ICONS, toolIcon, TOOL_ICONS, UI_ICONS } from './registry.ts';
import { iconImg } from './pop-plate.ts';
import {
  CHAMFERS, COLORS, CONTRACT_ART, CONTRACT_LAYOUT, POTENTIAL_LAYOUT, STAGE, STROKES, TREASURE_LAYOUT, chamferPolygonPath,
} from './tokens.ts';

type CompanyProjection = ReturnType<typeof publicCompany>;

const OUTPUT_QUALITY_LABELS = {
  white: '普通', blue: '精良', purple: '稀有', gold: '贵重', red: '极品',
} as const;

const EQUIPMENT = {
  suit: { label: '潜水服', icon: TOOL_ICONS.divingSuit },
  helmet: { label: '头盔照明', icon: TOOL_ICONS.helmetLight },
  oxygen: { label: '氧气罐', icon: TOOL_ICONS.oxygenTank },
  backpack: { label: '打捞背包', icon: TOOL_ICONS.salvageBag },
} as const satisfies Record<EquipmentId, { label: string; icon: string }>;

function node<K extends keyof HTMLElementTagNameMap>(
  ctx: UiFactoryContext, tag: K, className: string, text?: string,
): HTMLElementTagNameMap[K] {
  const element = ctx.doc.createElement(tag);
  element.className = className;
  if (text !== undefined) element.textContent = text;
  return element;
}

function image(ctx: UiFactoryContext, src: string, className: string): HTMLImageElement {
  const img = node(ctx, 'img', className);
  img.src = ctx.resolveUrl(src);
  img.alt = '';
  img.draggable = false;
  return img;
}

function control(ctx: UiFactoryContext, className: string, action: string, label: string): HTMLButtonElement {
  const button = node(ctx, 'button', `contract-control ${className}`);
  button.type = 'button';
  button.dataset.uiAction = action;
  button.setAttribute('aria-label', label);
  return button;
}

function money(amount: number): string {
  return amount.toLocaleString('en-US');
}

function outputLine(ctx: UiFactoryContext, items: readonly ItemId[], label: string): HTMLElement {
  const root = node(ctx, 'span', 'contract-output');
  const row = node(ctx, 'span', 'contract-output-row');
  for (const id of items) {
    const { quality } = ITEMS[id];
    const qualityLabel = OUTPUT_QUALITY_LABELS[quality];
    const slot = node(ctx, 'span', 'contract-output-slot');
    slot.dataset.quality = quality;
    slot.setAttribute('role', 'img');
    slot.setAttribute('aria-label', qualityLabel);
    slot.title = qualityLabel;
    slot.append(iconImg(ctx, ITEM_ICONS[id], 'contract-output-icon'));
    row.append(slot);
  }
  root.append(node(ctx, 'span', 'contract-output-label', label), row);
  return root;
}

function earnings(ctx: UiFactoryContext, offer: ContractOffer): HTMLElement {
  const root = node(ctx, 'span', 'contract-earnings');
  const maximum = offer.estMax === null ? '+' : ` - ${money(offer.estMax)}`;
  const value = node(ctx, 'span', 'contract-earnings-value');
  value.append(creditAmount(ctx, money(offer.estMin) + maximum, 'dark'));
  root.append(
    node(ctx, 'span', 'contract-earnings-label', '预估收益'),
    value,
  );
  return root;
}

function offerHeading(ctx: UiFactoryContext, offer: ContractOffer): HTMLElement[] {
  const stamp = node(ctx, 'span', 'contract-stamp', offer.tier);
  stamp.dataset.tier = offer.tier;
  return [
    node(ctx, 'span', 'contract-title', offer.title),
    node(ctx, 'span', 'contract-location', offer.location),
    stamp,
  ];
}

function renderCard(ctx: UiFactoryContext, offer: ContractOffer, cash: number): HTMLButtonElement {
  const button = node(ctx, 'button', 'contract-control contract-card');
  button.type = 'button';
  button.setAttribute('aria-label', offer.title);
  button.dataset.offerId = offer.id;
  // An unaffordable contract stays selectable so the sign button can explain why.
  button.dataset.affordable = String(cash >= offer.fee);
  const face = ctx.drawPlate(button, 'l', {
    shadow: COLORS.accentCyan,
    outline: (width, height) => chamferPolygonPath(width, height, CHAMFERS.contractTopRight, CHAMFERS.contractBottomLeft),
  });
  const fee = node(ctx, 'span', 'contract-fee');
  const feeValue = node(ctx, 'span', 'contract-fee-value');
  if (offer.fee === 0) feeValue.textContent = 'FREE';
  else feeValue.append(creditAmount(ctx, money(offer.fee), 'dark'));
  fee.append(
    feeValue,
    node(ctx, 'span', 'contract-fee-label', '入场费'),
  );
  face.append(
    ...offerHeading(ctx, offer),
    node(ctx, 'span', 'contract-client', `签约公司：${offer.client}`),
    node(ctx, 'span', 'contract-briefing', offer.briefing),
    outputLine(ctx, offer.outputs, '预计产出物品'),
    earnings(ctx, offer),
    fee,
  );
  return button;
}

function boardHeader(ctx: UiFactoryContext, cash: number, refreshTickets: number): HTMLElement {
  const header = node(ctx, 'header', 'contracts-header');
  const ticket = node(ctx, 'div', 'contracts-tickets');
  ctx.draw(ticket, (width, height) => ({
    markup: vectorPath(chamferPolygonPath(width, height, CONTRACT_ART.ticketCut), COLORS.capsuleDark),
  }));
  ticket.append(
    image(ctx, UI_ICONS.refreshTicketBadge, 'contracts-ticket-icon'),
    node(ctx, 'span', 'contracts-ticket-label', '刷新券'),
    node(ctx, 'span', 'contracts-ticket-count', `× ${refreshTickets}`),
  );
  const back = popBackButton(ctx, { action: 'contract-back' });
  back.classList.add('contract-back');
  back.setAttribute('aria-label', '返回大厅');
  header.append(
    back,
    node(ctx, 'h1', 'contracts-heading', '签署合同'),
    popCashCapsule(ctx, money(cash), 'contracts-cash'),
    ticket,
  );
  return header;
}

function halftoneDots(
  x: number, y: number,
  layout: typeof CONTRACT_ART.summaryDots | typeof CONTRACT_ART.departDots,
  color: string,
): string {
  const radius = layout.diameter / 2;
  return layout.counts.map((count, row) => (
    Array.from({ length: count }, (_, column) =>
      `<circle cx="${x + radius + column * layout.gapX + (row % 2) * layout.stagger}" cy="${y + radius + row * layout.gapY}" r="${radius}" fill="${color}"/>`,
    ).join('')
  )).join('');
}

function primaryAction(ctx: UiFactoryContext, kind: 'sign' | 'depart'): HTMLButtonElement {
  const departing = kind === 'depart';
  const label = departing ? '出发' : '签署合同';
  const button = control(ctx, departing ? 'prep-depart' : 'contracts-sign',
    departing ? 'contract-depart' : 'contract-select', label);
  button.setAttribute('aria-keyshortcuts', 'Space');
  const face = ctx.drawPlate(button, 'l', {
    fill: COLORS.ink,
    shadow: COLORS.hazardYellow,
    outline: (width, height) => chamferPolygonPath(width, height, CHAMFERS.contractTopRight, CHAMFERS.contractBottomLeft),
    decorate(width, height) {
      const { wedgeTop, wedgeBottom, wedgeInset, departDots } = CONTRACT_ART;
      const cut = CHAMFERS.contractTopRight;
      const wedge = vectorPath(
        `M${width - wedgeTop} ${wedgeInset} H${width - cut} L${width - wedgeInset} ${cut} V${height - wedgeInset} H${width - wedgeBottom} Z`,
        COLORS.hazardYellow, COLORS.ink, STROKES.control,
      );
      return departing ? halftoneDots(departDots.left, departDots.top, departDots, COLORS.halftoneWhite) + wedge : wedge;
    },
  });
  const arrows = node(ctx, 'span', 'contract-action-arrows');
  ctx.draw(arrows, () => ({ markup: CONTRACT_ART.doubleArrow.map(path => vectorPath(path, COLORS.ink)).join('') }));
  if (departing) {
    for (const ring of ['a', 'b'] as const) {
      const pulse = node(ctx, 'span', `prep-depart-pulse prep-depart-pulse--${ring}`);
      pulse.setAttribute('aria-hidden', 'true');
      ctx.draw(pulse, () => ({
        stroke: STROKES.controlSm,
        markup: vectorPath(CONTRACT_ART.departPulse, 'none', CONTRACT_ART.departPulseColor, STROKES.controlSm),
      }));
      button.append(pulse);
    }
    const sheen = node(ctx, 'span', 'prep-depart-sheen');
    ctx.draw(sheen, (_w, _h, style) => ({
      markup: vectorPath(CONTRACT_ART.departSheen, style.getPropertyValue('--fx-color-prep-sheen').trim()),
    }));
    face.append(sheen, image(ctx, UI_ICONS.helmContract, 'prep-depart-helm'),
      node(ctx, 'span', 'prep-depart-subtitle', '准备下潜'));
  }
  face.append(node(ctx, 'span', 'contract-action-label', label), arrows, popKeycap(ctx, 'SPACE'));
  return button;
}

function refreshButton(ctx: UiFactoryContext): HTMLButtonElement {
  return popButton(ctx, {
    label: '刷新',
    tier: 'm',
    variant: 'default',
    action: 'contract-refresh',
    iconSrc: UI_ICONS.refresh,
    className: 'contracts-refresh',
  });
}

function attachCarousel(
  viewport: HTMLElement, track: HTMLElement, cards: readonly HTMLButtonElement[], offers: readonly ContractOffer[],
  cash: number, sign: HTMLButtonElement, previous: HTMLButtonElement, next: HTMLButtonElement,
  initialOfferId?: string | null, onSelectOffer?: (offerId: string) => void,
): void {
  const step = CONTRACT_LAYOUT['board-card-step'];
  const last = cards.length - 1;
  let current = -1;
  let position = 0;
  let drag: { pointer: number; x: number; left: number; zoom: number; moved: boolean } | null = null;
  let suppressClick = false;

  function update(index: number): void {
    if (index === current) return;
    if (current >= 0) cards[current].removeAttribute('aria-current');
    current = index;
    cards[index].setAttribute('aria-current', 'true');
    sign.dataset.offerId = offers[index].id;
    sign.dataset.affordable = String(cash >= offers[index].fee);
    previous.disabled = index === 0;
    next.disabled = index === last;
    onSelectOffer?.(offers[index].id);
  }
  const nearest = () => Math.round(position / step);
  function move(left: number): void {
    position = Math.round(Math.min(last * step, Math.max(0, left)));
    track.style.setProperty('--fx-contract-rail-shift', `${-position}px`);
    update(nearest());
  }
  const go = (index: number) => move(index * step);

  previous.addEventListener('click', () => go(current - 1));
  next.addEventListener('click', () => go(current + 1));
  for (const [index, card] of cards.entries()) {
    card.addEventListener('click', () => go(index));
    card.addEventListener('focus', () => {
      try {
        if (card.matches(':focus-visible')) go(index);
      } catch {
        // LinkeDOM's css-select does not implement :focus-visible.
      }
    });
  }
  viewport.addEventListener('wheel', event => {
    const delta = event.deltaX || event.deltaY;
    if (!delta) return;
    event.preventDefault();
    go(current + Math.sign(delta));
  }, { passive: false });

  viewport.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    suppressClick = false;
    drag = {
      pointer: event.pointerId, x: event.clientX, left: position,
      zoom: viewport.getBoundingClientRect().width / STAGE.width, moved: false,
    };
  });
  viewport.addEventListener('pointermove', event => {
    if (drag?.pointer !== event.pointerId) return;
    const travel = (drag.x - event.clientX) / drag.zoom;
    if (!drag.moved) {
      if (Math.abs(travel) < CONTRACT_ART.dragThreshold) return;
      drag.moved = true;
      suppressClick = true;
      viewport.setPointerCapture(event.pointerId);
      viewport.classList.add('is-dragging');
    }
    move(drag.left + travel);
  });
  const endDrag = (event: PointerEvent) => {
    if (drag?.pointer !== event.pointerId) return;
    if (drag.moved) {
      viewport.classList.remove('is-dragging');
      go(nearest());
    }
    drag = null;
  };
  viewport.addEventListener('pointerup', endDrag);
  viewport.addEventListener('pointercancel', endDrag);
  viewport.addEventListener('lostpointercapture', endDrag);
  viewport.addEventListener('click', event => {
    if (!suppressClick || !event.detail) return;
    event.stopPropagation();
    event.preventDefault();
    suppressClick = false;
  }, { capture: true });
  const initialIndex = initialOfferId ? Math.max(0, offers.findIndex(offer => offer.id === initialOfferId)) : 0;
  go(initialIndex);
}

/** Pencil C1DDa. The controller retains this DOM when returning from prep. */
export function renderContractBoard(
  ctx: UiFactoryContext, board: readonly ContractOffer[], cash: number, refreshTickets: number,
  initialOfferId?: string | null, onSelectOffer?: (offerId: string) => void,
): HTMLElement {
  const page = node(ctx, 'main', 'contracts-page');
  page.setAttribute('aria-label', '合同公告板');
  const viewport = node(ctx, 'section', 'contracts-carousel');
  viewport.setAttribute('aria-label', '合同列表');
  const track = node(ctx, 'div', 'contracts-track');
  const cards = board.map(offer => renderCard(ctx, offer, cash));
  for (const card of cards) {
    const cell = node(ctx, 'div', 'contracts-cell');
    cell.append(card);
    track.append(cell);
  }
  viewport.append(track);

  const previous = popPagerButton(ctx, 'prev');
  previous.classList.add('contracts-pager', 'contracts-pager--prev');
  const next = popPagerButton(ctx, 'next');
  next.classList.add('contracts-pager', 'contracts-pager--next');
  const actions = node(ctx, 'footer', 'contracts-actions');
  const sign = primaryAction(ctx, 'sign');
  actions.append(sign, refreshButton(ctx));
  attachCarousel(viewport, track, cards, board, cash, sign, previous, next, initialOfferId, onSelectOffer);
  page.append(
    boardHeader(ctx, cash, refreshTickets),
    popButton(ctx, { label: '合同说明', tier: 'flat', action: 'contract-info', className: 'contract-info' }),
    viewport, previous, next, actions,
  );
  return page;
}

const CONTRACT_INFO_RULES = [
  ['探索范围', 'B、C 级合同仅开放甲板及上层建筑；A 级及以上合同开放沉船的所有区域'],
  ['水下威胁', '高等级合同将出现更危险的生物；随着探险的深入，生物也会不断刷新'],
  ['打捞收益', '高等级合同更容易发现珍贵宝箱\nA 级合同及以上有概率刷新宝藏房，S 级合同及以上有概率刷新保险箱，均需使用撬棍开启'],
  ['入场费用', '合同费用将在出发时一次性扣除且不予退回'],
] as const;

export function renderContractInfo(ctx: UiFactoryContext): HTMLElement {
  const L = TREASURE_LAYOUT;
  const r = L['modal-dot-size'] / 2;
  const { root, body } = popPanel(ctx, {
    title: '合同等级说明',
    className: 'treasure-info-panel potential-modal contract-info-modal',
    closeAction: 'close-modal',
    headerWedge: [L['modal-wedge-top'], L['modal-wedge-bottom']],
    decorate: () => Array.from({ length: 3 }, (_, row) => Array.from({ length: 6 }, (_, col) => {
      const x = L['modal-dot-x'] + r + col * L['modal-dot-step-x'] + (row % 2) * L['modal-dot-stagger'];
      const y = L['modal-dot-y'] + r + row * L['modal-dot-step-y'];
      return '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="' + COLORS.halftoneDark + '"/>';
    }).join('')).join(''),
  });
  root.dataset.modalKind = 'contract-info';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', '合同等级说明');

  const rules = node(ctx, 'dl', 'potential-rules contract-info-rules');
  for (const [label, copy] of CONTRACT_INFO_RULES) {
    const row = node(ctx, 'div', 'potential-rule-row');
    const tag = node(ctx, 'dt', 'potential-modal-tag potential-modal-tag--normal');
    ctx.draw(tag, (w, h) => ({
      markup: vectorPath(chamferPolygonPath(w, h, POTENTIAL_LAYOUT['modal-tag-cut']), COLORS.ink),
    }));
    tag.append(node(ctx, 'span', '', label));
    row.append(tag, node(ctx, 'dd', 'potential-rule-copy', copy));
    rules.append(row);
  }

  body.append(rules, popButton(ctx, {
    label: '确认',
    tier: 'm',
    variant: 'primary',
    shadow: 'yellow',
    action: 'close-modal',
    className: 'pop-modal-confirm-btn treasure-info-confirm',
  }));
  return root;
}

export function createContractGuideTracker(post: (message: Record<string, unknown>) => void) {
  let pending = false;
  return {
    reset() { pending = false; },
    syncState(seen?: boolean) { if (seen) pending = false; },
    onClose(kind: string | undefined, s: { contractGuideSeen?: boolean; tutorialFlow?: { active: boolean }; lobbyPreview?: boolean } | null, preview: boolean) {
      if (kind !== 'contract-info' || !s || s.contractGuideSeen || pending || s.tutorialFlow?.active || s.lobbyPreview || preview) return;
      pending = true;
      post({ action: 'contract-guide-seen' });
    },
    shouldAutoOpen(s: { saveLoaded?: boolean; screen?: string; lobbyPreview?: boolean; gallery?: string | null; roomLab?: boolean; tutorialFlow?: { active: boolean }; contractGuideSeen?: boolean } | null, page: string, blocked: boolean): boolean {
      return !!s && !!s.saveLoaded && s.screen === 'base' && page === 'contracts'
        && !s.lobbyPreview && !s.gallery && !s.roomLab && !blocked
        && !s.tutorialFlow?.active && !s.contractGuideSeen && !pending;
    },
  };
}

function prepSlot(
  ctx: UiFactoryContext, tone: 'gear' | 'carried' | 'reserve',
  iconSrc?: string, label?: string, count?: string,
): HTMLElement {
  const slot = popSquareSlot(ctx, { size: 'hud', theme: 'light', iconSrc, label, countText: count });
  slot.classList.add('prep-slot', `prep-slot--${tone}`);
  if (label) slot.title = label;
  return slot;
}

function prepPanel(
  ctx: UiFactoryContext, slots: HTMLElement, kind: 'gear' | 'tools',
  action: 'prep-open-gear' | 'prep-open-tools', label: string,
): HTMLElement {
  const panel = control(ctx, `prep-panel prep-panel--${kind}`, action, label);
  const face = ctx.drawPlate(panel, 'l', {
    shadow: COLORS.accentCyan,
  });
  face.append(
    node(ctx, 'span', 'prep-panel-title', label),
    image(ctx, UI_ICONS.chevronRight, 'prep-panel-chevron'),
    slots,
  );
  return panel;
}

function prepEquipment(ctx: UiFactoryContext, company: CompanyProjection): HTMLElement {
  const slots = node(ctx, 'span', 'prep-slots');
  for (const gear of company.equipment.gear) {
    const { label, icon } = EQUIPMENT[gear.id];
    const status = gear.durability === null ? gear.current.value + ' kg' : gear.durability + ' / ' + gear.durabilityMax;
    slots.append(prepSlot(ctx, 'gear', icon, label + ' Lv.' + gear.level + ' / ' + status));
  }
  return prepPanel(ctx, slots, 'gear', 'prep-open-gear', '装备');
}

function prepTools(ctx: UiFactoryContext, company: CompanyProjection): HTMLElement {
  const slots = node(ctx, 'span', 'prep-slots');
  const { carried, carryMax } = company.equipment;
  for (let i = 0; i < carryMax; i++) {
    const item = carried[i];
    const tone = i < carryMax / 2 ? 'carried' : 'reserve';
    slots.append(item ? prepSlot(ctx, tone, toolIcon(item), item.name) : prepSlot(ctx, tone));
  }
  return prepPanel(ctx, slots, 'tools', 'prep-open-tools', '武器和道具');
}

function prepSummary(ctx: UiFactoryContext, offer: ContractOffer): HTMLElement {
  const panel = node(ctx, 'section', 'prep-summary');
  panel.setAttribute('aria-label', '当前合同摘要');
  const face = ctx.drawPlate(panel, 'l', {
    shadow: COLORS.accentCyan,
    decorate(width, height) {
      const dots = CONTRACT_ART.summaryDots;
      return halftoneDots(width - dots.right, height - dots.bottom, dots, COLORS.halftoneDark);
    },
  });
  face.append(...offerHeading(ctx, offer), outputLine(ctx, offer.outputs, '预计产出'), earnings(ctx, offer));
  return panel;
}

/** Pencil XsrzJ. BG_PLATES.divePrep is applied by the route controller. */
export function renderDivePrep(ctx: UiFactoryContext, offer: ContractOffer, company: CompanyProjection, surgeEquipped: boolean): HTMLElement {
  const page = node(ctx, 'main', 'prep-page');
  page.setAttribute('aria-label', '出击整备台');
  const back = popBackButton(ctx, { action: 'contract-back' });
  back.classList.add('contract-back');
  back.setAttribute('aria-label', '返回合同公告板');
  const skill = popPotentialEntry(ctx, surgeEquipped ? '突飞猛进' : '未装备潜能', 'prep-open-potential', { equipped: surgeEquipped });
  skill.dataset.feature = '未装备潜能';
  page.append(back, prepEquipment(ctx, company), prepTools(ctx, company), skill, prepSummary(ctx, offer), primaryAction(ctx, 'depart'));
  return page;
}

/** Cockpit transition layers paired with BG_PLATES.cockpitTransition. */
export function renderCockpitPage(ctx: UiFactoryContext): HTMLElement {
  const page = node(ctx, 'div', 'cockpit-page');
  page.setAttribute('aria-hidden', 'true');
  page.append(
    node(ctx, 'div', 'cockpit-vignette'),
    node(ctx, 'div', 'cockpit-veil'),
    node(ctx, 'div', 'cockpit-sweep'),
  );
  return page;
}
