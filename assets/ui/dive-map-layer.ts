import { deckAt, ROOMS, type Deck } from '../../src/logic/minimap.ts';
import type { State } from './guide-view.ts';
import { iconImg, type UiFactoryContext } from './pop-plate.ts';
import { EXPLORE_MAP_DECKS, UI_ICONS } from './registry.ts';
import { DIVE_MAP, DIVE_HUD } from './tokens.ts';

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
  const fog = createSvg('image');
  fog.classList.add('dive-deck-fog');
  const clear = createSvg('image');
  const clip = createSvg('clipPath');
  clip.setAttribute('id', `dive-map-reveal-${mode}`);
  clear.setAttribute('clip-path', `url(#dive-map-reveal-${mode})`);
  const defs = createSvg('defs');
  defs.append(clip);
  svg.append(defs, fog, clear);
  const marks = ctx.doc.createElement('div');
  marks.className = 'dive-deck-marks';
  const player = iconImg(ctx, UI_ICONS.minimapPlayerArrow, 'dive-map-player', '当前位置');
  root.append(svg, marks, player);

  let lastDeck: Deck | undefined;
  let revealKey = '';
  let markKey = '';
  let visible: readonly (typeof ROOMS)[number][] = [];
  let markers: { node: HTMLImageElement; pos: readonly number[] }[] = [];

  function sync(state: State, deck: Deck) {
    const map = EXPLORE_MAP_DECKS[deck];
    if (lastDeck !== deck) {
      lastDeck = deck;
      svg.setAttribute('viewBox', `0 0 ${map.width} ${map.height}`);
      const url = ctx.resolveUrl(map.src);
      for (const image of [fog, clear]) {
        image.setAttribute('href', url);
        image.setAttribute('width', String(map.width));
        image.setAttribute('height', String(map.height));
      }
    }
    const key = `${deck}|${state.chart.explored.join(',')}`;
    if (key !== revealKey) {
      revealKey = key;
      visible = ROOMS.filter(room => room.deck === deck && state.chart.explored.includes(room.id));
      clip.replaceChildren(...visible.map(room => {
        const rect = createSvg('rect');
        const { x, y } = deckPoint(deck, room.x0, room.z0);
        rect.setAttribute('x', String(x - DIVE_MAP.roomPad));
        rect.setAttribute('y', String(y - DIVE_MAP.roomPad));
        rect.setAttribute('width', String((room.x1 - room.x0) * map.scale + DIVE_MAP.roomPad * 2));
        rect.setAttribute('height', String((room.z1 - room.z0) * map.scale + DIVE_MAP.roomPad * 2));
        return rect;
      }));
    }
    const onExploredDeck = (pos: readonly number[]) => deckAt(pos[1]) === deck && visible.some(room =>
      pos[0] >= room.x0 && pos[0] <= room.x1 && pos[2] >= room.z0 && pos[2] <= room.z1);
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
    player.hidden = deck !== state.chart.deck;
    if (player.hidden) return;
    const { x, y } = deckPoint(deck, state.position[0], state.position[2]);
    const clamp = (v: number) => mode === 'mini'
      ? Math.max(DIVE_HUD.mapPadding, Math.min(DIVE_HUD.mapSize - DIVE_HUD.mapPadding, v)) : v;
    player.style.left = `${clamp(left + x * scale)}px`;
    player.style.top = `${clamp(top + y * scale)}px`;
    player.style.transform = `translate(-50%, -50%) rotate(${state.yaw}rad)`;
  }
  return { sync, paint };
}
