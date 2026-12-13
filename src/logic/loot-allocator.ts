import { CONTRACTS, CONTAINERS, C_QUALITY, type ContainerKind, type ContractId, type ContractRule, type LootDeck } from '../data/config.ts';
import { createRng, itemsOf, plain, rollContainer, rollKind, trueValue, type Loot, type Rng } from './loot.ts';

export interface LootSlot {
  id: string;
  roomId: string;
  deck: LootDeck;
  tier: 'T1' | 'T2' | 'T3';
  allowedKinds: readonly ContainerKind[];
  isDeckFallback: boolean;
  isTreasureRoom: boolean;
  treasureRoomId?: string;
}

export interface GroundLootSlot { id: string; deck: LootDeck }

/** Pass only reachable slots for this layout, including its current door states. */
export interface LootAllocationInput {
  seed: number;
  contract: ContractId;
  slots: readonly LootSlot[];
  groundSlots: readonly GroundLootSlot[];
}

export interface AllocatedContainer { slotId: string; kind: ContainerKind; contents: Loot[] }
export interface AllocatedGroundLoot { slotId: string; loot: Loot }
export type LootViolation =
  | { code: 'duplicate-slot' | 'treasure-slot'; id: string }
  | { code: 'treasure-slots'; roomId: string; count: number }
  | { code: 'treasure-rooms' | 'ground-count'; required: number; available: number }
  | { code: 'incompatible-quota' | 'value-floor' };

export interface LootAllocationError {
  seed: number;
  contract: ContractId;
  shortfall: number;
  violations: LootViolation[];
}

export type LootAllocation =
  | { ok: true; treasureRoomIds: string[]; containers: AllocatedContainer[]; ground: AllocatedGroundLoot[]; totalValue: number }
  | { ok: false; error: LootAllocationError };

const bands = ['safe', 'ruby', 'platinum', 'gold', 'bronze', 'ordinary'] as const;
type Band = typeof bands[number];
type Counts = Record<Band, number>;
type Limits = Record<Band, readonly [number, number]>;
type Treasure = NonNullable<ContractRule['treasure']>;
interface Slot extends LootSlot { treasureRoomId: string | undefined }
interface Job { band: Band; treasureRoomId?: string; useFallback?: boolean }

const ordinary = ['small', 'locker'] as const;
const isRed = (band: Band) => band === 'safe' || band === 'ruby';
const bandOf = (kind: ContainerKind): Band => kind === 'small' || kind === 'locker' ? 'ordinary' : kind;
const isHigh = (band: Band) => isRed(band) || band === 'platinum';
const size = (counts: Counts) => bands.reduce((n, band) => n + counts[band], 0);
const int = ([min, max]: readonly [number, number], rng: Rng) => min + Math.floor(rng() * (max - min + 1));
const choose = <T>(list: readonly T[], rng: Rng): T => list[Math.floor(rng() * list.length)];
const shuffled = <T>(list: readonly T[], rng: Rng): T[] => {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = int([0, i], rng);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};

function* combinations<T>(list: readonly T[], count: number, start = 0): Generator<T[]> {
  if (count === 0) { yield []; return; }
  for (let i = start; i <= list.length - count; i++) {
    for (const rest of combinations(list, count - 1, i + 1)) yield [list[i], ...rest];
  }
}

function rollLimits(rule: ContractRule, treasureCount: number, rng: Rng): Limits {
  const gated = (band: 'gold' | 'safe' | 'ruby'): readonly [number, number] => {
    const chance = rule.chance?.[band];
    if (chance === undefined) return rule[band];
    if (rng() >= chance) return [0, 0];
    const count = int([1, rule[band][1]], rng);
    return [count, count];
  };
  const safe = gated('safe');
  const bronze = rule.chance?.bronze;
  return {
    ordinary: rule.ordinary, bronze: bronze === undefined ? rule.bronze : rng() < bronze ? [1, 1] : [0, 0], gold: gated('gold'),
    platinum: rule.treasure?.sharesPlatinumRoll ? [treasureCount, treasureCount]
      : [Math.max(rule.platinum[0], rule.id === 'S' && treasureCount && !safe[0] ? 2 : 0), rule.platinum[1]],
    safe, ruby: gated('ruby'),
  };
}

