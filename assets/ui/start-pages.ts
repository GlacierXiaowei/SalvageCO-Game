import { TUTORIAL_COPY as copy } from '../../src/data/tutorial-copy.ts';
import { popCloseButton, popKeycap, vectorPath, type UiFactoryContext } from './components.ts';
import { plateFace } from './pop-plate.ts';
import type { AudioSettings, SoundId } from '../../src/data/sounds.ts';
import { ZH } from '../../src/data/zh.ts';
import type { GraphicsSettings, RenderShortSide } from './save-store.ts';
import { UI_ICONS } from './registry.ts';
import { CHAMFERS, COLORS, SETTINGS_SLIDER, SIZES, STROKES, chamferPolygonPath } from './tokens.ts';

export interface SettingsAudioControls {
  ready: Promise<void>;
  read(): AudioSettings;
  set(bus: keyof AudioSettings, volume: number): void;
  reset(): void;
}
export interface SettingsGraphicsControls {
  ready: Promise<void>;
  read(): GraphicsSettings;
  setRenderShortSide(value: RenderShortSide): void;
  reset(): void;
}
type SettingsContext = UiFactoryContext & {
  audioControls: SettingsAudioControls;
  graphicsControls: SettingsGraphicsControls;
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
  exit.hidden = true;
  exit.style.display = 'none';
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

  if (isExit) panel.dataset.modalKind = 'confirm';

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
  face.append(warning);
  if (isExit) {
    face.append(element(ctx, 'strong', 'start-dialog-message', '确定要退出游戏吗？'));
  } else {
    const close = popCloseButton(ctx, { action: 'close-modal', pin: true });
    close.classList.add('start-settings-close');
    const body = element(ctx, 'div', 'start-dialog-message');
    for (const line of [copy.normalDescription, copy.fastDescription, copy.skipHint]) {
      body.append(element(ctx, 'div', 'start-dialog-detail', line));
    }
    face.querySelector('.start-dialog-heading')!.append(close);
    const row = element(ctx, 'div', 'start-mode-body');
    row.append(warning, body);
    face.append(row);
    const choices = element(ctx, 'div', 'start-mode-choices');
    for (const [mode, label] of [['normal', copy.normal], ['fast', copy.fast]] as const) {
      const choice = button(ctx, 'start-dialog-cancel', 'menu-new-confirm', label);
      choice.dataset.mode = mode;
      ctx.drawPlate(choice, 'm', { shadow: cyan }).append(element(ctx, 'span', 'start-cancel-label', label));
      choices.append(choice);
    }
    face.append(choices);
    return panel;
  }

  const cancel = button(ctx, 'start-dialog-cancel', 'close-modal', '取消');
  ctx.drawPlate(cancel, 's').append(element(ctx, 'span', 'start-cancel-label', '取消'), popKeycap(ctx, 'ESC'));
  const accept = button(ctx, 'start-dialog-accept', 'menu-exit-confirm');
  ctx.drawPlate(accept, 'm', {
    fill: ink, shadow: yellow,
    decorate: () => shape('M162 2h40l12 12v44h-66Z', magenta),
  }).append(
    element(ctx, 'span', 'start-accept-label', '确认退出'),
    vectorLayer(ctx, 'start-accept-exit', '<g transform="scale(.666667)">' + shape(lightExitFrame, white)
      + translate(12, 4.5, '<g transform="scale(1.03125 1.22727)">' + shape(lightExitArrow, white) + '</g>') + '</g>'),
  );
  face.append(cancel, accept);
  return panel;
}

const settingsTabIcons = [
  settingsGear,
  'M2 3h20v14H2Z M8 19h8v2H8Z',
  'M2 9h5l6-5v16l-6-5H2Z M16.5 7.5l2-2c2 2 3 4.2 3 6.5s-1 4.5-3 6.5l-2-2c1.5-1.5 2.2-3 2.2-4.5s-.7-3-2.2-4.5Z',
  'M1 5h22v14H1Z',
  'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm-1 5h2v2.5h-2V7Zm0 4h2v6h-2v-6Z',
] as const;

