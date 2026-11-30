import { COMBAT, ITEMS, QUALITY_COLORS, RULES, type ContainerKind, type ItemId } from '../../src/data/config.ts';
import { ZH, itemName, money, short, type KeyHint } from '../../src/data/zh.ts';
import { popTopTimer, popCashCapsule, popProgressBar, popSquareSlot, popButton, popKeycap, popPanel } from './components.ts';
import { TOOL_ICONS, ITEM_ICONS, PLACEHOLDERS } from './registry.ts';
import type { State, GuideView } from './guide-view.ts';

type DiveHudDeps = Pick<GuideView, 'uiCtx' | 'slot' | 'show' | 'rebuild' | 'text' | 'width' | 'el'>;
export function createDiveHud({ uiCtx, slot, show, rebuild, text, width, el }: DiveHudDeps) {
  function renderDive(s: State, firstPerson: boolean) {
    const seconds = Math.ceil(s.oxygen);
    const low = seconds <= RULES.warningSeconds;
    const clockText = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
    rebuild('dive-timer', `${clockText}|${low}`, parent => {
      parent.append(popTopTimer(uiCtx, clockText, low));
    });
    rebuild('dive-cash', String(s.value), parent => {
      parent.append(popCashCapsule(uiCtx, money(s.value)));
    });
    const hp = Math.ceil(s.durability);
    const hpMax = Math.ceil(s.maxDurability);
    rebuild('dive-health', `${hp}|${hpMax}`, parent => {
      parent.append(popProgressBar(uiCtx, {
        variant: 'health',
        ratio: hpMax > 0 ? hp / hpMax : 0,
        badgeText: `${hp}/${hpMax}`,
      }));
    });
    rebuild('dive-tools', JSON.stringify([s.loadout, s.activeSlot, s.tool, s.spears, s.kits]), parent => {
      const tools = s.loadout ?? COMBAT.tools.map(tool => ({ id: tool, icon: tool, name: ZH.tools[tool] }));
      tools.forEach((item, idx) => {
        const count = item?.id === 'harpoon' ? s.spears : !s.loadout && item?.id === 'repair' ? s.kits : null;
        parent.append(popSquareSlot(uiCtx, {
          size: 'hud',
          theme: 'dark',
          iconSrc: item ? TOOL_ICONS[item.icon as keyof typeof TOOL_ICONS] : undefined,
          label: item?.name,
          keycap: String(idx + 1),
          selected: s.loadout ? idx === s.activeSlot : s.tool === item?.id,
          countText: count !== null ? String(count) : undefined,
        }));
      });
    });
    rebuild('dive-esc', 'esc-btn', parent => {
      parent.append(popButton(uiCtx, {
        label: '菜单',
        tier: 's',
        variant: 'dark-default',
        keycap: 'ESC',
        action: 'open-esc',
      }));
    });

    // 准星下交互提示
    let title = '', meta = '', color = '', note = '', progress: number | null = null;
    let keys: KeyHint[] = [];
    if (firstPerson) {
      const target = s.target;
      const item = target?.type === 'item' ? s.ground.find(i => i.uid === target.id) : undefined;
      const c = target?.type === 'container' ? s.containers.find(x => x.id === target.id) : undefined;
      if (item) {
        title = itemName(item);
        color = QUALITY_COLORS[ITEMS[item.id].quality];
        meta = `${short(item.price)}  ${item.kg} kg`;
        keys = [['F', ZH.actions.pickup], ['G', ZH.actions.takeAll]];
        if (s.full) note = ZH.full;
      } else if (c) {
        title = ZH.containers[c.kind as ContainerKind];
        if (c.opening.done) meta = ZH.opened;
        else {
          keys = [['F', c.kind === 'locker' || c.kind === 'small' ? ZH.actions.open : ZH.actions.hold]];
          if (c.opening.started) progress = c.opening.progress;
        }
      } else if (target?.type === 'boat') {
        keys = [['F', ZH.actions.extract]];
      }
    }
    rebuild('target', `${title}|${meta}|${color}`, parent => {
      parent.textContent = title;
      parent.style.color = color;
      if (meta) parent.append(el('span', 'meta', meta));
    });
    rebuild('actions', keys.map(k => k.join(':')).join(','), parent => {
      for (const [key, label] of keys) {
        const chip = el('span', 'act');
        chip.append(popKeycap(uiCtx, key, 'yellow'));
        if (label) chip.append(el('span', '', label));
        parent.append(chip);
      }
    });
    show('open-bar', progress !== null);
    width('open-fill', progress ?? 0);
    text('message', note);
    slot('reticle').classList.toggle('hot', keys.length > 0);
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
    else if (resultScreen && s) renderResult(s);
  }

  return { renderHud };
}
