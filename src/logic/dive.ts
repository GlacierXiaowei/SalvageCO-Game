import { ARSENAL, LAB_TOOLS, type LabTool } from '../data/combat-arsenal.ts';
import { chargeKey, isGogglesSlot, MINE_KEY, mineCount, REPAIR_KIT_KEY, repairUses } from './consumable-slots.ts';
import { cancelInspect, equipWeapon, startCollectibleInspect, startToolInspect, stepCombatSandbox } from './combat-sandbox.ts';
import { COMBAT, CONTAINERS, CONTAINER_LIMITS, CONTRACTS, DURABILITY, MODE, RULES, STAMINA, TUNING,
  type ContainerKind, type ContractId, type ContractRule, type ItemId } from '../data/config.ts';
import { clearLegacyAggroOnExtract, createCombat, stepCombat, type Combat } from './combat.ts';
import { CORE_POTENTIAL_LEVELS, createCorePotentialState, potentialModifiers, type CorePotentialState } from './core-potential.ts';
import { clearAggroOnExtract, stepArenaDisengaged, stepMonsterArena, type ArenaSandbox } from './monster-arena.ts';
import { carriedToolView, createFullInstance, DEGRADABLE_SPECS, NIGHT_VISION_MAX_SECONDS, productIdOfKey,
  type CarriedSlot, type EquipmentInstance } from './equipment-bay.ts';
import { organizeDiveLoadout, packRounds, PERMANENT_SLOT_COUNT } from './shell-packs.ts';
import { CHEST_BERTHS, CONTAINER_SIZE, LOOSE_ITEMS, OBJECT_TUNING, ORDINARY_BERTHS, PLATINUM_BERTHS, RUBY_BERTHS, SAFE_BERTHS, TEST_BERTHS,
  shipSolids, type Berth, type Point } from '../data/ship.ts';
import { addItem, createBag, dropAt, loseAll, swapCheapest, type Bag } from './inventory.ts';
import { createRng, faceValue, plain, rollKind, type Loot, type Rng } from './loot.ts';
import { distance, extractionDistance, segmentBlocked } from './navigation.ts';
import { createOpening, stepOpening, type Opening } from './opening.ts';
import { containerDrop, itemLift, type Facing } from './placement.ts';
import { allocateLoot } from './loot-allocator.ts';
import { freighterLootSlots, groundSlots, treasureDoors } from '../data/freighter-loot-slots.ts';
import { shipVariant } from './ship-assembler.ts';
import { shipLayout } from './freighter-layout.ts';
import { buildFreighterNavGraph } from '../data/freighter-nav-graph.ts';
import { createShipArena, spawnArenaPlacements } from './monster-arena.ts';
import { MonsterDirector } from './monster-director.ts';
import { MONSTER_RESPAWN_RULES } from '../data/monster-spawns.ts';
import { createMonsterSpawnSampler } from './monster-spawn-sampler.ts';
import { brainAt } from './monster-ai.ts';
import { withoutCabinLocker } from '../data/room-models.ts';

export interface Container extends Berth { facing?: Facing; replacesLocker?: string; kind: ContainerKind; test: boolean; opening: Opening; contents: Loot[]; lid: number }
export interface RedDoor { id: string; pos: Point; locked: boolean; opening: Opening }
export const RED_DOOR_CROWBAR_PROMPT = '似乎需要使用撬棍才能打开';
export interface GroundItem extends Loot { uid: string; pos: Point; taken: boolean }
export const TUTORIAL_GATE_KEYS = ['allowKeyboard', 'allowMove', 'allowVertical', 'allowSprint', 'allowWeapons',
  'allowBag', 'allowNv', 'allowAttack', 'allowSwitch', 'allowInspect', 'allowInteract', 'allowExtract', 'allowDiscard',
  'deathCheckpointActive'] as const;
export type TutorialGates = Record<typeof TUTORIAL_GATE_KEYS[number], boolean>;
export const createTutorialGates = (): TutorialGates => ({
  allowKeyboard: false, allowMove: false, allowVertical: false, allowSprint: false, allowWeapons: false,
  allowBag: false, allowNv: false, allowAttack: false, allowSwitch: false, allowInspect: false,
  allowInteract: false, allowExtract: false, allowDiscard: false, deathCheckpointActive: false,
});
export const createTutorialSignals = () => ({
  lookMoved: 0, movedWasd: 0, verticalMove: 0, sprinted: 0, toggledNv: 0, attacked: 0, switchedSlot: 0,
  firedCrossbow: 0, openedBag: 0, selectedLoot: 0, closedBag: 0, inspectedWeapon: 0,
});
export type TutorialSignals = ReturnType<typeof createTutorialSignals>;
interface FlyingLoot { item: GroundItem; from: Point; elapsed: number }
export type Target = { type: 'container' | 'item' | 'red-door'; id: string } | { type: 'boat'; id: 'boat' };
/** 背包满时自动替换的一行提示（GDD §7.2）；只含可公开的信息。 */
type SwapItem = { id: ItemId; antique: boolean; price: number };
export interface SwapNotice { dropped: SwapItem; taken: SwapItem }
export type Failure = 'oxygen' | 'breach';
export interface Dive {
  seed: number; contract: ContractId; oxygen: number; maxOxygen: number; enteredWater: boolean; phase: 'playing' | 'success' | 'failure';
  failure: Failure | null;
  bag: Bag; containers: Container[]; ground: GroundItem[]; flyingLoot: FlyingLoot[];
  redDoors: RedDoor[]; redDoorPrompt: string | null;
  target: Target | null; selectedPickupUid: string | null; pickupLocked: boolean; full: boolean;
  nearbyPickupUids: string[] | null;
  stamina: number; staminaIdle: number; exhausted: boolean;
  durability: number; maxDurability: number; capacityKg: number;
  damageTaken: number; explorationSeconds: number; lightSeconds: number;
  hasNightVision: boolean; nightVisionActive: boolean; nightVisionSeconds: number; maxNightVisionSeconds: number;
  safetyBox: { item: Loot | null } | null;
  notice: SwapNotice | null; noticeLeft: number; dropCount: number;
  /** 武器、道具与怪物（GDD §十二）。 */
  combat: Combat;
  ship?: ReturnType<typeof prepareShipDive>;
  potentialModifiers: ReturnType<typeof potentialModifiers>;
  loadout: CarriedSlot[] | null;
  activeSlot: number;
  slotInstances: Record<string, EquipmentInstance> | null;
  loadedToolKeys: Partial<Record<'harpoon' | 'shotgun' | 'saw', string>>;
  tutorialMode?: boolean;
  tutorialGates?: TutorialGates;
  extractionPoint?: Point;
}
export interface DiveOptions { formal?: boolean; supplement?: boolean; contract?: ContractId; capacityKg?: number; maxDurability?: number;
  oxygenSeconds?: number; lightSeconds?: number; safetyBox?: boolean;
  /** 出发前买好的便携修复器数量。 */
  kits?: number; loadout?: readonly CarriedSlot[]; potential?: CorePotentialState;
  instances?: Readonly<Record<string, EquipmentInstance>>;
  hasNightVision?: boolean; nightVisionActive?: boolean; nightVisionSeconds?: number; maxNightVisionSeconds?: number;
  combat?: Combat; tutorialMode?: boolean; extractionPoint?: Point }
