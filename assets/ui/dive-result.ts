import { ITEMS } from '../../src/data/config.ts';
import type { SoundId } from '../../src/data/sounds.ts';
import { ZH, itemName, money } from '../../src/data/zh.ts';
import { DIVER_LEVELS, diverLevelProgress, levelAtMerit } from '../../src/logic/diver-profile.ts';
import { creditAmount, creditStar, popButton, popDivePlate, popMeritProgress, popSquareSlot } from './components.ts';
import type { GuideView, State } from './guide-view.ts';
import { sampleCubicBezier } from './pop-motion.ts';
import { lootIcon } from './registry.ts';
import { CHAMFERS, COLORS, RESULT_LAYOUT, RESULT_MOTION, RESULT_QUALITY, STROKES } from './tokens.ts';
import { tweenFrames, type TweenHandle } from './tween.ts';

type Settlement = NonNullable<State['settlement']>;
type ResultView = Pick<GuideView, 'uiCtx' | 'rebuild' | 'el' | 'slot' | 'win' | 'reducedMotion'>;
export interface DiveResultOptions {
  readonly onSlamImpact?: (outcome: 'success' | 'rescue') => void;
  readonly onCurtainCovered?: () => void;
  readonly onSkipHudExit?: () => void;
}
const levelCode = (level: number) => 'LV' + String(level).padStart(2, '0');
const playResultSfx = (view: ResultView, id: SoundId) =>
  (view.uiCtx as typeof view.uiCtx & { playSfx?: (id: SoundId) => void }).playSfx?.(id);
const isFeaturedItem = (quality: keyof typeof RESULT_QUALITY, antique?: boolean) =>
  Boolean(antique || quality === 'purple' || quality === 'gold' || quality === 'red');

