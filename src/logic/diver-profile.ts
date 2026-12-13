import { CONTRACT_ORDER, ITEMS, type ContainerKind, type ContractId, type ItemId, type Quality } from '../data/config.ts';
import type { Dive } from './dive.ts';
import type { Company, SoldItem } from './economy.ts';

export type DiverLevel = {
  level: number;
  /** 本级升级所需功勋（从 0 起算；Lv.1 初始为 0）。 */
  stepMerit: number;
  /** 达到该等级所需的累计打捞总值（由前置各级的 stepMerit 累加）。 */
  merit: number;
  title: string;
  license: ContractId | null;
  money: number;
  tickets: number;
};

// GDD economy §4.11（非累积·逐级清零：stepMerit 为本级所需，merit 为派生的累计总值门槛）。
const LEVEL_SPECS = [
  { level: 1, stepMerit: 0, title: '实习打捞员', license: 'C', money: 0, tickets: 0 },
  { level: 2, stepMerit: 15_000, title: '见习潜水员', license: 'B', money: 100_000, tickets: 2 },
  { level: 3, stepMerit: 45_000, title: '正式打捞员', license: null, money: 200_000, tickets: 3 },
  { level: 4, stepMerit: 90_000, title: '资深潜水员', license: 'A', money: 400_000, tickets: 0 },
  { level: 5, stepMerit: 180_000, title: '精锐潜航员', license: null, money: 800_000, tickets: 5 },
  { level: 6, stepMerit: 320_000, title: '深海先锋', license: 'S', money: 1_500_000, tickets: 0 },
  { level: 7, stepMerit: 600_000, title: '深海猎手', license: null, money: 2_000_000, tickets: 5 },
  { level: 8, stepMerit: 1_000_000, title: '王牌打捞官', license: 'SS', money: 3_000_000, tickets: 0 },
  { level: 9, stepMerit: 1_800_000, title: '深渊主宰', license: 'SSS', money: 4_000_000, tickets: 0 },
  { level: 10, stepMerit: 3_500_000, title: '深海传奇', license: null, money: 8_000_000, tickets: 10 },
] as const;

let cumulativeMerit = 0;
export const DIVER_LEVELS: readonly DiverLevel[] = LEVEL_SPECS.map((spec) => {
  cumulativeMerit += spec.stepMerit;
  return { ...spec, merit: cumulativeMerit };
});

export const DIVER_AVATAR_IDS: readonly number[] = [0, 1, 2];
export const DIVER_NICKNAME_MAX = 12;
export const DIVER_SIGNATURE_MAX = 64;

export type ContainerStatKey = 'crate' | 'locker' | 'copper' | 'gold' | 'platinum' | 'safe' | 'ruby';

export interface DiveHistoryRecord {
  readonly id: string;
  readonly contract: ContractId;
  readonly location: string;
  readonly timestamp: number;
  readonly durationSeconds: number;
  readonly outcome: 'success' | 'rescue';
  readonly net: number;
  readonly defeatedMonsters: readonly { readonly kind: string; readonly count: number }[];
  readonly items: readonly { readonly id: ItemId; readonly value: number; readonly antique: boolean }[];
}

// ForgeaX projection serializes mutable JSON arrays. The history view only reads them.
type StoredDiveHistoryRecord = Omit<DiveHistoryRecord, 'defeatedMonsters' | 'items'> & {
  readonly defeatedMonsters: DiveHistoryRecord['defeatedMonsters'][number][];
  readonly items: DiveHistoryRecord['items'][number][];
};

type BestItem = { id: ItemId; value: number; quality: Quality; weightKg: number };
const HISTORY_LIMIT = 50;
const EMPTY_CONTAINERS = { crate: 0, locker: 0, copper: 0, gold: 0, platinum: 0, safe: 0, ruby: 0 };
const EMPTY_QUALITIES = { white: 0, blue: 0, purple: 0, gold: 0, red: 0 };
const CONTAINER_STAT: Record<ContainerKind | 'vault', ContainerStatKey> = {
  small: 'crate', locker: 'locker', bronze: 'copper', gold: 'gold', vault: 'gold', platinum: 'platinum', safe: 'safe', ruby: 'ruby',
};

