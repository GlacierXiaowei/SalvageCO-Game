import { CONTRACT_ORDER, type ContractId } from '../data/config.ts';
import {
  FIRST_SPAWN_QUOTAS, FIRST_SPAWN_RESERVATIONS, MONSTER_RESPAWN_RULES, MONSTER_SPAWN_BANS,
  MONSTER_SPAWN_HP, MONSTER_SPAWN_ROOMS, SPAWN_GROUP_LIMITS, SPAWN_KINDS, UPPER_SPAWN_DECKS,
  type MonsterKind, type MonsterSpawnRoom,
} from '../data/monster-spawns.ts';
import { B2_JUNCTIONS, type Deck } from '../data/room-modules.ts';
import type { Point } from '../data/ship.ts';
import { createRng, pick, type Rng } from './loot.ts';
import { distance } from './navigation.ts';

export const MONSTER_RESIDENCY_RADIUS = 36;

// The layout's room set is shared by its ShipAI and director. Residency runs once per
// rendered frame, unlike combat, which may run several fixed steps in that frame.
export const navigationFrames = new WeakMap<ReadonlySet<string>, {
  beginFrame(): void;
  prepareAnchor(kind: MonsterKind, pos: Point): void;
}>();
const MAX_SAMPLE_ATTEMPTS = 5;
const RESPAWN_RETRY_DELAY = 5;

export interface MonsterRecord {
  readonly id: number;
  readonly kind: MonsterKind;
  readonly roomId: string;
  readonly deck: Deck;
  pos: Point;
  hp: number;
  readonly maxHp: number;
  alive: boolean;
  resident: boolean;
}

// The sampler checks reachability, species clearance/support, safety zones
// and overlap with live records. Return undefined when the sampled point fails.
export type SampleRoomPosition = (
  roomId: string, kind: MonsterKind, rng: Rng, records: ReadonlyMap<number, Readonly<MonsterRecord>>,
) => Point | undefined;

export interface MonsterDirectorOptions {
  seed: number;
  contract: ContractId;
  sampleRoomPosition: SampleRoomPosition;
  rng?: Rng;
  /** Explicitly report the container region only when this layout has an enterable container. */
  availableRoomIds?: ReadonlySet<string>;
}

export interface SpawnIssue {
  seed: number;
  contract: ContractId;
  phase: 'first' | 'respawn';
  roomId: string | null;
  kind: MonsterKind;
  reason: 'no-legal-position' | 'no-room-capacity';
  attempts: number;
}

interface SpawnCounts {
  planned: number;
  placed: number;
  unloaded: number;
  firstSpawnFailures: number;
  respawns: number;
}

interface RespawnTask {
  kind: MonsterKind;
  preferredRoomId: string;
  dueAt: number;
  retry: boolean;
}

type Assignment = { room: MonsterSpawnRoom; kind: MonsterKind };
type Occupant = { roomId: string; kind: MonsterKind };
type Group = NonNullable<MonsterSpawnRoom['group']>;
const groupLimits: Readonly<Record<Group, Readonly<Partial<Record<MonsterKind, number>>>>> = SPAWN_GROUP_LIMITS;
const emptyCounts = (): SpawnCounts => ({ planned: 0, placed: 0, unloaded: 0, firstSpawnFailures: 0, respawns: 0 });
const atLeast = (contract: ContractId, minimum: ContractId) =>
  CONTRACT_ORDER.indexOf(contract) >= CONTRACT_ORDER.indexOf(minimum);
const nearPlayer = (pos: Point, players: readonly Point[]) =>
  players.some(player => distance(pos, player) <= MONSTER_RESIDENCY_RADIUS);

