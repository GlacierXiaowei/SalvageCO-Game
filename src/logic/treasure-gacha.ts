import type { TOOL_ICONS, UI_ICONS } from '../../assets/ui/registry.ts';
import type { DiverProfile } from './diver-profile.ts';
import type { Company } from './economy.ts';
import type { GameMode } from './game-mode.ts';
import { createRng, type Rng } from './loot.ts';

export type TreasureRarity = 'white' | 'blue' | 'purple' | 'gold' | 'red';
export type TreasureRewardKind = 'cash' | 'ticket' | 'skin';
export type TreasureSkinCategory = 'weapon' | 'tool' | 'monster';
export type TreasureDrawCount = 1 | 10;
type SkinRarity = Exclude<TreasureRarity, 'white'>;
type SkinIconKey = keyof typeof TOOL_ICONS | keyof typeof UI_ICONS;

export interface TreasureSkinEntry {
  readonly id: string;
  readonly name: string;
  readonly rarity: SkinRarity;
  readonly category: TreasureSkinCategory;
  readonly iconKey: SkinIconKey;
}

export interface TreasureState {
  pityBlueSkin: number;
  pityPurpleSkin: number;
  pityGold: number;
  pityTicket: number;
  ownedSkins: string[];
  totalDraws: number;
  drawSeed: number;
}

export interface TreasureRewardResult {
  readonly rarity: TreasureRarity;
  readonly kind: TreasureRewardKind;
  readonly name: string;
  readonly amount: number;
  readonly skinId?: string;
  readonly skinCategory?: TreasureSkinCategory;
  readonly iconKey?: SkinIconKey;
  readonly convertedFromDuplicate: boolean;
  readonly triggeredPity: 'gold60' | 'purple30' | 'blue10' | 'ticket15' | null;
}

export interface TreasureBatch {
  readonly batchId: number;
  readonly count: TreasureDrawCount;
  readonly rewards: readonly TreasureRewardResult[];
}

export const FIRST_TEN_DRAW_THRESHOLD = 500_000;

export const TREASURE_DRAW_OPTIONS = {
  1: { threshold: 300_000, cost: 50_000, failure: 'threshold-single' },
  10: { threshold: 800_000, cost: 500_000, failure: 'threshold-ten' },
} as const;

export function treasureDrawThreshold(totalDraws: number, count: TreasureDrawCount): number {
  return count === 10 && totalDraws === 0 ? FIRST_TEN_DRAW_THRESHOLD : TREASURE_DRAW_OPTIONS[count].threshold;
}

export function treasureDrawAvailability(money: number, totalDraws: number, count: TreasureDrawCount) {
  const threshold = treasureDrawThreshold(totalDraws, count);
  return { threshold, canDraw: money >= threshold };
}

export type TreasureDrawResult = { ok: true; batch: TreasureBatch }
  | { ok: false; code: typeof TREASURE_DRAW_OPTIONS[TreasureDrawCount]['failure'] };

export const TREASURE_PITY_CAPS = { pityBlueSkin: 10, pityPurpleSkin: 30, pityGold: 60, pityTicket: 15 } as const;

export const TREASURE_SKINS: readonly TreasureSkinEntry[] = [
  { id: 'blue-weapon', name: '荧海撬棍皮肤', rarity: 'blue', category: 'weapon', iconKey: 'crowbar' },
  { id: 'blue-tool', name: '深海潜水头盔皮肤', rarity: 'blue', category: 'tool', iconKey: 'skinHelmetCyan' },
  { id: 'blue-monster', name: '蓝潮深海鳗皮肤', rarity: 'blue', category: 'monster', iconKey: 'monsterAbyssEel' },
  { id: 'purple-weapon', name: '深红鱼叉枪皮肤', rarity: 'purple', category: 'weapon', iconKey: 'harpoon' },
  { id: 'purple-tool', name: '暮光推进工具皮肤', rarity: 'purple', category: 'tool', iconKey: 'spareTool' },
  { id: 'purple-monster', name: '暮光鮟鱇皮肤', rarity: 'purple', category: 'monster', iconKey: 'monsterAngler' },
  { id: 'gold-weapon', name: '黄金电矛皮肤', rarity: 'gold', category: 'weapon', iconKey: 'shockSpear' },
  { id: 'gold-tool', name: '鎏金声呐皮肤', rarity: 'gold', category: 'tool', iconKey: 'sonarBeacon' },
  { id: 'gold-monster', name: '金鳞深海鳗皮肤', rarity: 'gold', category: 'monster', iconKey: 'monsterAbyssEel' },
  { id: 'red-weapon', name: '深渊赤锋皮肤', rarity: 'red', category: 'weapon', iconKey: 'divingKnife' },
  { id: 'red-tool', name: '深渊红潜水服皮肤', rarity: 'red', category: 'tool', iconKey: 'divingSuit' },
  { id: 'red-monster', name: '深渊红怪兽皮肤', rarity: 'red', category: 'monster', iconKey: 'monsterAngler' },
];

