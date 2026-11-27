import { popKeycap, vectorPath, type UiFactoryContext } from './components.ts';
import { PLACEHOLDERS, UI_ICONS } from './registry.ts';
import { CHAMFERS, COLORS, OFFSETS, STROKES, chamferPolygonPath } from './tokens.ts';

type StartOverlay = 'settings' | 'new' | 'exit';
type PlateOptions = {
  readonly cut: number;
  readonly lowerCut?: number;
  readonly fill?: string;
  readonly stroke?: number;
  readonly shadow?: readonly [color: string, offset: number, stroke: number];
  readonly topCut?: number;
};

const ink = COLORS.ink;
const white = COLORS.white;
const yellow = COLORS.hazardYellow;
const cyan = COLORS.accentCyan;
const magenta = COLORS.accentMagenta;

const translate = (x: number, y: number, content: string) =>
  '<g transform="translate(' + x + ' ' + y + ')">' + content + '</g>';
const shape = (d: string, fill: string) => vectorPath(d, fill);

function dots(x: number, y: number, rows: number, columns: number, dx: number, dy: number, diameter: number, fill: string): string {
  const radius = diameter / 2;
  let markup = '';
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const cx = x + radius + (column + row % 2 / 2) * dx;
      const cy = y + radius + row * dy;
      markup += '<circle cx="' + cx + '" cy="' + cy + '" r="' + radius + '" fill="' + fill + '"/>';
    }
  }
  return markup;
}

function paintPlate(
  ctx: UiFactoryContext,
  node: HTMLElement,
  opts: PlateOptions,
  decorate: (width: number, height: number) => string = () => '',
): void {
  ctx.draw(node, (width, height) => {
    const stroke = opts.stroke ?? STROKES.control;
    const silhouette = chamferPolygonPath(width, height, opts.cut, opts.lowerCut);
    const outline = opts.topCut === undefined ? silhouette : chamferPolygonPath(width, height, opts.topCut);
    const [shadowColor, offset, shadowStroke] = opts.shadow ?? ['', 0, 0];
    const shadow = opts.shadow
      ? translate(offset, offset, vectorPath(silhouette, shadowColor, ink, shadowStroke))
      : '';
    return {
      stroke,
      offset,
      markup: shadow + vectorPath(silhouette, opts.fill ?? white, ink, stroke)
        + decorate(width, height) + vectorPath(outline, 'none', ink, stroke),
    };
  });
}

function element<K extends keyof HTMLElementTagNameMap>(ctx: UiFactoryContext, tag: K, className: string, value?: string): HTMLElementTagNameMap[K] {
  const node = ctx.doc.createElement(tag);
  node.className = className;
  if (value !== undefined) node.textContent = value;
  return node;
}

function button(ctx: UiFactoryContext, className: string, action: string, label?: string): HTMLButtonElement {
  const node = element(ctx, 'button', 'start-control ' + className);
  node.type = 'button';
  node.dataset.uiAction = action;
  if (label) node.setAttribute('aria-label', label);
  return node;
}

function placeholder(ctx: UiFactoryContext, className: string, feature: string, label?: string): HTMLButtonElement {
  const node = button(ctx, className, 'unfinished', label);
  node.dataset.feature = feature;
  return node;
}

function icon(ctx: UiFactoryContext, source: string, className: string): HTMLImageElement {
  const node = element(ctx, 'img', className);
  node.alt = '';
  node.src = ctx.resolveUrl(source);
  node.draggable = false;
  return node;
}

function headerBar(width: number, height: number, cut: number, block: number, slant: number, color: string): string {
  return shape('M0 0 H' + (width - cut) + ' L' + width + ' ' + cut + ' V' + height + ' H0 Z', ink)
    + shape('M0 0 H' + block + ' L' + (block - slant) + ' ' + height + ' H0 Z', color);
}

