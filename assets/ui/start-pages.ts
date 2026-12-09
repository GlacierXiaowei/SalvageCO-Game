import { popCloseButton, popKeycap, vectorPath, type UiFactoryContext } from './components.ts';
import type { AudioSettings, SoundId } from '../../src/data/sounds.ts';
import { ZH } from '../../src/data/zh.ts';
import { PLACEHOLDERS, UI_ICONS } from './registry.ts';
import { CHAMFERS, COLORS, SETTINGS_SLIDER, SIZES, STROKES, chamferPolygonPath } from './tokens.ts';

export interface SettingsAudioControls {
  ready: Promise<void>;
  read(): AudioSettings;
  set(bus: keyof AudioSettings, volume: number): void;
}
type SettingsContext = UiFactoryContext & {
  audioControls: SettingsAudioControls;
  playSfx?: (id: SoundId) => void;
};

type StartOverlay = 'settings' | 'new' | 'exit';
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

const exitFrame = 'M22 0H0v36h22v-8H7V8h15Z';
const exitArrow = 'M0 9h17V0l15 13-15 13v-9H0Z';
const lightExitFrame = 'M0 0h24v10h-6V6H6v24h12v-4h6v10H0Z';
const lightExitArrow = 'M0 8h19V0l13 11-13 11v-8H0Z';

function vectorLayer(ctx: UiFactoryContext, className: string, markup: string): HTMLElement {
  const layer = element(ctx, 'span', className);
  layer.setAttribute('aria-hidden', 'true');
  ctx.draw(layer, () => ({ markup }));
  return layer;
}

function confirmCheck(): string {
  return shape('M9 16.17 4.83 12 3.41 13.41 9 19 21 7 19.59 5.59Z', ink);
}

export function renderStartPage(ctx: UiFactoryContext, hasSave: boolean): HTMLElement {
  const page = element(ctx, 'main', 'start-page');
  const title = element(ctx, 'header', 'start-title');
  const titleFace = ctx.drawPlate(title, 'l', {
    shadow: cyan,
    outline: (w, h) => chamferPolygonPath(w, h, CHAMFERS.titleTopRight, CHAMFERS.titleBottomLeft),
    decorate: w => headerBar(w, 36, CHAMFERS.titleTopRight, 112, 16, yellow)
      + dots(454, 128, 3, 6, 15, 12.75, 4.8, COLORS.halftoneDark)
      + shape('M32 142h210l-12 34H32Z', ink),
  });
  titleFace.append(
    element(ctx, 'h1', 'start-title-label', '深海回收公司'),
    element(ctx, 'span', 'start-title-english start-condensed', 'DEEPCLEANER'),
  );

  const menu = element(ctx, 'nav', 'start-menu');
  menu.setAttribute('aria-label', '主菜单');
  const enter = button(ctx, 'start-enter', 'menu-enter', hasSave ? '继续' : '开始');
  const enterFace = ctx.drawPlate(enter, 'l', {
    fill: ink, shadow: yellow,
    decorate: () => vectorPath('M388 3h75l18 18v96H368Z', yellow, ink, STROKES.control),
  });
  const enterDots = vectorLayer(ctx, 'start-enter-dots', dots(0, 0, 4, 7, 16, 13.6, 4.4, COLORS.halftoneWhite));
  const enterArrows = vectorLayer(ctx, 'start-enter-arrows', shape(rightArrow, ink)
    + translate(20, 0, shape(rightArrow, ink)));
  const emblem = element(ctx, 'span', 'start-enter-emblem');
  ctx.draw(emblem, () => ({
    stroke: STROKES.panel,
    markup: '<circle cx="48" cy="48" r="48" fill="' + yellow + '" stroke="' + ink + '" stroke-width="' + STROKES.panel + '"/>'
      + '<circle cx="48" cy="48" r="36" fill="none" stroke="' + ink + '" stroke-width="' + STROKES.control + '"/>'
      + shape('M37 31l26 17-26 17Z', ink),
  }));
  enterFace.append(
    enterDots, enterArrows, emblem,
    element(ctx, 'span', 'start-enter-label', hasSave ? '继续' : '开始'),
    element(ctx, 'span', 'start-enter-english start-condensed', hasSave ? 'CONTINUE' : 'START'),
    popKeycap(ctx, 'SPACE'),
  );

  const fresh = button(ctx, 'start-new', 'menu-new');
  const freshFace = ctx.drawPlate(fresh, 'l', {
    shadow: cyan,
    decorate: () => translate(16, 12, shape(chamferPolygonPath(SIZES.plateLogo, SIZES.plateLogo, 0, CHAMFERS.s), ink)),
  });
  freshFace.append(
    vectorLayer(ctx, 'start-new-plus', shape(plus, yellow)),
    vectorLayer(ctx, 'start-new-arrow', shape('M0 0h6l8 12-8 12H0l8-12Z', ink)),
    element(ctx, 'span', 'start-new-label', '新游戏'),
    element(ctx, 'span', 'start-new-english start-condensed', 'NEW GAME'),
  );

  const exit = button(ctx, 'start-small start-exit', 'menu-exit', '退出');
  const settings = button(ctx, 'start-small start-settings', 'menu-settings', '设置');
  const smallPlate = { shadow: cyan, decorate: () => shape('M0 0h20L0 20Z', yellow) };
  ctx.drawPlate(exit, 's', smallPlate).append(
    vectorLayer(ctx, 'start-exit-frame', shape(exitFrame, ink)),
    vectorLayer(ctx, 'start-exit-arrow', shape(exitArrow, ink)),
  );
  ctx.drawPlate(settings, 's', smallPlate).append(icon(ctx, UI_ICONS.settingsGear, 'start-settings-icon'));

  menu.append(enter, fresh, exit, settings);
  page.append(title, menu);
  return page;
}

