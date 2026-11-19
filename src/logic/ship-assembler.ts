import { CONTRACT_ORDER, CONTRACTS, type ContractId, type Quality } from '../data/config.ts';
import {
  BACKBONE, BOARDING, BREACH_CATWALK, BREACH_HOLD_X, DECK_PORTALS, MAX_RETURN_METERS, ROOM_MODULES, SHAFT_ROOMS,
  SHAFTS, SHIP_CHEST_CAP, SHIP_SHELLS, SUBMARINE,
  type ChestSlot, type Deck, type Range, type RoomModuleId, type ShaftId, type Side, type SocketType,
} from '../data/room-modules.ts';
import type { Point } from '../data/ship.ts';
import { distance } from './navigation.ts';

type DoorRef = readonly [room: number, door: number];
export interface PlacedDoor {
  type: SocketType;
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
export interface AssembledShip {
  rooms: PlacedRoom[];
  shafts: typeof SHAFTS;
  submarine: Point;
  boarding: Point;
  breach: Point;
  catwalk: { room: number; door: DoorRef; pos: Point; size: typeof BREACH_CATWALK.size };
  chests: ActiveChest[];
  waves: MonsterWave[];
  maxReturnMeters: number;
}

const DECKS: Deck[] = ['L0', 'B1', 'B2'];
const ROTATIONS = [0, 1, 2, 3];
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

function makeRoom(module: RoomModuleId, deck: Deck, pos: Point, turns: number, wide?: Side, shift?: Side): PlacedRoom {
  const def = ROOM_MODULES[module];
  const [length, height, width] = def.size;
  const doors = def.sockets.map((socket): PlacedDoor => {
    const local = socket.side === shift
      ? add(socket.pos, socket.normal[0] === 0 ? [1, 0, 0] : [0, 0, 1])
      : socket.pos;
    return {
      type: socket.side === wide ? 'B' : socket.type,
      pos: add(pos, rotate(local, turns)), normal: rotate(socket.normal, turns), state: 'sealed',
    };
  });
  return { module, deck, pos, turns, size: turns % 2 === 0 ? [length, height, width] : [width, height, length], doors };
}

function fits(room: PlacedRoom, rooms: readonly PlacedRoom[], growing: boolean): boolean {
  const { halfX, halfZ } = SHIP_SHELLS[room.deck];
  if (Math.abs(room.pos[0]) + room.size[0] / 2 > halfX || Math.abs(room.pos[2]) + room.size[2] / 2 > halfZ) return false;
  if (growing && room.deck === 'L0' && room.pos[2] - room.size[2] / 2 < -7) return false;
  const casing = SHAFTS.V5;
  if (growing && room.deck === 'L0'
    && Math.abs(room.pos[0] - casing.x) < (room.size[0] + casing.footprint[0]) / 2
    && Math.abs(room.pos[2] - casing.z) < (room.size[2] + casing.footprint[1]) / 2) return false;
  return !rooms.some(other =>
    Math.abs(room.pos[0] - other.pos[0]) < (room.size[0] + other.size[0]) / 2 &&
    Math.abs(room.pos[2] - other.pos[2]) < (room.size[2] + other.size[2]) / 2 &&
    room.pos[1] < other.pos[1] + other.size[1] && other.pos[1] < room.pos[1] + room.size[1]);
}

function place(rooms: PlacedRoom[], room: PlacedRoom): number {
  const id = rooms.length;
  for (const [i, other] of rooms.entries()) {
    if (other.deck !== room.deck) continue;
    for (const [j, peer] of other.doors.entries()) {
      if (peer.state === 'open') continue;
      const k = room.doors.findIndex(door => door.state === 'sealed' && door.type === peer.type
        && opposite(door.normal, peer.normal) && samePoint(door.pos, peer.pos));
      if (k === -1) continue;
      Object.assign(peer, { state: 'open', peer: [id, k] });
      Object.assign(room.doors[k], { state: 'open', peer: [i, j] });
    }
  }
  rooms.push(room);
  return id;
}

function grow(rooms: PlacedRoom[], module: RoomModuleId, random: () => number, decks: readonly Deck[]): boolean {
  const def = ROOM_MODULES[module];
  const frontier = rooms.flatMap(room => decks.includes(room.deck)
    ? room.doors.flatMap((door, i) => door.state === 'sealed' ? [{ room, door, i }] : [])
    : []);
  // Spread room growth over all three decks. On ties, the seed chooses the frontier.
  const density = (deck: Deck) => rooms.filter(room => room.deck === deck && room.module.startsWith('RM-')).length;
  const counts = Object.fromEntries(decks.map(deck => [deck, density(deck)]));
  shuffle(frontier, random).sort((a, b) => counts[a.room.deck] - counts[b.room.deck]);
  const turns = shuffle([...ROTATIONS], random);
  for (const { room, door, i } of frontier) {
    for (const turn of turns) {
      for (const socket of def.sockets) {
        if (!opposite(door.normal, rotate(socket.normal, turn))) continue;
        const upgradePeer = socket.type === 'B' && ROOM_MODULES[room.module].sockets[i].acceptsWide;
        const upgradeSocket = door.type === 'B' && socket.acceptsWide;
        if (door.type !== socket.type && !upgradePeer && !upgradeSocket) continue;
        const local = rotate(socket.pos, turn);
        const pos: Point = [door.pos[0] - local[0], door.pos[1] - local[1], door.pos[2] - local[2]];
        const candidate = makeRoom(module, room.deck, pos, turn, upgradeSocket ? socket.side : undefined);
        if (!fits(candidate, rooms, true)) continue;
        if (upgradePeer) door.type = 'B';
        place(rooms, candidate);
        return true;
      }
    }
  }
  return false;
}

type Landings = [Deck, number][];
function layout(random: () => number) {
  const rooms: PlacedRoom[] = [];
  const landings = new Map<ShaftId, Landings>();
  function fixed(module: RoomModuleId, deck: Deck, x: number, z: number, turns = 0, wide?: Side, shift?: Side): number {
    const room = makeRoom(module, deck, [x, SHIP_SHELLS[deck].floor, z], turns, wide, shift);
    if (!fits(room, rooms, false)) throw new Error(`Backbone room ${module} at ${room.pos} does not fit`);
    return place(rooms, room);
  }
  for (const [shaft, deck, module, turns] of SHAFT_ROOMS) {
    const { x, z } = SHAFTS[shaft];
    const id = fixed(module, deck, x, z, turns);
    const list = landings.get(shaft);
    if (list) list.push([deck, id]);
    else landings.set(shaft, [[deck, id]]);
  }
  for (const deck of DECKS) {
    for (const [module, x, z, turns, wide, shift] of BACKBONE[deck]) fixed(module, deck, x, z, turns, wide, shift);
  }
  const breachX = BREACH_HOLD_X[integer(random, [0, BREACH_HOLD_X.length - 1])];
  const breachRoom = fixed('RM-L02', 'B2', breachX, -1);
  landings.get('V2')!.push(['B1', breachRoom], ['B2', breachRoom]);
  const catwalkRoom = fixed('CON-02', 'B1', breachX, 7);
  const catwalkDoor = rooms[catwalkRoom].doors.findIndex(door => door.normal[2] === -1);
  Object.assign(rooms[catwalkRoom].doors[catwalkDoor], { state: 'open', peer: 'catwalk' });
  const catwalk: AssembledShip['catwalk'] = {
    room: breachRoom, door: [catwalkRoom, catwalkDoor],
    pos: world(rooms[breachRoom], BREACH_CATWALK.pos), size: BREACH_CATWALK.size,
  };
  fixed('CON-02', 'B2', breachX - 10, 3, 0, 'stern');
  fixed('CON-02', 'B2', breachX + 10, 3, 0, 'bow');
  fixed('RM-L03', 'B2', SHAFTS.V5.x, SHAFTS.V5.z);

  const portals = DECK_PORTALS.map(([x, z]): DoorRef => {
    const r = rooms.findIndex(room => room.deck === 'L0' && room.pos[0] === x && room.pos[2] === z);
    const d = rooms[r].doors.findIndex(door => door.normal[2] === -1);
    Object.assign(rooms[r].doors[d], { state: 'open', peer: 'deck' });
    return [r, d];
  });

  const roomCounts = (Object.keys(ROOM_MODULES) as RoomModuleId[]).flatMap(module => {
    const { count: [min, max], decks = DECKS } = ROOM_MODULES[module];
    const placed = rooms.filter(room => room.module === module).length;
    return Number.isFinite(max) ? [{ module, decks, placed, min, target: integer(random, [min, max]) }] : [];
  });
  for (const rule of shuffle(roomCounts, random)) {
    while (rule.placed < rule.min) {
      if (!grow(rooms, rule.module, random, rule.decks)) throw new Error(`Cannot place required ${rule.module}`);
      rule.placed++;
    }
  }
  for (const deck of DECKS) {
    grow(rooms, 'CON-01', random, [deck]);
    grow(rooms, 'CON-02', random, [deck]);
  }
  for (const { module, decks, placed, target } of roomCounts) {
    for (let i = placed; i < target; i++) {
      if (!grow(rooms, module, random, decks)) break;
    }
  }
  return { rooms, portals, landings, breachRoom, catwalk };
}

interface RouteNode { pos: Point; edges: { to: number; meters: number }[] }
function navigation(
  rooms: PlacedRoom[], portals: DoorRef[], landings: Map<ShaftId, Landings>,
  catwalk: AssembledShip['catwalk'], breach: Point,
) {
  const nodes: RouteNode[] = [];
  const node = (pos: Point) => nodes.push({ pos, edges: [] }) - 1;
  const link = (a: number, b: number) => {
    const meters = distance(nodes[a].pos, nodes[b].pos);
    nodes[a].edges.push({ to: b, meters });
    nodes[b].edges.push({ to: a, meters });
  };
  const root = node(SUBMARINE);
  const boarding = node(BOARDING), escape = node(breach);
  const outside = node([breach[0], breach[1], -SHIP_SHELLS.L0.halfZ - 0.5]);
  link(root, boarding);
  link(root, outside);
  link(outside, escape);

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
    if (ROOM_MODULES[room.module].ring) return perimeter(room, y);
    const center = node([room.pos[0], y, room.pos[2]]);
    return (id: number) => link(center, id);
  });
  access[catwalk.room](escape);

  const doors = rooms.map((room, i) => room.doors.map(door => {
    if (door.state === 'sealed') return -1;
    const id = node(add(door.pos, [0, SWIM_Y - 0.125, 0]));
    access[i](id);
    return id;
  }));
  for (const [i, room] of rooms.entries()) {
    for (const [d, door] of room.doors.entries()) {
      if (typeof door.peer === 'object' && door.peer[0] > i) link(doors[i][d], doors[door.peer[0]][door.peer[1]]);
    }
  }
  const deckLane = node([BOARDING[0], BOARDING[1] + SWIM_Y, DECK_LANE_Z]);
  link(boarding, deckLane);
  for (const [room, door] of portals) {
    const id = doors[room][door];
    const [x, y] = nodes[id].pos;
    const approach = node([x, y, DECK_LANE_Z]);
    link(id, approach);
    link(approach, deckLane);
  }
  const upperAccess = perimeter(rooms[catwalk.room], SHIP_SHELLS.B1.floor + SWIM_Y);
  upperAccess(doors[catwalk.door[0]][catwalk.door[1]]);
  for (const [shaft, stops] of landings) {
    const { x, z, kind } = SHAFTS[shaft];
    const ids = stops.map(([deck, room]) => {
      const id = node([x, SHIP_SHELLS[deck].floor + SWIM_Y, z]);
      if (shaft === 'V2' && deck === 'B1') upperAccess(id);
      else access[room](id);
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
  const slots = rooms.map((room, r) => ROOM_MODULES[room.module].chests.map(slot => {
    const id = node(world(room, slot.pos));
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
  if (!Number.isFinite(maxReturnMeters)) throw new Error('Ship has unreachable return waypoints');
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
      if (placed.deck !== deck) continue;
      const { chests, chestGroup, spawns } = ROOM_MODULES[placed.module];
      for (const spawn of spawns) {
        if (random() < spawn.trigger) {
          waves.push({ room, pos: world(placed, spawn.pos), count: integer(random, spawn.count), elites: spawn.elites });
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
  const { rooms, portals, landings, breachRoom, catwalk } = layout(random);
  const breach = world(rooms[breachRoom], ROOM_MODULES['RM-L02'].breach!.pos);
  const { maxReturnMeters, route } = navigation(rooms, portals, landings, catwalk, breach);
  const { slots, waves } = rollSpawns(rooms, contractRank, random);
  const chests = slots.map(({ room, slot }) => ({
    room, slot, quality: rollQuality(ROOM_MODULES[rooms[room].module].chests[slot].weights, contractRank, random),
    ...route(room, slot),
  }));
  return { rooms, shafts: SHAFTS, submarine: SUBMARINE, boarding: BOARDING, breach, catwalk, chests, waves, maxReturnMeters };
}