const STUDIO_LOGO_PATHS = [
  'M2.944 67.44v-33.24q0-.162 .026-.322 .026-.161 .078-.314 .052-.154 .127-.298 .076-.143 .174-.273l12.391-16.38q.239-.317 .583-.518 .343-.201 .737-.256 .394-.055 .779 .046 .385 .1 .702 .34 .055 .042 .107 .087 .052 .045 .101 .094 .049 .049 .094 .101 .045 .051 .087 .106l12.39 16.38q.098 .13 .174 .273 .075 .144 .127 .298 .052 .153 .078 .314 .026 .16 .026 .322v21.78q0 .398-.152 .765-.152 .368-.434 .649-.281 .282-.649 .434-.367 .152-.765 .152-.398 0-.765-.152-.368-.152-.649-.434-.282-.281-.434-.649-.152-.367-.152-.765v-21.78h2l-1.595 1.207-12.39-16.38 1.595-1.207 1.595 1.207-12.391 16.38-1.595-1.207h2v33.24q0 .398-.152 .765-.152 .368-.434 .649-.281 .282-.649 .434-.367 .152-.765 .152-.398 0-.765-.152-.368-.152-.649-.434-.281-.281-.434-.649-.152-.367-.152-.765z',
  'M22.969 26.262l16.702-23.52q.23-.324 .567-.536 .337-.211 .729-.278 .392-.066 .78 .022 .388 .089 .712 .319 .003 .002 .006 .004 .003 .002 .005 .004 .003 .002 .006 .004 .002 .002 .005 .004l13.868 10.128q.19 .139 .343 .319 .153 .18 .26 .39 .107 .211 .162 .44 .055 .23 .055 .466v43.572q0 .398-.152 .765-.152 .368-.434 .649-.281 .282-.649 .434-.367 .152-.765 .152-.398 0-.765-.152-.368-.152-.649-.434-.281-.281-.434-.649-.152-.367-.152-.765v-43.572h2l-1.179 1.615-13.868-10.128 1.179-1.615 1.631 1.158-16.701 23.52q-.231 .324-.568 .536-.336 .211-.729 .278-.392 .066-.78-.022-.388-.089-.712-.319-.324-.231-.536-.568-.211-.336-.278-.729-.066-.392 .022-.78 .089-.388 .319-.712z',
  'M53.24 20.46q0-1.2 1.115-.75l23.635 9.498q1.116 .45 1.116 1.65v37.44q0 1.2-1.116 .75l-23.635-9.498q-1.115-.45-1.115-1.65z',
] as const;

const ABOUT_RESOURCES = [
  ['游戏引擎', 'ForgeAX 天工引擎 v0.4.19（Apache 2.0）'],
  ['界面字体', 'Barlow Condensed（SIL OFL 1.1）'],
  ['部分音效', 'Kenney RPG Audio / Sci-Fi Sounds（CC0 1.0，Kenney.nl）'],
] as const;

function aboutCard(ctx: UiFactoryContext, className = ''): HTMLElement {
  const card = element(ctx, 'section', 'start-about-card' + (className ? ' ' + className : ''));
  ctx.draw(card, (w, h) => plateFace(chamferPolygonPath(w, h, CHAMFERS.m), white, ink, STROKES.control));
  return card;
}

function aboutBadge(ctx: UiFactoryContext, label: string, accent: 'yellow' | 'cyan'): HTMLElement {
  const badge = element(ctx, 'span', 'start-about-badge start-about-badge--' + accent, label);
  ctx.draw(badge, (w, h) => ({ markup: shape(chamferPolygonPath(w, h, CHAMFERS.xs), ink) }));
  return badge;
}

function buildAboutRows(ctx: UiFactoryContext): HTMLElement {
  const rows = element(ctx, 'div', 'start-settings-rows start-settings-about');
  rows.hidden = true;

  const studioCard = aboutCard(ctx, 'start-about-card--studio');
  const logo = element(ctx, 'span', 'start-about-logo');
  logo.setAttribute('aria-hidden', 'true');
  ctx.draw(logo, () => ({ markup: STUDIO_LOGO_PATHS.map(d => shape(d, ink)).join('') }));
  const studioText = element(ctx, 'div', 'start-about-studio-body');
  studioText.append(
    aboutBadge(ctx, '制作', 'yellow'),
    element(ctx, 'strong', 'start-about-studio-title', "Glacier's Studio   冰川工作室"),
  );
  studioCard.append(logo, studioText);

  const aiCard = aboutCard(ctx);
  aiCard.append(
    aboutBadge(ctx, 'AI 素材声明', 'yellow'),
    element(
      ctx,
      'p',
      'start-about-copy',
      '所有背景音乐使用 Google Flow Music（Lyria 3.5）付费会员额度生成，依据相应服务条款适用于本作商业与展示用途。',
    ),
  );

  const ossCard = aboutCard(ctx);
  const list = element(ctx, 'div', 'start-about-list');
  for (const [category, detail] of ABOUT_RESOURCES) {
    const item = element(ctx, 'div', 'start-about-resource-row');
    item.append(
      element(ctx, 'span', 'start-about-resource-label', category),
      element(ctx, 'span', 'start-about-resource-detail', detail),
    );
    list.append(item);
  }
  ossCard.append(aboutBadge(ctx, '开源与外部资源', 'cyan'), list);

  rows.append(studioCard, aiCard, ossCard);
  return rows;
}

const RENDER_SCALE_OPTIONS: readonly { readonly value: RenderShortSide; readonly label: string }[] = [
  { value: 720, label: '720P' },
  { value: 1080, label: '1080P' },
  { value: 0, label: '无上限' },
];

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
  control.addEventListener('settings-reset', sync);
  sync();
  void ctx.audioControls.ready.then(sync);
  return settingRow(ctx, label, control);
}

