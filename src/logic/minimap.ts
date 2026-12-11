import { L2_JUNCTIONS, SHIP_SHELLS, SUB_DIVE, type Deck } from '../data/room-modules.ts';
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

const DECK_HEIGHT = SHIP_SHELLS['L+2'].floor - SHIP_SHELLS['L+1'].floor;
const MARK_STEP = 1;
export const CHART_CLEAR_RADIUS = 2.5;
export const CHART_FOG_RADIUS = 3.5;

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
const bridge = L2_JUNCTIONS.l2Bridge;
const wingEnd = bridge.x + bridge.size[0] / 2;

export const MARKS: readonly Mark[] = [
  ...DECK_ORDER.map((deck): Mark => ({ kind: 'boat', deck, x: SUB_DIVE.extraction[0], z: SUB_DIVE.extraction[2] })),
  ...(['L0', 'B1', 'B2'] as const).map((deck): Mark => ({ kind: 'hatch', deck, x: -40, z: 0, label: '直梯' })),
  ...DECK_ORDER.map((deck): Mark => ({ kind: 'hatch', deck, x: 24, z: 0, label: '折返梯' })),
  { kind: 'breach', deck: 'B2', x: -6, z: -7 },
];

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
  // L+2 only reaches the full beam at the bridge wings.
  const halfZ = deck === 'L+2' && x >= wingEnd ? bridge.size[2] / 2 : shell.halfZ;
  return x >= shell.minX && x <= shell.maxX && Math.abs(z) <= halfZ;
}

/** 先按实际舱室体积识别挑高舱，再按地坪和甲板范围识别露天区域。 */
export function chartAt([x, y, z]: readonly number[]): { deck: Deck; room: Room | null; onDeck: boolean } {
  const room = ROOMS.find(r => y >= r.y0 && y < r.y1 && within(r, x, z));
  if (room) return { deck: room.deck, room, onDeck: true };
  const deck = deckAt(y);
  const floor = SHIP_SHELLS[deck].floor;
  const outdoor = deck === 'L0' || deck === 'L+1' || deck === 'L+2';
  return { deck, room: null, onDeck: outdoor && y < floor + DECK_HEIGHT && withinDeck(deck, x, z) };
}

const markKey = (deck: Deck, column: number, row: number) => `${deck}:${column}:${row}`;

export function readChartMark(id: string) {
  const [label, column, row, extra] = id.split(':');
  const deck = DECK_ORDER.find(deck => deck === label);
  const x = Number(column) * MARK_STEP, z = Number(row) * MARK_STEP;
  if (!deck || extra !== undefined || !Number.isInteger(Number(column)) || !Number.isInteger(Number(row)) ||
      markKey(deck, x / MARK_STEP, z / MARK_STEP) !== id || !withinDeck(deck, x, z)) return null;
  return { deck, x, z };
}

/** 只记当前位置附近的采样点，各层独立。 */
export function reveal(explored: string[], pos: Point): boolean {
  const { deck, onDeck } = chartAt(pos);
  if (!onDeck) return false;
  const column = Math.round(pos[0] / MARK_STEP);
  const row = Math.round(pos[2] / MARK_STEP);
  // At the wing edge the nearest metre can fall on the narrower aft deck.
  const snappedColumn = withinDeck(deck, column * MARK_STEP, row * MARK_STEP) ? column : Math.floor(pos[0] / MARK_STEP);
  const key = markKey(deck, snappedColumn, row);
  if (explored.includes(key)) return false;
  explored.push(key);
  return true;
}

export function isCharted(explored: ReadonlySet<string>, deck: Deck, x: number, z: number): boolean {
  const radius = CHART_CLEAR_RADIUS;
  for (let column = Math.ceil((x - radius) / MARK_STEP); column <= (x + radius) / MARK_STEP; column++) {
    for (let row = Math.ceil((z - radius) / MARK_STEP); row <= (z + radius) / MARK_STEP; row++) {
      if (Math.hypot(x - column * MARK_STEP, z - row * MARK_STEP) <= radius && explored.has(markKey(deck, column, row))) return true;
    }
  }
  return false;
}

/** 发给界面的地图状态：只有玩家自己去过的区域，不含未发现容器内容与隐藏怪物。 */
export function publicChart(explored: readonly string[], pos: Point) {
  const { deck, room, onDeck } = chartAt(pos);
  return { deck, onDeck, room: room?.id ?? null, zone: room?.zone ?? null, explored: [...explored] };
}
