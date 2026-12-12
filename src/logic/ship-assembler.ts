import { CONTRACT_ORDER, CONTRACTS, type ContractId, type Quality } from '../data/config.ts';
import {
  B1_JUNCTIONS, B2_JUNCTIONS, L0_JUNCTIONS, L1_JUNCTIONS, L2_JUNCTIONS, UPPER_PLATFORM_HOST, type JunctionId, FIXED_SITES, BOARDING, BREACH_CATWALK, fixedRoomSize, fixedRoomSockets, MAX_RETURN_METERS, ROOM_MODULES,
  L0_MESS_CHESTS, L0_MESS_SPAWN, SHAFTS, SHIP_CHEST_CAP, SHIP_SHELLS, SUBMARINE,
  type ChestSlot, type Deck, type Range, type RoomModuleId, type ShaftId, type Socket,
} from '../data/room-modules.ts';
import type { Point } from '../data/ship.ts';
import { distance } from './navigation.ts';

type DoorRef = readonly [room: number, door: number];
export interface PlacedDoor extends Pick<Socket, 'type' | 'passage' | 'width'> {
  pos: Point;
  normal: Point;
  state: 'open' | 'sealed';
  peer?: DoorRef | 'deck' | 'catwalk';
}
export interface PlacedRoom {
  module: RoomModuleId;
  deck: Deck;
  pos: Point;
  size: Point;
  turns: number;
  doors: PlacedDoor[];
  hydrant?:boolean;
  junction?:JunctionId;
}
export interface ActiveChest {
  room: number;
  slot: number;
  pos: Point;
  quality: Quality;
  returnPath: Point[];
  returnMeters: number;
}
export interface MonsterWave {
  room: number;
  pos: Point;
  count: number;
  elites: number;
}
export type ShipVariant = 'deck' | 'full';
export const shipVariant = (rank: ContractId): ShipVariant => rank === 'C' || rank === 'B' ? 'deck' : 'full';

export interface AssembledShip {
  rooms: PlacedRoom[];
  shafts: typeof SHAFTS;
  submarine: Point;
  boarding: Point;
  breach: Point | null;
  catwalk: { room: number; door: DoorRef; pos: Point; size: typeof BREACH_CATWALK.size } | null;
  chests: ActiveChest[];
  waves: MonsterWave[];
  maxReturnMeters: number;
}

const DECKS: Deck[] = ['L0', 'B1', 'B2', 'L+1', 'L+2'];
const QUALITY_ORDER: Quality[] = ['white', 'blue', 'purple', 'gold', 'red'];
const SWIM_Y = 1.125;
const DECK_LANE_Z = -10.5;

function seededRandom(seed: number) {
  // Fold higher seed bits before Mulberry32's 32-bit mixing.
  let state = (seed ^ Math.imul(Math.floor(seed / 4294967296), 0x9e3779b1)) >>> 0;
  return () => {
    let n = state = (state + 0x6d2b79f5) >>> 0;
    n = Math.imul(n ^ n >>> 15, n | 1);
    n ^= n + Math.imul(n ^ n >>> 7, n | 61);
    return ((n ^ n >>> 14) >>> 0) / 4294967296;
  };
}
const integer = (random: () => number, [min, max]: Range): number => min + Math.floor(random() * (max - min + 1));
function shuffle<T>(values: T[], random: () => number): T[] {
  for (let i = values.length - 1; i > 0; i--) {
    const j = integer(random, [0, i]);
    [values[i], values[j]] = [values[j], values[i]];
  }
  return values;
}

const add = (a: Point, b: Point): Point => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
function rotate([x, y, z]: Point, turns: number): Point {
  for (let step = 0; step < turns; step++) [x, z] = [z === 0 ? 0 : -z, x];
  return [x, y, z];
}
const world = (room: PlacedRoom, point: Point): Point => add(room.pos, rotate(point, room.turns));
const samePoint = (a: Point, b: Point) => a.every((value, axis) => value === b[axis]);
const opposite = (a: Point, b: Point) => a.every((value, axis) => value + b[axis] === 0);

function makeRoom(module: RoomModuleId, deck: Deck, pos: Point, turns: number, size: Point, sockets: readonly Socket[]): PlacedRoom {
  const [length, height, width] = size;
  const doors = sockets.map(({ type, width, passage, pos: local, normal, exterior }): PlacedDoor => ({
    type, width, passage, pos: add(pos, rotate(local, turns)), normal: rotate(normal, turns),
    ...(exterior ? {state:'open',peer:'deck'} : {state:'sealed'}),
  }));
  return { module, deck, pos, turns, size: turns % 2 === 0 ? [length, height, width] : [width, height, length], doors };
}

