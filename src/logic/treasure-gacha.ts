import type { TOOL_ICONS, UI_ICONS } from '../../assets/ui/registry.ts';
import type { DiverProfile } from './diver-profile.ts';
import type { Company } from './economy.ts';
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
  readonly triggeredPity: 'purple60' | 'blue10' | 'ticket15' | null;
}

export interface TreasureBatch {
  readonly batchId: number;
  readonly count: TreasureDrawCount;
  readonly rewards: readonly TreasureRewardResult[];
}

export const TREASURE_DRAW_OPTIONS = {
  1: { threshold: 300_000, cost: 50_000, failure: 'threshold-single' },
  10: { threshold: 800_000, cost: 500_000, failure: 'threshold-ten' },
} as const;

export type TreasureDrawResult = { ok: true; batch: TreasureBatch }
  | { ok: false; code: typeof TREASURE_DRAW_OPTIONS[TreasureDrawCount]['failure'] };

export const TREASURE_PITY_CAPS = { pityBlueSkin: 10, pityPurpleSkin: 60, pityTicket: 15 } as const;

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

const DUPLICATE_CASH: Readonly<Record<SkinRarity, number>> = {
  blue: 25_000, purple: 100_000, gold: 300_000, red: 800_000,
};

export function createTreasureState(): TreasureState {
  return { pityBlueSkin: 0, pityPurpleSkin: 0, pityTicket: 0, ownedSkins: [], totalDraws: 0, drawSeed: 0 };
}

type Selection =
  | { kind: 'cash'; rarity: TreasureRarity; amount: number }
  | { kind: 'ticket'; rarity: 'blue' }
  | { kind: 'skin'; rarity: SkinRarity };

const TICKET = { kind: 'ticket', rarity: 'blue' } as const;
const NATURAL_POOL: readonly { below: number; selection: Selection }[] = [
  { below: 280, selection: { kind: 'cash', rarity: 'white', amount: 500 } },
  { below: 480, selection: { kind: 'cash', rarity: 'white', amount: 2_000 } },
  { below: 600, selection: { kind: 'cash', rarity: 'white', amount: 3_000 } },
  { below: 680, selection: { kind: 'cash', rarity: 'white', amount: 5_000 } },
  { below: 780, selection: TICKET },
  { below: 860, selection: { kind: 'skin', rarity: 'blue' } },
  { below: 920, selection: { kind: 'cash', rarity: 'blue', amount: 30_000 } },
  { below: 955, selection: { kind: 'skin', rarity: 'purple' } },
  { below: 980, selection: { kind: 'cash', rarity: 'purple', amount: 150_000 } },
  { below: 989, selection: { kind: 'skin', rarity: 'gold' } },
  { below: 996, selection: { kind: 'cash', rarity: 'gold', amount: 500_000 } },
  { below: 998, selection: { kind: 'skin', rarity: 'red' } },
  { below: 1000, selection: { kind: 'cash', rarity: 'red', amount: 2_000_000 } },
];

const roll = (rng: Rng): number => Math.floor(rng() * 1000);

function selectReward(state: TreasureState, rng: Rng): {
  selection: Selection;
  triggeredPity: TreasureRewardResult['triggeredPity'];
} {
  if (state.pityPurpleSkin === TREASURE_PITY_CAPS.pityPurpleSkin) {
    const value = roll(rng);
    const rarity = value < 750 ? 'purple' : value < 950 ? 'gold' : 'red';
    return { selection: { kind: 'skin', rarity }, triggeredPity: 'purple60' };
  }
  if (state.pityBlueSkin === TREASURE_PITY_CAPS.pityBlueSkin) {
    const value = roll(rng);
    const rarity = value < 640 ? 'blue' : value < 910 ? 'purple' : value < 980 ? 'gold' : 'red';
    return { selection: { kind: 'skin', rarity }, triggeredPity: 'blue10' };
  }
  if (state.pityTicket === TREASURE_PITY_CAPS.pityTicket) return { selection: TICKET, triggeredPity: 'ticket15' };
  const value = roll(rng);
  return { selection: NATURAL_POOL.find(entry => value < entry.below)!.selection, triggeredPity: null };
}

function settleReward(company: Company, rng: Rng): TreasureRewardResult {
  const state = company.treasure;
  state.pityPurpleSkin = Math.min(TREASURE_PITY_CAPS.pityPurpleSkin, state.pityPurpleSkin + 1);
  state.pityBlueSkin = Math.min(TREASURE_PITY_CAPS.pityBlueSkin, state.pityBlueSkin + 1);
  state.pityTicket = Math.min(TREASURE_PITY_CAPS.pityTicket, state.pityTicket + 1);
  const { selection, triggeredPity } = selectReward(state, rng);

  if (selection.kind === 'ticket') {
    state.pityTicket = 0;
    company.refreshTickets += 1;
    return { ...selection, name: '合同刷新券', amount: 1, convertedFromDuplicate: false, triggeredPity };
  }
  if (selection.kind === 'cash') {
    company.money += selection.amount;
    return { ...selection, name: '现金', convertedFromDuplicate: false, triggeredPity };
  }

  const { rarity } = selection;
  state.pityBlueSkin = 0;
  if (rarity !== 'blue') state.pityPurpleSkin = 0;
  const sameRarity = TREASURE_SKINS.filter(skin => skin.rarity === rarity);
  const available = sameRarity.filter(skin => !state.ownedSkins.includes(skin.id));
  const convertedFromDuplicate = available.length === 0;
  const pool = convertedFromDuplicate ? sameRarity : available;
  const { id: skinId, name, category: skinCategory, iconKey } = pool[Math.floor(rng() * pool.length)];

  if (convertedFromDuplicate) {
    const amount = DUPLICATE_CASH[rarity];
    company.money += amount;
    return { kind: 'cash', rarity, name, amount, skinId, skinCategory, iconKey, convertedFromDuplicate, triggeredPity };
  }
  state.ownedSkins.push(skinId);
  state.ownedSkins.sort();
  return { kind: 'skin', rarity, name, amount: 1, skinId, skinCategory, iconKey, convertedFromDuplicate, triggeredPity };
}

export function drawTreasure(company: Company & { profile: DiverProfile }, count: TreasureDrawCount): TreasureDrawResult {
  const { threshold, cost, failure } = TREASURE_DRAW_OPTIONS[count];
  if (company.money < threshold) return { ok: false, code: failure };

  company.money -= cost;
  company.profile.stats.treasureSpent += cost;
  const state = company.treasure;
  const rewards: TreasureRewardResult[] = [];
  for (let index = 0; index < count; index += 1) {
    rewards.push(settleReward(company, createRng(state.drawSeed)));
    state.drawSeed = (state.drawSeed + 1) >>> 0;
    state.totalDraws += 1;
  }
  return { ok: true, batch: { batchId: state.totalDraws, count, rewards } };
}
