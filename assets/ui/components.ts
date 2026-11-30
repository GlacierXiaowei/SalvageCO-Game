import { PLACEHOLDERS, UI_ICONS, type ResourceResolver } from './registry.ts';
import { CHAMFERS, COLORS, OFFSETS, PROFILE_COLORS, PROFILE_LAYOUT, STROKES, UI_TIERS, chamferPolygonPath, type UiTier } from './tokens.ts';

// 双端公共组件工厂（1:1 映射 Pencil pZJ7i 浅色波普组件库 & e9Ow3 深色水下组件库）。
// 严格遵守 ForgeaX UI 白名单：禁止内联 <svg>、禁止内联 style=、禁止 on* 事件属性。

type VectorArtwork = { readonly markup: string; readonly stroke?: number };
type Painter<T> = (width: number, height: number, style: CSSStyleDeclaration) => T;
type LayeredArtwork = { readonly face: VectorArtwork; readonly shadow: VectorArtwork };

interface PlateOptions {
  readonly shadow?: string | ((style: CSSStyleDeclaration) => string);
  readonly offset?: (typeof OFFSETS)[keyof typeof OFFSETS];
  readonly fill?: string | ((style: CSSStyleDeclaration) => string);
  readonly border?: string;
  readonly outline?: (width: number, height: number, cut: number) => string;
  readonly decorate?: Painter<string>;
}

export interface UiFactoryContext {
  readonly doc: Document;
  readonly resolveUrl: ResourceResolver;
  readonly refresh: (node: HTMLElement) => void;
  readonly draw: (node: HTMLElement, painter: Painter<VectorArtwork>) => void;
  readonly drawLayered: (node: HTMLElement, offset: number, painter: Painter<LayeredArtwork>) => HTMLSpanElement;
  readonly drawPlate: (node: HTMLElement, tier: UiTier, opts?: PlateOptions) => HTMLElement;
}

export function createUiFactoryContext(doc: Document, resolveUrl: ResourceResolver) {
  const redraw = new Map<HTMLElement, () => void>();
  const observer = new ResizeObserver(entries => {
    for (const { target } of entries) redraw.get(target as HTMLElement)?.();
  });
  function vector(className: string) {
    const image = doc.createElement('img');
    image.alt = '';
    image.className = className;
    image.draggable = false;
    image.setAttribute('aria-hidden', 'true');
    return image;
  }
  function paint(image: HTMLImageElement, w: number, h: number, { markup, stroke = 0 }: VectorArtwork) {
    const bleed = Math.ceil(stroke / 2);
    const width = w + bleed * 2, height = h + bleed * 2;
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${-bleed} ${-bleed} ${width} ${height}">${markup}</svg>`;
    image.style.left = image.style.top = `${-bleed}px`;
    image.src = 'data:' + 'image/svg+xml,' + encodeURIComponent(svg);
  }
  function observe(node: HTMLElement, repaint: Painter<void>) {
    redraw.set(node, () => {
      const w = node.offsetWidth, h = node.offsetHeight;
      if (w && h) repaint(w, h, getComputedStyle(node));
    });
    observer.observe(node);
  }
  function draw(node: HTMLElement, painter: Painter<VectorArtwork>) {
    const image = vector('pop-vector');
    node.prepend(image);
    observe(node, (w, h, style) => paint(image, w, h, painter(w, h, style)));
  }
  function drawLayered(node: HTMLElement, offset: number, painter: Painter<LayeredArtwork>) {
    const shadow = vector('pop-shadow'), image = vector('pop-face-vector');
    const face = doc.createElement('span');
    face.className = 'pop-face';
    face.append(image);
    node.prepend(shadow, face);
    node.dataset.popLayered = 'true';
    node.style.setProperty('--fx-offset', `${offset}px`);
    observe(node, (w, h, style) => {
      const artwork = painter(w, h, style);
      paint(shadow, w, h, artwork.shadow);
      paint(image, w, h, artwork.face);
    });
    return face;
  }
  function drawPlate(node: HTMLElement, tier: UiTier, opts: PlateOptions = {}) {
    const art = UI_TIERS[tier];
    const { outline = chamferPolygonPath, decorate, fill = COLORS.white, border = COLORS.ink, shadow } = opts;
    const value = (color: string | ((style: CSSStyleDeclaration) => string), style: CSSStyleDeclaration) =>
      typeof color === 'string' ? color : color(style);
    node.classList.add(`pop-tier--${tier}`);
    const shape = (w: number, h: number) => outline(w, h, art.chamfer);
    const face: Painter<VectorArtwork> = (w, h, style) =>
      plateFace(shape(w, h), value(fill, style), border, art.baseStroke, decorate?.(w, h, style));
    if (shadow !== undefined) {
      return drawLayered(node, opts.offset ?? art.offset, (w, h, style) => ({
        face: face(w, h, style),
        shadow: plateShadow(shape(w, h), value(shadow, style), art.shadowStroke),
      }));
    }
    draw(node, face);
    return node;
  }
  return {
    doc, resolveUrl, draw, drawLayered, drawPlate,
    refresh(node: HTMLElement) { redraw.get(node)!(); },
    release(parent: HTMLElement) {
      for (const node of redraw.keys()) {
        if (!parent.contains(node)) continue;
        observer.unobserve(node);
        redraw.delete(node);
      }
    },
    dispose() {
      observer.disconnect();
      redraw.clear();
    },
  };
}