/** 每个固定步的附加输入；F 的按住与边沿仍走 stepDive 的位置参数。 */
export interface DiveInput { takeAll?: boolean; sprinting?: boolean;
  /** 左键边沿：使用当前道具；yaw / pitch 为出手时的视角。 */
  attack?: boolean; attackHeld?: boolean; attackReleased?: boolean; moving?: boolean; yaw?: number; pitch?: number;
  /** R 边沿：鱼叉枪换弹。 */
  reload?: boolean;
  /** 切换到的道具。 */
  tool?: LabTool;
  toolSlot?: number;
  /** Y 边沿：第一人称检视；E 边沿：打断检视。 */
  inspect?: boolean;
  dash?: boolean;
  wheel?: boolean;
  bagOpen?: boolean;
  /** 地面拾取列表选品步进（-1 上移 / +1 下移）。 */
  pickupStep?: number }

function toolAt(key: CarriedSlot): LabTool | undefined {
  if (key === null) return undefined;
  const id = carriedToolView(key).id;
  return id === 'shockMine' ? 'mine' : LAB_TOOLS.find(tool => tool === id);
}

export function activeDiveTool(dive: Dive): LabTool | undefined {
  return dive.loadout ? toolAt(dive.loadout[dive.activeSlot]) : dive.combat.tool;
}

export function toggleDiveNightVision(dive: Dive): boolean {
  if (dive.combat.stun > 0 || !dive.hasNightVision || dive.nightVisionSeconds <= 0) return false;
  dive.nightVisionActive = !dive.nightVisionActive;
  return true;
}

const solids = shipSolids();
const shuffle = <T>(items: readonly T[], rng: Rng): T[] => {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [copy[i], copy[j]] = [copy[j], copy[i]]; }
  return copy;
};
const amount = (range: readonly [number, number], rng: Rng) => range[0] + Math.floor(rng() * (range[1] - range[0] + 1));

/** 按合同等级决定各档容器刷几个（GDD §4.8）；「按概率刷」的档先掷一次概率。 */
export function rollCounts(rule: ContractRule, rng: Rng) {
  const gated = (kind: 'safe' | 'ruby') => {
    const chance = rule.chance?.[kind];
    if (chance !== undefined && rng() >= chance) return 0;
    return amount(rule[kind], rng);
  };
  return {
    ordinary: amount(rule.ordinary, rng),
    gold: Math.min(amount(rule.gold, rng), CONTAINER_LIMITS.gold),
    bronze: amount(rule.bronze, rng),
    platinum: Math.min(amount(rule.platinum, rng), CONTAINER_LIMITS.platinum),
    safe: gated('safe'), ruby: gated('ruby'),
  };
}

function loadWeaponInstanceToCombat(combat: Combat, tool: LabTool | undefined, key: CarriedSlot,
  slotInstances: Record<string, EquipmentInstance> | null, loadedToolKeys: Dive['loadedToolKeys']): void {
  if (!key || !slotInstances) return;
  const inst = slotInstances[key];
  if (!inst) return;
  if (tool === 'harpoon' && loadedToolKeys.harpoon !== key) {
    const ammo = Math.max(0, Math.min(ARSENAL.harpoon.capacity, inst.ammo ?? ARSENAL.harpoon.capacity));
    combat.loaded = Math.min(ARSENAL.harpoon.clip, ammo);
    combat.reserve = Math.max(0, ammo - combat.loaded);
    loadedToolKeys.harpoon = key;
  } else if (tool === 'shotgun' && loadedToolKeys.shotgun !== key) {
    const ammo = Math.max(0, Math.min(ARSENAL.shotgun.capacity, inst.ammo ?? ARSENAL.shotgun.capacity));
    combat.shotgunLoaded = Math.min(ARSENAL.shotgun.clip, ammo);
    combat.shotgunReserve = Math.max(0, ammo - combat.shotgunLoaded);
    loadedToolKeys.shotgun = key;
  } else if (tool === 'saw' && loadedToolKeys.saw !== key) {
    combat.sawSeconds = Math.max(0, Math.min(ARSENAL.saw.seconds, inst.seconds ?? ARSENAL.saw.seconds));
    loadedToolKeys.saw = key;
  }
}

function saveCombatToSlotInstance(dive: Dive, slotIndex: number): void {
  if (!dive.loadout || !dive.slotInstances) return;
  const key = dive.loadout[slotIndex];
  if (!key) return;
  const inst = dive.slotInstances[key];
  if (!inst) return;
  const tool = toolAt(key);
  if (tool === 'harpoon') inst.ammo = dive.combat.loaded + dive.combat.reserve;
  else if (tool === 'shotgun') inst.ammo = dive.combat.shotgunLoaded + dive.combat.shotgunReserve;
  else if (tool === 'saw') inst.seconds = dive.combat.sawSeconds;
}

export function syncDiveInstances(dive: Dive): Record<string, EquipmentInstance> | null {
  saveCombatToSlotInstance(dive, dive.activeSlot);
  if (!dive.slotInstances) return null;
  const out: Record<string, EquipmentInstance> = {};
  for (const [key, instance] of Object.entries(dive.slotInstances)) {
    if (instance.id !== 'repair' || key.startsWith('inst:')) out[key] = { ...instance };
  }
  return out;
}

/**
 * 船体与容器位固定，每局按合同等级决定刷几个、刷在哪、装什么（GDD §10.5）：
 * 斑驳可刷在任何宝箱位；金质只刷在货舱和船头仓库；华丽、保险箱、红宝石宝箱只刷在专属位；没刷到的位空着。
 */
