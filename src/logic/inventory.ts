import { ITEMS, RULES } from '../data/config.ts';
import { faceValue, type Loot } from './loot.ts';

export interface Bag { items: Loot[] }
export const createBag = (): Bag => ({ items: [] });
export const bagKg = (bag: Bag): number => bag.items.reduce((s, item) => s + ITEMS[item.id].kg, 0);
/** 潜水中显示的背包价值：古董按表面估价计（GDD §6.2）。 */
export const bagValue = (bag: Bag): number => bag.items.reduce((s, item) => s + faceValue(item), 0);

/** 格满则拒绝，不改变背包。capacity 为格数。 */
export function addItem(bag: Bag, item: Loot, slots: number = RULES.slots): 'ok' | 'full' {
  if (bag.items.length >= slots) return 'full';
  bag.items.push(item);
  return 'ok';
}

/**
 * 背包满时的替换规则（GDD §7.2【暂定】，F 与 G 共用）：
 * 只有新物品价值高于背包里最便宜的那件时才替换；古董按表面估价比较。
 * 返回被换下的物品，由调用方放回场景；不替换时返回 null 且背包不变。
 */
export function swapCheapest(bag: Bag, item: Loot): Loot | null {
  if (!bag.items.length) return null;
  let cheapest = 0;
  for (let i = 1; i < bag.items.length; i++) {
    if (faceValue(bag.items[i]) < faceValue(bag.items[cheapest])) cheapest = i;
  }
  if (faceValue(item) <= faceValue(bag.items[cheapest])) return null;
  const [dropped] = bag.items.splice(cheapest, 1, item);
  return dropped;
}

/** 手动丢弃背包第 index 格（GDD §7.1）；返回被丢下的物品。 */
export function dropAt(bag: Bag, index: number): Loot | null {
  if (!Number.isInteger(index) || index < 0 || index >= bag.items.length) return null;
  return bag.items.splice(index, 1)[0];
}

/** 紧急救援：背包物品全失。 */
export function loseAll(bag: Bag): void { bag.items.length = 0; }
