import { popCloseButton, popKeycap, vectorPath, type UiFactoryContext } from './components.ts';
import { PLACEHOLDERS, UI_ICONS } from './registry.ts';
import { CHAMFERS, COLORS, OFFSETS, STROKES, chamferPolygonPath } from './tokens.ts';

const NEWS = [
  '打捞合同报价再探新低，潜水员质疑风险补贴去向',
  '行业快讯：打捞公司盈利模式曝光，入场费成关注焦点',
  '新型打捞设备亮相，首批海试即将启动',
  '勘测队发现新打捞点，首轮潜航调查即将展开',
];
const TIPS = [
  '新型保险箱？你的宝物值得它！带回来的好东西，先放哪儿？',
  '听说过救援小队吗？希望你永远不要呼唤它！氧气见底前，你该往哪游？',
];

function element<K extends keyof HTMLElementTagNameMap>(
  ctx: UiFactoryContext, tag: K, className: string, content?: string,
): HTMLElementTagNameMap[K] {
  const node = ctx.doc.createElement(tag);
  node.className = className;
  if (content !== undefined) node.textContent = content;
  return node;
}

function control(ctx: UiFactoryContext, className: string, action: string, label: string): HTMLButtonElement {
  const button = element(ctx, 'button', `hub-control ${className}`);
  button.type = 'button';
  button.dataset.uiAction = action;
  button.setAttribute('aria-label', label);
  if (action === 'unfinished') button.dataset.feature = label;
  return button;
}

function icon(ctx: UiFactoryContext, src: string, className: string) {
  const image = element(ctx, 'img', className);
  image.src = ctx.resolveUrl(src);
  image.alt = '';
  image.draggable = false;
  return image;
}

interface HubFrameArt {
  readonly stroke: number;
  readonly shadowStroke: number;
  readonly offset: number;
  readonly fill?: string;
  readonly outline?: string;
  readonly shadow?: string;
  readonly decorate?: (w: number, h: number) => string;
}

function drawFrame(
  ctx: UiFactoryContext, node: HTMLElement, outline: (w: number, h: number) => string, art: HubFrameArt,
) {
  ctx.draw(node, (w, h) => {
    const path = outline(w, h);
    const shadow = vectorPath(path, art.shadow ?? COLORS.accentCyan, COLORS.ink, art.shadowStroke);
    return {
      stroke: art.stroke,
      offset: art.offset,
      markup: `<g transform="translate(${art.offset} ${art.offset})">${shadow}</g>` +
        vectorPath(path, art.fill ?? COLORS.white) + (art.decorate?.(w, h) ?? '') +
        vectorPath(path, 'none', art.outline ?? COLORS.ink, art.stroke),
    };
  });
}

function halftoneDots(
  x: number, y: number, rows: number, columns: number,
  gapX: number, gapY: number, diameter: number, stagger: number, color: string,
): string {
  const radius = diameter / 2;
  let dots = '';
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      dots += `<circle cx="${x + radius + column * gapX + (row % 2) * stagger}" cy="${y + radius + row * gapY}" r="${radius}" fill="${color}"/>`;
    }
  }
  return dots;
}

function ticker(ctx: UiFactoryContext, kind: 'news' | 'tips') {
  const news = kind === 'news';
  const title = news ? '打捞快讯' : 'TIPS';
  const banner = element(ctx, news ? 'header' : 'footer', `hub-ticker hub-ticker--${kind}`);
  banner.setAttribute('aria-label', title);
  ctx.draw(banner, (w, h) => ({
    markup: news
      ? vectorPath(`M0 0 H${w} V60 H0 Z`, COLORS.ink) +
        vectorPath(`M0 60 H${w} V${h} H0 Z`, COLORS.accentCyan) +
        vectorPath('M0 0 H214 L194 60 H0 Z', COLORS.hazardYellow) +
        [202, 226, 250].map(x => vectorPath(`M${x + 18} 0 h12 l-18 60 h-12 Z`, COLORS.hazardYellow)).join('')
      : vectorPath(`M0 0 H${w} V4 H0 Z`, COLORS.accentCyan) +
        vectorPath(`M0 4 H${w} V${h} H0 Z`, COLORS.ink) +
        vectorPath(`M0 4 H184 L164 ${h} H0 Z`, COLORS.white),
  }));
  const track = element(ctx, 'p', 'hub-ticker-track');
  (news ? NEWS : TIPS).forEach((text, index) => {
    if (index) {
      const divider = element(ctx, 'span', 'hub-ticker-divider', news ? '//' : '///');
      divider.setAttribute('aria-hidden', 'true');
      track.append(divider);
    }
    track.append(element(ctx, 'span', 'hub-ticker-copy', text));
  });
  banner.append(element(ctx, 'span', 'hub-ticker-title', title), track);
  return banner;
}

export function formatHubMoney(amount: number): string {
  return `¥ ${amount.toLocaleString('en-US')}`;
}