type DiverStats = {
  successfulDives: number;
  rescues: number;
  openedChests: number;
  rareLoot: number;
  defeatedMonsters: number;
  explorationSeconds: number;
  bestSalvage: number;
  deepestMeters: number | null;
  treasureSpent: number;
  entryFeeSpent: number;
  equipmentSpent: number;
  antiquesAppraised: number;
  bestAntiqueMultiplier: number;
  longestExplorationSeconds: number;
  containersByKind: Record<ContainerStatKey, number>;
  lootByQuality: Record<Quality, number>;
  bestItem: BestItem | null;
  history: StoredDiveHistoryRecord[];
};

export type DiverProfile = {
  nickname: string;
  signature: string;
  avatarId: number;
  merit: number;
  claimedLevels: number[];
  stats: DiverStats;
};

export type DiverRewardView = DiverLevel & {
  status: 'claimed' | 'claimable' | 'next' | 'locked';
  reached: boolean;
  remaining: number;
};

export type DiverProfileView = Omit<DiverProfile, 'stats'> & {
  rewards: DiverRewardView[];
  level: number;
  title: string;
  highestLicense: ContractId;
  hasUnclaimedLevelRewards: boolean;
  stats: Omit<DiverStats, 'explorationSeconds'> & {
    dives: number; completedDives: number; averageExplorationSeconds: number; extractionRate: number;
  };
};

export function createDiverProfile(merit = 0): DiverProfile {
  return { nickname: '潜水员', signature: '', avatarId: 0, merit, claimedLevels: [1],
    stats: {
      successfulDives: 0, rescues: 0, openedChests: 0, rareLoot: 0, defeatedMonsters: 0, explorationSeconds: 0,
      bestSalvage: 0, deepestMeters: null, treasureSpent: 0, entryFeeSpent: 0, equipmentSpent: 0,
      antiquesAppraised: 0, bestAntiqueMultiplier: 0, longestExplorationSeconds: 0,
      containersByKind: { ...EMPTY_CONTAINERS }, lootByQuality: { ...EMPTY_QUALITIES }, bestItem: null, history: [],
    } };
}

function copyHistoryRecord(row: DiveHistoryRecord): StoredDiveHistoryRecord {
  return { ...row, defeatedMonsters: row.defeatedMonsters.map(monster => ({ ...monster })),
    items: row.items.map(item => ({ ...item })) };
}

export function copyDiverProfile(profile: DiverProfile): DiverProfile {
  const { stats } = profile;
  return { ...profile, claimedLevels: [...profile.claimedLevels], stats: {
    ...stats, containersByKind: { ...stats.containersByKind }, lootByQuality: { ...stats.lootByQuality },
    bestItem: stats.bestItem && { ...stats.bestItem }, history: stats.history.map(copyHistoryRecord),
  } };
}

export interface DiverLevelProgress {
  level: DiverLevel;
  next: DiverLevel | null;
  current: number;
  target: number;
  remaining: number;
  ratio: number;
}

export const levelAtMerit = (merit: number): DiverLevel =>
  DIVER_LEVELS.reduce((current, row) => merit >= row.merit ? row : current, DIVER_LEVELS[0]);

export function diverLevelProgress(merit: number, level = levelAtMerit(merit)): DiverLevelProgress {
  const next = DIVER_LEVELS[level.level] ?? null;
  if (!next) {
    const target = level.stepMerit;
    return { level, next: null, current: target, target, remaining: 0, ratio: 1 };
  }
  const current = Math.max(0, merit - level.merit);
  const target = next.stepMerit;
  const remaining = Math.max(0, next.merit - merit);
  const ratio = target > 0 ? Math.min(1, current / target) : 1;
  return { level, next, current, target, remaining, ratio };
}

const licenseLevels = DIVER_LEVELS.filter(row => row.license !== null);
export const contractMerit = (contract: ContractId): number => licenseLevels[CONTRACT_ORDER.indexOf(contract)].merit;

export function highestLicense(merit: number): ContractId {
  return CONTRACT_ORDER.reduce<ContractId>((highest, contract) => merit >= contractMerit(contract) ? contract : highest, 'C');
}

function rewardView(profile: DiverProfile, row: DiverLevel, level: number): DiverRewardView {
  const remaining = Math.max(0, row.merit - profile.merit);
  const reached = remaining === 0;
  const status = row.level === 1 || profile.claimedLevels.includes(row.level) ? 'claimed'
    : reached ? 'claimable' : row.level === level + 1 ? 'next' : 'locked';
  return { ...row, status, reached, remaining };
}

