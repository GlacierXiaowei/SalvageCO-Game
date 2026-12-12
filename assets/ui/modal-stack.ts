import { TUTORIAL_COPY as copy } from '../../src/data/tutorial-copy.ts';
import { ZH } from '../../src/data/zh.ts';
import { syncTutorialToggle } from './start-pages.ts';
import { RULES } from '../../src/data/config.ts';
import { DIVER_AVATAR_IDS } from '../../src/logic/diver-profile.ts';
import type { SettingsAudioControls, SettingsGraphicsControls } from './start-pages.ts';
import type { SoundId } from '../../src/data/sounds.ts';
import type { BasePage, GuideView, State } from './guide-view.ts';
import { formatHubMoney, syncHubProfile } from './hub-pages.ts';
import { ABORT_DIVE_TITLE, createModalContent, type ModalEntry, type ModalSpec } from './modal-content.ts';
import { describeLoadoutDetail } from './dive-inventory.ts';
import { leavePanelMotion, preparePanelEnter, resetPanelMotion, startPanelEnter } from './panel-motion.ts';
import { syncProfileDetails } from './profile-details-page.ts';
import { renderLevelRewards, syncDiverProfile, syncProfileAvatarEditor } from './profile-pages.ts';
import { COLORS } from './tokens.ts';
import { cancelTweens } from './tween.ts';

export type { ModalEntry, ModalSpec } from './modal-content.ts';

const MENU_MODALS = new Map<string, 'settings' | 'new' | 'exit' | 'hub-menu'>([
  ['menu-settings', 'settings'], ['menu-new', 'new'], ['menu-exit', 'exit'], ['hub-menu', 'hub-menu'],
]);

