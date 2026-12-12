import type { Quality } from './config.ts';
import type { Point } from './ship.ts';

export const SOCKET_SIZES = { A: [1.6, 2.2], B: [2.0, 2.3] } as const;
export type SocketType = keyof typeof SOCKET_SIZES;
export type Deck = 'L+2' | 'L+1' | 'L0' | 'B1' | 'B2';
export type Range = readonly [number, number];
export type Side = 'bow' | 'stern' | 'port' | 'starboard';
export interface Socket {
  side: Side;
  type: SocketType;
  pos: Point;
  normal: Point;
  acceptsWide?: true;
  width?: number;
  passage?: 'clear' | 'blocked';
  exterior?: true;
}
export interface ChestSlot {
  pos: Point;
  activation: number;
  weights: Readonly<Partial<Record<Quality, number>>>;
}
export interface SpawnPoint {
  pos: Point;
  trigger: number;
  count: Range;
  elites: number;
}
export interface RoomModule {
  size: Point;
  sockets: readonly Socket[];
  chests: readonly ChestSlot[];
  spawns: readonly SpawnPoint[];
  chestGroup?: Range;
  decks?: readonly Deck[];
  ring?: true;
  breach?: { pos: Point; size: readonly [number, number] };
}

// Standard deck boundaries and floor elevations (S4 §1.1). Only the lower three decks have loot quotas.
export const SHIP_SHELLS = {
  'L+2': { floor: -20, minX: 14, maxX: 46, halfX: 16, halfZ: 11, chestQuota: [0, 0] },
  'L+1': { floor: -24, minX: 16, maxX: 50, halfX: 17, halfZ: 8, chestQuota: [0, 0] },
  L0: { floor: -28, minX: -58, maxX: 58, halfX: 58, halfZ: 11, chestQuota: [4, 7] },
  B1: { floor: -32, minX: -52, maxX: 52, halfX: 52, halfZ: 9, chestQuota: [6, 10] },
  B2: { floor: -36, minX: -44, maxX: 44, halfX: 44, halfZ: 7, chestQuota: [5, 9] },
} as const;
export const SUBMARINE: Point = [-27.2, -27.85, -21];
export const FREIGHTER_PREVIEW_X = 800;
export const BOARDING: Point = [-20, -28, -11];
// Start just outside the port boarding gate so the hull and stacked containers sit clearly inside the 12 m fog.
const hatch: Point = [SUBMARINE[0], SUBMARINE[1]+2.25, SUBMARINE[2]];
const exit: Point = [BOARDING[0]-1.2, BOARDING[1]+2.4, BOARDING[2]-6.0];
const dx=BOARDING[0]-exit[0], dz=BOARDING[2]-exit[2];
export const SUB_DIVE = {
  mooring: SUBMARINE, spawn: exit, extraction: hatch,
  yaw: Math.atan2(dx,-dz), pitch: Math.atan2(BOARDING[1]+1.2-exit[1],Math.hypot(dx,dz)),
} as const;

// Inner faces of the six invisible sea boundaries.
export const DIVE_BOUNDS = { min: [-78,-36.5,-62], max: [78,0,31] } as const;
export const SHIP_CHEST_CAP = 26;
export const MAX_RETURN_METERS = 180;

export const SHAFTS = {
  V4: { x: 24, z: 0, decks: ['B2','B1','L0','L+1','L+2'], footprint: [8,6], kind: 'stairs' },
  V5: { x: 36, z: 0, decks: ['B2','B1','L0','L+1','L+2'], footprint: [4,4], kind: 'view' },
  V6: { x: -40, z: 0, decks: ['B2','B1','L0'], footprint: [4,4], kind: 'ladder' },
} as const;
export type ShaftId = keyof typeof SHAFTS;

const normal: Record<Side, Point> = {
  bow: [-1, 0, 0], stern: [1, 0, 0], port: [0, 0, -1], starboard: [0, 0, 1],
};
const socket = (side: Side, size: Point, offset = 0, type: SocketType = 'A'): Socket => {
  const [x, , z] = normal[side];
  return { side, type, pos: [x * size[0] / 2 + (z ? offset : 0), 0.125, z * size[2] / 2 + (x ? offset : 0)], normal: normal[side] };
};
const doors = (size: Point, ...sides: Side[]) => sides.map(side => socket(side, size));
const longDoors = (size: Point, ...sides: Side[]) =>
  sides.flatMap(side => [-4, 4].map(offset => socket(side, size, offset, 'B')));
const slots = (weights: ChestSlot['weights'], ...points: readonly (readonly [number, Point])[]): ChestSlot[] =>
  points.map(([activation, pos]) => ({ pos, activation, weights }));
