import type { UiFactoryContext } from './components.ts';
import { LOADING_PATTERNS, LOADING_STATUS } from './registry.ts';
import { COLORS, LOADING_THEMES, OFFSETS, STAGE, STROKES, chamferPolygonPath, type LoadingThemeId } from './tokens.ts';

// NQIuJ > 45° 暗纹。四个 SVG 以墨线外缘裁切，偏移保留画板中 64px 格内的原位置。
const PATTERN_CELL = 113;
const PATTERN_ICONS = [
  { key: 'helm', left: -28, top: -28, width: 56, height: 56 },
  { key: 'chest', left: -24.9167, top: -20.9167, width: 49.8333, height: 43.1667 },
  { key: 'oxygen', left: -12.9167, top: -27.5833, width: 25.8333, height: 52.5 },
  { key: 'wreck', left: -26.6667, top: -23.5833, width: 53.3333, height: 49.8333 },
] as const;

function createPattern(ctx: UiFactoryContext): HTMLElement {
  const pattern = ctx.doc.createElement('div');
  pattern.className = 'loading-page-pattern';
  pattern.setAttribute('aria-hidden', 'true');
  const tiles = PATTERN_ICONS.map(icon => ({ ...icon, url: ctx.resolveUrl(LOADING_PATTERNS[icon.key]) }));
  for (let row = 0; row <= Math.ceil(STAGE.height / PATTERN_CELL) + 2; row++) {
    for (let col = -2 + (row % 2); col <= Math.ceil(STAGE.width / PATTERN_CELL); col += 2) {
      const diagonal = Math.floor(col / 2) + Math.floor(row / 2);
      const index = (4 + row % 2 - diagonal % 4) % 4;
      const { left, top, width, height, url } = tiles[index]!;
      const tile = ctx.doc.createElement('span');
      tile.className = 'loading-page-pattern-icon';
      tile.style.left = `${col * PATTERN_CELL + left}px`;
      tile.style.top = `${row * PATTERN_CELL + top}px`;
      tile.style.width = `${width}px`;
      tile.style.height = `${height}px`;
      tile.style.maskImage = `url("${url}")`;
      pattern.append(tile);
    }
  }
  return pattern;
}

const shape = (d: string, fill: string, stroke = 0) =>
  `<path d="${d}" fill="${fill}" stroke="${COLORS.ink}" stroke-width="${stroke}" stroke-linejoin="bevel"/>`;

export function renderLoadingPage(
  ctx: UiFactoryContext,
  theme: LoadingThemeId,
  status: string = LOADING_STATUS,
): { readonly element: HTMLElement; readonly setProgress: (value: number) => void } {
  const element = ctx.doc.createElement('section');
  element.className = 'loading-page';
  element.dataset.loadingTheme = theme;
  const palette = LOADING_THEMES[theme];
  element.style.setProperty('--fx-loading-page-bg', palette.bg);
  // 线稿 SVG 的 alpha 为 1/3，乘回三倍后由主题控制画布暗纹的最终透明度。
  element.style.setProperty('--fx-loading-page-pattern', `rgb(from ${palette.pattern} r g b / calc(alpha * 3))`);

  const label = ctx.doc.createElement('div');
  label.className = 'loading-page-label';
  ctx.draw(label, (w, h) => {
    const d = chamferPolygonPath(w, h, 12);
    return {
      stroke: STROKES.control,
      offset: OFFSETS.m,
      markup: `<g transform="translate(${OFFSETS.m} ${OFFSETS.m})">${shape(d, COLORS.hazardYellow, STROKES.shadowM)}</g>`
        + shape(d, COLORS.ink, STROKES.control)
        + shape('M2 2 H32 L22 52 H12 L2 42 Z', COLORS.hazardYellow),
    };
  });
  const statusText = ctx.doc.createElement('span');
  statusText.className = 'loading-page-label-text';
  statusText.textContent = status;
  label.append(statusText);

  const meter = ctx.doc.createElement('div');
  meter.className = 'loading-page-meter';
  meter.setAttribute('role', 'progressbar');
  meter.setAttribute('aria-label', status);
  meter.setAttribute('aria-valuemin', '0');
  meter.setAttribute('aria-valuemax', '100');
  ctx.draw(meter, (w, h) => {
    const d = chamferPolygonPath(w, h, 16);
    return {
      stroke: STROKES.card,
      offset: OFFSETS.l,
      markup: `<g transform="translate(${OFFSETS.l} ${OFFSETS.l})">${shape(d, COLORS.accentCyan, STROKES.shadowL)}</g>`
        + shape(d, COLORS.white, STROKES.card)
        + `<g transform="translate(${w - 156} 12)">${shape(chamferPolygonPath(138, h - 24, 10), COLORS.ink)}</g>`,
    };
  });
  const fill = ctx.doc.createElement('span');
  fill.className = 'loading-page-meter-fill';
  const percentage = ctx.doc.createElement('span');
  percentage.className = 'loading-page-meter-value';
  percentage.setAttribute('aria-hidden', 'true');
  meter.append(fill, percentage);
  element.append(createPattern(ctx), label, meter);

  function setProgress(value: number): void {
    const rounded = Math.round(value);
    fill.style.setProperty('--fx-loading-progress', String(value / 100));
    const next = String(rounded);
    if (meter.getAttribute('aria-valuenow') !== next) {
      meter.setAttribute('aria-valuenow', next);
      percentage.textContent = `${next}%`;
    }
  }
  setProgress(0);
  return { element, setProgress };
}
