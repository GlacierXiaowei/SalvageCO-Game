
import {
  TREASURE_CASH, TREASURE_DRAW_OPTIONS, TREASURE_PITY_CAPS, TREASURE_TICKET_AMOUNT,
  type TreasureBatch, type TreasureDrawCount, type TreasureRewardResult,
} from '../../src/logic/treasure-gacha.ts';
import { creditAmount, creditCopy, creditStar, popBackButton, popButton, popConfirmModal, popCashCapsule, popPanel, type UiFactoryContext } from './components.ts';
import { el, iconImg, vectorPath } from './pop-plate.ts';
import { TOOL_ICONS, UI_ICONS } from './registry.ts';
import {
  CHAMFERS, COLORS, CONTRACT_ART, STROKES, TREASURE_LAYOUT, TREASURE_MOTION, TREASURE_PIXELS, chamferPolygonPath,
} from './tokens.ts';

const skinIcons = { ...TOOL_ICONS, ...UI_ICONS };
const formatMoney = (amount: number) => amount.toLocaleString('en-US');

function treasureHeader(ctx: UiFactoryContext, money: number, tickets: number): HTMLElement {
  const header = el(ctx, 'header', 'contracts-header treasure-header');
  const back = popBackButton(ctx, { action: 'contract-back' });
  back.classList.add('contract-back');
  back.setAttribute('aria-label', '返回大厅');
  const ticket = el(ctx, 'div', 'contracts-tickets');
  ctx.draw(ticket, (width, height) => ({
    markup: vectorPath(chamferPolygonPath(width, height, CONTRACT_ART.ticketCut), COLORS.capsuleDark),
  }));
  ticket.append(
    iconImg(ctx, UI_ICONS.refreshTicketBadge, 'contracts-ticket-icon'),
    el(ctx, 'span', 'contracts-ticket-label', '刷新券'),
    el(ctx, 'span', 'contracts-ticket-count', '× ' + tickets),
  );
  header.append(
    back,
    el(ctx, 'h1', 'contracts-heading', '深海秘宝'),
    popCashCapsule(ctx, money.toLocaleString('en-US'), 'contracts-cash'),
    ticket,
  );
  return header;
}

function reelSymbol(ctx: UiFactoryContext, symbol: keyof typeof TREASURE_PIXELS): HTMLElement {
  const frame = el(ctx, 'span', 'treasure-reel-frame');
  const art = el(ctx, 'span', 'treasure-pixels');
  for (const row of TREASURE_PIXELS[symbol]) {
    for (const pixel of row) art.append(el(ctx, 'i', pixel === '1' ? 'is-lit' : ''));
  }
  frame.append(art);
  return frame;
}

function treasureReels(ctx: UiFactoryContext): HTMLElement {
  const screen = el(ctx, 'div', 'treasure-reels');
  screen.setAttribute('aria-hidden', 'true');
  const row = el(ctx, 'div', 'treasure-reel-row');
  const reelPatterns = [
    ['chest', 'ticket', 'gem'],
    ['chest', 'gem', 'ticket'],
    ['chest', 'ticket', 'gem'],
  ] as const;
  for (const pattern of reelPatterns) {
    const window = el(ctx, 'div', 'treasure-reel');
    const track = el(ctx, 'div', 'treasure-reel-track');
    for (let cycle = 0; cycle < TREASURE_MOTION.reelCycles; cycle++) {
      track.append(...pattern.map(symbol => reelSymbol(ctx, symbol)));
    }
    track.append(reelSymbol(ctx, pattern[0]));
    window.append(track);
    row.append(window);
  }
  screen.append(
    el(ctx, 'span', 'treasure-crt-label', '深海秘宝'),
    el(ctx, 'span', 'treasure-crt-rule'),
    row,
    el(ctx, 'span', 'treasure-crt-footer', '深海回收公司'),
  );
  return screen;
}

function drawButton(ctx: UiFactoryContext, count: TreasureDrawCount): HTMLButtonElement {
  const tone = count === 1 ? 'single' : 'ten';
  const label = count === 1 ? '抽一次' : '抽十次';
  const amount = formatMoney(TREASURE_DRAW_OPTIONS[count].cost);
  const button = popButton(ctx, {
    label,
    ariaLabel: label + ' ' + amount + ' 信用点',
    action: 'treasure-draw-' + tone,
    tier: 'm',
    className: 'treasure-draw treasure-draw--' + tone,
  });
  const price = el(ctx, 'span', 'treasure-draw-price');
  price.append(creditAmount(ctx, amount, 'dark'));
  button.querySelector('.pop-btn-content')!.append(price);
  return button;
}