export function salesRollDuration(itemCount: number, rescued: boolean): number {
  if (rescued) return RESULT_MOTION.salesRollRescueMs;
  const raw = RESULT_MOTION.salesRollBaseMs + itemCount * RESULT_MOTION.salesRollPerItemMs;
  return Math.min(RESULT_MOTION.salesRollMaxMs, Math.max(RESULT_MOTION.salesRollMinMs, raw));
}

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
    node.dataset.resultRevealed = 'true';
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
    if (!reduced) slideIn(track, heading, 'margin-top', RESULT_MOTION.salesOffset, RESULT_MOTION.headerMs, RESULT_MOTION.salesDelayMs, 'result-item');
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
        size: rescued ? 'result-rescue' : 'result-success', theme: 'light', iconSrc: lootIcon(item),
      });
      const photo = el('span', 'result-item-photo');
      photo.append(...icon.children);
      icon.append(photo);
      popDivePlate(uiCtx, icon, CHAMFERS.s, 'transparent', COLORS.ink, STROKES.control);
      if (featured) icon.classList.add('result-slot--featured');
      const price = el('span', 'result-item-price');
      price.append(creditAmount(uiCtx, money(item.value), 'dark'));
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
              { transform: 'scale(0.86)', easing: RESULT_MOTION.enterEasing },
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
    if (!reduced) slideIn(track, empty, 'margin-top', RESULT_MOTION.rescueItemOffset, RESULT_MOTION.rescueItemMs, RESULT_MOTION.rescueItemDelayMs, 'result-item');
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
  const first = levelAtMerit(r.meritBefore);
  const meter = popMeritProgress(uiCtx, 0, '');
  const number = meter.querySelector('.profile-merit-number')!;
  const fill = meter.querySelector<HTMLElement>('.profile-merit-fill')!;
  const gain = el('span', 'result-gain', '+ ');
  gain.append(creditAmount(uiCtx, money(r.sales), 'dark'));
  card.append(badge, title, gain, path, meter);

  function paint(merit: number, level = levelAtMerit(merit)) {
    const progress = diverLevelProgress(merit, level);
    const caption = progress.next ? money(progress.current) + ' / ' + money(progress.target) : 'MAX 已满级';
    badge.textContent = levelCode(level.level);
    title.textContent = level.title;
    path.textContent = level === first ? '潜水等级 +0' : levelCode(first.level) + '  →  ' + levelCode(level.level);
    fill.style.width = (progress.ratio * 100) + '%';
    number.textContent = caption;
    meter.setAttribute('aria-valuenow', String(Math.round(progress.ratio * 100)));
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
  const initialLevel = levelAtMerit(r.meritBefore);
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
    let lastTickAt = -Infinity;
    let lastTickMerit = segStart;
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
        const levelUpThisFrame = rawT >= 1 && ceiling !== undefined && segEnd === ceiling;
        if (!levelUpThisFrame && current > lastTickMerit && now - lastTickAt >= 75) {
          lastTickMerit = current;
          lastTickAt = now;
          playResultSfx(view, 'result-merit-tick');
        }
        if (rawT < 1) {
          frame = view.win.requestAnimationFrame(step);
          return;
        }
        if (ceiling !== undefined && segEnd === ceiling) {
          card.dataset.levelBurst = 'true';
          playResultSfx(view, 'result-level-up');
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
      segLevel = levelAtMerit(segStart);
      ceiling = DIVER_LEVELS[segLevel.level]?.merit;
      segEnd = ceiling !== undefined ? Math.min(ceiling, r.meritAfter) : r.meritAfter;
      lastTickMerit = segStart;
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

interface ResultDecorNodes {
  stripeTl: HTMLElement;
  stripeBr: HTMLElement;
  topDotRows: HTMLElement[];
  bottomDotRows: HTMLElement[];
}

function decorations(view: ResultView, root: HTMLElement, hideInitially: boolean): ResultDecorNodes {
  const { el } = view;
  const hide = (node: HTMLElement) => {
    if (!hideInitially) return;
    node.style.setProperty('visibility', 'hidden');
    node.style.setProperty('opacity', '0');
  };
  const stripeTl = el('div', 'result-stripe result-stripe--tl');
  stripeTl.setAttribute('aria-hidden', 'true');
  const stripeBr = el('div', 'result-stripe result-stripe--br');
  stripeBr.setAttribute('aria-hidden', 'true');
  hide(stripeTl);
  hide(stripeBr);
  root.append(stripeTl, stripeBr);

  const topDotRows: HTMLElement[] = [];
  const bottomDotRows: HTMLElement[] = [];
  for (const corner of ['top', 'bottom'] as const) {
    const dots = el('div', 'result-dots result-dots--' + corner);
    dots.setAttribute('aria-hidden', 'true');
    const bucket = corner === 'top' ? topDotRows : bottomDotRows;
    for (let row = 0; row < 3; row++) {
      const line = el('div', 'result-dot-row');
      for (let col = 0; col < 6; col++) line.append(el('i', 'result-dot'));
      hide(line);
      bucket.push(line);
      dots.append(line);
    }
    root.append(dots);
  }
  return { stripeTl, stripeBr, topDotRows, bottomDotRows };
}

export function createDiveResult(view: ResultView, options: DiveResultOptions = {}) {
  let active: Settlement | null = null;
  let phase: 'idle' | 'items' | 'rank' = 'idle';
  let introSettled = false;
  let curtainCovered = false;
  let stopRoll: (() => void) | undefined;
  let salesFrame: number | undefined;
  let impactTimer: number | undefined;
  let shadowTimer: number | undefined;
  let clickCleanup: (() => void) | undefined;
  let rootNode: HTMLElement | null = null;
  let curtainNode: HTMLElement | null = null;
  let decorNodes: ResultDecorNodes | null = null;
  let titleNode: HTMLElement | null = null;
  let subtitleNode: HTMLElement | null = null;
  let salesNode: HTMLElement | null = null;
  let salesAmount: HTMLElement | null = null;
  let itemsNode: HTMLElement | null = null;
  let buttonNode: HTMLButtonElement | null = null;
  let subtitleChars: HTMLElement[] = [];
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

  function cancelImpactTimer() {
    if (impactTimer !== undefined) view.win.clearTimeout(impactTimer);
    impactTimer = undefined;
  }

  function cancelShadowTimer() {
    if (shadowTimer !== undefined) view.win.clearTimeout(shadowTimer);
    shadowTimer = undefined;
  }

  function cancelBucket(bucket: Set<TweenHandle>) {
    for (const handle of [...bucket]) handle.cancel();
    bucket.clear();
  }

  function notifyCurtainCovered() {
    if (curtainCovered) return;
    curtainCovered = true;
    if (rootNode) rootNode.dataset.resultCurtain = 'covered';
    options.onCurtainCovered?.();
  }

  function clearDecorInlineStyles() {
    if (!decorNodes) return;
    for (const node of [decorNodes.stripeTl, decorNodes.stripeBr]) {
      node.style.removeProperty('visibility');
      node.style.removeProperty('opacity');
      node.style.removeProperty('transform');
    }
    for (const row of [...decorNodes.topDotRows, ...decorNodes.bottomDotRows]) {
      row.style.removeProperty('visibility');
      row.style.removeProperty('opacity');
      row.style.removeProperty('top');
    }
  }

  function clearResultCardDataset(node: HTMLElement) {
    delete node.dataset.resultActive;
    delete node.dataset.resultCurtain;
    delete node.dataset.resultShadow;
    delete node.dataset.resultIntro;
    delete node.dataset.resultSkip;
    delete node.dataset.phase;
    delete node.dataset.outcome;
  }

  function snapPage1ToEnd(r: Settlement) {
    cancelSalesRoll();
    cancelImpactTimer();
    cancelShadowTimer();
    cancelBucket(page1Tweens);
    if (rootNode) {
      rootNode.dataset.resultSkip = 'true';
      rootNode.dataset.resultShadow = 'off';
      rootNode.dataset.resultIntro = 'settled';
    }
    notifyCurtainCovered();
    clearDecorInlineStyles();
    if (curtainNode) {
      curtainNode.style.setProperty('transform', 'translateY(0%)');
      curtainNode.style.setProperty('opacity', '1');
    }
    for (const node of [salesNode, buttonNode]) {
      if (node) node.dataset.resultRevealed = 'true';
    }
    for (const node of [titleNode, subtitleNode, salesNode, buttonNode]) {
      if (!node) continue;
      node.style.removeProperty('top');
      node.style.removeProperty('margin-left');
      node.style.removeProperty('margin-top');
      node.style.removeProperty('transform');
      node.style.removeProperty('opacity');
      node.style.removeProperty('color');
    }
    for (const ch of subtitleChars) {
      ch.style.removeProperty('top');
      ch.style.removeProperty('opacity');
    }
    if (itemsNode) {
      for (const node of itemsNode.querySelectorAll<HTMLElement>('.result-items-heading, .result-item, .result-empty')) {
        node.dataset.resultRevealed = 'true';
        node.style.removeProperty('top');
        node.style.removeProperty('margin-top');
        node.style.removeProperty('opacity');
      }
      for (const icon of itemsNode.querySelectorAll<HTMLElement>('.pop-slot-icon')) {
        icon.style.removeProperty('transform');
      }
      for (const accent of itemsNode.querySelectorAll<HTMLElement>('.result-item-accent')) {
        accent.style.setProperty('opacity', '0');
      }
    }
    if (salesAmount) salesAmount.textContent = money(r.sales);
    introSettled = true;
  }

  function skipIntro() {
    if (!active || phase !== 'items' || introSettled || !curtainCovered) return;
    options.onSkipHudExit?.();
    snapPage1ToEnd(active);
  }

  return {
    isIntroPlaying: () => phase === 'items' && !introSettled,
    skipIntro,
    enter(r: Settlement) {
      if (active) return;
      active = r;
      phase = 'items';
      curtainCovered = false;
      const reduced = view.reducedMotion();
      introSettled = reduced;
      const trackBase = trackIn(page1Tweens);
      const page1Tasks: Promise<unknown>[] = [];
      const track1 = (handle: TweenHandle) => {
        page1Tasks.push(handle.finished);
        return trackBase(handle);
      };
      clickCleanup?.();
      clickCleanup = undefined;
      clearResultCardDataset(view.slot('result-card'));
      view.rebuild('result-card', 'active', parent => {
        const ok = r.outcome === 'success';
        rootNode = parent;
        clearResultCardDataset(parent);
        parent.dataset.outcome = ok ? 'success' : 'rescue';
        parent.dataset.phase = 'items';
        parent.dataset.resultActive = 'true';

        curtainNode = view.el('div', 'result-curtain');
        curtainNode.setAttribute('aria-hidden', 'true');
        parent.append(curtainNode);
        decorNodes = decorations(view, parent, !reduced);

        titleNode = view.el('h1', 'result-title', ok ? ZH.success : r.failure === 'breach' ? '装备密封破损' : '氧气耗尽');
        const subtitleText = ok ? 'EXTRACTION COMPLETE' : '你呼叫了紧急救援';
        subtitleNode = view.el('p', 'result-subtitle');
        subtitleChars = [];
        for (const ch of subtitleText) {
          const span = view.el('span', 'result-char', ch);
          subtitleChars.push(span);
          subtitleNode.append(span);
        }
        salesNode = view.el('p', 'result-sales', '带出总价值  ');
        salesAmount = view.el('span', 'result-sales-amount', r.sales > 0 && !reduced ? '0' : money(r.sales));
        salesNode.append(creditStar(view.uiCtx, 'dark', true), salesAmount);
        itemsNode = itemList(view, r, track1);
        buttonNode = popButton(view.uiCtx, { label: '继续', tier: 'm', className: 'result-continue', action: 'result-next' });
        const displayedCount = Math.min(r.items.length, ok ? 9 : 1);
        const rollMs = salesRollDuration(displayedCount, !ok);
        const continueDelay = ok
          ? Math.min(RESULT_MOTION.continueMaxDelayMs, Math.max(RESULT_MOTION.continueDelayMs, RESULT_MOTION.salesDelayMs + rollMs - RESULT_MOTION.continueLeadMs))
          : RESULT_MOTION.rescueContinueDelayMs;
        buttonNode.style.setProperty('--fx-result-continue-shadow-delay', `${continueDelay + RESULT_MOTION.continueShadowOffsetMs}ms`);
        parent.append(titleNode, subtitleNode, salesNode, itemsNode, buttonNode);
        const onCardClick = (event: MouseEvent) => {
          if (phase !== 'items' || introSettled) return;
          const target = event.target as Element | null;
          if (target?.closest?.('[data-ui-action="result-next"]')) return;
          skipIntro();
        };
        const guardFirstAct = (event: MouseEvent) => {
          if (!curtainCovered) {
            event.preventDefault();
            event.stopImmediatePropagation();
          }
        };
        parent.addEventListener('click', guardFirstAct, true);
        parent.addEventListener('click', onCardClick);
        clickCleanup = () => {
          parent.removeEventListener('click', guardFirstAct, true);
          parent.removeEventListener('click', onCardClick);
        };

        if (reduced) {
          parent.dataset.resultSkip = 'true';
          parent.dataset.resultShadow = 'off';
          parent.dataset.resultIntro = 'settled';
          curtainNode.style.setProperty('transform', 'translateY(0%)');
          curtainNode.style.setProperty('opacity', '1');
          playResultSfx(view, ok ? 'result-success' : 'result-rescue');
          notifyCurtainCovered();
          return;
        }

        const addTask = (handle: TweenHandle) => handle;

        // Act 1: Central Z-axis slam + 3D camera-space planar voxel VFX + character-by-character subtitle
        const slamHandle = addTask(track1(tweenFrames(titleNode, ['transform', 'opacity'], [
          { transform: `scale(${RESULT_MOTION.slamStartScale})`, opacity: '0', easing: RESULT_MOTION.slamDropEasing },
          { offset: RESULT_MOTION.slamImpactOffset, transform: `scale(${RESULT_MOTION.slamImpactScale})`, opacity: '1', easing: RESULT_MOTION.enterEasing },
          { offset: RESULT_MOTION.slamReboundOffset, transform: `scale(${RESULT_MOTION.slamReboundScale})`, opacity: '1', easing: RESULT_MOTION.enterEasing },
          { transform: 'scale(1)', opacity: '1' },
        ], { channel: 'result-slam', duration: RESULT_MOTION.slamMs, delay: RESULT_MOTION.introStartDelayMs, end: { transform: 'scale(1)', opacity: '1' } })));
        void slamHandle.finished.then(completed => {
          if (!completed || !titleNode?.isConnected) return;
          titleNode.style.removeProperty('transform');
          titleNode.style.removeProperty('opacity');
        });

        const impactAt = RESULT_MOTION.introStartDelayMs + RESULT_MOTION.slamImpactMs;
        if (typeof view.win.setTimeout === 'function') {
          impactTimer = view.win.setTimeout(() => {
            impactTimer = undefined;
            if (active !== r || phase !== 'items' || introSettled) return;
            playResultSfx(view, ok ? 'result-success' : 'result-rescue');
            options.onSlamImpact?.(ok ? 'success' : 'rescue');
            if (!ok && titleNode?.isConnected) {
              const amp = RESULT_MOTION.rescueShakeAmpPx;
              const titleShake = trackBase(tweenFrames(titleNode, ['margin-left', 'margin-top'], [
                { marginLeft: `${amp}px`, marginTop: `${-amp * 0.75}px`, easing: 'ease-out' },
                { offset: 0.25, marginLeft: `${-amp * 0.8}px`, marginTop: `${amp * 0.75}px`, easing: 'ease-out' },
                { offset: 0.55, marginLeft: `${amp * 0.45}px`, marginTop: `${-amp * 0.4}px`, easing: 'ease-out' },
                { offset: 0.8, marginLeft: `${-amp * 0.2}px`, marginTop: `${amp * 0.2}px`, easing: 'ease-out' },
                { marginLeft: '0px', marginTop: '0px' },
              ], { channel: 'result-title-shake', duration: RESULT_MOTION.rescueShakeMs, end: { 'margin-left': '0px', 'margin-top': '0px' } }));
              void titleShake.finished.then(completed => {
                if (!completed || !titleNode?.isConnected) return;
                titleNode.style.removeProperty('margin-left');
                titleNode.style.removeProperty('margin-top');
              });
            }
          }, impactAt);
        }
        subtitleChars.forEach((charNode, idx) => {
          const handle = addTask(track1(tweenFrames(charNode, ['top', 'opacity'], [
            { top: `${RESULT_MOTION.charRevealOffset}px`, opacity: '0', easing: RESULT_MOTION.enterEasing },
            { top: '0px', opacity: '1' },
          ], { channel: 'result-char', duration: RESULT_MOTION.charRevealMs, delay: impactAt + idx * RESULT_MOTION.charStepMs, end: { top: '0px', opacity: '1' } })));
          void handle.finished.then(completed => {
            if (!completed || !charNode.isConnected) return;
            charNode.style.removeProperty('top');
            charNode.style.removeProperty('opacity');
          });
        });

        // Act 2: Curtain bottom-to-top fade push + title/subtitle rise & color transition
        const playDecorEntrance = () => {
          if (!decorNodes || introSettled || view.reducedMotion()) return;
          const animateStripe = (node: HTMLElement, fromTransform: string, delay: number) => {
            node.style.setProperty('visibility', 'visible');
            const handle = trackBase(tweenFrames(node, ['transform', 'opacity'], [
              { transform: fromTransform, opacity: '0', easing: RESULT_MOTION.enterEasing },
              { transform: 'translate(0, 0)', opacity: '1' },
            ], { channel: 'result-stripe', duration: RESULT_MOTION.stripeMs, delay, end: { transform: 'translate(0, 0)', opacity: '1' } }));
            void handle.finished.then(completed => {
              if (!completed || !node.isConnected) return;
              node.style.removeProperty('visibility');
              node.style.removeProperty('transform');
              node.style.removeProperty('opacity');
            });
          };
          animateStripe(decorNodes.stripeTl, 'translate(-100%, -100%)', 0);
          animateStripe(decorNodes.stripeBr, 'translate(100%, 100%)', RESULT_MOTION.stripeStaggerMs);

          const animateDotRows = (rows: HTMLElement[], offset: number, baseDelay: number) => {
            rows.forEach((row, idx) => {
              row.style.setProperty('visibility', 'visible');
              const handle = trackBase(tweenFrames(row, ['top', 'opacity'], [
                { top: `${offset}px`, opacity: '0', easing: RESULT_MOTION.enterEasing },
                { top: '0px', opacity: '1' },
              ], { channel: 'result-dots', duration: RESULT_MOTION.dotsMs, delay: baseDelay + idx * RESULT_MOTION.dotsRowStaggerMs, end: { top: '0px', opacity: '1' } }));
              void handle.finished.then(completed => {
                if (!completed || !row.isConnected) return;
                row.style.removeProperty('visibility');
                row.style.removeProperty('top');
                row.style.removeProperty('opacity');
              });
            });
          };
          animateDotRows(decorNodes.topDotRows, -RESULT_MOTION.dotsOffset, 0);
          animateDotRows(decorNodes.bottomDotRows, RESULT_MOTION.dotsOffset, RESULT_MOTION.dotsBottomDelayMs);
        };

        const curtainHandle = addTask(track1(tweenFrames(curtainNode, ['transform', 'opacity'], [
          { transform: 'translateY(100%)', opacity: '0', easing: RESULT_MOTION.curtainEasing },
          { transform: 'translateY(0%)', opacity: '1' },
        ], { channel: 'result-curtain', duration: RESULT_MOTION.curtainMs, delay: RESULT_MOTION.curtainStartMs, end: { transform: 'translateY(0%)', opacity: '1' } })));
        if (typeof view.win.setTimeout === 'function') {
          shadowTimer = view.win.setTimeout(() => {
            shadowTimer = undefined;
            if (active !== r || phase !== 'items' || introSettled || !rootNode?.isConnected) return;
            rootNode.dataset.resultShadow = 'off';
          }, RESULT_MOTION.curtainStartMs);
        }
        void curtainHandle.finished.then(completed => {
          if (!completed || active !== r || phase !== 'items') return;
          notifyCurtainCovered();
          playDecorEntrance();
        });

        const titleRiseEnd: Record<string, string> = ok ? { top: `${RESULT_LAYOUT['title-y']}px`, color: COLORS.ink } : { top: `${RESULT_LAYOUT['title-y']}px` };
        const titleRise = addTask(track1(tweenFrames(titleNode, ok ? ['top', 'color'] : ['top'], ok
          ? [{ top: `${RESULT_LAYOUT['intro-title-y']}px`, color: COLORS.white, easing: RESULT_MOTION.curtainEasing }, { top: `${RESULT_LAYOUT['title-y']}px`, color: COLORS.ink }]
          : [{ top: `${RESULT_LAYOUT['intro-title-y']}px`, easing: RESULT_MOTION.curtainEasing }, { top: `${RESULT_LAYOUT['title-y']}px` }],
        { channel: 'result-title-rise', duration: RESULT_MOTION.curtainMs, delay: RESULT_MOTION.curtainStartMs, end: titleRiseEnd })));
        void titleRise.finished.then(completed => {
          if (!completed || !titleNode?.isConnected) return;
          titleNode.style.removeProperty('top');
          titleNode.style.removeProperty('color');
        });

        const subRiseEnd: Record<string, string> = ok ? { top: `${RESULT_LAYOUT['subtitle-y']}px` } : { top: `${RESULT_LAYOUT['subtitle-y']}px`, color: COLORS.ink };
        const subRise = addTask(track1(tweenFrames(subtitleNode, ok ? ['top'] : ['top', 'color'], ok
          ? [{ top: `${RESULT_LAYOUT['intro-subtitle-y']}px`, easing: RESULT_MOTION.curtainEasing }, { top: `${RESULT_LAYOUT['subtitle-y']}px` }]
          : [{ top: `${RESULT_LAYOUT['intro-subtitle-y']}px`, color: COLORS.white, easing: RESULT_MOTION.curtainEasing }, { top: `${RESULT_LAYOUT['subtitle-y']}px`, color: COLORS.ink }],
        { channel: 'result-subtitle-rise', duration: RESULT_MOTION.curtainMs, delay: RESULT_MOTION.curtainStartMs, end: subRiseEnd })));
        void subRise.finished.then(completed => {
          if (!completed || !subtitleNode?.isConnected) return;
          subtitleNode.style.removeProperty('top');
          subtitleNode.style.removeProperty('color');
        });

        // Act 3: Sales roll + staggered items + continue button
        addTask(slideIn(track1, salesNode, 'margin-top', RESULT_MOTION.salesOffset, RESULT_MOTION.headerMs, RESULT_MOTION.salesDelayMs, 'result-header'));
        addTask(slideIn(track1, buttonNode, 'margin-top', RESULT_MOTION.continueOffset, RESULT_MOTION.continueMs, continueDelay, 'result-continue'));

        if (r.sales > 0) {
          let resolveSales!: () => void;
          page1Tasks.push(new Promise<void>(resolve => { resolveSales = resolve; }));
          const since = view.win.performance.now();
          const rollSales = (now: number) => {
            const elapsed = now - since - RESULT_MOTION.salesDelayMs;
            if (elapsed < 0) {
              salesFrame = view.win.requestAnimationFrame(rollSales);
              return;
            }
            const rawT = Math.min(1, elapsed / rollMs);
            const easedT = sampleCubicBezier(RESULT_MOTION.enterEasing, rawT);
            const value = rawT >= 1 ? r.sales : Math.floor(r.sales * easedT);
            if (salesAmount) salesAmount.textContent = money(value);
            if (rawT < 1) {
              salesFrame = view.win.requestAnimationFrame(rollSales);
              return;
            }
            salesFrame = undefined;
            if (!salesNode || !salesNode.isConnected) { resolveSales(); return; }
            const hop = track1(tweenFrames(salesNode, ['margin-top', 'color'], [
              { marginTop: '0px', color: RESULT_QUALITY.gold, easing: RESULT_MOTION.enterEasing },
              { offset: 0.28, marginTop: `-${RESULT_MOTION.salesHopOffset}px`, color: RESULT_QUALITY.gold, easing: RESULT_MOTION.enterEasing },
              { offset: 0.62, marginTop: '0px', color: RESULT_QUALITY.gold, easing: RESULT_MOTION.enterEasing },
              { marginTop: '0px', color: COLORS.ink },
            ], { channel: 'result-sales-hop', duration: RESULT_MOTION.salesHopMs, end: { 'margin-top': '0px', color: COLORS.ink } }));
            void hop.finished.then(completed => {
              if (completed && salesNode?.isConnected) {
                salesNode.style.removeProperty('margin-top');
                salesNode.style.removeProperty('color');
              }
              resolveSales();
            });
          };
          salesFrame = view.win.requestAnimationFrame(rollSales);
        }

        void Promise.all(page1Tasks).then(() => {
          if (active !== r || phase !== 'items' || introSettled) return;
          introSettled = true;
          if (rootNode) rootNode.dataset.resultIntro = 'settled';
        });
      });
    },
    next() {
      if (!active || phase !== 'items' || !rootNode || !buttonNode) return;
      phase = 'rank';
      snapPage1ToEnd(active);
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

      const slideWidth = RESULT_MOTION.pageSlideWidth;
      if (leaving?.isConnected) {
        leaving.inert = true;
        const exitHandle = track2(tweenFrames(leaving, ['left'], [
          { left: '0px', easing: RESULT_MOTION.pageSwitchEasing },
          { left: `${-slideWidth}px` },
        ], {
          channel: 'result-page',
          duration: RESULT_MOTION.pageSwitchMs,
          delay: RESULT_MOTION.pageSwitchDelayMs,
          end: { left: `${-slideWidth}px` },
        }));
        void exitHandle.finished.then(() => {
          if (!leaving.isConnected) return;
          view.uiCtx.release(leaving);
          leaving.remove();
        });
      }

      const cardX = RESULT_LAYOUT['card-x'];
      const enterHandle = track2(tweenFrames(card, ['left'], [
        { left: `${slideWidth + cardX}px`, easing: RESULT_MOTION.pageSwitchEasing },
        { left: `${cardX}px` },
      ], {
        channel: 'result-page',
        duration: RESULT_MOTION.pageSwitchMs,
        delay: RESULT_MOTION.pageSwitchDelayMs,
        end: { left: `${cardX}px` },
      }));
      void enterHandle.finished.then(completed => {
        if (!completed || !card.isConnected) return;
        card.style.removeProperty('left');
      });
    },
    leave() {
      if (!active) return;
      active = null;
      phase = 'idle';
      introSettled = false;
      curtainCovered = false;
      cancelSalesRoll();
      cancelImpactTimer();
      cancelShadowTimer();
      cancelBucket(page1Tweens);
      cancelBucket(page2Tweens);
      clickCleanup?.();
      clickCleanup = undefined;
      stopRoll?.();
      stopRoll = undefined;
      rootNode = curtainNode = decorNodes = titleNode = subtitleNode = salesNode = salesAmount = itemsNode = buttonNode = null;
      subtitleChars = [];
      view.rebuild('result-card', '', clearResultCardDataset);
    },
  };
}
