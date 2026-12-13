import { ZH } from '../../src/data/zh.ts';
import { popButton, popConfirmModal, popPanel, popUnfinishedModal } from './components.ts';
import type { GuideView, State } from './guide-view.ts';
import { renderHubMenu } from './hub-pages.ts';
import type { PanelMotionTarget } from './panel-motion.ts';
import { renderProfileDetails } from './profile-details-page.ts';
import { renderDiverProfile, renderLevelRewards, renderProfileEditor } from './profile-pages.ts';
import { renderStartOverlay } from './start-pages.ts';
import { MOTION, OFFSETS } from './tokens.ts';
import { cancelTweens, tweenFrames, type TweenHandle } from './tween.ts';

import type { PotentialUpgradeRejection } from '../../src/logic/core-potential.ts';
import type { PublicItem } from '../../src/logic/projection.ts';
import type { CarriedValidationIssue } from '../../src/logic/shell-packs.ts';
import { renderContractInfo } from './contract-pages.ts';
import { renderItemDetailModal, renderToolDetailModal, type ToolDetailSpec } from './dive-inventory.ts';
import { renderPotentialDetails, renderPotentialFeedback, renderPotentialInfo } from './potential-modals.ts';
import type { TreasureDrawCount } from '../../src/logic/treasure-gacha.ts';
import { renderTreasureInfo, renderTreasureThreshold } from './treasure-page.ts';

export const ABORT_DIVE_TITLE = '直接放弃';

type ProfileField = 'nickname' | 'signature' | 'avatarId';
export type ModalSpec =
  | { readonly kind: 'unfinished'; readonly feature?: string; readonly theme: 'light' | 'dark' }
  | { readonly kind: 'settings' | 'settings-reset' | 'new' | 'exit' | 'hub-menu' }
  | { readonly kind: 'tutorial-notice'; readonly title: string; readonly message: string; readonly theme: 'light' | 'dark' }
  | { readonly kind: 'confirm-light' | 'confirm-dark' }
  | { readonly kind: 'contract-info' }
  | { readonly kind: 'contract-feedback'; readonly reason: 'tickets' | 'funds' | 'scene' }
  | { readonly kind: 'loadout-feedback'; readonly issue: CarriedValidationIssue }
  | { readonly kind: 'potential-info' | 'potential-details' }
  | { readonly kind: 'potential-feedback'; readonly result: PotentialUpgradeRejection }
  | { readonly kind: 'treasure-info' }
  | { readonly kind: 'treasure-threshold'; readonly count: TreasureDrawCount; readonly threshold: number }
  | { readonly kind: 'abort-confirm' }
  | { readonly kind: 'item-detail'; readonly index: number; readonly item: PublicItem }
  | { readonly kind: 'tool-detail'; readonly detail: ToolDetailSpec }
  | { readonly kind: 'safety-confirm'; readonly index: number }
  | { readonly kind: 'safety-full' }
  | { readonly kind: 'diver-profile' }
  | { readonly kind: 'profile-rewards' }
  | { readonly kind: 'profile-details' }
  | { readonly kind: 'profile-editor'; readonly field: ProfileField }
  | { readonly kind: 'esc-menu' };

export interface ModalEntry {
  readonly id: number;
  readonly spec: ModalSpec;
  readonly element: HTMLElement;
  readonly panel: HTMLElement;
  readonly scrim: HTMLElement;
  readonly motion: PanelMotionTarget;
  readonly rewards?: ReturnType<typeof renderLevelRewards>;
  contentTweens?: TweenHandle[];
}

