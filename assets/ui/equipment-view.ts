import type { SoundId } from '../../src/data/sounds.ts';
import type { EquipmentId, RepairableEquipmentId } from '../../src/logic/equipment-bay.ts';
import { clearEquipmentDraft, renderEquipmentPage, type EquipmentPageActions, type EquipmentPageState } from './equipment-pages.ts';
import { MOTION, COLORS } from './tokens.ts';
import { tweenFrames, type TweenHandle } from './tween.ts';
import type { GuideView, State, BasePage } from './guide-view.ts';
import { waitForBackground } from './loading-flow.ts';

interface EquipmentViewDeps {
  readonly equipmentPage: EquipmentPageState;
  readonly basePage: BasePage;
  readonly spatialBusy: boolean;
  readonly spatialTarget: BasePage | null;
  backFromContractPage(): void;
  render(): void;
  post(message: Record<string, unknown>): void;
  cancelSpatialTransition(): void;
  clearRouteInlineStyles(route: 'equipment'): void;
}
type EquipmentView = Pick<GuideView, 'uiCtx' | 'slot' | 'rebuild' | 'animateHudValueHop' | 'reducedMotion'>;

export function createEquipmentView(view: EquipmentView, deps: EquipmentViewDeps) {
  const { uiCtx, slot, rebuild, animateHudValueHop, reducedMotion } = view;
  const { equipmentPage, render, post, backFromContractPage, cancelSpatialTransition, clearRouteInlineStyles } = deps;
  const playSfx = (id: SoundId) => (uiCtx as typeof uiCtx & { playSfx?: (id: SoundId) => void }).playSfx?.(id);
  let lastEquipmentHeaderMoney: number | null = null;
  const activeEquipmentTweens = new Set<TweenHandle>();
  let lastEquipmentTab: EquipmentPageState['tab'] | null = null;
  let lastEquipmentGear: {
    gearId: EquipmentId;
    levels: Record<EquipmentId, number>;
    ratios: Partial<Record<RepairableEquipmentId, number>>;
    autoRepair: boolean;
  } | null = null;
  let lastEquipmentCounts: { carried: number; stock: number; kits: number } | null = null;
  let lastPendingAction: 'upgrade' | 'repair' | 'buy' | null = null;
  let lastEquipmentCarried: { tab: EquipmentPageState['tab']; slots: (string | null)[] } | null = null;
  let lastEquipmentLoot: { tab: EquipmentPageState['tab']; keys: Set<string> } | null = null;
  function trackEquipmentTween(handle: TweenHandle): TweenHandle {
    activeEquipmentTweens.add(handle);
    void handle.finished.finally(() => activeEquipmentTweens.delete(handle));
    return handle;
  }

  function cancelEquipmentTweens(): void {
    for (const handle of [...activeEquipmentTweens]) {
      handle.cancel();
      activeEquipmentTweens.delete(handle);
    }
  }

  function resetEquipmentMotion(): void {
    cancelEquipmentTweens();
    lastEquipmentTab = null;
    lastEquipmentGear = null;
    lastEquipmentCounts = null;
    lastPendingAction = null;
    lastEquipmentCarried = null;
    lastEquipmentLoot = null;
  }

  function renderEquipment(base: boolean, s: State | null, preparing = false) {
    if (!preparing && (!base || deps.basePage !== 'equipment')) {
      clearEquipmentDraft(equipmentPage);
      resetEquipmentMotion();
      lastEquipmentHeaderMoney = null;
    }
    if (base && (preparing || deps.basePage === 'equipment') && s && !(deps.spatialBusy && deps.spatialTarget !== 'equipment')) {
      const bay = s.company.equipment;
      const actions: EquipmentPageActions = {
        back: backFromContractPage,
        redraw: render,
        upgrade: id => { lastPendingAction = 'upgrade'; post({ action: 'equipment-upgrade', id }); },
        repair: id => {
          lastPendingAction = 'repair';
          const action = id === 'portable' ? 'equipment-repair-portable' : id === 'goggles' ? 'equipment-repair-goggles' : 'equipment-repair';
          post({ action, id });
        },
        repairCarried: () => { lastPendingAction = 'repair'; post({ action: 'equipment-repair-carried' }); },
        autoRepair: enabled => { lastPendingAction = null; post({ action: 'equipment-auto-repair', enabled }); },
        buy: (pending, goggles) => { lastPendingAction = 'buy'; post({ action: 'equipment-buy', pending, goggles }); },
        equip: key => { lastPendingAction = null; post({ action: 'equipment-equip', key }); },
        unequip: slotIndex => { lastPendingAction = null; post({ action: 'equipment-unequip', slotIndex }); },
        move: (fromIndex, toIndex) => { lastPendingAction = null; post({ action: 'equipment-move', fromIndex, toIndex }); },
        sell: keys => { lastPendingAction = null; post({ action: 'equipment-sell', keys }); },
        sort: () => { lastPendingAction = null; post({ action: 'equipment-sort' }); },
      };
      const { bagScroll: _, moving: __, purchase: ___, ...selection } = equipmentPage;
      const nextKey = JSON.stringify([selection, bay]);
      const equipRoot = slot('equipment');
      const nextLevels = {} as Record<EquipmentId, number>;
      const nextRatios: Partial<Record<RepairableEquipmentId, number>> = {};
      for (const gear of bay.gear) {
        nextLevels[gear.id] = gear.level;
        if (gear.durabilityMax !== null && gear.durability !== null) {
          nextRatios[gear.id as RepairableEquipmentId] = Math.min(1, gear.durability / gear.durabilityMax);
        }
      }
      const nextGear = { gearId: equipmentPage.gearId, levels: nextLevels, ratios: nextRatios, autoRepair: bay.autoRepair };
      const nextCounts = { carried: bay.carried.filter(Boolean).length, stock: bay.stock.length, kits: bay.kitStock };
      const nextCarriedSlots = bay.carried.map((item, idx) => {
        const pending = equipmentPage.pending[idx];
        return pending !== null ? `pending:${pending}` : (item?.key ?? null);
      });
      const nextCarried = { tab: equipmentPage.tab, slots: nextCarriedSlots };
      const nextLoot = { tab: equipmentPage.tab, keys: new Set(equipmentPage.selectedLoot) };

      if (equipRoot.getAttribute('data-key') !== nextKey) {
        const wasVisible = !preparing && !equipRoot.hidden && lastEquipmentTab !== null;
        const prevMoney = lastEquipmentHeaderMoney;
        if (wasVisible && deps.spatialBusy && deps.spatialTarget === 'equipment') {
          cancelSpatialTransition();
          clearRouteInlineStyles('equipment');
          equipRoot.style.removeProperty('visibility');
        }
        const prevTab = lastEquipmentTab;
        const prevGear = lastEquipmentGear;
        const prevCounts = lastEquipmentCounts;
        const pendingAction = lastPendingAction;
        lastPendingAction = null;
        const prevCarried = lastEquipmentCarried;
        const prevLoot = lastEquipmentLoot;

        cancelEquipmentTweens();
        rebuild('equipment', nextKey, parent => {
          parent.append(renderEquipmentPage(uiCtx, bay, equipmentPage, actions));
        });

        lastEquipmentTab = equipmentPage.tab;
        lastEquipmentGear = nextGear;
        lastEquipmentCounts = nextCounts;
        lastEquipmentCarried = nextCarried;
        lastEquipmentLoot = nextLoot;
        lastEquipmentHeaderMoney = s.company.money;
        if (wasVisible && prevMoney !== null && s.company.money !== prevMoney) {
          const cashEl = equipRoot.querySelector<HTMLElement>('.contracts-cash .pop-cash-value');
          if (cashEl) animateHudValueHop(cashEl, COLORS.hazardYellow);
        }

        if (wasVisible && prevTab === equipmentPage.tab) {
          const upgraded = prevGear ? bay.gear.some(gear => gear.level > prevGear.levels[gear.id]) : false;
          const repaired = !upgraded && (
            (pendingAction === 'repair' && prevMoney !== null && s.company.money < prevMoney)
            || (prevGear ? bay.gear.some(gear => {
              if (gear.durabilityMax === null) return false;
              const id = gear.id as RepairableEquipmentId;
              const oldRatio = prevGear.ratios[id];
              const newRatio = nextRatios[id];
              return oldRatio !== undefined && newRatio !== undefined && newRatio > oldRatio;
            }) : false)
          );
          const bought = pendingAction === 'buy'
            && prevMoney !== null
            && prevCounts !== null
            && s.company.money < prevMoney
            && (nextCounts.carried > prevCounts.carried || nextCounts.stock > prevCounts.stock || nextCounts.kits > prevCounts.kits);
          if (upgraded) playSfx('ui-upgrade-done');
          else if (repaired) playSfx('ui-equip-repair');
          else if (bought) playSfx('ui-equip-buy');
        }

        if (wasVisible && !reducedMotion()) {
          if (prevTab !== equipmentPage.tab) {
            const { duration, easing, rightDelay, actionsDelay, actionsOffset } = MOTION.equipmentTabEnter;
            const slideTabSection = (selector: string, prop: 'margin-left' | 'margin-top', fromPx: number, delay: number) => {
              const target = equipRoot.querySelector<HTMLElement>(selector);
              if (!target) return;
              const end = { [prop]: '0px', opacity: '1' };
              const handle = trackEquipmentTween(tweenFrames(target, [prop, 'opacity'], [
                { [prop]: `${fromPx}px`, opacity: '0', easing },
                end,
              ], { channel: 'equipment-tab', duration, delay, end }));
              void handle.finished.then(completed => {
                if (!completed || !target.isConnected) return;
                target.style.removeProperty(prop);
                target.style.removeProperty('opacity');
              });
            };
            slideTabSection('.equipment-left', 'margin-left', -MOTION.equipmentTabOffset, 0);
            slideTabSection('.equipment-right', 'margin-left', MOTION.equipmentTabOffset, rightDelay);
            slideTabSection('.equipment-actions', 'margin-top', actionsOffset, actionsDelay);
          } else if (equipmentPage.tab === 'gear') {
            if (prevGear) {
              const { duration, easing } = MOTION.equipmentDurability;
              const animateMeter = (fill: HTMLElement | null, oldRatio: number, newRatio: number) => {
                if (!fill) return;
                const endWidth = `${newRatio * 100}%`;
                if (newRatio >= 1) fill.dataset.full = 'false';
                const handle = trackEquipmentTween(tweenFrames(fill, ['width'], [
                  { width: `${oldRatio * 100}%`, easing },
                  { width: endWidth },
                ], { channel: 'equipment-durability', duration, easing, end: { width: endWidth } }));
                void handle.finished.then(completed => {
                  if (completed && fill.isConnected) fill.dataset.full = String(newRatio >= 1);
                });
              };
              for (const gear of bay.gear) {
                if (gear.durabilityMax === null) continue;
                const id = gear.id as RepairableEquipmentId;
                const oldRatio = prevGear.ratios[id];
                const newRatio = nextRatios[id];
                if (oldRatio === undefined || newRatio === undefined || newRatio === oldRatio || newRatio <= 0) continue;
                animateMeter(
                  equipRoot.querySelector<HTMLElement>(`.equipment-gear-row[data-gear-id="${id}"] .equipment-durability-fill`),
                  oldRatio,
                  newRatio,
                );
                if (prevGear.gearId === equipmentPage.gearId && gear.id === equipmentPage.gearId) {
                  animateMeter(
                    equipRoot.querySelector<HTMLElement>('.equipment-details .equipment-durability-fill'),
                    oldRatio,
                    newRatio,
                  );
                }
              }
            }
            if (prevGear && prevGear.autoRepair !== bay.autoRepair) {
              const checkbox = equipRoot.querySelector<HTMLElement>('.equipment-auto-repair .equipment-checkbox');
              const mark = equipRoot.querySelector<HTMLElement>('.equipment-auto-repair .equipment-checkbox-mark');
              const timing = bay.autoRepair ? MOTION.equipmentCheckIn : MOTION.equipmentCheckOut;
              if (checkbox) {
                const endBg = bay.autoRepair ? COLORS.hazardYellow : COLORS.white;
                const fromBg = bay.autoRepair ? COLORS.white : COLORS.hazardYellow;
                const bgHandle = trackEquipmentTween(tweenFrames(checkbox, ['background-color'], [
                  { backgroundColor: fromBg, easing: timing.easing },
                  { backgroundColor: endBg },
                ], { channel: 'equipment-check', duration: timing.duration, easing: timing.easing, end: { 'background-color': endBg } }));
                void bgHandle.finished.then(completed => {
                  if (completed && checkbox.isConnected) checkbox.style.removeProperty('background-color');
                });
              }
              if (mark) {
                if (bay.autoRepair) {
                  const markHandle = trackEquipmentTween(tweenFrames(mark, ['transform', 'opacity'], [
                    { transform: 'scale(0.35)', opacity: '0', easing: timing.easing },
                    { offset: 0.65, transform: 'scale(1.16)', opacity: '1', easing: timing.easing },
                    { transform: 'scale(1)', opacity: '1' },
                  ], { channel: 'equipment-check', duration: timing.duration, end: { transform: 'scale(1)', opacity: '1' } }));
                  void markHandle.finished.then(completed => {
                    if (!completed || !mark.isConnected) return;
                    mark.style.removeProperty('transform');
                    mark.style.removeProperty('opacity');
                  });
                } else {
                  mark.style.setProperty('visibility', 'visible');
                  const markHandle = trackEquipmentTween(tweenFrames(mark, ['transform', 'opacity'], [
                    { transform: 'scale(1)', opacity: '1', easing: timing.easing },
                    { transform: 'scale(0.35)', opacity: '0' },
                  ], { channel: 'equipment-check', duration: timing.duration, end: { transform: 'scale(0.35)', opacity: '0' } }));
                  void markHandle.finished.then(() => {
                    if (!mark.isConnected) return;
                    mark.style.removeProperty('visibility');
                    mark.style.removeProperty('transform');
                    mark.style.removeProperty('opacity');
                  });
                }
              }
            }
          } else {
            if (prevCarried && prevCarried.tab === equipmentPage.tab) {
              const { duration, offset, easing } = MOTION.equipmentSlotPop;
              for (let i = 0; i < nextCarriedSlots.length; i++) {
                const prevSlotKey = prevCarried.slots[i];
                const nextSlotKey = nextCarriedSlots[i];
                if (!nextSlotKey || prevSlotKey === nextSlotKey) continue;
                if (prevSlotKey?.startsWith('pending:') && nextSlotKey === `product:${prevSlotKey.slice(8)}`) continue;
                const carrySlot = equipRoot.querySelector<HTMLElement>(`[data-carry-index="${i}"]`);
                if (!carrySlot) continue;
                const slotHandle = trackEquipmentTween(tweenFrames(carrySlot, ['margin-top', 'margin-bottom', 'opacity'], [
                  { marginTop: `${-offset}px`, marginBottom: `${offset}px`, opacity: '0.65', easing },
                  { marginTop: '0px', marginBottom: '0px', opacity: '1' },
                ], { channel: 'equipment-slot', duration, end: { 'margin-top': '0px', 'margin-bottom': '0px', opacity: '1' } }));
                void slotHandle.finished.then(completed => {
                  if (!completed || !carrySlot.isConnected) return;
                  carrySlot.style.removeProperty('margin-top');
                  carrySlot.style.removeProperty('margin-bottom');
                  carrySlot.style.removeProperty('opacity');
                });
                const slotIcon = carrySlot.querySelector<HTMLElement>('.pop-slot-icon');
                if (slotIcon) {
                  const iconHandle = trackEquipmentTween(tweenFrames(slotIcon, ['transform', 'opacity'], [
                    { transform: 'scale(0.72)', opacity: '0.4', easing },
                    { offset: 0.65, transform: 'scale(1.1)', opacity: '1', easing },
                    { transform: 'scale(1)', opacity: '1' },
                  ], { channel: 'equipment-slot-icon', duration, end: { transform: 'scale(1)', opacity: '1' } }));
                  void iconHandle.finished.then(completed => {
                    if (!completed || !slotIcon.isConnected) return;
                    slotIcon.style.removeProperty('transform');
                    slotIcon.style.removeProperty('opacity');
                  });
                }
              }
            }
            if (equipmentPage.tab === 'bag' && prevLoot && prevLoot.tab === 'bag') {
              const { duration, easing } = MOTION.equipmentLootToggle;
              for (const stockEl of equipRoot.querySelectorAll<HTMLElement>('.equipment-bag-grid [data-stock-key]')) {
                const key = stockEl.dataset.stockKey;
                if (!key) continue;
                const wasSelected = prevLoot.keys.has(key);
                const isSelected = nextLoot.keys.has(key);
                if (wasSelected === isSelected) continue;
                const glyph = stockEl.querySelector<HTMLElement>('.equipment-loot-glyph');
                if (glyph) {
                  const frames: Keyframe[] = isSelected
                    ? [{ transform: 'scale(1)', easing }, { offset: 0.55, transform: 'scale(1.12)', easing }, { transform: 'scale(1)' }]
                    : [{ transform: 'scale(0.9)', easing }, { transform: 'scale(1)' }];
                  const glyphHandle = trackEquipmentTween(tweenFrames(glyph, ['transform'], frames, {
                    channel: 'equipment-loot-glyph', duration, end: { transform: 'scale(1)' },
                  }));
                  void glyphHandle.finished.then(completed => {
                    if (completed && glyph.isConnected) glyph.style.removeProperty('transform');
                  });
                }
                if (isSelected) {
                  const check = stockEl.querySelector<HTMLElement>('.equipment-sale-check');
                  if (check) {
                    const checkHandle = trackEquipmentTween(tweenFrames(check, ['transform', 'opacity'], [
                      { transform: 'scale(0.35)', opacity: '0', easing },
                      { offset: 0.65, transform: 'scale(1.16)', opacity: '1', easing },
                      { transform: 'scale(1)', opacity: '1' },
                    ], { channel: 'equipment-loot-check', duration, end: { transform: 'scale(1)', opacity: '1' } }));
                    void checkHandle.finished.then(completed => {
                      if (!completed || !check.isConnected) return;
                      check.style.removeProperty('transform');
                      check.style.removeProperty('opacity');
                    });
                  }
                }
              }
            }
          }
        }
      } else if (lastEquipmentTab === null) {
        lastEquipmentTab = equipmentPage.tab;
        lastEquipmentGear = nextGear;
        lastEquipmentCounts = nextCounts;
        lastEquipmentCarried = nextCarried;
        lastEquipmentLoot = nextLoot;
        lastEquipmentHeaderMoney = s.company.money;
      }
    }
  }

  function prepareLobbyEquipment(s: State): void {
    const root = slot('equipment');
    const previousPage = root.firstElementChild;
    renderEquipment(true, s, true);
    if (root.firstElementChild === previousPage) return;
    uiCtx.refreshWithin(root);
    for (const img of root.querySelectorAll<HTMLImageElement>('img[src]')) void waitForBackground(img);
  }

  return { renderEquipment, prepareLobbyEquipment, resetEquipmentMotion, cancelEquipmentTweens };
}
