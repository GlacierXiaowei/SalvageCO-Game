import { DECK_ORDER, type Deck } from '../../src/logic/minimap.ts';
import { popButton, popCloseButton } from './components.ts';
import { createDiveMapLayer, deckPoint, fitDeck } from './dive-map-layer.ts';
import type { DiveMapFog } from './dive-map-fog.ts';
import type { GuideView, State } from './guide-view.ts';
import { iconImg } from './pop-plate.ts';
import { EXPLORE_MAP_DECKS, UI_ICONS } from './registry.ts';
import { DIVE_MAP as layout, DIVE_MAP_VIEW as config } from './tokens.ts';

function clampCenter(center: number, mapSize: number, viewSize: number, scale: number) {
  const halfMap = mapSize / 2;
  const travel = (Math.max(0, (mapSize * scale - viewSize) / 2) + config.panMargin) / scale;
  return Math.max(halfMap - travel, Math.min(halfMap + travel, center));
}

export function createDiveExploreMap({ uiCtx, slot, show, el }: Pick<GuideView, 'uiCtx' | 'slot' | 'show' | 'el'>, fog: DiveMapFog) {
  const panel = slot('dive-map');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-label', '探索地图');
  const title = el('h2', 'dive-map-title', '探索地图');
  const close = popCloseButton(uiCtx, { theme: 'dark', action: 'close-map' });
  const viewport = el('div', 'dive-map-viewport');
  const layer = createDiveMapLayer(uiCtx, viewport, 'screen', fog);

  const tabs = el('div', 'dive-map-tabs');
  const tabButtons = DECK_ORDER.map(deck => {
    const button = popButton(uiCtx, { label: deck, tier: 's', variant: 'dark-default' });
    button.dataset.deck = deck;
    button.hidden = true;
    button.addEventListener('click', () => selectDeck(deck));
    return button;
  });
  tabs.append(...tabButtons);

  const zoomControls = el('div', 'dive-map-zoom');
  const plus = popButton(uiCtx, { label: '+', ariaLabel: '放大', tier: 'flat', variant: 'dark-default' });
  const minus = popButton(uiCtx, { label: '−', ariaLabel: '缩小', tier: 'flat', variant: 'dark-default' });
  const rail = el('div', 'dive-map-zoom-rail');
  const track = el('span', 'dive-map-zoom-track');
  const thumb = el('span', 'dive-map-zoom-thumb');
  const slider = el('input', 'dive-map-slider');
  slider.type = 'range';
  slider.min = '0';
  slider.max = '1';
  slider.step = 'any';
  slider.setAttribute('aria-label', '缩放');
  rail.append(track, thumb, slider);
  zoomControls.append(plus, rail, minus);

  const actions = el('div', 'dive-map-actions');
  const overview = popButton(uiCtx, { label: '全览', tier: 's', variant: 'dark-default' });
  const locate = popButton(uiCtx, { label: '我的位置', tier: 's', variant: 'dark-default' });
  actions.append(overview, locate);

  const legend = el('ul', 'dive-map-screen-legend');
  const legendRows = [
    ['当前位置', UI_ICONS.minimapPlayerArrow],
    ['未开宝箱', UI_ICONS.minimapChestClosed],
    ['已开宝箱', UI_ICONS.minimapChestOpened],
    ['怪物', UI_ICONS.minimapMonsterDot],
    ['已探舱室', null],
  ] as const;
  for (const [label, src] of legendRows) {
    const row = el('li');
    row.append(src ? iconImg(uiCtx, src) : el('span', 'dive-map-room-swatch'), el('span', '', label));
    legend.append(row);
  }
  panel.append(title, close, viewport, tabs, zoomControls, actions, legend);

  const midX = layout.viewWidth / 2, midY = layout.viewHeight / 2;
  let state: State | null = null;
  let deck: Deck = 'L0';
  const unlocked = new Set<Deck>();
  let chartRun: number | undefined;
  let markCount = 0;
  let lastZoom = NaN;
  let zoom = 1, centerX = 0, centerY = 0;
  let drag: { id: number; x: number; y: number } | null = null;
  const scale = () => fitDeck(deck, layout.viewWidth, layout.viewHeight) * zoom;

  function paint() {
    if (!state?.chart || !unlocked.has(deck)) return;
    const factor = scale();
    const map = EXPLORE_MAP_DECKS[deck];
    centerX = clampCenter(centerX, map.width, layout.viewWidth, factor);
    centerY = clampCenter(centerY, map.height, layout.viewHeight, factor);
    layer.paint(state, state.chart, deck, factor, midX - centerX * factor, midY - centerY * factor);
    if (zoom === lastZoom) return;
    lastZoom = zoom;
    const progress = Math.log(zoom) / Math.log(config.zoomMax);
    slider.value = String(progress);
    thumb.style.top = `${(1 - progress) * (layout.zoomTrack - layout.zoomThumb)}px`;
    plus.disabled = zoom >= config.zoomMax;
    minus.disabled = zoom <= 1;
  }

  function selectDeck(next: Deck) {
    if (!state?.chart || !unlocked.has(next)) return;
    deck = next;
    tabButtons.forEach((button, index) => {
      const selected = String(DECK_ORDER[index] === deck);
      if (button.getAttribute('aria-pressed') === selected) return;
      button.setAttribute('aria-pressed', selected);
      uiCtx.refresh(button);
    });
    layer.sync(state, state.chart, deck);
    resetView();
  }

  function resetView() {
    const map = EXPLORE_MAP_DECKS[deck];
    zoom = 1;
    centerX = map.width / 2;
    centerY = map.height / 2;
    paint();
  }

  function setZoom(next: number, x = midX, y = midY) {
    if (!state || !unlocked.has(deck)) return;
    const previous = scale();
    zoom = Math.min(config.zoomMax, Math.max(1, next));
    const change = 1 / previous - 1 / scale();
    centerX += (x - midX) * change;
    centerY += (y - midY) * change;
    paint();
  }

  overview.addEventListener('click', resetView);
  locate.addEventListener('click', () => {
    if (!state?.chart || locate.disabled) return;
    selectDeck(state.chart.deck);
    const point = deckPoint(deck, state.position[0], state.position[2]);
    zoom = config.focusZoom;
    centerX = point.x;
    centerY = point.y;
    paint();
  });
  plus.addEventListener('click', () => setZoom(zoom * config.zoomStep));
  minus.addEventListener('click', () => setZoom(zoom / config.zoomStep));
  slider.addEventListener('input', () => setZoom(config.zoomMax ** Number(slider.value)));

  viewport.addEventListener('wheel', event => {
    if (!unlocked.size) return;
    event.preventDefault();
    if (event.deltaY === 0) return;
    const bounds = viewport.getBoundingClientRect();
    setZoom(zoom * config.wheelStep ** -Math.sign(event.deltaY),
      (event.clientX - bounds.left) * layout.viewWidth / bounds.width,
      (event.clientY - bounds.top) * layout.viewHeight / bounds.height);
  }, { passive: false });

  viewport.addEventListener('pointerdown', event => {
    if (event.button !== 0 || drag || !unlocked.size) return;
    drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
    viewport.setPointerCapture(event.pointerId);
    viewport.dataset.dragging = 'true';
  });
  viewport.addEventListener('pointermove', event => {
    if (drag?.id !== event.pointerId) return;
    const bounds = viewport.getBoundingClientRect();
    centerX -= (event.clientX - drag.x) * layout.viewWidth / bounds.width / scale();
    centerY -= (event.clientY - drag.y) * layout.viewHeight / bounds.height / scale();
    drag.x = event.clientX;
    drag.y = event.clientY;
    paint();
  });
  function endDrag() {
    if (drag && viewport.hasPointerCapture(drag.id)) viewport.releasePointerCapture(drag.id);
    drag = null;
    delete viewport.dataset.dragging;
  }
  viewport.addEventListener('lostpointercapture', endDrag);

  return (next: State | null) => {
    const opening = !state && next;
    state = next;
    show('dive-map', !!next);
    if (!next) {
      layer.hide();
      endDrag();
      return;
    }
    const { chart } = next;
    const restarted = chartRun !== chart?.run;
    if (restarted) {
      chartRun = chart?.run;
      markCount = 0;
      unlocked.clear();
    }
    if (chart && (restarted || markCount < chart.explored.length)) {
      for (; markCount < chart.explored.length; markCount++) {
        const id = chart.explored[markCount];
        const visited = chart.decks.find(deck => id.startsWith(`${deck}:`));
        if (visited) unlocked.add(visited);
      }
      tabButtons.forEach((button, index) => { button.hidden = !unlocked.has(DECK_ORDER[index]); });
    }
    const empty = !chart || unlocked.size === 0;
    viewport.toggleAttribute('data-locked', empty);
    tabs.hidden = zoomControls.hidden = actions.hidden = legend.hidden = empty;
    overview.disabled = empty;
    locate.disabled = !chart?.onDeck || !unlocked.has(chart.deck);
    slider.disabled = empty;
    if (opening) close.focus();
    if (empty) {
      endDrag();
      plus.disabled = minus.disabled = true;
      lastZoom = NaN;
      layer.paintEmpty(midX, midY, next.yaw);
    } else if (opening || restarted || !unlocked.has(deck)) {
      const preferred = unlocked.has(chart.deck) ? chart.deck : DECK_ORDER.find(deck => unlocked.has(deck))!;
      selectDeck(preferred);
    } else {
      layer.sync(next, chart, deck);
      paint();
    }
  };
}
