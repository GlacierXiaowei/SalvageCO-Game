import { TUTORIAL } from '../data/config.ts';
import type { Panel, Screen } from './session.ts';

// 新手引导（2026-11-10 新增方向）：首次进入时一步一步教，玩家真的做了那件事才进到下一步。
// 这里只观察、不改游戏状态；文案在 src/data/zh.ts 的 ZH.coach。
export const TUTORIAL_STEPS = ['welcome', 'look', 'walk', 'board', 'accept', 'launch',
  'swim', 'sprint', 'open', 'take', 'bag', 'tools', 'return'] as const;
export type TutorialStep = typeof TUTORIAL_STEPS[number];
export interface Tutorial {
  /** 当前步在 TUTORIAL_STEPS 里的下标；等于长度表示已完成。 */
  index: number;
  turned: number; walked: number;
}
/** 每个固定步观察到的事实。turned / moved 是这一步内的增量。 */
export interface TutorialSignals {
  screen: Screen; panel: Panel | null; contract: boolean;
  turned: number; moved: number;
  depth: number; sprinting: boolean; opened: boolean; carrying: boolean; bagOpen: boolean; toolUsed: boolean;
  /** 新 2D 大厅禁用步行后，自动跳过 look / walk / board。 */
  hubWalkDisabled?: boolean;
}
const at = (step: TutorialStep): number => TUTORIAL_STEPS.indexOf(step);

export const createTutorial = (done = false): Tutorial => ({ index: done ? TUTORIAL_STEPS.length : 0, turned: 0, walked: 0 });
export const tutorialStep = (t: Tutorial): TutorialStep | null => TUTORIAL_STEPS[t.index] ?? null;
export const tutorialDone = (t: Tutorial): boolean => t.index >= TUTORIAL_STEPS.length;
export const finishTutorial = (t: Tutorial): void => { t.index = TUTORIAL_STEPS.length; };
/** 开场那段话是鼠标界面，玩家点了「开始工作」才往下走。 */
export function acknowledgeWelcome(t: Tutorial): boolean {
  if (tutorialStep(t) !== 'welcome') return false;
  t.index += 1;
  return true;
}

function complete(step: TutorialStep, t: Tutorial, s: TutorialSignals): boolean {
  switch (step) {
    case 'welcome': return false;
    case 'look': return t.turned >= TUTORIAL.turnRadians;
    case 'walk': return t.walked >= TUTORIAL.walkMeters;
    case 'board': return s.panel === 'board' || s.contract;
    case 'accept': return s.contract;
    case 'launch': return s.screen !== 'base';
    case 'swim': return s.screen === 'dive' && s.depth >= TUTORIAL.swimDepth;
    case 'sprint': return s.sprinting;
    case 'open': return s.opened || s.carrying;
    case 'take': return s.carrying;
    case 'bag': return s.bagOpen;
    case 'tools': return s.toolUsed;
    case 'return': return s.screen === 'result';
  }
}

/** 推进引导；返回这一步是否有进展。玩家跳着做也不会卡住：已经做到后面的事，前面的步骤直接略过。 */
export function stepTutorial(t: Tutorial, s: TutorialSignals): boolean {
  if (tutorialDone(t)) return false;
  const before = t.index;
  const current = tutorialStep(t);
  if (current === 'look') t.turned += Math.abs(s.turned);
  if (current === 'walk') t.walked += Math.abs(s.moved);
  // 已经接了合同就直接去下水；已经下水就从游泳教起；一趟潜水结束（无论成败）引导就结束。
  if (s.hubWalkDisabled && t.index > at('welcome') && t.index < at('accept')) t.index = at('accept');
  if (s.contract && t.index > at('welcome') && t.index < at('launch')) t.index = at('launch');
  if (s.screen === 'dive' && t.index < at('swim')) t.index = at('swim');
  if (s.screen === 'result' && t.index >= at('swim')) finishTutorial(t);
  for (let step = tutorialStep(t); step && complete(step, t, s); step = tutorialStep(t)) t.index += 1;
  return t.index !== before;
}
