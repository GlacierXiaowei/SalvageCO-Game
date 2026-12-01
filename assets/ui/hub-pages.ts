import { popCloseButton, popKeycap, vectorPath, type UiFactoryContext } from './components.ts';
import type { DiverProfileView } from '../../src/logic/diver-profile.ts';
import { renderProfileAvatar } from './profile-pages.ts';
import { PLACEHOLDERS, UI_ICONS } from './registry.ts';
import { CHAMFERS, COLORS, MOTION, SIZES, STROKES, chamferPolygonPath } from './tokens.ts';
import { cancelTweens, tweenTo } from './tween.ts';

export const HUB_NEWS = [
  '打捞合同报价再探新低，潜水员质疑风险补贴去向',
  '行业快讯：打捞公司盈利模式曝光，入场费成关注焦点',
  '新型打捞设备亮相，首批海试即将启动',
  '海底神殿已经被多家勘察队找到，最终打捞权究竟花落谁家？',
  '紧急救援协会就救援事项作出回应，声称背包物品遗失属不可抗力，并拒绝赔偿',
  '大量海底古董被打捞，古玩市场即将迎来大洗牌！',
] as const;

export const HUB_TIPS = [
  '备用背包就是你的安全箱！紧急救援组织也无法夺取的财产！',
  '全民夜视镜时代——头顶灯终将走向没落',
  '三分钟速成水下潜能！临时抱佛脚的来！',
  '远程武器终究是版本答案！与怪物保持距离才是自保之计',
  '除了上锁的房间，保险箱也需要撬棍才能开启',
] as const;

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

function tickerGroup(ctx: UiFactoryContext, items: readonly string[], dividerText: string, hidden: boolean) {
  const group = element(ctx, 'span', 'hub-ticker-group');
  if (hidden) group.setAttribute('aria-hidden', 'true');
  for (const text of items) {
    group.append(element(ctx, 'span', 'hub-ticker-copy', text));
    const divider = element(ctx, 'span', 'hub-ticker-divider', dividerText);
    divider.setAttribute('aria-hidden', 'true');
    group.append(divider);
  }
  return group;
}

function ticker(ctx: UiFactoryContext, kind: 'news' | 'tips') {
  const news = kind === 'news';
  const title = news ? '打捞快讯' : 'TIPS';
  const items = news ? HUB_NEWS : HUB_TIPS;
  const dividerText = news ? '//' : '///';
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
  const rail = element(ctx, 'span', 'hub-ticker-rail');
  const primary = tickerGroup(ctx, items, dividerText, false);
  const duplicate = tickerGroup(ctx, items, dividerText, true);
  rail.append(primary, duplicate);
  if (typeof ResizeObserver === 'function') {
    const syncDuration = () => {
      if (!rail.isConnected) {
        observer.disconnect();
        return;
      }
      const width = primary.offsetWidth;
      if (width > 0) {
        rail.style.setProperty('--fx-ticker-duration', `${(width / MOTION.hubTickerSpeedPx).toFixed(2)}s`);
      }
    };
    const observer = new ResizeObserver(syncDuration);
    observer.observe(primary);
  }
  track.append(rail);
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
  const name = element(ctx, 'span', 'hub-profile-name');
  const dot = element(ctx, 'span', 'hub-profile-reward-dot');
  dot.hidden = true;
  dot.setAttribute('aria-label', '有未领取的晋升奖励');
  dot.setAttribute('role', 'img');
  name.append(element(ctx, 'span', 'hub-profile-callsign', profile.callsign));
  plate.append(
    icon(ctx, profile.avatarSrc, 'hub-profile-avatar'),
    name,
    dot,
    element(ctx, 'span', 'hub-profile-level', `潜水证 Lv. ${String(profile.level).padStart(2, '0')}`),
    amount,
  );
}