const rightArrow = 'M0 0 H8 L20 18 L8 36 H0 L12 18 Z';
const plus = 'M10 0h8v10h10v8H18v10h-8V18H0v-8h10Z';
const settingsGear = 'M19.14 12.94c.04-.3.06-.61.06-.94s-.02-.64-.06-.94l2.02-1.58c.18-.14.23-.41.11-.62l-1.91-3.31c-.12-.21-.37-.29-.59-.21l-2.39.96c-.5-.38-1.04-.7-1.63-.94l-.36-2.54c-.03-.24-.24-.42-.49-.42h-3.8c-.25 0-.46.18-.49.42l-.36 2.54c-.59.24-1.13.56-1.63.94l-2.39-.96c-.22-.08-.47 0-.59.21L2.73 8.86c-.12.21-.07.48.11.62l2.02 1.58c-.04.3-.06.61-.06.94s.02.64.06.94l-2.02 1.58c-.18.14-.23.41-.11.62l1.91 3.31c.12.21.37.29.59.21l2.39-.96c.5.38 1.04.7 1.63.94l.36 2.54c.03.24.24.42.49.42h3.8c.25 0 .46-.18.49-.42l.36-2.54c.59-.24 1.13-.56 1.63-.94l2.39.96c.22.08.47 0 .59-.21l1.91-3.31c.12-.21.07-.48-.11-.62Z';

function exitMark(dark = false): string {
  return dark
    ? shape('M38 18H16v36h22v-8H23V26h15Z M24 32h17v-9l15 13-15 13v-9H24Z', ink)
    : shape('M0 0h24v10h-6V6H6v24h12v-4h6v10H0Z M8 15h19V7l13 11-13 11v-8H8Z', white);
}

function confirmCheck(): string {
  return shape('M9 16.17 4.83 12 3.41 13.41 9 19 21 7 19.59 5.59Z', ink);
}

export function renderStartPage(ctx: UiFactoryContext, hasSave: boolean): HTMLElement {
  const page = element(ctx, 'main', 'start-page');
  const title = element(ctx, 'header', 'start-title');
  paintPlate(ctx, title, {
    cut: 28, lowerCut: 22, topCut: 18, stroke: STROKES.panel,
    shadow: [cyan, OFFSETS.l, STROKES.shadowL],
  }, width => headerBar(width, 36, 28, 112, 16, yellow)
    + dots(454, 128, 3, 6, 15, 12.75, 4.8, '#171B281E')
    + shape('M32 142h210l-12 34H32Z', ink));
  title.append(
    element(ctx, 'h1', 'start-title-label', '深海回收公司'),
    element(ctx, 'span', 'start-title-english start-condensed', 'DEEPCLEANER'),
  );

  const menu = element(ctx, 'nav', 'start-menu');
  menu.setAttribute('aria-label', '主菜单');
  const enter = button(ctx, 'start-enter', 'menu-enter', hasSave ? '继续' : '开始');
  paintPlate(ctx, enter, {
    cut: 24, lowerCut: 18, fill: ink, stroke: STROKES.card, shadow: [yellow, 10, STROKES.shadowL],
  }, () => dots(232, 18, 4, 7, 16, 13.6, 4.4, '#FFFFFF1A')
    + vectorPath('M388 2h72l22 22v94H368Z', yellow, ink, STROKES.control)
    + translate(404, 26, shape(rightArrow, ink))
    + translate(424, 26, shape(rightArrow, ink)));
  const emblem = element(ctx, 'span', 'start-enter-emblem');
  ctx.draw(emblem, () => ({
    stroke: STROKES.panel,
    markup: '<circle cx="48" cy="48" r="48" fill="' + yellow + '" stroke="' + ink + '" stroke-width="' + STROKES.panel + '"/>'
      + '<circle cx="48" cy="48" r="36" fill="none" stroke="' + ink + '" stroke-width="' + STROKES.control + '"/>'
      + shape('M37 31l26 17-26 17Z', ink),
  }));
  enter.append(
    emblem,
    element(ctx, 'span', 'start-enter-label', hasSave ? '继续' : '开始'),
    element(ctx, 'span', 'start-enter-english start-condensed', hasSave ? 'CONTINUE' : 'START'),
    popKeycap(ctx, 'SPACE'),
  );

  const fresh = button(ctx, 'start-new', 'menu-new');
  paintPlate(ctx, fresh, {
    cut: 18, lowerCut: CHAMFERS.m, stroke: STROKES.card, shadow: [cyan, 8, STROKES.card],
  }, () => shape('M16 12h50v50H16Z', ink) + translate(27, 23, shape(plus, yellow))
    + shape('M342 25h6l8 12-8 12h-6l8-12Z', ink));
  fresh.append(
    element(ctx, 'span', 'start-new-label', '新游戏'),
    element(ctx, 'span', 'start-new-english start-condensed', 'NEW GAME'),
  );

  const exit = button(ctx, 'start-small start-exit', 'menu-exit', '退出');
  const settings = button(ctx, 'start-small start-settings', 'menu-settings', '设置');
  const smallPlate = { cut: 12, stroke: STROKES.card, shadow: [cyan, 10, STROKES.shadowM] } as const;
  const corner = shape('M0 0h20L0 20Z', yellow);
  paintPlate(ctx, exit, smallPlate, () => corner + exitMark(true));
  paintPlate(ctx, settings, smallPlate, () => corner);
  settings.append(icon(ctx, UI_ICONS.settingsGear, 'start-settings-icon'));

  menu.append(enter, fresh, exit, settings);
  page.append(title, menu);
  return page;
}

