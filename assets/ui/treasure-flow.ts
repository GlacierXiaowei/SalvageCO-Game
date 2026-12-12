import type { SoundId } from '../../src/data/sounds.ts';
import { TREASURE_DRAW_OPTIONS, type TreasureBatch, type TreasureDrawCount } from '../../src/logic/treasure-gacha.ts';
import type { BasePage, GuideView, State } from './guide-view.ts';
import type { ModalSpec } from './modal-stack.ts';
import { COLORS, TREASURE_MOTION } from './tokens.ts';
import { renderTreasureOverlay, renderTreasurePage, updateTreasurePage } from './treasure-page.ts';

export interface TreasureFlowDeps {
  readonly latestState: State | null;
  readonly basePage: BasePage;
  render(): void;
  post(message: Record<string, unknown>): void;
  pushModal(spec: ModalSpec): boolean;
}

/** 管理深海秘宝主屏状态、绿屏转轮节奏、中奖浮层进退场与顶栏跳变反馈。 */
export function createTreasureFlow(
  view: Pick<GuideView, 'uiCtx' | 'slot' | 'win' | 'reducedMotion' | 'animateHudValueHop'>,
  deps: TreasureFlowDeps,
) {
  const { uiCtx, slot, win, reducedMotion, animateHudValueHop } = view;
  const { render, post, pushModal } = deps;
  const playSfx = (id: SoundId) => (uiCtx as typeof uiCtx & { playSfx?: (id: SoundId) => void }).playSfx?.(id);
  const setSfxLoop = (key: string, id: SoundId | null, volume?: number) =>
    (uiCtx as typeof uiCtx & { setSfxLoop?: (key: string, id: SoundId | null, volume?: number) => void }).setSfxLoop?.(key, id, volume);
  let treasurePage: HTMLElement | null = null;
  let lastHeaderState: { money: number; tickets: number } | null = null;
  let treasureRequest: { previousBatchId: number | undefined; count: TreasureDrawCount; sequence: number } | null = null;
  let treasureRolling = false;
  let spinLoopActive = false;
  let treasureBatch: TreasureBatch | null = null;
  let treasureOverlay: HTMLElement | null = null;
  let treasureTimer: number | undefined;
  let exitCleanup: (() => void) | null = null;

  function stopSpinLoop() {
    if (!spinLoopActive) return;
    spinLoopActive = false;
    setSfxLoop('treasure-spin', null);
  }

  function clearTimer() {
    if (treasureTimer !== undefined) win.clearTimeout(treasureTimer);
    treasureTimer = undefined;
  }

  function clearExitListener() {
    exitCleanup?.();
    exitCleanup = null;
  }

  function cancel() {
    clearExitListener();
    clearTimer();
    stopSpinLoop();
    treasureRolling = false;
    treasureBatch = null;
    if (treasureOverlay) {
      uiCtx.release(treasureOverlay);
      treasureOverlay.remove();
      treasureOverlay = null;
    }
    if (treasurePage) treasurePage.inert = false;
  }

  function renderTreasure(base: boolean, s: State | null) {
    const visible = base && deps.basePage === 'treasure' && !!s;
    const container = slot('treasure');
    container.hidden = !visible;
    if (!visible) {
      lastHeaderState = null;
      cancel();
      return;
    }
    if (!treasurePage) {
      treasurePage = renderTreasurePage(uiCtx, s.company.money, s.refreshTickets, s.lobbyPreview === true || s.sceneMode === 'lobby');
      container.append(treasurePage);
    }
    const prevHeader = lastHeaderState;
    treasurePage.inert = !!treasureOverlay;
    updateTreasurePage(treasurePage, s.company.money, s.refreshTickets,
      !!treasureRequest || treasureRolling || !!treasureOverlay, treasureRolling);
    lastHeaderState = { money: s.company.money, tickets: s.refreshTickets };
    if (prevHeader) {
      if (s.company.money !== prevHeader.money) {
        const cashEl = treasurePage.querySelector<HTMLElement>('.contracts-cash .pop-cash-value');
        if (cashEl) animateHudValueHop(cashEl, COLORS.hazardYellow);
      }
      if (s.refreshTickets !== prevHeader.tickets) {
        const ticketEl = treasurePage.querySelector<HTMLElement>('.contracts-tickets .contracts-ticket-count');
        if (ticketEl) animateHudValueHop(ticketEl, COLORS.accentCyan);
      }
    }
  }

  function showRewards() {
    if (!treasureBatch) return;
    stopSpinLoop();
    treasureRolling = false;
    const overlay = renderTreasureOverlay(uiCtx, treasureBatch);
    treasureBatch = null;
    treasureOverlay = overlay;
    slot('treasure').append(overlay);
    const rewards = Array.from(overlay.querySelectorAll<HTMLElement>('[data-treasure-reward]'));
    if (reducedMotion()) {
      for (const reward of rewards) reward.hidden = false;
      if (rewards.length) playSfx('gacha-reveal');
    } else {
      let next = 0;
      const reveal = () => {
        treasureTimer = undefined;
        rewards[next++].hidden = false;
        playSfx('gacha-reveal');
        if (next < rewards.length) treasureTimer = win.setTimeout(reveal, TREASURE_MOTION.revealMs);
      };
      treasureTimer = win.setTimeout(reveal, TREASURE_MOTION.revealLeadMs);
    }
    render();
  }

  function startDraw(count: TreasureDrawCount) {
    const s = deps.latestState!;
    if (treasureRequest || treasureRolling || treasureOverlay || s.screen !== 'base') return;
    const { canDraw, threshold } = s.treasure.draws[count];
    if (!canDraw) {
      pushModal({ kind: 'treasure-threshold', count, threshold });
      return;
    }
    treasureRequest = { previousBatchId: s.treasure.lastBatch?.batchId, count, sequence: s.newGameSequence };
    treasureRolling = true;
    if (!reducedMotion()) {
      spinLoopActive = true;
      setSfxLoop('treasure-spin', count === 1 ? 'gacha-spin-1' : 'gacha-spin-10');
    }
    if (!s.lobbyPreview && s.sceneMode !== 'lobby' && !reducedMotion()) {
      treasureTimer = win.setTimeout(() => {
        treasureTimer = undefined;
        showRewards();
      }, TREASURE_MOTION.spinMs);
    }
    render();
    post({ action: 'treasure-draw', count });
  }

  function closeOverlay() {
    const overlay = treasureOverlay;
    if (!overlay || overlay.dataset.closing === 'true') return;
    if (reducedMotion()) {
      cancel();
      render();
      return;
    }
    clearTimer();
    clearExitListener();
    overlay.dataset.closing = 'true';
    const grid = overlay.querySelector<HTMLElement>('.treasure-rewards');
    const finish = () => {
      if (treasureOverlay !== overlay) return;
      cancel();
      render();
    };
    if (grid) {
      const onEnd = (event: AnimationEvent) => {
        if (event.target === grid && event.animationName === 'treasure-rewards-exit') finish();
      };
      grid.addEventListener('animationend', onEnd);
      exitCleanup = () => grid.removeEventListener('animationend', onEnd);
    }
    treasureTimer = win.setTimeout(finish, TREASURE_MOTION.overlayExitMs + 40);
  }

  function continueReveal() {
    if (!treasureOverlay || treasureOverlay.dataset.closing === 'true') return;
    const hiddenRewards = treasureOverlay.querySelectorAll<HTMLElement>('[data-treasure-reward][hidden]');
    if (hiddenRewards.length) {
      clearTimer();
      for (const reward of hiddenRewards) reward.hidden = false;
      playSfx('gacha-reveal');
    } else {
      closeOverlay();
    }
  }

  function receive(s: State) {
    if ((s.lobbyPreview || s.sceneMode === 'lobby') && treasureBatch && s.lobbyTreasureSettled === treasureBatch.batchId) showRewards();
    if (!treasureRequest) return;
    const batch = s.treasure.lastBatch;
    if (s.newGameSequence !== treasureRequest.sequence || s.screen !== 'base') {
      treasureRequest = null;
      cancel();
    } else if (batch && batch.batchId !== treasureRequest.previousBatchId && batch.count === treasureRequest.count) {
      treasureRequest = null;
      if (treasureRolling) {
        treasureBatch = batch;
        if ((s.lobbyPreview || s.sceneMode === 'lobby') ? s.lobbyTreasureSettled === batch.batchId : treasureTimer === undefined) showRewards();
      }
    }
  }

  function reject(code: unknown) {
    if (!treasureRequest || code !== TREASURE_DRAW_OPTIONS[treasureRequest.count].failure) return;
    const { count } = treasureRequest;
    const showFeedback = treasureRolling;
    treasureRequest = null;
    cancel();
    if (showFeedback) pushModal({ kind: 'treasure-threshold', count, threshold: deps.latestState!.treasure.draws[count].threshold });
    render();
  }

  function handleAction(action: string): boolean {
    if (deps.basePage === 'treasure' && action === 'treasure-info') {
      if (!treasureRolling && !treasureOverlay) pushModal({ kind: 'treasure-info' });
      return true;
    }
    if (deps.basePage === 'treasure' && (action === 'treasure-draw-single' || action === 'treasure-draw-ten')) {
      startDraw(action === 'treasure-draw-single' ? 1 : 10);
      return true;
    }
    if (action === 'treasure-continue') {
      continueReveal();
      return true;
    }
    return false;
  }

  function handleBack(): boolean {
    if (deps.basePage !== 'treasure' || !treasureOverlay) return false;
    if (treasureOverlay.dataset.closing === 'true') {
      cancel();
      render();
      return false;
    }
    closeOverlay();
    return true;
  }

  return { render: renderTreasure, receive, reject, cancel, handleAction, handleBack };
}