function renderScaleRow(ctx: SettingsContext): HTMLElement {
  const control = element(ctx, 'div', 'start-setting-control start-setting-segmented');
  control.setAttribute('role', 'group');
  control.setAttribute('aria-label', '渲染分辨率');
  const buttons = RENDER_SCALE_OPTIONS.map(option => {
    const btn = element(ctx, 'button', 'start-setting-option', option.label);
    btn.type = 'button';
    btn.dataset.renderShortSide = String(option.value);
    btn.setAttribute('aria-pressed', 'false');
    btn.addEventListener('click', () => {
      if (btn.getAttribute('aria-pressed') === 'true') return;
      ctx.graphicsControls?.setRenderShortSide(option.value);
      sync();
      ctx.playSfx?.('ui-btn-release');
    });
    return btn;
  });
  const sync = () => {
    const current = ctx.graphicsControls?.read().renderShortSide ?? 1080;
    for (const [index, btn] of buttons.entries()) {
      btn.setAttribute('aria-pressed', String(RENDER_SCALE_OPTIONS[index].value === current));
    }
  };
  control.append(...buttons);
  control.addEventListener('settings-reset', sync);
  sync();
  void ctx.graphicsControls?.ready.then(sync);
  return settingRow(ctx, '渲染分辨率', control);
}

export function syncTutorialToggle(ctx: UiFactoryContext, sync: HTMLElement, checked: boolean) {
  if (sync.dataset.checked === String(checked)) return;
  sync.dataset.checked = String(checked);
  sync.setAttribute('aria-checked', String(checked));
  sync.querySelector('.start-setting-sync-value')!.textContent = checked ? '开' : '关';
  ctx.refresh(sync);
}

function settingsPanel(ctx: SettingsContext, skip: boolean): HTMLElement {
  const { panel, face } = modal(ctx, 'settings');
  const close = popCloseButton(ctx, { action: 'close-modal', pin: true });
  close.classList.add('start-settings-close');
  face.append(close);

  const gameRows = element(ctx, 'div', 'start-settings-rows');
  const sync = button(ctx, 'start-setting-control start-setting-sync', 'set-skip-tutorial', copy.skip);
  sync.setAttribute('role', 'switch');
  const syncFace = element(ctx, 'span', 'start-setting-sync-face');
  const thumb = element(ctx, 'span', 'start-setting-sync-thumb');
  thumb.setAttribute('aria-hidden', 'true');
  syncFace.append(thumb, element(ctx, 'span', 'start-setting-sync-value'));
  ctx.drawPlate(sync, 's', {
    fill: () => sync.dataset.checked === 'true' ? yellow : white,
  }).append(syncFace);
  syncTutorialToggle(ctx, sync, skip);
  gameRows.append(settingRow(ctx, copy.skip, sync));

  const displayRows = element(ctx, 'div', 'start-settings-rows');
  displayRows.hidden = true;
  displayRows.append(renderScaleRow(ctx));
  const audioRows = element(ctx, 'div', 'start-settings-rows');
  audioRows.hidden = true;
  audioRows.append(volumeRow(ctx, 'music', ZH.musicVolume), volumeRow(ctx, 'sfx', ZH.sfxVolume));
  const keyRows = element(ctx, 'div', 'start-settings-rows start-settings-keys');
  keyRows.hidden = true;
  const bindings = [
    ['移动', 'W', 'A', 'S', 'D'], ['上浮 / 下潜', 'Space', 'C'], ['加速', 'Shift'],
    ['主动潜能', 'E'], ['交互', 'F'], ['拾取', 'F'],
    ['全部拾取', 'G'], ['背包', 'I', 'Tab'], ['检视', 'Y'], ['开关夜视仪', 'N'],
    ['换弹', 'R'], ['菜单', 'Esc'],
  ];
  for (const [label, ...keys] of bindings) {
    const caps = element(ctx, 'span', 'start-settings-keycaps');
    caps.append(...keys.map(key => popKeycap(ctx, key)));
    keyRows.append(settingRow(ctx, label, caps));
  }
  const aboutRows = buildAboutRows(ctx);
  const tabs = settingsTabs(ctx, [copy.game, '画面', '音频', '按键', '关于'], index => {
    gameRows.hidden = index !== 0;
    displayRows.hidden = index !== 1;
    audioRows.hidden = index !== 2;
    keyRows.hidden = index !== 3;
    aboutRows.hidden = index !== 4;
    reset.hidden = index === 0 || index === 3 || index === 4;
    reset.style.display = reset.hidden ? 'none' : '';
  });
  const reset = button(ctx, 'start-settings-reset', 'menu-settings-reset');
  ctx.drawPlate(reset, 'm', { shadow: cyan }).append(
    icon(ctx, UI_ICONS.reset, 'start-settings-reset-icon'),
    element(ctx, 'span', 'start-settings-reset-label', '恢复默认'),
  );
  reset.hidden = true;
  reset.style.display = 'none';
  face.append(tabs, gameRows, displayRows, audioRows, keyRows, aboutRows, reset);
  return panel;
}

export function renderStartOverlay(ctx: UiFactoryContext, kind: StartOverlay, skip = false): HTMLElement {
  return kind === 'settings' ? settingsPanel(ctx as SettingsContext, skip) : confirmation(ctx, kind);
}