function modal(ctx: UiFactoryContext, kind: StartOverlay): HTMLElement {
  const panel = element(ctx, 'section', 'start-dialog start-dialog--' + kind);
  const isSettings = kind === 'settings';
  const isExit = kind === 'exit';
  const title = isSettings ? '设置' : isExit ? '退出游戏' : '新游戏';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-label', title);

  paintPlate(ctx, panel, {
    cut: isSettings ? 28 : 24, stroke: STROKES.panel,
    shadow: [cyan, OFFSETS.modal, STROKES.shadowL],
  }, width => {
    const bar = isSettings ? headerBar(width, 88, 28, 118, 28, yellow)
      : headerBar(width, 80, 24, 108, 26, isExit ? magenta : yellow);
    const pattern = isSettings ? dots(1106, 604, 3, 8, 16, 14, 5, '#171B2816')
      : dots(548, isExit ? 204 : 212, 3, 6, 15, 13, 4.8, '#171B2816');
    const symbol = isSettings
      ? '<g transform="translate(26 18.7) scale(1.833333)">' + shape(settingsGear, ink) + '</g>'
        + '<circle cx="48" cy="40" r="9" fill="' + yellow + '"/>'
      : isExit ? translate(24, 22, '<g transform="scale(.92 .94)">' + exitMark() + '</g>')
        : translate(32, 27, shape('M11 0h6v11h11v6H17v11h-6V17H0v-6h11Z', ink));
    return bar + pattern + symbol;
  });
  const header = element(ctx, 'header', 'start-dialog-heading');
  header.append(
    element(ctx, 'h2', 'start-dialog-title', title),
    element(ctx, 'span', 'start-dialog-english start-condensed', isSettings ? 'SETTINGS' : isExit ? 'EXIT' : 'NEW GAME'),
  );
  panel.append(header);
  return panel;
}

