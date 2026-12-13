import { describe, expect, it, vi } from 'vitest';
import type { ContractId } from '../../data/config.ts';
import { MONSTER_RESPAWN_RULES, MONSTER_SPAWN_BANS, type MonsterKind } from '../../data/monster-spawns.ts';
import type { Point } from '../../data/ship.ts';
import { MonsterDirector, stepResidency, type MonsterDirectorOptions } from '../monster-director.ts';

const ORIGIN: Point = [0, 0, 0];
const FAR: Point = [100, 0, 0];
const make = (contract: ContractId, options: Partial<MonsterDirectorOptions> = {}) =>
  new MonsterDirector({ seed: 42, contract, sampleRoomPosition: () => ORIGIN, ...options });
const records = (d: MonsterDirector) => [...d.records.values()];
const kindsIn = (d: MonsterDirector, ...rooms: string[]) =>
  records(d).filter(m => rooms.includes(m.roomId)).map(m => m.kind);
const byKind = (d: MonsterDirector, kind: MonsterKind) => records(d).filter(m => m.kind === kind);

describe('first spawn planning', () => {
  it.each([
    ['B', 9, [6, 3, 0, 0, 0]],
    ['A', 26, [13, 6, 6, 0, 1]],
    ['S', 44, [20, 9, 10, 2, 3]],
    ['SS', 65, [27, 12, 16, 5, 5]],
    ['SSS', 88, [37, 16, 20, 8, 7]],
  ] as const)('fills %s quotas across seeds', (contract, total, quotas) => {
    for (let seed = 0; seed < 16; seed++) {
      const d = make(contract, { seed });
      expect(d.summary()).toMatchObject({ planned: total, placed: total, unloaded: total, firstSpawnFailures: 0, respawns: 0 });
      expect((['A', 'B', 'C', 'D', 'E'] as const).map(kind => byKind(d, kind).length)).toEqual(quotas);
      expect(byKind(d, 'C').filter(m => m.deck === 'L0')).toHaveLength(quotas[2] / 2);
      const decks = new Set(records(d).map(m => m.deck));
      expect([...decks].every(deck => contract !== 'B' || ['L0', 'L+1', 'L+2'].includes(deck))).toBe(true);
      expect(records(d).some(m => MONSTER_SPAWN_BANS.has(m.roomId))).toBe(false);
      if (contract !== 'B') expect(kindsIn(d, 'foreCorridor')).toEqual(['E']);
      if (contract === 'S' || contract === 'SS' || contract === 'SSS') {
        expect(kindsIn(d, 'RM-S02').filter(k => k === 'D')).toHaveLength(1);
      }
      if (contract === 'SSS') {
        expect(decks.size).toBe(5);
        expect(kindsIn(d, 'RM-L03')).toContain('E');
        expect(kindsIn(d, 'l2Bridge', 'l2NorthChart').filter(k => k !== 'C').sort()).toEqual(['D', 'D', 'E']);
        const cargo = kindsIn(d, 'RM-L01');
        expect([7, 8, 9]).toContain(cargo.length);
        expect(cargo.filter(k => k === 'E')).toHaveLength(2);
        expect(kindsIn(d, 'RM-M03').every(k => k === 'D')).toBe(true);
        expect(kindsIn(d, 'RM-M03').length).toBeLessThanOrEqual(1);
        expect(kindsIn(d, 'n1', 'n2', 'n3')).toEqual(['A']);
        expect(kindsIn(d, 'westCorridor')).toContain('B');
        expect([['B', 'C'], ['B', 'C', 'C']]).toContainEqual(kindsIn(d, 'westCorridor', 'southTurn', 'starboardGallery').sort());
      }
    }
  });

  it('allows zero to four C-tier drowned and excludes the lower decks', () => {
    for (const count of [0, 1, 2, 3, 4]) {
      const d = make('C', { rng: () => (count + 0.5) / 5 });
      expect(d.summary()).toMatchObject({ planned: count, placed: count, unloaded: count });
      expect(records(d).every(m => m.kind === 'A' && ['L0', 'L+1', 'L+2'].includes(m.deck))).toBe(true);
    }
  });

  it('reserves the fore guard first and only accepts the cargo end of the corridor', () => {
    let tries = 0;
    const d = make('A', {
      sampleRoomPosition: (roomId, kind) => {
        if (roomId !== 'foreCorridor') return ORIGIN;
        expect(kind).toBe('E');
        return [++tries === 5 ? -31 : -37, -35, 0];
      },
    });
    expect(tries).toBe(5);
    expect(records(d)[0]).toMatchObject({ kind: 'E', roomId: 'foreCorridor', pos: [-31, -35, 0] });
    expect(d.anomalies).toEqual([]);
  });

  it('abandons one planned monster after exactly five invalid samples', () => {
    const sample = vi.fn(() => undefined);
    const d = make('C', {
      rng: () => 0.25, availableRoomIds: new Set(['forecastle']), sampleRoomPosition: sample,
    });
    expect(sample).toHaveBeenCalledTimes(5);
    expect(records(d)).toHaveLength(0);
    expect(d.summary()).toMatchObject({
      planned: 1, placed: 0, unloaded: 0, firstSpawnFailures: 1, respawns: 0,
      byDeck: { L0: { A: { planned: 1, placed: 0, unloaded: 0, firstSpawnFailures: 1 } } },
    });
    expect(d.anomalies).toEqual([{
      seed: 42, contract: 'C', phase: 'first', roomId: 'forecastle', kind: 'A',
      reason: 'no-legal-position', attempts: 5,
    }]);
  });
});