export const TREASURE_CASH = {
  white: [500, 2_000, 3_000, 5_000],
  blue: 30_000,
  purple: 200_000,
  gold: 1_200_000,
  red: 80_000_000,
} as const;

export const TREASURE_TICKET_AMOUNT = 1;
const FIRST_TEN_CASH = { normal: 150_000, fast: 500_000 } as const;

export function createTreasureState(): TreasureState {
  return { pityBlueSkin: 0, pityPurpleSkin: 0, pityGold: 0, pityTicket: 0, ownedSkins: [], totalDraws: 0, drawSeed: 0 };
}

type Selection =
  | { kind: 'cash'; rarity: TreasureRarity; amount: number }
  | { kind: 'ticket'; rarity: 'blue' };

const TICKET = { kind: 'ticket', rarity: 'blue' } as const;
const cashSelection = (rarity: SkinRarity): Selection => ({ kind: 'cash', rarity, amount: TREASURE_CASH[rarity] });

const NATURAL_POOL: readonly { below: number; selection: Selection }[] = [
  { below: 280, selection: { kind: 'cash', rarity: 'white', amount: TREASURE_CASH.white[0] } },
  { below: 480, selection: { kind: 'cash', rarity: 'white', amount: TREASURE_CASH.white[1] } },
  { below: 600, selection: { kind: 'cash', rarity: 'white', amount: TREASURE_CASH.white[2] } },
  { below: 680, selection: { kind: 'cash', rarity: 'white', amount: TREASURE_CASH.white[3] } },
  { below: 780, selection: TICKET },
  { below: 920, selection: cashSelection('blue') },
  { below: 980, selection: cashSelection('purple') },
  { below: 996, selection: cashSelection('gold') },
  { below: 1000, selection: cashSelection('red') },
];

const roll = (rng: Rng): number => Math.floor(rng() * 1000);

function selectReward(state: TreasureState, rng: Rng): {
  selection: Selection;
  triggeredPity: TreasureRewardResult['triggeredPity'];
} {
  if (state.pityGold === TREASURE_PITY_CAPS.pityGold) {
    return { selection: cashSelection('gold'), triggeredPity: 'gold60' };
  }
  if (state.pityPurpleSkin === TREASURE_PITY_CAPS.pityPurpleSkin) {
    const value = roll(rng);
    const rarity: SkinRarity = value < 750 ? 'purple' : value < 950 ? 'gold' : 'red';
    return { selection: cashSelection(rarity), triggeredPity: 'purple30' };
  }
  if (state.pityBlueSkin === TREASURE_PITY_CAPS.pityBlueSkin) {
    const value = roll(rng);
    const rarity: SkinRarity = value < 640 ? 'blue' : value < 910 ? 'purple' : value < 980 ? 'gold' : 'red';
    return { selection: cashSelection(rarity), triggeredPity: 'blue10' };
  }
  if (state.pityTicket === TREASURE_PITY_CAPS.pityTicket) return { selection: TICKET, triggeredPity: 'ticket15' };
  const value = roll(rng);
  return { selection: NATURAL_POOL.find(entry => value < entry.below)!.selection, triggeredPity: null };
}

const ticketReward = (triggeredPity: TreasureRewardResult['triggeredPity'] = null): TreasureRewardResult => ({
  kind: 'ticket', rarity: 'blue', name: '合同刷新券', amount: TREASURE_TICKET_AMOUNT, convertedFromDuplicate: false, triggeredPity,
});