export function syncHubProfile(ctx: UiFactoryContext, root: ParentNode, profile: DiverProfileView) {
  for (const badge of root.querySelectorAll<HTMLElement>('.hub-profile')) {
    const name = badge.querySelector<HTMLElement>('.hub-profile-callsign')!;
    const level = badge.querySelector<HTMLElement>('.hub-profile-level')!;
    const dot = badge.querySelector<HTMLElement>('.hub-profile-reward-dot')!;
    if (name.textContent !== profile.nickname) {
      name.textContent = profile.nickname;
      name.parentElement!.dataset.long = String(Array.from(profile.nickname).length > 9);
    }
    const label = `潜水证 Lv. ${String(profile.level).padStart(2, '0')}`;
    if (level.textContent !== label) level.textContent = label;
    if (profile.hasUnclaimedLevelRewards) {
      cancelTweens(dot, 'dot-fade');
      delete dot.dataset.leaving;
      dot.style.removeProperty('opacity');
      dot.style.removeProperty('scale');
      dot.hidden = false;
    } else if (!dot.hidden && dot.dataset.leaving !== 'true') {
      const reduced = dot.ownerDocument.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
      if (reduced) {
        cancelTweens(dot, 'dot-fade');
        dot.style.removeProperty('opacity');
        dot.style.removeProperty('scale');
        dot.hidden = true;
      } else {
        dot.dataset.leaving = 'true';
        void tweenTo(dot, { opacity: 0, scale: 0.4 }, {
          channel: 'dot-fade',
          ...MOTION.profileDotFadeOut,
        }).finished.then(completed => {
          if (!completed || dot.dataset.leaving !== 'true') return;
          delete dot.dataset.leaving;
          dot.hidden = true;
          dot.style.removeProperty('opacity');
          dot.style.removeProperty('scale');
        });
      }
    }
    const avatar = badge.querySelector<HTMLElement>('.hub-profile-avatar')!;
    const avatarId = String(profile.avatarId);
    if (avatar.dataset.profileAvatarId !== avatarId) {
      const updated = renderProfileAvatar(ctx, profile.avatarId);
      updated.classList.add('hub-profile-avatar');
      updated.dataset.profileAvatarId = avatarId;
      avatar.replaceWith(updated);
    }
  }
}

function diverBadge(ctx: UiFactoryContext, money: number) {
  const badge = element(ctx, 'section', 'hub-profile hub-profile--badge');
  badge.setAttribute('aria-label', '潜水员工牌');
  const face = ctx.drawPlate(badge, 'm', {
    shadow: COLORS.accentCyan,
    outline: (w, h) => {
      const cut = CHAMFERS.diverBadge;
      return `M${cut} 0 H${w} V${h - cut} L${w - cut} ${h} H0 V${cut} Z`;
    },
  });
  appendDiverProfile(ctx, face, money);
  const profile = control(ctx, 'hub-profile-open', 'open-profile', '潜水员档案');
  profile.setAttribute('aria-haspopup', 'dialog');
  const menu = control(ctx, 'hub-profile-toggle', 'hub-menu', '打开菜单');
  menu.setAttribute('aria-haspopup', 'dialog');
  menu.append(icon(ctx, UI_ICONS.menuHamburger, 'hub-profile-toggle-icon'));
  face.append(profile, menu);
  return badge;
}

function contractButton(ctx: UiFactoryContext) {
  const button = control(ctx, 'hub-entrance hub-entrance--contract', 'open-contracts', '选择合同');
  const face = ctx.drawPlate(button, 'l', {
    outline: (w, h) => chamferPolygonPath(w, h, CHAMFERS.contractTopRight, CHAMFERS.contractBottomLeft),
    fill: COLORS.ink, shadow: COLORS.hazardYellow,
    decorate(w, h) {
      const cut = CHAMFERS.contractTopRight;
      return halftoneDots(260, 18, 5, 8, 16, 13.6, 4.4, 8, COLORS.halftoneWhite) +
        vectorPath(`M${w - 96} 2 H${w - cut} L${w - 2} ${cut} V${h - 2} H${w - 116} Z`,
        COLORS.hazardYellow, COLORS.ink, STROKES.control);
    },
  });
  const arrows = element(ctx, 'span', 'hub-contract-arrows');
  arrows.setAttribute('aria-hidden', 'true');
  ctx.draw(arrows, () => ({
    markup: [0, 20].map(x => vectorPath(`M${x} 0 h8 l12 18 -12 18 h-8 l12 -18 Z`, COLORS.ink)).join(''),
  }));
  button.setAttribute('aria-keyshortcuts', 'Space');
  face.append(
    icon(ctx, UI_ICONS.helmContract, 'hub-contract-icon'),
    arrows,
    element(ctx, 'span', 'hub-entrance-title', '选择合同'),
    element(ctx, 'span', 'hub-entrance-subtitle', '准备打捞'),
    popKeycap(ctx, 'SPACE'),
  );
  return button;
}

function equipmentButton(ctx: UiFactoryContext) {
  const button = control(ctx, 'hub-entrance hub-entrance--equipment', 'open-equipment', '整顿装备');
  const face = ctx.drawPlate(button, 'm', {
    outline: (w, h, cut) => chamferPolygonPath(w, h, CHAMFERS.equipmentTopRight, cut),
    shadow: COLORS.accentCyan,
  });
  const emblem = element(ctx, 'span', 'hub-equipment-emblem');
  ctx.draw(emblem, (w, h) => ({ markup: vectorPath(chamferPolygonPath(w, h, 0, CHAMFERS.s), COLORS.ink) }));
  emblem.append(icon(ctx, UI_ICONS.wrenchEquipment, 'hub-equipment-icon'));
  button.setAttribute('aria-keyshortcuts', 'E');
  face.append(
    emblem,
    element(ctx, 'span', 'hub-entrance-title', '整顿装备'),
    element(ctx, 'span', 'hub-entrance-subtitle', '升级和修复'),
    popKeycap(ctx, 'E', 'yellow'),
  );
  return button;
}

