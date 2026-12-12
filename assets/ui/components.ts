import { PLACEHOLDERS, UI_ICONS } from './registry.ts';
import { CHAMFERS, COLORS, DIVE_HUD as hud, OFFSETS, STROKES, UI_TIERS, type UiTier } from './tokens.ts';
import {
  chamferPolygonPath, drawButtonPlate, drawMeritPlate, drawPanelPlate, drawProgressPlate, drawThemedPlate,
  drawTimerPlate, drawDivePlate, el, iconImg, plateFace, vectorPath as pathSvg, type Painter, type UiFactoryContext,
} from './pop-plate.ts';

export { createUiFactoryContext, vectorPath, type UiFactoryContext } from './pop-plate.ts';

// 双端公共组件工厂（1:1 映射 Pencil pZJ7i 浅色波普组件库 & e9Ow3 深色水下组件库）。
// 严格遵守 ForgeaX UI 白名单：禁止内联 <svg>、禁止内联 style=、禁止 on* 事件属性。

export type PopTheme = 'light' | 'dark';
export type PopButtonVariant = 'default' | 'selected' | 'primary' | 'dark-default' | 'dark-primary' | 'danger';
export type PopShadowTone = 'cyan' | 'yellow' | 'none';

function attachDataset(target: HTMLElement, action?: string, dataset?: Record<string, string>): void {
  if (action) target.dataset.uiAction = action;
  if (dataset) Object.assign(target.dataset, dataset);
}

/** PC 快捷键键帽（kehTS 墨黑底黄字 / MbNgO 明黄方形键帽）。 */
export function popKeycap(
  ctx: UiFactoryContext,
  key: string,
  variant: 'dark' | 'yellow' = 'dark',
): HTMLElement {
  return el(ctx, 'kbd', `pop-keycap pop-keycap--${variant}`, key);
}

export interface PopButtonOptions {
  readonly label: string;
  readonly ariaLabel?: string;
  readonly tier?: UiTier | 'flat';
  readonly variant?: PopButtonVariant;
  readonly shadow?: PopShadowTone;
  readonly action?: string;
  readonly dataset?: Record<string, string>;
  readonly iconSrc?: string;
  readonly keycap?: string;
  readonly wedgeKeycap?: string;
  readonly disabled?: boolean;
  readonly className?: string;
  readonly wedgeIconSrc?: string;
  readonly offset?: (typeof OFFSETS)[keyof typeof OFFSETS];
}

/**
 * 波普四档切角按钮工厂：
 * - default：白底 + 亮青错位
 * - selected：明黄底 + 明黄错位
 * - primary：墨黑底 + 右侧明黄楔形 + 明黄错位（Ii4Rn）
 * - dark-default：#253047 底 + #475569 描边（p2ns7f）
 * - dark-primary：#253047 底 + #475569 描边 + 右侧明黄楔形 + 明黄错位（UuN6M）
 */
