import { ITEMS } from '../../src/data/config.ts';
import { ZH, itemName, money } from '../../src/data/zh.ts';
import { DIVER_LEVELS } from '../../src/logic/diver-profile.ts';
import { popButton, popDivePlate, popMeritProgress, popSquareSlot } from './components.ts';
import type { GuideView, State } from './guide-view.ts';
import { sampleCubicBezier } from './pop-motion.ts';
import { ITEM_ICONS } from './registry.ts';
import { CHAMFERS, COLORS, RESULT_LAYOUT, RESULT_MOTION, RESULT_QUALITY, STROKES } from './tokens.ts';
import { tweenFrames, type TweenHandle } from './tween.ts';

type Settlement = NonNullable<State['settlement']>;
type ResultView = Pick<GuideView, 'uiCtx' | 'rebuild' | 'el' | 'win' | 'reducedMotion'>;
const levelAt = (merit: number) => DIVER_LEVELS.reduce((level, row) => merit >= row.merit ? row : level, DIVER_LEVELS[0]);
const levelCode = (level: number) => 'LV' + String(level).padStart(2, '0');
const isFeaturedItem = (quality: keyof typeof RESULT_QUALITY, antique?: boolean) =>
  Boolean(antique || quality === 'purple' || quality === 'gold' || quality === 'red');

function slideIn(
  track: (handle: TweenHandle) => TweenHandle,
  node: HTMLElement,
  prop: 'margin-top' | 'top',
  offset: number,
  duration: number,
  delay: number,
  channel: string,
): TweenHandle {
  const key = prop === 'margin-top' ? 'marginTop' : 'top';
  const end = { [prop]: '0px', opacity: '1' };
  const handle = track(tweenFrames(node, [prop, 'opacity'], [
    { [key]: `${offset}px`, opacity: '0', easing: RESULT_MOTION.enterEasing },
    { [key]: '0px', opacity: '1' },
  ], { channel, duration, delay, end }));
  void handle.finished.then(completed => {
    if (!completed || !node.isConnected) return;
    node.style.removeProperty(prop);
    node.style.removeProperty('opacity');
  });
  return handle;
}

function itemList(view: ResultView, r: Settlement, track: (handle: TweenHandle) => TweenHandle) {
  const { uiCtx, el } = view;
  const reduced = view.reducedMotion();
  const rescued = r.outcome !== 'success';
  const list = el('div', 'result-items');
  if (rescued) {
    const heading = el('h2', 'result-items-heading', '带出的物品');
    list.append(heading);
    if (!reduced) slideIn(track, heading, 'top', RESULT_MOTION.subtitleOffset, RESULT_MOTION.headerMs, RESULT_MOTION.salesDelayMs, 'result-item');
  }
  const rows = el('div', 'result-rows');
  const items = r.items.slice(0, rescued ? 1 : 9);
  let itemIndex = 0;
  for (let start = 0; start < items.length; start += 5) {
    const row = el('div', 'result-item-row');
    for (const item of items.slice(start, start + 5)) {
      const quality = ITEMS[item.id].quality;
      const color = RESULT_QUALITY[quality];
      const featured = isFeaturedItem(quality, item.antique);
      const entry = el('div', 'result-item');
      const name = itemName(item);
      const icon = popSquareSlot(uiCtx, {
        size: rescued ? 'result-rescue' : 'result-success', theme: 'light', iconSrc: ITEM_ICONS[item.id],
      });
      popDivePlate(uiCtx, icon, CHAMFERS.s, COLORS.white, color, STROKES.control);
      if (featured) icon.classList.add('result-slot--featured');
      const price = el('span', 'result-item-price', '¥ ' + money(item.value));
      price.style.color = color;
      entry.append(icon, el('span', 'result-item-name', name), price);
      row.append(entry);

      if (!reduced) {
        const delay = rescued ? RESULT_MOTION.rescueItemDelayMs : RESULT_MOTION.itemBaseDelayMs + itemIndex * RESULT_MOTION.itemStaggerMs;
        const duration = rescued ? RESULT_MOTION.rescueItemMs : RESULT_MOTION.itemMs;
        const offset = rescued ? RESULT_MOTION.rescueItemOffset : RESULT_MOTION.itemOffset;
        slideIn(track, entry, 'top', offset, duration, delay, 'result-item');
        if (featured) {
          const iconImg = icon.querySelector<HTMLElement>('.pop-slot-icon');
          if (iconImg) {
            const iconHandle = track(tweenFrames(iconImg, ['transform'], [
              { transform: 'scale(0.88)', easing: RESULT_MOTION.enterEasing },
              { offset: 0.45, transform: `scale(${RESULT_MOTION.featuredPopScale})`, easing: RESULT_MOTION.enterEasing },
              { transform: 'scale(1)' },
            ], { channel: 'result-item-icon', duration: RESULT_MOTION.featuredPopMs, delay, end: { transform: 'scale(1)' } }));
            void iconHandle.finished.then(completed => {
              if (completed && iconImg.isConnected) iconImg.style.removeProperty('transform');
            });
          }
          const accent = el('span', 'result-item-accent');
          accent.setAttribute('aria-hidden', 'true');
          popDivePlate(uiCtx, accent, CHAMFERS.s, 'transparent', color, STROKES.detail);
          icon.append(accent);
          track(tweenFrames(accent, ['transform', 'opacity'], [
            { transform: 'scale(0.94)', opacity: '0.95', easing: RESULT_MOTION.enterEasing },
            { transform: `scale(${RESULT_MOTION.featuredRingScale})`, opacity: '0' },
          ], { channel: 'result-item-ring', duration: RESULT_MOTION.featuredPopMs, delay, end: { opacity: '0' } }));
        }
      }
      itemIndex++;
    }
    rows.append(row);
  }
  if (!items.length) {
    const empty = el('p', 'result-empty', '未带出藏品');
    rows.append(empty);
    if (!reduced) slideIn(track, empty, 'top', RESULT_MOTION.rescueItemOffset, RESULT_MOTION.rescueItemMs, RESULT_MOTION.rescueItemDelayMs, 'result-item');
  }
  list.append(rows);
  return list;
}