export function createDive(seed: number, options: boolean | DiveOptions = {}): Dive {
  const opts: DiveOptions = typeof options === 'boolean' ? { supplement: options } : options;
  const contract = opts.contract ?? 'A', rule = CONTRACTS[contract];
  const rng = createRng(seed);
  const containers: Container[] = [];
  const add = (berth: Berth, kind: ContainerKind, test = false) => containers.push({ ...berth, kind, test,
    opening: createOpening(),
    contents: rollKind(kind, rng, contract), lid: 0 });
  if (!opts.formal) {
    const counts = rollCounts(rule, rng);
    for (const b of shuffle(ORDINARY_BERTHS, rng).slice(0, counts.ordinary)) add(b, b.kind!);
    const goldSlots = shuffle(CHEST_BERTHS.filter(b => b.gold), rng).slice(0, counts.gold);
    for (const b of goldSlots) add(b, 'gold');
    for (const b of shuffle(CHEST_BERTHS.filter(b => !goldSlots.includes(b)), rng).slice(0, counts.bronze)) add(b, 'bronze');
    for (const b of shuffle(PLATINUM_BERTHS, rng).slice(0, counts.platinum)) add(b, 'platinum');
    for (const b of shuffle(SAFE_BERTHS, rng).slice(0, counts.safe)) add(b, 'safe');
    for (const b of shuffle(RUBY_BERTHS, rng).slice(0, counts.ruby)) add(b, 'ruby');
    if (opts.supplement ?? MODE.testSupplement) for (const b of TEST_BERTHS) add(b, b.kind!, true);
  }
  // 怪物在容器之后生成，不影响同一种子的容器布局。
  const combat = opts.combat ?? createCombat(contract, rng, opts.kits ?? 0, !opts.formal);
  const potential = opts.potential ?? createCorePotentialState();
  const modifiers = potentialModifiers(potential);
  if (!opts.tutorialMode) combat.surgeCooldown = modifiers.activeSkill === 'surge'
    ? CORE_POTENTIAL_LEVELS.swimmer[potential.swimmerLevel].cooldownSeconds : null;
  if (combat.surgeCooldown === null) combat.charges = 0;
  const loadout = opts.loadout ? organizeDiveLoadout(opts.loadout) : null;
  const activeSlot = loadout ? Math.max(0, loadout.findIndex((key, index) =>
    key !== null && !packRounds(key) && (!isGogglesSlot(key) || index < PERMANENT_SLOT_COUNT))) : 0;
  const initialSlot = loadout ? loadout[activeSlot] : null;
  const initialTool = loadout && toolAt(initialSlot);
  let slotInstances: Record<string, EquipmentInstance> | null = null;
  const loadedToolKeys: Dive['loadedToolKeys'] = {};
  if (loadout) {
    slotInstances = {};
    for (const key of loadout) {
      if (key === null) continue;
      const id = productIdOfKey(key);
      if (!Object.hasOwn(DEGRADABLE_SPECS, id)) continue;
      const existing = opts.instances?.[key];
      if (existing) {
        slotInstances[key] = { ...existing };
      } else if (key.startsWith('inst:')) {
        slotInstances[key] = createFullInstance(id);
      } else if (id === 'repair') {
        slotInstances[key] = { id: 'repair', uses: repairUses(key) };
      } else {
        slotInstances[key] = createFullInstance(id);
      }
    }
    combat.ammoSlots = loadout;
    combat.kits = initialSlot === null ? 0 : slotInstances[initialSlot]?.uses ?? 0;
    combat.mines = mineCount(initialSlot);
    for (const tool of ['harpoon', 'shotgun', 'saw'] as const) {
      const preferred = toolAt(initialSlot) === tool ? initialSlot : loadout.find(k => toolAt(k) === tool) ?? null;
      loadWeaponInstanceToCombat(combat, tool, preferred, slotInstances, loadedToolKeys);
    }
    equipWeapon(combat, initialTool ?? undefined, initialSlot !== null && !packRounds(initialSlot));
  }
  const maxDurability = opts.maxDurability ?? DURABILITY.max;
  const maxOxygen = opts.oxygenSeconds ?? RULES.oxygenSeconds;
  const maxNightVisionSeconds = opts.maxNightVisionSeconds ?? NIGHT_VISION_MAX_SECONDS;
  const gogglesKey = loadout?.find(isGogglesSlot);
  const hasNightVision = gogglesKey != null || opts.hasNightVision === true;
  const nightVisionSeconds = hasNightVision
    ? Math.max(0, Math.min(maxNightVisionSeconds, gogglesKey ? slotInstances![gogglesKey].seconds! : opts.nightVisionSeconds ?? maxNightVisionSeconds))
    : 0;
  const nightVisionActive = Boolean(hasNightVision && nightVisionSeconds > 0 && opts.nightVisionActive);
  return { seed, contract, oxygen: maxOxygen, maxOxygen, enteredWater: false, phase: 'playing', failure: null,
    bag: createBag(), containers, redDoors: [], redDoorPrompt: null,
    ship: undefined, ground: opts.formal ? [] : LOOSE_ITEMS.map((item, i) => ({ ...plain(item.id), pos: item.pos, uid: `loose-${i}`, taken: false })),
    flyingLoot: [],
    target: null, selectedPickupUid: null, pickupLocked: false, full: false,
    nearbyPickupUids: null,
    stamina: STAMINA.max, staminaIdle: 0, exhausted: false, potentialModifiers: modifiers,
    durability: maxDurability, maxDurability, capacityKg: opts.capacityKg ?? RULES.capacityKg,
    damageTaken: 0, explorationSeconds: 0, lightSeconds: opts.lightSeconds ?? Infinity,
    hasNightVision, nightVisionActive, nightVisionSeconds, maxNightVisionSeconds,
    tutorialMode: opts.tutorialMode, extractionPoint: opts.extractionPoint,
    safetyBox: opts.safetyBox ? { item: null } : null,
    notice: null, noticeLeft: 0, dropCount: 0, combat, loadout, activeSlot, slotInstances, loadedToolKeys };
}

export function allocateDiveLoot(dive: Dive) {
  const { seed, contract } = dive;
  const slots = freighterLootSlots(seed, shipVariant(contract) === 'deck');
  const result = allocateLoot({ seed, contract, slots, groundSlots });
  if (!result.ok) throw new Error(JSON.stringify(result.error));
  const byId = new Map(slots.map(s => [s.id, s]));
  dive.containers = result.containers.map(({ slotId, kind, contents }) => {
    const { pos, facing, roomId, deck, replacesLocker } = byId.get(slotId)!;
    return { id: slotId, kind, contents, pos, facing, replacesLocker, zone: roomId,
      level: ['B2','B1','L0','L+1','L+2'].indexOf(deck), test: false, lid: 0, opening: createOpening() };
  });
  dive.ground = result.ground.map(({ slotId, loot }) => {
    const [x,y,z] = groundSlots.find(s => s.id === slotId)!.pos;
    return { ...loot, uid: slotId, taken: false, pos: [x,y+itemLift(loot.id),z] };
  });
  for (const { roomId, pos: [x,y,z] } of treasureDoors) {
    if (result.treasureRoomIds.includes(roomId)) registerRedDoor(dive, roomId, [x,y+1.1,z]);
  }
  return result.totalValue;
}

