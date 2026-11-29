import { CONTRACT_ORDER, type ContractId, type Quality } from '../data/config.ts';
import { ZH } from '../data/zh.ts';
import { createRng } from './loot.ts';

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
  outputs: readonly Quality[];
}

const shallow = ['L0', 'B1'];
const full = [...shallow, 'B2'];
type Listing = Omit<ContractOffer, 'id' | 'tier'> & { merit: number };

// GDD economy §4.8.2 / §4.11. The old direct-launch contract table still serves legacy callers.
const listings: Record<ContractId, Listing> = {
  C: { fee: 0, estMin: 12000, estMax: 38000, merit: 0, layers: shallow,
    title: '近海边角残骸清理', location: '七号浅海区 -40m', client: '深海回收公司外包部',
    briefing: '“零门槛兜底单，浅水零怪无压力，捡回破铜烂铁也算赚。”', risk: '极少怪或零怪',
    outputs: ['blue', 'white', 'white'] },
  B: { fee: 5000, estMin: 32000, estMax: 90000, merit: 25000, layers: shallow,
    title: '沉没补给舰二号舱', location: '灰岩海峡 -75m', client: '远洋保险清算所',
    briefing: '“标准理赔勘查单，舱门锈死了点，记得带好撬棍下水。”', risk: '基础怪群',
    outputs: ['purple', 'purple', 'blue', 'white'] },
  A: { fee: 20000, estMin: 80000, estMax: 180000, merit: 180000, layers: full,
    title: '锈锚商船货舱测绘', location: '珊瑚浅礁 -95m', client: '北湾联合航运',
    briefing: '“老牌货轮意外搁浅，船长只叮嘱别碰他的私藏酒窖。”', risk: '撬锁密室',
    outputs: ['gold', 'gold', 'purple', 'purple', 'blue'] },
  S: { fee: 50000, estMin: 200000, estMax: 400000, merit: 700000, layers: full,
    title: '深渊七号货轮打捞', location: '黑礁海沟 -180m', client: '海神重工打捞分部',
    briefing: '“B国最伟大的打捞公司，高价值海域，极低风险作业（大概）。”', risk: '怪群密度显著拉高',
    outputs: ['red', 'gold', 'gold', 'gold', 'purple', 'purple'] },
  SS: { fee: 120000, estMin: 400000, estMax: 850000, merit: 2200000, layers: full,
    title: ZH.contractName('SS'), location: '黑礁海沟', client: '海神重工打捞分部',
    briefing: ZH.briefs.SS, risk: '高压怪潮',
    outputs: ['red', 'red', 'gold', 'gold', 'purple', 'blue'] },
  SSS: { fee: 300000, estMin: 1200000, estMax: null, merit: 4000000, layers: full,
    title: ZH.contractName('SSS'), location: '黑礁海沟', client: '海神重工打捞分部',
    briefing: ZH.briefs.SSS, risk: '极限怪潮',
    outputs: ['red', 'red', 'red', 'gold', 'gold', 'purple'] },
};

export function highestBoardTier(merit: number): ContractId {
  return CONTRACT_ORDER.reduce<ContractId>((highest, tier) => merit >= listings[tier].merit ? tier : highest, 'C');
}

// 【待定】试玩参数。A 至 SSS 的每档顺延判定暂用同一个命中率。
const paidTierHitChance = 0.5;
const slotCount = [3, 5, 6, 7, 8, 9] as const;

export function generateContractBoard(seed: number, highest: ContractId): ContractOffer[] {
  const rng = createRng(seed);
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
    const { merit: _merit, fee, estMin, estMax, ...copy } = listings[tier];
    const roundedFee = fee === 0 ? 0 : Math.round(fee * (0.9 + rng() * 0.3) / 100) * 100;
    const estimateScale = 0.7 + rng() * 0.6;
    return { id: `${seed}:${index}`, tier, ...copy, fee: roundedFee,
      estMin: Math.round(estMin * estimateScale), estMax: estMax === null ? null : Math.round(estMax * estimateScale) };
  });
}
