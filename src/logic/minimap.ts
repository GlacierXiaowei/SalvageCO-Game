import type { ShipVariant } from './ship-assembler.ts';
import { SHIP_SHELLS, SUB_DIVE, type Deck } from '../data/room-modules.ts';
import type { Point } from '../data/ship.ts';
import { assembleShip } from './ship-assembler.ts';

/** 五层大货轮探索地图（S4 五层图 + UI-T11）：2D 俯视图，按 L+2 / L+1 / L0 / B1 / B2 分层，进过的区域才揭示。 */
export type { Deck } from '../data/room-modules.ts';
export const DECK_ORDER: readonly Deck[] = ['L+2', 'L+1', 'L0', 'B1', 'B2'];

/** 俯视图上的一个矩形舱室或甲板分区：x 为船首→船尾，z 为左舷→右舷。 */
export interface Room {
  id: string;
  deck: Deck;
  zone: string;
  x0: number;
  x1: number;
  y0: number;
  y1: number;
  z0: number;
  z1: number;
}

export interface Mark {
  kind: 'boat' | 'hatch' | 'breach';
  deck: Deck;
  x: number;
  z: number;
  label?: string;
}

const L0_CHART_CLEARANCE = 10.5;
const MARK_STEP = 1;
export const CHART_CLEAR_RADIUS = 2.5;
export const CHART_FOG_RADIUS = 3.5;
export const CHART_MONSTER_RANGE = 6;

function rotateSize(size: Point, turns: number): [number, number] {
  return turns % 2 === 1 ? [size[2], size[0]] : [size[0], size[2]];
}

function buildRooms(): Room[] {
  const ship = assembleShip(1, 'A');
  const rooms: Room[] = [];
  const counts = new Map<string, number>();

  for (const r of ship.rooms) {
    const [sx, sz] = rotateSize(r.size, r.turns);
    const key = `${r.deck}-${r.junction ?? r.module}`;
    const idx = (counts.get(key) ?? 0) + 1;
    counts.set(key, idx);
    const id = `${key}-${idx}`;
    rooms.push({
      id,
      deck: r.deck,
      zone: r.junction ?? r.module,
      x0: r.pos[0] - sx / 2,
      x1: r.pos[0] + sx / 2,
      y0: r.pos[1],
      y1: r.pos[1] + r.size[1],
      z0: r.pos[2] - sz / 2,
      z1: r.pos[2] + sz / 2,
    });
  }

  return rooms;
}

export const ROOMS: readonly Room[] = buildRooms().sort((a, b) => DECK_ORDER.indexOf(a.deck) - DECK_ORDER.indexOf(b.deck));
export const ROOM_IDS: ReadonlySet<string> = new Set(ROOMS.map((r) => r.id));

export const MARKS: readonly Mark[] = [
  ...DECK_ORDER.map((deck): Mark => ({ kind: 'boat', deck, x: SUB_DIVE.extraction[0], z: SUB_DIVE.extraction[2] })),
  ...(['L0', 'B1', 'B2'] as const).map((deck): Mark => ({ kind: 'hatch', deck, x: -40, z: 0, label: '直梯' })),
  ...DECK_ORDER.map((deck): Mark => ({ kind: 'hatch', deck, x: 24, z: 0, label: '折返梯' })),
  { kind: 'breach', deck: 'B2', x: -6, z: -7 },
];

const upperChart = {
  decks: DECK_ORDER.slice(0, 3),
  marks: MARKS.filter(mark => !mark.deck.startsWith('B') && mark.label !== '直梯'),
};
const fullChart = { decks: [...DECK_ORDER], marks: MARKS };
export const chartLayers = (variant: ShipVariant) => variant === 'deck' ? upperChart : fullChart;

/** 海域内打开地图时，按深度预选最接近的图纸。 */
export function deckAt(y: number): Deck {
  return DECK_ORDER.find(deck => y >= SHIP_SHELLS[deck].floor) ?? 'B2';
}

const within = (r: Room, x: number, z: number) => x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1;

/** 某一层上俯视坐标 (x, z) 所在的舱室或分区；船体之外返回 null。 */
export function roomOn(deck: Deck, x: number, z: number): Room | null {
  return ROOMS.find(r => r.deck === deck && within(r, x, z)) ?? null;
}

function withinDeck(deck: Deck, x: number, z: number): boolean {
  const shell = SHIP_SHELLS[deck];
  return x >= shell.minX && x <= shell.maxX && Math.abs(z) <= shell.halfZ;
}