function* budgets(limits: Limits, total: ContractRule['total'], rng: Rng): Generator<Counts> {
  const amounts = bands.map(band => {
    const [min, max] = limits[band];
    return shuffled(Array.from({ length: max - min + 1 }, (_, i) => min + i), rng);
  });
  function* visit(index: number, remaining: number, counts: Partial<Counts>): Generator<Counts> {
    if (index === bands.length) {
      if (total[1] - remaining >= total[0]) yield counts as Counts;
      return;
    }
    for (const n of amounts[index]) if (n <= remaining) {
      yield* visit(index + 1, remaining - n, { ...counts, [bands[index]]: n });
    }
  }
  yield* visit(0, total[1], {});
}

function allows(slot: Slot, band: Band): boolean {
  return slot.allowedKinds.some(kind => bandOf(kind) === band);
}

function treasureJobs(counts: Counts, rule: Treasure | null, rooms: readonly string[], rng: Rng): Job[][] {
  if (!rule || rooms.length === 0) return [[]];
  const remaining = { ...counts };
  const first = bandOf(rule.first);
  remaining[first] -= rooms.length;
  if (remaining[first] < 0) return [];
  const second: Band[] = [];
  for (const kind of rule.second) {
    const band = bandOf(kind);
    while (remaining[band] > 0 && second.length < rooms.length) {
      second.push(band);
      remaining[band]--;
    }
  }
  if (second.length < rooms.length) return [];
  const assignments = [second];
  if (second.length === 2 && second[0] !== second[1]) assignments.push([second[1], second[0]]);
  return shuffled(assignments, rng).map(order => rooms.flatMap((treasureRoomId, i) => [
    { treasureRoomId, band: first }, { treasureRoomId, band: order[i] },
  ]));
}

function place(
  slots: readonly Slot[], counts: Counts, limits: Limits, reserved: Job[], pins: ReadonlyMap<Slot, Band>,
): Map<Slot, Job> | undefined {
  const active = new Set(reserved.map(job => job.treasureRoomId));
  const remaining = { ...counts };
  for (const job of reserved) remaining[job.band]--;
  const jobs: Job[] = [];
  for (const band of bands) {
    for (const job of reserved.filter(job => job.band === band)) jobs.push(job);
    for (let i = 0; i < remaining[band]; i++) jobs.push({
      band, useFallback: band === 'ordinary' && i >= limits.ordinary[0],
    });
  }

  const assigned = new Map<Slot, Job>();
  const eligible = (slot: Slot, job: Job) => {
    if (!allows(slot, job.band)) return false;
    if (pins.has(slot) && pins.get(slot) !== job.band) return false;
    if (job.treasureRoomId !== undefined) return slot.treasureRoomId === job.treasureRoomId;
    return !active.has(slot.treasureRoomId) && (!slot.isTreasureRoom || !isRed(job.band));
  };
  const preference = (slot: Slot, job: Job, premiumRooms: ReadonlySet<string>) => {
    if (job.treasureRoomId !== undefined) return 0;
    if (isHigh(job.band)) return (premiumRooms.has(slot.roomId) ? 4 : 0) + (slot.isTreasureRoom ? 2 : 0)
      + (slot.tier === 'T3' ? 0 : 1);
    if (slot.isTreasureRoom) return 0;
    if (slot.tier === 'T3') return 1;
    if (job.useFallback && slot.isDeckFallback) return 2;
    return slot.isDeckFallback ? 4 : 3;
  };
  const assign = (job: Job, seen: Set<Slot>): boolean => {
    const premiumRooms = new Set(Array.from(assigned).filter(([, other]) => isHigh(other.band)).map(([slot]) => slot.roomId));
    const candidates = slots.filter(slot => !seen.has(slot) && eligible(slot, job))
      .sort((a, b) => preference(a, job, premiumRooms) - preference(b, job, premiumRooms));
    for (const slot of candidates) if (!assigned.has(slot)) {
      assigned.set(slot, job);
      return true;
    }
    for (const slot of candidates) {
      if (seen.has(slot)) continue;
      seen.add(slot);
      if (assign(assigned.get(slot)!, seen)) {
        assigned.set(slot, job);
        return true;
      }
    }
    return false;
  };
  for (const job of jobs) if (!assign(job, new Set())) return undefined;

  // An alternating path can move a box out of an optional slot into an unfilled mandatory one.
  const cover = (slot: Slot, seen: Set<Slot>): boolean => {
    seen.add(slot);
    for (const [previous, job] of assigned) {
      if (seen.has(previous) || !eligible(slot, job)) continue;
      if (!previous.isTreasureRoom || cover(previous, seen)) {
        assigned.delete(previous);
        assigned.set(slot, job);
        return true;
      }
    }
    return false;
  };
  for (const slot of slots) if (slot.isTreasureRoom && !assigned.has(slot) && !cover(slot, new Set())) return undefined;
  return assigned;
}

