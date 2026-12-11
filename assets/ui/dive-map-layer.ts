import { chartAt, isCharted, readChartMark, type Deck } from '../../src/logic/minimap.ts';
import type { DiveMapFog } from './dive-map-fog.ts';
import type { State } from './guide-view.ts';
import { iconImg, type UiFactoryContext } from './pop-plate.ts';
import { EXPLORE_MAP_DECKS, UI_ICONS } from './registry.ts';

type Chart = NonNullable<State['chart']>;

export function deckPoint(deck: Deck, x: number, z: number) {
  const { originX, originY, scale } = EXPLORE_MAP_DECKS[deck];
  return { x: originX + x * scale, y: originY + z * scale };
}

export function fitDeck(deck: Deck, width: number, height: number) {
  const map = EXPLORE_MAP_DECKS[deck];
  return Math.min(width / map.width, height / map.height);
}

export function createDiveMapLayer(ctx: UiFactoryContext, root: HTMLElement, mode: 'mini' | 'screen', fog: DiveMapFog) {
  const art = ctx.doc.createElement('canvas');
  art.className = 'dive-deck-art';
  art.setAttribute('aria-hidden', 'true');
  const picture = art.getContext('2d');
  let unwatch: (() => void) | undefined;
  const marks = ctx.doc.createElement('div');
  marks.className = 'dive-deck-marks';
  const player = iconImg(ctx, UI_ICONS.minimapPlayerArrow, 'dive-map-player', '当前位置');
  root.append(art, marks, player);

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

  function sync(state: State, chart: Chart, deck: Deck) {
    fog.sync(chart);
    const switched = lastDeck !== deck;
    const restarted = lastRun !== chart.run;
    if (switched) {
      hide();
      lastDeck = deck;
      art.dataset.mapDeck = deck;
      lastScale = 0;
    }
    if (picture) unwatch ??= fog.watch(deck, (image, { x, y, width, height }) => {
      if (art.width !== image.width) art.width = image.width;
      if (art.height !== image.height) art.height = image.height;
      picture.clearRect(x, y, width, height);
      picture.drawImage(image, x, y, width, height, x, y, width, height);
    });
    if (switched || restarted) {
      lastRun = chart.run;
      explored.clear();
      exploredCount = 0;
      chests.length = 0;
      monsters.clear();
      marks.replaceChildren();
      // 容器位置和顺序在本局固定，只有开箱状态会变。
      state.containers.forEach((c, index) => {
        if (chartAt(c.pos).deck === deck) chests.push({ index, pos: c.pos, done: false });
      });
    }

    const newMarks = exploredCount < chart.explored.length;
    let newFogOnDeck = false;
    if (newMarks) {
      for (; exploredCount < chart.explored.length; exploredCount++) {
        const id = chart.explored[exploredCount];
        const mark = readChartMark(id);
        if (mark?.deck !== deck) continue;
        explored.add(id);
        newFogOnDeck = true;
      }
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
    const sensed = deck === chart.deck ? state.mapMonsters ?? [] : [];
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

  function paint(state: State, chart: Chart, deck: Deck, scale: number, left: number, top: number) {
    if (scale !== lastScale) {
      const map = EXPLORE_MAP_DECKS[deck];
      art.style.width = `${map.width * scale}px`;
      art.style.height = `${map.height * scale}px`;
      for (const { mark } of chests) if (mark) position(mark, scale);
      for (const marker of monsters.values()) position(marker, scale);
      lastScale = scale;
    }
    if (left !== lastLeft || top !== lastTop) {
      lastLeft = left;
      lastTop = top;
      art.style.transform = marks.style.transform = `translate3d(${left}px, ${top}px, 0)`;
    }
    if (deck !== chart.deck || (mode === 'screen' && !chart.onDeck)) {
      player.hidden = true;
      return;
    }
    const { x, y } = deckPoint(deck, state.position[0], state.position[2]);
    paintPlayer(left + x * scale, top + y * scale, state.yaw);
  }
  function paintPlayer(left: number, top: number, yaw: number) {
    player.hidden = false;
    player.style.left = `${left}px`;
    player.style.top = `${top}px`;
    player.style.transform = `translate(-50%, -50%) rotate(${yaw}rad)`;
  }
  function hide() {
    unwatch?.();
    unwatch = undefined;
  }
  function paintEmpty(centerX: number, centerY: number, yaw: number) {
    if (lastDeck !== undefined) {
      hide();
      lastDeck = undefined;
      delete art.dataset.mapDeck;
      chests.length = 0;
      monsters.clear();
      marks.replaceChildren();
      picture?.clearRect(0, 0, art.width, art.height);
    }
    paintPlayer(centerX, centerY, yaw);
  }
  return { sync, paint, paintEmpty, hide };
}