export function prepareShipDive(dive: Dive) {
  const { seed, contract } = dive, variant = shipVariant(contract);
  const layout = shipLayout(seed, variant);
  const totalValue = allocateDiveLoot(dive);
  const replacements = new Set(dive.containers.filter(c => c.replacesLocker).map(c => c.zone));
  for (const piece of layout.pieces) {
    const [x,,z] = piece.pos;
    if (piece.key.startsWith('rm-s01/interior-') && piece.key.includes('-ship-b1-') &&
        replacements.has('RM-S01-' + (z < 0 ? 'N' : 'S') + x)) {
      const parts = piece.parts;
      piece.parts = () => withoutCabinLocker(parts());
      piece.key += '-empty';
    }
  }
  const graph = buildFreighterNavGraph(seed, variant, layout);
  for (const door of graph.doors) door.locked = dive.redDoors.some(d => door.rooms.includes(d.id));
  for (const c of dive.containers) {
    const [w,h,d] = containerSize(c.kind), [x,y,z] = c.pos;
    const [a,b] = c.facing === 'east' || c.facing === 'west' ? [d/2,w/2] : [w/2,d/2];
    graph.solids.push({ min: [x-a,y,z-b], max: [x+a,y+h,z+b] });
  }
  const arena = createShipArena(graph);
  const ai = arena.arena.ship!;
  const faces = new WeakMap<Point, number>();
  const director = new MonsterDirector({ seed, contract, availableRoomIds: graph.availableRoomIds,
    sampleRoomPosition: createMonsterSpawnSampler(graph, ai.nav, faces) });
  for (const kind of new Set([...director.records.values()].map(m => m.kind))) {
    ai.nav.nodes(MONSTER_RESPAWN_RULES[kind].model);
  }
  const combat = Object.assign(arena, dive.combat, { layout: arena.layout, targets: arena.targets });
  dive.combat = combat;
  const active = new Map<number, ArenaSandbox['targets'][number]>();
  const sleeping = new Map<number, ArenaSandbox['targets'][number]>();
  const killed = new Map<number, string>();
  const report = (phase: 'start' | 'end') => console.info('ship-dive', {
    phase, variant, ...director.summary(), failures: [...director.anomalies], killed: killed.size,
  });
  report('start');
  const ship = { layout, graph, totalValue, combat, director, ai, active, sleeping, killed, faces, report };
  dive.ship = ship;
  return ship;
}

type ShipDive = NonNullable<Dive['ship']>;

// Called once per rendered frame, even when several fixed steps run.
export function updateShipResidents(ship: ShipDive, position: Point) {
  const { director, combat, ai, active, sleeping, faces } = ship;
  const { toLoad, toUnload } = director.stepResidency([position], 2, id =>
    combat.targets.includes(active.get(id)!));
  for (const m of toUnload) {
    const target = active.get(m.id)!;
    active.delete(m.id);
    ai.brains.delete(target.id);
    if (m.alive) sleeping.set(m.id, target);
    combat.targets = combat.targets.filter(t => t !== target);
    for (const p of combat.projectiles) if (p.target === target) p.target = null;
  }
  for (const m of toLoad) {
    const kind = MONSTER_RESPAWN_RULES[m.kind].model;
    let target = sleeping.get(m.id);
    if (target) {
      sleeping.delete(m.id);
      combat.targets.push(target);
    } else {
      [target] = spawnArenaPlacements(combat, [{ kind, pos: m.pos, yaw: m.id * Math.PI * .75 }]);
      combat.arena.placements.length = 0;
      const monster = target.monster!;
      monster.surface = faces.get(m.pos) ?? -1;
      monster.up = ai.normal(monster.surface);
      if (monster.surface >= 0) monster.fwd = [0,1,0];
    }
    const face = target.monster!.surface;
    ai.brains.set(target.id, brainAt(kind, { p: m.pos, r: ai.nav.region(m.pos)!, face, id: m.id }, m.id));
    active.set(m.id, target);
  }
}

function syncShipCombat(ship: ShipDive, dt: number, position: Point) {
  const { active, director, killed } = ship;
  director.stepRespawns(dt, [position]);
  for (const [id,t] of active) {
    director.updateMonster(id, t.pos, t.hp);
    if (t.hp <= 0 && !killed.has(id)) {
      killed.set(id, MONSTER_RESPAWN_RULES[director.records.get(id)!.kind].model);
      director.killMonster(id);
    }
  }
}

export function containerSize(kind: ContainerKind): Point {
  return CONTAINER_SIZE[kind];
}
export function containerCenter(c: Container): Point {
  return [c.pos[0], c.pos[1] + containerSize(c.kind)[1] / 2, c.pos[2]];
}
type TraceWall = (from: Point, delta: Point) => number;
type DiveVisibility = {
  readonly ground: readonly GroundItem[];
  readonly nearbyPickupUids?: readonly string[] | null;
  readonly combat?: { readonly layout?: { readonly traceWall?: TraceWall } };
};

function isSegmentBlocked(dive: Pick<DiveVisibility, 'combat'>, a: Point, b: Point): boolean {
  const delta: Point = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const len = Math.hypot(delta[0], delta[1], delta[2]);
  if (len <= 1e-6) return false;
  const hit = dive.combat?.layout?.traceWall?.(a, delta);
  if (hit !== undefined) return hit < 1 - 1e-4;
  return segmentBlocked(a, b, solids);
}

export function nearbyGroundItems<T extends { uid: string; pos: readonly number[]; taken?: boolean }>(
  dive: {
    readonly ground: readonly T[];
    readonly nearbyPickupUids?: readonly string[] | null;
    readonly combat?: { readonly layout?: { readonly traceWall?: TraceWall } };
  },
  position: Point,
): T[] {
  const allowed = !dive.combat && dive.nearbyPickupUids ? new Set(dive.nearbyPickupUids) : null;
  return dive.ground
    .map(item => {
      if (item.taken) return null;
      const dist = distance(item.pos as Point, position);
      if (dist > TUNING.pickupDistance) return null;
      if (allowed) {
        if (!allowed.has(item.uid)) return null;
      } else if (isSegmentBlocked(dive, position, item.pos as Point)) {
        return null;
      }
      return { item, dist };
    })
    .filter((entry): entry is { item: T; dist: number } => entry !== null)
    .sort((a, b) => a.dist - b.dist || (a.item.uid < b.item.uid ? -1 : a.item.uid > b.item.uid ? 1 : 0))
    .map(entry => entry.item);
}

