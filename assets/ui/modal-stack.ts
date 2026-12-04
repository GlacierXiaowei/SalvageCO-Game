import { DIVER_AVATAR_IDS } from '../../src/logic/diver-profile.ts';
import type { BasePage, GuideView, State } from './guide-view.ts';
import { formatHubMoney, syncHubProfile } from './hub-pages.ts';
import { createModalContent, type ModalEntry, type ModalSpec } from './modal-content.ts';
import { buildModalPinKeyframes, buildModalPinLeaveKeyframes, computePinLeaveTarget, readPinOrigin, readPinScale } from './pop-motion.ts';
import { syncProfileDetails } from './profile-details-page.ts';
import { renderLevelRewards, syncDiverProfile, syncProfileAvatarEditor } from './profile-pages.ts';
import { COLORS, MOTION, STAGE } from './tokens.ts';
import { cancelTweens, tweenFrames, tweenTo } from './tween.ts';

export type { ModalEntry, ModalSpec } from './modal-content.ts';

const MENU_MODALS = new Map<string, 'settings' | 'new' | 'exit' | 'hub-menu'>([
  ['menu-settings', 'settings'], ['menu-new', 'new'], ['menu-exit', 'exit'], ['hub-menu', 'hub-menu'],
]);
const modalSlide = { mode: 'margin', balanceMargin: true } as const;

export interface ModalStackDeps {
  readonly latestState: State | null;
  readonly basePage: BasePage;
  readonly disposed: boolean;
  readonly diving: boolean;
  readonly previewRequestPending: boolean;
  readonly showcaseOpen: boolean;
  readonly loading: boolean;
  readonly deferRouteRender: boolean;
  render(): void;
  buildShowcase(): void;
  post(message: Record<string, unknown>): void;
  onBagItemRemoved?(index: number): void;
}

