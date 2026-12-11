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

  type MapPoint = ReturnType<typeof deckPoint>;
  type Marker = { node: HTMLImageElement; point: MapPoint; left?: number; top?: number };
  type Chest = { index: number; pos: readonly number[]; done: boolean; mark?: Marker };
  const chests: Chest[] = [];
  const monsters = new Map<string, Marker>();
  const explored = new Set<string>();
  let lastDeck: Deck | undefined;
  let lastRun: number | undefined;
  let exploredCount = 0;
  let lastScale = 0, lastLeft = NaN, lastTop = NaN;

  function position(marker: Marker, scale: number) {
    const left = marker.point.x * scale, top = marker.point.y * scale;
    if (left !== marker.left) marker.node.style.left = `${left}px`;
    if (top !== marker.top) marker.node.style.top = `${top}px`;
    marker.left = left;
    marker.top = top;
  }

  function sync(state: State, deck: Deck) {
    const map = EXPLORE_MAP_DECKS[deck];
    const switched = lastDeck !== deck;
    const restarted = lastRun !== state.chart.run;
    if (switched) {
      lastDeck = deck;
      svg.setAttribute('viewBox', `0 0 ${map.width} ${map.height}`);
      clear.setAttribute('href', ctx.resolveUrl(map.src));
      clear.setAttribute('width', String(map.width));
      clear.setAttribute('height', String(map.height));
      mask.setAttribute('width', String(map.width));
      mask.setAttribute('height', String(map.height));
      lastScale = 0;
    }
    if (switched || restarted) {
      lastRun = state.chart.run;
      explored.clear();
      exploredCount = 0;
      chests.length = 0;
      monsters.clear();
      mask.replaceChildren();
      marks.replaceChildren();
      // 容器位置和顺序在本局固定，只有开箱状态会变。
      state.containers.forEach((c, index) => {
        if (chartAt(c.pos).deck === deck) chests.push({ index, pos: c.pos, done: false });
      });
    }

    const newMarks = exploredCount < state.chart.explored.length;
    let newFogOnDeck = false;
    if (newMarks) {
      const stamps = ctx.doc.createDocumentFragment();
      for (; exploredCount < state.chart.explored.length; exploredCount++) {
        const id = state.chart.explored[exploredCount];
        const mark = readChartMark(id);
        if (mark?.deck !== deck) continue;
        explored.add(id);
        const { x, y } = deckPoint(deck, mark.x, mark.z);
        const stamp = createSvg('circle');
        stamp.setAttribute('cx', String(x));
        stamp.setAttribute('cy', String(y));
        stamp.setAttribute('r', String(CHART_FOG_RADIUS * map.scale));
        stamp.setAttribute('fill', `url(#dive-map-soft-edge-${mode})`);
        stamps.append(stamp);
        newFogOnDeck = true;
      }
      if (newFogOnDeck) mask.append(stamps);
    }

    for (const chest of chests) {
      const opened = state.containers[chest.index].opening.done;
      if (chest.mark) {
        if (chest.done !== opened) {
          chest.done = opened;
          chest.mark.node.src = ctx.resolveUrl(opened ? UI_ICONS.minimapChestOpened : UI_ICONS.minimapChestClosed);
          chest.mark.node.alt = opened ? '已开宝箱' : '未开宝箱';
        }
      } else if (newFogOnDeck && isCharted(explored, deck, chest.pos[0], chest.pos[2])) {
        chest.done = opened;
        chest.mark = {
          point: deckPoint(deck, chest.pos[0], chest.pos[2]),
          node: iconImg(ctx, opened ? UI_ICONS.minimapChestOpened : UI_ICONS.minimapChestClosed,
            'dive-map-chest', opened ? '已开宝箱' : '未开宝箱'),
        };
        position(chest.mark, lastScale);
        marks.prepend(chest.mark.node);
      }
    }

    // 玩家侧只投影与玩家同层且在感知范围内的活怪。
    const sensed = deck === state.chart.deck ? state.mapMonsters ?? [] : [];
    for (const [id, marker] of monsters) {
      if (sensed.some(m => m.id === id)) continue;
      marker.node.remove();
      monsters.delete(id);
    }
    for (const m of sensed) {
      const point = deckPoint(deck, m.pos[0], m.pos[2]);
      let marker = monsters.get(m.id);
      if (!marker) {
        marker = { point, node: iconImg(ctx, UI_ICONS.minimapMonsterDot, 'dive-map-monster', '怪物') };
        monsters.set(m.id, marker);
        marks.append(marker.node);
      }
      marker.point = point;
      position(marker, lastScale);
    }
  }

  function paint(state: State, deck: Deck, scale: number, left: number, top: number) {
    if (scale !== lastScale) {
      const map = EXPLORE_MAP_DECKS[deck];
      svg.style.width = `${map.width * scale}px`;
      svg.style.height = `${map.height * scale}px`;
      for (const { mark } of chests) if (mark) position(mark, scale);
      for (const marker of monsters.values()) position(marker, scale);
      lastScale = scale;
    }
    if (left !== lastLeft || top !== lastTop) {
      lastLeft = left;
      lastTop = top;
      svg.style.transform = marks.style.transform = `translate3d(${left}px, ${top}px, 0)`;
    }
    player.hidden = deck !== state.chart.deck || (mode === 'screen' && !state.chart.onDeck);
    if (player.hidden) return;
    const { x, y } = deckPoint(deck, state.position[0], state.position[2]);
    const playerLeft = left + x * scale;
    const playerTop = top + y * scale;
    player.style.left = `${playerLeft}px`;
    player.style.top = `${playerTop}px`;
    player.style.transform = `translate(-50%, -50%) rotate(${state.yaw}rad)`;
  }
  return { sync, paint };
}