export function renderTreasurePage(ctx: UiFactoryContext, money: number, tickets: number, lobbyPreview: boolean): HTMLElement {
  const page = el(ctx, 'div', 'treasure-page');
  page.append(treasureHeader(ctx, money, tickets));
  if (!lobbyPreview) page.append(treasureReels(ctx));
  page.append(
    popButton(ctx, { label: '抽奖说明', tier: 'flat', action: 'treasure-info', className: 'treasure-info' }),
    drawButton(ctx, 1),
    drawButton(ctx, 10),
  );
  return page;
}

export function updateTreasurePage(page: HTMLElement, money: number, tickets: number, busy: boolean, rolling: boolean): void {
  const cash = page.querySelector('.pop-cash-value')!;
  const count = page.querySelector('.contracts-ticket-count')!;
  const cashText = formatMoney(money);
  const countText = '× ' + tickets;
  if (cash.textContent !== cashText) cash.textContent = cashText;
  if (count.textContent !== countText) count.textContent = countText;
  const reels = page.querySelector<HTMLElement>('.treasure-reels');
  if (reels) reels.dataset.rolling = String(rolling);
  for (const button of page.querySelectorAll<HTMLButtonElement>('.treasure-draw, .treasure-info')) {
    button.disabled = busy;
  }
}

function prizeIcon(ctx: UiFactoryContext, reward: TreasureRewardResult): HTMLElement {
  const icon = el(ctx, 'span', 'treasure-prize-icon treasure-prize-icon--' + reward.kind);
  const cash = reward.kind === 'cash';
  ctx.draw(icon, (w, h, style) => ({
    stroke: STROKES.control,
    markup: vectorPath(
      chamferPolygonPath(w, h, 0, CHAMFERS.m),
      cash ? COLORS.hazardYellow : COLORS.ink,
      cash && reward.rarity === 'white' ? COLORS.ink : style.getPropertyValue('--fx-reward-ink').trim(),
      STROKES.control,
    ),
  }));
  if (cash) {
    const mark = el(ctx, 'span', 'treasure-prize-yen');
    mark.append(creditStar(ctx, 'dark'));
    icon.append(mark);
  } else if (reward.kind === 'ticket') {
    icon.append(iconImg(ctx, UI_ICONS.refreshTicket, 'treasure-prize-ticket'));
  } else {
    const glyph = el(ctx, 'span', 'treasure-prize-glyph');
    glyph.style.mask = 'url("' + ctx.resolveUrl(skinIcons[reward.iconKey!]) + '") center / contain no-repeat';
    icon.append(glyph);
  }
  return icon;
}

function rewardCaption(reward: TreasureRewardResult): readonly (string | number)[] {
  if (reward.convertedFromDuplicate) return [reward.name + ' 折算 ', reward.amount];
  if (reward.kind === 'cash') return [reward.amount];
  if (reward.kind === 'ticket') return ['合同刷新券 ×' + reward.amount];
  return [reward.name];
}

export function renderTreasureOverlay(ctx: UiFactoryContext, batch: TreasureBatch): HTMLElement {
  const overlay = el(ctx, 'div', 'treasure-overlay');
  overlay.dataset.uiAction = 'treasure-continue';
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', '中奖展示');
  const grid = el(ctx, 'div', 'treasure-rewards' + (batch.count === 1 ? ' treasure-rewards--single' : ''));
  for (const reward of batch.rewards) {
    const item = el(ctx, 'div', 'treasure-reward treasure-reward--' + reward.rarity);
    item.dataset.treasureReward = '';
    item.hidden = true;
    const art = el(ctx, 'div', 'treasure-reward-art');
    art.setAttribute('aria-hidden', 'true');
    art.append(el(ctx, 'span', 'treasure-outer-glow'), el(ctx, 'span', 'treasure-inner-glow'), prizeIcon(ctx, reward));
    let captionClass = 'treasure-reward-caption';
    if (reward.convertedFromDuplicate) captionClass += ' treasure-reward-caption--converted';
    else if (reward.kind === 'cash') captionClass += ' treasure-reward-caption--cash';
    const caption = el(ctx, 'span', captionClass);
    caption.append(...creditCopy(ctx, 'light', rewardCaption(reward)));
    item.append(art, caption);
    grid.append(item);
  }
  overlay.append(grid, popButton(ctx, {
    label: '点击任意处继续', tier: 'flat', className: 'treasure-continue', action: 'treasure-continue',
  }));
  return overlay;
}