export function popButton(ctx: UiFactoryContext, opts: PopButtonOptions): HTMLButtonElement {
  const tier = opts.tier ?? 's';
  const variant = opts.variant ?? 'default';
  const shadow = opts.shadow ?? (
    tier === 'flat' ? 'none'
      : variant === 'default' ? 'cyan'
        : variant === 'dark-default' ? 'none'
          : 'yellow'
  );

  const btn = el(
    ctx,
    'button',
    `pop-btn pop-tier--${tier} pop-btn--${variant} pop-shadow--${shadow}${opts.className ? ` ${opts.className}` : ''}`,
  );
  btn.type = 'button';
  btn.disabled = !!opts.disabled;
  attachDataset(btn, opts.action, opts.dataset);

  const name = opts.ariaLabel ?? (opts.keycap || opts.wedgeKeycap ? opts.label : '');
  if (name) btn.setAttribute('aria-label', name);
  const face = el(ctx, 'span', 'pop-btn-face');
  const hasWedge = variant === 'primary' || variant === 'dark-primary' || variant === 'danger';
  const offset = tier === 'flat' || shadow === 'none' ? null : opts.offset ?? UI_TIERS[tier].offset;
  const wedgeColor = hasWedge ? (variant === 'danger' ? COLORS.accentMagenta : COLORS.hazardYellow) : undefined;
  const plate = drawButtonPlate(ctx, btn, offset, wedgeColor);

  const content = el(ctx, 'span', 'pop-btn-content');
  if (opts.iconSrc) content.append(iconImg(ctx, opts.iconSrc, 'pop-btn-icon'));
  if (opts.label) content.append(el(ctx, 'span', 'pop-btn-label', opts.label));
  if (opts.keycap) content.append(popKeycap(ctx, opts.keycap, 'dark'));
  face.append(content);

  if (hasWedge) {
    const wedge = el(ctx, 'span', 'pop-btn-wedge');
    wedge.append(opts.wedgeKeycap
      ? popKeycap(ctx, opts.wedgeKeycap, 'dark')
      : iconImg(ctx, opts.wedgeIconSrc ?? UI_ICONS.check, 'pop-btn-wedge-icon'));
    face.append(wedge);
  }

  plate.append(face);
  return btn;
}

/** 通用返回按钮（A7aNhz：180×52 + S 档 +6 亮青错位，含 ← 返回 + ESC 键帽）。 */
export function popBackButton(
  ctx: UiFactoryContext,
  opts: { readonly label?: string; readonly action?: string; readonly dataset?: Record<string, string> } = {},
): HTMLButtonElement {
  return popButton(ctx, {
    label: opts.label ?? '返回',
    tier: 's',
    variant: 'default',
    shadow: 'cyan',
    iconSrc: UI_ICONS.arrowBack,
    keycap: 'ESC',
    action: opts.action ?? 'close',
    dataset: opts.dataset,
    className: 'pop-back-btn',
  });
}

/** 弹窗关闭按钮（h4ex9 浅色白底亮青错位 / JNxnS 深色水下明黄关闭钮）。 */
export function popCloseButton(
  ctx: UiFactoryContext,
  opts: { readonly theme?: PopTheme; readonly action?: string; readonly dataset?: Record<string, string>; readonly pin?: boolean } = {},
): HTMLButtonElement {
  const theme = opts.theme ?? 'light';
  const btn = el(ctx, 'button', `pop-close-btn pop-close-btn--${theme}`);
  btn.type = 'button';
  btn.setAttribute('aria-label', '关闭');
  attachDataset(btn, opts.action ?? 'close', opts.dataset);

  if (opts.pin) btn.classList.add('pop-modal-pin-close');
  const plate = drawThemedPlate(ctx, btn, 'close', theme === 'dark' ? OFFSETS.s : OFFSETS.closeDark);
  const face = el(ctx, 'span', 'pop-close-face');
  face.append(iconImg(ctx, UI_ICONS.close, 'pop-close-icon'));
  plate.append(face);
  return btn;
}

const creditStarSources = (['#000000', '#FFFFFF'] as const).map(color =>
  'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
    `<svg viewBox="0 0 24 24" width="1em" height="1em" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><path d="M3.2 12V7.6L7.6 3.2H12M20.8 12V16.4L16.4 20.8H12" stroke="${color}" stroke-width="2.6" stroke-linecap="square" stroke-linejoin="miter"/><path d="M12 5.8L13.8 10.2L18.2 12L13.8 13.8L12 18.2L10.2 13.8L5.8 12L10.2 10.2Z" fill="${color}"/></svg>`));

export function creditStar(ctx: UiFactoryContext, tone: 'dark' | 'light', inline = false): HTMLImageElement {
  const icon = el(ctx, 'img', inline ? 'credit-star credit-star--inline' : 'credit-star');
  icon.src = creditStarSources[tone === 'dark' ? 0 : 1];
  icon.alt = '';
  icon.draggable = false;
  icon.setAttribute('aria-hidden', 'true');
  return icon;
}

