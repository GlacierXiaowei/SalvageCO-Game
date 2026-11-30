import type { ResourceResolver } from './registry.ts';
import { CHAMFERS, COLORS, OFFSETS, PROFILE_COLORS, STROKES, UI_TIERS, chamferPolygonPath, type UiTier } from './tokens.ts';

export { chamferPolygonPath } from './tokens.ts';

type VectorArtwork = { readonly markup: string; readonly stroke?: number };
export type Painter<T> = (width: number, height: number, style: CSSStyleDeclaration) => T;
type LayeredArtwork = { readonly face: VectorArtwork; readonly shadow: VectorArtwork };

interface PlateOptions {
  readonly shadow?: string | ((style: CSSStyleDeclaration) => string);
  readonly offset?: (typeof OFFSETS)[keyof typeof OFFSETS];
  readonly fill?: string | ((style: CSSStyleDeclaration) => string);
  readonly border?: string | ((style: CSSStyleDeclaration) => string);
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
      plateFace(shape(w, h), value(fill, style), value(border, style), art.baseStroke, decorate?.(w, h, style));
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

export function plateFace(outline: string, fill: string, border: string, stroke: number, overlay = ''): VectorArtwork {
  const decoration = overlay
    ? `<clipPath id="face"><path d="${outline}"/></clipPath><g clip-path="url(#face)">${overlay}</g>`
    : '';
  return { stroke, markup: pathSvg(outline, fill) + decoration + pathSvg(outline, 'none', border, stroke) };
}

function plateShadow(outline: string, fill: string, stroke: number): VectorArtwork {
  return { stroke, markup: pathSvg(outline, fill, COLORS.ink, stroke) };
}

export function drawThemedPlate(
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

export function el<K extends keyof HTMLElementTagNameMap>(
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

export function iconImg(ctx: UiFactoryContext, src: string, className = 'pop-icon', alt = ''): HTMLImageElement {
  const img = el(ctx, 'img', className);
  img.src = ctx.resolveUrl(src);
  img.alt = alt;
  img.decoding = 'async';
  return img;
}

export function drawButtonPlate(
  ctx: UiFactoryContext, button: HTMLElement, offset: number | null, wedgeColor?: string,
): HTMLElement {
  return drawThemedPlate(ctx, button, 'btn', offset,
    (w, h) => wedgeColor ? pathSvg(`M${w - 52} 0 H${w} V${h} H${w - 66} Z`, wedgeColor) : '');
}

export function drawProgressPlate(
  ctx: UiFactoryContext, root: HTMLElement, loading: boolean, tone: 'yellow' | 'cyan' | 'white' | 'magenta', clamped: number,
): HTMLElement {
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
  if (loading) {
    return ctx.drawLayered(root, OFFSETS.l, (w, h, style) => ({
      face: face(w, h, style),
      shadow: plateShadow(outline(w, h), COLORS.accentCyan, STROKES.shadowL),
    }));
  }
  ctx.draw(root, face);
  return root;
}

export function drawMeritPlate(ctx: UiFactoryContext, root: HTMLElement, compact: boolean) {
  ctx.draw(root, (w, h) => {
    const stroke = compact ? STROKES.controlSm : (STROKES.control + STROKES.card) / 2;
    return plateFace(chamferPolygonPath(w, h, compact ? CHAMFERS.xs : CHAMFERS.s),
      compact ? PROFILE_COLORS.track : COLORS.white, COLORS.ink, stroke);
  });
}

export function drawTimerPlate(ctx: UiFactoryContext, root: HTMLElement) {
  ctx.draw(root, (w, h) => {
    const outline = chamferPolygonPath(w, h, 10);
    return {
      stroke: STROKES.control,
      markup: pathSvg(outline, COLORS.ink) +
        pathSvg(`M${w - 70} 0 H${w - 10} L${w} 10 V${h} H${w - 88} Z`, COLORS.hazardYellow) +
        pathSvg(outline, 'none', COLORS.ink, STROKES.control),
    };
  });
}

export function drawPanelPlate(
  ctx: UiFactoryContext, root: HTMLElement, offset: number | null,
  opts: { readonly headerWedge?: readonly [number, number]; readonly halftone?: boolean; readonly decorate?: Painter<string> },
  theme: 'light' | 'dark',
): HTMLElement {
  return drawThemedPlate(ctx, root, 'panel', offset, (w, h, style) => {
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
}