export function diverProfileView(profile: DiverProfile, dives: number): DiverProfileView {
  const { stats: { explorationSeconds, ...stats }, ...snapshot } = copyDiverProfile(profile);
  const { level, title } = levelAtMerit(snapshot.merit);
  const completedDives = stats.successfulDives + stats.rescues;
  const rewards = DIVER_LEVELS.map(row => rewardView(profile, row, level));
  return { ...snapshot, level, title, rewards, highestLicense: highestLicense(profile.merit),
    hasUnclaimedLevelRewards: rewards.some(row => row.status === 'claimable'),
    stats: { ...stats, dives, completedDives, averageExplorationSeconds: completedDives ? explorationSeconds / completedDives : 0,
      extractionRate: completedDives ? stats.successfulDives / completedDives * 100 : 0 } };
}

export function recordDiverSettlement(
  profile: DiverProfile, dive: Dive, items: readonly SoldItem[], value: number, fee: number, location: string,
): void {
  profile.merit += value;
  const { stats } = profile;
  if (dive.phase === 'success') stats.successfulDives += 1;
  else stats.rescues += 1;
  for (const container of dive.containers) {
    if (!container.opening.done) continue;
    stats.openedChests += 1;
    stats.containersByKind[CONTAINER_STAT[container.kind]] += 1;
  }
  for (const item of items) {
    const { quality, kg, price } = ITEMS[item.id];
    stats.lootByQuality[quality] += 1;
    if (quality === 'purple' || quality === 'gold' || quality === 'red') stats.rareLoot += 1;
    if (item.antique) {
      stats.antiquesAppraised += 1;
      const multiplier = item.value / price;
      stats.bestAntiqueMultiplier = Math.max(stats.bestAntiqueMultiplier, multiplier);
    }
    if (item.value > (stats.bestItem?.value ?? -1)) {
      stats.bestItem = { id: item.id, value: item.value, quality, weightKg: kg };
    }
  }
  const defeated = new Map<string, number>();
  if (dive.ship) {
    for (const kind of dive.ship.killed.values()) defeated.set(kind, (defeated.get(kind) ?? 0) + 1);
  } else {
    const count = dive.combat.monsters.filter(monster => monster.state === 'dead').length;
    if (count) defeated.set('angler', count);
  }
  for (const count of defeated.values()) stats.defeatedMonsters += count;
  stats.explorationSeconds += dive.explorationSeconds;
  stats.longestExplorationSeconds = Math.max(stats.longestExplorationSeconds, dive.explorationSeconds);
  stats.bestSalvage = Math.max(stats.bestSalvage, value);
  const timestamp = Date.now();
  stats.history.unshift({
    id: `${dive.seed}-${timestamp}`, contract: dive.contract, location, timestamp, durationSeconds: dive.explorationSeconds,
    outcome: dive.phase === 'success' ? 'success' : 'rescue', net: value - fee,
    defeatedMonsters: Array.from(defeated, ([kind, count]) => ({ kind, count })),
    items: items.map(({ id, value, antique }) => ({ id, value, antique })),
  });
  if (stats.history.length > HISTORY_LIMIT) stats.history.length = HISTORY_LIMIT;
}

const validNickname = (value: unknown): value is string =>
  typeof value === 'string' && value.trim().length > 0 && value.length <= DIVER_NICKNAME_MAX;
const validSignature = (value: unknown): value is string => typeof value === 'string' && value.length <= DIVER_SIGNATURE_MAX;
const validAvatar = (value: unknown): value is number => typeof value === 'number' && DIVER_AVATAR_IDS.includes(value);

export function updateDiverProfile(profile: DiverProfile, message: Record<string, unknown>): void {
  const keys = (['nickname', 'signature', 'avatarId'] as const).filter(key => Object.hasOwn(message, key));
  if (keys.length !== 1) return;
  const { nickname, signature, avatarId } = message;
  const nextNickname = typeof nickname === 'string' ? nickname.trim() : nickname;
  const nextSignature = typeof signature === 'string' ? signature.trim() : signature;
  if (keys[0] === 'nickname' && validNickname(nextNickname)) profile.nickname = nextNickname;
  if (keys[0] === 'signature' && validSignature(nextSignature)) profile.signature = nextSignature;
  if (keys[0] === 'avatarId' && validAvatar(avatarId)) profile.avatarId = avatarId;
}

export function claimDiverReward(company: Company & { profile: DiverProfile }, level: unknown): void {
  const { profile } = company;
  const row = DIVER_LEVELS.find(candidate => candidate.level === level);
  if (!row || rewardView(profile, row, levelAtMerit(profile.merit).level).status !== 'claimable') return;
  company.money += row.money;
  company.refreshTickets += row.tickets;
  profile.claimedLevels.push(row.level);
  profile.claimedLevels.sort((a, b) => a - b);
}