const DENY_MODAL_KINDS = new Set<ModalSpec['kind']>([
  'unfinished',
  'treasure-threshold',
  'contract-feedback',
  'loadout-feedback',
  'safety-full',
  'potential-feedback',
]);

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
  const playSfx = (id: SoundId) => (uiCtx as typeof uiCtx & { playSfx?: (id: SoundId) => void }).playSfx?.(id);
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

  function pushModal(spec: ModalSpec): boolean {
    const previous = topModal();
    if (previous && JSON.stringify(previous.spec) === JSON.stringify(spec)) return false;

    const element = el('div', 'modal-stack-entry pop-modal-host');
    const scrim = el('div', 'modal-stack-scrim');
    const rewards = spec.kind === 'profile-rewards' ? renderLevelRewards(uiCtx, deps.latestState!.company.profile) : undefined;
    const panel = spec.kind === 'profile-rewards' ? rewards!.root : buildModalPanel(spec, deps.latestState, profileAvatarDraft);
    const id = ++modalSequence;
    const motion = {
      host: element,
      motionTarget: panel,
      scrim,
      stageElement: slot('stage'),
    };
    const entry: ModalEntry = { id, spec, element, panel, scrim, motion, rewards };
    element.dataset.modalId = String(entry.id);
    if (panel.dataset.modalKind === 'confirm') element.dataset.modalKind = 'confirm';
    scrim.setAttribute('aria-hidden', 'true');
    element.append(scrim, panel);
    preparePanelEnter(motion);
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

    startPanelEnter(motion, {
      isDisposed: () => deps.disposed,
      reducedMotion,
      popMotion,
      onPinLand: () => playSfx('modal-pin-land'),
      onOpen() {
        if (entry.spec.kind === 'profile-editor' && entry.spec.field !== 'avatarId') {
          const input = panel.querySelector<HTMLInputElement | HTMLTextAreaElement>('.profile-editor-input');
          if (input) {
            input.focus();
            const end = input.value.length;
            input.setSelectionRange?.(end, end);
          }
        }
        if (!reducedMotion()) playProfileModalContentMotion(entry);
      },
    });
    if (DENY_MODAL_KINDS.has(spec.kind)) playSfx('ui-deny');
    return true;
  }

  function leaveModal(entry: ModalEntry, finish?: () => void): Promise<boolean> {
    const { panel } = entry;
    cancelProfileModalContentMotion(entry);
    const coverMenu = panel.querySelector<HTMLElement>('.profile-cover-menu');
    if (coverMenu) {
      cancelTweens(coverMenu);
      const menuShadow = coverMenu.querySelector<HTMLElement>(':scope > .pop-shadow');
      if (menuShadow) cancelTweens(menuShadow);
    }
    return leavePanelMotion(entry.motion, { reducedMotion, popMotion }, finish);
  }

  function releaseModal(entry: ModalEntry) {
    const { element, panel } = entry;
    cancelProfileModalContentMotion(entry);
    const coverMenu = panel.querySelector<HTMLElement>('.profile-cover-menu');
    if (coverMenu) {
      cancelTweens(coverMenu);
      const menuShadow = coverMenu.querySelector<HTMLElement>(':scope > .pop-shadow');
      if (menuShadow) cancelTweens(menuShadow);
    }
    resetPanelMotion(entry.motion, popMotion);
    uiCtx.release(element);
    element.remove();
  }

  function popModal(entry: ModalEntry) {
    if (entry.element.dataset.modalPhase === 'leave') return;
    playSfx('ui-modal-close');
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
    playSfx('ui-modal-close');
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

    const settings = topModal();
    if (settings?.spec.kind === 'settings' && deps.latestState) {
      syncTutorialToggle(uiCtx, settings.panel.querySelector('.start-setting-sync')!, deps.latestState.tutorialFlow.skipTutorial);
    }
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
    if (action === 'set-skip-tutorial' && top?.spec.kind === 'settings') {
      const flow = deps.latestState!.tutorialFlow;
      if (flow.canEditSkipTutorial) {
        deps.post({ action, value: !flow.skipTutorial });
      } else {
        pushModal({ kind: 'tutorial-notice', title: copy.skip, message: copy.locked, theme: deps.diving ? 'dark' : 'light' });
      }
      return true;
    }
    if (action === 'drop' && deps.latestState?.tutorialFlow.isTutorialDive) {
      pushModal({ kind: 'tutorial-notice', title: ZH.drop, message: copy.discard, theme: 'dark' });
      return true;
    }
    if (top && action === 'confirm-abort') {
      const closing = [...modalStack];
      playSfx('ui-modal-close');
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
      playSfx('ui-confirm');
      post({ action: 'safety-store', index: top.spec.index });
      const underlying = modalStack.at(-2);
      if (underlying?.spec.kind === 'item-detail') {
        modalStack.splice(modalStack.length - 2, 1);
        releaseModal(underlying);
      }
      popModal(top);
      return true;
    }
    if (top?.spec.kind === 'item-detail' && action === 'inspect-item') {
      post({ action: 'inspect-item', index: top.spec.index });
      popModal(top);
      return true;
    }
    if (top?.spec.kind === 'tool-detail' && action === 'inspect-tool') {
      post({ action: 'inspect-tool', index: top.spec.detail.index });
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
      if (deps.diving && deps.latestState?.bagOpen && item) {
        pushModal({ kind: 'item-detail', index, item });
        if (deps.latestState.tutorialFlow.isTutorialDive) post({ action: 'tutorial-select-loot', index });
      }
      return true;
    }
    if (action === 'open-tool-detail') {
      const index = Number(data.loadoutIndex);
      const detail = deps.latestState ? describeLoadoutDetail(deps.latestState, index) : null;
      if (deps.diving && deps.latestState?.bagOpen && detail) pushModal({ kind: 'tool-detail', detail });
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
    if (action === 'safety-remove') {
      if (!deps.diving || !deps.latestState?.bagOpen || !deps.latestState.safetyBox?.item) return true;
      if (deps.latestState.bag.items.length >= RULES.slots) {
        pushModal({ kind: 'safety-full' });
        return true;
      }
      post({ action: 'safety-remove' });
      return true;
    }
    const menuModal = MENU_MODALS.get(action);
    if (menuModal) {
      pushModal({ kind: menuModal });
      return true;
    }
    if (action === 'menu-settings-reset' && top?.spec.kind === 'settings') {
      pushModal({ kind: 'settings-reset' });
      return true;
    }
    if (action === 'menu-settings-reset-confirm' && top?.spec.kind === 'settings-reset') {
      const settingsCtx = uiCtx as typeof uiCtx & {
        audioControls: SettingsAudioControls;
        graphicsControls?: SettingsGraphicsControls;
      };
      settingsCtx.audioControls.reset();
      settingsCtx.graphicsControls?.reset();
      modalStack.at(-2)?.panel.querySelectorAll('.start-setting-field, .start-setting-segmented').forEach(field => {
        const event = field.ownerDocument.createEvent('Event');
        event.initEvent('settings-reset', false, false);
        field.dispatchEvent(event);
      });
      popModal(top);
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
      if (deps.latestState?.tutorialFlow.isTutorialDive) {
        pushModal({ kind: 'tutorial-notice', title: ABORT_DIVE_TITLE, message: '正在新手教学中，不可直接放弃', theme: 'dark' });
      } else {
        pushModal({ kind: 'abort-confirm' });
      }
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
        const targetPage = top.panel.querySelector<HTMLElement>(`[data-potential-tab="${selected}"]`);
        if (targetPage?.hidden) {
          for (const page of top.panel.querySelectorAll<HTMLElement>('[data-potential-tab]')) {
            page.hidden = page.dataset.potentialTab !== selected;
            if (!page.hidden) page.querySelector<HTMLButtonElement>('[aria-pressed="true"]')?.focus();
          }
          (uiCtx as typeof uiCtx & { playSfx?: (id: SoundId) => void }).playSfx?.('book-flip-2');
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
        else if (action === 'profile-claim') {
          playSfx('ui-confirm');
          post({ action, level: Number(data.level) });
        }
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