const css = (style: CSSStyleDeclaration, name: string) => style.getPropertyValue(`--fx-${name}`).trim();
const px = (style: CSSStyleDeclaration, name: string) => Number.parseFloat(css(style, name));
export const vectorPath = (d: string, fill: string, stroke = 'none', weight = 0) =>
  `<path d="${d}" fill="${fill}" stroke="${stroke}" stroke-width="${weight}" stroke-linejoin="bevel"/>`;
const pathSvg = vectorPath;

function plateFace(outline: string, fill: string, border: string, stroke: number, overlay = ''): VectorArtwork {
  const decoration = overlay
    ? `<clipPath id="face"><path d="${outline}"/></clipPath><g clip-path="url(#face)">${overlay}</g>`
    : '';
  return { stroke, markup: pathSvg(outline, fill) + decoration + pathSvg(outline, 'none', border, stroke) };
}

function plateShadow(outline: string, fill: string, stroke: number): VectorArtwork {
  return { stroke, markup: pathSvg(outline, fill, COLORS.ink, stroke) };
}

function drawThemedPlate(
  ctx: UiFactoryContext, node: HTMLElement, prefix: 'btn' | 'close' | 'panel',
  offset: number | null, decorate?: Painter<string>,
): HTMLElement {
  const outline = (w: number, h: number, style: CSSStyleDeclaration) =>
    chamferPolygonPath(w, h, px(style, `${prefix}-chamfer`));
  const face: Painter<VectorArtwork> = (w, h, style) =>
    plateFace(outline(w, h, style), css(style, `${prefix}-bg`), css(style, `${prefix}-border`),
      px(style, `${prefix}-stroke`), decorate?.(w, h, style));
  if (offset !== null) {
    return ctx.drawLayered(node, offset, (w, h, style) => ({
      face: face(w, h, style),
      shadow: plateShadow(outline(w, h, style), css(style, `${prefix}-shadow-bg`), px(style, `${prefix}-shadow-stroke`)),
    }));
  }
  ctx.draw(node, face);
  return node;
}

export type PopTheme = 'light' | 'dark';
export type PopButtonVariant = 'default' | 'selected' | 'primary' | 'dark-default' | 'dark-primary' | 'danger';
export type PopShadowTone = 'cyan' | 'yellow' | 'none';