const DOCK_CARDS = {
  treasure: { label: '深海秘宝', subtitle: '寻宝与抽奖', code: 'TREASURE // 01', icon: UI_ICONS.chestTreasure,
    fill: COLORS.white, header: COLORS.hazardYellow, strokeColor: COLORS.ink, halftone: COLORS.halftoneDark },
  potential: { label: '核心潜能', subtitle: '技能与天赋', code: 'POTENTIAL // 02', icon: UI_ICONS.dnaPotential,
    fill: COLORS.ink, header: COLORS.accentCyan, strokeColor: COLORS.white, halftone: COLORS.halftoneWhiteCard },
} as const;

function dockCard(ctx: UiFactoryContext, key: keyof typeof DOCK_CARDS) {
  const card = DOCK_CARDS[key];
  const button = control(ctx, `hub-entrance hub-dock-card hub-dock-card--${key}`,
    key === 'treasure' ? 'open-treasure' : 'open-potential', card.label);
  const face = ctx.drawPlate(button, 'm', {
    outline: (w, h) => chamferPolygonPath(w, h, CHAMFERS.l, 0),
    fill: card.fill, border: card.strokeColor, shadow: COLORS.accentCyan,
    decorate(w) {
      return vectorPath(`M0 0 H${w - CHAMFERS.l} L${w} ${CHAMFERS.l} V30 H0 Z`, card.header) +
        vectorPath(`M0 30 H${w}`, 'none', COLORS.ink, STROKES.detail) +
        halftoneDots(122, 92, 3, 4, 14, 11.9, 4.4, 7, card.halftone);
    },
  });
  face.append(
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
  const face = ctx.drawPlate(button, 'm', {
    outline: () => chamferPolygonPath(SIZES.menuEntryPlate, SIZES.menuEntryPlate, CHAMFERS.menuControl),
    shadow: COLORS.accentCyan,
  });
  face.append(icon(ctx, entry.icon,
    entry.action === 'menu-settings' ? 'hub-menu-entry-icon hub-menu-entry-icon--gear' : 'hub-menu-entry-icon'),
    element(ctx, 'span', 'hub-menu-entry-label', entry.label));
  return button;
}

function menuProfile(ctx: UiFactoryContext) {
  const button = control(ctx, 'hub-profile hub-profile--menu', 'open-profile', '潜水员档案');
  button.setAttribute('aria-haspopup', 'dialog');
  const face = ctx.drawPlate(button, 'm', { shadow: COLORS.accentCyan });
  appendDiverProfile(ctx, face);
  face.append(icon(ctx, UI_ICONS.chevronRight, 'hub-menu-profile-chevron'));
  return button;
}

function returnButton(ctx: UiFactoryContext) {
  const button = control(ctx, 'hub-menu-return', 'menu-start', '返回标题');
  ctx.drawPlate(button, 'm', {
    outline: (w, h) => chamferPolygonPath(w, h, CHAMFERS.menuControl),
    shadow: COLORS.accentCyan,
    decorate: () => vectorPath('M30 14 H16 V38 H30 V32.7 H20.7 V19.3 H30 Z', COLORS.ink) +
      vectorPath('M22 23.2 H32.6 V17 L42 26 L32.6 35 V28.8 H22 Z', COLORS.ink),
  }).append(element(ctx, 'span', 'hub-menu-return-label', '返回标题'));
  return button;
}

/** Pencil dZycb > fBYvn. The overlay layer supplies the scrim. */
export function renderHubMenu(ctx: UiFactoryContext): HTMLElement {
  const panel = element(ctx, 'section', 'hub-menu-panel');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-label', '菜单');
  const face = ctx.drawPlate(panel, 'l', {
    outline: (w, h) => chamferPolygonPath(w, h, CHAMFERS.menuPanel),
    shadow: COLORS.accentCyan,
    decorate(w, h) {
      return vectorPath(`M0 0 H${w - CHAMFERS.menuPanel} L${w} ${CHAMFERS.menuPanel} V76 H0 Z`, COLORS.ink) +
        vectorPath('M0 0 H158 L134 76 H0 Z', COLORS.hazardYellow) +
        halftoneDots(w - 126, h - 64, 3, 6, 16, 14, 5, 0, COLORS.halftoneDark);
    },
  });
  const close = popCloseButton(ctx, { action: 'close-modal', pin: true });
  const heading = element(ctx, 'header', 'hub-menu-heading');
  heading.append(element(ctx, 'h2', 'hub-menu-title', '菜单'), element(ctx, 'span', 'hub-menu-code', 'MENU'), close);
  const group = element(ctx, 'nav', 'hub-menu-entries');
  group.setAttribute('aria-label', '功能菜单');
  for (const entry of MENU_ENTRIES) group.append(menuEntry(ctx, entry));
  face.append(heading, menuProfile(ctx), group, returnButton(ctx));
  return panel;
}