function fillInactiveRooms(
  slots: readonly Slot[], counts: Counts, limits: Limits, reserved: Job[], assignment: Map<Slot, Job>, rng: Rng,
): Map<Slot, Job> {
  const active = new Set(reserved.map(job => job.treasureRoomId));
  const pins = new Map([...assignment].filter(([, job]) => isHigh(job.band)).map(([slot, job]) => [slot, job.band]));
  for (const slot of slots) {
    if (!slot.isTreasureRoom || active.has(slot.treasureRoomId) || pins.has(slot)) continue;
    const choices = shuffled(slot.allowedKinds.filter(kind => !isRed(kind as Band)), rng);
    for (const band of new Set(choices.map(bandOf))) {
      if (!counts[band]) continue;
      pins.set(slot, band);
      const next = place(slots, counts, limits, reserved, pins);
      if (next) { assignment = next; break; }
      pins.delete(slot);
    }
  }
  return assignment;
}

const groundPool = [...itemsOf('white'), ...itemsOf('blue')];
const valueOf = (contents: readonly Loot[]) => contents.reduce((total, loot) => total + trueValue(loot), 0);

export function rollContractBox(kind: ContainerKind, rng: Rng, contract: ContractId): Loot[] {
  return contract === 'C' && (kind === 'small' || kind === 'locker')
    ? rollContainer({ ...CONTAINERS[kind], quality: C_QUALITY[kind] }, rng)
    : rollKind(kind, rng, contract);
}