function appendDiverProfile(ctx: UiFactoryContext, plate: HTMLElement, money?: number) {
  const profile = PLACEHOLDERS.diverProfile;
  const amount = element(ctx, 'span', 'hub-profile-money', money === undefined ? undefined : formatHubMoney(money));
  amount.dataset.companyMoney = '';
  plate.append(
    icon(ctx, profile.avatarSrc, 'hub-profile-avatar'),
    element(ctx, 'span', 'hub-profile-name', profile.callsign),
    element(ctx, 'span', 'hub-profile-level', `潜水证 Lv. ${String(profile.level).padStart(2, '0')}`),
    amount,
  );
}

function diverBadge(ctx: UiFactoryContext, money: number) {
  const badge = element(ctx, 'section', 'hub-profile hub-profile--badge');
  badge.setAttribute('aria-label', '潜水员工牌');
  drawFrame(ctx, badge, (w, h) => `M18 0 H${w} V${h - 18} L${w - 18} ${h} H0 V18 Z`, {
    stroke: STROKES.panel, shadowStroke: STROKES.shadowL, offset: 10,
  });
  appendDiverProfile(ctx, badge, money);
  const menu = control(ctx, 'hub-profile-toggle', 'hub-menu', '打开菜单');
  menu.setAttribute('aria-haspopup', 'dialog');
  menu.append(icon(ctx, UI_ICONS.menuHamburger, 'hub-profile-toggle-icon'));
  badge.append(menu);
  return badge;
}

function contractButton(ctx: UiFactoryContext) {
  const button = control(ctx, 'hub-entrance hub-entrance--contract', 'unfinished', '签署合同');
  drawFrame(ctx, button, (w, h) => `M0 0 H${w - 24} L${w} 24 V${h} H18 L0 ${h - 18} Z`, {
    stroke: STROKES.card, shadowStroke: STROKES.shadowL, offset: 10,
    fill: COLORS.ink, shadow: COLORS.hazardYellow,
    decorate(w, h) {
      return halftoneDots(260, 18, 5, 8, 16, 13.6, 4.4, 8, '#FFFFFF1A') +
        vectorPath(`M${w - 96} 2 H${w - 24} L${w - 2} 24 V${h - 2} H${w - 116} Z`,
        COLORS.hazardYellow, COLORS.ink, STROKES.control) +
        [w - 80, w - 60].map(x => vectorPath(`M${x} 26 h8 l12 18 -12 18 h-8 l12 -18 Z`, COLORS.ink)).join('');
    },
  });
  button.setAttribute('aria-keyshortcuts', 'Space');
  button.append(
    icon(ctx, UI_ICONS.helmContract, 'hub-contract-icon'),
    element(ctx, 'span', 'hub-entrance-title', '签署合同'),
    element(ctx, 'span', 'hub-entrance-subtitle', '准备打捞'),
    popKeycap(ctx, 'SPACE'),
  );
  return button;
}

function equipmentButton(ctx: UiFactoryContext) {
  const button = control(ctx, 'hub-entrance hub-entrance--equipment', 'unfinished', '整顿装备');
  drawFrame(ctx, button, (w, h) => `M0 0 H${w - 18} L${w} 18 V${h} H14 L0 ${h - 14} Z`, {
    stroke: STROKES.card, shadowStroke: STROKES.shadowL, offset: 8,
  });
  const emblem = element(ctx, 'span', 'hub-equipment-emblem');
  emblem.append(icon(ctx, UI_ICONS.wrenchEquipment, 'hub-equipment-icon'));
  button.setAttribute('aria-keyshortcuts', 'E');
  button.append(
    emblem,
    element(ctx, 'span', 'hub-entrance-title', '整顿装备'),
    element(ctx, 'span', 'hub-entrance-subtitle', '升级和修复'),
    popKeycap(ctx, 'E', 'yellow'),
  );
  return button;
}

const DOCK_CARDS = {
  treasure: { label: '深海秘宝', subtitle: '寻宝与抽奖', code: 'TREASURE // 01', icon: UI_ICONS.chestTreasure,
    fill: COLORS.white, header: COLORS.hazardYellow, strokeColor: COLORS.ink, weight: STROKES.card,
    shadowWeight: STROKES.shadowL, halftone: '#171B281E' },
  potential: { label: '核心潜能', subtitle: '技能与天赋', code: 'POTENTIAL // 02', icon: UI_ICONS.dnaPotential,
    fill: COLORS.ink, header: COLORS.accentCyan, strokeColor: COLORS.white, weight: STROKES.control,
    shadowWeight: STROKES.shadowS, halftone: '#FFFFFF1E' },
} as const;

