import type { ContractId } from './config.ts';
import type { MonsterModelId } from './monster-models.ts';
import type { Deck } from './room-modules.ts';

export type MonsterKind = 'A' | 'B' | 'C' | 'D' | 'E';
export const SPAWN_KINDS: readonly MonsterKind[] = ['A', 'B', 'C', 'D', 'E'];
export const MONSTER_RESPAWN_RULES = {
  A: { model: 'drowned',     minContract: 'C',  chance: 0.50, delay: 30 },
  B: { model: 'crab',        minContract: 'B',  chance: 0.30, delay: 30 },
  C: { model: 'eel',         minContract: 'S',  chance: 0.15, delay: 60 },
  D: { model: 'spider',      minContract: 'SS', chance: 0.05, delay: 90 },
  E: { model: 'juggernaut',  minContract: 'A',  chance: 0.05, delay: 90 },
} as const satisfies Record<MonsterKind, {
  model: MonsterModelId; minContract: ContractId; chance: number; delay: number;
}>;

// GDD §12.4. Keep the director independent of arena scenery and mesh data.
export const MONSTER_SPAWN_HP: Readonly<Record<MonsterKind, number>> = { A: 40, B: 85, C: 50, D: 100, E: 160 };

// GDD §12.5: C is a range; B–SSS are exact planning targets.
export const FIRST_SPAWN_QUOTAS = {
  C:   { A: [0, 4], B: 0,  C: 0,  D: 0, E: 0 },
  B:   { A: 6,      B: 3,  C: 0,  D: 0, E: 0 },
  A:   { A: 13,     B: 6,  C: 6,  D: 0, E: 1 },
  S:   { A: 20,     B: 9,  C: 10, D: 2, E: 3 },
  SS:  { A: 27,     B: 12, C: 16, D: 5, E: 5 },
  SSS: { A: 37,     B: 16, C: 20, D: 8, E: 7 },
} as const satisfies Record<ContractId, Record<MonsterKind, number | readonly [number, number]>>;

export const UPPER_SPAWN_DECKS: readonly Deck[] = ['L0', 'L+1', 'L+2'];
export const MONSTER_SPAWN_BANS: ReadonlySet<string> = new Set(['RM-S05', 'RM-M04', 'V4', 'V6', 'openSea']);

type Limits = Readonly<Partial<Record<MonsterKind, number>>>;
export interface MonsterSpawnRoom {
  id: string;
  deck: Deck;
  limits: Limits;
  capacity: number;
  weight: number;
  onlyPreferred?: true;
  needsOpenContainer?: true;
  group?: 'n1-n3' | 'west-south' | 'bridge-north';
}

function room(deck: Deck, id: string, limits: Limits,
  options: Partial<Pick<MonsterSpawnRoom, 'weight' | 'capacity' | 'onlyPreferred' | 'needsOpenContainer' | 'group'>> = {},
): MonsterSpawnRoom {
  return { id, deck, limits, capacity: Object.values(limits).reduce((sum, count) => sum + count, 0), weight: 1, ...options };
}