export function creditAmount(ctx: UiFactoryContext, amount: string, tone: 'dark' | 'light'): HTMLElement {
  const root = el(ctx, 'span', 'credit-amount');
  root.append(creditStar(ctx, tone, true), amount);
  return root;
}

export function creditCopy(ctx: UiFactoryContext, tone: 'dark' | 'light', parts: readonly (string | number)[]) {
  return parts.map(part => typeof part === 'number' ? creditAmount(ctx, part.toLocaleString('en-US'), tone) : part);
}

/** 持有信用点胶囊（ClWCE）。 */
export function popCashCapsule(ctx: UiFactoryContext, amountText: string, className = ''): HTMLElement {
  const root = el(ctx, 'div', `pop-cash-capsule${className ? ` ${className}` : ''}`);
  const badge = el(ctx, 'span', 'pop-cash-badge');
  badge.append(creditStar(ctx, 'dark'));
  const value = el(ctx, 'span', 'pop-cash-value', amountText);
  ctx.draw(root, (w, h) => ({ markup: pathSvg(chamferPolygonPath(w, h, 11), COLORS.capsuleDark) }));
  const balance = el(ctx, 'span', 'credit-amount');
  balance.append(creditStar(ctx, 'light', true), value);
  root.append(badge, balance);
  return root;
}

export function popDivePlate(ctx: UiFactoryContext, node: HTMLElement, cut: number, fill: string,
  stroke: string = COLORS.darkStroke, strokeWidth: number = hud.plateStroke): HTMLElement {
  drawDivePlate(ctx, node, cut, fill, stroke, strokeWidth);
  return node;
}

export function popDiveCash(ctx: UiFactoryContext, amount: string): HTMLElement {
  const root = popDivePlate(ctx, el(ctx, 'div', 'pop-dive-cash'), hud.cashCut, COLORS.darkControl);
  const sign = el(ctx, 'span', 'pop-dive-cash-sign');
  sign.append(creditStar(ctx, 'light'));
  root.append(sign, el(ctx, 'span', 'pop-dive-cash-amount', amount));
  return root;
}

export interface PopProgressBarOptions {
  readonly variant: 'loading' | 'health';
  readonly ratio: number;
  readonly badgeText: string;
  readonly fillTone?: 'yellow' | 'cyan' | 'white' | 'magenta';
  readonly className?: string;
}

/**
 * 斜切进度条（ZxxjE 加载/功勋通栏进度条 & Z6v9k 水下耐久血条）。
 * 通过外层容器宽度百分比或 CSS 类控制比例，避免 HTML 内联 style 属性。
 */
export function popProgressBar(ctx: UiFactoryContext, opts: PopProgressBarOptions): HTMLElement {
  const clamped = Math.max(0, Math.min(1, opts.ratio));
  const tone = opts.fillTone ?? (opts.variant === 'loading' ? 'yellow' : clamped <= 0.5 ? 'magenta' : 'white');
  const root = el(
    ctx,
    'div',
    `pop-progress pop-progress--${opts.variant}${opts.className ? ` ${opts.className}` : ''}`,
  );

  if (opts.variant === 'health') {
    popDivePlate(ctx, root, hud.healthCut, COLORS.darkTrack, COLORS.darkCooldownStroke);
    root.dataset.fillTone = tone;
    const track = el(ctx, 'div', 'pop-health-track');
    const fill = el(ctx, 'div', 'pop-health-fill');
    fill.style.width = `${clamped * 100}%`;
    fill.dataset.full = String(clamped === 1);
    track.append(fill);
    const badge = el(ctx, 'div', 'pop-progress-badge', opts.badgeText);
    root.append(track, badge);
    return root;
  }
  const plate = drawProgressPlate(ctx, root, tone, clamped);
  plate.append(el(ctx, 'div', 'pop-progress-badge', opts.badgeText));
  return root;
}

