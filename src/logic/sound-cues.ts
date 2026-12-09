import { RULES } from '../data/config.ts';
import type { Session } from './session.ts';

/**
 * 音效只看这些量前后两次的变化。它们都是规则层和玩家插件已有的状态：
 * 音效不新增规则，也不反过来影响规则。
 */
export interface SoundSnapshot {
  screen: Session['screen']; panel: Session['panel']; contract: Session['contract']; money: number;
  alert: string | null; bagOpen: boolean;
  seed: number; phase: Session['dive']['phase'];
  oxygen: number; durability: number; full: boolean; bag: number; drops: number; opened: number;
  tool: string; swing: number; shots: number; hits: number; reloading: boolean; kits: number;
}

export function soundSnapshot(session: Session, view: { alert: string | null; bagOpen: boolean }): SoundSnapshot {
  const d = session.dive, c = d.combat;
  return {
    screen: session.screen, panel: session.panel, contract: session.contract, money: session.company.money,
    alert: view.alert, bagOpen: view.bagOpen,
    seed: d.seed, phase: d.phase, oxygen: d.oxygen, durability: d.durability, full: d.full,
    bag: d.bag.items.length, drops: d.dropCount, opened: d.containers.reduce((n, k) => n + Number(k.opening.done), 0),
    tool: c.tool, swing: c.swing, shots: c.shotCount, hits: c.hits, reloading: c.reloadLeft > 0, kits: c.kits,
  };
}

export type SoundCue =
  | 'dive-succeeded' | 'dive-rescued' | 'panel-opened' | 'panel-closed' | 'action-confirmed' | 'action-denied'
  | 'tool-changed' | 'melee-swung' | 'shot-fired' | 'reload-started' | 'target-hit' | 'durability-lost'
  | 'repair-kit-spent' | 'container-opened' | 'item-dropped' | 'item-picked-up' | 'return-threshold-crossed';

/** 从 a 到 b 这一帧发生的音效事件；事件与采样分开。 */
export function soundCues(a: SoundSnapshot, b: SoundSnapshot): SoundCue[] {
  const cues: SoundCue[] = [];
  if (a.screen !== b.screen) {
    // 结算分撤离成功和紧急救援两种。
    if (b.screen === 'result') cues.push(b.phase === 'success' ? 'dive-succeeded' : 'dive-rescued');
    else if (a.screen === 'result') cues.push('panel-closed');
    return cues;
  }
  if (b.screen === 'base') {
    if (a.panel !== b.panel) cues.push(b.panel ? 'panel-opened' : 'panel-closed');
    // 接下合同；或在面板里花了钱（升级、买修复器、还款）。读档改钱时没有面板，不出声。
    if (b.contract !== null && a.contract !== b.contract) cues.push('action-confirmed');
    else if (b.panel && b.money < a.money) cues.push('action-confirmed');
    if (b.alert !== null && a.alert === null) cues.push('action-denied');
    return cues;
  }
  if (b.screen !== 'dive' || a.seed !== b.seed) return cues;
  if (a.bagOpen !== b.bagOpen) cues.push(b.bagOpen ? 'panel-opened' : 'panel-closed');
  if (a.tool !== b.tool) cues.push('tool-changed');
  if (b.swing > a.swing) cues.push('melee-swung');
  if (b.shots > a.shots) cues.push('shot-fired');
  if (b.reloading && !a.reloading) cues.push('reload-started');
  if (b.hits > a.hits) cues.push('target-hit');
  // 耐久只会被怪物咬掉（GDD §12.3）；修复器是往上加。
  if (b.durability < a.durability) cues.push('durability-lost');
  if (b.kits < a.kits) cues.push('repair-kit-spent');
  if (b.opened > a.opened) cues.push('container-opened');
  // 满包替换时件数不变，但有一件被换下（dropCount 增加）：算拾取。
  if (b.bag < a.bag) cues.push('item-dropped');
  else if (b.bag > a.bag || b.drops > a.drops) cues.push('item-picked-up');
  if (b.full && !a.full) cues.push('action-denied');
  // 返航警戒（GDD §五【暂定】）：只在越过那一刻响一次。分级提示在 GDD 里是【待定】，没有做。
  if (a.oxygen > RULES.warningSeconds && b.oxygen <= RULES.warningSeconds) cues.push('return-threshold-crossed');
  return cues;
}