function dockCard(ctx: UiFactoryContext, key: keyof typeof DOCK_CARDS) {
  const card = DOCK_CARDS[key];
  const button = control(ctx, `hub-entrance hub-dock-card hub-dock-card--${key}`, 'unfinished', card.label);
  drawFrame(ctx, button, (w, h) => `M0 0 H${w - CHAMFERS.l} L${w} ${CHAMFERS.l} V${h} H0 Z`, {
    stroke: card.weight, shadowStroke: card.shadowWeight, offset: 8,
    fill: card.fill, outline: card.strokeColor,
    decorate(w) {
      return vectorPath(`M0 0 H${w - CHAMFERS.l} L${w} ${CHAMFERS.l} V30 H0 Z`, card.header) +
        vectorPath(`M0 30 H${w}`, 'none', COLORS.ink, STROKES.detail) +
        halftoneDots(122, 92, 3, 4, 14, 11.9, 4.4, 7, card.halftone);
    },
  });
  button.append(
    element(ctx, 'span', 'hub-dock-code', card.code),
    icon(ctx, card.icon, 'hub-dock-icon'),
    element(ctx, 'span', 'hub-entrance-title', card.label),
    element(ctx, 'span', 'hub-entrance-subtitle', card.subtitle),
  );
  return button;
}

/** Pencil b6I7WP. The outer layer supplies the background and the stage scale. */
export function renderHubPage(ctx: UiFactoryContext, money: number): HTMLElement {
  const page = element(ctx, 'main', 'hub-page');
  page.setAttribute('aria-label', '打捞大厅');
  page.append(ticker(ctx, 'news'), diverBadge(ctx, money), contractButton(ctx), equipmentButton(ctx),
    dockCard(ctx, 'treasure'), dockCard(ctx, 'potential'), ticker(ctx, 'tips'));
  return page;
}

const MENU_ENTRIES = [
  { label: '图鉴', icon: UI_ICONS.menuCodex, action: 'unfinished' },
  { label: '使用说明', icon: UI_ICONS.menuManual, action: 'unfinished' },
  { label: '设置', icon: UI_ICONS.settingsGear, action: 'menu-settings' },
] as const;

function menuEntry(ctx: UiFactoryContext, entry: typeof MENU_ENTRIES[number]) {
  const button = control(ctx, 'hub-menu-entry', entry.action, entry.label);
  const frame = element(ctx, 'span', 'hub-menu-entry-face');
  drawFrame(ctx, frame, (w, h) => chamferPolygonPath(w, h, 12), {
    stroke: STROKES.control, shadowStroke: STROKES.shadowM, offset: OFFSETS.m,
  });
  frame.append(icon(ctx, entry.icon,
    entry.action === 'menu-settings' ? 'hub-menu-entry-icon hub-menu-entry-icon--gear' : 'hub-menu-entry-icon'));
  button.append(frame, element(ctx, 'span', 'hub-menu-entry-label', entry.label));
  return button;
}

function menuProfile(ctx: UiFactoryContext) {
  const button = control(ctx, 'hub-profile hub-profile--menu', 'unfinished', '潜水员档案');
  drawFrame(ctx, button, (w, h) => chamferPolygonPath(w, h, CHAMFERS.m), {
    stroke: STROKES.card, shadowStroke: STROKES.shadowM, offset: OFFSETS.m,
  });
  appendDiverProfile(ctx, button);
  button.append(icon(ctx, UI_ICONS.chevronRight, 'hub-menu-profile-chevron'));
  return button;
}

function returnButton(ctx: UiFactoryContext) {
  const button = control(ctx, 'hub-menu-return', 'menu-start', '返回标题');
  drawFrame(ctx, button, (w, h) => chamferPolygonPath(w, h, 12), {
    stroke: STROKES.control, shadowStroke: STROKES.shadowM, offset: OFFSETS.m,
    decorate: () => vectorPath('M30 14 H16 V38 H30 V32.7 H20.7 V19.3 H30 Z', COLORS.ink) +
      vectorPath('M22 23.2 H32.6 V17 L42 26 L32.6 35 V28.8 H22 Z', COLORS.ink),
  });
  button.append(element(ctx, 'span', 'hub-menu-return-label', '返回标题'));
  return button;
}

/** Pencil dZycb > fBYvn. The overlay layer supplies the scrim. */
export function renderHubMenu(ctx: UiFactoryContext): HTMLElement {
  const panel = element(ctx, 'section', 'hub-menu-panel');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-label', '菜单');
  drawFrame(ctx, panel, (w, h) => chamferPolygonPath(w, h, 26), {
    stroke: STROKES.panel, shadowStroke: STROKES.shadowL, offset: OFFSETS.l,
    decorate(w, h) {
      return vectorPath(`M0 0 H${w - 26} L${w} 26 V76 H0 Z`, COLORS.ink) +
        vectorPath('M0 0 H158 L134 76 H0 Z', COLORS.hazardYellow) +
        halftoneDots(w - 126, h - 64, 3, 6, 16, 14, 5, 0, '#171B281E');
    },
  });
  const close = popCloseButton(ctx, { action: 'close-modal' });
  const heading = element(ctx, 'header', 'hub-menu-heading');
  heading.append(element(ctx, 'h2', 'hub-menu-title', '菜单'), element(ctx, 'span', 'hub-menu-code', 'MENU'), close);
  const group = element(ctx, 'nav', 'hub-menu-entries');
  group.setAttribute('aria-label', '功能菜单');
  for (const entry of MENU_ENTRIES) group.append(menuEntry(ctx, entry));
  panel.append(heading, menuProfile(ctx), group, returnButton(ctx));
  return panel;
}
