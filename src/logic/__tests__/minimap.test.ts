import { describe, expect, it } from 'vitest';
import { TUNING } from '../../data/config.ts';
import { ALL_BERTHS, MONSTER_DENS, SECTION_ZONES, SHIP, shipSolids } from '../../data/ship.ts';
import { MARKS, ROOMS, ROOM_IDS, chartAt, deckAt, publicChart, reveal, roomOn } from '../minimap.ts';
import { segmentBlocked } from '../navigation.ts';
import { applySave, parseSave, toSave } from '../save.ts';
import { createSession } from '../session.ts';

describe('chart rooms', () => {
  it('names one section per pair of bulkheads on both lower decks', () => {
    expect(SECTION_ZONES[2]).toHaveLength(SHIP.bulkheads.length - 1);
    expect(SECTION_ZONES[3]).toHaveLength(SHIP.bulkheads.length - 1);
    expect(ROOM_IDS.size).toBe(ROOMS.length);
  });
  it('tiles each lower deck exactly: rooms never overlap and together cover the whole hull', () => {
    for (const deck of [2, 3] as const) {
      const rooms = ROOMS.filter(r => r.deck === deck);
      for (let x = -SHIP.length / 2 + 0.5; x < SHIP.length / 2; x += 1) {
        for (let z = -SHIP.width / 2 + 0.25; z < SHIP.width / 2; z += 0.5) {
          const hits = rooms.filter(r => x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1);
          expect(hits.length, `deck ${deck} at ${x},${z}`).toBe(1);
        }
      }
    }
  });
  it('puts every container berth and monster den in a room with the same zone name as the level data', () => {
    for (const berth of ALL_BERTHS()) {
      const room = roomOn(berth.level as 1 | 2 | 3, berth.pos[0], berth.pos[2]);
      expect(room?.zone, berth.id).toBe(berth.zone);
    }
    for (const den of MONSTER_DENS) expect(chartAt(den.pos).room?.zone, den.id).toBe(den.zone);
  });
  it('sorts depth into three decks along the swim lanes', () => {
    expect(SHIP.laneY.map(deckAt)).toEqual([1, 2, 3]);
    expect(deckAt(TUNING.spawn[1])).toBe(1);
  });
  it('marks hatches only where the floor really is open, and the breach where the hull really is open', () => {
    const solids = shipSolids();
    for (const mark of MARKS.filter(m => m.kind === 'hatch')) {
      // 这一层的图上标了舱口，就说明它的地板或天花板在这里是通的。
      const open = [SHIP.deck, SHIP.middle].some(floor => Math.abs(floor - SHIP.laneY[mark.deck - 1]) < 4
        && !segmentBlocked([mark.x, floor + 1, mark.z], [mark.x, floor - 1, mark.z], solids));
      expect(open, `${mark.deck} ${mark.x}`).toBe(true);
    }
    // 没有舱口的地方地板是实的。
    expect(segmentBlocked([12, SHIP.middle + 1, 0], [12, SHIP.middle - 1, 0], solids)).toBe(true);
    // 中层地板正中没有舱口：下第 3 层要走船头或船尾的舱口。
    expect(segmentBlocked([0, SHIP.middle + 1, 0], [0, SHIP.middle - 1, 0], solids)).toBe(true);
    const breach = MARKS.find(m => m.kind === 'breach')!;
    expect(segmentBlocked([breach.x, SHIP.hole[1], breach.z + 2], [breach.x, SHIP.hole[1], breach.z - 2], solids)).toBe(false);
    expect(MARKS.filter(m => m.kind === 'boat').map(m => m.deck).sort()).toEqual([1, 2, 3]);
  });
});

describe('exploration', () => {
  it('reveals nothing in open water above the wreck or outside the hull', () => {
    const explored: string[] = [];
    expect(reveal(explored, TUNING.spawn)).toBe(false);
    expect(reveal(explored, [0, -6, 2])).toBe(false);
    // 从破洞游到船体外面。
    expect(reveal(explored, [SHIP.hole[0], SHIP.hole[1], -9])).toBe(false);
    expect(explored).toEqual([]);
    expect(publicChart(explored, [SHIP.hole[0], SHIP.hole[1], -9])).toMatchObject({ deck: 3, room: null, zone: null });
  });
  it('reveals a room once, when the diver is actually inside it', () => {
    const explored: string[] = [];
    expect(reveal(explored, [0, SHIP.laneY[0], 4])).toBe(true);
    expect(reveal(explored, [-3, SHIP.laneY[0], 6])).toBe(false);
    expect(explored).toHaveLength(1);
    // 同一个俯视位置，下到第 2 层是另一间。
    expect(reveal(explored, [0, SHIP.laneY[1], 4])).toBe(true);
    expect(reveal(explored, [14, SHIP.laneY[2], -4])).toBe(true);
    const chart = publicChart(explored, [14, SHIP.laneY[2], -4]);
    expect(chart).toMatchObject({ deck: 3, zone: '3号货舱' });
    expect(chart.explored).toEqual(explored);
    expect(chart.explored).not.toBe(explored);
  });
  it('keeps explored rooms across saves, and drops room ids that no longer exist', () => {
    const s = createSession(1);
    reveal(s.explored, [0, SHIP.laneY[0], 4]);
    reveal(s.explored, [0, SHIP.laneY[1], 4]);
    const data = JSON.parse(JSON.stringify(toSave(s, true)));
    const fresh = createSession(1);
    expect(applySave(fresh, data)).not.toBe(null);
    expect(fresh.explored).toEqual(s.explored);
    expect(parseSave({ ...data, explored: [...s.explored, 'gone', s.explored[0]] })?.explored).toEqual(s.explored);
    // 没有这一项的早期存档仍然有效。
    const { explored: _omitted, ...old } = data;
    expect(parseSave(old)?.explored).toEqual([]);
    expect(parseSave({ ...data, explored: 'all' })).toBe(null);
    expect(parseSave({ ...data, explored: [1, 2] })).toBe(null);
  });
});