function modal(ctx: UiFactoryContext, kind: StartOverlay) {
  const panel = element(ctx, 'section', 'start-dialog start-dialog--' + kind);
  const isSettings = kind === 'settings';
  const isExit = kind === 'exit';
  const title = isSettings ? '设置' : isExit ? '退出游戏' : '新游戏';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-label', title);

  if (!isSettings) panel.dataset.modalKind = 'confirm';

  const cut = isSettings ? CHAMFERS.settingsPanel : CHAMFERS.confirmPanel;
  const face = ctx.drawPlate(panel, 'modal', {
    shadow: cyan,
    outline: (w, h) => chamferPolygonPath(w, h, cut),
    decorate: width => {
      const bar = isSettings ? headerBar(width, 88, cut, 118, 28, yellow)
        : headerBar(width, 80, cut, 108, 26, isExit ? magenta : yellow);
      const pattern = isSettings ? dots(1106, 604, 3, 8, 16, 14, 5, COLORS.halftoneDialog)
        : dots(548, isExit ? 204 : 212, 3, 6, 15, 13, 4.8, COLORS.halftoneDialog);
      const symbol = isSettings
        ? '<g transform="translate(26 18.7) scale(1.833333)">' + shape(settingsGear, ink) + '</g>'
          + '<circle cx="48" cy="40" r="9" fill="' + yellow + '"/>'
        : isExit ? translate(24, 22, '<g transform="scale(.92 .94)">' + shape(lightExitFrame, white)
          + translate(8, 7, shape(lightExitArrow, white)) + '</g>')
          : translate(32, 27, shape('M11 0h6v11h11v6H17v11h-6V17H0v-6h11Z', ink));
      return bar + pattern + symbol;
    },
  });
  const header = element(ctx, 'header', 'start-dialog-heading');
  header.append(element(ctx, 'h2', 'start-dialog-title', title));
  face.append(header);
  return { panel, face };
}

function confirmation(ctx: UiFactoryContext, kind: 'new' | 'exit'): HTMLElement {
  const { panel, face } = modal(ctx, kind);
  const isExit = kind === 'exit';
  const warning = element(ctx, 'span', 'start-dialog-warning');
  ctx.drawPlate(warning, 'strokeless', { fill: yellow, shadow: cyan })
    .append(vectorLayer(ctx, 'start-dialog-warning-mark', shape('M28 14h8v22h-8Z M28 42h8v8h-8Z', ink)));
  face.append(
    warning,
    element(ctx, 'strong', 'start-dialog-message', isExit ? '确定要退出游戏吗？' : '确定要开始新游戏吗？'),
  );
  if (!isExit) face.append(element(ctx, 'p', 'start-dialog-detail', '当前存档进度将被覆盖'));

  const cancel = button(ctx, 'start-dialog-cancel', 'close-modal', '取消');
  ctx.drawPlate(cancel, 's').append(element(ctx, 'span', 'start-cancel-label', '取消'), popKeycap(ctx, 'ESC'));
  const accept = button(ctx, 'start-dialog-accept', isExit ? 'menu-exit-confirm' : 'menu-new-confirm');
  ctx.drawPlate(accept, 'm', {
    fill: ink, shadow: yellow,
    decorate: () => shape('M162 2h40l12 12v44h-66Z', isExit ? magenta : yellow),
  }).append(
    element(ctx, 'span', 'start-accept-label', isExit ? '确认退出' : '确认新游戏'),
    isExit ? vectorLayer(ctx, 'start-accept-exit', '<g transform="scale(.666667)">' + shape(lightExitFrame, white)
      + translate(12, 4.5, '<g transform="scale(1.03125 1.22727)">' + shape(lightExitArrow, white) + '</g>') + '</g>')
      : vectorLayer(ctx, 'start-accept-check', confirmCheck()),
  );
  face.append(cancel, accept);
  return panel;
}

