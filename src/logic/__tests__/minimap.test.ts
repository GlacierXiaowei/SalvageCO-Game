import { describe, expect, it } from 'vitest';
import { SUB_DIVE } from '../../data/room-modules.ts';
import { DECK_ORDER, MARKS, ROOMS, ROOM_IDS, chartAt, deckAt, isCharted, publicChart, reveal, roomOn } from '../minimap.ts';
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
    expect(deckAt(SUB_DIVE.spawn[1])).toBe('L0');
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

  it('matches upper decks only inside their footprints and uses floor heights in the stairwell', () => {
    expect(chartAt([24, -24.1, 0])).toMatchObject({ deck: 'L0', onDeck: true });
    expect(chartAt([24, -23.9, 0])).toMatchObject({ deck: 'L+1', onDeck: true });
    expect(chartAt([24, -20.1, 0])).toMatchObject({ deck: 'L+1', onDeck: true });
    expect(chartAt([24, -19.9, 0])).toMatchObject({ deck: 'L+2', onDeck: true });
    expect(chartAt([17, -19, -10])).toMatchObject({ deck: 'L+2', onDeck: true });
    expect(chartAt([40, -19, -10]).onDeck).toBe(false);
    expect(chartAt([-24, -19, 0]).onDeck).toBe(false);
    expect(chartAt([24, -19, 12]).onDeck).toBe(false);
    expect(chartAt([-6, -30, 1])).toMatchObject({ deck: 'B2', onDeck: true });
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

  it('uncovers a local trail along both horizontal axes and keeps floors independent', () => {
    const explored: string[] = [];
    expect(reveal(explored, [24, -27, 0])).toBe(true);
    expect(reveal(explored, [24, -27, 0])).toBe(false);
    expect(explored).toHaveLength(1);
    expect(isCharted(new Set(explored), 'L0', 24, 4)).toBe(false);
    expect(isCharted(new Set(explored), 'L0', 29, 0)).toBe(false);
    expect(isCharted(new Set(explored), 'B1', 24, 0)).toBe(false);
    expect(reveal(explored, [24, -27, 4])).toBe(true);
    expect(reveal(explored, [29, -27, 4])).toBe(true);
    expect(isCharted(new Set(explored), 'L0', 24, 4)).toBe(true);
    expect(isCharted(new Set(explored), 'L0', 29, 4)).toBe(true);
    expect(reveal(explored, [24, -31, 0])).toBe(true);
    expect(reveal(explored, [24, -35, 0])).toBe(true);
    const chart = publicChart(explored, [24, -35, 0]);
    expect(chart.deck).toBe('B2');
    expect(chart.explored).toEqual(explored);
    expect(chart.explored).not.toBe(explored);
  });

  it('keeps visit coordinates across saves and discards legacy room ids without revealing a room', () => {
    const s = createSession(1);
    reveal(s.explored, [24, -27, 0]);
    reveal(s.explored, [24, -35, 0]);
    const data = JSON.parse(JSON.stringify(toSave(s, true)));
    const fresh = createSession(1);
    expect(applySave(fresh, data)).not.toBe(null);
    expect(fresh.explored).toEqual(s.explored);
    expect(parseSave({ ...data, explored: [...s.explored, ROOMS[0].id, 'L0:999:1', s.explored[0]] })?.explored).toEqual(s.explored);
    const { explored: _omitted, ...old } = data;
    expect(parseSave(old)?.explored).toEqual([]);
    expect(parseSave({ ...data, explored: 'all' })).toBe(null);
    expect(parseSave({ ...data, explored: [1, 2] })).toBe(null);
  });
});
