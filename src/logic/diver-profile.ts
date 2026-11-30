import { CONTRACT_ORDER, ITEMS, type ContractId } from '../data/config.ts';
import type { Dive } from './dive.ts';
import type { Company, SoldItem } from './economy.ts';

export interface DiverLevel {
  level: number;
  merit: number;
  title: string;
  license: ContractId | null;
  money: number;
  tickets: number;
}

// GDD economy §4.11.
export const DIVER_LEVELS: readonly DiverLevel[] = [
  { level: 1, merit: 0, title: '实习打捞员', license: 'C', money: 0, tickets: 0 },
  { level: 2, merit: 25_000, title: '见习潜水员', license: 'B', money: 10_000, tickets: 2 },
  { level: 3, merit: 80_000, title: '正式打捞员', license: null, money: 15_000, tickets: 3 },
  { level: 4, merit: 180_000, title: '资深潜水员', license: 'A', money: 25_000, tickets: 0 },
  { level: 5, merit: 380_000, title: '精锐潜航员', license: null, money: 40_000, tickets: 5 },
  { level: 6, merit: 700_000, title: '深海先锋', license: 'S', money: 60_000, tickets: 0 },
  { level: 7, merit: 1_300_000, title: '深海猎手', license: null, money: 100_000, tickets: 5 },
  { level: 8, merit: 2_200_000, title: '王牌打捞官', license: 'SS', money: 150_000, tickets: 0 },
  { level: 9, merit: 4_000_000, title: '深渊主宰', license: 'SSS', money: 300_000, tickets: 0 },
  { level: 10, merit: 10_000_000, title: '深海传奇', license: null, money: 500_000, tickets: 10 },
];

export const DIVER_AVATAR_IDS: readonly number[] = [0, 1, 2];
export const DIVER_NICKNAME_MAX = 12;
export const DIVER_SIGNATURE_MAX = 40;

type DiverStats = {
  successfulDives: number;
  rescues: number;
  openedChests: number;
  rareLoot: number;
  defeatedMonsters: number;
  explorationSeconds: number;
  bestSalvage: number;
  deepestMeters: number | null;
};

export type DiverProfile = {
  nickname: string;
  signature: string;
  avatarId: number;
  merit: number;
  claimedLevels: number[];
  stats: DiverStats;
};

export type DiverProfileView = Omit<DiverProfile, 'stats'> & {
  level: number;
  title: string;
  highestLicense: ContractId;
  hasUnclaimedLevelRewards: boolean;
  stats: Omit<DiverStats, 'explorationSeconds'> & { dives: number; averageExplorationSeconds: number };
};

export function createDiverProfile(merit = 0): DiverProfile {
  return { nickname: '潜水员', signature: '', avatarId: 0, merit, claimedLevels: [1],
    stats: { successfulDives: 0, rescues: 0, openedChests: 0, rareLoot: 0, defeatedMonsters: 0, explorationSeconds: 0, bestSalvage: 0, deepestMeters: null } };
}

const reachedLevel = (merit: number) =>
  DIVER_LEVELS.reduce((current, row) => merit >= row.merit ? row : current, DIVER_LEVELS[0]);

const licenseLevels = DIVER_LEVELS.filter(row => row.license !== null);
export const contractMerit = (contract: ContractId): number => licenseLevels[CONTRACT_ORDER.indexOf(contract)].merit;

export function highestLicense(merit: number): ContractId {
  return CONTRACT_ORDER.reduce<ContractId>((highest, contract) => merit >= contractMerit(contract) ? contract : highest, 'C');
}

export function diverProfileView(profile: DiverProfile, dives: number): DiverProfileView {
  const { level, title } = reachedLevel(profile.merit);
  const { explorationSeconds, ...stats } = profile.stats;
  const completedDives = stats.successfulDives + stats.rescues;
  return { ...profile, claimedLevels: [...profile.claimedLevels], level, title, highestLicense: highestLicense(profile.merit),
    hasUnclaimedLevelRewards: DIVER_LEVELS.some(row => row.level > 1 && row.level <= level && !profile.claimedLevels.includes(row.level)),
    stats: { ...stats, dives, averageExplorationSeconds: completedDives ? explorationSeconds / completedDives : 0 } };
}

export function recordDiverSettlement(profile: DiverProfile, dive: Dive, items: readonly SoldItem[], value: number): void {
  profile.merit += value;
  const { stats } = profile;
  if (dive.phase === 'success') stats.successfulDives += 1;
  else stats.rescues += 1;
  stats.openedChests += dive.containers.filter(container => container.opening.done).length;
  stats.rareLoot += items.filter(({ id }) => {
    const { quality } = ITEMS[id];
    return quality === 'purple' || quality === 'gold' || quality === 'red';
  }).length;
  stats.defeatedMonsters += dive.combat.monsters.filter(monster => monster.state === 'dead').length;
  stats.explorationSeconds += dive.explorationSeconds;
  stats.bestSalvage = Math.max(stats.bestSalvage, value);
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
  if (!row || profile.merit < row.merit || profile.claimedLevels.includes(row.level)) return;
  company.money += row.money;
  company.refreshTickets += row.tickets;
  profile.claimedLevels.push(row.level);
  profile.claimedLevels.sort((a, b) => a - b);
}

const whole = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

export function parseDiverProfile(raw: unknown, legacyMerit: number): DiverProfile | null {
  if (raw === undefined) return createDiverProfile(legacyMerit);
  if (!raw || typeof raw !== 'object') return null;
  const { nickname, signature, avatarId, merit, claimedLevels, stats } = raw as Partial<DiverProfile>;
  if (!validNickname(nickname) || !validSignature(signature) || !validAvatar(avatarId) || !whole(merit)) return null;
  if (!Array.isArray(claimedLevels) || !claimedLevels.every(level => DIVER_LEVELS.some(row => row.level === level && row.merit <= merit))) return null;
  if (!stats || typeof stats !== 'object') return null;
  const { successfulDives, rescues, openedChests, rareLoot, defeatedMonsters, explorationSeconds, bestSalvage, deepestMeters = null } = stats;
  if (![successfulDives, rescues, openedChests, rareLoot, defeatedMonsters, bestSalvage].every(whole)
    || typeof explorationSeconds !== 'number' || !Number.isFinite(explorationSeconds) || explorationSeconds < 0
    || (deepestMeters !== null && (typeof deepestMeters !== 'number' || !Number.isFinite(deepestMeters) || deepestMeters <= 0))) return null;
  return { nickname: nickname.trim(), signature: signature.trim(), avatarId, merit,
    claimedLevels: [...new Set([1, ...claimedLevels])].sort((a, b) => a - b),
    stats: { successfulDives, rescues, openedChests, rareLoot, defeatedMonsters, explorationSeconds, bestSalvage, deepestMeters } };
}
