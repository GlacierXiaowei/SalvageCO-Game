import { ammoLabel } from '../../src/logic/combat-sandbox.ts';
import { packRounds, SHELL_PACK } from '../../src/logic/shell-packs.ts';
import { mineCount } from '../../src/logic/consumable-slots.ts';
import { ARSENAL } from '../../src/data/combat-arsenal.ts';
import { COMBAT, ITEMS, RULES } from '../../src/data/config.ts';
import { type Point } from '../../src/data/ship.ts';
import { ZH, itemName, money } from '../../src/data/zh.ts';
import { SURGE_SPEC } from '../../src/logic/core-potential.ts';
import { defaultPickupItem, nearbyGroundItems } from '../../src/logic/dive.ts';
import { creditAmount, popTopTimer, updateTopTimer, popDiveCash, popDivePlate, popProgressBar, popSquareSlot,
  popKeycap, vectorPath } from './components.ts';
import { createDiveInventory } from './dive-inventory.ts';
import { createDiveMinimap, projectWaypoint } from './dive-minimap.ts';
import { createDiveExploreMap } from './dive-explore-map.ts';
import { createDiveMapFog } from './dive-map-fog.ts';
import type { PopMotionController } from './pop-motion.ts';
import { iconImg } from './pop-plate.ts';
import { lootIcon, toolIcon, TOOL_ICONS, UI_ICONS } from './registry.ts';
import { COLORS, DIVE_COLORS, DIVE_HUD as hud, DIVE_PICKUP_QUALITY, RESULT_MOTION, STAGE } from './tokens.ts';
import type { State, GuideView } from './guide-view.ts';
import { tweenFrames, type TweenHandle } from './tween.ts';

type DiveHudDeps = Pick<GuideView, 'uiCtx' | 'slot' | 'show' | 'rebuild' | 'text' | 'width' | 'el'> & {
  readonly popMotion?: PopMotionController;
  readonly reducedMotion?: () => boolean;
  readonly isDisposed?: () => boolean;
  readonly onOpenSafetyConfirm?: (index: number) => void;
  readonly onSwapLoadout?: (from: number, to: number) => void;
};
const toolsFallback = COMBAT.tools.map(id => ({ id, icon: id, name: ZH.tools[id] }));
const twoDigits = (n: number) => String(n).padStart(2, '0');

export function syncHurtFlash(el: HTMLElement, hurtAt: number, time: number, lastHurtAt: number): number {
  if (hurtAt === lastHurtAt) return lastHurtAt;
  el.classList.remove('active');
  if (hurtAt > lastHurtAt && time - hurtAt < 0.3) {
    void el.offsetWidth;
    el.classList.add('active');
  }
  return hurtAt;
}

export function createHitmark(el: HTMLElement) {
  let lastMarkAt = -10;
  const clear = () => el.classList.remove('active', 'shell', 'kill');
  el.addEventListener('animationend', clear);
  return {
    sync(visible: boolean, markAt?: number, time?: number, mark?: string) {
      if (!visible) clear();
      if (markAt === undefined || time === undefined || markAt === lastMarkAt) return;
      if (visible && markAt > lastMarkAt && time - markAt < 0.3) {
        clear();
        void el.offsetWidth;
        if (mark && mark !== 'flesh') el.classList.add(mark);
        el.classList.add('active');
      }
      lastMarkAt = markAt;
    },
    reset() {
      lastMarkAt = -10;
      clear();
    },
  };
}