const settingsTabIcons = [
  'M2 3h20v14H2Z M8 19h8v2H8Z',
  'M2 9h5l6-5v16l-6-5H2Z M16.5 7.5l2-2c2 2 3 4.2 3 6.5s-1 4.5-3 6.5l-2-2c1.5-1.5 2.2-3 2.2-4.5s-.7-3-2.2-4.5Z',
  'M12 2c-4.5 0-7 2.8-7 7v6c0 4.2 3.1 7 7 7s7-2.8 7-7V9c0-4.2-2.5-7-7-7Z M11 4.2v5.3H7.2c.1-3 1.6-4.9 3.8-5.3Z M13 4.2c2.2.4 3.7 2.3 3.8 5.3H13Z',
  'M1 5h22v14H1Z',
] as const;

function settingsTabs(ctx: UiFactoryContext, labels: readonly string[], select: (index: number) => void): HTMLElement {
  const tabs = element(ctx, 'aside', 'start-settings-tabs');
  const buttons = labels.map((label, index) => {
    const tab = element(ctx, 'button', 'start-control start-settings-tab');
    tab.type = 'button';
    tab.setAttribute('aria-pressed', String(index === 0));
    const isActive = () => tab.getAttribute('aria-pressed') === 'true';
    ctx.drawPlate(tab, 'm', {
      fill: () => isActive() ? yellow : white,
      shadow: () => isActive() ? yellow : cyan,
      decorate: () => translate(28, 18, `<path d="${settingsTabIcons[index]}" transform="scale(1.333333)" fill="${ink}" fill-rule="evenodd"/>`)
        + (isActive() ? shape('M212 22l12 12-12 12v-6l6-6-6-6Z', ink) : ''),
    }).append(element(ctx, 'span', 'start-settings-tab-label', label));
    return tab;
  });
  for (const [index, tab] of buttons.entries()) {
    tab.addEventListener('click', () => {
      if (tab.getAttribute('aria-pressed') === 'true') return;
      for (const candidate of buttons) {
        const pressed = String(candidate === tab);
        if (candidate.getAttribute('aria-pressed') === pressed) continue;
        candidate.setAttribute('aria-pressed', pressed);
        ctx.refresh(candidate);
      }
      select(index);
      (ctx as SettingsContext).playSfx?.('book-flip-2');
    });
  }
  tabs.append(...buttons);
  return tabs;
}