const cashReward = (
  rarity: TreasureRarity,
  amount: number,
  triggeredPity: TreasureRewardResult['triggeredPity'] = null,
): TreasureRewardResult => ({
  kind: 'cash', rarity, name: '信用点', amount, convertedFromDuplicate: false, triggeredPity,
});

function settleReward(company: Company, rng: Rng): TreasureRewardResult {
  const state = company.treasure;
  state.pityPurpleSkin = Math.min(TREASURE_PITY_CAPS.pityPurpleSkin, state.pityPurpleSkin + 1);
  state.pityBlueSkin = Math.min(TREASURE_PITY_CAPS.pityBlueSkin, state.pityBlueSkin + 1);
  state.pityGold = Math.min(TREASURE_PITY_CAPS.pityGold, state.pityGold + 1);
  state.pityTicket = Math.min(TREASURE_PITY_CAPS.pityTicket, state.pityTicket + 1);
  const { selection, triggeredPity } = selectReward(state, rng);

  if (selection.rarity !== 'white') state.pityBlueSkin = 0;
  if (isPurpleOrBetter(selection.rarity)) state.pityPurpleSkin = 0;
  if (selection.rarity === 'gold' || selection.rarity === 'red') state.pityGold = 0;
  if (selection.kind === 'ticket') {
    state.pityTicket = 0;
    company.refreshTickets += TREASURE_TICKET_AMOUNT;
    return ticketReward(triggeredPity);
  }
  company.money += selection.amount;
  return cashReward(selection.rarity, selection.amount, triggeredPity);
}

const isPurpleOrBetter = (rarity: TreasureRarity): boolean =>
  rarity === 'purple' || rarity === 'gold' || rarity === 'red';

function ensureNormalFirstTenPurple(company: Company, rewards: TreasureRewardResult[]): void {
  if (rewards.some(reward => isPurpleOrBetter(reward.rarity))) return;
  let slot = -1;
  for (let i = rewards.length - 1; i >= 0; i -= 1) {
    if (rewards[i].kind === 'cash') {
      slot = i;
      break;
    }
  }
  if (slot < 0) slot = rewards.length - 1;
  const replaced = rewards[slot];
  if (replaced.kind === 'cash') company.money -= replaced.amount;
  else if (replaced.kind === 'ticket') company.refreshTickets -= replaced.amount;
  company.money += FIRST_TEN_CASH.normal;
  rewards[slot] = cashReward('purple', FIRST_TEN_CASH.normal, replaced.triggeredPity);
  const trailing = rewards.length - 1 - slot;
  company.treasure.pityBlueSkin = Math.min(company.treasure.pityBlueSkin, trailing);
  company.treasure.pityPurpleSkin = Math.min(company.treasure.pityPurpleSkin, trailing);
}

export function drawTreasure(
  company: Company & { profile: DiverProfile },
  count: TreasureDrawCount,
  mode: GameMode = 'normal',
): TreasureDrawResult {
  const { cost, failure } = TREASURE_DRAW_OPTIONS[count];
  const state = company.treasure;
  if (!treasureDrawAvailability(company.money, state.totalDraws, count).canDraw) return { ok: false, code: failure };

  company.money -= cost;
  company.profile.stats.treasureSpent += cost;
  const isFirstTen = count === 10 && state.totalDraws === 0;
  const rewards: TreasureRewardResult[] = [];
  const naturalCount = isFirstTen && mode === 'fast' ? 6 : count;

  for (let index = 0; index < naturalCount; index += 1) {
    rewards.push(settleReward(company, createRng(state.drawSeed)));
    state.drawSeed = (state.drawSeed + 1) >>> 0;
    state.totalDraws += 1;
  }

  if (isFirstTen && mode === 'fast') {
    for (let i = 0; i < 3; i += 1) {
      company.refreshTickets += 1;
      rewards.push(ticketReward());
    }
    company.money += FIRST_TEN_CASH.fast;
    rewards.push(cashReward('gold', FIRST_TEN_CASH.fast));
    state.totalDraws += 4;
  } else if (isFirstTen) {
    ensureNormalFirstTenPurple(company, rewards);
  }

  return { ok: true, batch: { batchId: state.totalDraws, count, rewards } };
}