export function allocateLoot(input: LootAllocationInput): LootAllocation {
  const { seed, contract } = input;
  const rule = CONTRACTS[contract], rng = createRng(seed);
  const fail = (violations: LootViolation[], totalValue = 0): LootAllocation => ({
    ok: false, error: { seed, contract, shortfall: Math.max(0, rule.minValue - totalValue), violations },
  });
  const slots: Slot[] = input.slots.filter(slot => rule.decks.includes(slot.deck)).map(slot => ({
    ...slot, treasureRoomId: slot.isTreasureRoom ? slot.treasureRoomId : undefined,
  }));
  const groundSlots = input.groundSlots.filter(slot => rule.decks.includes(slot.deck));
  const ids = new Set<string>(), rooms = new Map<string, number>(), violations: LootViolation[] = [];
  for (const slot of [...slots, ...groundSlots]) {
    if (ids.has(slot.id)) violations.push({ code: 'duplicate-slot', id: slot.id });
    ids.add(slot.id);
  }
  for (const slot of slots) if (slot.isTreasureRoom) {
    if (slot.treasureRoomId === undefined) violations.push({ code: 'treasure-slot', id: slot.id });
    else rooms.set(slot.treasureRoomId, (rooms.get(slot.treasureRoomId) ?? 0) + 1);
  }
  for (const [roomId, count] of rooms) if (count !== 2) violations.push({ code: 'treasure-slots', roomId, count });
  if (groundSlots.length < rule.ground[0]) violations.push({ code: 'ground-count', required: rule.ground[0], available: groundSlots.length });
  const treasureCount = rule.treasure && rng() < rule.treasure.chance ? int(rule.treasure.rooms, rng) : 0;
  if (rooms.size < treasureCount) violations.push({ code: 'treasure-rooms', required: treasureCount, available: rooms.size });
  if (violations.length) return fail(violations);

  const limits = rollLimits(rule, treasureCount, rng);
  const ordered = shuffled(slots, rng);
  const roomChoices = [...combinations(shuffled([...rooms.keys()], rng), treasureCount)];
  let plan: { assignment: Map<Slot, Job>; counts: Counts; treasureRoomIds: string[] } | undefined;
  findPlan:
  for (const counts of budgets(limits, rule.total, rng)) {
    if (size(counts) > slots.length || size(counts) < rooms.size * 2) continue;
    for (const treasureRoomIds of roomChoices) {
      for (const reserved of treasureJobs(counts, rule.treasure, treasureRoomIds, rng)) {
        const assignment = place(ordered, counts, limits, reserved, new Map());
        if (assignment) {
          plan = { assignment: fillInactiveRooms(ordered, counts, limits, reserved, assignment, rng), counts, treasureRoomIds };
          break findPlan;
        }
      }
    }
  }
  if (!plan) return fail([{ code: 'incompatible-quota' }]);
  const { assignment, counts, treasureRoomIds } = plan;
  const containers: AllocatedContainer[] = [];
  const ordinaryCounts = { small: 0, locker: 0 };
  const addBox = (slot: Slot, band: Band): number => {
    let kind: ContainerKind = band === 'ordinary' ? 'small' : band;
    if (band === 'ordinary') {
      const choices = ordinary.filter(k => slot.allowedKinds.includes(k));
      kind = choices.length === 2 && !slot.isTreasureRoom && ordinaryCounts.small !== ordinaryCounts.locker
        ? (ordinaryCounts.small < ordinaryCounts.locker ? 'small' : 'locker')
        : choose(choices, rng);
      ordinaryCounts[kind]++;
    }
    const contents = rollContractBox(kind, rng, contract);
    containers.push({ slotId: slot.id, kind, contents });
    return valueOf(contents);
  };
  let totalValue = 0;
  // Count fixed crate/locker types before splitting the remaining shared quota.
  const assignedSlots = [...assignment].sort(([a], [b]) => (
    Number(ordinary.every(kind => a.allowedKinds.includes(kind))) - Number(ordinary.every(kind => b.allowedKinds.includes(kind)))
  ));
  for (const [slot, job] of assignedSlots) totalValue += addBox(slot, job.band);
  const groundCount = int([rule.ground[0], Math.min(rule.ground[1], groundSlots.length)], rng);
  const ground = shuffled(groundSlots, rng).slice(0, groundCount).map(({ id }) => ({ slotId: id, loot: plain(choose(groundPool, rng)) }));
  totalValue += valueOf(ground.map(entry => entry.loot));

  const unused = ordered.filter(slot => !assignment.has(slot))
    .sort((a, b) => Number(b.isDeckFallback) - Number(a.isDeckFallback));
  for (const band of ['ordinary', 'bronze', 'gold', 'platinum', 'safe', 'ruby'] as const) {
    for (const slot of unused) {
      if (totalValue >= rule.minValue || containers.length >= rule.total[1] || counts[band] >= limits[band][1]) break;
      if (assignment.has(slot) || !allows(slot, band)) continue;
      totalValue += addBox(slot, band);
      counts[band]++;
      assignment.set(slot, { band });
    }
  }
  // Keep improvements from legal full-container rerolls; never alter item pools or draw gates.
  const maxRevaluePasses = 32;
  for (let pass = 0; totalValue < rule.minValue && pass < maxRevaluePasses; pass++) {
    for (const box of containers) {
      const rerolled = rollContractBox(box.kind, rng, contract);
      const gain = valueOf(rerolled) - valueOf(box.contents);
      if (gain <= 0) continue;
      box.contents = rerolled;
      totalValue += gain;
      if (totalValue >= rule.minValue) break;
    }
  }
  return totalValue >= rule.minValue
    ? { ok: true, treasureRoomIds, containers, ground, totalValue }
    : fail([{ code: 'value-floor' }], totalValue);
}
