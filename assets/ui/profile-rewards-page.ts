import { diverLevelProgress, type DiverProfileView, type DiverRewardView } from '../../src/logic/diver-profile.ts';
import { creditCopy, creditStar, popBackButton, popButton, popMeritProgress, popPagerButton, popPanel, vectorPath, type UiFactoryContext } from './components.ts';
import { sampleCubicBezier } from './pop-motion.ts';
import { COLORS, CONTRACT_ART, CONTRACT_GRADE_COLORS, MOTION, PROFILE_COLORS as PC, PROFILE_LAYOUT as PL, STROKES } from './tokens.ts';
import { tweenFrames } from './tween.ts';

type Level = DiverRewardView;
export const numberText = (value: number) => value.toLocaleString('en-US');
export const yen = numberText;
export const levelText = (level: number) => 'Lv. ' + String(level).padStart(2, '0');
export const PROFILE_REWARD_PAGE_SIZE = 4;

export function el<K extends keyof HTMLElementTagNameMap>(
  ctx: UiFactoryContext, tag: K, className: string, text?: string,
): HTMLElementTagNameMap[K] {
  const node = ctx.doc.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export function vectorImg(ctx: UiFactoryContext, className: string, viewBox: string, artwork: string) {
  const img = el(ctx, 'img', className);
  img.draggable = false;
  img.alt = '';
  img.src = ['data', 'image/svg+xml,'].join(':') + encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${artwork}</svg>`,
  );
  return img;
}

export function levelBadge(ctx: UiFactoryContext, level: number) {
  return el(ctx, 'span', 'profile-level-badge', levelText(level));
}

export function dialog(root: HTMLElement, label: string) {
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', label);
}

export function halftone(w: number, h: number) {
  let art = '';
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 6; col++) {
      art += `<circle cx="${w - 132 + col * 16}" cy="${h - 64 + row * 14}" r="2.5" fill="${COLORS.halftoneDark}"/>`;
    }
  }
  return art;
}

export function progressDetails(profile: DiverProfileView) {
  const progress = diverLevelProgress(profile.merit, profile.rewards[profile.level - 1]);
  return {
    hint: progress.next ? ['距 ' + levelText(progress.next.level) + ' 还差 ', progress.remaining] : ['MAX 已满级'],
    ratio: progress.ratio,
    badge: numberText(progress.current) + ' / ' + numberText(progress.target),
  };
}

const STATUS_TEXT = { claimed: '已领取', claimable: '可领取', next: '下一级', locked: '未解锁' } as const;

function rewardParts(level: Level): (string | number)[][] {
  const parts: (string | number)[][] = [];
  if (level.license) parts.push([level.license + ' 级合同许可']);
  if (level.money) parts.push([level.money, ' 晋升金']);
  if (level.tickets) parts.push(['合同刷新券 ×' + level.tickets]);
  return parts;
}

function joinRewardParts(parts: (string | number)[][], separator: string) {
  return parts.flatMap((part, index) => index ? [separator, ...part] : part);
}

export function rewardCardCopy(level: Level) {
  const [title, ...rest] = rewardParts(level);
  if (level.level === 1) return [title, ['解锁免费合同']] as const;
  if (level.license && level.money && level.tickets) {
    return [title, [level.money, ' + 刷新券 ×' + level.tickets]] as const;
  }
  return [title, joinRewardParts(rest, ' + ')] as const;
}

export function cardStatus(ctx: UiFactoryContext, level: Level, container: HTMLElement) {
  container.append(levelBadge(ctx, level.level),
    el(ctx, 'span', 'profile-reward-status', STATUS_TEXT[level.status]));
}

const LICENSE_COLORS = {
  C: COLORS.ink, B: CONTRACT_GRADE_COLORS.blue, A: CONTRACT_GRADE_COLORS.blue,
  S: CONTRACT_GRADE_COLORS.purple, SS: CONTRACT_GRADE_COLORS.gold, SSS: CONTRACT_GRADE_COLORS.red,
} as const;

function contractIcon(ctx: UiFactoryContext, license: NonNullable<Level['license']>) {
  const tone = LICENSE_COLORS[license];
  const paper = vectorPath('M7 5H44L58 19V70H7Z', COLORS.ink) +
    vectorPath('M3 2H41L55 16V66H3Z', COLORS.white, COLORS.ink, STROKES.shadowS) +
    vectorPath('M41 2V16H55Z', COLORS.darkTextMuted, COLORS.ink, STROKES.shadowXs) +
    vectorPath('M10 10H34V16H10Z', tone) +
    vectorPath('M10 23H44V27H10Z M10 31H38V35H10Z M10 39H27V43H10Z', COLORS.darkCooldownStroke) +
    vectorPath('M29 40H57L63 46V68H35L29 62Z', COLORS.white, tone, STROKES.shadowS);
  const root = el(ctx, 'span', 'profile-reward-art-piece profile-reward-art-contract');
  root.append(vectorImg(ctx, 'profile-reward-art-image', '0 0 68 74', paper),
    el(ctx, 'span', 'profile-reward-stamp', license));
  return root;
}

function moneyIcon(ctx: UiFactoryContext) {
  const bills = vectorPath('M7 13L50 7L65 19V43L17 51L7 39Z', PC['bill-back'], COLORS.ink, STROKES.shadowXs) +
    vectorPath('M5 10L48 4L61 16V38L13 45L5 34Z', PC['bill-middle'], COLORS.ink, STROKES.shadowXs) +
    vectorPath('M3 7L46 1L58 12V33L11 40L3 30Z', PC.bill, COLORS.ink, STROKES.shadowXs) +
    vectorPath('M13 13L44 8L51 15V25L17 32L10 26V17Z', 'none', COLORS.ink, STROKES.shadowXs) +
    vectorPath('M29 18L58 18L68 30V58L55 69H28L18 55V30Z', COLORS.ink) +
    vectorPath('M26 14H54L65 26V54L52 65H25L15 51V26Z', COLORS.hazardYellow, COLORS.ink, STROKES.shadowS) +
    vectorPath('M29 20H52L59 29V50L50 59H28L21 49V29Z', PC['coin-inner'], PC['coin-rim'], STROKES.shadowXs);
  const root = el(ctx, 'span', 'profile-reward-art-piece profile-reward-art-money');
  const mark = el(ctx, 'span', 'profile-reward-yen');
  mark.append(creditStar(ctx, 'dark'));
  root.append(vectorImg(ctx, 'profile-reward-art-image', '0 0 70 74', bills), mark);
  return root;
}

function ticketIcon(ctx: UiFactoryContext, quantity: number) {
  const ticket = 'M6 17H62V27Q54 30 62 35V46H6V35Q14 31 6 27Z';
  let artwork = '';
  for (let i = quantity - 1; i >= 0; i--) {
    const transform = `rotate(${-Math.min(i * 7, 27)} 34 40) translate(0 ${-Math.min(i * 2, 8)})`;
    const paper = vectorPath(ticket, i ? COLORS.accentCyan : COLORS.ink, COLORS.ink, STROKES.shadowXs);
    const perforation = vectorPath('M22 21V42', 'none', i ? COLORS.ink : COLORS.hazardYellow, STROKES.shadowXs);
    artwork += `<g transform="${transform}">${paper + perforation}</g>`;
  }
  artwork += vectorPath('M49 27A8 8 0 1 0 49 36 M49 21V28H42', 'none', COLORS.hazardYellow, STROKES.shadowXs);
  artwork += vectorPath('M37 44H66L71 49V64H42L37 59Z', COLORS.hazardYellow, COLORS.ink, STROKES.shadowXs);
  const root = el(ctx, 'span', 'profile-reward-art-piece profile-reward-art-ticket');
  root.append(vectorImg(ctx, 'profile-reward-art-image', '0 0 73 74', artwork),
    el(ctx, 'span', 'profile-reward-quantity', '×' + quantity));
  return root;
}

function renderRewardCard(ctx: UiFactoryContext, level: Level) {
  const card = el(ctx, 'button', 'profile-reward-card');
  card.type = 'button';
  card.dataset.uiAction = 'profile-reward-select';
  card.dataset.level = String(level.level);

  const face = ctx.drawPlate(card, 'm', {
    fill: () => card.getAttribute('aria-pressed') === 'true' ? PC.selected : COLORS.white,
    shadow: () => card.getAttribute('aria-pressed') === 'true' ? COLORS.hazardYellow : COLORS.accentCyan,
  });
  const statusLabel = el(ctx, 'span', 'profile-reward-status', level.title);
  face.append(levelBadge(ctx, level.level), statusLabel);
  const art = el(ctx, 'div', 'profile-reward-art');
  const iconBox = ctx.drawPlate(art, 'xs', { fill: () => card.getAttribute('aria-pressed') === 'true' ? PC.warm : PC.paper });
  iconBox.setAttribute('aria-hidden', 'true');
  if (level.license) iconBox.append(contractIcon(ctx, level.license));
  if (level.money) iconBox.append(moneyIcon(ctx));
  if (level.tickets) iconBox.append(ticketIcon(ctx, level.tickets));
  const [title, description] = rewardCardCopy(level);
  const threshold = el(ctx, 'strong', 'profile-reward-threshold');
  const thresholdText = el(ctx, 'span', 'profile-reward-threshold-text');
  const thresholdDot = el(ctx, 'span', 'profile-reward-threshold-dot');
  thresholdDot.setAttribute('aria-hidden', 'true');
  thresholdDot.hidden = true;
  threshold.append(thresholdText, thresholdDot);
  const titleText = el(ctx, 'strong', 'profile-reward-name');
  titleText.append(...creditCopy(ctx, 'dark', title));
  const descriptionText = el(ctx, 'span', 'profile-reward-description');
  descriptionText.append(...creditCopy(ctx, 'dark', description));
  face.append(art, titleText, descriptionText, threshold);
  return {
    card,
    sync({ status, reached, stepMerit }: Level, selectedLevel: number): boolean {
      const prevStatus = card.dataset.rewardStatus;
      const copy = reached ? '已达成' : '本级需 ' + yen(stepMerit);
      const previousPressed = card.getAttribute('aria-pressed');
      const isSelected = level.level === selectedLevel;
      if (thresholdText.textContent !== copy || previousPressed !== String(isSelected)) {
        thresholdText.replaceChildren(...(reached ? [copy] : creditCopy(ctx, isSelected ? 'light' : 'dark', ['本级需 ', stepMerit])));
      }
      const justClaimed = prevStatus === 'claimable' && status === 'claimed';
      if (prevStatus !== status) {
        card.dataset.rewardStatus = status;
      }
      thresholdDot.hidden = status !== 'claimable';
      const pressed = String(level.level === selectedLevel);
      if (card.getAttribute('aria-pressed') !== pressed) {
        card.setAttribute('aria-pressed', pressed);
        ctx.refresh(card);
        ctx.refresh(art);
      }
      return justClaimed;
    },
  };
}

function attachRewardRail(rail: HTMLElement, previous: HTMLButtonElement, next: HTMLButtonElement) {
  const step = PL['reward-card-w'] + PL['reward-card-gap'];
  const pageWidth = PROFILE_REWARD_PAGE_SIZE * step;
  const maxScroll = () => Math.max(0, rail.scrollWidth - rail.clientWidth);
  const clampScroll = (left: number) => Math.max(0, Math.min(maxScroll(), left));
  const reducedMotion = () =>
    rail.ownerDocument.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

  let targetScroll = 0;
  let scrollRaf: number | undefined;
  const cancelScrollAnim = () => {
    if (scrollRaf !== undefined) {
      rail.ownerDocument.defaultView?.cancelAnimationFrame(scrollRaf);
      scrollRaf = undefined;
    }
  };
  const syncPagers = () => {
    previous.disabled = rail.scrollLeft < 1;
    next.disabled = maxScroll() - rail.scrollLeft < 1;
  };
  const move = (left: number) => {
    targetScroll = clampScroll(left);
    rail.scrollLeft = targetScroll;
    syncPagers();
  };
  const scrollTo = (left: number, animate = true) => {
    const view = rail.ownerDocument.defaultView;
    const goal = clampScroll(left);
    targetScroll = goal;
    cancelScrollAnim();
    if (!animate || reducedMotion() || !view || typeof view.requestAnimationFrame !== 'function') {
      move(goal);
      return;
    }
    const start = rail.scrollLeft;
    if (Math.abs(goal - start) < 1) {
      move(goal);
      return;
    }
    const startTime = view.performance.now();
    const tick = (now: number) => {
      const elapsed = now - startTime;
      const u = Math.min(1, elapsed / MOTION.profileRewardScrollMs);
      const eased = sampleCubicBezier(MOTION.modalEnter.easing, u);
      rail.scrollLeft = start + (goal - start) * eased;
      syncPagers();
      if (u < 1 && rail.isConnected) {
        scrollRaf = view.requestAnimationFrame(tick);
      } else {
        scrollRaf = undefined;
        rail.scrollLeft = goal;
        syncPagers();
      }
    };
    scrollRaf = view.requestAnimationFrame(tick);
  };

  rail.addEventListener('scroll', syncPagers);
  rail.addEventListener('wheel', event => {
    const delta = event.deltaX || event.deltaY;
    if (!delta) return;
    event.preventDefault();
    cancelScrollAnim();
    const unit = event.deltaMode === 1 ? PL['reward-card-gap'] : event.deltaMode === 2 ? rail.clientWidth : 1;
    move(rail.scrollLeft + delta * unit);
  }, { passive: false });

  let drag: { pointerId: number; startX: number; startLeft: number; zoom: number; moved: boolean } | undefined;
  let suppressClick = false;
  rail.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    cancelScrollAnim();
    suppressClick = false;
    drag = {
      pointerId: event.pointerId, startX: event.clientX, startLeft: rail.scrollLeft,
      zoom: rail.getBoundingClientRect().width / rail.clientWidth, moved: false,
    };
  });
  rail.addEventListener('pointermove', event => {
    if (drag?.pointerId !== event.pointerId) return;
    const delta = (drag.startX - event.clientX) / drag.zoom;
    if (!drag.moved) {
      if (Math.abs(delta) < CONTRACT_ART.dragThreshold) return;
      drag.moved = suppressClick = true;
      rail.setPointerCapture(event.pointerId);
      rail.classList.add('is-dragging');
    }
    move(drag.startLeft + delta);
  });
  const endDrag = (event: PointerEvent) => {
    if (drag?.pointerId !== event.pointerId) return;
    const wasMoved = drag.moved;
    rail.classList.remove('is-dragging');
    drag = undefined;
    if (wasMoved) {
      setTimeout(() => { suppressClick = false; }, 0);
    }
  };
  rail.addEventListener('pointerup', endDrag);
  rail.addEventListener('pointercancel', endDrag);
  rail.addEventListener('lostpointercapture', endDrag);
  rail.addEventListener('pointerleave', event => {
    if (!drag?.moved) endDrag(event);
  });
  rail.addEventListener('click', event => {
    if (event.detail === 0 || !suppressClick) return;
    suppressClick = false;
    event.stopPropagation();
    event.preventDefault();
  }, { capture: true });

  return {
    page(delta: number) {
      const base = scrollRaf !== undefined ? targetScroll : rail.scrollLeft;
      scrollTo(base + delta * pageWidth, true);
    },
    reveal(level: number) {
      scrollTo(Math.floor((level - 1) / PROFILE_REWARD_PAGE_SIZE) * pageWidth, false);
    },
    center(level: number, animate = true) {
      if (rail.clientWidth > 0) {
        const cardCenter = (level - 1) * step + PL['reward-card-w'] / 2 + PL['reward-rail-pad'];
        scrollTo(cardCenter - rail.clientWidth / 2, animate);
      } else {
        scrollTo(Math.floor((level - 1) / PROFILE_REWARD_PAGE_SIZE) * pageWidth, animate);
      }
    },
  };
}

export function renderLevelRewards(ctx: UiFactoryContext, profile: DiverProfileView) {
  let selectedLevel = (profile.rewards.find(level => level.status === 'claimable')
    ?? profile.rewards.find(level => level.status === 'next')
    ?? profile.rewards[profile.level - 1]).level;
  const back = popBackButton(ctx, { label: '返回档案', action: 'profile-back' });
  back.classList.add('profile-reward-back');
  const panel = popPanel(ctx, {
    title: '等级与奖励', headerAction: back,
    className: 'profile-panel profile-rewards-panel', decorate: halftone,
    headerWedge: [PL['reward-wedge-top'], PL['reward-wedge-bottom']],
  });
  dialog(panel.root, '等级与奖励');

  const progressCard = el(ctx, 'section', 'profile-rewards-progress-card');
  const progressFace = ctx.drawPlate(progressCard, 'm');
  const progress = progressDetails(profile);
  const progressHeader = el(ctx, 'div', 'profile-progress-heading');
  const hint = el(ctx, 'span', 'profile-progress-hint');
  hint.append(...creditCopy(ctx, 'dark', progress.hint));
  progressHeader.append(levelBadge(ctx, profile.level),
    el(ctx, 'strong', 'profile-section-title', profile.title), hint);
  progressFace.append(progressHeader, popMeritProgress(ctx, progress.ratio, progress.badge));

  const pagers = el(ctx, 'div', 'profile-reward-pagers');
  const previous = popPagerButton(ctx, 'prev', 'profile-reward-page');
  previous.dataset.delta = '-1';
  const next = popPagerButton(ctx, 'next', 'profile-reward-page');
  next.dataset.delta = '1';
  pagers.append(previous, next);

  const rail = el(ctx, 'div', 'profile-reward-rail');
  const carousel = attachRewardRail(rail, previous, next);
  const cards = profile.rewards.map(level => renderRewardCard(ctx, level));
  for (const { card } of cards) rail.append(card);

  const footer = el(ctx, 'section', 'profile-reward-footer');
  const description = el(ctx, 'strong', 'profile-reward-detail');
  const claim = popButton(ctx, {
    label: '领取奖励', action: 'profile-claim', tier: 's', variant: 'selected', className: 'profile-reward-claim',
  });
  const claimText = claim.querySelector('.pop-btn-label')!;
  ctx.drawPlate(footer, 'm').append(description, claim);

  panel.body.append(progressCard, el(ctx, 'h3', 'profile-reward-heading', '晋升奖励'), pagers, rail, footer);
  const reducedMotion = () =>
    panel.root.ownerDocument.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

  function playClaimFeedback(card: HTMLElement) {
    if (reducedMotion()) return;
    const bounce = tweenFrames(card, ['margin-top'], [
      { marginTop: '0px' },
      { marginTop: `-${MOTION.profileRewardClaimBounceOffset}px` },
      { marginTop: '0px' },
    ], {
      channel: 'reward-claim',
      duration: MOTION.profileRewardClaimBounceMs,
      easing: MOTION.modalEnter.easing,
      end: { marginTop: '0px' },
    });
    void bounce.finished.then(completed => {
      if (completed && card.isConnected) card.style.removeProperty('margin-top');
    });
    for (const artImg of card.querySelectorAll<HTMLElement>('.profile-reward-art-image')) {
      const pop = tweenFrames(artImg, ['transform'], [
        { transform: 'scale(1.18)' },
        { transform: 'scale(0.96)' },
        { transform: 'scale(1)' },
      ], {
        channel: 'reward-claim-art',
        duration: MOTION.profileRewardClaimIconMs,
        easing: MOTION.modalEnter.easing,
        end: { transform: 'scale(1)' },
      });
      void pop.finished.then(completed => {
        if (completed && artImg.isConnected) artImg.style.removeProperty('transform');
      });
    }
  }

  function sync(nextProfile: DiverProfileView) {
    profile = nextProfile;
    for (const level of profile.rewards) {
      const entry = cards[level.level - 1];
      if (entry.sync(level, selectedLevel)) playClaimFeedback(entry.card);
    }
    const selected = profile.rewards[selectedLevel - 1];
    const { status } = selected;
    const detail = [levelText(selectedLevel) + '   ', ...joinRewardParts(rewardParts(selected), '  +  ')];
    const label = status === 'claimed' ? ['已领取'] : status === 'claimable' ? ['领取奖励']
      : ['还差 ', selected.remaining, ' 解锁'];
    if (description.textContent !== detail.map(part => typeof part === 'number' ? yen(part) : part).join('')) {
      description.replaceChildren(...creditCopy(ctx, 'dark', detail));
    }
    if (claimText.textContent !== label.map(part => typeof part === 'number' ? yen(part) : part).join('')) {
      claimText.replaceChildren(...creditCopy(ctx, 'dark', label));
    }
    if (claim.disabled !== (status !== 'claimable')) claim.disabled = status !== 'claimable';
    if (claim.dataset.level !== String(selectedLevel)) claim.dataset.level = String(selectedLevel);
  }
  sync(profile);
  return {
    root: panel.root,
    sync,
    select(level: number) {
      if (level === selectedLevel) return;
      selectedLevel = level;
      sync(profile);
      carousel.center(level, true);
      if (!reducedMotion()) {
        const handle = tweenFrames(description, ['margin-top', 'opacity'], [
          { marginTop: `${MOTION.profileRewardDetailOffset}px`, opacity: '0', easing: MOTION.modalEnter.easing },
          { marginTop: '0px', opacity: '1' },
        ], {
          channel: 'reward-detail',
          duration: MOTION.profileRewardDetailMs,
          end: { marginTop: '0px', opacity: '1' },
        });
        void handle.finished.then(completed => {
          if (completed && description.isConnected) {
            description.style.removeProperty('margin-top');
            description.style.removeProperty('opacity');
          }
        });
      }
    },
    page: carousel.page,
    revealSelection: () => carousel.reveal(selectedLevel),
  };
}