export class MonsterDirector {
  readonly seed: number;
  readonly contract: ContractId;
  private readonly rng: Rng;
  private readonly sampleRoomPosition: SampleRoomPosition;
  private readonly rooms: readonly MonsterSpawnRoom[];
  private readonly monsters = new Map<number, MonsterRecord>();
  private readonly tasks: RespawnTask[] = [];
  private readonly issues: SpawnIssue[] = [];
  private readonly counts = emptyCounts();
  private readonly countsByDeck: Record<Deck, Partial<Record<MonsterKind, SpawnCounts>>> =
    { B2: {}, B1: {}, L0: {}, 'L+1': {}, 'L+2': {} };
  private time = 0;
  private nextId = 1;
  private readonly beginNavigationFrame?: () => void;

  constructor({ seed, contract, sampleRoomPosition, rng = createRng(seed), availableRoomIds }: MonsterDirectorOptions) {
    const navigation = availableRoomIds && navigationFrames.get(availableRoomIds);
    this.beginNavigationFrame = navigation?.beginFrame;
    this.seed = seed;
    this.contract = contract;
    this.rng = rng;
    this.sampleRoomPosition = sampleRoomPosition;
    this.rooms = MONSTER_SPAWN_ROOMS.filter(room =>
      !MONSTER_SPAWN_BANS.has(room.id) &&
      (atLeast(contract, 'A') || UPPER_SPAWN_DECKS.includes(room.deck)) &&
      (availableRoomIds ? availableRoomIds.has(room.id) : !room.needsOpenContainer));
    this.planFirstSpawn();
    // Initial wave preparation belongs to loading, outside the two-plan frame budget.
    if (navigation) for (const m of this.monsters.values()) navigation.prepareAnchor(m.kind, m.pos);
  }

  get records(): ReadonlyMap<number, Readonly<MonsterRecord>> { return this.monsters; }
  get anomalies(): readonly Readonly<SpawnIssue>[] { return this.issues; }
  get pendingRespawns(): number { return this.tasks.length; }

  summary() {
    const byDeck: typeof this.countsByDeck = { B2: {}, B1: {}, L0: {}, 'L+1': {}, 'L+2': {} };
    for (const deck of Object.keys(byDeck) as Deck[]) {
      for (const kind of SPAWN_KINDS) {
        const counts = this.countsByDeck[deck][kind];
        if (counts) byDeck[deck][kind] = { ...counts };
      }
    }
    let unloaded = 0;
    for (const { alive, resident, deck, kind } of this.monsters.values()) {
      if (alive && !resident) {
        unloaded++;
        byDeck[deck][kind]!.unloaded++;
      }
    }
    return { seed: this.seed, contract: this.contract, ...this.counts, unloaded, byDeck };
  }

  /** Copy the current entity state into the record, before the residency step. */
  updateMonster(id: number, pos: Point, hp: number): void {
    const monster = this.monsters.get(id);
    if (!monster?.alive) return;
    monster.pos = [...pos];
    monster.hp = hp;
  }

  killMonster(id: number): void {
    const monster = this.monsters.get(id);
    if (!monster?.alive) return;
    monster.hp = 0;
    monster.alive = false;
    if (!monster.resident) this.monsters.delete(id);

    const { minContract, chance, delay } = MONSTER_RESPAWN_RULES[monster.kind];
    if (atLeast(this.contract, minContract) && this.rng() < chance) {
      this.tasks.push({ kind: monster.kind, preferredRoomId: monster.roomId, dueAt: this.time + delay, retry: false });
    }
  }

  stepRespawns(dt: number, players: readonly Point[]): readonly Readonly<MonsterRecord>[] {
    this.time += dt;
    const spawned: MonsterRecord[] = [];
    let retained = 0;
    for (const task of this.tasks) {
      if (task.dueAt > this.time || this.tryRespawn(task, players, spawned)) {
        this.tasks[retained++] = task;
      }
    }
    this.tasks.length = retained;
    return spawned;
  }

