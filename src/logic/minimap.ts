import { TUNING } from '../data/config.ts';
import { HATCHES, SECTION_ZONES, SHIP, type Point } from '../data/ship.ts';

// 探索地图（GDD §10.4）：2D 俯视图，按甲板分 3 层，进过的舱室才揭示，标出小船和玩家位置。
// 地图只给信息，不能传送。舱室就是 shipSolids() 那套舱壁围出来的格子，这里用同一份 SHIP 数据算出来。
export type Deck = 1 | 2 | 3;
/** 俯视图上的一个矩形舱室：x 为船头→船尾，z 为左舷→右舷。 */
export interface Room { id: string; deck: Deck; zone: string; x0: number; x1: number; z0: number; z1: number }
/** 地图上的标记：小船（始终显示）、上下层之间的舱口、2 号货舱侧壁的破洞。 */
export interface Mark { kind: 'boat' | 'hatch' | 'breach'; deck: Deck; x: number; z: number }

const HALF_LENGTH = SHIP.length / 2, HALF_WIDTH = SHIP.width / 2;
/** 走廊两侧隔墙的位置（shipSolids 里 room-left / room-right 的 z）。 */
const AISLE = SHIP.aisle;
/** 下潜到离甲板这么近才算「到了甲板」，在这之上是开阔水域。 */
const DECK_REACH = 8;

function buildRooms(): Room[] {
  const rooms: Room[] = [
    // 第 1 层是露天甲板；驾驶楼排在前面，先于后甲板匹配。
    { id: 'd1-bridge', deck: 1, zone: '驾驶楼', x0: SHIP.bridge.x0, x1: SHIP.bridge.x1, z0: -SHIP.bridge.halfZ, z1: SHIP.bridge.halfZ },
    { id: 'd1-fore', deck: 1, zone: '前甲板', x0: -HALF_LENGTH, x1: 0, z0: -HALF_WIDTH, z1: HALF_WIDTH },
    { id: 'd1-aft', deck: 1, zone: '后甲板', x0: 0, x1: HALF_LENGTH, z0: -HALF_WIDTH, z1: HALF_WIDTH },
  ];
  const walls = SHIP.bulkheads;
  for (const deck of [2, 3] as const) {
    for (let i = 1; i < walls.length; i++) {
      const x0 = walls[i - 1], x1 = walls[i], zone = SECTION_ZONES[deck][i - 1];
      // 中段没有走廊隔墙，是一整块十字通道。
      if (x0 < 0 && x1 > 0) { rooms.push({ id: `d${deck}-s${i}`, deck, zone, x0, x1, z0: -HALF_WIDTH, z1: HALF_WIDTH }); continue; }
      rooms.push({ id: `d${deck}-s${i}-port`, deck, zone, x0, x1, z0: -HALF_WIDTH, z1: -AISLE },
        { id: `d${deck}-s${i}-star`, deck, zone, x0, x1, z0: AISLE, z1: HALF_WIDTH });
    }
    const centre = walls.findIndex(x => x > 0);
    rooms.push({ id: `d${deck}-aisle-bow`, deck, zone: '船头走廊', x0: -HALF_LENGTH, x1: walls[centre - 1], z0: -AISLE, z1: AISLE },
      { id: `d${deck}-aisle-stern`, deck, zone: '船尾走廊', x0: walls[centre], x1: HALF_LENGTH, z0: -AISLE, z1: AISLE });
  }
  return rooms;
}
export const ROOMS: readonly Room[] = buildRooms();
export const ROOM_IDS: ReadonlySet<string> = new Set(ROOMS.map(r => r.id));

// 舱口位置就是 ship.ts 的 HATCHES（shipSolids() 按它在地板上留洞）；minimap.test.ts 会核对洞是通的。
export const MARKS: readonly Mark[] = [
  ...([1, 2, 3] as const).map((deck): Mark => ({ kind: 'boat', deck, x: TUNING.ladder[0], z: TUNING.ladder[2] })),
  // 一个舱口连着上下两层，两层的图上都标。
  ...HATCHES.deck.flatMap((x): Mark[] => [{ kind: 'hatch', deck: 1, x, z: 0 }, { kind: 'hatch', deck: 2, x, z: 0 }]),
  ...HATCHES.middle.flatMap((x): Mark[] => [{ kind: 'hatch', deck: 2, x, z: 0 }, { kind: 'hatch', deck: 3, x, z: 0 }]),
  { kind: 'breach', deck: 3, x: SHIP.hole[0], z: SHIP.hole[2] },
];

/** 按深度判断在哪一层：甲板以上是第 1 层，甲板与中层地板之间是第 2 层，再往下是第 3 层。 */
export function deckAt(y: number): Deck {
  return y > SHIP.deck ? 1 : y > SHIP.middle ? 2 : 3;
}
/** 某一层上俯视坐标 (x, z) 所在的舱室；船体之外返回 null。 */
export function roomOn(deck: Deck, x: number, z: number): Room | null {
  return ROOMS.find(r => r.deck === deck && x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1) ?? null;
}
/** 潜水员所在的层和舱室。还没下到甲板附近、或者在船体外面时，舱室为 null。 */
export function chartAt(pos: Point): { deck: Deck; room: Room | null } {
  const deck = deckAt(pos[1]);
  if (deck === 1 && pos[1] > SHIP.deck + DECK_REACH) return { deck, room: null };
  return { deck, room: roomOn(deck, pos[0], pos[2]) };
}
/** 进到一间没去过的舱室就记下来；返回这一步是否有新发现。 */
export function reveal(explored: string[], pos: Point): boolean {
  const { room } = chartAt(pos);
  if (!room || explored.includes(room.id)) return false;
  explored.push(room.id);
  return true;
}
/** 发给界面的地图状态：只有玩家自己去过的舱室，不含容器和怪物。 */
export function publicChart(explored: readonly string[], pos: Point) {
  const { deck, room } = chartAt(pos);
  return { deck, room: room?.id ?? null, zone: room?.zone ?? null, explored: [...explored] };
}