// S4 §三. Named deck zones and repeated cabins have distinct sampling IDs;
// ordinary junctions and unique enclosed rooms use their existing layout IDs.
export const MONSTER_SPAWN_ROOMS: readonly MonsterSpawnRoom[] = [
  room('L0', 'forecastle', { A: 4, B: 2, C: 4 }, { capacity: 6 }),
  room('L0', 'deckCargoLanes', { A: 5, B: 2, C: 5 }, { capacity: 7 }),
  room('L0', 'brokenBridgeDeck', { A: 4, B: 2, C: 4 }, { capacity: 6 }),
  room('L0', 'crane1', { A: 4, B: 2, C: 4 }, { capacity: 6, weight: 2 }),
  room('L0', 'deckCrossLane', { A: 4, B: 2, C: 4 }, { capacity: 6, weight: 2 }),
  room('L0', 'deckA5Outer', { A: 3, B: 2, C: 3 }, { capacity: 5, weight: 2 }),
  room('L0', 'deckB5Outer', { A: 3, B: 2, C: 3 }, { capacity: 5, weight: 2 }),
  room('L0', 'openDeckContainer', { A: 1, B: 1 }, { capacity: 1, needsOpenContainer: true }),
  room('L0', 'l0Lounge', { A: 3 }),
  room('L0', 'l0Kitchen', { A: 3, B: 2 }),
  room('L0', 'l0KitchenPrep', { D: 1 }),
  room('L0', 'RM-M01', { A: 4, B: 2 }),
  room('L0', 'l0MessOuter', { C: 2 }),
  room('L0', 'l0SouthLink', { C: 2 }),
  room('L0', 'RM-M02', { B: 1, D: 1 }),
  room('B1', 'anchorLocker', { A: 3 }),
  room('B1', 'b1ForeCorridor', { B: 2, C: 2 }),
  room('B1', 'b1CentralCorridor', { C: 2 }),
  room('B1', 'damageControl', { B: 1, D: 1 }),
  room('B1', 'cargoCatwalkWest', { B: 1, C: 1, D: 1 }),
  room('B1', 'cargoCatwalkEast', { A: 2, C: 2 }),
  room('B1', 'tallyOffice', { A: 2 }),
  ...['5:-3.5', '11:-3.5', '17:-3.5', '11:3.5', '17:3.5'].map(site =>
    room('B1', `RM-S01:B1:${site}`, { A: 1 })),
  room('B1', 'crewLounge', { A: 4, B: 1 }),
  room('B1', 'engineCatwalk', { D: 1 }),
  room('B1', 'engineControl', { B: 1, C: 2 }),
  room('B2', 'foreCorridor', { E: 1 }, { onlyPreferred: true }),
  room('B2', 'RM-S02', { A: 1, D: 1 }),
  room('B2', 'RM-L01', { A: 3, B: 1, C: 2, D: 1, E: 2 }),
  room('B2', 'RM-L02', { A: 4, B: 2, C: 3, D: 2 }),
  ...['n1', 'n2', 'n3'].map(id => room('B2', id, { A: 1 }, { group: 'n1-n3' })),
  room('B2', 'RM-M03', { D: 1 }, { onlyPreferred: true }),
  room('B2', 'RM-S04', { B: 1 }),
  room('B2', 'westCorridor', { B: 1, C: 2 }, { group: 'west-south' }),
  ...['southTurn', 'starboardGallery'].map(id =>
    room('B2', id, { C: 2 }, { group: 'west-south' })),
  room('B2', 'RM-L03', { A: 5, B: 2, C: 3, D: 2, E: 2 }),
  room('L+1', 'RM-S01:L+1:31:0', { A: 1 }),
  room('L+1', 'RM-S01:L+1:46:3', { A: 1 }),
  room('L+1', 'l1Port', { C: 2 }),
  room('L+1', 'l1Starboard', { C: 2 }),
  room('L+1', 'l1Muster', { A: 3 }),
  room('L+1', 'l1Briefing', { A: 2, B: 1 }),
  room('L+1', 'RM-S03', { D: 1 }),
  room('L+2', 'l2Bridge', { C: 2, D: 2, E: 1 }, { group: 'bridge-north' }),
  room('L+2', 'l2NorthChart', { C: 2, D: 2, E: 1 }, { group: 'bridge-north' }),
  room('L+2', 'l2Radio', { A: 2 }),
  room('L+2', 'l2StarboardWing', { C: 2 }),
  room('L+2', 'l2RadarDeck', { E: 2 }),
];

export const SPAWN_GROUP_LIMITS = {
  'n1-n3': { A: 1 },
  'west-south': { B: 1, C: 2 },
  'bridge-north': { C: 4, D: 2, E: 1 },
} as const satisfies Record<NonNullable<MonsterSpawnRoom['group']>, Limits>;

export interface SpawnReservation {
  rooms: readonly string[];
  kind: MonsterKind;
  count: number;
  minContract: ContractId;
}
export const FIRST_SPAWN_RESERVATIONS: readonly SpawnReservation[] = [
  { rooms: ['foreCorridor'], kind: 'E', count: 1, minContract: 'A' },
  { rooms: ['RM-S02'], kind: 'D', count: 1, minContract: 'S' },
  { rooms: ['RM-L03'], kind: 'E', count: 1, minContract: 'SSS' },
  { rooms: ['RM-L01'], kind: 'A', count: 2, minContract: 'SSS' },
  { rooms: ['RM-L01'], kind: 'B', count: 1, minContract: 'SSS' },
  { rooms: ['RM-L01'], kind: 'C', count: 1, minContract: 'SSS' },
  { rooms: ['RM-L01'], kind: 'D', count: 1, minContract: 'SSS' },
  { rooms: ['RM-L01'], kind: 'E', count: 2, minContract: 'SSS' },
  { rooms: ['n1', 'n2', 'n3'], kind: 'A', count: 1, minContract: 'SSS' },
  { rooms: ['westCorridor'], kind: 'B', count: 1, minContract: 'SSS' },
  { rooms: ['westCorridor', 'southTurn', 'starboardGallery'], kind: 'C', count: 1, minContract: 'SSS' },
  { rooms: ['l2Bridge', 'l2NorthChart'], kind: 'D', count: 2, minContract: 'SSS' },
  { rooms: ['l2Bridge', 'l2NorthChart'], kind: 'E', count: 1, minContract: 'SSS' },
  { rooms: ['l2Bridge'], kind: 'C', count: 1, minContract: 'SSS' },
  { rooms: ['l2NorthChart'], kind: 'C', count: 1, minContract: 'SSS' },
  { rooms: ['l2Radio'], kind: 'A', count: 2, minContract: 'SSS' },
  { rooms: ['l2StarboardWing'], kind: 'C', count: 1, minContract: 'SSS' },
  { rooms: ['l2RadarDeck'], kind: 'E', count: 2, minContract: 'SSS' },
];
