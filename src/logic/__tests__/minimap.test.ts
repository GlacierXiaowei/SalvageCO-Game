import { describe, expect, it } from 'vitest';
import { SUB_DIVE } from '../../data/room-modules.ts';
import { chartLayers, DECK_ORDER, MARKS, ROOMS, ROOM_IDS, canSenseChartMonster, chartAt, deckAt, isCharted, publicChart, reveal, roomOn } from '../minimap.ts';
import { applySave, parseSave, toSave } from '../save.ts';
import { abortDive, createSession, returnToBase, startDive } from '../session.ts';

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

  it('switches upper decks in the stairwell and keeps L0 when ascending outside the upper rooms', () => {
    expect(chartAt([24, -24.1, 0])).toMatchObject({ deck: 'L0', onDeck: true });
    expect(chartAt([24, -23.9, 0])).toMatchObject({ deck: 'L+1', onDeck: true });
    expect(chartAt([24, -20.1, 0])).toMatchObject({ deck: 'L+1', onDeck: true });
    expect(chartAt([24, -19.9, 0])).toMatchObject({ deck: 'L+2', onDeck: true });
    expect(chartAt([17, -19, -10])).toMatchObject({ deck: 'L0', onDeck: true });
    expect(chartAt([40, -23, -7])).toMatchObject({ deck: 'L0', onDeck: true });
    expect(chartAt([-6, -30, 1])).toMatchObject({ deck: 'B2', onDeck: true });
  });
});

it('keeps sealed water outside the three deck charts', () => {
  const explored = new Set<string>();
  expect(reveal(explored, [-6,-35,-6], 'deck')).toBe(false);
  expect(publicChart(explored, [-6,-35,-6], 'deck')).toMatchObject({
    decks:['L+2','L+1','L0'], deck:'L0', onDeck:false, explored:[],
  });
  expect(chartLayers('deck').marks.some(m=>m.kind==='breach'||m.label==='直梯')).toBe(false);
  expect(chartLayers('full').marks.some(m=>m.kind==='breach')).toBe(true);
});

describe('exploration', () => {
  it('reveals the local L0 map above the cargo stacks, inside the deck footprint and height limit', () => {
    const explored = new Set<string>();
    expect(reveal(explored, [-24, -19.09375, 0])).toBe(true);
    expect(reveal(explored, [-20, -17.5, 0])).toBe(true);
    expect(reveal(explored, [-16, -17.49, 0])).toBe(false);
    expect(reveal(explored, [-20, -17.5, -12])).toBe(false);
    expect([...explored]).toEqual(['L0:-24:0', 'L0:-20:0']);
  });

  it('reveals nothing in open water above the wreck or outside the hull', () => {
    const explored = new Set<string>();
    expect(reveal(explored, SUB_DIVE.spawn)).toBe(false);
    expect(reveal(explored, [0, -6, 2])).toBe(false);
    expect(reveal(explored, [-6, -35, -20])).toBe(false);
    expect(explored.size).toBe(0);
    expect(publicChart(explored, [-6, -35, -20])).toMatchObject({ deck: 'B2', room: null, zone: null });
  });

  it('uncovers a local trail along both horizontal axes and keeps floors independent', () => {
    const explored = new Set<string>();
    expect(reveal(explored, [24, -27, 0])).toBe(true);
    expect(reveal(explored, [24, -27, 0])).toBe(false);
    expect(explored.size).toBe(1);
    expect(isCharted(explored, 'L0', 24, 3)).toBe(true);
    expect(isCharted(explored, 'L0', 24, 4)).toBe(false);
    expect(isCharted(explored, 'L0', 29, 0)).toBe(false);
    expect(isCharted(explored, 'B1', 24, 0)).toBe(false);
    expect(reveal(explored, [24, -27, 4])).toBe(true);
    expect(reveal(explored, [29, -27, 4])).toBe(true);
    expect(isCharted(explored, 'L0', 24, 4)).toBe(true);
    expect(isCharted(explored, 'L0', 29, 4)).toBe(true);
    expect(reveal(explored, [24, -31, 0])).toBe(true);
    expect(reveal(explored, [24, -35, 0])).toBe(true);
    const chart = publicChart(explored, [24, -35, 0]);
    expect(chart.deck).toBe('B2');
    expect(chart.explored).toEqual([...explored]);
    expect(publicChart(explored, [25, -35, 0]).explored).toBe(chart.explored);
  });

  it('senses nearby monsters beyond the fog edge without sensing through decks', () => {
    const diver = [24, -27, 0];
    expect(canSenseChartMonster(diver, [29, -27, 0])).toBe(true);
    expect(canSenseChartMonster(diver, [31, -27, 0])).toBe(false);
    expect(canSenseChartMonster(diver, [24, -25, 0])).toBe(true);
    expect(canSenseChartMonster(diver, [24, -23, 0])).toBe(false);
  });

  it('starts the next dive with fresh fog and still loads older company saves', () => {
    const session = createSession(1);
    const visit = [24, -35, 0] as const;
    expect(startDive(session, 'C')).toBe(true);
    expect(reveal(session.explored, visit)).toBe(true);
    const previous = publicChart(session.explored, visit);
    expect(previous.explored).toEqual(['B2:24:0']);

    const data = JSON.parse(JSON.stringify(toSave(session, true)));
    expect(data).not.toHaveProperty('explored');
    const fresh = createSession(1);
    const { tutorialDone, ...companySave } = data;
    const legacy = { ...companySave, explored: previous.explored, gameMode: 'fast', tutorial: { completed: tutorialDone } };
    const migrated = parseSave(legacy);
    expect(migrated).toMatchObject({ money: data.money, gameMode: 'fast', tutorialDone: true });
    expect(migrated).not.toHaveProperty('explored');
    expect(applySave(fresh, legacy)).not.toBeNull();
    expect(fresh.explored.size).toBe(0);

    expect(abortDive(session)).not.toBeNull();
    expect(returnToBase(session)).toBe(true);
    expect(startDive(session, 'C')).toBe(true);
    const next = publicChart(session.explored, SUB_DIVE.spawn);
    expect(next.run).not.toBe(previous.run);
    expect(next.explored).toEqual([]);
    expect(reveal(session.explored, visit)).toBe(true);
  });
});