/** Profile progress variants keep fill & badge layers separate so pure-graphic fill can animate cleanly. */
export function popMeritProgress(
  ctx: UiFactoryContext, ratio: number, badgeText: string, compact = false,
): HTMLElement {
  const clamped = Math.max(0, Math.min(1, ratio));
  const root = el(ctx, 'div', compact ? 'profile-merit profile-merit--compact' : 'profile-merit');
  root.setAttribute('role', 'progressbar');
  root.setAttribute('aria-label', '打捞功勋');
  root.setAttribute('aria-valuenow', String(Math.round(clamped * 100)));
  root.setAttribute('aria-valuetext', badgeText);
  drawMeritPlate(ctx, root, compact);
  const track = el(ctx, 'span', 'profile-merit-track');
  const fill = el(ctx, 'span', 'profile-merit-fill');
  fill.dataset.targetRatio = String(clamped);
  fill.style.width = `${(clamped * 100).toFixed(2)}%`;
  track.append(fill);
  root.append(track);
  if (!compact) root.append(el(ctx, 'span', 'profile-merit-badge-plate'));
  root.append(el(ctx, 'span', 'profile-merit-number', badgeText));
  return root;
}

/** 水下顶部时间框（cI3BL：240×64 左黑右黄斜切拼接，含双泡泡 O2 图标，无错位）。 */
export function popTopTimer(ctx: UiFactoryContext, timeText: string, lowOxygen = false): HTMLElement {
  const root = el(ctx, 'div', 'pop-timer');
  drawTimerPlate(ctx, root);
  const clock = el(ctx, 'span', 'pop-timer-clock', timeText);
  const o2 = el(ctx, 'div', 'pop-timer-o2');
  o2.append(iconImg(ctx, UI_ICONS.o2Bubbles, 'pop-timer-o2-icon', 'O2'));
  root.append(clock, o2);
  updateTopTimer(root, timeText, lowOxygen);
  return root;
}

export function updateTopTimer(root: HTMLElement, timeText: string, lowOxygen: boolean): void {
  const clock = root.querySelector('.pop-timer-clock')!;
  if (clock.textContent !== timeText) clock.textContent = timeText;
  root.dataset.lowOxygen = String(lowOxygen);
  root.classList.toggle('is-low', lowOxygen);
}

export interface PopSquareSlotOptions {
  readonly size?: 'bag' | 'hud' | 'result-success' | 'result-rescue';
  readonly theme?: PopTheme;
  readonly iconSrc?: string;
  readonly label?: string;
  readonly countText?: string;
  readonly keycap?: string;
  readonly selected?: boolean;
  readonly durabilityRatio?: number;
  readonly hudFace?: 'wing' | 'ready';
  readonly iconTint?: string;
  readonly action?: string;
  readonly dataset?: Record<string, string>;
}