export function createModalStack(
  view: Pick<GuideView, 'el' | 'uiCtx' | 'slot' | 'show' | 'shadow' | 'win' | 'popMotion' | 'reducedMotion' | 'animateHudValueHop'>,
  deps: ModalStackDeps,
) {
  const { el, uiCtx, slot, show, shadow, win, popMotion, reducedMotion, animateHudValueHop } = view;
  const { post, render, buildShowcase } = deps;
  const { buildModalPanel, setCoverMenuOpen, playProfileModalContentMotion, cancelProfileModalContentMotion } = createModalContent(view);
  const modalStack: ModalEntry[] = [];
  const topModal = () => modalStack.at(-1);
  let leavingHubMenu: ModalEntry | undefined;
  let modalSequence = 0;
  let pendingEscapePops = 0;
  let profileAvatarDraft = 0;

  const openPause = () => {
    if (pushModal({ kind: 'esc-menu' })) post({ action: 'pause' });
  };

  const openUnfinished = (feature?: string, theme: 'light' | 'dark' = 'light') =>
    pushModal({ kind: 'unfinished', feature, theme });

  function cancelRevealTimer(entry: ModalEntry) {
    if (entry.revealTimer === undefined) return;
    clearTimeout(entry.revealTimer);
    entry.revealTimer = undefined;
  }

  function clearPinInline(pinButton: HTMLElement) {
    pinButton.style.removeProperty('left');
    pinButton.style.removeProperty('top');
    pinButton.style.removeProperty('transform');
  }

  function pushModal(spec: ModalSpec): boolean {
    const previous = topModal();
    if (previous && JSON.stringify(previous.spec) === JSON.stringify(spec)) return false;

    const element = el('div', 'modal-stack-entry');
    const scrim = el('div', 'modal-stack-scrim');
    const rewards = spec.kind === 'profile-rewards' ? renderLevelRewards(uiCtx, deps.latestState!.company.profile) : undefined;
    const panel = spec.kind === 'profile-rewards' ? rewards!.root : buildModalPanel(spec, deps.latestState, profileAvatarDraft);
    const entry: ModalEntry = { id: ++modalSequence, spec, element, panel, scrim, rewards };
    const pinButton = panel.querySelector<HTMLElement>('.pop-modal-pin-close');
    element.dataset.modalId = String(entry.id);
    element.dataset.modalPhase = 'enter';
    element.dataset.modalReveal = 'hidden';
    if (panel.dataset.modalKind === 'confirm') element.dataset.modalKind = 'confirm';
    if (pinButton) element.dataset.hasPinClose = 'true';
    scrim.setAttribute('aria-hidden', 'true');
    panel.inert = true;
    element.append(scrim, panel);
    tweenTo(panel, { y: STAGE.height }, { ...modalSlide, duration: 0 });
    tweenTo(scrim, { opacity: 0 }, { duration: 0 });
    for (const name of ['start-screen', 'hub', 'contracts', 'treasure', 'potential', 'prep', 'dive', 'result', 'showcase'] as const) {
      popMotion.resetScope(slot(name), false);
    }
    if (previous) popMotion.resetScope(previous.panel);
    if (previous?.spec.kind === 'hub-menu') {
      modalStack.pop();
      leavingHubMenu = previous;
      leaveModal(previous, () => {
        releaseModal(previous);
        leavingHubMenu = undefined;
        renderLocalModals();
      });
    }
    modalStack.push(entry);
    slot('modal-layer').append(element);
    render();
    rewards?.revealSelection();

    const slide = tweenTo(panel, { y: 0 }, { ...modalSlide, ...MOTION.modalEnter });
    tweenTo(scrim, { opacity: 1 }, MOTION.scrimEnter);
    if (pinButton) {
      const origin = readPinOrigin(pinButton);
      entry.pinOrigin = origin;
      const pinTween = tweenFrames(
        pinButton,
        ['left', 'top', 'transform'],
        buildModalPinKeyframes(MOTION.modalPin.samples, STAGE.height, origin),
        {
          channel: 'pin',
          duration: MOTION.modalEnter.duration,
          easing: 'linear',
        },
      );
      void pinTween.finished.then(completed => {
        if (completed && element.dataset.modalPhase === 'enter') clearPinInline(pinButton);
      });
    }
    void slide.finished.then(completed => {
      if (!completed || element.dataset.modalPhase !== 'enter') return;
      if (pinButton) {
        cancelTweens(pinButton, 'pin');
        clearPinInline(pinButton);
      }
      element.dataset.modalPhase = 'open';
      panel.inert = false;
      if (entry.spec.kind === 'profile-editor' && entry.spec.field !== 'avatarId') {
        const input = panel.querySelector<HTMLInputElement | HTMLTextAreaElement>('.profile-editor-input');
        if (input) {
          input.focus();
          const end = input.value.length;
          input.setSelectionRange?.(end, end);
        }
      }
      if (reducedMotion()) {
        element.dataset.modalReveal = 'settled';
        popMotion.syncHover(panel);
        return;
      }
      element.dataset.modalReveal = 'content';
      playProfileModalContentMotion(entry);
      entry.revealTimer = setTimeout(() => {
        if (deps.disposed || element.dataset.modalPhase !== 'open') return;
        element.dataset.modalReveal = 'shadow';
        entry.revealTimer = setTimeout(() => {
          entry.revealTimer = undefined;
          if (deps.disposed || element.dataset.modalPhase !== 'open') return;
          element.dataset.modalReveal = 'settled';
          popMotion.syncHover(panel);
        }, MOTION.modalShadowMs);
      }, MOTION.modalRevealMs);
    });
    return true;
  }

  function leaveModal(entry: ModalEntry, finish?: () => void): Promise<boolean> {
    const { element, panel, scrim } = entry;
    const wasEntering = element.dataset.modalPhase === 'enter';
    const delay = wasEntering ? 0 : MOTION.modalFoldMs;
    cancelRevealTimer(entry);
    cancelProfileModalContentMotion(entry);
    const coverMenu = panel.querySelector<HTMLElement>('.profile-cover-menu');
    if (coverMenu) {
      cancelTweens(coverMenu);
      const menuShadow = coverMenu.querySelector<HTMLElement>(':scope > .pop-shadow');
      if (menuShadow) cancelTweens(menuShadow);
    }
    popMotion.resetScope(panel);
    if (wasEntering) element.dataset.pinShadow = 'hidden';
    element.dataset.modalPhase = 'leave';
    element.dataset.modalReveal = 'hidden';
    panel.inert = true;

    cancelTweens(panel);
    const rawPanelY = panel.style.getPropertyValue('margin-top')
      || panel.ownerDocument.defaultView?.getComputedStyle(panel).getPropertyValue('margin-top')
      || '0';
    const panelStartY = Number.parseFloat(rawPanelY) || 0;
    const slide = tweenTo(panel, { y: STAGE.height }, { ...modalSlide, ...MOTION.modalLeave, delay });
    const fade = tweenTo(scrim, { opacity: 0 }, { ...MOTION.modalLeave, delay });

    const pinButton = panel.querySelector<HTMLElement>('.pop-modal-pin-close');
    if (pinButton && !reducedMotion()) {
      cancelTweens(pinButton, 'pin');
      const origin = entry.pinOrigin ?? readPinOrigin(pinButton);
      const parsePx = (raw: string, fallback: number) => (raw && raw !== 'auto' ? Number.parseFloat(raw) || 0 : fallback);
      const style = pinButton.ownerDocument.defaultView?.getComputedStyle(pinButton);
      const startLeft = parsePx(pinButton.style.getPropertyValue('left') || style?.getPropertyValue('left') || '', origin.x);
      const startTop = parsePx(pinButton.style.getPropertyValue('top') || style?.getPropertyValue('top') || '', origin.y);
      const startScale = readPinScale(pinButton);
      const endScale = Math.max(startScale, MOTION.modalPinLeave.scale);
      const startScreenX = startLeft - origin.x;
      const startScreenY = (startTop - origin.y) + panelStartY;
      const target = computePinLeaveTarget(
        pinButton,
        slot('stage'),
        startScreenX,
        startScreenY,
        startScale,
        endScale,
      );
      const leaveFrames = buildModalPinLeaveKeyframes({
        origin,
        startLeft,
        startTop,
        startScale,
        panelStartY,
        endScreenX: target.dx,
        endScreenY: target.dy,
        endScale,
      });
      tweenFrames(pinButton, ['left', 'top', 'transform'], leaveFrames, {
        channel: 'pin',
        duration: MOTION.modalLeave.duration,
        easing: 'linear',
        delay,
      });
    }

    return Promise.all([slide.finished, fade.finished]).then(([slid, faded]) => {
      if (slid && faded) finish?.();
      return slid && faded;
    });
  }

  function releaseModal(entry: ModalEntry) {
    const { element, panel, scrim } = entry;
    cancelRevealTimer(entry);
    cancelProfileModalContentMotion(entry);
    const coverMenu = panel.querySelector<HTMLElement>('.profile-cover-menu');
    if (coverMenu) {
      cancelTweens(coverMenu);
      const menuShadow = coverMenu.querySelector<HTMLElement>(':scope > .pop-shadow');
      if (menuShadow) cancelTweens(menuShadow);
    }
    popMotion.resetScope(panel);
    const pinButton = panel.querySelector<HTMLElement>('.pop-modal-pin-close');
    if (pinButton) {
      cancelTweens(pinButton);
      clearPinInline(pinButton);
    }
    cancelTweens(panel);
    cancelTweens(scrim);
    uiCtx.release(element);
    element.remove();
  }

  function popModal(entry: ModalEntry) {
    leaveModal(entry, () => {
      modalStack.pop();
      releaseModal(entry);
      const revealed = topModal();
      if (revealed && pendingEscapePops > 0) {
        pendingEscapePops--;
        popModal(revealed);
      } else if (!revealed && entry.spec.kind === 'esc-menu' && deps.diving) post({ action: 'resume' });
      render();
    });
  }

  function clearModalStack() {
    for (const entry of modalStack) releaseModal(entry);
    if (leavingHubMenu) {
      releaseModal(leavingHubMenu);
      leavingHubMenu = undefined;
    }
    modalStack.length = 0;
    pendingEscapePops = 0;
  }

  function replaceProfileModal(entry: ModalEntry, next: ModalSpec) {
    if (entry.element.dataset.modalPhase === 'leave') return;
    leaveModal(entry, () => {
      modalStack.pop();
      releaseModal(entry);
      pushModal(next);
    });
  }

  function renderLocalModals() {
    const hiddenFor3dPreview = deps.previewRequestPending || !!(deps.latestState?.gallery || deps.latestState?.roomLab);
    const showShowcase = deps.showcaseOpen && !hiddenFor3dPreview;
    const top = topModal();
    const modalVisible = !!top || !!leavingHubMenu;
    for (const entry of modalStack) entry.element.inert = entry !== top;
    if (leavingHubMenu) leavingHubMenu.element.inert = !!top;
    show('showcase', showShowcase);
    if (showShowcase) buildShowcase();
    show('modal-layer', modalVisible);

    const background = modalVisible || showShowcase || deps.loading;
    const start = deps.basePage === 'start' && (!deps.latestState || deps.latestState.screen === 'base');
    if (!deps.deferRouteRender) show('start-screen', start && !showShowcase && !hiddenFor3dPreview);
    for (const name of ['start-screen', 'hub', 'contracts', 'equipment', 'treasure', 'potential', 'prep', 'cockpit', 'dive', 'result'] as const) {
      const screen = slot(name);
      if (screen.inert !== background) screen.inert = background;
    }
    slot('showcase').inert = modalVisible || deps.loading;
    slot('modal-layer').inert = deps.loading;

    if (deps.latestState && deps.basePage === 'hub') {
      const { money, profile } = deps.latestState.company;
      const value = formatHubMoney(money);
      for (const node of shadow.querySelectorAll<HTMLElement>('[data-company-money]')) {
        if (node.textContent !== value) {
          const hadValue = node.textContent !== '';
          node.textContent = value;
          if (hadValue) animateHudValueHop(node, COLORS.accentCyan);
        }
      }
      syncHubProfile(uiCtx, shadow, profile);
      for (const entry of modalStack) {
        if (entry.spec.kind === 'diver-profile') syncDiverProfile(uiCtx, entry.panel, profile, money);
        if (entry.spec.kind === 'profile-details') syncProfileDetails(entry.panel, profile);
        entry.rewards?.sync(profile);
      }
    }
  }

  function handleAction(action: string, target: HTMLElement): boolean {
    const top = topModal();
    const data = target.dataset;
    if (top && action === 'confirm-abort') {
      const closing = [...modalStack];
      void Promise.all(closing.map(entry => leaveModal(entry))).then(results => {
        if (deps.disposed || !results.every(Boolean)) return;
        clearModalStack();
        post({ action: 'abort' });
        render();
      });
      return true;
    }
    if (top?.spec.kind === 'safety-confirm' && action === 'confirm-safety-store') {
      if (deps.latestState?.safetyBox?.item === null) deps.onBagItemRemoved?.(top.spec.index);
      post({ action: 'safety-store', index: top.spec.index });
      const underlying = modalStack.at(-2);
      if (underlying?.spec.kind === 'item-detail') {
        modalStack.splice(modalStack.length - 2, 1);
        releaseModal(underlying);
      }
      popModal(top);
      return true;
    }
    if (top?.spec.kind === 'item-detail' && action === 'drop') {
      deps.onBagItemRemoved?.(top.spec.index);
      post({ action: 'drop', index: top.spec.index });
      popModal(top);
      return true;
    }
    if (action === 'open-item-detail') {
      const index = Number(data.index);
      const item = deps.latestState?.bag.items[index];
      if (deps.diving && deps.latestState?.bagOpen && item) pushModal({ kind: 'item-detail', index, item });
      return true;
    }
    if (action === 'open-safety-confirm') {
      const index = top?.spec.kind === 'item-detail' ? top.spec.index : Number(data.index);
      const item = deps.latestState?.bag.items[index];
      if (deps.diving && deps.latestState?.bagOpen && deps.latestState.safetyBox !== null && item) {
        pushModal({ kind: 'safety-confirm', index });
      }
      return true;
    }
    const menuModal = MENU_MODALS.get(action);
    if (menuModal) {
      pushModal({ kind: menuModal });
      return true;
    }
    if (action === 'menu-exit-confirm') {
      win.close();
      pushModal({ kind: 'exit-browser' });
      return true;
    }
    if (action === 'menu-settings-save' || action === 'menu-settings-reset') {
      openUnfinished(action === 'menu-settings-save' ? '保存设置' : '重置设置');
      return true;
    }
    if (action === 'unfinished') {
      openUnfinished(data.feature, data.theme === 'dark' ? 'dark' : 'light');
      return true;
    }
    if (action === 'preview-confirm-light') {
      pushModal({ kind: 'confirm-light' });
      return true;
    }
    if (action === 'preview-confirm-dark') {
      pushModal({ kind: 'confirm-dark' });
      return true;
    }
    if (action === 'open-esc') {
      openPause();
      return true;
    }
    if (action === 'open-abort-confirm') {
      pushModal({ kind: 'abort-confirm' });
      return true;
    }
    if (action === 'close-modal') {
      if (top) popModal(top);
      return true;
    }
    if (action === 'open-profile' && deps.basePage === 'hub') {
      pushModal({ kind: 'diver-profile' });
      return true;
    }
    if (top?.spec.kind === 'potential-details') {
      if (action === 'potential-tab-levels' || action === 'potential-tab-skill') {
        const selected = action === 'potential-tab-levels' ? 'levels' : 'skill';
        for (const page of top.panel.querySelectorAll<HTMLElement>('[data-potential-tab]')) {
          page.hidden = page.dataset.potentialTab !== selected;
          if (!page.hidden) page.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
        }
      }
      return true;
    }
    if (top?.spec.kind === 'diver-profile') {
      if (action === 'profile-cover-menu-toggle') {
        const menu = top.panel.querySelector<HTMLElement>('.profile-cover-menu');
        if (menu) setCoverMenuOpen(top.panel, Boolean(menu.hidden));
      } else if (action === 'profile-edit') {
        setCoverMenuOpen(top.panel, false);
        const { field } = data;
        if (field === 'nickname' || field === 'signature' || field === 'avatarId') {
          profileAvatarDraft = deps.latestState!.company.profile.avatarId;
          pushModal({ kind: 'profile-editor', field });
        }
      } else if (action === 'profile-rewards') {
        setCoverMenuOpen(top.panel, false);
        replaceProfileModal(top, { kind: 'profile-rewards' });
      } else if (action === 'profile-details') {
        setCoverMenuOpen(top.panel, false);
        replaceProfileModal(top, { kind: 'profile-details' });
      }
      return true;
    }
    if (top?.spec.kind === 'profile-editor') {
      const { field } = top.spec;
      if (action === 'profile-avatar-select' && field === 'avatarId') {
        const id = DIVER_AVATAR_IDS.find(id => id === Number(data.avatarId));
        if (id !== undefined) {
          profileAvatarDraft = id;
          syncProfileAvatarEditor(uiCtx, top.panel, id);
        }
      } else if (action === 'profile-save') {
        if (field === 'avatarId') {
          post({ action: 'profile-update', avatarId: profileAvatarDraft });
        } else {
          const input = top.panel.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[name="${field}"]`)!;
          const value = input.value.trim();
          if (field === 'nickname' && !value) {
            input.focus();
            return true;
          }
          post({ action: 'profile-update', [field]: value });
        }
        popModal(top);
      }
      return true;
    }
    if (top?.spec.kind === 'profile-rewards' || top?.spec.kind === 'profile-details') {
      if (action === 'profile-back') {
        replaceProfileModal(top, { kind: 'diver-profile' });
      } else if (top.rewards) {
        if (action === 'profile-reward-page') top.rewards.page(Number(data.delta));
        else if (action === 'profile-reward-select') top.rewards.select(Number(data.level));
        else if (action === 'profile-claim') post({ action, level: Number(data.level) });
      }
      return true;
    }
    return false;
  }

  function escape(top: ModalEntry) {
    if (top.element.dataset.modalPhase === 'leave') {
      pendingEscapePops = Math.min(pendingEscapePops + 1, modalStack.length - 1);
    } else if (top.spec.kind === 'diver-profile' && setCoverMenuOpen(top.panel, false)) {
      return;
    } else if (top.spec.kind === 'profile-rewards' || top.spec.kind === 'profile-details') {
      replaceProfileModal(top, { kind: 'diver-profile' });
    } else popModal(top);
  }

  const onModalOutsideClick = (event: MouseEvent) => {
    const top = topModal();
    if (top?.spec.kind !== 'diver-profile' || top.element.dataset.modalPhase !== 'open') return;
    const target = event.target as { closest?: (selector: string) => Element | null } | null;
    if (target?.closest?.('.profile-cover-menu, .profile-cover-more')) return;
    setCoverMenuOpen(top.panel, false);
  };
  slot('modal-layer').addEventListener('click', onModalOutsideClick);

  function dispose() {
    slot('modal-layer').removeEventListener('click', onModalOutsideClick);
  }

  return {
    topModal, get leavingHubMenu() { return leavingHubMenu; },
    pushModal, leaveModal, clearModalStack, openPause, openUnfinished, renderLocalModals, handleAction, escape, dispose,
  };
}
