import { SUB_DIVE } from '../data/room-modules.ts';
import type { Point } from '../data/ship.ts';
import { assembleShip } from './ship-assembler.ts';

/** 五层大货轮探索地图（S4 五层图 + UI-T11）：2D 俯视图，按 L+2 / L+1 / L0 / B1 / B2 分层，进过的区域才揭示。 */
export type Deck = 'L+2' | 'L+1' | 'L0' | 'B1' | 'B2';
export const DECK_ORDER: readonly Deck[] = ['L+2', 'L+1', 'L0', 'B1', 'B2'];

/** 俯视图上的一个矩形舱室或甲板分区：x 为船首→船尾，z 为左舷→右舷。 */
export interface Room {
  id: string;
  deck: Deck;
  zone: string;
  x0: number;
  x1: number;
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

const DECK_ALTITUDE_MAX = -16; // 高于 L+2 顶棚（-20 + 4）视为船顶上方开阔水域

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
      z0: r.pos[2] - sz / 2,
      z1: r.pos[2] + sz / 2,
    });
  }

  // L0 露天甲板区（艏楼平台、中段集装箱甲板、尾楼外甲板）以便在甲板游动时同步点亮迷雾
  rooms.push(
    { id: 'L0-open-foredeck', deck: 'L0', zone: '艏楼平台', x0: -58, x1: -34, z0: -11, z1: 11 },
    { id: 'L0-open-cargo', deck: 'L0', zone: '集装箱甲板', x0: -34, x1: 18, z0: -11, z1: 11 },
    { id: 'L0-open-aft', deck: 'L0', zone: '尾楼甲板', x0: 18, x1: 58, z0: -11, z1: 11 },
  );

  return rooms;
}

export const ROOMS: readonly Room[] = buildRooms();
export const ROOM_IDS: ReadonlySet<string> = new Set(ROOMS.map((r) => r.id));

export const MARKS: readonly Mark[] = [
  ...DECK_ORDER.map((deck): Mark => ({ kind: 'boat', deck, x: SUB_DIVE.extraction[0], z: SUB_DIVE.extraction[2] })),
  ...(['L0', 'B1', 'B2'] as const).map((deck): Mark => ({ kind: 'hatch', deck, x: -40, z: 0, label: '直梯' })),
  ...DECK_ORDER.map((deck): Mark => ({ kind: 'hatch', deck, x: 24, z: 0, label: '折返梯' })),
  { kind: 'breach', deck: 'B2', x: -6, z: -7 },
];

/** 按引擎 Y 标高判断所在楼层：L+2(-20), L+1(-24), L0(-28), B1(-32), B2(-36)。 */
export function deckAt(y: number): Deck {
  if (y > -22) return 'L+2';
  if (y > -26) return 'L+1';
  if (y > -30) return 'L0';
  if (y > -34) return 'B1';
  return 'B2';
}

/** 某一层上俯视坐标 (x, z) 所在的舱室或分区；船体之外返回 null。 */
export function roomOn(deck: Deck, x: number, z: number): Room | null {
  return ROOMS.find((r) => r.deck === deck && x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) ?? null;
}

/** 潜水员所在的层和舱室。在船顶上方开阔水域或船体外面时，舱室为 null。 */
export function chartAt(pos: Point): { deck: Deck; room: Room | null } {
  const deck = deckAt(pos[1]);
  if (pos[1] > DECK_ALTITUDE_MAX) return { deck, room: null };
  return { deck, room: roomOn(deck, pos[0], pos[2]) };
}

/** 进到一间没去过的舱室就记下来；返回这一步是否有新发现。 */
export function reveal(explored: string[], pos: Point): boolean {
  const { room } = chartAt(pos);
  if (!room || explored.includes(room.id)) return false;
  explored.push(room.id);
  return true;
}

/** 发给界面的地图状态：只有玩家自己去过的区域，不含未发现容器内容与隐藏怪物。 */
export function publicChart(explored: readonly string[], pos: Point) {
  const { deck, room } = chartAt(pos);
  return { deck, room: room?.id ?? null, zone: room?.zone ?? null, explored: [...explored] };
}