export function defaultPickupItem<T extends { uid: string }>(
  nearby: readonly T[],
  priceOf: (item: T) => number,
): T | undefined {
  if (nearby.length === 0) return undefined;
  let best = nearby[0];
  let bestPrice = priceOf(best);
  for (let i = 1; i < nearby.length; i++) {
    const price = priceOf(nearby[i]);
    if (price > bestPrice) {
      best = nearby[i];
      bestPrice = price;
    }
  }
  return best;
}

function syncSelectedPickup(dive: Dive, position: Point, pickupStep = 0): GroundItem[] {
  const nearby = nearbyGroundItems({ ground: dive.ground, combat: dive.combat }, position);
  dive.nearbyPickupUids = nearby.map(item => item.uid);
  if (nearby.length === 0) {
    dive.selectedPickupUid = null;
    dive.pickupLocked = false;
    return nearby;
  }
  const currentIndex = dive.selectedPickupUid ? nearby.findIndex(item => item.uid === dive.selectedPickupUid) : -1;
  if (pickupStep !== 0) {
    const baseIndex = currentIndex >= 0 ? currentIndex : nearby.indexOf(defaultPickupItem(nearby, faceValue)!);
    const nextIndex = ((baseIndex + pickupStep) % nearby.length + nearby.length) % nearby.length;
    dive.selectedPickupUid = nearby[nextIndex].uid;
    dive.pickupLocked = true;
    return nearby;
  }
  if (dive.pickupLocked && currentIndex >= 0) return nearby;
  dive.pickupLocked = false;
  dive.selectedPickupUid = defaultPickupItem(nearby, faceValue)!.uid;
  return nearby;
}

const viewForward = (yaw: number, pitch: number) =>
  [Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];

function isContainerBlocked(dive: Dive, position: Point, c: Container): boolean {
  const center = containerCenter(c);
  const delta: Point = [center[0] - position[0], center[1] - position[1], center[2] - position[2]];
  const len = Math.hypot(delta[0], delta[1], delta[2]);
  if (len <= 1e-6) return false;
  const hit = dive.combat?.layout?.traceWall?.(position, delta);
  if (hit === undefined) return segmentBlocked(position, center, solids);
  if (hit >= 1 - 1e-4) return false;
  const [width, sy, depth] = containerSize(c.kind);
  const [sx, sz] = c.facing === 'east' || c.facing === 'west' ? [depth,width] : [width,depth];
  const hx = position[0] + delta[0] * hit;
  const hy = position[1] + delta[1] * hit;
  const hz = position[2] + delta[2] * hit;
  const tol = 0.08;
  return !(
    Math.abs(hx - center[0]) <= sx / 2 + tol &&
    Math.abs(hy - center[1]) <= sy / 2 + tol &&
    Math.abs(hz - center[2]) <= sz / 2 + tol
  );
}

function aimAlong(
  position: Point,
  forward: readonly number[],
  pos: Point,
  radius: number,
  blocked: boolean,
): number {
  const delta = pos.map((v, i) => v - position[i]);
  const along = delta.reduce((s, v, i) => s + v * forward[i], 0);
  const miss = Math.hypot(...delta.map((v, i) => v - forward[i] * along));
  return along > 0 && miss < radius && !blocked ? along : Infinity;
}

export function targetAt(dive: Dive, position: Point, yaw: number, pitch: number): Target | null {
  if (extractionDistance(position, dive.extractionPoint) < TUNING.interactDistance) return { type: 'boat', id: 'boat' };
  const forward = viewForward(yaw, pitch);
  let nearest = Infinity;
  let target: Target | null = null;
  const check = (pos: Point, radius: number, reach: number, candidate: Target, blocked: boolean) => {
    const along = aimAlong(position, forward, pos, radius, blocked);
    if (along <= reach && along < nearest) {
      nearest = along; target = candidate;
    }
  };
  for (const c of dive.containers)
    check(containerCenter(c), TUNING.interactRadius, TUNING.containerDistance, { type: 'container', id: c.id }, isContainerBlocked(dive, position, c));
  for (const door of dive.redDoors) {
    if (door.locked && distance(position, door.pos) <= TUNING.containerDistance)
      check(door.pos, TUNING.interactRadius, TUNING.containerDistance, { type: 'red-door', id: door.id }, false);
  }
  for (const item of dive.ground) {
    if (!item.taken && distance(position, item.pos) <= TUNING.pickupDistance)
      check(item.pos, OBJECT_TUNING.itemSize[0], TUNING.pickupDistance, { type: 'item', id: item.uid }, isSegmentBlocked(dive, position, item.pos));
  }
  return target;
}

/** Register the interaction center of a door in a treasure room activated for this dive. */
export function registerRedDoor(dive: Dive, id: string, pos: Point): RedDoor {
  const existing = dive.redDoors.find(door => door.id === id);
  if (existing) return existing;
  const door = { id, pos, locked: true, opening: createOpening() };
  dive.redDoors.push(door);
  return door;
}

function availableCrowbar(dive: Dive) {
  const { loadout, slotInstances, activeSlot } = dive;
  if (!loadout || !slotInstances) return;
  const at = (slot: number) => {
    const key = loadout[slot];
    if (key === null) return;
    const instance = slotInstances[key];
    if (instance?.id !== 'crowbar' || instance.uses === undefined || instance.uses <= 0) return;
    return () => {
      if (--instance.uses! !== 0) return;
      loadout[slot] = null;
      delete slotInstances[key];
      if (slot === activeSlot) equipWeapon(dive.combat, undefined);
    };
  };
  return at(activeSlot) ?? loadout.map((_, slot) => at(slot)).find(use => use !== undefined);
}

export function flyingLootPosition({ item, from, elapsed }: FlyingLoot): Point {
  const t = elapsed / TUNING.lootFlightSeconds;
  return [from[0] + (item.pos[0] - from[0]) * t,
    item.pos[1] + (from[1] - item.pos[1]) * (1 - t) * (1 + 2 * t),
    from[2] + (item.pos[2] - from[2]) * t];
}

function launchLoot(dive: Dive, c: Container, elapsed: number) {
  c.contents.forEach((loot, i) => {
    const { desired, probeOrigin, from } = containerDrop(c.pos, c.kind, itemLift(loot.id), i, c.contents.length, c.facing);
    const pos = resolveDropPosition(dive, probeOrigin, desired, loot.id);
    dive.flyingLoot.push({ item: { ...lootOf(loot), uid: `${c.id}-${i}`, pos, taken: false }, from, elapsed });
  });
}

function isTryingFlyingLoot(dive: Dive, position: Point, input: DiveInput): boolean {
  const forward = viewForward(input.yaw ?? 0, input.pitch ?? 0);
  // Consume F over airborne loot without making it an interaction target.
  return dive.flyingLoot.some(flight => {
    const pos = flyingLootPosition(flight);
    return aimAlong(position, forward, pos, OBJECT_TUNING.itemSize[0], isSegmentBlocked(dive, position, pos)) <= TUNING.pickupDistance;
  });
}

