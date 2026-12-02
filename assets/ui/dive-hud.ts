import { COMBAT, ITEMS, RULES, type ItemId } from '../../src/data/config.ts';
import { type Point } from '../../src/data/ship.ts';
import { ZH, itemName, money } from '../../src/data/zh.ts';
import { SURGE_SPEC } from '../../src/logic/core-potential.ts';
import { nearbyGroundItems } from '../../src/logic/dive.ts';
import { popTopTimer, updateTopTimer, popDiveCash, popDivePlate, popProgressBar, popSquareSlot,
  popButton, popKeycap, popPanel, vectorPath } from './components.ts';
import { createDiveMinimap } from './dive-minimap.ts';
import { iconImg } from './pop-plate.ts';
import { TOOL_ICONS, ITEM_ICONS, PLACEHOLDERS, UI_ICONS } from './registry.ts';
import { COLORS, DIVE_COLORS, DIVE_HUD as hud, DIVE_PICKUP_QUALITY } from './tokens.ts';
import type { State, GuideView } from './guide-view.ts';

type DiveHudDeps = Pick<GuideView, 'uiCtx' | 'slot' | 'show' | 'rebuild' | 'text' | 'width' | 'el'>;
const toolsFallback = COMBAT.tools.map(id => ({ id, icon: id, name: ZH.tools[id] }));
const twoDigits = (n: number) => String(n).padStart(2, '0');

