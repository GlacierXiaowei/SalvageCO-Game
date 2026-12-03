import { ITEMS } from '../../src/data/config.ts';
import { ZH, itemName, money } from '../../src/data/zh.ts';
import { DIVER_LEVELS } from '../../src/logic/diver-profile.ts';
import { popButton, popDivePlate, popMeritProgress, popSquareSlot } from './components.ts';
import type { GuideView, State } from './guide-view.ts';
import { ITEM_ICONS } from './registry.ts';
import { CHAMFERS, COLORS, RESULT_LAYOUT, RESULT_MOTION, RESULT_QUALITY, STROKES } from './tokens.ts';
import { tweenFrames, type TweenHandle } from './tween.ts';

type Settlement = NonNullable<State['settlement']>;
type ResultView = Pick<GuideView, 'uiCtx' | 'rebuild' | 'el' | 'win' | 'reducedMotion'>;
const levelAt = (merit: number) => DIVER_LEVELS.reduce((level, row) => merit >= row.merit ? row : level, DIVER_LEVELS[0]);
const levelCode = (level: number) => 'LV' + String(level).padStart(2, '0');

function itemList({ uiCtx, el }: ResultView, r: Settlement) {
  const rescued = r.outcome !== 'success';
  const list = el('div', 'result-items');
  if (rescued) list.append(el('h2', 'result-items-heading', '带出的物品'));
  const rows = el('div', 'result-rows');
  const items = r.items.slice(0, rescued ? 1 : 9);
  for (let start = 0; start < items.length; start += 5) {
    const row = el('div', 'result-item-row');
    for (const item of items.slice(start, start + 5)) {
      const color = RESULT_QUALITY[ITEMS[item.id].quality];
      const entry = el('div', 'result-item');
      const name = itemName(item);
      const icon = popSquareSlot(uiCtx, {
        size: rescued ? 'result-rescue' : 'result-success', theme: 'light', iconSrc: ITEM_ICONS[item.id],
      });
      popDivePlate(uiCtx, icon, CHAMFERS.s, COLORS.white, color, STROKES.control);
      const price = el('span', 'result-item-price', '¥ ' + money(item.value));
      price.style.color = color;
      entry.append(icon, el('span', 'result-item-name', name), price);
      row.append(entry);
    }
    rows.append(row);
  }
  if (!items.length) rows.append(el('p', 'result-empty', '未带出藏品'));
  list.append(rows);
  return list;
}

function rankCard(view: ResultView, r: Settlement) {
  const { el, uiCtx } = view;
  const card = el('section', 'result-rank');
  popDivePlate(uiCtx, card, RESULT_LAYOUT['card-cut'], COLORS.white, COLORS.ink, STROKES.card);
  const badge = el('span', 'result-level');
  const title = el('span', 'result-rank-name');
  const path = el('span', 'result-rank-path');
  const first = levelAt(r.meritBefore);
  const meter = popMeritProgress(uiCtx, 0, '');
  const number = meter.querySelector('.profile-merit-number')!;
  const fill = meter.querySelector<HTMLElement>('.profile-merit-fill')!;
  card.append(badge, title, el('span', 'result-gain', '+ ¥ ' + money(r.sales)), path, meter);

  function paint(merit: number, level = levelAt(merit)) {
    const next = DIVER_LEVELS[level.level];
    const ratio = next ? (merit - level.merit) / (next.merit - level.merit) : 1;
    const caption = next ? money(merit) + ' / ' + money(next.merit) : 'MAX · 已满级';
    badge.textContent = levelCode(level.level);
    title.textContent = level.title;
    path.textContent = level === first ? '潜水等级 +0' : levelCode(first.level) + '  →  ' + levelCode(level.level);
    fill.style.width = (ratio * 100) + '%';
    number.textContent = caption;
    meter.setAttribute('aria-valuenow', String(Math.round(ratio * 100)));
    meter.setAttribute('aria-valuetext', caption);
  }

  // Give each crossed level its own visible fill, including a full frame before promotion.
  let frame: number | undefined;
  function roll(start: number) {
    const level = levelAt(start);
    const ceiling = DIVER_LEVELS[level.level]?.merit;
    if (start === r.meritAfter || ceiling === undefined || view.reducedMotion()) {
      paint(r.meritAfter);
      return;
    }
    const end = Math.min(ceiling, r.meritAfter);
    const since = view.win.performance.now();
    paint(start, level);
    const step = (now: number) => {
      const t = Math.min(1, (now - since) / RESULT_MOTION.levelMs);
      paint(start + Math.floor((end - start) * t), level);
      if (t < 1) frame = view.win.requestAnimationFrame(step);
      else if (end === ceiling) frame = view.win.requestAnimationFrame(() => roll(end));
      else frame = undefined;
    };
    frame = view.win.requestAnimationFrame(step);
  }
  roll(r.meritBefore);
  return { card, cancel() { if (frame !== undefined) view.win.cancelAnimationFrame(frame); } };
}

function decorations(view: ResultView, root: HTMLElement) {
  const { el } = view;
  for (const corner of ['top', 'bottom']) {
    const dots = el('div', 'result-dots result-dots--' + corner);
    dots.setAttribute('aria-hidden', 'true');
    for (let row = 0; row < 3; row++) {
      const line = el('div', 'result-dot-row');
      for (let col = 0; col < 6; col++) line.append(el('i', 'result-dot'));
      dots.append(line);
    }
    root.append(dots);
  }
}

export function createDiveResult(view: ResultView) {
  let active: Settlement | null = null;
  let stopRoll: (() => void) | undefined;
  let fade: TweenHandle | undefined;

  function render(r: Settlement, rank: boolean) {
    view.rebuild('result-card', rank ? 'rank' : 'items', parent => {
      const ok = r.outcome === 'success';
      parent.dataset.outcome = ok ? 'success' : 'rescue';
      decorations(view, parent);
      parent.append(
        view.el('h1', 'result-title', ok ? ZH.success : r.failure === 'breach' ? '装备密封破损' : '氧气耗尽'),
        view.el('p', 'result-subtitle', ok ? 'EXTRACTION COMPLETE' : '你呼叫了紧急救援'),
        view.el('p', 'result-sales', '带出总价值  ¥ ' + money(r.sales)),
      );
      if (rank) {
        const { card, cancel } = rankCard(view, r);
        stopRoll = cancel;
        parent.append(card);
        fade = tweenFrames(card, ['opacity'], [{ opacity: 0 }, { opacity: 1 }], { duration: RESULT_MOTION.pageMs });
      } else parent.append(itemList(view, r));
      const button = popButton(view.uiCtx, { label: '继续', tier: 'm', className: 'result-continue',
        action: rank ? 'base' : 'result-next' });
      parent.append(button);
      if (rank) button.focus({ preventScroll: true });
    });
  }

  return {
    enter(r: Settlement) {
      if (active) return;
      active = r;
      render(r, false);
    },
    next() { if (active) render(active, true); },
    leave() {
      if (!active) return;
      active = null;
      stopRoll?.();
      fade?.cancel();
      stopRoll = fade = undefined;
      view.rebuild('result-card', '', () => {});
    },
  };
}