const lootOf = (item: Loot): Loot => ({ id: item.id, antique: item.antique, appraisal: item.appraisal });
const place = (dive: Dive, loot: Loot, pos: Point): GroundItem => {
  const item: GroundItem = { ...lootOf(loot), uid: `drop-${dive.dropCount++}`, pos, taken: false };
  dive.ground.push(item);
  return item;
};

/**
 * 拿起一件场景物品。背包满时走替换规则（GDD §7.2，F 与 G 共用）：
 * 新物品比背包里最便宜的那件值钱才替换，被换下的掉在原地；否则提示背包已满。
 */
function take(dive: Dive, item: GroundItem): boolean {
  if (item.taken) return false;
  const loot = lootOf(item);
  if (addItem(dive.bag, loot) === 'ok') { item.taken = true; return true; }
  const dropped = swapCheapest(dive.bag, loot);
  if (!dropped) { dive.full = true; return false; }
  item.taken = true;
  place(dive, dropped, item.pos);
  dive.notice = {
    dropped: { id: dropped.id, antique: dropped.antique, price: faceValue(dropped) },
    taken: { id: loot.id, antique: loot.antique, price: faceValue(loot) },
  };
  dive.noticeLeft = TUNING.noticeSeconds;
  return true;
}

function resolveDropPosition(dive: Dive, position: Point, desired: Point, itemId: ItemId): Point {
  const delta: Point = [desired[0] - position[0], desired[1] - position[1], desired[2] - position[2]];
  const len = Math.hypot(delta[0], delta[1], delta[2]);
  if (len <= 1e-6) return desired;
  const margin = Math.max(itemLift(itemId) + 0.06, 0.18);
  const probeScale = (len + margin) / len;
  const probeDelta: Point = [delta[0] * probeScale, delta[1] * probeScale, delta[2] * probeScale];
  const hit = dive.combat?.layout?.traceWall?.(position, probeDelta);
  if (hit !== undefined) {
    if (hit >= 1) return desired;
    const safeDist = Math.max(0, hit * (len + margin) - margin);
    const t = safeDist / len;
    return [position[0] + delta[0] * t, position[1] + delta[1] * t, position[2] + delta[2] * t];
  }
  const probeEnd: Point = [position[0] + probeDelta[0], position[1] + probeDelta[1], position[2] + probeDelta[2]];
  if (!segmentBlocked(position, probeEnd, solids)) return desired;
  let lo = 0, hi = len;
  for (let i = 0; i < 12; i++) {
    const mid = (lo + hi) / 2;
    const t = mid / len;
    const p: Point = [position[0] + delta[0] * t, position[1] + delta[1] * t, position[2] + delta[2] * t];
    if (segmentBlocked(position, p, solids)) hi = mid;
    else lo = mid;
  }
  const safeDist = Math.max(0, lo - margin);
  const t = safeDist / len;
  return [position[0] + delta[0] * t, position[1] + delta[1] * t, position[2] + delta[2] * t];
}

/** 背包界面手动丢弃（GDD §7.1）：东西留在原地，变成普通场景物品，可以再捡。 */
export function dropItem(dive: Dive, index: number, position: Point): GroundItem | null {
  if (dive.combat.stun > 0) return null;
  if (dive.phase !== 'playing' || dive.tutorialGates?.allowDiscard === false) return null;
  const loot = dropAt(dive.bag, index);
  if (!loot) return null;
  const angle = dive.dropCount * 2.4;
  dive.full = false;
  const desired: Point = [
    position[0] + Math.cos(angle) * TUNING.dropSpread,
    position[1] - TUNING.dropBelow,
    position[2] + Math.sin(angle) * TUNING.dropSpread,
  ];
  const item = place(dive, loot, resolveDropPosition(dive, position, desired, loot.id));
  if (dive.nearbyPickupUids !== null) syncSelectedPickup(dive, position);
  return item;
}

export function storeInSafetyBox(dive: Dive, index: number): boolean {
  if (dive.combat.stun > 0) return false;
  if (dive.phase !== 'playing' || !dive.safetyBox) return false;
  const loot = dropAt(dive.bag, index);
  if (!loot) return false;
  if (dive.safetyBox.item) dive.bag.items.splice(index, 0, dive.safetyBox.item);
  dive.safetyBox.item = loot;
  dive.full = false;
  return true;
}

export function removeFromSafetyBox(dive: Dive): boolean {
  if (dive.combat.stun > 0) return false;
  if (dive.phase !== 'playing' || !dive.safetyBox?.item) return false;
  if (addItem(dive.bag, dive.safetyBox.item) !== 'ok') {
    dive.full = true;
    return false;
  }
  dive.safetyBox.item = null;
  return true;
}

/** 局内背包交换常驻/备用道具槽位（0..3 常驻，4..7 备用）。 */
export function swapLoadoutSlots(dive: Dive, from: number, to: number): boolean {
  if (dive.combat.stun > 0) return false;
  if (dive.phase !== 'playing' || !dive.loadout) return false;
  if (!Number.isInteger(from) || !Number.isInteger(to)
    || from < 0 || to < 0 || from >= dive.loadout.length || to >= dive.loadout.length || from === to) return false;
  if (dive.loadout[from] === null && dive.loadout[to] === null) return false;
  const fromKey = dive.loadout[from];
  const toKey = dive.loadout[to];
  if ((to < PERMANENT_SLOT_COUNT && packRounds(fromKey) > 0)
    || (from < PERMANENT_SLOT_COUNT && packRounds(toKey) > 0)) return false;
  if (from === dive.activeSlot || to === dive.activeSlot) saveCombatToSlotInstance(dive, dive.activeSlot);
  [dive.loadout[from], dive.loadout[to]] = [dive.loadout[to], dive.loadout[from]];
  const activeKey = dive.loadout[dive.activeSlot];
  const tool = activeDiveTool(dive);
  if (from !== dive.activeSlot && to !== dive.activeSlot) return true;
  dive.combat.kits = activeKey === null ? 0 : dive.slotInstances?.[activeKey]?.uses ?? 0;
  dive.combat.mines = mineCount(activeKey);
  if (tool === 'harpoon' || tool === 'shotgun' || tool === 'saw') {
    loadWeaponInstanceToCombat(dive.combat, tool, activeKey, dive.slotInstances, dive.loadedToolKeys);
  }
  equipWeapon(dive.combat, tool, activeKey !== null && !packRounds(activeKey));
  return true;
}