export function createDiveHud(deps: DiveHudDeps) {
  const { uiCtx, slot, show, rebuild, text, width, el } = deps;
  const renderMinimap = createDiveMinimap(deps);
  for (const name of ['open-bar', 'dive-tool-progress'] as const) {
    const meter = slot(name).querySelector<HTMLElement>('.dive-meter')!;
    popDivePlate(uiCtx, meter, hud.healthCut, COLORS.darkTrack, COLORS.darkCooldownStroke);
  }
  const timer = popTopTimer(uiCtx, '');
  slot('dive-timer').append(timer);
  let lastStamina: number | undefined;
  let staminaFlow: 'draining' | 'recovering' = 'draining';

  const stamina = slot('dive-stamina');
  const svg = uiCtx.doc.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${hud.staminaWidth} ${hud.staminaHeight}`);
  svg.setAttribute('overflow', 'visible');
  svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = vectorPath(hud.staminaPath, 'none', DIVE_COLORS.staminaTrack, hud.staminaTrack, 'round')
    + vectorPath(hud.staminaPath, 'none', COLORS.darkStroke, hud.staminaStroke, 'round')
    + vectorPath(hud.staminaFillPath, 'none', 'currentColor', hud.staminaFill, 'round');
  const staminaPaths = svg.querySelectorAll('path');
  const staminaOutline = staminaPaths[1];
  const staminaFill = staminaPaths[2] as SVGPathElement;
  staminaFill.setAttribute('pathLength', '1');
  stamina.append(svg);

  function renderStamina(s: State) {
    if (lastStamina !== undefined && s.stamina !== lastStamina) {
      staminaFlow = s.stamina < lastStamina ? 'draining' : 'recovering';
    }
    const visible = s.stamina < s.staminaMax - hud.staminaEpsilon;
    if (!visible) staminaFlow = 'draining';
    lastStamina = s.stamina;
    show('dive-stamina', visible);
    if (!visible) return;
    const ratio = Math.max(0, Math.min(1, s.stamina / s.staminaMax));
    stamina.dataset.flow = staminaFlow;
    stamina.dataset.exhausted = String(s.exhausted);
    staminaOutline.setAttribute('stroke', s.exhausted ? COLORS.accentMagenta : COLORS.darkStroke);
    stamina.setAttribute('role', 'meter');
    stamina.setAttribute('aria-label', s.exhausted ? '体力耗竭' : '体力');
    stamina.setAttribute('aria-valuemax', String(s.staminaMax));
    stamina.setAttribute('aria-valuenow', String(Math.round(s.stamina)));
    const hasFill = ratio > hud.staminaEpsilon;
    staminaFill.setAttribute('visibility', hasFill ? 'visible' : 'hidden');
    staminaFill.setAttribute('stroke-dasharray', hasFill ? `${ratio} 2` : '0 2');
    staminaFill.setAttribute('stroke-dashoffset', '0');
  }

  function warning(label: string, className: string): HTMLElement {
    return popDivePlate(uiCtx, el('div', 'dive-warning ' + className, label),
      hud.warningCut, COLORS.hazardYellow, COLORS.ink);
  }

  const lowDurability = slot('dive-low-durability');
  const alarm = warning('', 'dive-warning--durability');
  alarm.append(el('span', 'dive-warning-mark', '!'), uiCtx.doc.createTextNode(' 低耐久'));
  lowDurability.append(alarm);

  const addWing = (name: 'dive-potential' | 'dive-light' | 'dive-bag', key: string, renderKey: string,
    opts: Parameters<typeof popSquareSlot>[1]) => rebuild(name, renderKey, parent => {
    parent.append(popSquareSlot(uiCtx, { hudFace: 'wing', ...opts }), popKeycap(uiCtx, key));
  });

  function renderBottom(s: State) {
    const ratio = s.durability / s.maxDurability;
    const low = ratio <= hud.lowDurability;
    rebuild('dive-health', `${s.durability}|${s.maxDurability}`, parent => {
      parent.append(popProgressBar(uiCtx, { variant: 'health', ratio,
        badgeText: `${Math.ceil(s.durability)}/${Math.ceil(s.maxDurability)}` }));
    });
    show('dive-low-durability', low);

    const loadout = s.loadout ?? toolsFallback;
    const selected = s.loadout ? s.activeSlot : toolsFallback.findIndex(item => item.id === s.tool);
    const overweight = s.kg > s.capacityKg;
    const emptyHarpoon = loadout[selected]?.id === 'harpoon' && s.spears === 0;
    rebuild('dive-status', `${overweight}|${emptyHarpoon}`, parent => {
      if (overweight) parent.append(warning('超重', 'dive-warning--weight'));
      if (emptyHarpoon) parent.append(warning('无子弹', 'dive-warning--ammo'));
    });

    let toolsKey = `${selected}|${s.spears}|${s.kits}|${s.harpoonReloadRatio}`;
    for (let i = 0; i < hud.toolSlots; i++) {
      const item = loadout[i];
      toolsKey += `|${item ? `${item.id}:${item.icon}` : ''}`;
    }
    rebuild('dive-tools', toolsKey, parent => {
      for (let i = 0; i < hud.toolSlots; i++) {
        const item = loadout[i];
        const count = item?.id === 'harpoon' ? `${s.spears}/${COMBAT.harpoon.spears}`
          : item?.id === 'repair' ? `×${s.kits}` : undefined;
        parent.append(popSquareSlot(uiCtx, { size: 'hud', theme: 'dark',
          iconSrc: item ? TOOL_ICONS[item.icon as keyof typeof TOOL_ICONS] : undefined,
          label: item?.name, keycap: String(i + 1), selected: i === selected, countText: count,
          iconTint: i === selected ? COLORS.hazardYellow : COLORS.white,
          durabilityRatio: item?.id === 'harpoon' ? s.harpoonReloadRatio : undefined }));
      }
    });

    const equipped = s.potential.equippedActive === 'surge';
    const charges = s.surgeCharges ?? SURGE_SPEC.startingCharges;
    addWing('dive-potential', SURGE_SPEC.key, `${equipped}|${charges}`, {
      hudFace: equipped && charges > 0 ? 'ready' : 'wing',
      iconSrc: equipped ? UI_ICONS.potentialSkillBolt : undefined, label: '突飞猛进',
      iconTint: charges > 0 ? COLORS.ink : COLORS.darkCooldownStroke,
      countText: equipped ? `${charges}/${SURGE_SPEC.maxCharges}` : undefined,
      durabilityRatio: equipped ? charges / SURGE_SPEC.maxCharges : undefined,
    });
    const activeNv = !!s.nightVision;
    rebuild('dive-light', `${activeNv}`, parent => {
      const slotNode = popSquareSlot(uiCtx, {
        hudFace: 'wing',
        iconSrc: UI_ICONS.diveNightVision,
        label: activeNv ? '夜视仪' : '头灯',
        durabilityRatio: 1,
        dataset: { nightVision: String(activeNv) },
      });
      if (activeNv) {
        slotNode.querySelector('.pop-vector')?.remove();
        popDivePlate(uiCtx, slotNode, hud.slotCut, COLORS.ink, COLORS.hazardYellow);
      }
      parent.append(slotNode, popKeycap(uiCtx, 'N'));
    });
    const lightFill = slot('dive-light').querySelector<HTMLElement>('.pop-slot-bar-fill')!;
    const lightWidth = `${s.lightRatio * 100}%`;
    if (lightFill.style.width !== lightWidth) lightFill.style.width = lightWidth;
    addWing('dive-bag', 'I', 'bag', {
      iconSrc: UI_ICONS.backpack, label: '背包', action: 'toggle-bag',
    });
  }

  function pickupRow(item: State['ground'][number], selected: boolean, full: boolean) {
    const quality = DIVE_PICKUP_QUALITY[ITEMS[item.id].quality];
    const row = popDivePlate(uiCtx, el('div', 'dive-pickup-row'), hud.rowCut,
      selected ? COLORS.darkControl : DIVE_COLORS.pickupRow, selected ? COLORS.hazardYellow : DIVE_COLORS.pickupStroke, hud.rowStroke);
    row.dataset.selected = String(selected);
    const icon = iconImg(uiCtx, ITEM_ICONS[item.id], 'dive-pickup-icon');
    icon.style.borderColor = quality;
    const name = el('span', 'dive-pickup-name', itemName(item));
    name.style.color = quality;
    row.append(icon, name, el('span', 'dive-pickup-meta', `¥ ${money(item.price)}  ${item.kg} kg`));
    if (selected) {
      if (full) row.append(popDivePlate(uiCtx, el('span', 'dive-replacement', '自动替换'),
        hud.replacementCut, DIVE_COLORS.slotTrack, COLORS.ink, hud.rowStroke));
      row.append(popKeycap(uiCtx, 'F', 'yellow'));
    }
    return row;
  }

  let lastPickupCheck = '';

  function renderInteraction(s: State) {
    const target = s.target;
    const found = target?.type === 'container' ? s.containers.find(c => c.id === target.id) : undefined;
    const label = target?.type === 'boat' ? '撤离' : found && !found.opening.done ? '打开' : '';
    show('actions', !!label);
    rebuild('actions', label, parent => {
      if (label) parent.append(popKeycap(uiCtx, 'F', 'yellow'), el('span', '', label));
    });
    const opened = found?.opening;
    const opening = !!opened?.started && !opened.done;
    show('open-bar', opening);
    slot('open-bar').classList.toggle('is-opening', opening);
    width('open-fill', opening ? opened.progress : 0);
    show('dive-charge', s.spearCharge !== undefined);
    width('dive-charge-fill', s.spearCharge ?? 0);
    const tool = s.diveToolProgress;
    show('dive-tool-progress', tool !== undefined);
    slot('dive-tool-progress').classList.toggle('is-recovering', tool?.recovering === true);
    text('dive-tool-label', tool?.label ?? '');
    width('dive-tool-fill', tool?.ratio ?? 0);

    if (s.ground.length === 0) {
      show('dive-pickup', false);
      if (lastPickupCheck !== 'empty') {
        lastPickupCheck = 'empty';
        rebuild('dive-pickup', '', () => {});
      }
      return;
    }

    const targetItem = target?.type === 'item' ? target.id : null;
    const full = s.full || s.bag.items.length >= RULES.slots;
    const position = s.position as unknown as Point;
    let checkKey = `${position[0]}|${position[1]}|${position[2]}|${s.selectedPickupUid ?? ''}|${targetItem ?? ''}|${full ? 1 : 0}|${s.ground.length}`;
    for (let i = 0; i < s.ground.length; i++) {
      const g = s.ground[i];
      checkKey += `|${g.uid}:${g.pos[0]},${g.pos[1]},${g.pos[2]}`;
    }
    if (checkKey === lastPickupCheck) return;
    lastPickupCheck = checkKey;

    const nearby = nearbyGroundItems(s, position);
    const selectedUid = (s.selectedPickupUid && nearby.some(item => item.uid === s.selectedPickupUid))
      ? s.selectedPickupUid
      : (targetItem && nearby.some(item => item.uid === targetItem))
        ? targetItem
        : nearby[0]?.uid;
    const selectedIndex = selectedUid ? Math.max(0, nearby.findIndex(item => item.uid === selectedUid)) : 0;
    const maxStart = Math.max(0, nearby.length - hud.pickupRows);
    const start = Math.min(maxStart, Math.max(0, selectedIndex - hud.pickupRows + 1));
    const visible = nearby.slice(start, start + hud.pickupRows);
    show('dive-pickup', visible.length > 0);
    let renderKey = `${selectedUid ?? ''}|${full ? 1 : 0}`;
    for (let i = 0; i < visible.length; i++) {
      const item = visible[i];
      renderKey += `|${item.uid}:${item.id}:${item.price}:${item.kg}`;
    }
    rebuild('dive-pickup', visible.length ? renderKey : '', parent => {
      if (!visible.length) return;
      popDivePlate(uiCtx, parent, hud.pickupCut, COLORS.ink);
      const rows = el('div', 'dive-pickup-rows');
      rows.append(...visible.map(item => pickupRow(item, item.uid === selectedUid, full)));
      const all = popDivePlate(uiCtx, el('div', 'dive-take-all'), hud.rowCut, COLORS.hazardYellow, COLORS.ink);
      all.append(el('span', '', '全部拾取'), popKeycap(uiCtx, 'G'));
      parent.append(rows, all);
    });
  }

  function renderDive(s: State, firstPerson: boolean) {
    const seconds = Math.max(0, Math.ceil(s.oxygen));
    updateTopTimer(timer, `${twoDigits(Math.floor(seconds / 60))}:${twoDigits(seconds % 60)}`, s.oxygen <= RULES.warningSeconds);
    rebuild('dive-cash', String(s.value), parent => parent.append(popDiveCash(uiCtx, money(s.value))));
    renderBottom(s);
    renderStamina(s);
    renderMinimap(s);
    if (firstPerson) renderInteraction(s);
  }

  function renderInventory(s: State) {
    rebuild('bag-slots', JSON.stringify([s.bag.items, s.safetyBox]), parent => {
      for (let index = 0; index < RULES.slots; index++) {
        const item = s.bag.items[index];
        const label = item ? itemName(item) : '';
        const slot = popSquareSlot(uiCtx, { size: 'bag', iconSrc: item ? ITEM_ICONS[item.id] : undefined,
          label: s.safetyBox && item ? '存入备用安全箱：' + label : label,
          action: s.safetyBox && item ? 'safety-store' : undefined, dataset: { index: String(index) } });
        parent.append(slot);
      }
      if (s.safetyBox) {
        const item = s.safetyBox.item;
        const slot = popSquareSlot(uiCtx, { size: 'bag', iconSrc: item ? ITEM_ICONS[item.id] : undefined,
          label: item ? '取出' + itemName(item) : '备用安全箱', action: item ? 'safety-remove' : undefined });
        slot.title = '备用安全箱';
        parent.append(slot);
      }
    });
    text('bag-total', '¥ ' + money(s.value));
  }

  function renderResult(s: State) {
    const r = s.settlement;
    if (!r) return;
    const key = `${s.seed}|${r.outcome}|${r.failure}|${r.sales}|${r.items.length}`;
    rebuild('result-card', key, parent => {
      const ok = r.outcome === 'success';
      const title = ok ? ZH.success : r.failure === 'breach' ? '装备密封破损' : '氧气耗尽';
      const sub = ok ? 'EXTRACTION COMPLETE' : 'EMERGENCY RESCUE';
      const { root, body } = popPanel(uiCtx, {
        theme: 'light',
        shadow: 'cyan',
        title,
        subtitle: sub,
      });
      body.append(
        el('p', 'pop-confirm-heading', `带出总价值  ¥ ${money(r.sales)}`),
        el('p', 'pop-confirm-message', ok ? ZH.recovered : '你呼叫了紧急救援'),
      );
      const grid = el('div', 'showcase-row');
      for (const item of r.items) {
        grid.append(popSquareSlot(uiCtx, {
          size: ok ? 'result-success' : 'result-rescue',
          theme: 'light',
          iconSrc: ITEM_ICONS[item.id as ItemId],
          label: itemName(item),
        }));
      }
      const rankRow = el('p', 'pop-confirm-message', `LV0${PLACEHOLDERS.resultRank.fromLevel} → LV0${PLACEHOLDERS.resultRank.toLevel}  ${PLACEHOLDERS.resultRank.title}`);
      const footer = el('div', 'pop-confirm-footer');
      footer.append(popButton(uiCtx, { label: '继续', tier: 's', variant: 'primary', action: 'base' }));
      body.append(grid, rankRow, footer);
      parent.append(root);
    });
  }

  function renderHud(s: State | null, overlay: boolean) {
    const dive = s?.screen === 'dive';
    const resultScreen = s?.screen === 'result' && s.sceneMode === 'none';
    const firstPerson = !!(dive && s?.pointerLocked && !overlay && !s.pauseOpen);
    show('reticle', firstPerson);
    show('focus', firstPerson);
    show('prompt', !!(dive && s && !s.pointerLocked && !overlay && !s.pauseOpen));
    text('prompt', s?.sceneFailed ? '作业海域加载失败，请按 Esc 打开菜单'
      : dive && s?.enteredWater ? `${ZH.resume}  ${ZH.bagRunning}` : ZH.resume);

    const showCoach = dive && !!s?.coach && s.coach !== 'welcome' && !overlay;
    show('coach', showCoach);
    if (showCoach && s?.coach) {
      rebuild('coach-card', s.coach, parent => {
        const copy = ZH.coach[s.coach!];
        parent.append(
          el('div', 'coach-step', ZH.coachStep(s.coachIndex, s.coachTotal - 1)),
          el('div', 'coach-title', copy.title),
          el('div', 'coach-body', copy.body),
        );
      });
    }

    if (dive && s) {
      renderDive(s, firstPerson);
      if (s.bagOpen) renderInventory(s);
    }
    else {
      lastStamina = undefined;
      staminaFlow = 'draining';
      lastPickupCheck = '';
      if (resultScreen && s) renderResult(s);
    }
  }

  return { renderHud };
}