/** 1:1 正方形格子（dkyl9 / 60×60 背包格 / 72×72 水下槽 / 104×104 & 128×128 结算格）。 */
export function popSquareSlot(ctx: UiFactoryContext, opts: PopSquareSlotOptions = {}): HTMLElement {
  const size = opts.size ?? 'hud';
  const theme = opts.theme ?? 'dark';
  const tag = opts.action ? 'button' : 'div';
  const node = el(
    ctx,
    tag,
    `pop-slot pop-slot--${size} pop-slot--${theme}${opts.selected ? ' is-selected' : ''}`,
  );
  if (tag === 'button') {
    (node as HTMLButtonElement).type = 'button';
    if (opts.label) node.setAttribute('aria-label', opts.label);
  }
  attachDataset(node, opts.action, opts.dataset);
  if (size === 'hud' && theme === 'dark') {
    const wing = opts.hudFace !== undefined;
    node.classList.add('pop-slot--dive');
    if (opts.hudFace) node.dataset.hudFace = opts.hudFace;
    popDivePlate(ctx, node, hud.slotCut, opts.hudFace === 'ready' ? COLORS.hazardYellow : COLORS.ink,
      wing ? COLORS.darkCooldownStroke : opts.selected ? COLORS.hazardYellow : COLORS.darkStroke);
  }
  if (opts.iconSrc) {
    const photo = opts.iconSrc.endsWith('.png');
    if (opts.iconTint && !photo) {
      const icon = el(ctx, 'span', 'pop-slot-icon pop-slot-icon--tinted');
      icon.style.maskImage = `url("${ctx.resolveUrl(opts.iconSrc)}")`;
      icon.style.backgroundColor = opts.iconTint;
      if (opts.label) icon.setAttribute('aria-label', opts.label);
      node.append(icon);
    } else node.append(iconImg(ctx, opts.iconSrc, photo ? 'pop-slot-icon pop-slot-icon--photo' : 'pop-slot-icon', opts.label ?? ''));
  }
  if (opts.keycap) {
    node.append(el(ctx, 'span', 'pop-slot-key', opts.keycap));
  }
  if (opts.countText) {
    node.append(el(ctx, 'span', 'pop-slot-count', opts.countText));
  }
  if (opts.durabilityRatio !== undefined) {
    const bar = el(ctx, 'span', 'pop-slot-bar');
    const barFill = el(ctx, 'span', 'pop-slot-bar-fill');
    barFill.style.width = `${(Math.max(0, Math.min(1, opts.durabilityRatio)) * 100).toFixed(1)}%`;
    bar.append(barFill);
    node.append(bar);
  }
  return node;
}

/** 侧边栏页签（VRsC1 未选中白底亮青错位 / G1Lkna 选中明黄底明黄错位）。 */
export function popSidebarTab(
  ctx: UiFactoryContext,
  opts: { readonly label: string; readonly selected?: boolean; readonly action?: string; readonly dataset?: Record<string, string> },
): HTMLButtonElement {
  const button = popButton(ctx, {
    label: opts.label,
    tier: 'm',
    variant: opts.selected ? 'selected' : 'default',
    action: opts.action,
    dataset: opts.dataset,
    className: 'pop-sidebar-tab',
  });
  button.setAttribute('aria-pressed', String(!!opts.selected));
  return button;
}

/** 翻页箭头钮（S1Hs3：52×52 纯白切角、无错位）。 */
export function popPagerButton(
  ctx: UiFactoryContext,
  direction: 'prev' | 'next',
  action?: string,
): HTMLButtonElement {
  return popButton(ctx, {
    label: '',
    ariaLabel: direction === 'prev' ? '上一页' : '下一页',
    tier: 'flat',
    variant: 'default',
    shadow: 'none',
    iconSrc: direction === 'prev' ? UI_ICONS.chevronLeft : UI_ICONS.chevronRight,
    action,
    className: 'pop-icon-only-btn pop-pager-btn',
  });
}

/** 展开折叠钮（u2usqc：52×52 + S 档 +6 亮青错位）。 */
export function popExpandButton(
  ctx: UiFactoryContext,
  expanded = false,
  action?: string,
): HTMLButtonElement {
  const button = popButton(ctx, {
    label: '',
    ariaLabel: '展开或折叠',
    tier: 's',
    variant: 'default',
    shadow: 'cyan',
    iconSrc: UI_ICONS.arrowExpand,
    action,
    className: `pop-icon-only-btn pop-expand-btn${expanded ? ' is-expanded' : ''}`,
  });
  button.setAttribute('aria-expanded', String(expanded));
  return button;
}