const spawn = (pos: Point, trigger: number, count: Range, elites = 0): SpawnPoint[] =>
  [{ pos, trigger, count, elites }];

const con: Point = [4, 2.8, 4], stairs: Point = [8, 3.5, 6], shaft: Point = [4, 3.5, 4];
const small: Point = [4, 2.8, 6], secret: Point = [4, 2.8, 4], medium: Point = [8, 3, 6];
const mess: Point = [10, 3, 8];
const sickbaySize:Point=[8,2.8125,6];
const hold: Point = [16, 6, 12], engine: Point = [16, 6.5, 12];
const catwalkRise = SHIP_SHELLS.B1.floor - SHIP_SHELLS.B2.floor;
export const BREACH_CATWALK = {
  pos: [0, catwalkRise + 0.125, hold[2] / 2] as Point,
  size: SOCKET_SIZES.A,
};

const modules = {
  'CON-01': {
    size: con, sockets: doors(con, 'bow', 'stern'),
    chests: slots({ white: 70, blue: 30 }, [0.15, [1, 0, 0.75]]), spawns: [],
  },
  'CON-02': {
    size: con, sockets: doors(con, 'bow', 'stern', 'port', 'starboard')
      .map((door): Socket => ({ ...door, acceptsWide: true })),
    chests: slots({ white: 60, blue: 40 }, [0.2, [1.25, 0, 1.25]]),
    spawns: spawn([0, 1.125, 0], 0.35, [1, 1]),
  },
  'CON-03': {
    size: stairs, sockets: doors(stairs, 'bow', 'stern', 'port'),
    chests: slots({ white: 50, blue: 50 }, [0.3, [3, 0, -2]]), spawns: [],
  },
  'CON-04': {
    size: shaft, sockets: doors(shaft, 'bow', 'stern'),
    chests: slots({ white: 50, blue: 50 }, [0.25, [1.5, 0, 1.5]]), spawns: [],
  },
  'RM-S01': {
    size: small, sockets: doors(small, 'bow'),
    chests: slots({ white: 55, blue: 40, purple: 5 }, [0.85, [-1.125, 0, 2.4375]], [0.45, [1, 0, -2]]),
    spawns: spawn([1, 1.125, -1], 0.25, [1, 1]),
  },
  'RM-S02': {
    size: small, sockets: doors(small, 'bow'),
    chests: slots({ white: 25, blue: 45, purple: 30 }, [0.7, [1, 0, 0]], [0.6, [0.5, 0.75, -2.25]]),
    spawns: spawn([0.5, 1.125, 0], 0.4, [1, 1]),
  },
  'RM-S03': {
    size: sickbaySize, sockets: doors(sickbaySize, 'bow', 'stern'), chestGroup: [2, 2],
    chests: slots({ blue: 50, purple: 40, gold: 10 }, [0.8, [0.75, 0, -2]], [0.8, [1, 0, 2]]),
    spawns: spawn([0.75, 1.125, 1.5], 0.35, [1, 2]),
  },
  'RM-S04': {
    size: small, sockets: doors(small, 'bow', 'stern'),
    chests: slots({ blue: 35, purple: 50, gold: 15 }, [0.75, [-1, 0, -2]], [0.75, [1, 0, 2]]),
    spawns: spawn([0, 1.125, 0], 0.5, [1, 2]),
  },
  'RM-S05': {
    size: secret, sockets: doors(secret, 'bow'), decks: ['B2'], chestGroup: [1, 2],
    chests: slots({ purple: 45, gold: 45, red: 10 }, [1, [1, 0, -1]], [1, [1, 0, 1]]),
    spawns: spawn([0.5, 1.125, 0], 0.75, [2, 2]),
  },
  'RM-M01': {
    size: mess, sockets: doors(mess, 'bow', 'stern'), chestGroup: [1, 2], ring: true,
    chests: slots({ white: 20, blue: 45, purple: 30, gold: 5 },
      [0.8, [-2.5, 0, -2]], [0.8, [2.5, 0, -2]], [0.8, [3, 0, 2]]),
    spawns: spawn([0, 1.125, 2], 0.65, [2, 3]),
  },
  'RM-M02': {
    size: medium, sockets: doors(medium, 'bow'), chestGroup: [2, 2], ring: true,
    chests: slots({ blue: 20, purple: 50, gold: 25, red: 5 },
      [0.9, [3, 0, -2]], [0.9, [3, 0, 0]], [0.9, [3, 0, 2]]),
    spawns: spawn([2.5, 1.125, 1.5], 0.8, [2, 3]),
  },
  'RM-M03': {
    size: medium, sockets: doors(medium, 'bow', 'port'), chestGroup: [2, 2], ring: true,
    chests: slots({ blue: 30, purple: 45, gold: 25 },
      [0.85, [2.75, 0, -2]], [0.85, [3, 0, 0]], [0.85, [2.75, 0, 2]]),
    spawns: spawn([2.5, 1.125, 1.5], 0.7, [2, 3]),
  },
  'RM-M04': {
    size: medium, sockets: doors(medium, 'bow'), chestGroup: [1, 2], ring: true,
    chests: slots({ purple: 20, gold: 60, red: 20 }, [1, [3, 0, -1.5]], [1, [3, 0, 1.5]]),
    spawns: spawn([0, 1.125, 2], 0.85, [2, 3]),
  },
  'RM-L01': {
    size: hold, sockets: longDoors(hold, 'bow', 'stern'), chestGroup: [2, 3], ring: true,
    decks: ['B2'],
    chests: slots({ blue: 25, purple: 45, gold: 25, red: 5 },
      [0.85, [-6, 0, -4.5]], [0.85, [-6, 0, 4.5]], [0.85, [6, 0, -4.5]], [0.85, [6, 0, 4.5]]),
    spawns: spawn([0, 1.125, 4.5], 0.9, [3, 5]),
  },
  'RM-L02': {
    size: hold, sockets: longDoors(hold, 'bow', 'stern'), chestGroup: [2, 2], ring: true,
    decks: ['B2'], breach: { pos: [0, 1.6, -6], size: [8, 3.2] },
    chests: slots({ blue: 30, purple: 45, gold: 25 },
      [0.8, [-6, 0, 4.5]], [0.8, [6, 0, -4.5]], [0.8, [6, 0, 4.5]]),
    spawns: spawn([0, 1.125, 4.5], 0.85, [3, 4]),
  },
  'RM-L03': {
    size: engine, sockets: longDoors(engine, 'bow'), chestGroup: [2, 3], ring: true,
    decks: ['B2'],
    chests: slots({ purple: 25, gold: 50, red: 25 },
      [1, [-6, 0, -4.5]], [1, [-6, 0, 4.5]], [1, [6, 0, -4.5]], [1, [6, 0, 4.5]]),
    spawns: spawn([6, 1.125, 0], 1, [5, 7], 1),
  },
} as const satisfies Record<string, RoomModule>;
export type RoomModuleId = keyof typeof modules;
export const ROOM_MODULES: Readonly<Record<RoomModuleId, RoomModule>> = modules;

