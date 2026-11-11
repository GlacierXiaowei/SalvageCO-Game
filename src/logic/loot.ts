import { ANTIQUE, CONTAINERS, ITEMS, type Chance, type ContainerKind, type ContainerRule, type ItemId, type Quality } from '../data/config.ts';

export type Rng = () => number;
/** mulberry32：可复现的种子随机。 */
export function createRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 按权重抽取；权重不必合计为 1。 */
export function pick<T>(chances: readonly Chance<T>[], rng: Rng): T {
  const total = chances.reduce((sum, c) => sum + c.probability, 0);
  let r = rng() * total;
  for (const c of chances) { if (r < c.probability) return c.value; r -= c.probability; }
  return chances[chances.length - 1].value; // 浮点误差兜底
}

/**
 * 一件战利品。appraisal 是生成时就确定的隐藏鉴定倍率（GDD §6.2），
 * 只在回船鉴定时揭晓；普通版恒为 1。不要把它放进给界面的状态投影。
 */
export interface Loot { id: ItemId; antique: boolean; appraisal: number }
export const plain = (id: ItemId): Loot => ({ id, antique: false, appraisal: 1 });

export const itemsOf = (quality: Quality): ItemId[] =>
  (Object.keys(ITEMS) as ItemId[]).filter(id => ITEMS[id].quality === quality);

const roundMoney = (value: number): number => Math.round(value / 100) * 100;
/** 拾取时显示的价值：普通版为固定价格，古董版为表面估价。 */
export const faceValue = (loot: Pick<Loot, 'id' | 'antique'>): number =>
  loot.antique ? roundMoney(ITEMS[loot.id].price * ANTIQUE.faceMultiplier) : ITEMS[loot.id].price;
/** 出售价值：古董版为鉴定后的真实价值。 */
export const trueValue = (loot: Loot): number =>
  loot.antique ? roundMoney(ITEMS[loot.id].price * ANTIQUE.faceMultiplier * loot.appraisal) : ITEMS[loot.id].price;

export function rollAppraisal(rng: Rng): number {
  const [lo, hi] = pick(ANTIQUE.appraisal.map(band => ({ value: band.range, probability: band.probability })), rng);
  return lo + rng() * (hi - lo);
}

/**
 * 在指定品质里抽一件：各物品普通版等权重，古董版权重为普通版的 ANTIQUE.weight。
 * mode='none' 只出普通版（保险箱），'only' 只出古董版（红宝石宝箱）。
 */
export function rollLoot(quality: Quality, rng: Rng, mode: ContainerRule['antique'] = 'mixed'): Loot {
  const candidates: Chance<{ id: ItemId; antique: boolean }>[] = [];
  for (const id of itemsOf(quality)) {
    if (mode !== 'only') candidates.push({ value: { id, antique: false }, probability: 1 });
    if (mode !== 'none' && ITEMS[id].antique) {
      candidates.push({ value: { id, antique: true }, probability: mode === 'only' ? 1 : ANTIQUE.weight });
    }
  }
  // 该品质没有古董版时退回普通版，避免空池。
  if (!candidates.length) for (const id of itemsOf(quality)) candidates.push({ value: { id, antique: false }, probability: 1 });
  const chosen = pick(candidates, rng);
  return { ...chosen, appraisal: chosen.antique ? rollAppraisal(rng) : 1 };
}

/** 数量与品质各自独立抽取。allowed 限制可出的品质，其余概率按比例归到允许的品质上。 */
export function rollContainer(rule: ContainerRule, rng: Rng, allowed?: readonly Quality[]): Loot[] {
  const restricted = allowed ? rule.quality.filter(c => allowed.includes(c.value)) : rule.quality;
  const qualities = restricted.length ? restricted : rule.quality;
  const n = pick(rule.count, rng);
  const out: Loot[] = [];
  for (let i = 0; i < n; i++) out.push(rollLoot(pick(qualities, rng), rng, rule.antique));
  return out;
}

export const rollKind = (kind: ContainerKind, rng: Rng, allowed?: readonly Quality[]): Loot[] =>
  rollContainer(CONTAINERS[kind], rng, allowed);