function fits(room: PlacedRoom, rooms: readonly PlacedRoom[]): boolean {
  const { minX, maxX, halfZ } = SHIP_SHELLS[room.deck];
  if (room.pos[0] - room.size[0]/2 < minX || room.pos[0] + room.size[0]/2 > maxX ||
      Math.abs(room.pos[2]) + room.size[2]/2 > halfZ) return false;
  return !rooms.some(other =>
    !(room.junction && UPPER_PLATFORM_HOST[room.junction] === other.module && other.deck === 'B2') &&
    Math.abs(room.pos[0] - other.pos[0]) < (room.size[0] + other.size[0]) / 2 &&
    Math.abs(room.pos[2] - other.pos[2]) < (room.size[2] + other.size[2]) / 2 &&
    room.pos[1] < other.pos[1] + other.size[1] && other.pos[1] < room.pos[1] + room.size[1]);
}

function place(rooms: PlacedRoom[], room: PlacedRoom): number {
  if (!fits(room, rooms)) throw new Error(`Fixed room ${room.junction ?? room.module} at ${room.pos} does not fit`);
  const id = rooms.length;
  for (const [i, other] of rooms.entries()) {
    if (other.deck !== room.deck) continue;
    for (const [j, peer] of other.doors.entries()) {
      if (peer.peer !== undefined) continue;
      const k = room.doors.findIndex(door => door.peer === undefined
        && opposite(door.normal, peer.normal) && samePoint(door.pos, peer.pos));
      if (k === -1) continue;
      const state = peer.passage === 'blocked' ? 'sealed' : 'open';
      Object.assign(peer, { state, peer: [id, k] });
      Object.assign(room.doors[k], { state, peer: [i, j] });
    }
  }
  rooms.push(room);
  return id;
}


type Landings = [Deck, number][];
function layout(variant: ShipVariant) {
  const open = (deck: Deck) => variant === 'full' || (deck !== 'B1' && deck !== 'B2');
  const rooms: PlacedRoom[] = [];
  const landings = new Map<ShaftId, Landings>();
  function fixed(module: RoomModuleId, deck: Deck, x: number, z: number, turns = 0) {
    return place(rooms, makeRoom(module, deck, [x, SHIP_SHELLS[deck].floor, z], turns,
      fixedRoomSize(module, deck), fixedRoomSockets(module, deck)));
  }
  for (const shaft of ['V4', 'V6'] as const) {
    if (shaft === 'V6' && variant === 'deck') continue;
    const { x, z, decks } = SHAFTS[shaft];
    landings.set(shaft, decks.filter(open).map(deck => [deck, fixed(shaft === 'V4' ? 'CON-03' : 'CON-04', deck, x, z)]));
  }
  for (const deck of ['L0','B1','B2'] as const) {
    if (!open(deck)) continue;
    for (const [module, x, z, turns] of FIXED_SITES[deck]) fixed(module, deck, x, z, turns);
  }
  for (const [deck, sites] of [
    ['B2', B2_JUNCTIONS], ['B1', B1_JUNCTIONS], ['L0', L0_JUNCTIONS],
    ['L+1', L1_JUNCTIONS], ['L+2', L2_JUNCTIONS],
  ] as const) {
    if (!open(deck)) continue;
    if (deck === 'L+1' || deck === 'L+2') {
      for (const [module, x, z, turns] of FIXED_SITES[deck]) fixed(module, deck, x, z, turns);
    }
    for (const [key, site] of Object.entries(sites)) {
      const room = makeRoom('CON-02',deck,[site.x,SHIP_SHELLS[deck].floor,site.z],0,site.size,site.sockets);
      room.junction = key as JunctionId;
      place(rooms,room);
    }
  }
  let catwalk: AssembledShip['catwalk'] = null;
  if (variant === 'full') {
    const breachRoom = rooms.findIndex(room => room.module === 'RM-L02');
    const catwalkPos = world(rooms[breachRoom], BREACH_CATWALK.pos);
    const catwalkRoom = rooms.findIndex(room => room.junction === 'cargoCatwalkEast');
    const catwalkDoor = rooms[catwalkRoom].doors.findIndex(door => samePoint(door.pos, catwalkPos));
    catwalk = {
      room: breachRoom, door: [catwalkRoom, catwalkDoor], pos: catwalkPos, size: BREACH_CATWALK.size,
    };
  }
  const portals: DoorRef[] = [];
  for (const [index, room] of rooms.entries()) {
    for (const [d, door] of room.doors.entries()) {
      if (room.deck === 'L0' && (room.module === 'CON-04' || room.junction === 'l0Pump' ||
          (room.junction === 'l0Entrance' && door.normal[0] === -1))) {
        Object.assign(door, { state:'open', peer:'deck' });
      }
      if (door.peer === 'deck') portals.push([index,d]);
    }
  }
  return { rooms, portals, landings, catwalk };
}

