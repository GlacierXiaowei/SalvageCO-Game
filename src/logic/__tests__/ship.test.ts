import { expect, it } from 'vitest';
import { ALL_BERTHS, CHEST_BERTHS, CONTAINER_SIZE, ORDINARY_BERTHS, PLATINUM_BERTHS, RUBY_BERTHS, SAFE_BERTHS, SHIP, shipSolids } from '../../data/ship.ts';
import { TUNING } from '../../data/config.ts';
import { HOLE_RETURN, pathLength, returnPath, segmentBlocked } from '../navigation.ts';

it('all room return routes fit the diver through authored corridors and hatches within 180m', () => {
  const solids = shipSolids();
  for (const berth of ALL_BERTHS()) {
    const route = returnPath(berth);
    for (let i = 1; i < route.length; i++) {
      expect(segmentBlocked(route[i - 1], route[i], solids, TUNING.playerRadius), `${berth.id} segment ${i}`).toBe(false);
    }
    expect(pathLength(route), berth.id).toBeLessThanOrEqual(SHIP.maxReturn);
  }
});
it('hold 2 side opening is swimmable and substantially shortens the actual return route', () => {
  for (let i = 1; i < HOLE_RETURN.length; i++) {
    expect(segmentBlocked(HOLE_RETURN[i - 1], HOLE_RETURN[i], shipSolids(), TUNING.playerRadius)).toBe(false);
  }
  const ordinary = returnPath({ id: 'hole', pos: HOLE_RETURN[0], level: 3, zone: '2号货舱' });
  // GDD §10.5：比原路绕回快约 40%。
  expect(pathLength(HOLE_RETURN)).toBeLessThan(pathLength(ordinary) * 0.65);
});
it('a direct return through the deck is blocked, not mistaken for a usable path', () => {
  expect(segmentBlocked([35, SHIP.laneY[2], 5], TUNING.ladder, shipSolids(), TUNING.playerRadius)).toBe(true);
});
it('berth counts cover the layout table and no two containers share a spot or sit inside a wall', () => {
  // GDD §10.5 合计：宝箱位 10、华丽位 2、保险箱位 2、红宝石位 1、小容器位 17。
  expect(CHEST_BERTHS).toHaveLength(10);
  expect(PLATINUM_BERTHS).toHaveLength(2);
  expect(SAFE_BERTHS).toHaveLength(2);
  expect(RUBY_BERTHS).toHaveLength(1);
  expect(ORDINARY_BERTHS.length).toBeGreaterThanOrEqual(17);
  const all = ALL_BERTHS(), solids = shipSolids();
  expect(new Set(all.map(b => b.id)).size).toBe(all.length);
  // 没定种类的位按最大的宝箱算。
  const half = (b: typeof all[number]) => CONTAINER_SIZE[b.kind ?? 'gold'].map(v => v / 2);
  for (let i = 0; i < all.length; i++) {
    const a = all[i], ha = half(a);
    for (let j = i + 1; j < all.length; j++) {
      const b = all[j], hb = half(b);
      const apart = [0, 2].some(axis => Math.abs(a.pos[axis] - b.pos[axis]) >= ha[axis] + hb[axis]) || a.pos[1] !== b.pos[1];
      expect(apart, `${a.id} overlaps ${b.id}`).toBe(true);
    }
    // 容器底面坐在地板上，所以只检查地板以上的箱体是否嵌进墙里。
    const centerY = a.pos[1] + ha[1];
    for (const s of solids) {
      const inside = Math.abs(a.pos[0] - s.pos[0]) < ha[0] + s.size[0] / 2 && Math.abs(a.pos[2] - s.pos[2]) < ha[2] + s.size[2] / 2
        && Math.abs(centerY - s.pos[1]) < ha[1] + s.size[1] / 2 - 0.01;
      expect(inside, `${a.id} inside ${s.id}`).toBe(false);
    }
  }
});
it('every wreck decal sits flat on a wall: solid right behind it, open water in front of it', async () => {
  const { DECALS, WRECK_DECALS, decalNormal } = await import('../../data/decals.ts');
  const solids = shipSolids();
  const inside = (p: readonly number[]) => solids.some(s => [0, 1, 2].every(i => Math.abs(p[i] - s.pos[i]) < s.size[i] / 2));
  expect(WRECK_DECALS.length).toBeGreaterThan(20);
  for (const d of WRECK_DECALS) {
    expect(DECALS.some(x => x.id === d.decal), d.decal).toBe(true);
    const n = decalNormal(d);
    expect(inside(d.pos.map((v, i) => v - n[i] * 0.06)), `${d.decal} at ${d.pos} has no wall behind`).toBe(true);
    expect(inside(d.pos.map((v, i) => v + n[i] * 0.06)), `${d.decal} at ${d.pos} is buried`).toBe(false);
  }
});
