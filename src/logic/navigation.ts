import { HATCHES, SHIP, type Berth, type Point, type Solid } from '../data/ship.ts';
import { SUB_DIVE } from '../data/room-modules.ts';
import { TUNING } from '../data/config.ts';

export const distance = (a: Point, b: Point): number => Math.hypot(...a.map((v, i) => v - b[i]));
export const extractionDistance = (position: Point, extractionPoint: Point = SUB_DIVE.extraction): number =>
  distance(position, extractionPoint);
export const pathLength = (points: readonly Point[]): number => points.slice(1).reduce((n, p, i) => n + distance(points[i], p), 0);

/** x 所在舱室的门口位置（舱室中点）。 */
export function doorX(x: number): number {
  const b = SHIP.bulkheads;
  for (let i = 1; i < b.length; i++) if (x <= b[i]) return (b[i - 1] + b[i]) / 2;
  return x;
}

/** 从房门进入中央走廊，经真实竖井和主舱口返航，而非穿过甲板的直线。 */
export function returnPath(berth: Berth): Point[] {
  const [x, , z] = berth.pos, y = SHIP.laneY[berth.level - 1];
  // 甲板没有舱室；其余两层先在舱室内横移到门口，再出门进走廊。
  const door = berth.level === 1 ? x : doorX(x);
  const path: Point[] = [[x, y, z]];
  if (door !== x) path.push([door, y, z]);
  path.push([door, y, 0]);
  if (berth.level === 3) {
    // 中层地板的舱口里离门口最近的那个。
    const hatch = [...HATCHES.middle].sort((a, b) => Math.abs(a - door) - Math.abs(b - door))[0];
    path.push([hatch, y, 0], [hatch, SHIP.laneY[1], 0]);
  }
  const corridorY = berth.level === 3 ? SHIP.laneY[1] : y;
  path.push([0, corridorY, 0], [0, SHIP.laneY[0], 0], [0, SHIP.laneY[0], 2], TUNING.ladder);
  return path;
}

/** 破洞捷径：从 2 号货舱钻出左舷的破洞，贴着船壳外侧上浮到舷墙以上，再直奔小船。 */
const OUTSIDE = -SHIP.width / 2 - 1.5;
export const HOLE_RETURN: Point[] = [[SHIP.hole[0], SHIP.laneY[2], -4.5], [SHIP.hole[0], SHIP.laneY[2], OUTSIDE],
  [SHIP.hole[0], SHIP.deck + 1.5, OUTSIDE], TUNING.ladder];

/** 线段与扩张盒相交；与实际白模共用墙体，radius 为潜水员净空。 */
export function segmentBlocked(a: Point, b: Point, solids: readonly Solid[], radius = 0): boolean {
  return solids.some(s => {
    let lo = 0, hi = 1;
    for (let axis = 0; axis < 3; axis++) {
      const min = s.pos[axis] - s.size[axis] / 2 - radius;
      const max = s.pos[axis] + s.size[axis] / 2 + radius;
      const delta = b[axis] - a[axis];
      if (Math.abs(delta) < 1e-8) { if (a[axis] < min || a[axis] > max) return false; }
      else {
        const t1 = (min - a[axis]) / delta, t2 = (max - a[axis]) / delta;
        lo = Math.max(lo, Math.min(t1, t2)); hi = Math.min(hi, Math.max(t1, t2));
        if (lo > hi) return false;
      }
    }
    return true;
  });
}