export function inspectCollectible(dive: Dive, index: number): boolean {
  if (dive.combat.stun > 0) return false;
  if (dive.phase !== 'playing') return false;
  const item = dive.bag.items[index];
  if (!item) return false;
  return startCollectibleInspect(dive.combat, item.id, item.antique);
}

/** 从背包详情触发指定槽位武器/工具的临时检视，不改变当前激活栏位。 */
export function inspectLoadoutTool(dive: Dive, slotIndex: number): boolean {
  if (dive.combat.stun > 0) return false;
  if (dive.phase !== 'playing' || !dive.loadout) return false;
  if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= dive.loadout.length) return false;
  const tool = toolAt(dive.loadout[slotIndex]);
  if (!tool) return false;
  return startToolInspect(dive.combat, tool);
}

/** 只有主动加速消耗体力；超重、氧气都与体力无关（铁律 6，GDD §5.1）。 */
export const canSprint = (dive: Dive): boolean => !dive.exhausted && dive.stamina > 0;
function rescue(dive: Dive, failure: Failure): void {
  loseAll(dive.bag); dive.phase = 'failure'; dive.failure = failure; dive.target = null; dive.selectedPickupUid = null; dive.pickupLocked = false; dive.notice = null;
}

export function damage(dive: Dive, amount: number): void {
  if (dive.phase !== 'playing' || amount <= 0) return;
  cancelInspect(dive.combat);
  const lost = Math.min(amount, dive.durability);
  dive.damageTaken += lost;
  dive.durability -= lost;
}
/** 便携修复器恢复耐久；返回实际回复量。 */
export function repair(dive: Dive, amount: number): number {
  if (dive.phase !== 'playing') return 0;
  const before = dive.durability;
  dive.durability = Math.min(dive.maxDurability, dive.durability + amount);
  return dive.durability - before;
}

export function stepDiveAfterFailure(dive: Dive, position: Point, dt: number): void {
  if ('arena' in dive.combat) stepArenaDisengaged(dive.combat as ArenaSandbox, dt);
  else stepCombat(dive.combat, dt, position, false);
}