export function createDiveHud(deps: DiveHudDeps) {
  const { uiCtx, slot, show, rebuild, text, width, el } = deps;
  const fog = createDiveMapFog(uiCtx.doc, uiCtx.resolveUrl, () => deps.isDisposed?.() ?? false);
  const renderMinimap = createDiveMinimap(deps, fog);
  const renderExploreMap = createDiveExploreMap(deps, fog);
  const inventory = createDiveInventory(deps);
  for (const name of ['open-bar', 'dive-tool-progress'] as const) {
    const meter = slot(name).querySelector<HTMLElement>('.dive-meter')!;
    popDivePlate(uiCtx, meter, hud.healthCut, COLORS.darkTrack, COLORS.darkCooldownStroke);
  }
  const openLabel = slot('open-bar').querySelector<HTMLElement>('.dive-meter-label')!;
  const timer = popTopTimer(uiCtx, '');
  slot('dive-timer').append(timer);
  let lastStamina: number | undefined;
  let staminaFlow: 'draining' | 'recovering' = 'draining';
  const hitmark = createHitmark(slot('dive-hitmark'));
  let lastHurtAt = -10;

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
    const emptyHarpoon = loadout[selected]?.id === 'harpoon' && s.spears === 0 || loadout[selected]?.id === 'shotgun' && s.shotgunMag + s.shotgunReserve === 0;
    rebuild('dive-status', `${overweight}|${emptyHarpoon}`, parent => {
      if (overweight) parent.append(warning('超重', 'dive-warning--weight'));
      if (emptyHarpoon) parent.append(warning('无子弹', 'dive-warning--ammo'));
    });

    let toolsKey = `${selected}|${s.spears}|${s.kits}|${s.harpoonMag}|${s.harpoonReserve}|${s.shotgunMag}|${s.shotgunReserve}|${s.mines}|${s.sawRatio}`;
    for (let i = 0; i < hud.toolSlots; i++) {
      const item = loadout[i];
      toolsKey += `|${item ? `${item.id}:${item.icon}:${item.name}:${s.loadout?.[i]?.durabilityRatio}` : ''}`;
    }
    rebuild('dive-tools', toolsKey, parent => {
      for (let i = 0; i < hud.toolSlots; i++) {
        const item = loadout[i];
        const count = item?.id === 'harpoon' ? ammoLabel(s.harpoonMag, s.harpoonReserve)
          : item?.id === 'shockMine' ? `×${s.loadout ? mineCount(s.loadout[i]?.key ?? null) : s.mines}` : item?.id === 'shotgun' ? ammoLabel(s.shotgunMag, s.shotgunReserve)
          : item?.id === SHELL_PACK ? String(packRounds(s.loadout![i]!.key)) : undefined;
        const durabilityRatio = item?.id === 'goggles' ? s.nightVisionRatio
          : item?.id === 'saw' ? s.sawRatio
          : item?.id === 'crowbar' ? s.loadout?.[i]?.durabilityRatio
          : item?.id === 'repair' ? (s.loadout ? s.loadout[i]?.durabilityRatio : s.kits / ARSENAL.repair.capacity)
          : undefined;
        parent.append(popSquareSlot(uiCtx, { size: 'hud', theme: 'dark',
          iconSrc: item ? toolIcon(item) : undefined,
          label: item?.name, keycap: String(i + 1), selected: i === selected, countText: count,
          iconTint: i === selected ? COLORS.hazardYellow : COLORS.white,
          durabilityRatio }));
      }
    });

    show('dive-potential', s.surge !== null);
    if (s.surge) {
      const { charges, progress } = s.surge;
      addWing('dive-potential', SURGE_SPEC.key, String(charges), {
        hudFace: charges > 0 ? 'ready' : 'wing',
        iconSrc: UI_ICONS.potentialSkillBolt, label: '突飞猛进',
        iconTint: charges > 0 ? COLORS.ink : COLORS.darkCooldownStroke,
        countText: `${charges}/${SURGE_SPEC.maxCharges}`,
        durabilityRatio: 1,
      });
      const fill = slot('dive-potential').querySelector<HTMLElement>('.pop-slot-bar-fill')!;
      fill.style.width = (charges === SURGE_SPEC.maxCharges ? 1 : progress) * 100 + '%';
    }
    const activeNv = Boolean(s.nightVisionActive ?? s.nightVision);
    const hasNv = s.hasNightVision;
    rebuild('dive-light', `${activeNv}|${hasNv}`, parent => {
      const slotNode = popSquareSlot(uiCtx, {
        hudFace: 'wing',
        iconSrc: activeNv ? UI_ICONS.diveNightVision : TOOL_ICONS.helmetLight,
        iconTint: activeNv ? undefined : COLORS.white,
        label: activeNv ? '夜视仪' : '头灯',
        durabilityRatio: 1,
        dataset: { nightVision: String(activeNv) },
      });
      if (activeNv) {
        slotNode.querySelector('.pop-vector')?.remove();
        popDivePlate(uiCtx, slotNode, hud.slotCut, COLORS.ink, COLORS.hazardYellow);
      }
      parent.append(slotNode);
      if (hasNv || activeNv) parent.append(popKeycap(uiCtx, 'N'));
    });
    const lightFill = slot('dive-light').querySelector<HTMLElement>('.pop-slot-bar-fill')!;
    const lightRatio = Math.max(0, Math.min(1, activeNv ? (s.nightVisionRatio ?? s.lightRatio) : s.lightRatio));
    const lightWidth = `${lightRatio * 100}%`;
    if (lightFill.style.width !== lightWidth) lightFill.style.width = lightWidth;
    addWing('dive-bag', 'I', 'bag', {
      iconSrc: UI_ICONS.backpack, label: '背包', action: 'toggle-bag',
    });
  }

  function pickupRow(item: State['ground'][number], selected: boolean, canReplace: boolean) {
    const quality = DIVE_PICKUP_QUALITY[ITEMS[item.id].quality];
    const row = popDivePlate(uiCtx, el('div', 'dive-pickup-row'), hud.rowCut,
      selected ? COLORS.darkControl : DIVE_COLORS.pickupRow, selected ? COLORS.hazardYellow : DIVE_COLORS.pickupStroke, hud.rowStroke);
    row.dataset.selected = String(selected);
    const icon = el('span', 'dive-pickup-icon');
    icon.append(iconImg(uiCtx, lootIcon(item), 'dive-pickup-photo'));
    const name = el('span', 'dive-pickup-name', itemName(item));
    name.style.color = quality;
    const meta = el('span', 'dive-pickup-meta');
    meta.append(creditAmount(uiCtx, money(item.price), 'light'), `  ${item.kg} kg`);
    row.append(icon, name, meta);
    if (selected) {
      if (canReplace) row.append(popDivePlate(uiCtx, el('span', 'dive-replacement', '自动替换'),
        hud.replacementCut, DIVE_COLORS.slotTrack, COLORS.ink, hud.rowStroke));
      row.append(popKeycap(uiCtx, 'F', 'yellow'));
    }
    return row;
  }

  let lastPickupCheck = '';

  function renderInteraction(s: State) {
    const target = s.target;
    const found = target?.type === 'container' ? s.containers.find(c => c.id === target.id) : undefined;
    const door = target?.type === 'red-door' ? s.redDoors?.find(door => door.id === target.id) : undefined;
    const label = target?.type === 'boat' ? '撤离' : door?.locked || (found && !found.opening.done) ? '打开' : '';
    show('actions', !!label);
    rebuild('actions', label, parent => {
      if (label) parent.append(popKeycap(uiCtx, 'F', 'yellow'), el('span', '', label));
    });
    const opened = door?.opening ?? found?.opening;
    const opening = !!opened?.started && !opened.done;
    show('open-bar', opening);
    if (opening) openLabel.textContent = door ? '撬开红门' : '打开宝箱';
    slot('open-bar').classList.toggle('is-opening', opening);
    width('open-fill', opening ? opened.progress : 0);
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

    const bagFull = s.bag.items.length >= RULES.slots;
    let cheapestBagPrice = Infinity;
    if (bagFull) {
      for (const bagItem of s.bag.items) {
        if (bagItem.price < cheapestBagPrice) cheapestBagPrice = bagItem.price;
      }
    }
    const position = s.position as unknown as Point;
    let checkKey = `${position[0]}|${position[1]}|${position[2]}|${s.selectedPickupUid ?? ''}|${s.nearbyPickupUids?.join(',') ?? ''}|${bagFull ? cheapestBagPrice : -1}|${s.ground.length}`;
    for (let i = 0; i < s.ground.length; i++) {
      const g = s.ground[i];
      checkKey += `|${g.uid}:${g.price}:${g.pos[0]},${g.pos[1]},${g.pos[2]}`;
    }
    if (checkKey === lastPickupCheck) return;
    lastPickupCheck = checkKey;

    const nearby = nearbyGroundItems(s, position);
    const selectedItem = (s.selectedPickupUid
      ? nearby.find(item => item.uid === s.selectedPickupUid)
      : undefined) ?? defaultPickupItem(nearby, item => item.price);
    const selectedUid = selectedItem?.uid;
    const canReplace = bagFull && selectedItem !== undefined && selectedItem.price > cheapestBagPrice;
    const selectedIndex = selectedUid ? Math.max(0, nearby.findIndex(item => item.uid === selectedUid)) : 0;
    const maxStart = Math.max(0, nearby.length - hud.pickupRows);
    const start = Math.min(maxStart, Math.max(0, selectedIndex - hud.pickupRows + 1));
    const visible = nearby.slice(start, start + hud.pickupRows);
    show('dive-pickup', visible.length > 0);
    let renderKey = `${selectedUid ?? ''}|${canReplace ? 1 : 0}`;
    for (let i = 0; i < visible.length; i++) {
      const item = visible[i];
      renderKey += `|${item.uid}:${item.id}:${item.price}:${item.kg}`;
    }
    rebuild('dive-pickup', visible.length ? renderKey : '', parent => {
      if (!visible.length) return;
      popDivePlate(uiCtx, parent, hud.pickupCut, COLORS.ink);
      const rows = el('div', 'dive-pickup-rows');
      rows.append(...visible.map(item => pickupRow(item, item.uid === selectedUid, canReplace)));
      const all = popDivePlate(uiCtx, el('div', 'dive-take-all'), hud.rowCut, COLORS.hazardYellow, COLORS.ink);
      all.append(el('span', '', '全部拾取'), popKeycap(uiCtx, 'G'));
      parent.append(rows, all);
    });
  }

  function renderWaypoints(s: State) {
    const waypoints = s.waypoints;
    if (!waypoints || waypoints.length === 0) {
      show('dive-waypoints', false);
      return;
    }
    show('dive-waypoints', true);
    const layer = slot('dive-waypoints');
    const children: HTMLElement[] = [];
    for (const wp of waypoints) {
      const proj = projectWaypoint(s, wp.pos, STAGE);
      const node = el('div', 'dive-waypoint');
      const clampedX = Math.round(Math.max(80, Math.min(STAGE.width - 80, proj.x)));
      const clampedY = Math.round(Math.max(60, Math.min(STAGE.height - 90, proj.y)));
      node.style.left = `${clampedX}px`;
      node.style.top = `${clampedY}px`;
      node.dataset.offscreen = String(proj.offScreen);
      const pip = el('span', 'dive-waypoint-pip');
      const tag = el('span', 'dive-waypoint-tag');
      if (wp.label) tag.append(el('span', '', `${wp.label} `));
      tag.append(el('span', 'dive-waypoint-dist', `${Math.round(proj.distance)}m`));
      node.append(pip, tag);
      children.push(node);
    }
    layer.replaceChildren(...children);
  }

  function renderDive(s: State, firstPerson: boolean) {
    const seconds = Math.max(0, Math.ceil(s.oxygen));
    updateTopTimer(timer, `${twoDigits(Math.floor(seconds / 60))}:${twoDigits(seconds % 60)}`, s.oxygen <= RULES.warningSeconds);
    rebuild('dive-cash', String(s.value), parent => parent.append(popDiveCash(uiCtx, money(s.value))));
    renderBottom(s);
    renderStamina(s);
    renderMinimap(s);
    renderWaypoints(s);
    if (firstPerson) renderInteraction(s);
  }

  function renderAim(s: Pick<State, 'safe' | 'spearCharge' | 'markAt' | 'mark' | 'combatTime'> | null, aiming: boolean) {
    const visible = aiming && !s?.safe;
    show('reticle', visible);
    show('dive-charge', visible && s?.spearCharge !== undefined);
    width('dive-charge-fill', s?.spearCharge ?? 0);
    if (s) hitmark.sync(visible, s.markAt, s.combatTime, s.mark);
    else hitmark.reset();
  }

  function renderPrompt(visible: boolean, label: string) {
    show('prompt', visible);
    if (!visible) return;
    rebuild('prompt', label, parent => {
      popDivePlate(uiCtx, parent, hud.promptCut, COLORS.darkControl, COLORS.darkStroke, hud.promptStroke);
      parent.append(el('span', 'prompt-label', label));
    });
  }

  const diveRoot = slot('dive');
  const exitHandles = new Set<TweenHandle>();
  const exitNodes = new Set<HTMLElement>();
  let exiting = false;
  let exitRunId = 0;

  const HUD_EXIT_GROUPS: readonly {
    selector: string;
    prop: 'margin-top' | 'margin-left';
    offset: number;
    duration: number;
  }[] = [
    { selector: '.dive-minimap, .dive-timer, .dive-cash, .dive-exit-arrow', prop: 'margin-top', offset: RESULT_MOTION.hudTopExitOffset, duration: RESULT_MOTION.hudExitMs },
    { selector: '.dive-health, .dive-tools, .dive-status, .dive-low-durability, .dive-wing', prop: 'margin-top', offset: RESULT_MOTION.hudBottomExitOffset, duration: RESULT_MOTION.hudExitMs },
    { selector: '.dive-action, .dive-stamina, .dive-pickup, .dive-open .dive-meter, .dive-open .dive-meter-label, .dive-tool-progress .dive-meter, .dive-tool-progress .dive-meter-label', prop: 'margin-left', offset: RESULT_MOTION.hudCenterExitOffset, duration: RESULT_MOTION.hudCenterExitMs },
  ];

  function clearExitState() {
    exitRunId++;
    for (const handle of [...exitHandles]) handle.cancel();
    exitHandles.clear();
    for (const node of exitNodes) {
      node.style.removeProperty('margin-top');
      node.style.removeProperty('margin-left');
      node.style.removeProperty('opacity');
    }
    exitNodes.clear();
    delete diveRoot.dataset.hudExiting;
    exiting = false;
  }

  function hideCenterSlots() {
    for (const name of ['reticle', 'focus', 'dive-stamina', 'dive-pickup', 'actions', 'open-bar', 'dive-charge', 'dive-tool-progress', 'inventory'] as const) {
      show(name, false);
    }
  }

  function startExit(onDone: () => void) {
    inventory.cancelMotion(true);
    if (deps.reducedMotion?.()) {
      clearExitState();
      hideCenterSlots();
      onDone();
      return;
    }
    clearExitState();
    exiting = true;
    const runId = exitRunId;
    diveRoot.dataset.hudExiting = 'true';
    show('prompt', false);
    show('inventory', false);
    for (const group of HUD_EXIT_GROUPS) {
      const camel = group.prop === 'margin-top' ? 'marginTop' : 'marginLeft';
      const nodes = [...diveRoot.querySelectorAll<HTMLElement>(group.selector)];
      if (group.prop === 'margin-left') nodes.push(slot('reticle'), slot('dive-charge'));
      for (const node of nodes) {
        if (node.hidden) continue;
        exitNodes.add(node);
        const handle = tweenFrames(node, [group.prop, 'opacity'], [
          { [camel]: '0px', opacity: '1', easing: RESULT_MOTION.exitEasing },
          { [camel]: `${group.offset}px`, opacity: '0' },
        ], {
          channel: 'dive-hud-exit',
          duration: group.duration,
          end: { [group.prop]: `${group.offset}px`, opacity: '0' },
        });
        exitHandles.add(handle);
      }
    }
    if (exitHandles.size === 0) {
      clearExitState();
      hideCenterSlots();
      onDone();
      return;
    }
    void Promise.all([...exitHandles].map(handle => handle.finished)).then(() => {
      if (runId !== exitRunId) return;
      clearExitState();
      hideCenterSlots();
      onDone();
    });
  }

  function renderHud(s: State | null, overlay: boolean) {
    const dive = s?.screen === 'dive';
    if (s && (dive || exiting)) lastHurtAt = syncHurtFlash(slot('hurt'), s.hurtAt, s.combatTime, lastHurtAt);
    else lastHurtAt = syncHurtFlash(slot('hurt'), -10, 0, lastHurtAt);
    if (!dive) renderMinimap(null);
    const mapState = dive && s.mapOpen ? s : null;
    renderExploreMap(mapState);
    if (dive && exiting) clearExitState();
    if (!dive && exiting) {
      renderPrompt(false, '');
      return;
    }
    const firstPerson = !!(dive && s.phase === 'playing' && s.pointerLocked && !overlay && !mapState && !s.pauseOpen);
    renderAim(dive ? s : null, firstPerson);
    show('focus', firstPerson);
    const redDoorPrompt = firstPerson ? s.redDoorPrompt : null;
    renderPrompt(!!redDoorPrompt || !!(dive && s.phase === 'playing' && !s.pointerLocked && !overlay && !mapState && !s.pauseOpen),
      redDoorPrompt ?? (s?.sceneFailed ? '作业海域加载失败，请按 Esc 打开菜单' : ZH.resume));

    if (dive && s) {
      renderDive(s, firstPerson);
      inventory.sync(s, s.bagOpen);
    }
    else {
      inventory.sync(null, false);
      lastStamina = undefined;
      staminaFlow = 'draining';
      hitmark.reset();
      lastPickupCheck = '';
    }
  }

  return {
    renderHud,
    renderAim,
    resetAttempt: () => {
      inventory.sync(null, false);
      lastStamina = undefined;
      staminaFlow = 'draining';
      lastPickupCheck = '';
      lastHurtAt = -10;
      hitmark.reset();
      slot('hurt').classList.remove('active');
    },
    renderPrompt,
    startExit,
    cancelExit: clearExitState,
    cancelBagMotion: () => inventory.cancelMotion(true),
    isExiting: () => exiting,
    handleInventoryAction: inventory.handleAction,
    notifyBagRemoved: inventory.notifyBagRemoved,
  };
}