/** 筛选图标钮（zmLas：72×72 + +7 亮青错位 + 左上角青色切角装饰 + 漏斗 SVG）。 */
export function popFilterButton(ctx: UiFactoryContext, action?: string): HTMLButtonElement {
  const btn = popButton(ctx, {
    label: '',
    ariaLabel: '筛选',
    tier: 's',
    variant: 'default',
    shadow: 'cyan',
    iconSrc: UI_ICONS.filter,
    offset: OFFSETS.closeDark,
    action,
    className: 'pop-icon-only-btn pop-filter-btn',
  });
  const face = btn.querySelector('.pop-btn-face');
  if (face) face.prepend(el(ctx, 'span', 'pop-filter-corner'));
  return btn;
}

/** 潜能技能入口条（mmqHK：432×72 白底黑框 + +12 亮青错位 + 左侧切角框）。 */
export function popPotentialEntry(
  ctx: UiFactoryContext,
  label: string,
  action?: string,
  opts: { readonly equipped?: boolean } = {},
): HTMLButtonElement {
  const equipped = opts.equipped ?? true;
  const btn = popButton(ctx, {
    label,
    tier: 'l',
    variant: 'default',
    shadow: 'cyan',
    action,
    className: `pop-potential-entry${equipped ? '' : ' is-unequipped'}`,
  });
  const content = btn.querySelector('.pop-btn-content');
  if (content) {
    const iconBox = el(ctx, 'span', 'pop-potential-icon-box');
    const boxFill = equipped ? COLORS.hazardYellow : COLORS.darkTextMuted;
    ctx.draw(iconBox, (w, h) => plateFace(chamferPolygonPath(w, h, 0, CHAMFERS.s), boxFill, COLORS.ink, STROKES.detail));
    if (equipped) iconBox.append(iconImg(ctx, UI_ICONS.potentialSkillBolt, 'pop-potential-bolt'));
    content.prepend(iconBox);
    content.append(iconImg(ctx, UI_ICONS.chevronRight, 'pop-potential-arrow'));
  }
  return btn;
}

export interface PopPanelOptions {
  readonly theme?: PopTheme;
  readonly shadow?: PopShadowTone;
  readonly tier?: 'l' | 'modal';
  readonly title: string;
  readonly subtitle?: string;
  readonly headerAction?: HTMLElement;
  readonly halftone?: boolean;
  readonly closeAction?: string;
  readonly backAction?: string;
  readonly headerWedge?: readonly [top: number, bottom: number];
  readonly decorate?: Painter<string>;
  readonly className?: string;
}

/**
 * 切角大面板与顶栏压顶描边工厂：
 * 顶栏固定在内层 (0,0)，外层 6px 纯墨黑 / #475569 描边壳完整包裹顶栏与面板四角斜切，
 * 杜绝斜角露白缝；面板内严禁水平分割线。
 */
export function popPanel(ctx: UiFactoryContext, opts: PopPanelOptions): {
  readonly root: HTMLElement;
  readonly body: HTMLElement;
  readonly header: HTMLElement;
} {
  const theme = opts.theme ?? 'light';
  const tier = opts.tier ?? 'modal';
  const shadow = opts.shadow ?? (theme === 'light' ? 'cyan' : 'yellow');

  const root = el(
    ctx,
    'section',
    `pop-panel pop-panel--${theme} pop-panel--${tier} pop-shadow--${shadow}${opts.className ? ` ${opts.className}` : ''}`,
  );
  const plate = drawPanelPlate(ctx, root, shadow === 'none' ? null : OFFSETS[tier], opts, theme);

  const header = el(ctx, 'header', 'pop-panel-header');
  const titles = el(ctx, 'div', 'pop-panel-titles');
  titles.append(el(ctx, 'h2', 'pop-panel-title', opts.title));
  if (opts.subtitle) titles.append(el(ctx, 'span', 'pop-panel-subtitle', opts.subtitle));
  header.append(titles);

  const right = el(ctx, 'div', 'pop-panel-header-actions');
  if (opts.headerAction) right.append(opts.headerAction);
  if (opts.backAction) right.append(popBackButton(ctx, { action: opts.backAction }));
  if (opts.closeAction) right.append(popCloseButton(ctx, { theme, action: opts.closeAction, pin: true }));
  header.append(right);

  const body = el(ctx, 'div', 'pop-panel-body');
  plate.append(header, body);
  return { root, body, header };
}