  stepResidency(players: readonly Point[], maxSpawnsPerFrame: number, renderingDeath?: (id: number) => boolean) {
    this.beginNavigationFrame?.();
    const toLoad: Readonly<MonsterRecord>[] = [], toUnload: Readonly<MonsterRecord>[] = [];
    for (const [id, monster] of this.monsters) {
      if (!monster.alive) {
        // The arena removes the target at the end of its death animation.
        if (renderingDeath?.(id) && nearPlayer(monster.pos, players)) continue;
        monster.resident = false;
        toUnload.push(monster);
        this.monsters.delete(id);
        continue;
      }
      const near = nearPlayer(monster.pos, players);
      if (monster.resident && !near) {
        monster.resident = false;
        toUnload.push(monster);
      } else if (!monster.resident && near && toLoad.length < maxSpawnsPerFrame) {
        monster.resident = true;
        toLoad.push(monster);
      }
    }
    return { toLoad, toUnload };
  }

  private deckCounts(room: MonsterSpawnRoom, kind: MonsterKind): SpawnCounts {
    return this.countsByDeck[room.deck][kind] ??= emptyCounts();
  }

  private eligible(room: MonsterSpawnRoom, kind: MonsterKind, occupants: readonly Occupant[], fallback = false) {
    if (kind === 'B' && (room.id === 'anchorLocker' || room.id === 'n1')) return false;
    const limit = room.limits[kind];
    if (limit === undefined && (!fallback || room.onlyPreferred)) return false;

    const inRoom = occupants.filter(m => m.roomId === room.id);
    if (inRoom.length >= room.capacity || (limit !== undefined && inRoom.filter(m => m.kind === kind).length >= limit)) {
      return false;
    }
    if (room.group) {
      const group = groupLimits[room.group];
      const inGroup = occupants.filter(m => this.rooms.some(r => r.group === room.group && r.id === m.roomId));
      const groupCap = Object.values(group).reduce((sum, count) => sum + count, 0);
      const kindCap = group[kind];
      return inGroup.length < groupCap &&
        (kindCap === undefined || inGroup.filter(m => m.kind === kind).length < kindCap);
    }
    return true;
  }

  private choose(rooms: readonly MonsterSpawnRoom[], occupants: readonly Occupant[]): MonsterSpawnRoom {
    if (rooms.length === 1) return rooms[0];
    return pick(rooms.map(room => ({
      value: room, probability: room.weight / (1 + occupants.filter(m => m.roomId === room.id).length),
    })), this.rng);
  }

  private planFirstSpawn() {
    const quota = FIRST_SPAWN_QUOTAS[this.contract];
    const remaining = { ...quota, A: typeof quota.A === 'number' ? quota.A :
      quota.A[0] + Math.floor(this.rng() * (quota.A[1] - quota.A[0] + 1)) };
    this.counts.planned = SPAWN_KINDS.reduce((sum, kind) => sum + remaining[kind], 0);
    const plan: Assignment[] = [];
    const occupancy: Occupant[] = [];
    const assign = (kind: MonsterKind, rooms: readonly MonsterSpawnRoom[]) => {
      const candidates = rooms.filter(room => this.eligible(room, kind, occupancy));
      if (!candidates.length) return false;
      const room = this.choose(candidates, occupancy);
      plan.push({ room, kind });
      occupancy.push({ roomId: room.id, kind });
      this.deckCounts(room, kind).planned++;
      remaining[kind]--;
      return true;
    };

    for (const guard of FIRST_SPAWN_RESERVATIONS) {
      if (!atLeast(this.contract, guard.minContract)) continue;
      const rooms = this.rooms.filter(room => guard.rooms.includes(room.id));
      for (let i = 0; i < guard.count && remaining[guard.kind] > 0; i++) {
        if (!assign(guard.kind, rooms)) break;
      }
    }
    const mainDeck = this.rooms.filter(room => room.deck === 'L0');
    const otherDecks = this.rooms.filter(room => room.deck !== 'L0');
    for (let i = 0; i < quota.C / 2; i++) {
      if (!assign('C', mainDeck)) break;
    }
    for (const kind of SPAWN_KINDS) {
      const rooms = kind === 'C' ? otherDecks : this.rooms;
      while (remaining[kind] > 0 && assign(kind, rooms)) { /* consume the remaining quota */ }
      for (let i = 0; i < remaining[kind]; i++) {
        this.counts.firstSpawnFailures++;
        this.issues.push({ seed: this.seed, contract: this.contract, phase: 'first', kind,
          roomId: null, reason: 'no-room-capacity', attempts: 0 });
      }
    }
    for (const { room, kind } of plan) {
      const pos = this.sample(room, kind, 'first');
      if (pos) {
        this.addMonster(room, kind, pos);
        this.counts.placed++;
        this.deckCounts(room, kind).placed++;
      } else {
        this.counts.firstSpawnFailures++;
        this.deckCounts(room, kind).firstSpawnFailures++;
      }
    }
  }