const whole = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
const nonnegative = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0;
const object = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): value is string => typeof value === 'string' && value.trim().length > 0;
const itemId = (value: unknown): value is ItemId => typeof value === 'string' && Object.hasOwn(ITEMS, value);

function counts<T extends Record<string, number>>(raw: unknown, defaults: T): T | null {
  if (raw === undefined) return { ...defaults };
  const keys = Object.keys(defaults);
  if (!object(raw) || Object.keys(raw).length !== keys.length || !keys.every(key => whole(raw[key]))) return null;
  return Object.fromEntries(keys.map(key => [key, raw[key]])) as T;
}

function isBestItem(raw: unknown): raw is BestItem {
  return object(raw) && itemId(raw.id) && whole(raw.value) && nonnegative(raw.weightKg)
    && typeof raw.quality === 'string' && Object.hasOwn(EMPTY_QUALITIES, raw.quality);
}

function isHistoryRecord(raw: unknown): raw is DiveHistoryRecord {
  return object(raw) && text(raw.id) && CONTRACT_ORDER.some(contract => contract === raw.contract) && text(raw.location)
    && whole(raw.timestamp) && Number.isFinite(new Date(raw.timestamp).getTime()) && nonnegative(raw.durationSeconds)
    && (raw.outcome === 'success' || raw.outcome === 'rescue') && Number.isSafeInteger(raw.net)
    && Array.isArray(raw.defeatedMonsters) && raw.defeatedMonsters.every(row => object(row) && text(row.kind) && whole(row.count) && row.count > 0)
    && Array.isArray(raw.items) && raw.items.every(item =>
      object(item) && itemId(item.id) && whole(item.value) && typeof item.antique === 'boolean');
}

export function parseDiverProfile(raw: unknown, legacyMerit: number): DiverProfile | null {
  if (raw === undefined) return createDiverProfile(legacyMerit);
  if (!raw || typeof raw !== 'object') return null;
  const { nickname, signature, avatarId, merit, claimedLevels, stats } = raw as Partial<DiverProfile>;
  if (!validNickname(nickname) || !validSignature(signature) || !validAvatar(avatarId) || !whole(merit)) return null;
  if (!Array.isArray(claimedLevels) || !claimedLevels.every(level => DIVER_LEVELS.some(row => row.level === level && row.merit <= merit))) return null;
  if (!stats || typeof stats !== 'object') return null;
  const { successfulDives, rescues, openedChests, rareLoot, defeatedMonsters, explorationSeconds, bestSalvage, deepestMeters = null } = stats;
  if (![successfulDives, rescues, openedChests, rareLoot, defeatedMonsters, bestSalvage].every(whole)
    || !nonnegative(explorationSeconds)
    || (deepestMeters !== null && (typeof deepestMeters !== 'number' || !Number.isFinite(deepestMeters) || deepestMeters <= 0))) return null;
  const { treasureSpent = 0, entryFeeSpent = 0, equipmentSpent = 0, antiquesAppraised = 0,
    bestAntiqueMultiplier = 0, longestExplorationSeconds = 0, bestItem = null, history = [] } = stats;
  const containersByKind = counts(stats.containersByKind, EMPTY_CONTAINERS);
  const lootByQuality = counts(stats.lootByQuality, EMPTY_QUALITIES);
  if (![treasureSpent, entryFeeSpent, equipmentSpent, antiquesAppraised].every(whole)
    || !nonnegative(bestAntiqueMultiplier) || !nonnegative(longestExplorationSeconds)
    || !containersByKind || !lootByQuality || (bestItem !== null && !isBestItem(bestItem))
    || !Array.isArray(history) || history.length > HISTORY_LIMIT || !history.every(isHistoryRecord)
    || new Set(history.map(row => row.id)).size !== history.length) return null;
  return { nickname: nickname.trim(), signature: signature.trim(), avatarId, merit,
    claimedLevels: [...new Set([1, ...claimedLevels])].sort((a, b) => a - b),
    stats: { successfulDives, rescues, openedChests, rareLoot, defeatedMonsters, explorationSeconds, bestSalvage, deepestMeters,
      treasureSpent, entryFeeSpent, equipmentSpent, antiquesAppraised, bestAntiqueMultiplier, longestExplorationSeconds,
      containersByKind, lootByQuality, bestItem: bestItem && { ...bestItem }, history: history.map(copyHistoryRecord) } };
}