export interface PopConfirmModalOptions {
  readonly theme?: PopTheme;
  readonly title: string;
  readonly subtitle?: string;
  readonly heading: string;
  readonly message: string;
  readonly confirmLabel?: string;
  readonly cancelLabel?: string;
  readonly confirmAction: string;
  readonly cancelAction: string;
  readonly showCancel?: boolean;
  readonly showClose?: boolean;
  readonly className?: string;
}

/** 浅色 / 深色通用确认弹窗（1:1 映射 Pencil G5hkjv & pd50u）。 */
export function popConfirmModal(ctx: UiFactoryContext, opts: PopConfirmModalOptions): HTMLElement {
  const theme = opts.theme ?? 'light';
  const { root, body } = popPanel(ctx, {
    theme,
    shadow: theme === 'light' ? 'cyan' : 'yellow',
    tier: 'modal',
    halftone: theme === 'light',
    title: opts.title,
    subtitle: opts.subtitle,
    closeAction: opts.showClose ? opts.cancelAction : undefined,
    className: `pop-confirm-modal${opts.className ? ` ${opts.className}` : ''}`,
  });

  root.dataset.modalKind = 'confirm';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', opts.title);
  const content = el(ctx, 'div', 'pop-confirm-content');
  const badgeWrap = el(ctx, 'div', `pop-warn-badge pop-warn-badge--${theme}`);
  const dark = theme === 'dark';
  ctx.drawPlate(badgeWrap, 'strokeless', {
    fill: dark ? COLORS.darkControl : COLORS.hazardYellow,
    border: dark ? COLORS.darkStroke : COLORS.ink,
    shadow: dark ? COLORS.hazardYellow : COLORS.accentCyan,
  }).append(el(ctx, 'span', 'pop-warn-mark', '!'));

  const copy = el(ctx, 'div', 'pop-confirm-copy');
  copy.append(
    el(ctx, 'h3', 'pop-confirm-heading', opts.heading),
    el(ctx, 'p', 'pop-confirm-message', opts.message),
  );
  content.append(badgeWrap, copy);

  const footer = el(ctx, 'footer', 'pop-confirm-footer');
  if (opts.showCancel !== false) {
    footer.append(popButton(ctx, {
      label: opts.cancelLabel ?? '取消',
      tier: 's',
      variant: theme === 'light' ? 'default' : 'dark-default',
      shadow: 'none',
      keycap: 'ESC',
      action: opts.cancelAction,
      className: 'pop-modal-cancel-btn',
    }));
  }
  footer.append(popButton(ctx, {
    label: opts.confirmLabel ?? '确认',
    tier: 'm',
    variant: theme === 'light' ? 'primary' : 'dark-primary',
    shadow: 'yellow',
    action: opts.confirmAction,
    className: 'pop-modal-confirm-btn',
  }));

  body.append(content, footer);
  return root;
}

/** 「该功能尚未完成」通用提示弹窗（支持传入模块名称）。 */
export function popUnfinishedModal(
  ctx: UiFactoryContext,
  opts: { readonly feature?: string; readonly theme?: PopTheme; readonly closeAction?: string } = {},
): HTMLElement {
  const base = PLACEHOLDERS.unfinishedNotice;
  const heading = opts.feature ? `${opts.feature}：${base.heading}` : base.heading;
  return popConfirmModal(ctx, {
    theme: opts.theme ?? 'light',
    title: base.title,
    heading,
    message: base.body,
    confirmLabel: '确认',
    confirmAction: opts.closeAction ?? 'close-modal',
    cancelAction: opts.closeAction ?? 'close-modal',
    showCancel: false,
    className: 'pop-unfinished-modal',
  });
}