export function createModalContent(
  { uiCtx, reducedMotion, el }: Pick<GuideView, 'uiCtx' | 'reducedMotion' | 'el'>,
) {
  function cancelProfileModalContentMotion(entry: ModalEntry) {
    if (!entry.contentTweens?.length) return;
    for (const handle of entry.contentTweens) handle.cancel();
    entry.contentTweens = undefined;
    for (const node of entry.panel.querySelectorAll<HTMLElement>('.profile-id-card, .profile-summary, .profile-stats, .profile-stat-metric')) {
      node.style.removeProperty('margin-left');
      node.style.removeProperty('margin-top');
      node.style.removeProperty('opacity');
    }
  }

  function playProfileModalContentMotion(entry: ModalEntry) {
    const kind = entry.spec.kind;
    if (kind !== 'diver-profile' && kind !== 'profile-rewards') return;
    const handles: TweenHandle[] = [];
    const track = (handle: TweenHandle) => {
      handles.push(handle);
      return handle;
    };
    const {
      duration, easing, cardOffsetX, summaryOffsetY, summaryDelay,
      statsOffsetY, statsDelay, metricOffsetY, metricBaseDelay, metricStepDelay, metricDuration,
      meritFillDuration, meritFillDelay,
    } = MOTION.profileEnterStagger;

    if (kind === 'diver-profile') {
      const slideBlock = (selector: string, prop: 'margin-left' | 'margin-top', fromPx: number, delay: number, ms = duration) => {
        const node = entry.panel.querySelector<HTMLElement>(selector);
        if (!node) return;
        const end = { [prop]: '0px', opacity: '1' };
        const handle = track(tweenFrames(node, [prop, 'opacity'], [
          { [prop]: `${fromPx}px`, opacity: '0', easing },
          end,
        ], { channel: 'profile-stagger', duration: ms, delay, end }));
        void handle.finished.then(completed => {
          if (!completed || !node.isConnected) return;
          node.style.removeProperty(prop);
          node.style.removeProperty('opacity');
        });
      };
      slideBlock('.profile-id-card', 'margin-left', cardOffsetX, 0);
      slideBlock('.profile-summary', 'margin-top', summaryOffsetY, summaryDelay);
      slideBlock('.profile-stats', 'margin-top', statsOffsetY, statsDelay);
      entry.panel.querySelectorAll<HTMLElement>('.profile-stat-metric').forEach((metric, index) => {
        const end = { marginTop: '0px', opacity: '1' };
        const handle = track(tweenFrames(metric, ['margin-top', 'opacity'], [
          { marginTop: `${metricOffsetY}px`, opacity: '0', easing },
          end,
        ], {
          channel: 'profile-stagger',
          duration: metricDuration,
          delay: metricBaseDelay + index * metricStepDelay,
          end,
        }));
        void handle.finished.then(completed => {
          if (!completed || !metric.isConnected) return;
          metric.style.removeProperty('margin-top');
          metric.style.removeProperty('opacity');
        });
      });
    }

    for (const fill of entry.panel.querySelectorAll<HTMLElement>('.profile-merit-fill')) {
      const ratio = Number(fill.dataset.targetRatio);
      if (!Number.isFinite(ratio)) continue;
      const targetWidth = `${(Math.max(0, Math.min(1, ratio)) * 100).toFixed(2)}%`;
      track(tweenFrames(fill, ['width'], [
        { width: '0%', easing },
        { width: targetWidth },
      ], {
        channel: 'profile-merit',
        duration: meritFillDuration,
        delay: kind === 'diver-profile' ? meritFillDelay : summaryDelay,
        end: { width: targetWidth },
      }));
    }

    if (handles.length) entry.contentTweens = handles;
  }

  function setCoverMenuOpen(panel: HTMLElement, open: boolean): boolean {
    const menu = panel.querySelector<HTMLElement>('.profile-cover-menu');
    const toggle = panel.querySelector<HTMLElement>('.profile-cover-more');
    if (!menu || !toggle) return false;
    const wasOpen = toggle.getAttribute('aria-expanded') === 'true'
      || (!menu.hidden && menu.dataset.menuPhase !== 'leave');
    if (wasOpen === open) return false;
    const menuShadow = menu.querySelector<HTMLElement>(':scope > .pop-shadow');
    const clearMenuInline = () => {
      menu.style.removeProperty('margin-top');
      menu.style.removeProperty('opacity');
      if (menuShadow) {
        menuShadow.style.removeProperty('margin-left');
        menuShadow.style.removeProperty('margin-top');
        menuShadow.style.removeProperty('opacity');
      }
    };
    toggle.setAttribute('aria-expanded', String(open));
    cancelTweens(menu, 'cover-menu');
    if (menuShadow) cancelTweens(menuShadow, 'cover-menu-shadow');

    if (open) {
      menu.hidden = false;
      menu.dataset.menuPhase = 'open';
      uiCtx.refresh(menu);
      for (const item of menu.querySelectorAll<HTMLElement>('.profile-cover-menu-item')) uiCtx.refresh(item);
      if (reducedMotion()) {
        clearMenuInline();
        return true;
      }
      const startTop = menu.style.getPropertyValue('margin-top') || `-${MOTION.profileCoverMenuOffset}px`;
      const startOpacity = menu.style.getPropertyValue('opacity') || '0';
      const bodyEnd = { marginTop: '0px', opacity: '1' };
      const bodyTween = tweenFrames(menu, ['margin-top', 'opacity'], [
        { marginTop: startTop, opacity: startOpacity, easing: MOTION.profileCoverMenuEnter.easing },
        bodyEnd,
      ], {
        channel: 'cover-menu',
        duration: MOTION.profileCoverMenuEnter.duration,
        end: bodyEnd,
      });
      if (menuShadow) {
        const shadowLeft = menuShadow.style.getPropertyValue('margin-left') || '0px';
        const shadowTop = menuShadow.style.getPropertyValue('margin-top') || '0px';
        const shadowOpacity = menuShadow.style.getPropertyValue('opacity') || '0';
        const shadowEnd = { marginLeft: `${OFFSETS.m}px`, marginTop: `${OFFSETS.m}px`, opacity: '1' };
        const shadowTween = tweenFrames(menuShadow, ['margin-left', 'margin-top', 'opacity'], [
          { marginLeft: shadowLeft, marginTop: shadowTop, opacity: shadowOpacity, easing: MOTION.profileCoverMenuShadow.easing },
          shadowEnd,
        ], {
          channel: 'cover-menu-shadow',
          duration: MOTION.profileCoverMenuShadow.duration,
          delay: MOTION.profileCoverMenuShadowDelay,
          end: shadowEnd,
        });
        void Promise.all([bodyTween.finished, shadowTween.finished]).then(([b, s]) => {
          if (b && s && menu.isConnected && menu.dataset.menuPhase === 'open') clearMenuInline();
        });
      } else {
        void bodyTween.finished.then(completed => {
          if (completed && menu.isConnected && menu.dataset.menuPhase === 'open') clearMenuInline();
        });
      }
      return true;
    }

    for (const item of menu.querySelectorAll<HTMLElement>('.profile-cover-menu-item')) {
      if (item.dataset.hovered) {
        delete item.dataset.hovered;
        uiCtx.refresh(item);
      }
    }
    if (reducedMotion()) {
      clearMenuInline();
      menu.hidden = true;
      delete menu.dataset.menuPhase;
      return true;
    }
    menu.dataset.menuPhase = 'leave';
    const bodyEnd = { marginTop: `-${MOTION.profileCoverMenuOffset}px`, opacity: '0' };
    const bodyTween = tweenFrames(menu, ['margin-top', 'opacity'], [
      {
        marginTop: menu.style.getPropertyValue('margin-top') || '0px',
        opacity: menu.style.getPropertyValue('opacity') || '1',
        easing: MOTION.profileCoverMenuLeave.easing,
      },
      bodyEnd,
    ], {
      channel: 'cover-menu',
      duration: MOTION.profileCoverMenuLeave.duration,
      end: bodyEnd,
    });
    const shadowTween = menuShadow
      ? tweenFrames(menuShadow, ['margin-left', 'margin-top', 'opacity'], [
        {
          marginLeft: menuShadow.style.getPropertyValue('margin-left') || `${OFFSETS.m}px`,
          marginTop: menuShadow.style.getPropertyValue('margin-top') || `${OFFSETS.m}px`,
          opacity: menuShadow.style.getPropertyValue('opacity') || '1',
          easing: MOTION.profileCoverMenuShadowLeave.easing,
        },
        { marginLeft: '0px', marginTop: '0px', opacity: '0' },
      ], {
        channel: 'cover-menu-shadow',
        duration: MOTION.profileCoverMenuShadowLeave.duration,
        end: { marginLeft: '0px', marginTop: '0px', opacity: '0' },
      })
      : { finished: Promise.resolve(true) };
    void Promise.all([bodyTween.finished, shadowTween.finished]).then(([b, s]) => {
      if (!b || !s || !menu.isConnected || menu.dataset.menuPhase !== 'leave') return;
      menu.hidden = true;
      delete menu.dataset.menuPhase;
      clearMenuInline();
    });
    return true;
  }

  function buildModalPanel(
    modal: Exclude<ModalSpec, { kind: 'profile-rewards' }>, latestState: State | null, profileAvatarDraft: number,
  ): HTMLElement {
    switch (modal.kind) {
      case 'settings':
        return renderStartOverlay(uiCtx, 'settings', latestState!.tutorialFlow.skipTutorial);
      case 'tutorial-notice':
        return popConfirmModal(uiCtx, {
          theme: modal.theme, title: modal.title,
          heading: '', message: modal.message, showCancel: false, showClose: false,
          confirmAction: 'close-modal', cancelAction: 'close-modal',
        });
      case 'new':
      case 'exit':
        return renderStartOverlay(uiCtx, modal.kind);
      case 'hub-menu':
        return renderHubMenu(uiCtx);
      case 'diver-profile':
        return renderDiverProfile(uiCtx, latestState!.company.profile, latestState!.company.money);
      case 'profile-editor':
        return renderProfileEditor(uiCtx, latestState!.company.profile, modal.field, profileAvatarDraft);
      case 'profile-details':
        return renderProfileDetails(uiCtx, latestState!.company.profile);
      case 'settings-reset':
        return popConfirmModal(uiCtx, {
          title: '恢复默认值',
          heading: '是否要恢复默认值',
          message: '',
          confirmLabel: '确认',
          cancelLabel: '取消',
          showClose: false,
          confirmAction: 'menu-settings-reset-confirm',
          cancelAction: 'close-modal',
        });
      case 'unfinished':
        return popUnfinishedModal(uiCtx, { feature: modal.feature, theme: modal.theme });
      case 'confirm-light':
      case 'confirm-dark':
        return popConfirmModal(uiCtx, {
          theme: modal.kind === 'confirm-light' ? 'light' : 'dark',
          title: '确认操作',
          heading: '确定要执行此操作吗？',
          message: '二次确认补充说明槽位',
          confirmAction: 'close-modal',
          cancelAction: 'close-modal',
        });
      case 'potential-info':
        return renderPotentialInfo(uiCtx);
      case 'potential-details':
        return renderPotentialDetails(uiCtx, latestState!.potential.swimmerLevel);
      case 'potential-feedback':
        return renderPotentialFeedback(uiCtx, modal.result);
      case 'treasure-info':
        return renderTreasureInfo(uiCtx);
      case 'treasure-threshold':
        return renderTreasureThreshold(uiCtx, modal.count, modal.threshold);
      case 'contract-info':
        return renderContractInfo(uiCtx);
      case 'contract-feedback': {
        const { reason } = modal;
        const title = reason === 'tickets' ? '刷新合同' : reason === 'scene' ? '下潜失败' : '签署合同';
        const heading = reason === 'tickets' ? '刷新券不足' : reason === 'scene' ? '作业海域加载失败' : ZH.cannotAfford;
        return popConfirmModal(uiCtx, {
          title,
          heading,
          message: '',
          showCancel: false,
          confirmAction: 'close-modal',
          cancelAction: 'close-modal',
        });
      }
      case 'loadout-feedback':
        return popConfirmModal(uiCtx, {
          title: '背包配置',
          heading: '请调整背包配置',
          message: {
            'missing-shotgun': '必须要携带气动喷子才能够携带气动喷子弹药袋',
            'too-many-shell-packs': '一局游戏最多携带两个气动喷子弹药袋',
            'too-many-goggles': '一局游戏最多携带一个全景夜视仪',
          }[modal.issue],
          showCancel: false,
          confirmAction: 'close-modal',
          cancelAction: 'close-modal',
        });
      case 'item-detail':
        return renderItemDetailModal(uiCtx, modal.item, modal.index, latestState?.safetyBox !== null);
      case 'tool-detail':
        return renderToolDetailModal(uiCtx, modal.detail);
      case 'safety-confirm':
        return popConfirmModal(uiCtx, {
          theme: 'dark',
          title: '安全箱存入',
          heading: '是否指定该物品',
          message: '指定该物品后，该物品将在本次探险结束后被带出，\n且其重量不再计入背包总重量。',
          confirmLabel: '确认',
          confirmAction: 'confirm-safety-store',
          cancelAction: 'close-modal',
        });
      case 'safety-full':
        return popConfirmModal(uiCtx, {
          theme: 'dark',
          title: '安全箱取出',
          heading: '取出失败',
          message: '背包已满',
          showCancel: false,
          confirmAction: 'close-modal',
          cancelAction: 'close-modal',
        });
      case 'abort-confirm':
        return popConfirmModal(uiCtx, {
          theme: 'dark',
          title: ABORT_DIVE_TITLE,
          heading: '确定放弃并呼叫紧急救援？',
          message: '将失去普通背包物品及随身武器、道具，入场费不退。\n安全箱物品和四件核心装备保留。',
          confirmLabel: '确认',
          confirmAction: 'confirm-abort',
          cancelAction: 'close-modal',
        });
      case 'esc-menu': {
        const { root, body } = popPanel(uiCtx, {
          theme: 'dark',
          shadow: 'yellow',
          tier: 'modal',
          title: '菜单',
          headerWedge: [140, 118],
          closeAction: 'close-modal',
          className: 'dive-esc-modal',
        });
        root.setAttribute('role', 'dialog');
        root.setAttribute('aria-modal', 'true');
        root.setAttribute('aria-label', '菜单');
        const actions = el('div', 'dive-esc-actions');
        actions.append(
          popButton(uiCtx, {
            label: '继续下潜',
            tier: 'm',
            variant: 'dark-primary',
            shadow: 'yellow',
            action: 'close-modal',
            className: 'dive-esc-btn dive-esc-btn--primary',
          }),
          popButton(uiCtx, {
            label: '设置',
            tier: 's',
            variant: 'dark-default',
            shadow: 'none',
            action: 'menu-settings',
            className: 'dive-esc-btn',
          }),
          popButton(uiCtx, {
            label: ABORT_DIVE_TITLE,
            tier: 's',
            variant: 'dark-default',
            shadow: 'none',
            action: 'open-abort-confirm',
            className: 'dive-esc-btn',
          }),
        );
        body.append(actions);
        return root;
      }
    }
  }

  return { buildModalPanel, setCoverMenuOpen, playProfileModalContentMotion, cancelProfileModalContentMotion };
}