describe('kill-triggered respawn', () => {
  it.each([
    ['A', 'C', 0.50, 30],
    ['B', 'B', 0.30, 30],
    ['C', 'S', 0.15, 60],
    ['D', 'SS', 0.05, 90],
    ['E', 'A', 0.05, 90],
  ] as const)('rolls exactly once at the %s threshold and waits its full delay', (kind, contract, chance, delay) => {
    expect(MONSTER_RESPAWN_RULES[kind]).toMatchObject({ minContract: contract, chance, delay });
    const rng = vi.fn(() => 0.3);
    const missed = make(contract, { rng });
    const d = make(contract, { rng });
    const [first] = byKind(d, kind);
    rng.mockClear().mockReturnValue(chance);
    missed.killMonster(byKind(missed, kind)[0].id);
    expect(rng).toHaveBeenCalledTimes(1);
    expect(missed.pendingRespawns).toBe(0);
    rng.mockClear().mockReturnValue(chance - 0.001);
    d.killMonster(first.id);
    d.killMonster(first.id);
    expect(rng).toHaveBeenCalledTimes(1);
    expect(d.pendingRespawns).toBe(1);
    expect(d.stepRespawns(delay - 1, [])).toEqual([]);
    expect(d.stepRespawns(1, [])).toEqual([expect.objectContaining({ kind, roomId: first.roomId, resident: false })]);
    expect(d.pendingRespawns).toBe(0);
    expect(d.summary().respawns).toBe(1);
  });

  it.each([['A', 'C'], ['S', 'D']] as const)('does not draw a roll for %s-tier kills of %s', (contract, kind) => {
    const rng = vi.fn(() => 0);
    const d = make(contract, { rng });
    rng.mockClear();
    d.killMonster(byKind(d, kind)[0].id);
    expect(rng).not.toHaveBeenCalled();
    expect(d.stepRespawns(360, [])).toEqual([]);
  });

  it('runs staggered timers in parallel and accepts kills across successive generations', () => {
    const d = make('B', { rng: () => 0 });
    expect(d.stepRespawns(300, [])).toEqual([]);
    const [a, b, c] = byKind(d, 'A');
    d.killMonster(a.id);
    d.stepRespawns(5, []);
    d.killMonster(b.id);
    d.killMonster(c.id);
    expect(d.stepRespawns(24, [])).toEqual([]);
    let [spawn] = d.stepRespawns(1, []);
    expect(spawn.kind).toBe('A');
    expect(d.stepRespawns(5, [])).toHaveLength(2);
    for (let round = 0; round < 6; round++) {
      const id = spawn.id;
      d.killMonster(id);
      [spawn] = d.stepRespawns(30, []);
      expect(spawn).toMatchObject({ kind: 'A', alive: true, hp: 40 });
      expect(spawn.id).not.toBe(id);
    }
    expect(d.summary().respawns).toBe(9);
    expect(d.pendingRespawns).toBe(0);
  });

  it('defers a point at 36 m for five seconds and uses a far room with another species preference', () => {
    const sample = vi.fn((roomId: string): Point => roomId === 'forecastle' ? [36, 0, 0] : FAR);
    const d = make('C', {
      rng: () => 0.25, sampleRoomPosition: sample,
      availableRoomIds: new Set(['forecastle', 'l2StarboardWing', ...MONSTER_SPAWN_BANS]),
    });
    const [a] = records(d);
    d.killMonster(a.id);
    sample.mockClear();
    expect(d.stepRespawns(30, [ORIGIN])).toEqual([]);
    expect(sample.mock.calls.map(([roomId]) => roomId)).toEqual(['forecastle']);
    expect(d.stepRespawns(4, [ORIGIN])).toEqual([]);
    expect(d.stepRespawns(1, [ORIGIN])).toEqual([
      expect.objectContaining({ kind: 'A', roomId: 'l2StarboardWing', pos: FAR }),
    ]);
    expect(sample.mock.calls.map(([roomId]) => roomId)).toEqual(['forecastle', 'forecastle', 'l2StarboardWing']);
  });

  it('keeps a task when both rooms are near players and does not redraw the kill probability', () => {
    const rng = vi.fn(() => 0.25);
    const d = make('C', {
      rng, availableRoomIds: new Set(['forecastle', 'l2StarboardWing']),
      sampleRoomPosition: (roomId) => roomId === 'forecastle' ? ORIGIN : FAR,
    });
    d.killMonster(records(d)[0].id);
    rng.mockReturnValue(0.99);
    expect(d.stepRespawns(30, [ORIGIN, FAR])).toEqual([]);
    expect(d.stepRespawns(5, [ORIGIN, FAR])).toEqual([]);
    expect(d.pendingRespawns).toBe(1);
    expect(d.stepRespawns(5, [ORIGIN])).toEqual([expect.objectContaining({ kind: 'A', pos: FAR })]);
    expect(d.pendingRespawns).toBe(0);
  });

  it('does not bypass geometry or size checks in fallback rooms', () => {
    const sample = vi.fn((roomId: string): Point | undefined => roomId === 'forecastle' ? ORIGIN : undefined);
    const d = make('C', {
      rng: () => 0.25, sampleRoomPosition: sample, availableRoomIds: new Set(['forecastle', 'l2StarboardWing']),
    });
    d.killMonster(records(d)[0].id);
    d.stepRespawns(30, [ORIGIN]);
    expect(d.stepRespawns(5, [ORIGIN])).toEqual([]);
    expect(sample.mock.calls.filter(([roomId]) => roomId === 'l2StarboardWing')).toHaveLength(5);
    expect(d.pendingRespawns).toBe(1);
    expect(d.anomalies).toEqual([expect.objectContaining({
      phase: 'respawn', roomId: 'l2StarboardWing', kind: 'A', attempts: 5,
    })]);
  });
});

