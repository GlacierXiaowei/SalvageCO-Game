import { chartAt, CHART_CLEAR_RADIUS, CHART_FOG_RADIUS, isCharted, readChartMark, type Deck } from '../../src/logic/minimap.ts';
import type { State } from './guide-view.ts';
import { iconImg, type UiFactoryContext } from './pop-plate.ts';
import { EXPLORE_MAP_DECKS, UI_ICONS } from './registry.ts';

const svgNS = 'http://www.w3.org/2000/svg';

export function deckPoint(deck: Deck, x: number, z: number) {
  const { originX, originY, scale } = EXPLORE_MAP_DECKS[deck];
  return { x: originX + x * scale, y: originY + z * scale };
}

export function fitDeck(deck: Deck, width: number, height: number) {
  const map = EXPLORE_MAP_DECKS[deck];
  return Math.min(width / map.width, height / map.height);
}

export function createDiveMapLayer(ctx: UiFactoryContext, root: HTMLElement, mode: 'mini' | 'screen') {
  const createSvg = <K extends keyof SVGElementTagNameMap>(tag: K) => ctx.doc.createElementNS(svgNS, tag);
  const svg = createSvg('svg');
  svg.classList.add('dive-deck-art');
  svg.setAttribute('aria-hidden', 'true');
  const clear = createSvg('image');
  clear.classList.add('dive-deck-image');
  const mask = createSvg('mask');
  mask.setAttribute('id', `dive-map-reveal-${mode}`);
  mask.setAttribute('maskUnits', 'userSpaceOnUse');
  mask.setAttribute('x', '0');
  mask.setAttribute('y', '0');
  clear.setAttribute('mask', `url(#dive-map-reveal-${mode})`);
  const gradient = createSvg('radialGradient');
  gradient.setAttribute('id', `dive-map-soft-edge-${mode}`);
  for (const [offset, opacity] of [[CHART_CLEAR_RADIUS / CHART_FOG_RADIUS, 1], [1, 0]]) {
    const stop = createSvg('stop');
    stop.setAttribute('offset', String(offset));
    stop.setAttribute('stop-color', 'white');
    stop.setAttribute('stop-opacity', String(opacity));
    gradient.append(stop);
  }
  const defs = createSvg('defs');
  defs.append(gradient, mask);
  svg.append(defs, clear);
  const marks = ctx.doc.createElement('div');
  marks.className = 'dive-deck-marks';
  const player = iconImg(ctx, UI_ICONS.minimapPlayerArrow, 'dive-map-player', '当前位置');
  root.append(svg, marks, player);

  let lastDeck: Deck | undefined;
  let revealKey = '';
  let explored = new Set<string>();
  let exploredCount = 0;
  let markKey = '';
  let markers: { node: HTMLImageElement; pos: readonly number[] }[] = [];

  function sync(state: State, deck: Deck) {
    const map = EXPLORE_MAP_DECKS[deck];
    const switched = lastDeck !== deck;
    if (switched) {
      lastDeck = deck;
      svg.setAttribute('viewBox', `0 0 ${map.width} ${map.height}`);
      clear.setAttribute('href', ctx.resolveUrl(map.src));
      clear.setAttribute('width', String(map.width));
      clear.setAttribute('height', String(map.height));
      mask.setAttribute('width', String(map.width));
      mask.setAttribute('height', String(map.height));
    }
    const key = state.chart.explored.join(',');
    if (switched || key !== revealKey) {
      const continued = !switched && key.startsWith(revealKey + ',');
      if (!continued) mask.replaceChildren();
      const stamps = ctx.doc.createDocumentFragment();
      for (const id of state.chart.explored.slice(continued ? exploredCount : 0)) {
        const mark = readChartMark(id);
        if (mark?.deck !== deck) continue;
        const { x, y } = deckPoint(deck, mark.x, mark.z);
        const stamp = createSvg('circle');
        stamp.setAttribute('cx', String(x));
        stamp.setAttribute('cy', String(y));
        stamp.setAttribute('r', String(CHART_FOG_RADIUS * map.scale));
        stamp.setAttribute('fill', `url(#dive-map-soft-edge-${mode})`);
        stamps.append(stamp);
      }
      mask.append(stamps);
      explored = new Set(state.chart.explored);
      exploredCount = explored.size;
      revealKey = key;
    }
    const onExploredDeck = (pos: readonly number[]) => {
      const current = chartAt(pos);
      return current.deck === deck && current.onDeck && isCharted(explored, deck, pos[0], pos[2]);
    };
    const chests = state.containers.filter(c => onExploredDeck(c.pos));
    const monsters = (state.mapMonsters ?? []).filter(m => onExploredDeck(m.pos));
    const nextMarkKey = JSON.stringify([deck, chests.map(c => [c.id, c.pos, c.opening.done]), monsters]);
    if (nextMarkKey !== markKey) {
      markKey = nextMarkKey;
      markers = [
        ...chests.map(c => ({
          pos: c.pos,
          node: iconImg(ctx, c.opening.done ? UI_ICONS.minimapChestOpened : UI_ICONS.minimapChestClosed,
            'dive-map-chest', c.opening.done ? '已开宝箱' : '未开宝箱'),
        })),
        ...monsters.map(m => ({
          pos: m.pos, node: iconImg(ctx, UI_ICONS.minimapMonsterDot, 'dive-map-monster', '怪物'),
        })),
      ];
      marks.replaceChildren(...markers.map(m => m.node));
    }
  }

  function paint(state: State, deck: Deck, scale: number, left: number, top: number) {
    const map = EXPLORE_MAP_DECKS[deck];
    svg.style.left = `${left}px`;
    svg.style.top = `${top}px`;
    svg.style.width = `${map.width * scale}px`;
    svg.style.height = `${map.height * scale}px`;
    for (const { node, pos } of markers) {
      const { x, y } = deckPoint(deck, pos[0], pos[2]);
      node.style.left = `${left + x * scale}px`;
      node.style.top = `${top + y * scale}px`;
    }
    player.hidden = deck !== state.chart.deck || (mode === 'screen' && !state.chart.onDeck);
    if (player.hidden) return;
    const { x, y } = deckPoint(deck, state.position[0], state.position[2]);
    player.style.left = `${left + x * scale}px`;
    player.style.top = `${top + y * scale}px`;
    player.style.transform = `translate(-50%, -50%) rotate(${state.yaw}rad)`;
  }
  return { sync, paint };
}