interface RouteNode { pos: Point; edges: { to: number; meters: number }[] }
function navigation(
  rooms: PlacedRoom[], portals: DoorRef[], landings: Map<ShaftId, Landings>,
  catwalk: AssembledShip['catwalk'], breach: Point | null,
) {
  const nodes: RouteNode[] = [];
  const node = (pos: Point) => nodes.push({ pos, edges: [] }) - 1;
  const link = (a: number, b: number) => {
    const meters = distance(nodes[a].pos, nodes[b].pos);
    nodes[a].edges.push({ to: b, meters });
    nodes[b].edges.push({ to: a, meters });
  };
  const root = node(SUBMARINE);
  const boarding = node(BOARDING);
  link(root, boarding);

  function perimeter(room: PlacedRoom, y: number) {
    const halfX = room.size[0] / 2 - 1, halfZ = room.size[2] / 2 - 1;
    // Stay on the perimeter lane through rooms with an island, even between opposite doors.
    const corners: Point[] = [[-halfX, y, -halfZ], [halfX, y, -halfZ], [halfX, y, halfZ], [-halfX, y, halfZ]];
    const ring = corners.map(([x, height, z]) => node([room.pos[0] + x, height, room.pos[2] + z]));
    for (let i = 0; i < ring.length; i++) link(ring[i], ring[(i + 1) % ring.length]);
    return (id: number) => {
      const [x, , z] = nodes[id].pos;
      const nearest = corners.map(([dx, , dz], i) => {
        const j = (i + 1) % corners.length;
        const a = room.pos[0] + dx, b = room.pos[2] + dz;
        const projection: Point = dx === corners[j][0]
          ? [a, y, Math.max(room.pos[2] - halfZ, Math.min(room.pos[2] + halfZ, z))]
          : [Math.max(room.pos[0] - halfX, Math.min(room.pos[0] + halfX, x)), y, b];
        return { i, j, projection, meters: distance(nodes[id].pos, projection) };
      }).sort((a, b) => a.meters - b.meters)[0];
      const approach = node(nearest.projection);
      link(id, approach);
      link(approach, ring[nearest.i]);
      link(approach, ring[nearest.j]);
    };
  }
  const access = rooms.map(room => {
    const y = room.pos[1] + SWIM_Y;
    if (room.doors.every(door => door.passage === 'blocked')) return () => {};
    if (room.deck === 'L0' && room.module === 'RM-M02') {
      // The cold room's central aisle runs from its southern door to the stock at the back.
      const back = node(world(room,[3,SWIM_Y,0]));
      return (id: number) => link(id,back);
    }
    if (room.deck === 'L0' && room.module === 'RM-M01') {
      const west = node(world(room,[-4.5,SWIM_Y,0]));
      const northwest = node(world(room,[-4.5,SWIM_Y,-3]));
      link(west,northwest);
      return (id: number) => {
        if (nodes[id].pos[2] === room.pos[2]) { link(id,west); return; }
        // Follow the serving side of the first row, then turn around the west end of the table.
        const corner = node([nodes[id].pos[0],y,nodes[northwest].pos[2]]);
        link(id,corner);
        link(corner,northwest);
      };
    }
    if (ROOM_MODULES[room.module].ring) return perimeter(room, y);
    const center = node([room.pos[0], y, room.pos[2]]);
    return (id: number) => link(center, id);
  });
  if (breach && catwalk) {
    const escape = node(breach);
    const outside = node([breach[0], breach[1], -SHIP_SHELLS.L0.halfZ - 0.5]);
    link(root, outside);
    link(outside, escape);
    access[catwalk.room](escape);
  }

  const doors = rooms.map((room, i) => room.doors.map(door => {
    if (door.state === 'sealed') return -1;
    const id = node(add(door.pos, [0, SWIM_Y - 0.125, 0]));
    access[i](id);
    return id;
  }));
  for (const [i, room] of rooms.entries()) {
    for (const [d, door] of room.doors.entries()) {
      if (door.state === 'open' && typeof door.peer === 'object' && door.peer[0] > i) link(doors[i][d], doors[door.peer[0]][door.peer[1]]);
    }
  }
  const deckLane = node([BOARDING[0], BOARDING[1] + SWIM_Y, DECK_LANE_Z]);
  link(boarding, deckLane);
  for (const [room, door] of portals) {
    const id = doors[room][door];
    const [x, y, z] = nodes[id].pos;
    if (rooms[room].deck !== 'L0') {
      // Leave the building before ascending over the rail. At the boat door,
      // pass forward of the davits. Cross from starboard ahead of the bridge.
      const [nx,,nz] = rooms[room].doors[door].normal;
      const outsideX = x + nx, outsideZ = z + nz;
      const high = y + 1.125;
      let last = id;
      const via = (point: Point) => { const next = node(point); link(last,next); last = next; };
      via([outsideX,y,outsideZ]);
      via([outsideX,high,outsideZ]);
      const railX = rooms[room].junction === 'l1Muster' ? 39 : outsideX;
      if (railX !== outsideX) via([railX,high,outsideZ]);
      if (nz === 1) {
        via([railX,high,13]);
        via([13,high,13]);
        via([13,high,-13]);
      } else {
        via([railX,high,-13]);
      }
      via([BOARDING[0],high,-13]);
      link(last,deckLane);
      continue;
    }
    // Clear the facade before turning along the deck. At the bow the route
    // passes east of the pump house and companionway, west of the crane.
    const laneX = rooms[room].junction === 'l0Entrance' ? x - 1 : -37;
    const threshold = node([laneX,y,z]);
    const approach = node([laneX,y,DECK_LANE_Z]);
    link(id, threshold);
    link(threshold, approach);
    link(approach, deckLane);
  }
  if (catwalk && breach) {
    // Swim over the inner rail before descending. A straight line from the
    // tally doorway to the lower deck would go through the steel grating.
    const upperY = SHIP_SHELLS.B1.floor + 2;
    const innerRail = node([breach[0], upperY, B1_JUNCTIONS.cargoCatwalkEast.z - 1]);
    access[catwalk.door[0]](innerRail);
    const upperBreach = node([breach[0], upperY, breach[2] + 1]);
    const lowerBreach = node([breach[0], breach[1], breach[2] + 1]);
    link(innerRail,upperBreach);
    access[catwalk.room](lowerBreach);
    link(upperBreach,lowerBreach);
  }
  for (const [shaft, stops] of landings) {
    const { x, z, kind } = SHAFTS[shaft];
    const ids = stops.map(([deck, room]) => {
      const id = node([x, SHIP_SHELLS[deck].floor + SWIM_Y, z]);
      access[room](id);
      return id;
    });
    for (let i = 1; i < ids.length; i++) {
      const a = ids[i - 1], b = ids[i];
      if (kind === 'stairs') {
        const halfRun = Math.min(rooms[stops[i - 1][1]].size[0], rooms[stops[i][1]].size[0]) / 2 - 1;
        const turn = node([x + halfRun, (nodes[a].pos[1] + nodes[b].pos[1]) / 2, z]);
        link(a, turn);
        link(turn, b);
      } else {
        link(a, b);
      }
    }
  }
  const slots = rooms.map((room, r) => room.junction ? [] : ROOM_MODULES[room.module].chests.map((slot,i) => {
    const pos = room.deck === 'L0' && room.module === 'RM-M01' ? L0_MESS_CHESTS[i] : slot.pos;
    const id = node(world(room, pos));
    access[r](id);
    return id;
  }));

  const distances = nodes.map(() => Infinity), next = nodes.map(() => -1);
  const pending = new Set<number>([root]);
  distances[root] = 0;
  while (pending.size > 0) {
    let id = pending.values().next().value!;
    for (const other of pending) if (distances[other] < distances[id]) id = other;
    pending.delete(id);
    for (const { to, meters } of nodes[id].edges) {
      const total = distances[id] + meters;
      if (total >= distances[to]) continue;
      distances[to] = total;
      next[to] = id;
      pending.add(to);
    }
  }
  const maxReturnMeters = Math.max(...distances);
  if (!Number.isFinite(maxReturnMeters)) throw new Error(`Unreachable return waypoint at ${nodes[distances.indexOf(Infinity)].pos}`);
  if (maxReturnMeters > MAX_RETURN_METERS) throw new Error(`Ship return route exceeds ${MAX_RETURN_METERS} m: ${maxReturnMeters}`);
  return {
    maxReturnMeters,
    route(room: number, slot: number) {
      const id = slots[room][slot], returnPath: Point[] = [];
      for (let cursor = id; cursor !== -1; cursor = next[cursor]) returnPath.push(nodes[cursor].pos);
      return { pos: nodes[id].pos, returnPath, returnMeters: distances[id] };
    },
  };
}