const treasureRules = [
  ['开启条件', ['当前信用点需满足：单抽 ≥ ', TREASURE_DRAW_OPTIONS[1].threshold,
    '；十连 ≥ ', TREASURE_DRAW_OPTIONS[10].threshold]],
  ['单次消耗', ['抽一次 ', TREASURE_DRAW_OPTIONS[1].cost, '；抽十次 ', TREASURE_DRAW_OPTIONS[10].cost]],
  ['保底机制', [
    `每 ${TREASURE_PITY_CAPS.pityBlueSkin} 抽必出蓝色及以上品质物品，每 ${TREASURE_PITY_CAPS.pityPurpleSkin} 抽必出紫色及以上品质物品`,
    `每 ${TREASURE_PITY_CAPS.pityGold} 抽必出金色及以上品质物品`,
    `刷新券享有独立保底机制，每 ${TREASURE_PITY_CAPS.pityTicket} 抽必出一个刷新券`,
  ].join('\n')],
  ['白色品质', ['信用点 ', ...TREASURE_CASH.white.flatMap((value, index) => index ? [' / ', value] : [value]), '（68.0%）']],
  ['蓝色品质', ['信用点 ', TREASURE_CASH.blue, ' 或合同刷新券 ×' + TREASURE_TICKET_AMOUNT + '（24.0%，含刷新券 10.0%）']],
  ['紫色品质', ['信用点 ', TREASURE_CASH.purple, '（6.0%）']],
  ['金色品质', ['信用点 ', TREASURE_CASH.gold, '（1.6%）']],
  ['红色品质', ['信用点 ', TREASURE_CASH.red, '（0.4%）']],
] as const;

function rulePanelHalftone(): string {
  const radius = TREASURE_LAYOUT['modal-dot-size'] / 2;
  return Array.from({ length: 3 }, (_, row) =>
    Array.from({ length: 6 }, (_, col) => {
      const x = TREASURE_LAYOUT['modal-dot-x'] + radius + col * TREASURE_LAYOUT['modal-dot-step-x'] +
        (row % 2) * TREASURE_LAYOUT['modal-dot-stagger'];
      const y = TREASURE_LAYOUT['modal-dot-y'] + radius + row * TREASURE_LAYOUT['modal-dot-step-y'];
      return '<circle cx="' + x + '" cy="' + y + '" r="' + radius + '" fill="' + COLORS.halftoneDark + '"/>';
    }).join(''),
  ).join('');
}

export function renderTreasureInfo(ctx: UiFactoryContext): HTMLElement {
  const { root, body } = popPanel(ctx, {
    title: '抽奖说明',
    className: 'treasure-info-panel', closeAction: 'close-modal',
    headerWedge: [TREASURE_LAYOUT['modal-wedge-top'], TREASURE_LAYOUT['modal-wedge-bottom']],
    decorate: rulePanelHalftone,
  });
  root.dataset.modalKind = 'treasure-info';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', '抽奖说明');
  const rules = el(ctx, 'dl', 'treasure-rules');
  for (const [label, description] of treasureRules) {
    const row = el(ctx, 'div', 'treasure-rule-row');
    const tag = el(ctx, 'dt', 'treasure-rule-label');
    ctx.draw(tag, (w, h) => ({ markup: vectorPath(chamferPolygonPath(w, h, CHAMFERS.xs), COLORS.ink) }));
    tag.append(el(ctx, 'span', '', label));
    const copy = el(ctx, 'dd', 'treasure-rule-copy');
    if (typeof description === 'string') copy.textContent = description;
    else copy.append(...creditCopy(ctx, 'dark', description));
    row.append(tag, copy);
    rules.append(row);
  }
  body.append(rules, el(ctx, 'p', 'treasure-info-notice', '奖池产出均为游戏内虚拟货币和道具，无真实价值'), popButton(ctx, {
    label: '确认', tier: 'm', variant: 'primary', shadow: 'yellow', action: 'close-modal',
    className: 'pop-modal-confirm-btn treasure-info-confirm',
  }));
  return root;
}

export function renderTreasureThreshold(ctx: UiFactoryContext, count: TreasureDrawCount, threshold: number): HTMLElement {
  return popConfirmModal(ctx, {
    title: '深海秘宝',
    heading: (count === 1 ? '单抽' : '十连') + '需持有 ' + formatMoney(threshold) + ' 信用点',
    message: '',
    showCancel: false,
    confirmAction: 'close-modal',
    cancelAction: 'close-modal',
  });
}
