import { vectorPath, type UiFactoryContext } from './components.ts';
import { LOADING_PATTERNS, LOADING_STATUS } from './registry.ts';
import { COLORS, LOADING_LAYOUT, LOADING_THEMES, OFFSETS, STAGE, STROKES, chamferPolygonPath, type LoadingThemeId } from './tokens.ts';

const { patternCell, patternIcons } = LOADING_LAYOUT;

function createPattern(ctx: UiFactoryContext): HTMLElement {
  const pattern = ctx.doc.createElement('div');
  pattern.className = 'loading-page-pattern';
  pattern.setAttribute('aria-hidden', 'true');
  const tiles = patternIcons.map(icon => ({ ...icon, url: ctx.resolveUrl(LOADING_PATTERNS[icon.key]) }));
  for (let row = 0; row <= Math.ceil(STAGE.height / patternCell) + 2; row++) {
    for (let col = -2 + (row % 2); col <= Math.ceil(STAGE.width / patternCell); col += 2) {
      const diagonal = Math.floor(col / 2) + Math.floor(row / 2);
      const index = (4 + row % 2 - diagonal % 4) % 4;
      const { left, top, width, height, url } = tiles[index]!;
      const tile = ctx.doc.createElement('span');
      tile.className = 'loading-page-pattern-icon';
      tile.style.left = `${col * patternCell + left}px`;
      tile.style.top = `${row * patternCell + top}px`;
      tile.style.width = `${width}px`;
      tile.style.height = `${height}px`;
      tile.style.maskImage = `url("${url}")`;
      pattern.append(tile);
    }
  }
  return pattern;
}

export function renderLoadingPage(
  ctx: UiFactoryContext,
  theme: LoadingThemeId,
  status: string = LOADING_STATUS,
): { readonly element: HTMLElement; readonly setProgress: (value: number) => void; readonly setStatus: (text: string) => void } {
  const element = ctx.doc.createElement('section');
  element.className = 'loading-page';
  element.dataset.loadingTheme = theme;
  const palette = LOADING_THEMES[theme];
  element.style.setProperty('--fx-loading-page-bg', palette.bg);
  // 线稿 SVG 的 alpha 为 1/3，乘回三倍后由主题控制画布暗纹的最终透明度。
  element.style.setProperty('--fx-loading-page-pattern', `rgb(from ${palette.pattern} r g b / calc(alpha * 3))`);

  const label = ctx.doc.createElement('div');
  label.className = 'loading-page-label';
  const labelFace = ctx.drawLayered(label, OFFSETS.m, (w, h) => {
    const outline = chamferPolygonPath(w, h, LOADING_LAYOUT.labelCut);
    return {
      shadow: { stroke: STROKES.shadowM, markup: vectorPath(outline, COLORS.hazardYellow, COLORS.ink, STROKES.shadowM) },
      face: {
        stroke: STROKES.control,
        markup: vectorPath(outline, COLORS.ink, COLORS.ink, STROKES.control)
          + vectorPath(LOADING_LAYOUT.labelMark, COLORS.hazardYellow),
      },
    };
  });
  const statusText = ctx.doc.createElement('span');
  statusText.className = 'loading-page-label-text';
  statusText.textContent = status;
  labelFace.append(statusText);

  const meter = ctx.doc.createElement('div');
  meter.className = 'loading-page-meter';
  meter.setAttribute('role', 'progressbar');
  meter.setAttribute('aria-label', status);
  meter.setAttribute('aria-valuemin', '0');
  meter.setAttribute('aria-valuemax', '100');
  const meterFace = ctx.drawLayered(meter, OFFSETS.l, (w, h) => {
    const { meterCut, meterInset, meterBadgeLeft, meterBadgeWidth, meterBadgeCut } = LOADING_LAYOUT;
    const outline = chamferPolygonPath(w, h, meterCut);
    const badge = chamferPolygonPath(meterBadgeWidth, h - meterInset * 2, meterBadgeCut);
    return {
      shadow: { stroke: STROKES.shadowL, markup: vectorPath(outline, COLORS.accentCyan, COLORS.ink, STROKES.shadowL) },
      face: {
        stroke: STROKES.card,
        markup: vectorPath(outline, COLORS.white, COLORS.ink, STROKES.card)
          + `<g transform="translate(${w - meterBadgeLeft} ${meterInset})">${vectorPath(badge, COLORS.ink)}</g>`,
      },
    };
  });
  const fill = ctx.doc.createElement('span');
  fill.className = 'loading-page-meter-fill';
  const percentage = ctx.doc.createElement('span');
  percentage.className = 'loading-page-meter-value';
  percentage.setAttribute('aria-hidden', 'true');
  meterFace.append(fill, percentage);
  element.append(createPattern(ctx), label, meter);

  const win = ctx.doc.defaultView!;
  let target = 0;
  let displayed = 0;
  let followingFill = false;
  percentage.textContent = '0%';
  meter.setAttribute('aria-valuenow', '0');
  fill.style.setProperty('--fx-loading-progress', '0');

  function showPercentage(value: number): void {
    if (value === displayed) return;
    displayed = value;
    percentage.textContent = `${value}%`;
  }
  function followFill(): void {
    if (!fill.isConnected) { followingFill = false; return; }
    const width = Number.parseFloat(win.getComputedStyle(fill).width);
    const visible = Math.round(width * 100 / LOADING_LAYOUT.meterFillWidth);
    showPercentage(Math.max(displayed, Math.min(target, visible)));
    if (displayed < target) win.requestAnimationFrame(followFill);
    else followingFill = false;
  }
  function setProgress(value: number): void {
    target = Math.max(target, Math.round(value));
    if (meter.getAttribute('aria-valuenow') === String(target)) return;
    meter.setAttribute('aria-valuenow', String(target));
    fill.style.setProperty('--fx-loading-progress', String(target / 100));
    if (!fill.isConnected || !Number.parseFloat(win.getComputedStyle(fill).transitionDuration)) {
      showPercentage(target);
    } else if (!followingFill) {
      followingFill = true;
      win.requestAnimationFrame(followFill);
    }
  }
  function setStatus(text: string): void {
    statusText.textContent = text;
    meter.setAttribute('aria-label', text);
    ctx.refresh(label);
  }

  return { element, setProgress, setStatus };
}