function rollQuality(weights: ChestSlot['weights'], rank: ContractId, random: () => number): Quality {
  const contract = CONTRACTS[rank];
  const ceiling = contract.ruby[1] > 0 ? 'red' : contract.gold[1] > 0 ? 'gold' : 'purple';
  const entries = Object.entries(weights) as [Quality, number][];
  let roll = random() * entries.reduce((total, [, weight]) => total + weight, 0);
  for (const [quality, weight] of entries) {
    roll -= weight;
    if (roll < 0) return QUALITY_ORDER[Math.min(QUALITY_ORDER.indexOf(quality), QUALITY_ORDER.indexOf(ceiling))];
  }
  throw new Error('Chest slot has no positive quality weight');
}

function rollSpawns(rooms: PlacedRoom[], rank: ContractId, random: () => number) {
  const waves: MonsterWave[] = [];
  let remaining = SHIP_CHEST_CAP;
  const slots = DECKS.flatMap(deck => {
    const guaranteed: { room: number; slot: number }[] = [], eligible: typeof guaranteed = [];
    for (const [room, placed] of rooms.entries()) {
      if (placed.deck !== deck || placed.junction) continue;
      // Upper cabin staging adds geometry only. Preserve the lower decks'
      // established seed stream and leave their salvage contract untouched.
      if ((deck === 'L+1' || deck === 'L+2') && placed.module.startsWith('RM')) continue;
      const { chests, chestGroup, spawns } = ROOM_MODULES[placed.module];
      for (const spawn of spawns) {
        if (random() < spawn.trigger) {
          const pos = deck === 'L0' && placed.module === 'RM-M01' ? L0_MESS_SPAWN : spawn.pos;
          waves.push({ room, pos: world(placed,pos), count: integer(random, spawn.count), elites: spawn.elites });
        }
      }
      if (chestGroup) {
        if (random() >= chests[0].activation) continue;
        const picked = shuffle(chests.map((_, slot) => ({ room, slot })), random)
          .slice(0, integer(random, chestGroup));
        const reserved = chests[0].activation === 1 ? chestGroup[0] : 0;
        guaranteed.push(...picked.slice(0, reserved));
        eligible.push(...picked.slice(reserved));
      } else {
        chests.forEach(({ activation }, slot) => {
          if (random() < activation) eligible.push({ room, slot });
        });
      }
    }
    const [min, max] = SHIP_SHELLS[deck].chestQuota;
    const deckQuota = Math.round(min + (max - min) * CONTRACT_ORDER.indexOf(rank) / (CONTRACT_ORDER.length - 1));
    const quota = Math.min(remaining, deckQuota);
    if (guaranteed.length > quota) throw new Error(`Guaranteed chests exceed the ${deck} quota`);
    const chosen = [...guaranteed, ...shuffle(eligible, random).slice(0, quota - guaranteed.length)];
    remaining -= chosen.length;
    return chosen;
  });
  return { slots, waves };
}

export function assembleShip(seed: number, contractRank: ContractId): AssembledShip {
  if (!Number.isSafeInteger(seed)) throw new RangeError('Ship seed must be a safe integer');
  if (!CONTRACT_ORDER.includes(contractRank)) throw new RangeError(`Unknown contract rank: ${contractRank}`);
  const random = seededRandom(seed);
  const { rooms, portals, landings, catwalk } = layout(shipVariant(contractRank));
  const breach = catwalk && world(rooms[catwalk.room], ROOM_MODULES['RM-L02'].breach!.pos);
  const { maxReturnMeters, route } = navigation(rooms, portals, landings, catwalk, breach);
  const { slots, waves } = rollSpawns(rooms, contractRank, random);
  const chests = slots.map(({ room, slot }) => ({
    room, slot, quality: rollQuality(ROOM_MODULES[rooms[room].module].chests[slot].weights, contractRank, random),
    ...route(room, slot),
  }));
  return { rooms, shafts: SHAFTS, submarine: SUBMARINE, boarding: BOARDING, breach, catwalk, chests, waves, maxReturnMeters };
}