function confirmation(ctx: UiFactoryContext, kind: 'new' | 'exit'): HTMLElement {
  const panel = modal(ctx, kind);
  const isExit = kind === 'exit';
  const warning = element(ctx, 'span', 'start-dialog-warning');
  paintPlate(ctx, warning, { cut: 12, fill: yellow, shadow: [cyan, OFFSETS.xs, 0] }, () =>
    shape('M28 14h8v22h-8Z M28 42h8v8h-8Z', ink));
  panel.append(
    warning,
    element(ctx, 'strong', 'start-dialog-message', isExit ? '确定要退出游戏吗？' : '确定要开始新游戏吗？'),
  );
  if (!isExit) panel.append(element(ctx, 'p', 'start-dialog-detail', '当前存档进度将被覆盖'));

  const cancel = button(ctx, 'start-dialog-cancel', 'close-modal', '取消');
  paintPlate(ctx, cancel, { cut: CHAMFERS.m });
  cancel.append(element(ctx, 'span', 'start-cancel-label', '取消'), popKeycap(ctx, 'ESC'));
  const accept = button(ctx, 'start-dialog-accept', isExit ? 'menu-exit-confirm' : 'menu-new-confirm');
  paintPlate(ctx, accept, { cut: CHAMFERS.m, fill: ink, shadow: [yellow, OFFSETS.s, STROKES.shadowS] }, () =>
    shape('M162 2h40l12 12v44h-66Z', isExit ? magenta : yellow)
    + (isExit ? translate(160, 18, '<g transform="scale(.75 .666667)">' + exitMark() + '</g>')
      : translate(170, 18, confirmCheck())));
  accept.append(element(ctx, 'span', 'start-accept-label', isExit ? '确认退出' : '确认新游戏'));
  panel.append(cancel, accept);
  return panel;
}

const settingsTabIcons = [
  'M2 3h20v14H2Z M8 19h8v2H8Z',
  'M2 9h5l6-5v16l-6-5H2Z M16.5 7.5l2-2c2 2 3 4.2 3 6.5s-1 4.5-3 6.5l-2-2c1.5-1.5 2.2-3 2.2-4.5s-.7-3-2.2-4.5Z',
  'M12 2c-4.5 0-7 2.8-7 7v6c0 4.2 3.1 7 7 7s7-2.8 7-7V9c0-4.2-2.5-7-7-7Z M11 4.2v5.3H7.2c.1-3 1.6-4.9 3.8-5.3Z M13 4.2c2.2.4 3.7 2.3 3.8 5.3H13Z',
  'M1 5h22v14H1Z',
] as const;

function settingsTab(ctx: UiFactoryContext, label: string, index: number): HTMLElement {
  const active = index === 0;
  const tab = active
    ? element(ctx, 'span', 'start-settings-tab start-settings-tab--active')
    : placeholder(ctx, 'start-settings-tab', label);
  if (active) tab.setAttribute('aria-current', 'true');
  paintPlate(ctx, tab, {
    cut: CHAMFERS.m, fill: active ? ink : white, shadow: active ? [yellow, OFFSETS.closeDark, STROKES.shadowM] : undefined,
  }, () => translate(28, 20, '<path d="' + settingsTabIcons[index]
    + '" transform="scale(1.333333)" fill="' + (active ? yellow : ink) + '" fill-rule="evenodd"/>')
    + (active ? shape('M212 24l12 12-12 12v-6l6-6-6-6Z', yellow) : ''));
  tab.append(element(ctx, 'span', 'start-settings-tab-label', label));
  return tab;
}

function settingRow(ctx: UiFactoryContext, name: string, control: HTMLElement, focused = false): HTMLElement {
  const row = element(ctx, 'div', 'start-setting-row');
  paintPlate(ctx, row, {
    cut: CHAMFERS.m, shadow: focused ? [cyan, OFFSETS.s, STROKES.shadowM] : undefined,
  });
  row.append(element(ctx, 'span', 'start-setting-name', name), control);
  return row;
}

function segments(ctx: UiFactoryContext, options: readonly string[], active: string, group: string): HTMLElement {
  const control = element(ctx, 'div', 'start-setting-control start-setting-segments');
  control.setAttribute('role', 'group');
  control.setAttribute('aria-label', group);
  for (const option of options) {
    const segment = placeholder(ctx, 'start-setting-segment', group + ' ' + option);
    segment.setAttribute('aria-pressed', String(option === active));
    segment.textContent = option;
    control.append(segment);
  }
  return control;
}

