import type { SoundId } from '../../src/data/sounds.ts';
import { canUpgradePotential, type PotentialUpgradeRejection } from '../../src/logic/core-potential.ts';
import type { GuideView, State } from './guide-view.ts';
import { renderPotentialPage } from './potential-page.ts';
import type { SpatialRouterDeps } from './spatial-router.ts';

export function createPotentialFlow(
  view: Pick<GuideView, 'uiCtx' | 'slot' | 'rebuild'>,
  deps: Pick<SpatialRouterDeps, 'basePage' | 'latestState' | 'post' | 'pushModal' | 'render'>,
) {
  let focused = false;
  let lastSwimmerLevel: number | null = null;
  const playSfx = (id: SoundId) => (view.uiCtx as typeof view.uiCtx & { playSfx?: (id: SoundId) => void }).playSfx?.(id);

  function reject(result: PotentialUpgradeRejection) {
    if (deps.basePage === 'potential' && result.reason !== 'max-level') {
      deps.pushModal({ kind: 'potential-feedback', result });
    }
  }

  function handleAction(action: string): boolean {
    const state = deps.latestState;
    if (deps.basePage !== 'potential' || !state) return false;
    switch (action) {
      case 'potential-focus':
        focused = !focused;
        playSfx(focused ? 'force-field-004' : 'force-field-003');
        deps.render();
        return true;
      case 'potential-info':
        deps.pushModal({ kind: 'potential-info' });
        return true;
      case 'potential-details':
        if (focused) deps.pushModal({ kind: 'potential-details' });
        return true;
      case 'potential-equip':
        if (focused && state.potential.swimmerLevel > 0) deps.post({ action, id: 'swimmer' });
        return true;
      case 'potential-upgrade': {
        if (!focused) return true;
        const result = canUpgradePotential(state.company.money, state.potential, 'swimmer');
        if (result.ok) deps.post({ action, id: 'swimmer', fromLevel: state.potential.swimmerLevel });
        else reject(result);
        return true;
      }
      default:
        return false;
    }
  }

  function handleBack(): boolean {
    if (!focused) return false;
    focused = false;
    playSfx('force-field-003');
    deps.render();
    return true;
  }

  function render(base: boolean, state: State | null) {
    const slot = view.slot('potential');
    slot.hidden = !base || deps.basePage !== 'potential';
    if (slot.hidden || !state) {
      lastSwimmerLevel = null;
      return;
    }
    const { potential, company: { money } } = state;
    if (lastSwimmerLevel !== null && potential.swimmerLevel > lastSwimmerLevel) {
      playSfx('ui-upgrade-done');
    }
    lastSwimmerLevel = potential.swimmerLevel;
    const lobbyPreview = state.lobbyPreview === true || state.sceneMode === 'lobby';
    view.rebuild('potential', JSON.stringify([money, potential.swimmerLevel, potential.equippedActive, lobbyPreview]),
      root => root.append(renderPotentialPage(view.uiCtx, money, potential, lobbyPreview)));
    const page = slot.querySelector<HTMLElement>('.potential-page')!;
    const active = String(focused);
    if (page.dataset.focused !== active) {
      page.dataset.focused = active;
      const node = page.querySelector<HTMLElement>('[data-ui-action="potential-focus"]')!;
      node.setAttribute('aria-pressed', active);
      view.uiCtx.refresh(node);
      view.uiCtx.refresh(node.querySelector<HTMLElement>('.potential-icon')!);
    }
    page.querySelector<HTMLButtonElement>('.potential-info')!.disabled = focused;
    page.querySelector<HTMLElement>('.potential-detail')!.inert = !focused;
    view.slot('bg-layer').dataset.potentialFocused = active;
  }

  return { handleAction, handleBack, render, reject, reset: () => { focused = false; lastSwimmerLevel = null; } };
}