/** 一次固定步只消费一次按键边沿；开箱物品进入场景，必须再按 F（单拿）或 G（全拿）才拾取。 */
export function stepDive(dive: Dive, dt: number, position: Point, target: Target | null, _held: boolean, pressed: boolean,
  input: DiveInput = {}): void {
  if (dive.phase !== 'playing') return;
  if (position[1] < TUNING.surfaceY) dive.enteredWater = true;
  if (dive.enteredWater) {
    dive.oxygen = Math.max(0, dive.oxygen - dt);
    dive.explorationSeconds += dt;
    if (dive.nightVisionActive && dive.nightVisionSeconds > 0) {
      dive.nightVisionSeconds = Math.max(0, dive.nightVisionSeconds - dt);
      const gogglesKey = dive.loadout?.find(isGogglesSlot);
      if (gogglesKey) dive.slotInstances![gogglesKey].seconds = dive.nightVisionSeconds;
      if (dive.nightVisionSeconds === 0) dive.nightVisionActive = false;
    } else {
      dive.lightSeconds = Math.max(0, dive.lightSeconds - dt);
    }
  }
  if (dive.noticeLeft > 0 && (dive.noticeLeft -= dt) <= 0) { dive.noticeLeft = 0; dive.notice = null; }
  const combat = dive.combat;
  if (combat.stun > 0) {
    pressed = false;
    input = { yaw: input.yaw, pitch: input.pitch };
  }
  const atHatch = target?.type === 'boat' && extractionDistance(position, dive.extractionPoint) < TUNING.interactDistance;
  if (pressed && atHatch && dive.tutorialGates?.allowExtract !== false && dive.oxygen > 0 && dive.durability > 0) {
    dive.phase = 'success';
    dive.target = null;
    dive.redDoorPrompt = null;
    clearLegacyAggroOnExtract(combat);
    if ('arena' in combat) clearAggroOnExtract(combat as ArenaSandbox);
    return;
  }
  const dash = !!input.dash && !input.bagOpen && combat.surgeCooldown !== null;
  if (input.bagOpen || input.wheel || dash) cancelInspect(combat);
  if (input.toolSlot !== undefined) {
    if (dive.loadout) {
      const slotKey = dive.loadout[input.toolSlot] ?? null;
      if (!packRounds(slotKey)) {
        cancelInspect(combat);
        if (dive.activeSlot !== input.toolSlot) {
          saveCombatToSlotInstance(dive, dive.activeSlot);
          dive.activeSlot = input.toolSlot;
          const nextTool = activeDiveTool(dive);
          combat.kits = slotKey === null ? 0 : dive.slotInstances?.[slotKey]?.uses ?? 0;
          combat.mines = mineCount(slotKey);
          if (nextTool === 'harpoon' || nextTool === 'shotgun' || nextTool === 'saw') {
            loadWeaponInstanceToCombat(combat, nextTool, slotKey, dive.slotInstances, dive.loadedToolKeys);
          }
          equipWeapon(combat, nextTool, slotKey !== null);
        }
      }
    } else if (COMBAT.tools[input.toolSlot]) {
      cancelInspect(combat);
      equipWeapon(combat, COMBAT.tools[input.toolSlot]);
    }
  }
  if (input.tool && !dive.loadout) {
    cancelInspect(combat);
    equipWeapon(combat, input.tool);
  }
  const equipped = activeDiveTool(dive);
  const activeKey = dive.loadout ? dive.loadout[dive.activeSlot] : null;
  const holdingGoggles = isGogglesSlot(activeKey);
  if (holdingGoggles && input.attack && !input.bagOpen && dive.tutorialGates?.allowNv !== false) {
    toggleDiveNightVision(dive);
  }
  const serial = combat.serial, kits = combat.kits, mines = combat.mines, health = dive.durability;
  combat.position = position;
  combat.hp = dive.durability; combat.maxHp = dive.maxDurability;
  combat.stamina = dive.stamina; combat.staminaIdle = dive.staminaIdle; combat.exhausted = dive.exhausted;
  const dashWasActive = combat.rush?.kind === 'dash';
  const combatInput = {
    yaw: input.yaw ?? 0, pitch: input.pitch ?? 0, forward: 0, right: 0, up: 0, sprint: false,
    held: !!equipped && !!input.attackHeld, pressed: !holdingGoggles && !!input.attack,
    released: !!equipped && !!input.attackReleased, reload: !!input.reload,
    reset: false, hurt: false, dash, inspect: !!input.inspect,
  };
  const swim = {
    moving: !!input.moving, sprinting: !!input.sprinting && !dashWasActive && combat.rush === null,
    durationMultiplier: dive.potentialModifiers.staminaDurationMultiplier,
    recoveryMultiplier: dive.potentialModifiers.staminaRecoveryMultiplier,
  };
  if ('arena' in combat) stepMonsterArena(combat as ArenaSandbox, combatInput, dt, swim);
  else stepCombatSandbox(combat, combatInput, dt, swim);
  dive.stamina = combat.stamina; dive.staminaIdle = combat.staminaIdle; dive.exhausted = combat.exhausted;
  dive.durability = combat.hp;
  dive.damageTaken += Math.max(0, health - combat.hp);
  if (activeKey && dive.loadout && combat.kits < kits) {
    if (activeKey.startsWith('inst:')) {
      if (combat.kits === 0) {
        dive.loadout[dive.activeSlot] = null;
        delete dive.slotInstances![activeKey];
      } else dive.slotInstances![activeKey].uses = combat.kits;
    } else {
      const nextKey = chargeKey(REPAIR_KIT_KEY, combat.kits, ARSENAL.repair.capacity);
      dive.loadout[dive.activeSlot] = nextKey;
      if (nextKey !== null) dive.slotInstances![nextKey] = { id: 'repair', uses: combat.kits };
    }
  }
  if (dive.loadout && combat.mines < mines) {
    dive.loadout[dive.activeSlot] = chargeKey(MINE_KEY, combat.mines, ARSENAL.mine.capacity);
  }
  saveCombatToSlotInstance(dive, dive.activeSlot);
  if (dive.loadout && dive.loadout[dive.activeSlot] === null) equipWeapon(combat, undefined);
  for (const event of combat.events) if (event.id > serial) {
    if (event.kind === 'hit') combat.hits++;
    if (event.kind === 'shotgun' || event.kind === 'harpoon') combat.shotCount++;
    if (event.kind === 'swing' || event.kind === 'stab' || event.kind === 'thrust') combat.swing++;
  }
  if (dive.ship) syncShipCombat(dive.ship, dt, position);
  const bite = dive.ship ? 0 : stepCombat(combat, dt, combat.position);
  if (bite > 0 && !dashWasActive && combat.rush?.kind !== 'dash') {
    damage(dive, bite);
    combat.hurtAt = combat.time;
    combat.repairing = false;
    combat.repairTime = 0;
  }
  if (dive.durability <= 0 || dive.oxygen === 0) {
    rescue(dive, dive.durability <= 0 ? 'breach' : 'oxygen');
    stepDiveAfterFailure(dive, position, 0);
    return;
  }
  // 本步怪物攻击也可能刚刚造成眩晕。
  if (combat.stun > 0) {
    pressed = false;
    input = {};
  }
  const previousTarget = dive.target;
  dive.target = target;
  if (pressed || input.takeAll) dive.full = false;
  let nearby = syncSelectedPickup(dive, position, input.pickupStep);
  if (pressed && atHatch) return;
  const openingContainer = target?.type === 'container'
    ? dive.containers.find(c => c.id === target.id && !c.opening.done)
    : undefined;
  const redDoor = target?.type === 'red-door'
    ? dive.redDoors.find(door => door.id === target.id && door.locked && distance(position, door.pos) <= TUNING.containerDistance)
    : undefined;
  const crowbar = redDoor || openingContainer?.kind === 'safe' ? availableCrowbar(dive) : undefined;
  if (!redDoor || crowbar || previousTarget?.id !== redDoor.id) dive.redDoorPrompt = null;
  if (redDoor && !crowbar && pressed) dive.redDoorPrompt = RED_DOOR_CROWBAR_PROMPT;
  for (const door of dive.redDoors) {
    stepOpening(door.opening, dt, pressed && door === redDoor && !!crowbar, CONTAINERS.ruby.seconds);
    if (door === redDoor && crowbar && door.opening.done) {
      crowbar();
      door.locked = false;
      if (dive.ship) for (const passage of dive.ship.graph.doors) {
        if (passage.rooms.includes(door.id)) passage.locked = false;
      }
    }
  }
  if (pressed && !openingContainer && !redDoor && !isTryingFlyingLoot(dive, position, input)) {
    const selectedIndex = dive.selectedPickupUid ? nearby.findIndex(item => item.uid === dive.selectedPickupUid) : -1;
    if (selectedIndex >= 0 && take(dive, nearby[selectedIndex])) {
      dive.pickupLocked = false;
      nearby = syncSelectedPickup(dive, position);
    }
  }
  if (input.takeAll) {
    // 先拿最值钱的；被换下的物品是新加入场景的，不在这次的候选里。
    const near = nearbyGroundItems(dive, position).sort((a, b) => faceValue(b) - faceValue(a));
    for (const item of near) take(dive, item);
    syncSelectedPickup(dive, position);
  }
  for (const flight of dive.flyingLoot) flight.elapsed += dt;
  for (const c of dive.containers) {
    const lastLid = c.lid;
    const tapped = pressed && openingContainer === c && (c.kind !== 'safe' || !!crowbar);
    const wasOpen = c.opening.done;
    stepOpening(c.opening, dt, tapped, CONTAINERS[c.kind].seconds);
    if (!wasOpen && c.opening.done && c.kind === 'safe' && crowbar) crowbar();
    if (c.opening.done) c.lid = Math.min(1, c.lid + dt / TUNING.lidSeconds);
    if (lastLid < TUNING.lootLaunchLid && c.lid >= TUNING.lootLaunchLid) {
      launchLoot(dive, c, dt - (TUNING.lootLaunchLid - lastLid) * TUNING.lidSeconds);
    }
  }
  const landed = dive.flyingLoot.filter(flight => flight.elapsed >= TUNING.lootFlightSeconds);
  if (landed.length) {
    dive.flyingLoot = dive.flyingLoot.filter(flight => flight.elapsed < TUNING.lootFlightSeconds);
    dive.ground.push(...landed.map(flight => flight.item));
    syncSelectedPickup(dive, position);
  }
}

export function targetItem(dive: Dive) {
  return dive.target?.type === 'item' ? dive.ground.find(i => i.uid === dive.target!.id) : undefined;
}
export function targetContainer(dive: Dive) {
  return dive.target?.type === 'container' ? dive.containers.find(c => c.id === dive.target!.id) : undefined;
}
/** 场内尚未打捞的表面总价值（含未开启容器里的东西）；用于检查铁律 1。 */
export const sceneValue = (dive: Dive): number =>
  dive.ground.filter(i => !i.taken).reduce((sum, i) => sum + faceValue(i), 0)
  + dive.flyingLoot.reduce((sum, flight) => sum + faceValue(flight.item), 0)
  + dive.containers.filter(c => c.lid < TUNING.lootLaunchLid)
    .reduce((sum, c) => sum + c.contents.reduce((s, l) => s + faceValue(l), 0), 0);