function settingsPanel(ctx: UiFactoryContext): HTMLElement {
  const panel = modal(ctx, 'settings');
  const config = PLACEHOLDERS.settings;
  const close = button(ctx, 'start-settings-close', 'close-modal', '关闭');
  paintPlate(ctx, close, { cut: OFFSETS.s, shadow: [cyan, OFFSETS.closeDark, STROKES.shadowS] });
  close.append(icon(ctx, UI_ICONS.close, 'start-settings-close-icon'));
  panel.append(close);

  const tabs = element(ctx, 'aside', 'start-settings-tabs');
  tabs.append(...config.tabs.map((label, index) => settingsTab(ctx, label, index)));
  const rows = element(ctx, 'div', 'start-settings-rows');
  const resolution = element(ctx, 'div', 'start-setting-control start-setting-step');
  const lower = placeholder(ctx, 'start-setting-stepper', '分辨率', '降低分辨率');
  const higher = placeholder(ctx, 'start-setting-stepper', '分辨率', '提高分辨率');
  const resolutionLabel = element(ctx, 'span', 'start-setting-resolution start-condensed', config.resolution);
  ctx.draw(lower, () => ({ markup: shape('M34 15v6l-6 5 6 5v6L22 26Z', white) }));
  ctx.draw(higher, () => ({ markup: shape('M22 15l12 11-12 11v-6l6-5-6-5Z', white) }));
  resolution.append(lower, resolutionLabel, higher);

  const field = placeholder(ctx, 'start-setting-control start-setting-field', '视野角度', '视野角度 ' + config.fieldOfView);
  ctx.draw(field, () => ({
    stroke: STROKES.control,
    markup: vectorPath('M0 17h320v18H0Z', white, ink, STROKES.control)
      + shape('M4 21h176v10H4Z', yellow)
      + vectorPath('M168 8h26v36h-26Z', ink, white, 2)
      + shape('M177 16h4v16h-4Z', yellow)
      + translate(340, 2, shape(chamferPolygonPath(88, 48, 8), ink)),
  }));
  field.append(element(ctx, 'span', 'start-setting-field-value start-condensed', config.fieldOfView));

  const sync = placeholder(ctx, 'start-setting-control start-setting-sync', '垂直同步', '垂直同步 ' + config.verticalSync);
  paintPlate(ctx, sync, { cut: CHAMFERS.s, fill: yellow }, () => shape('M80 8h62v36H80Z', ink)
    + shape('M104 17h4v18h-4Z M114 17h4v18h-4Z', white));
  sync.append(element(ctx, 'span', 'start-setting-sync-value', config.verticalSync));

  rows.append(
    settingRow(ctx, '显示模式', segments(ctx, config.displayModes, config.displayMode, '显示模式'), true),
    settingRow(ctx, '分辨率', resolution),
    settingRow(ctx, '视野角度', field),
    settingRow(ctx, '帧率上限', segments(ctx, config.frameRates, config.frameRate, '帧率上限')),
    settingRow(ctx, '垂直同步', sync),
  );

  const reset = button(ctx, 'start-settings-reset', 'menu-settings-reset');
  paintPlate(ctx, reset, { cut: CHAMFERS.m });
  reset.append(
    icon(ctx, UI_ICONS.reset, 'start-settings-reset-icon'),
    element(ctx, 'span', 'start-settings-reset-label', '恢复默认'),
  );
  const apply = button(ctx, 'start-settings-apply', 'menu-settings-save');
  paintPlate(ctx, apply, { cut: CHAMFERS.m, fill: ink, shadow: [yellow, 8, STROKES.shadowM] }, () =>
    shape('M206 2h48l14 14v46h-78Z', yellow) + translate(218, 19, '<g transform="scale(1.166667 1)">' + confirmCheck() + '</g>'));
  apply.append(element(ctx, 'span', 'start-settings-apply-label', '应用设置'));
  panel.append(tabs, rows, reset, apply);
  return panel;
}

export function renderStartOverlay(ctx: UiFactoryContext, kind: StartOverlay): HTMLElement {
  return kind === 'settings' ? settingsPanel(ctx) : confirmation(ctx, kind);
}