  private sample(room: MonsterSpawnRoom, kind: MonsterKind, phase: SpawnIssue['phase']): Point | undefined {
    for (let i = 0; i < MAX_SAMPLE_ATTEMPTS; i++) {
      const pos = this.sampleRoomPosition(room.id, kind, this.rng, this.records);
      // The cargo hold lies east of the corridor midpoint.
      if (pos && (room.id !== 'foreCorridor' || pos[0] >= B2_JUNCTIONS.foreCorridor.x)) return pos;
    }
    this.issues.push({ seed: this.seed, contract: this.contract, phase, roomId: room.id, kind,
      reason: 'no-legal-position', attempts: MAX_SAMPLE_ATTEMPTS });
  }

  private addMonster(room: MonsterSpawnRoom, kind: MonsterKind, pos: Point): MonsterRecord {
    const hp = MONSTER_SPAWN_HP[kind];
    const record: MonsterRecord = {
      id: this.nextId++, kind, roomId: room.id, deck: room.deck, pos, hp, maxHp: hp, alive: true, resident: false,
    };
    this.monsters.set(record.id, record);
    return record;
  }

  private tryRespawn(task: RespawnTask, players: readonly Point[], spawned: MonsterRecord[]): boolean {
    const occupied = [...this.monsters.values()].filter(monster => monster.alive);
    const { kind } = task;
    const preferred = this.rooms.filter(room => this.eligible(room, kind, occupied));
    const original = preferred.find(room => room.id === task.preferredRoomId);
    const place = (room: MonsterSpawnRoom, pos: Point) => {
      spawned.push(this.addMonster(room, kind, pos));
      this.counts.respawns++;
      this.deckCounts(room, kind).respawns++;
    };
    const defer = () => {
      task.retry = true;
      task.dueAt = this.time + RESPAWN_RETRY_DELAY;
      return true;
    };

    const primary = original ?? (preferred.length ? this.choose(preferred, occupied) : undefined);
    let tooNear = false;
    if (primary) {
      const pos = this.sample(primary, kind, 'respawn');
      if (pos && !nearPlayer(pos, players)) {
        place(primary, pos);
        return false;
      }
      if (!task.retry) {
        if (!pos) return false;
        task.preferredRoomId = primary.id;
        return defer();
      }
      tooNear = !!pos;
    }

    const candidates = this.rooms.filter(room => room !== primary && this.eligible(room, kind, occupied, true));
    if (!primary && !candidates.length) return defer();
    while (candidates.length) {
      const room = candidates.splice(Math.floor(this.rng() * candidates.length), 1)[0];
      const pos = this.sample(room, kind, 'respawn');
      if (!pos) continue;
      if (nearPlayer(pos, players)) {
        tooNear = true;
      } else {
        place(room, pos);
        return false;
      }
    }
    return tooNear && defer();
  }
}

/** 36 m in and out, in 3D; unloads are immediate and new loads default to two per frame. */
export function stepResidency(
  director: MonsterDirector, playerPos: Point | readonly Point[], maxSpawnsPerFrame = 2,
) {
  const players = typeof playerPos[0] === 'number' ? [playerPos as Point] : playerPos as readonly Point[];
  return director.stepResidency(players, maxSpawnsPerFrame);
}
