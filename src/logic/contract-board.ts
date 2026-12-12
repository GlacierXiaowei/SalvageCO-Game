import { CONTRACT_ORDER, TUNING, type ContractId, type ItemId, type Quality } from '../data/config.ts';
import { ZH } from '../data/zh.ts';
import { createRng, itemsOf, rollKind, trueValue, type Rng } from './loot.ts';
import { TUTORIAL_CHEST } from '../data/tutorial-ship.ts';

export interface ContractOffer {
  id: string;
  tier: ContractId;
  fee: number;
  estMin: number;
  /** SSS is advertised as a lower bound, without a maximum. */
  estMax: number | null;
  layers: readonly string[];
  title: string;
  location: string;
  client: string;
  briefing: string;
  risk: string;
  outputs: readonly ItemId[];
}

const shallow = ['L0', 'L+1', 'L+2'];
const full = ['L0', 'B1', 'B2', 'L+1', 'L+2'];
type Listing = Omit<ContractOffer, 'id' | 'tier' | 'outputs'> & { outputs: readonly Quality[] };

const redOutputs = ['red', 'red', 'gold', 'gold', 'purple', 'purple'] as const;

// GDD economy §4.8.2. Contract licenses are governed by diver-profile.ts.
const listings: Record<ContractId, Listing> = {
  C: { fee: 0, estMin: 12000, estMax: 38000, layers: shallow,
    title: '近海边角残骸清理', location: '七号浅海区 -40m', client: '海域管理集团外包部',
    briefing: '“零门槛兜底单，浅水零怪无压力，捡回破铜烂铁也算赚。”', risk: '极少怪或零怪',
    outputs: ['blue', 'blue', 'blue', 'white', 'white', 'white'] },
  B: { fee: 5000, estMin: 32000, estMax: 90000, layers: shallow,
    title: '沉没补给舰二号舱', location: '灰岩海峡 -75m', client: '远洋保险清算所',
    briefing: '“标准理赔勘查单，舱门锈死了点，记得带好撬棍下水。”', risk: '基础怪群',
    outputs: ['purple', 'purple', 'blue', 'blue', 'white', 'white'] },
  A: { fee: 20000, estMin: 80000, estMax: 180000, layers: full,
    title: '锈锚商船货舱测绘', location: '珊瑚浅礁 -95m', client: '北湾联合航运',
    briefing: '“老牌货轮意外搁浅，船长只叮嘱别碰他的私藏酒窖。”', risk: '撬锁密室',
    outputs: ['gold', 'gold', 'purple', 'purple', 'blue', 'blue'] },
  S: { fee: 50000, estMin: 200000, estMax: 400000, layers: full,
    title: '深渊七号货轮打捞', location: '黑礁海沟 -180m', client: '海神重工打捞分部',
    briefing: '“B国最伟大的打捞公司，高价值海域，极低风险作业（大概）。”', risk: '怪群密度显著拉高',
    outputs: redOutputs },
  SS: { fee: 120000, estMin: 400000, estMax: 850000, layers: full,
    title: ZH.contractName('SS'), location: '黑礁海沟', client: '海神重工打捞分部',
    briefing: ZH.briefs.SS, risk: '高压怪潮',
    outputs: redOutputs },
  SSS: { fee: 300000, estMin: 1200000, estMax: null, layers: full,
    title: ZH.contractName('SSS'), location: '黑礁海沟', client: '海神重工打捞分部',
    briefing: ZH.briefs.SSS, risk: '极限怪潮',
    outputs: redOutputs },
};

function sampleOutputIcons(qualities: readonly Quality[], rng: Rng): ItemId[] {
  const remaining = new Map<Quality, ItemId[]>();
  return qualities.flatMap(quality => {
    let pool = remaining.get(quality);
    if (!pool) {
      pool = itemsOf(quality);
      remaining.set(quality, pool);
    }
    return pool.splice(Math.floor(rng() * pool.length), 1);
  });
}

export function generateTutorialBoard(): ContractOffer[] {
  const loot = rollKind(TUTORIAL_CHEST.kind, createRng(TUNING.seed));
  const value = loot.reduce((sum, item) => sum + trueValue(item), 0);
  return Array.from({ length: 3 }, (_, i) => ({
    ...listings.C, id: `tutorial:${i}`, tier: 'C', title: '新手关卡',
    estMin: value, estMax: value, outputs: loot.map(item => item.id),
  }));
}

// 【待定】试玩参数。A 至 SSS 的每档顺延判定暂用同一个命中率。
const paidTierHitChance = 0.5;
const slotCount = [3, 5, 6, 7, 8, 9] as const;

export function generateContractBoard(seed: number, highest: ContractId): ContractOffer[] {
  const rng = createRng(seed);
  // 图标抽样与合同等级、费用和收益随机数独立。
  const iconRng = createRng(seed ^ 0x9e3779b9);
  const rank = CONTRACT_ORDER.indexOf(highest);
  const paid = CONTRACT_ORDER.slice(1, rank + 1).reverse();
  const tiers: ContractId[] = paid.slice(0, 2);
  const freeCount = rank === 0 ? 3 : 2;
  while (tiers.length < slotCount[rank] - freeCount) {
    tiers.push(paid.slice(0, -1).find(() => rng() < paidTierHitChance) ?? 'B');
  }
  tiers.sort((a, b) => CONTRACT_ORDER.indexOf(b) - CONTRACT_ORDER.indexOf(a));
  for (let i = 0; i < freeCount; i++) tiers.push('C');
  return tiers.map((tier, index) => {
    const { fee, estMin, estMax, outputs, ...copy } = listings[tier];
    const roundedFee = fee === 0 ? 0 : Math.round(fee * (0.9 + rng() * 0.3) / 100) * 100;
    const estimateScale = 0.7 + rng() * 0.6;
    return { id: `${seed}:${index}`, tier, ...copy, fee: roundedFee, outputs: sampleOutputIcons(outputs, iconRng),
      estMin: Math.round(estMin * estimateScale), estMax: estMax === null ? null : Math.round(estMax * estimateScale) };
  });
}