function rankCard(view: ResultView, r: Settlement, track: (handle: TweenHandle) => TweenHandle) {
  const { el, uiCtx } = view;
  const card = el('section', 'result-rank');
  if (r.sales === 0) card.dataset.zeroGain = 'true';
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

  function hopText(node: HTMLElement, offset: number, peak: Record<string, string>, rest: Record<string, string>) {
    const props = [...Object.keys(rest), 'margin-top'];
    const handle = track(tweenFrames(node, props, [
      { marginTop: '0px', ...peak, easing: RESULT_MOTION.enterEasing },
      { offset: 0.35, marginTop: `-${offset}px`, ...peak, easing: RESULT_MOTION.enterEasing },
      { marginTop: '0px', ...rest },
    ], { channel: 'result-rank-hop', duration: RESULT_MOTION.levelHopMs, end: { 'margin-top': '0px', ...rest } }));
    void handle.finished.then(completed => {
      if (!completed || !node.isConnected) return;
      for (const prop of props) node.style.removeProperty(prop);
    });
  }

  function triggerPromotionPop() {
    if (view.reducedMotion()) return;
    hopText(badge, RESULT_MOTION.levelBadgeHop,
      { backgroundColor: COLORS.hazardYellow, color: COLORS.ink },
      { 'background-color': COLORS.ink, color: COLORS.hazardYellow });
    hopText(title, RESULT_MOTION.levelTextHop, { color: RESULT_QUALITY.gold }, { color: COLORS.ink });
    hopText(path, RESULT_MOTION.levelTextHop, { color: COLORS.accentCyan }, { color: COLORS.ink });
  }

  let frame: number | undefined;
  const initialLevel = levelAt(r.meritBefore);
  const initialCeiling = DIVER_LEVELS[initialLevel.level]?.merit;
  if (r.meritBefore === r.meritAfter || initialCeiling === undefined || view.reducedMotion()) {
    paint(r.meritAfter);
  } else {
    let segStart = r.meritBefore;
    let segLevel = initialLevel;
    let ceiling: number | undefined = initialCeiling;
    let segEnd = Math.min(ceiling, r.meritAfter);
    let phase: 'delay' | 'fill' | 'pause' = 'delay';
    let phaseSince = view.win.performance.now();
    paint(segStart, segLevel);

    const step = (now: number) => {
      if (phase === 'delay') {
        if (now - phaseSince < RESULT_MOTION.rankRollDelayMs) {
          frame = view.win.requestAnimationFrame(step);
          return;
        }
        phase = 'fill';
        phaseSince += RESULT_MOTION.rankRollDelayMs;
      }
      if (phase === 'fill') {
        const rawT = Math.min(1, (now - phaseSince) / RESULT_MOTION.levelMs);
        const easedT = sampleCubicBezier(RESULT_MOTION.levelEasing, rawT);
        const current = rawT >= 1 ? segEnd : segStart + Math.floor((segEnd - segStart) * easedT);
        paint(current, segLevel);
        if (rawT < 1) {
          frame = view.win.requestAnimationFrame(step);
          return;
        }
        if (ceiling !== undefined && segEnd === ceiling) {
          card.dataset.levelBurst = 'true';
          phase = 'pause';
          phaseSince += RESULT_MOTION.levelMs;
          frame = view.win.requestAnimationFrame(step);
          return;
        }
        frame = undefined;
        return;
      }
      if (now - phaseSince < RESULT_MOTION.levelUpPauseMs) {
        frame = view.win.requestAnimationFrame(step);
        return;
      }
      delete card.dataset.levelBurst;
      segStart = segEnd;
      segLevel = levelAt(segStart);
      ceiling = DIVER_LEVELS[segLevel.level]?.merit;
      segEnd = ceiling !== undefined ? Math.min(ceiling, r.meritAfter) : r.meritAfter;
      paint(segStart, segLevel);
      triggerPromotionPop();
      if (segStart === r.meritAfter || ceiling === undefined) {
        frame = undefined;
        return;
      }
      phase = 'fill';
      phaseSince += RESULT_MOTION.levelUpPauseMs;
      frame = view.win.requestAnimationFrame(step);
    };
    frame = view.win.requestAnimationFrame(step);
  }

  return {
    card,
    cancel() {
      if (frame !== undefined) view.win.cancelAnimationFrame(frame);
      frame = undefined;
      delete card.dataset.levelBurst;
    },
  };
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
  let phase: 'idle' | 'items' | 'rank' = 'idle';
  let stopRoll: (() => void) | undefined;
  let salesFrame: number | undefined;
  let rootNode: HTMLElement | null = null;
  let titleNode: HTMLElement | null = null;
  let subtitleNode: HTMLElement | null = null;
  let salesNode: HTMLElement | null = null;
  let itemsNode: HTMLElement | null = null;
  let buttonNode: HTMLButtonElement | null = null;
  const page1Tweens = new Set<TweenHandle>();
  const page2Tweens = new Set<TweenHandle>();

  const trackIn = (bucket: Set<TweenHandle>) => (handle: TweenHandle) => {
    bucket.add(handle);
    void handle.finished.then(() => bucket.delete(handle));
    return handle;
  };

  function cancelSalesRoll() {
    if (salesFrame !== undefined) view.win.cancelAnimationFrame(salesFrame);
    salesFrame = undefined;
  }

  function cancelBucket(bucket: Set<TweenHandle>) {
    for (const handle of [...bucket]) handle.cancel();
    bucket.clear();
  }

  function settleHeader(r: Settlement) {
    for (const node of [titleNode, subtitleNode, salesNode, buttonNode]) {
      if (!node) continue;
      node.style.removeProperty('margin-top');
      node.style.removeProperty('opacity');
      node.style.removeProperty('color');
    }
    if (salesNode) salesNode.textContent = '带出总价值  ¥ ' + money(r.sales);
  }

  return {
    enter(r: Settlement) {
      if (active) return;
      active = r;
      phase = 'items';
      const track1 = trackIn(page1Tweens);
      view.rebuild('result-card', 'active', parent => {
        const ok = r.outcome === 'success';
        const reduced = view.reducedMotion();
        rootNode = parent;
        parent.dataset.outcome = ok ? 'success' : 'rescue';
        parent.dataset.phase = 'items';
        parent.dataset.resultActive = 'true';
        decorations(view, parent);

        titleNode = view.el('h1', 'result-title', ok ? ZH.success : r.failure === 'breach' ? '装备密封破损' : '氧气耗尽');
        subtitleNode = view.el('p', 'result-subtitle', ok ? 'EXTRACTION COMPLETE' : '你呼叫了紧急救援');
        salesNode = view.el('p', 'result-sales', '带出总价值  ¥ ' + (r.sales > 0 && !reduced ? '0' : money(r.sales)));
        itemsNode = itemList(view, r, track1);
        buttonNode = popButton(view.uiCtx, { label: '继续', tier: 'm', className: 'result-continue', action: 'result-next' });
        parent.append(titleNode, subtitleNode, salesNode, itemsNode, buttonNode);

        if (reduced) return;
        slideIn(track1, titleNode, 'margin-top', RESULT_MOTION.titleOffset, RESULT_MOTION.headerMs, RESULT_MOTION.titleDelayMs, 'result-header');
        slideIn(track1, subtitleNode, 'margin-top', RESULT_MOTION.subtitleOffset, RESULT_MOTION.headerMs, RESULT_MOTION.subtitleDelayMs, 'result-header');
        slideIn(track1, salesNode, 'margin-top', RESULT_MOTION.salesOffset, RESULT_MOTION.headerMs, RESULT_MOTION.salesDelayMs, 'result-header');
        slideIn(track1, buttonNode, 'margin-top', RESULT_MOTION.continueOffset, RESULT_MOTION.continueMs, RESULT_MOTION.continueDelayMs, 'result-continue');

        if (r.sales > 0) {
          const since = view.win.performance.now();
          const rollSales = (now: number) => {
            const elapsed = now - since - RESULT_MOTION.salesDelayMs;
            if (elapsed < 0) {
              salesFrame = view.win.requestAnimationFrame(rollSales);
              return;
            }
            const rawT = Math.min(1, elapsed / RESULT_MOTION.salesRollMs);
            const easedT = sampleCubicBezier(RESULT_MOTION.enterEasing, rawT);
            const value = rawT >= 1 ? r.sales : Math.floor(r.sales * easedT);
            if (salesNode) salesNode.textContent = '带出总价值  ¥ ' + money(value);
            if (rawT < 1) {
              salesFrame = view.win.requestAnimationFrame(rollSales);
              return;
            }
            salesFrame = undefined;
            if (!salesNode || !salesNode.isConnected) return;
            const hop = track1(tweenFrames(salesNode, ['margin-top', 'color'], [
              { marginTop: '0px', color: RESULT_QUALITY.gold, easing: RESULT_MOTION.enterEasing },
              { offset: 0.35, marginTop: `-${RESULT_MOTION.salesHopOffset}px`, color: RESULT_QUALITY.gold, easing: RESULT_MOTION.enterEasing },
              { marginTop: '0px', color: COLORS.ink },
            ], { channel: 'result-sales-hop', duration: RESULT_MOTION.salesHopMs, end: { 'margin-top': '0px', color: COLORS.ink } }));
            void hop.finished.then(completed => {
              if (!completed || !salesNode?.isConnected) return;
              salesNode.style.removeProperty('margin-top');
              salesNode.style.removeProperty('color');
            });
          };
          salesFrame = view.win.requestAnimationFrame(rollSales);
        }
      });
    },
    next() {
      if (!active || phase !== 'items' || !rootNode || !buttonNode) return;
      phase = 'rank';
      cancelSalesRoll();
      cancelBucket(page1Tweens);
      settleHeader(active);
      rootNode.dataset.phase = 'rank';
      buttonNode.dataset.uiAction = 'base';
      buttonNode.focus({ preventScroll: true });

      const track2 = trackIn(page2Tweens);
      const { card, cancel } = rankCard(view, active, track2);
      stopRoll = cancel;
      rootNode.insertBefore(card, buttonNode);

      const leaving = itemsNode;
      itemsNode = null;
      if (view.reducedMotion()) {
        if (leaving?.isConnected) {
          view.uiCtx.release(leaving);
          leaving.remove();
        }
        return;
      }

      if (leaving?.isConnected) {
        leaving.inert = true;
        const exitHandle = track2(tweenFrames(leaving, ['top', 'opacity'], [
          { top: '0px', opacity: '1', easing: RESULT_MOTION.exitEasing },
          { top: `${-RESULT_MOTION.pageExitOffset}px`, opacity: '0' },
        ], {
          channel: 'result-page',
          duration: RESULT_MOTION.pageLeaveMs,
          end: { top: `${-RESULT_MOTION.pageExitOffset}px`, opacity: '0' },
        }));
        void exitHandle.finished.then(() => {
          if (!leaving.isConnected) return;
          view.uiCtx.release(leaving);
          leaving.remove();
        });
      }

      const enterHandle = track2(tweenFrames(card, ['margin-top', 'opacity'], [
        { marginTop: `${RESULT_MOTION.pageEnterOffset}px`, opacity: '0', easing: RESULT_MOTION.enterEasing },
        { marginTop: '0px', opacity: '1' },
      ], {
        channel: 'result-page',
        duration: RESULT_MOTION.pageMs,
        delay: RESULT_MOTION.pageEnterDelayMs,
        end: { 'margin-top': '0px', opacity: '1' },
      }));
      void enterHandle.finished.then(completed => {
        if (!completed || !card.isConnected) return;
        card.style.removeProperty('margin-top');
        card.style.removeProperty('opacity');
      });
    },
    leave() {
      if (!active) return;
      active = null;
      phase = 'idle';
      cancelSalesRoll();
      cancelBucket(page1Tweens);
      cancelBucket(page2Tweens);
      stopRoll?.();
      stopRoll = undefined;
      rootNode = titleNode = subtitleNode = salesNode = itemsNode = buttonNode = null;
      view.rebuild('result-card', '', parent => {
        delete parent.dataset.resultActive;
        delete parent.dataset.phase;
        delete parent.dataset.outcome;
      });
    },
  };
}