// Local points on the aisle between the two rows of fixed-ship mess tables.
export const L0_MESS_CHESTS: readonly Point[] = [[-2.5,0,0],[0,0,0],[2.5,0,0]];
export const L0_MESS_SPAWN: Point = [1.25,1.125,0];

// Keep the lab fixture at its original dimensions. The ship has a longer mess.
export function fixedRoomSize(module: RoomModuleId, deck: Deck): Point {
  const [length,,width] = ROOM_MODULES[module].size;
  return [deck === 'L0' && module === 'RM-M01' ? 12 : length, module.startsWith('RM-L') ? 8 : 4, width];
}

export function fixedRoomSockets(module: RoomModuleId, deck: Deck): readonly Socket[] {
  const size = fixedRoomSize(module, deck);
  if (deck === 'L0' && module === 'RM-M01') return [socket('bow',size), {...socket('port',size),width:2}];
  if (deck === 'L+1' && module === 'RM-S03') return [socket('bow',size), {...socket('stern',size),exterior:true}];
  if (module === 'CON-04') return [{ ...socket('stern', size), width: 1.8, passage: 'clear' }];
  if (module === 'CON-03') return deck === 'L+2' ? doors(size, 'port')
    : deck === 'L0' || deck === 'L+1' ? doors(size, 'bow') : doors(size, 'bow', 'port');
  if (deck === 'B2') {
    switch (module) {
      case 'RM-L01': return [socket('bow', size, 1), ...longDoors(size, 'stern')];
      case 'RM-L02': return [...longDoors(size, 'bow'), socket('stern', size)];
      case 'RM-L03': return [-4.5,4.5].map(z => socket('bow', size, z));
      case 'RM-M03':
      case 'RM-S04': return doors(size, 'port');
    }
  }
  return ROOM_MODULES[module].sockets;
}