function el<K extends keyof HTMLElementTagNameMap>(
  ctx: UiFactoryContext,
  tag: K,
  className = '',
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = ctx.doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function iconImg(ctx: UiFactoryContext, src: string, className = 'pop-icon', alt = ''): HTMLImageElement {
  const img = el(ctx, 'img', className);
  img.src = ctx.resolveUrl(src);
  img.alt = alt;
  img.decoding = 'async';
  return img;
}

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

  const name = opts.ariaLabel ?? (opts.keycap ? opts.label : '');
  if (name) btn.setAttribute('aria-label', name);
  const face = el(ctx, 'span', 'pop-btn-face');
  const hasWedge = variant === 'primary' || variant === 'dark-primary' || variant === 'danger';
  const plate = drawThemedPlate(ctx, btn, 'btn', tier === 'flat' || shadow === 'none' ? null : opts.offset ?? UI_TIERS[tier].offset,
    (w, h) => hasWedge ? pathSvg(
      `M${w - 52} 0 H${w} V${h} H${w - 66} Z`,
      variant === 'danger' ? COLORS.accentMagenta : COLORS.hazardYellow,
    ) : '',
  );

  const content = el(ctx, 'span', 'pop-btn-content');
  if (opts.iconSrc) content.append(iconImg(ctx, opts.iconSrc, 'pop-btn-icon'));
  if (opts.label) content.append(el(ctx, 'span', 'pop-btn-label', opts.label));
  if (opts.keycap) content.append(popKeycap(ctx, opts.keycap, 'dark'));
  face.append(content);

  if (hasWedge) {
    const wedge = el(ctx, 'span', 'pop-btn-wedge');
    wedge.append(iconImg(ctx, opts.wedgeIconSrc ?? UI_ICONS.check, 'pop-btn-wedge-icon'));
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

/** 持有现金胶囊（ClWCE：256×50 深灰切角底板 + 黄标 ¥ 框 + 凝缩数字）。 */
export function popCashCapsule(
  ctx: UiFactoryContext,
  amountText: string,
  className = '',
): HTMLElement {
  const root = el(ctx, 'div', `pop-cash-capsule${className ? ` ${className}` : ''}`);
  const badge = el(ctx, 'span', 'pop-cash-badge', '¥');
  const value = el(ctx, 'span', 'pop-cash-value', `¥ ${amountText}`);
  ctx.draw(root, (w, h) => ({ markup: pathSvg(chamferPolygonPath(w, h, 11), COLORS.capsuleDark) }));
  root.append(badge, value);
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

  const loading = opts.variant === 'loading';
  const colors = { yellow: COLORS.hazardYellow, cyan: COLORS.accentCyan, white: COLORS.white, magenta: COLORS.accentMagenta };
  const outline = (w: number, h: number) => chamferPolygonPath(w, h, loading ? CHAMFERS.l : CHAMFERS.xs);
  const face: Painter<VectorArtwork> = (w, h) => {
    const stroke = loading ? STROKES.panel : STROKES.detail;
    const pad = loading ? 12 : 5;
    const badgeX = w - (loading ? 156 : 73);
    const badgeY = loading ? 12 : 4;
    const badgeH = h - 2 * badgeY;
    const fillWidth = (badgeX - pad - (loading ? 16 : 10)) * clamped;
    const fillH = h - pad * 2;
    const tip = Math.min(loading ? 22 : 8, fillWidth / 2);
    const cut = Math.min(loading ? 11 : 4, fillWidth - tip, fillH);
    const fill = fillWidth > 0 ? pathSvg(
      `M${pad} ${pad} h${fillWidth} l${-tip} ${fillH} H${pad + cut} l${-cut} ${-cut} Z`,
      colors[tone],
    ) : '';
    return plateFace(outline(w, h), loading ? COLORS.white : COLORS.darkTrack,
      loading ? COLORS.ink : COLORS.darkCooldownStroke, stroke,
      fill + `<g transform="translate(${badgeX} ${badgeY})">${pathSvg(chamferPolygonPath(loading ? 138 : 68, badgeH, loading ? 10 : 5), COLORS.ink)}</g>`,
    );
  };
  const badge = el(ctx, 'div', 'pop-progress-badge', opts.badgeText);
  if (loading) {
    ctx.drawLayered(root, OFFSETS.l, (w, h, style) => ({
      face: face(w, h, style),
      shadow: plateShadow(outline(w, h), COLORS.accentCyan, STROKES.shadowL),
    })).append(badge);
  } else {
    ctx.draw(root, face);
    root.append(badge);
  }
  return root;
}

/** Profile progress variants share the normal vector face and keep text in the DOM. */
export function popMeritProgress(
  ctx: UiFactoryContext, ratio: number, badgeText: string, compact = false,
): HTMLElement {
  const root = el(ctx, 'div', compact ? 'profile-merit profile-merit--compact' : 'profile-merit');
  root.setAttribute('role', 'progressbar');
  root.setAttribute('aria-label', '打捞功勋');
  root.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
  root.setAttribute('aria-valuetext', badgeText);
  ctx.draw(root, (w, h) => {
    const pad = compact ? STROKES.shadowXs : OFFSETS.strokeless + 1;
    const stroke = compact ? STROKES.controlSm : (STROKES.control + STROKES.card) / 2;
    const maxFillWidth = w - pad * 2;
    const fillWidth = Math.round(maxFillWidth * ratio);
    const fillHeight = h - pad * 2;
    const tip = Math.min(compact ? CHAMFERS.xs : CHAMFERS.l, fillWidth / 2);
    const fill = fillWidth
      ? pathSvg(`M${pad} ${pad} h${fillWidth} l${-tip} ${fillHeight} H${pad} Z`, COLORS.hazardYellow)
      : '';
    const badge = compact ? '' : `<g transform="translate(${
      w - PROFILE_LAYOUT['reward-badge-right'] - PROFILE_LAYOUT['reward-badge-width']
    } ${PROFILE_LAYOUT['reward-badge-top']})">${pathSvg(chamferPolygonPath(
      PROFILE_LAYOUT['reward-badge-width'], PROFILE_LAYOUT['reward-badge-height'], CHAMFERS.xs,
    ), COLORS.ink)}</g>`;
    return plateFace(chamferPolygonPath(w, h, compact ? CHAMFERS.xs : CHAMFERS.s),
      compact ? PROFILE_COLORS.track : COLORS.white, COLORS.ink, stroke, fill + badge);
  });
  root.append(el(ctx, 'span', 'profile-merit-number', badgeText));
  return root;
}

/** 水下顶部时间框（cI3BL：240×64 左黑右黄斜切拼接，含双泡泡 O2 图标，无错位）。 */
export function popTopTimer(
  ctx: UiFactoryContext,
  timeText: string,
  lowOxygen = false,
): HTMLElement {
  const root = el(ctx, 'div', `pop-timer${lowOxygen ? ' is-low' : ''}`);
  ctx.draw(root, (w, h) => {
    const outline = chamferPolygonPath(w, h, 10);
    return {
      stroke: STROKES.control,
      markup: pathSvg(outline, COLORS.ink) +
        pathSvg(`M${w - 70} 0 H${w - 10} L${w} 10 V${h} H${w - 88} Z`, COLORS.hazardYellow) +
        pathSvg(outline, 'none', COLORS.ink, STROKES.control),
    };
  });
  const clock = el(ctx, 'span', 'pop-timer-clock', timeText);
  const o2 = el(ctx, 'div', 'pop-timer-o2');
  o2.append(iconImg(ctx, UI_ICONS.o2Bubbles, 'pop-timer-o2-icon', 'O2'));
  root.append(clock, o2);
  return root;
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
    attachDataset(node, opts.action, opts.dataset);
    if (opts.label) node.setAttribute('aria-label', opts.label);
  }
  if (opts.iconSrc) {
    node.append(iconImg(ctx, opts.iconSrc, 'pop-slot-icon', opts.label ?? ''));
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
export function popFilterButton(
  ctx: UiFactoryContext,
  action?: string,
): HTMLButtonElement {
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
  const plate = drawThemedPlate(ctx, root, 'panel', shadow === 'none' ? null : OFFSETS[tier], (w, h, style) => {
    const barHeight = px(style, 'panel-header-height');
    const [wedgeTop, wedgeEnd] = opts.headerWedge ?? [108, theme === 'light' ? 82 : 84];
    let halftone = '';
    if (opts.halftone) {
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 6; col++) {
          halftone += `<circle cx="${w - 132 + 2.4 + col * 15 + (row % 2) * 7.5}" cy="${214.4 + row * 13}" r="2.4" fill="${COLORS.ink}" opacity="0.12"/>`;
        }
      }
    }
    return halftone + (opts.decorate?.(w, h, style) ?? '') +
      pathSvg(`M0 0 H${w} V${barHeight} H0 Z`, css(style, 'panel-header-bg')) +
      pathSvg(`M0 0 H${wedgeTop} L${wedgeEnd} ${barHeight} H0 Z`, COLORS.hazardYellow);
  });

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
    subtitle: base.subtitle,
    heading,
    message: base.body,
    confirmLabel: '确认',
    confirmAction: opts.closeAction ?? 'close-modal',
    cancelAction: opts.closeAction ?? 'close-modal',
    showCancel: false,
    className: 'pop-unfinished-modal',
  });
}