describe('residency', () => {
  it('loads in batches, persists transients on unload and never reloads a dead record', () => {
    const rng = vi.fn(() => 0.25);
    const d = make('B', { rng });
    const atEdge: Point = [0, 36, 0];
    expect(stepResidency(d, [0, 36.001, 0]).toLoad).toEqual([]);
    const { toLoad: [a, b] } = stepResidency(d, atEdge);
    expect(stepResidency(d, atEdge).toLoad).toHaveLength(2);
    expect(stepResidency(d, atEdge, 1).toLoad).toHaveLength(1);
    expect(d.summary()).toMatchObject({ placed: 9, unloaded: 4, firstSpawnFailures: 0 });

    const moved: Point = [2, 3, 4];
    d.updateMonster(a.id, moved, 11);
    rng.mockClear().mockReturnValue(0.99);
    d.killMonster(b.id);
    expect(rng).toHaveBeenCalledTimes(1);
    const { toUnload } = stepResidency(d, FAR);
    expect(toUnload).toContainEqual(expect.objectContaining({ id: a.id, pos: moved, hp: 11, alive: true, resident: false }));
    expect(toUnload).toContainEqual(expect.objectContaining({ id: b.id, alive: false, resident: false }));
    expect(d.pendingRespawns).toBe(0);
    expect(rng).toHaveBeenCalledTimes(1);

    const { toLoad } = stepResidency(d, [FAR, ORIGIN], 20);
    expect(toLoad).toHaveLength(8);
    expect(toLoad).toContainEqual(expect.objectContaining({ id: a.id, pos: moved, hp: 11, resident: true }));
    expect(toLoad.every(m => m.id !== b.id)).toBe(true);
    expect(d.summary()).toMatchObject({ planned: 9, placed: 9, unloaded: 0, firstSpawnFailures: 0, respawns: 0 });
  });
});