function settingRow(ctx: UiFactoryContext, name: string, control: HTMLElement): HTMLElement {
  const row = element(ctx, 'div', 'start-setting-row');
  ctx.drawPlate(row, 'm').append(element(ctx, 'span', 'start-setting-name', name), control);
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

const rectPath = (x: number, y: number, w: number, h: number) => `M${x} ${y}h${w}v${h}h${-w}Z`;

function drawSettingsSlider(ctx: UiFactoryContext, control: HTMLElement, position: () => { fill: number; thumb: number }) {
  const s = SETTINGS_SLIDER;
  ctx.draw(control, () => {
    const { fill, thumb } = position();
    return {
      stroke: STROKES.control,
      markup: vectorPath(rectPath(0, s.trackY, s.width, s.trackH), white, ink, STROKES.control)
        + shape(rectPath(s.inset, s.trackY + s.inset, fill, s.trackH - 2 * s.inset), yellow)
        + vectorPath(rectPath(thumb, s.thumbY, s.thumbW, s.thumbH), ink, white, STROKES.shadowXs)
        + shape(rectPath(thumb + (s.thumbW - s.markW) / 2, s.thumbY + (s.thumbH - s.markH) / 2,
          s.markW, s.markH), yellow)
        + translate(s.valueX, s.valueY, shape(chamferPolygonPath(s.valueW, s.valueH, CHAMFERS.fieldValue), ink)),
    };
  });
}

function volumeRow(ctx: SettingsContext, bus: keyof AudioSettings, label: string): HTMLElement {
  const control = element(ctx, 'div', 'start-setting-control start-setting-field');
  const input = element(ctx, 'input', 'start-setting-volume');
  const value = element(ctx, 'span', 'start-setting-field-value start-condensed');
  input.type = 'range';
  input.min = '0';
  input.max = '100';
  input.setAttribute('aria-label', label);
  drawSettingsSlider(ctx, control, () => {
    const { width, thumbW, inset } = SETTINGS_SLIDER;
    const ratio = input.valueAsNumber / 100;
    return { fill: (width - 2 * inset) * ratio, thumb: (width - thumbW) * ratio };
  });
  const refresh = () => {
    value.textContent = input.value + '%';
    input.setAttribute('aria-valuetext', value.textContent);
    ctx.refresh(control);
  };
  const sync = () => {
    input.value = String(Math.round(ctx.audioControls.read()[bus] * 100));
    refresh();
  };
  input.addEventListener('input', () => {
    ctx.audioControls.set(bus, input.valueAsNumber / 100);
    refresh();
  });
  control.append(input, value);
  sync();
  void ctx.audioControls.ready.then(sync);
  return settingRow(ctx, label, control);
}

function settingsPanel(ctx: SettingsContext): HTMLElement {
  const { panel, face } = modal(ctx, 'settings');
  const config = PLACEHOLDERS.settings;
  const close = popCloseButton(ctx, { action: 'close-modal', pin: true });
  close.classList.add('start-settings-close');
  face.append(close);

  const rows = element(ctx, 'div', 'start-settings-rows');
  const audioRows = element(ctx, 'div', 'start-settings-rows');
  audioRows.hidden = true;
  audioRows.append(volumeRow(ctx, 'music', ZH.musicVolume), volumeRow(ctx, 'sfx', ZH.sfxVolume));
  const tabs = settingsTabs(ctx, config.tabs, index => {
    rows.hidden = index === config.audioTab;
    audioRows.hidden = !rows.hidden;
  });
  const resolution = element(ctx, 'div', 'start-setting-control start-setting-step');
  const lower = placeholder(ctx, 'start-setting-stepper', '分辨率', '降低分辨率');
  const higher = placeholder(ctx, 'start-setting-stepper', '分辨率', '提高分辨率');
  const resolutionLabel = element(ctx, 'span', 'start-setting-resolution start-condensed', config.resolution);
  ctx.draw(lower, () => ({ markup: shape('M34 15v6l-6 5 6 5v6L22 26Z', white) }));
  ctx.draw(higher, () => ({ markup: shape('M22 15l12 11-12 11v-6l6-5-6-5Z', white) }));
  resolution.append(lower, resolutionLabel, higher);

  const field = placeholder(ctx, 'start-setting-control start-setting-field', '视野角度', '视野角度 ' + config.fieldOfView);
  drawSettingsSlider(ctx, field, () => ({
    fill: SETTINGS_SLIDER.fieldOfViewFill, thumb: SETTINGS_SLIDER.fieldOfViewThumbX,
  }));
  field.append(element(ctx, 'span', 'start-setting-field-value start-condensed', config.fieldOfView));

  const sync = element(ctx, 'button', 'start-control start-setting-control start-setting-sync');
  sync.type = 'button';
  sync.setAttribute('role', 'switch');
  sync.setAttribute('aria-label', '垂直同步');
  const syncValue = element(ctx, 'span', 'start-setting-sync-value');
  const syncThumb = element(ctx, 'span', 'start-setting-sync-thumb');
  syncThumb.setAttribute('aria-hidden', 'true');
  const setSync = (checked: boolean) => {
    sync.dataset.checked = String(checked);
    sync.setAttribute('aria-checked', String(checked));
    syncValue.textContent = checked ? config.verticalSync : '关';
  };
  setSync(config.verticalSync === '开');
  const syncFace = element(ctx, 'span', 'start-setting-sync-face');
  syncFace.append(syncThumb, syncValue);
  ctx.drawPlate(sync, 's', {
    fill: () => sync.dataset.checked === 'true' ? yellow : white,
  }).append(syncFace);
  sync.addEventListener('click', () => {
    setSync(sync.dataset.checked !== 'true');
    ctx.refresh(sync);
  });

  rows.append(
    settingRow(ctx, '显示模式', segments(ctx, config.displayModes, config.displayMode, '显示模式')),
    settingRow(ctx, '分辨率', resolution),
    settingRow(ctx, '视野角度', field),
    settingRow(ctx, '帧率上限', segments(ctx, config.frameRates, config.frameRate, '帧率上限')),
    settingRow(ctx, '垂直同步', sync),
  );

  const reset = button(ctx, 'start-settings-reset', 'menu-settings-reset');
  ctx.drawPlate(reset, 'm', { shadow: cyan }).append(
    icon(ctx, UI_ICONS.reset, 'start-settings-reset-icon'),
    element(ctx, 'span', 'start-settings-reset-label', '恢复默认'),
  );
  const apply = button(ctx, 'start-settings-apply', 'menu-settings-save');
  ctx.drawPlate(apply, 'm', {
    fill: ink, shadow: yellow,
    decorate: () => shape('M206 2h48l14 14v46h-78Z', yellow)
      + translate(218, 19, '<g transform="scale(1.166667 1)">' + confirmCheck() + '</g>'),
  }).append(element(ctx, 'span', 'start-settings-apply-label', '应用设置'));
  face.append(tabs, rows, audioRows, reset, apply);
  return panel;
}

export function renderStartOverlay(ctx: UiFactoryContext, kind: StartOverlay): HTMLElement {
  return kind === 'settings' ? settingsPanel(ctx as SettingsContext) : confirmation(ctx, kind);
}