type FixedSite = readonly [RoomModuleId, number, number, (0 | 1 | 2 | 3)?];
export const FIXED_SITES: Readonly<Record<Deck, readonly FixedSite[]>> = {
  'L+2': [['RM-M04',31,2,1]],
  'L+1': [['RM-S01',31,0,1], ['RM-S01',46,3], ['RM-S03',44,-3]],
  L0: [
    ['RM-M02',31,-1,3], ['RM-M01',44,4],
  ],
  B1: [
    ['RM-S01',5,-3.5,3], ['RM-S01',11,-3.5,3], ['RM-S01',17,-3.5,3],
    ['RM-S01',11,3.5,1], ['RM-S01',17,3.5,1],
  ],
  B2: [
    ['RM-S02',-35,3.5,1], ['RM-S05',-32,-3.5,3],
    ['RM-L01',-22,-1], ['RM-L02',-6,-1], ['RM-M03',6,4], ['RM-S04',12,4], ['RM-L03',36,0],
  ],
};

type Opening = readonly [side: Side, offset: number, type?: SocketType, passage?: Socket['passage'], width?: number, exterior?: true];
function junction(x: number, z: number, length: number, width: number, openings: readonly Opening[]) {
  const size: Point = [length, 4, width];
  const sockets = openings.map(([side, offset, type, passage, width, exterior]): Socket =>
    ({ ...socket(side, size, offset, type), passage, width, exterior }));
  return { x, z, size, sockets };
}
export const B2_JUNCTIONS = {
  foreCorridor: junction(-34,0,8,3, [
    ['bow',0,'A','clear',1.8], ['stern',0], ['port',2], ['starboard',-1],
  ]),
  westCorridor: junction(11,-1,18,4, [
    ['bow',0], ['stern',1], ['port',-6,'A'], ['port',0,'A'], ['port',6,'A'],
    ['starboard',-5], ['starboard',1], ['starboard',6,'A','clear',6],
  ]),
  n1: junction(5,-5,6,4,[['starboard',0,'A']]),
  n2: junction(11,-5,6,4,[['starboard',0,'A']]),
  n3: junction(17,-5,6,4,[['starboard',0,'A']]),
  southTurn: junction(17,3.5,6,5,[['port',0,'A','clear',6], ['stern',1,'A','clear',3]]),
  portGallery: junction(24,-4.5,8,3,[['starboard',0], ['stern',0]]),
  starboardGallery: junction(24,4.5,8,3,[['bow',0,'A','clear',3], ['stern',0]]),
};
// Plan boundaries and aperture centers are in world metres. A width alone
// denotes an open span; a doorway with a nonstandard width is marked 'door'.
type PlanOpening = readonly [Side, number, number?, ('door'|'exit')?];
function planSite(x0:number, x1:number, z0:number, z1:number, openings:readonly PlanOpening[]) {
  const x=(x0+x1)/2, z=(z0+z1)/2;
  return junction(x,z,x1-x0,z1-z0,openings.map(([side,center,width,leaf]) => [
    side, center-(side==='bow'||side==='stern'?z:x), 'A', width!==undefined && !leaf?'clear':undefined, width,
    leaf==='exit' ? true : undefined,
  ]));
}
export const B1_JUNCTIONS = {
  anchorLocker: planSite(-48,-42,-3.5,3.5,[['port',-45]]),
  b1ForeCorridor: planSite(-38,-30,-1.5,1.5,[['bow',0,1.8],['stern',0,3],['port',-36.5,3],['starboard',-33.5]]),
  anchorBypass: planSite(-46,-35,-6.5,-3.5,[['starboard',-45],['starboard',-36.5,3]]),
  anchorTurn: planSite(-38,-35,-3.5,-1.5,[['port',-36.5,3],['starboard',-36.5,3]]),
  paintLocker: planSite(-37,-30,1.5,7.5,[['port',-33.5]]),
  cargoLanding: planSite(-30,-28,-1.5,3,[['bow',0,3],['starboard',-29,2]]),
  cargoCatwalkWest: planSite(-30,-14,3,5,[['port',-29,2],['stern',4,2],['starboard',-24]]),
  cargoCatwalkEast: planSite(-14,2,3,5,[['bow',4,2],['stern',4,2],['starboard',-6]]),
  damageControl: planSite(-28,-20,5,8.5,[['port',-24]]),
  tallyOffice: planSite(-8,-4,5,8.5,[['port',-6]]),
  cargoTurn: planSite(2,8,1.5,5,[['bow',4,2],['port',5,6],['starboard',5]]),
  b1CentralCorridor: planSite(2,20,-1.5,1.5,[
    ['port',5],['port',11],['port',17],['starboard',5,6],['starboard',11],['starboard',17],['stern',0],
  ]),
  washroom: planSite(2,8,5,8.5,[['port',5]]),
  b1StairLobby: planSite(20,28,-6,-3,[['starboard',24],['port',24,8],['stern',-4.5,3]]),
  crewLounge: planSite(20,28,-8.5,-6,[['starboard',24,8]]),
  engineCatwalk: planSite(28,44,-6,-3,[['bow',-4.5,3],['stern',-4.5,3]]),
  engineTurn: planSite(44,49.5,-6,-3,[['bow',-4.5,3],['starboard',47]]),
  engineControl: planSite(44,50,-3,4,[['port',47]]),
  cargoPipeBand: planSite(-30,2,-8.5,-7.5,[]),
  northPipeBand: planSite(2,19.5,-8.5,-6,[]),
  southPipeBand: planSite(8.5,19.5,6,8.5,[]),
};
export type B1JunctionId = keyof typeof B1_JUNCTIONS;
export type B2JunctionId = keyof typeof B2_JUNCTIONS;
export const L0_JUNCTIONS = {
  l0Pump: planSite(-45,-39,-8,-4,[['stern',-6,1.5,'door']]),
  l0Entrance: planSite(16,20,-3,3,[['bow',0,2,'door'],['stern',0],['port',18,4],['starboard',18,4]]),
  l0SouthLink: planSite(16,20,3,8,[['port',18,4],['stern',5.5,1.5,'door']]),
  l0NorthHall: planSite(16,28,-8,-3,[['starboard',18,4],['stern',-6.5,3]]),
  l0ColdBypass: planSite(28,34,-8,-5,[['bow',-6.5,3],['stern',-6.5,3]]),
  l0NorthMerge: planSite(34,38,-8,-2,[['bow',-6.5,3],['stern',-5,6]]),
  l0V5: planSite(34,38,-2,2,[]),
  l0Service: planSite(34,38,2,8,[['bow',5.5,1.5,'door'],['stern',4]]),
  l0Kitchen: planSite(20,34,3,8,[['bow',5.5,1.5,'door'],['stern',5.5,1.5,'door'],['port',31]]),
  l0Lounge: planSite(38,50,-8,0,[['bow',-5,6],['starboard',44,2,'door']]),
};
export type L0JunctionId = keyof typeof L0_JUNCTIONS;
export const L1_JUNCTIONS = {
  l1Foyer: planSite(18,20,-6,6,[['stern',-4.5,3],['stern',0],['stern',4.5,3]]),
  l1NorthStair: planSite(20,28,-6,-3,[['bow',-4.5,3],['stern',-4.5,3]]),
  l1NorthShaft: planSite(28,38,-6,-2,[['bow',-4.5,3],['port',31,2,'exit'],['starboard',31],['stern',-4,4]]),
  l1Southwest: planSite(20,28,3,6,[['bow',4.5,3],['stern',4.5]]),
  l1Cross: planSite(38,40,-6,0,[['bow',-4,4],['stern',-3],['starboard',39,2]]),
  l1Muster: planSite(38,44,0,6,[['port',39,2],['bow',4],['stern',3],['starboard',41,2,'exit']]),
  l1Briefing: planSite(28,38,2,6,[['bow',4.5],['stern',4]]),
  l1V5: planSite(34,38,-2,2,[]),
};
export const L2_JUNCTIONS = {
  l2Bridge: planSite(14,20,-6,6,[['port',17,2,'exit'],['starboard',17,2,'exit'],['stern',-4.5,3],['stern',4.5]]),
  l2NorthStair: planSite(20,28,-6,-3,[['bow',-4.5,3],['starboard',24],['stern',-4.5,3]]),
  l2NorthChart: planSite(28,34,-6,-2,[['bow',-4.5,3],['starboard',31],['stern',-4,1.6,'exit']]),
  l2Radio: planSite(20,28,3,6,[['bow',4.5]]),
};
export type L1JunctionId = keyof typeof L1_JUNCTIONS;
export type L2JunctionId = keyof typeof L2_JUNCTIONS;
export const UPPER_JUNCTIONS = {...L1_JUNCTIONS, ...L2_JUNCTIONS};
export type UpperJunctionId = keyof typeof UPPER_JUNCTIONS;
export type JunctionId = B1JunctionId | B2JunctionId | L0JunctionId | UpperJunctionId;

// These platforms live inside the specified 8 m room envelope on its upper storey.
export const UPPER_PLATFORM_HOST: Readonly<Partial<Record<JunctionId,RoomModuleId>>> = {
  cargoLanding:'RM-L01', cargoCatwalkWest:'RM-L01', cargoCatwalkEast:'RM-L02', engineCatwalk:'RM-L03',
};

// V5 is an exhaust sightline, never a navigable landing.
export const BREACH_HOLD_X = [-6] as const;
