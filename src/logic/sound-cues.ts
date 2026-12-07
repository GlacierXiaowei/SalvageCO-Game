import { RULES } from '../data/config.ts';
import { AMBIENCE, FOOTSTEP, type SoundId } from '../data/sounds.ts';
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

/** 从 a 到 b 这一帧该响哪些声音。同一种声音一帧最多一次。 */
export function soundCues(a: SoundSnapshot, b: SoundSnapshot): SoundId[] {
  const cues: SoundId[] = [];
  if (a.screen !== b.screen) {
    // 下水没有单独的声音：水下底噪会淡入。结算分撤离成功和紧急救援两种。
    if (b.screen === 'result') cues.push(b.phase === 'success' ? 'success' : 'rescue');
    else if (a.screen === 'result') cues.push('ui-close');
    return cues;
  }
  if (b.screen === 'base') {
    if (a.panel !== b.panel) cues.push(b.panel ? 'ui-open' : 'ui-close');
    // 接下合同；或在面板里花了钱（升级、买修复器、还款）。读档改钱时没有面板，不出声。
    if (b.contract !== null && a.contract !== b.contract) cues.push('ui-confirm');
    else if (b.panel && b.money < a.money) cues.push('ui-confirm');
    if (b.alert !== null && a.alert === null) cues.push('ui-deny');
    return cues;
  }
  if (b.screen !== 'dive' || a.seed !== b.seed) return cues;
  if (a.bagOpen !== b.bagOpen) cues.push(b.bagOpen ? 'ui-open' : 'ui-close');
  if (a.tool !== b.tool) cues.push('tool');
  if (b.swing > a.swing) cues.push('swing');
  if (b.shots > a.shots) cues.push('fire');
  if (b.reloading && !a.reloading) cues.push('reload');
  if (b.hits > a.hits) cues.push('hit');
  // 耐久只会被怪物咬掉（GDD §12.3）；修复器是往上加。
  if (b.durability < a.durability) cues.push('bite');
  if (b.kits < a.kits) cues.push('repair');
  if (b.opened > a.opened) cues.push('chest');
  // 满包替换时件数不变，但有一件被换下（dropCount 增加）：算拾取。
  if (b.bag < a.bag) cues.push('drop');
  else if (b.bag > a.bag || b.drops > a.drops) cues.push('pickup');
  if (b.full && !a.full) cues.push('ui-deny');
  // 返航警戒（GDD §五【暂定】）：只在越过那一刻响一次。分级提示在 GDD 里是【待定】，没有做。
  if (a.oxygen > RULES.warningSeconds && b.oxygen <= RULES.warningSeconds) cues.push('warning');
  return cues;
}

/** 大厅里的脚步：按走过的水平距离出声。 */
export interface Stride { travelled: number; next: number }
export const createStride = (): Stride => ({ travelled: 0, next: 0 });
/** moved 为这一帧的水平位移（米）。返回这一帧要响的那一声脚步，没有则 null。 */
export function stepStride(stride: Stride, moved: number): SoundId | null {
  // 位移过大是传送（下水、回平台）：不出声，重新起步。
  if (moved > FOOTSTEP.jump) { stride.travelled = 0; return null; }
  // 站着不动时碰撞解算带来的微小抖动不算走路。
  if (moved < FOOTSTEP.still) return null;
  stride.travelled += moved;
  if (stride.travelled < FOOTSTEP.stride) return null;
  stride.travelled %= FOOTSTEP.stride;
  const id = FOOTSTEP.sounds[stride.next];
  stride.next = (stride.next + 1) % FOOTSTEP.sounds.length;
  return id;
}

/** 水下底噪的淡入淡出：level 在 0–1 之间，on 时升、否则降。 */
export const fadeToward = (level: number, on: boolean, dt: number): number =>
  Math.max(0, Math.min(1, level + (on ? dt : -dt) / AMBIENCE.fade));

/** 音效显示层回报给只读投影的情况，供试玩脚本核对「该响的有没有触发」。它证明不了喇叭里真的有声音。 */
export interface SoundReport {
  /** 引擎的音频插件是否已经就绪。 */
  ready: boolean;
  /** 各种声音累计触发次数。 */
  played: Partial<Record<SoundId, number>>;
  /** 当前还没播完的单次声音数量，和水下底噪的音量（0–1）。 */
  live: number; bed: number;
  /** 引擎回报的音频后端状态：上下文状态、活动音源数、最近一次错误的代码。 */
  context: string; active: number | null; error: string | null;
}
