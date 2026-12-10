import { describe, expect, it } from 'vitest';
import { SUB_DIVE } from '../../data/room-modules.ts';
import { DECK_ORDER, MARKS, ROOMS, ROOM_IDS, chartAt, deckAt, publicChart, reveal, roomOn } from '../minimap.ts';
import { applySave, parseSave, toSave } from '../save.ts';
import { createSession } from '../session.ts';

describe('five-deck chart rooms', () => {
  it('covers all five freighter decks with unique room ids', () => {
    expect(ROOM_IDS.size).toBe(ROOMS.length);
    for (const deck of DECK_ORDER) {
      expect(ROOMS.some(r => r.deck === deck), `deck ${deck} has rooms`).toBe(true);
    }
  });

  it('sorts depth into five decks L+2, L+1, L0, B1, B2', () => {
    expect([-19, -23, -27, -31, -35].map(deckAt)).toEqual(['L+2', 'L+1', 'L0', 'B1', 'B2']);
    expect(deckAt(SUB_DIVE.spawn[1])).toBe('L+1');
  });

  it('maps vertical shafts V6 (直梯) and V4 (折返梯) across the exact connected decks', () => {
    const straight = MARKS.filter(m => m.label === '直梯').map(m => m.deck);
    const fold = MARKS.filter(m => m.label === '折返梯').map(m => m.deck);
    expect(straight).toEqual(['L0', 'B1', 'B2']);
    expect(fold).toEqual(['L+2', 'L+1', 'L0', 'B1', 'B2']);
  });

  it('locates rooms at exact deck coordinates', () => {
    expect(roomOn('B2', -22, -1)?.id).toContain('B2');
    expect(roomOn('L+2', 24, 0)).not.toBeNull();
    expect(roomOn('L+2', -40, 0)).toBeNull();
  });
});

describe('exploration', () => {
  it('reveals nothing in open water above the wreck or outside the hull', () => {
    const explored: string[] = [];
    expect(reveal(explored, SUB_DIVE.spawn)).toBe(false);
    expect(reveal(explored, [0, -6, 2])).toBe(false);
    expect(reveal(explored, [-6, -35, -20])).toBe(false);
    expect(explored).toEqual([]);
    expect(publicChart(explored, [-6, -35, -20])).toMatchObject({ deck: 'B2', room: null, zone: null });
  });

  it('reveals a room once when the diver enters it on each deck', () => {
    const explored: string[] = [];
    expect(reveal(explored, [24, -27, 0])).toBe(true);
    expect(reveal(explored, [24, -27, 0])).toBe(false);
    expect(explored).toHaveLength(1);
    expect(reveal(explored, [24, -31, 0])).toBe(true);
    expect(reveal(explored, [24, -35, 0])).toBe(true);
    const chart = publicChart(explored, [24, -35, 0]);
    expect(chart.deck).toBe('B2');
    expect(chart.explored).toEqual(explored);
    expect(chart.explored).not.toBe(explored);
  });

  it('keeps explored rooms across saves, and drops room ids that no longer exist', () => {
    const s = createSession(1);
    reveal(s.explored, [24, -27, 0]);
    reveal(s.explored, [24, -35, 0]);
    const data = JSON.parse(JSON.stringify(toSave(s, true)));
    const fresh = createSession(1);
    expect(applySave(fresh, data)).not.toBe(null);
    expect(fresh.explored).toEqual(s.explored);
    expect(parseSave({ ...data, explored: [...s.explored, 'gone', s.explored[0]] })?.explored).toEqual(s.explored);
    const { explored: _omitted, ...old } = data;
    expect(parseSave(old)?.explored).toEqual([]);
    expect(parseSave({ ...data, explored: 'all' })).toBe(null);
    expect(parseSave({ ...data, explored: [1, 2] })).toBe(null);
  });
});