const upperDeck = (deck: Deck) => deck === 'L+1' || deck === 'L+2';

/** 上层只认舱室体积。露天主甲板上方仍以 L0 为参照。 */
export function chartAt([x, y, z]: readonly number[], variant: ShipVariant = 'full'): { deck: Deck; room: Room | null; onDeck: boolean } {
  if (variant === 'deck' && y < SHIP_SHELLS.L0.floor) return { deck: 'L0', room: null, onDeck: false };
  const room = ROOMS.find(r => y >= r.y0 && y < r.y1 && within(r, x, z));
  if (room) return { deck: room.deck, room, onDeck: true };
  const floor = SHIP_SHELLS.L0.floor;
  const deck = y >= floor ? 'L0' : deckAt(y);
  return { deck, room: null, onDeck: y >= floor && y <= floor + L0_CHART_CLEARANCE && withinDeck('L0', x, z) };
}

const markKey = (deck: Deck, column: number, row: number) => `${deck}:${column}:${row}`;

export function readChartMark(id: string) {
  const [label, column, row, extra] = id.split(':');
  const deck = DECK_ORDER.find(deck => deck === label);
  const x = Number(column) * MARK_STEP, z = Number(row) * MARK_STEP;
  if (!deck || extra !== undefined || !Number.isInteger(Number(column)) || !Number.isInteger(Number(row)) ||
      markKey(deck, x / MARK_STEP, z / MARK_STEP) !== id || !withinDeck(deck, x, z)) return null;
  if (upperDeck(deck) && !roomOn(deck, x, z)) return null;
  return { deck, x, z };
}

/** 只记当前位置附近的采样点，各层独立。 */
export function reveal(explored: Set<string>, pos: Point, variant: ShipVariant = 'full'): boolean {
  const { deck, room, onDeck } = chartAt(pos, variant);
  if (!onDeck) return false;
  let column = Math.round(pos[0] / MARK_STEP);
  let row = Math.round(pos[2] / MARK_STEP);
  if (room && upperDeck(deck)) {
    column = Math.max(Math.ceil(room.x0 / MARK_STEP), Math.min(Math.floor(room.x1 / MARK_STEP), column));
    row = Math.max(Math.ceil(room.z0 / MARK_STEP), Math.min(Math.floor(room.z1 / MARK_STEP), row));
  }
  const key = markKey(deck, column, row);
  if (explored.has(key)) return false;
  explored.add(key);
  return true;
}

export function isCharted(explored: ReadonlySet<string>, deck: Deck, x: number, z: number): boolean {
  const radius = CHART_FOG_RADIUS;
  const radiusSquared = radius * radius;
  for (let column = Math.ceil((x - radius) / MARK_STEP); column <= (x + radius) / MARK_STEP; column++) {
    for (let row = Math.ceil((z - radius) / MARK_STEP); row <= (z + radius) / MARK_STEP; row++) {
      if ((x - column * MARK_STEP) ** 2 + (z - row * MARK_STEP) ** 2 < radiusSquared
          && explored.has(markKey(deck, column, row))) return true;
    }
  }
  return false;
}

export function canSenseChartMonster(diver: readonly number[], monster: readonly number[], diverDeck?: Deck): boolean {
  return Math.hypot(diver[0] - monster[0], diver[1] - monster[1], diver[2] - monster[2]) <= CHART_MONSTER_RANGE
    && (diverDeck ?? chartAt(diver).deck) === chartAt(monster).deck;
}

let nextChartRun = 0;
const chartSnapshots = new WeakMap<ReadonlySet<string>, { run: number; explored: string[] }>();

/** 同一局只追加探索点。HUD 更新时复用快照，开新局时用新的编号让 UI 清空缓存。 */
export function publicChart(explored: ReadonlySet<string>, pos: Point, variant: ShipVariant = 'full') {
  const { deck, room, onDeck } = chartAt(pos, variant);
  let snapshot = chartSnapshots.get(explored);
  if (!snapshot || snapshot.explored.length !== explored.size) {
    snapshot = { run: snapshot?.run ?? ++nextChartRun, explored: [...explored] };
    chartSnapshots.set(explored, snapshot);
  }
  return { decks: chartLayers(variant).decks, deck, onDeck, room: room?.id ?? null, zone: room?.zone ?? null, ...snapshot };
}
