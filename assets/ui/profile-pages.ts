import {
  DIVER_AVATAR_IDS, DIVER_LEVELS, DIVER_NICKNAME_MAX, DIVER_SIGNATURE_MAX, type DiverProfileView,
} from '../../src/logic/diver-profile.ts';
import {
  popBackButton, popButton, popMeritProgress, popPagerButton, popPanel, vectorPath, type UiFactoryContext,
} from './components.ts';
import { UI_ICONS } from './registry.ts';
import {
  COLORS, CONTRACT_ART, CONTRACT_GRADE_COLORS, MOTION, OFFSETS, PROFILE_COLORS as PC, PROFILE_LAYOUT as PL,
  STROKES, chamferPolygonPath,
} from './tokens.ts';
import { sampleCubicBezier } from './pop-motion.ts';
import { cancelTweens, tweenFrames, tweenTo } from './tween.ts';

type ProfileField = 'nickname' | 'signature' | 'avatarId';
type Level = typeof DIVER_LEVELS[number];
const AVATAR_NAMES = ['经典打捞头盔', '深海探照黄盔', '亮青涂装面罩', '红宝石潜渊面甲'];
const AVATAR_VISORS = [COLORS.accentCyan, COLORS.hazardYellow, COLORS.accentCyan, COLORS.darkTextMuted];
const AVATAR_BACKS = [COLORS.hazardYellow, COLORS.hazardYellow, COLORS.accentCyan, PC.track];
const SIGNATURE_PLACEHOLDER = '尚未输入签名（点击编辑）';
const numberText = (value: number) => value.toLocaleString('en-US');
const yen = (value: number) => '¥ ' + numberText(value);
const levelText = (level: number) => 'Lv. ' + String(level).padStart(2, '0');
const PROFILE_REWARD_PAGE_SIZE = 4;

function el<K extends keyof HTMLElementTagNameMap>(
  ctx: UiFactoryContext, tag: K, className: string, text?: string,
): HTMLElementTagNameMap[K] {
  const node = ctx.doc.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function editControl(ctx: UiFactoryContext, field: ProfileField, label: string, className: string) {
  const button = el(ctx, 'button', 'profile-edit-control ' + className);
  button.type = 'button';
  button.dataset.uiAction = 'profile-edit';
  button.dataset.field = field;
  button.setAttribute('aria-label', label);
  return button;
}

function vectorImg(ctx: UiFactoryContext, className: string, viewBox: string, artwork: string) {
  const img = el(ctx, 'img', className);
  img.draggable = false;
  img.alt = '';
  img.src = ['data', 'image/svg+xml,'].join(':') + encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}">${artwork}</svg>`,
  );
  return img;
}

export function renderProfileAvatar(ctx: UiFactoryContext, avatarId: number): HTMLImageElement {
  if (avatarId === 0) {
    const avatar = el(ctx, 'img', 'profile-avatar-art');
    avatar.src = ctx.resolveUrl(UI_ICONS.avatarDefault);
    avatar.alt = '';
    avatar.draggable = false;
    return avatar;
  }
  return vectorImg(ctx, 'profile-avatar-art', '0 0 88 88',
    vectorPath('M2 2H86V86H2Z', AVATAR_BACKS[avatarId], COLORS.ink, STROKES.control) +
    vectorPath('M30 17H58L68 27V57L60 65H28L20 57V27Z M22 61H66V69H22Z', COLORS.ink) +
    vectorPath('M32 29H56L60 33V47L56 51H32L28 47V33Z', AVATAR_VISORS[avatarId]) +
    vectorPath('M42 29H46V51H42Z M28 38H60V42H28Z', COLORS.ink));
}

function levelBadge(ctx: UiFactoryContext, level: number) {
  return el(ctx, 'span', 'profile-level-badge', levelText(level));
}

function dialog(root: HTMLElement, label: string) {
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', label);
}

function halftone(w: number, h: number) {
  let art = '';
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 6; col++) {
      art += `<circle cx="${w - 132 + col * 16}" cy="${h - 64 + row * 14}" r="2.5" fill="${COLORS.halftoneDark}"/>`;
    }
  }
  return art;
}

function detailLine(ctx: UiFactoryContext, key: string, value: string) {
  const row = el(ctx, 'div', 'profile-detail-line');
  row.append(el(ctx, 'span', 'profile-detail-label', key), el(ctx, 'strong', 'profile-detail-value', value));
  return row;
}

const COVER_MENU_ITEMS: readonly {
  readonly field: ProfileField;
  readonly label: string;
  readonly icon: string;
}[] = [
  {
    field: 'nickname', label: '昵称',
    icon: vectorPath('M4 17L14.5 6.5L17.5 9.5L7 20H4Z M16 5L17.5 3.5L20.5 6.5L19 8Z', COLORS.ink),
  },
  {
    field: 'signature', label: '个性签名',
    icon: vectorPath('M4 7H20 M4 12H16 M4 17H11', 'none', COLORS.ink, 2.5),
  },
  {
    field: 'avatarId', label: '头像',
    icon: vectorPath('M6 17V11A6 6 0 0 1 18 11V17 M4 17H20V20H4Z', 'none', COLORS.ink, 2.5),
  },
];

function coverDropdownMenu(ctx: UiFactoryContext) {
  const menu = el(ctx, 'div', 'profile-cover-menu');
  menu.hidden = true;
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', '编辑工牌');
  const face = ctx.drawPlate(menu, 'm', { shadow: COLORS.accentCyan });
  for (const entry of COVER_MENU_ITEMS) {
    const item = el(ctx, 'button', 'profile-cover-menu-item');
    item.type = 'button';
    item.setAttribute('role', 'menuitem');
    item.dataset.uiAction = 'profile-edit';
    item.dataset.field = entry.field;
    ctx.drawPlate(item, 'xs', {
      fill: () => item.dataset.hovered === 'true' ? COLORS.hazardYellow : COLORS.white,
    });
    item.addEventListener('pointerenter', () => {
      item.dataset.hovered = 'true';
      ctx.refresh(item);
    });
    item.addEventListener('pointerleave', () => {
      if (!item.dataset.hovered) return;
      delete item.dataset.hovered;
      ctx.refresh(item);
    });
    item.append(
      vectorImg(ctx, 'profile-cover-menu-icon', '0 0 24 24', entry.icon),
      el(ctx, 'span', 'profile-cover-menu-label', entry.label),
    );
    face.append(item);
  }
  return menu;
}

function profileCard(ctx: UiFactoryContext, profile: DiverProfileView, cash: number) {
  const root = el(ctx, 'section', 'profile-id-card');
  const face = ctx.drawPlate(root, 'm', { shadow: COLORS.accentCyan });
  const cover = el(ctx, 'div', 'profile-id-cover');
  ctx.draw(cover, (w, h) => ({
    stroke: STROKES.control,
    markup: vectorPath(`M0 0H${w}V${h}H0Z`, PC.cover, COLORS.ink, STROKES.control) +
      vectorPath(`M0 ${h}L${w * .68} 0H${w * .84}L${w * .16} ${h}Z M${w * .38} ${h}L${w} ${h * .08}V${h * .27}L${w * .54} ${h}Z`, PC['cover-deep']) +
      vectorPath(`M${w * .14} ${h}L${w * .68} 0H${w * .75}L${w * .22} ${h}Z`, PC['cover-stripe']),
  }));
  const avatar = editControl(ctx, 'avatarId', '更换头像', 'profile-id-avatar');
  avatar.dataset.currentAvatarId = String(profile.avatarId);
  avatar.append(renderProfileAvatar(ctx, profile.avatarId));
  const more = el(ctx, 'button', 'profile-edit-control profile-cover-more');
  more.type = 'button';
  more.dataset.uiAction = 'profile-cover-menu-toggle';
  more.setAttribute('aria-label', '更多编辑');
  more.setAttribute('aria-haspopup', 'menu');
  more.setAttribute('aria-expanded', 'false');
  ctx.drawPlate(more, 'xs', {
    shadow: COLORS.accentCyan,
    offset: OFFSETS.s,
    outline: (w, h) => chamferPolygonPath(w - OFFSETS.s, h - OFFSETS.s, PL['cover-more-cut']),
    decorate: () => {
      const radius = PL['cover-more-dot'] / 2;
      return [0, 1, 2].map(index => {
        const x = PL['cover-more-dot-x'] + index * PL['cover-more-dot-step'] + radius;
        return `<circle cx="${x}" cy="${PL['cover-more-dot-y'] + radius}" r="${radius}" fill="${COLORS.ink}"/>`;
      }).join('');
    },
  });
  cover.append(el(ctx, 'span', 'profile-cover-tag', 'DEEP SALVAGE'), more, coverDropdownMenu(ctx), avatar,
    el(ctx, 'span', 'profile-cover-label', '深海打捞部 正式船员'));

  const nickname = editControl(ctx, 'nickname', '修改昵称', 'profile-id-nickname');
  nickname.append(el(ctx, 'strong', 'profile-id-name', profile.nickname),
    vectorImg(ctx, 'profile-edit-icon', '0 0 20 20',
      vectorPath('M2 14L13 3L17 7L6 18H2Z M14 2L16 0L20 4L18 6Z', COLORS.ink)));
  const fields = el(ctx, 'div', 'profile-id-fields');
  const level = DIVER_LEVELS[profile.level - 1];
  fields.append(
    detailLine(ctx, '潜水证等级', levelText(profile.level) + '  ' + level.title),
    detailLine(ctx, '持有现金', yen(cash)),
    detailLine(ctx, '最高合同许可', profile.highestLicense + ' 级'),
    detailLine(ctx, '所属分部', '第七深海回收站'),
    detailLine(ctx, '入职天数', '—'),
  );

  const signature = editControl(ctx, 'signature', '修改个性签名', 'profile-id-signature');
  ctx.drawPlate(signature, 'xs', { fill: PC.paper }).append(
    el(ctx, 'span', 'profile-id-signature-text', profile.signature || SIGNATURE_PLACEHOLDER),
  );
  face.append(cover, nickname, el(ctx, 'p', 'profile-id-number', 'ID: —'), fields,
    el(ctx, 'h3', 'profile-id-sig-title', '个性签名'), signature);
  return root;
}

function progressDetails(profile: DiverProfileView) {
  const next = DIVER_LEVELS[profile.level];
  const max = DIVER_LEVELS[DIVER_LEVELS.length - 1];
  return {
    hint: next ? '距 ' + levelText(next.level) + ' 还差 ' + yen(next.merit - profile.merit) : 'MAX · 已满级',
    ratio: next ? profile.merit / next.merit : 1,
    badge: numberText(profile.merit) + ' / ' + numberText(next ? next.merit : max.merit),
  };
}

function rewardStatus(profile: DiverProfileView, level: Level) {
  if (level.level === 1 || profile.claimedLevels.includes(level.level)) return 'claimed';
  if (profile.level >= level.level) return 'claimable';
  return level.level === profile.level + 1 ? 'next' : 'locked';
}

const STATUS_TEXT = { claimed: '已领取', claimable: '可领取', next: '下一级', locked: '未解锁' } as const;

function rewardParts(level: Level): string[] {
  const parts: string[] = [];
  if (level.license) parts.push(level.license + ' 级合同许可');
  if (level.money) parts.push(yen(level.money) + ' 晋升金');
  if (level.tickets) parts.push('合同刷新券 ×' + level.tickets);
  return parts;
}

function rewardCardCopy(level: Level) {
  const [title, ...rest] = rewardParts(level);
  if (level.level === 1) return [title, '解锁免费兜底合同'];
  if (level.license && level.money && level.tickets) {
    return [title, yen(level.money) + ' + 刷新券 ×' + level.tickets];
  }
  return [title, rest.join(' + ')];
}

function cardStatus(ctx: UiFactoryContext, profile: DiverProfileView, level: Level, container: HTMLElement) {
  container.append(levelBadge(ctx, level.level),
    el(ctx, 'span', 'profile-reward-status', STATUS_TEXT[rewardStatus(profile, level)]));
}

function nextButton(ctx: UiFactoryContext, label: string, action: string, className: string) {
  return popButton(ctx, {
    label, tier: 'xs', shadow: 'none', iconSrc: UI_ICONS.chevronRight, action,
    className: 'profile-next ' + className,
  });
}

function profileSummary(ctx: UiFactoryContext, profile: DiverProfileView) {
  const root = el(ctx, 'section', 'profile-summary');
  const face = ctx.drawPlate(root, 'm', { shadow: COLORS.accentCyan });
  const progress = progressDetails(profile);
  const heading = el(ctx, 'div', 'profile-summary-heading');
  const rewardsBtn = nextButton(ctx, '奖励详情', 'profile-rewards', 'profile-rewards-link');
  const dot = el(ctx, 'span', 'profile-rewards-dot');
  dot.hidden = !profile.hasUnclaimedLevelRewards;
  dot.setAttribute('aria-hidden', 'true');
  (rewardsBtn.querySelector('.pop-face') ?? rewardsBtn).append(dot);
  heading.append(el(ctx, 'h3', 'profile-section-title', '潜水证等级'), levelBadge(ctx, profile.level),
    el(ctx, 'span', 'profile-summary-hint', progress.hint + (profile.level < DIVER_LEVELS.length ? ' 打捞功勋' : '')),
    rewardsBtn);
  const rail = el(ctx, 'div', 'profile-mini-rail');
  const start = Math.min(profile.level - 1, DIVER_LEVELS.length - PROFILE_REWARD_PAGE_SIZE);
  for (const level of DIVER_LEVELS.slice(start, start + PROFILE_REWARD_PAGE_SIZE)) {
    const card = el(ctx, 'article', 'profile-mini-card');
    card.dataset.rewardStatus = rewardStatus(profile, level);
    const content = ctx.drawPlate(card, 'xs', { fill: level.level === profile.level + 1 ? PC.warm : PC.paper });
    const [title, description] = rewardCardCopy(level);
    cardStatus(ctx, profile, level, content);
    content.append(el(ctx, 'strong', 'profile-mini-name', title), el(ctx, 'span', 'profile-mini-copy', description));
    rail.append(card);
  }
  face.append(heading, popMeritProgress(ctx, progress.ratio, progress.badge, true), rail);
  return root;
}

function clockText(seconds: number) {
  const total = Math.floor(seconds);
  return String(Math.floor(total / 60)).padStart(2, '0') + ':' + String(total % 60).padStart(2, '0');
}

function profileStats(ctx: UiFactoryContext, profile: DiverProfileView) {
  const s = profile.stats;
  const knownOutcomes = s.successfulDives + s.rescues;
  const rate = knownOutcomes ? (100 * s.successfulDives / knownOutcomes).toFixed(1) + '%' : '—';
  const root = el(ctx, 'section', 'profile-stats');
  const face = ctx.drawPlate(root, 'm', { shadow: COLORS.accentCyan });
  const heading = el(ctx, 'div', 'profile-stats-heading');
  heading.append(el(ctx, 'h3', 'profile-section-title', '历史打捞数据'),
    el(ctx, 'span', 'profile-stats-kicker', 'CAREER SALVAGE OVERVIEW'),
    nextButton(ctx, '查看详细数据', 'profile-details', 'profile-details-link'));
  const grid = el(ctx, 'div', 'profile-stat-grid');
  for (const [name, value] of [
    ['累计下潜次数', numberText(s.dives) + ' 次'], ['安全撤离率', rate],
    ['累计打捞总值', yen(profile.merit)], ['单次最高收益', yen(s.bestSalvage)],
    ['最深下潜深度', s.deepestMeters === null ? '—' : numberText(Math.round(s.deepestMeters)) + ' m'], ['平均探索时间', clockText(s.averageExplorationSeconds)],
  ]) {
    const metric = el(ctx, 'div', 'profile-stat-metric');
    ctx.drawPlate(metric, 'xs', { fill: PC.paper }).append(
      el(ctx, 'span', 'profile-stat-label', name), el(ctx, 'strong', 'profile-stat-value', value),
    );
    grid.append(metric);
  }
  const details = el(ctx, 'div', 'profile-stat-breakdown');
  details.append(detailLine(ctx, '开启宝箱', numberText(s.openedChests) + ' 个'),
    detailLine(ctx, '稀有藏品', numberText(s.rareLoot) + ' 件'),
    detailLine(ctx, '击退深海威胁', numberText(s.defeatedMonsters) + ' 次'),
    detailLine(ctx, '紧急救援记录', numberText(s.rescues) + ' 次'));
  face.append(heading, grid, el(ctx, 'h4', 'profile-stat-caption', '战利品与行动统计'), details);
  return root;
}

export function renderDiverProfile(ctx: UiFactoryContext, profile: DiverProfileView, cash: number): HTMLElement {
  const title = '潜水员档案';
  const { root, body } = popPanel(ctx, {
    title, subtitle: 'DIVER PROFILE // PERSONNEL RECORD', closeAction: 'close-modal', className: 'profile-panel',
    headerWedge: [PL['wedge-top'], PL['wedge-bottom']], decorate: halftone,
  });
  dialog(root, title);
  body.append(profileCard(ctx, profile, cash), profileSummary(ctx, profile), profileStats(ctx, profile));
  return root;
}

export function syncDiverProfile(ctx: UiFactoryContext, node: HTMLElement, profile: DiverProfileView, cash?: number) {
  const name = node.querySelector('.profile-id-name')!;
  if (name.textContent !== profile.nickname) name.textContent = profile.nickname;
  const signature = node.querySelector('.profile-id-signature-text')!;
  const signatureText = profile.signature || SIGNATURE_PLACEHOLDER;
  if (signature.textContent !== signatureText) signature.textContent = signatureText;
  const avatar = node.querySelector<HTMLElement>('.profile-id-avatar')!;
  if (Number(avatar.dataset.currentAvatarId) !== profile.avatarId) {
    avatar.dataset.currentAvatarId = String(profile.avatarId);
    avatar.replaceChildren(renderProfileAvatar(ctx, profile.avatarId));
  }
  if (cash !== undefined) {
    for (const row of node.querySelectorAll('.profile-id-fields .profile-detail-line')) {
      if (row.querySelector('.profile-detail-label')?.textContent === '持有现金') {
        const value = row.querySelector('.profile-detail-value');
        const nextCash = yen(cash);
        if (value && value.textContent !== nextCash) value.textContent = nextCash;
      }
    }
  }
  const dot = node.querySelector<HTMLElement>('.profile-rewards-dot');
  if (dot) {
    if (profile.hasUnclaimedLevelRewards) {
      cancelTweens(dot, 'dot-fade');
      delete dot.dataset.leaving;
      dot.style.removeProperty('opacity');
      dot.style.removeProperty('scale');
      dot.hidden = false;
    } else if (!dot.hidden && dot.dataset.leaving !== 'true') {
      const reduced = dot.ownerDocument.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
      if (reduced) {
        cancelTweens(dot, 'dot-fade');
        dot.style.removeProperty('opacity');
        dot.style.removeProperty('scale');
        dot.hidden = true;
      } else {
        dot.dataset.leaving = 'true';
        void tweenTo(dot, { opacity: 0, scale: 0.4 }, {
          channel: 'dot-fade',
          ...MOTION.profileDotFadeOut,
        }).finished.then(completed => {
          if (!completed || dot.dataset.leaving !== 'true') return;
          delete dot.dataset.leaving;
          dot.hidden = true;
          dot.style.removeProperty('opacity');
          dot.style.removeProperty('scale');
        });
      }
    }
  }
}

const EDITORS = {
  nickname: { title: '修改昵称', subtitle: 'EDIT NICKNAME' },
  signature: { title: '个性签名', ariaTitle: '修改个性签名', subtitle: 'EDIT BIO' },
  avatarId: { title: '更换头像', subtitle: 'SELECT AVATAR' },
} as const;

function profileTextEditor(ctx: UiFactoryContext, value: string, field: 'nickname' | 'signature') {
  const nickname = field === 'nickname';
  const maxLength = nickname ? DIVER_NICKNAME_MAX : DIVER_SIGNATURE_MAX;
  const input = nickname ? el(ctx, 'input', 'profile-editor-input') : el(ctx, 'textarea', 'profile-editor-input');
  input.id = 'profile-edit-' + field;
  input.name = field;
  input.value = value;
  input.maxLength = maxLength;
  if (nickname) (input as HTMLInputElement).type = 'text';

  const heading = el(ctx, 'div', 'profile-editor-label');
  const label = el(ctx, 'label', '', nickname ? '新潜水员昵称' : '工牌签名内容');
  label.htmlFor = input.id;
  const counter = el(ctx, 'span', 'profile-editor-counter');
  const updateCount = () => { counter.textContent = Array.from(input.value).length + ' / ' + maxLength; };
  input.addEventListener('input', updateCount);
  updateCount();
  heading.append(label, counter);

  const fieldBox = el(ctx, 'div', 'profile-editor-field');
  const face = ctx.drawPlate(fieldBox, 'strokeless', { shadow: COLORS.hazardYellow });
  face.append(input);
  return [heading, fieldBox];
}

function avatarEditor(ctx: UiFactoryContext) {
  const preview = el(ctx, 'div', 'profile-avatar-preview');
  ctx.drawPlate(preview, 's', { fill: PC.cover, outline: (w, h) => `M0 0H${w}V${h}H0Z` }).append(
    el(ctx, 'div', 'profile-avatar-preview-art'), el(ctx, 'strong', 'profile-avatar-preview-title'),
  );
  const list = el(ctx, 'div', 'profile-avatar-list');
  for (const [id, name] of AVATAR_NAMES.entries()) {
    const available = DIVER_AVATAR_IDS.some(availableId => availableId === id);
    const row = el(ctx, 'button', 'profile-avatar-option');
    row.type = 'button';
    row.disabled = !available;
    row.dataset.avatarId = String(id);
    if (available) row.dataset.uiAction = 'profile-avatar-select';
    const content = ctx.drawPlate(row, 's', {
      shadow: COLORS.accentCyan,
      fill: () => !available ? PC.row : row.getAttribute('aria-pressed') === 'true' ? PC.selected : COLORS.white,
      border: () => row.getAttribute('aria-pressed') === 'true' ? COLORS.accentCyan : COLORS.ink,
    });
    const avatar = renderProfileAvatar(ctx, id);
    avatar.classList.add('profile-avatar-row-art');
    const choice = el(ctx, 'span', 'profile-avatar-choice');
    ctx.drawPlate(choice, 'xs', { fill: style => style.getPropertyValue('--fx-profile-local-avatar-state-bg').trim() }).append(
      el(ctx, 'span', 'profile-avatar-state', available ? '选择' : '未解锁'),
    );
    content.append(avatar, el(ctx, 'span', 'profile-avatar-row-name', name), choice);
    list.append(row);
  }
  return [preview, el(ctx, 'h3', 'profile-avatar-label', '全部头像'), list];
}

export function syncProfileAvatarEditor(ctx: UiFactoryContext, node: HTMLElement, avatarId: number) {
  const previewArt = node.querySelector<HTMLElement>('.profile-avatar-preview-art')!;
  const previousAvatarId = previewArt.dataset.previewAvatarId;
  if (previousAvatarId !== String(avatarId)) {
    previewArt.dataset.previewAvatarId = String(avatarId);
    const previewImg = renderProfileAvatar(ctx, avatarId);
    previewArt.replaceChildren(previewImg);
    const reduced = previewArt.ownerDocument.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
    if (previousAvatarId !== undefined && !reduced) {
      const handle = tweenFrames(previewImg, ['transform'], [
        { transform: 'scale(0.86)' },
        { transform: 'scale(1.06)' },
        { transform: 'scale(1)' },
      ], {
        channel: 'avatar-preview',
        duration: MOTION.profileAvatarPreviewPopMs,
        easing: MOTION.profileCoverMenuEnter.easing,
        end: { transform: 'scale(1)' },
      });
      void handle.finished.then(completed => {
        if (completed && previewImg.isConnected) previewImg.style.removeProperty('transform');
      });
    }
  }
  node.querySelector('.profile-avatar-preview-title')!.textContent = AVATAR_NAMES[avatarId];
  for (const row of node.querySelectorAll<HTMLButtonElement>('.profile-avatar-option:not(:disabled)')) {
    const selected = Number(row.dataset.avatarId) === avatarId;
    const nextPressed = String(selected);
    const changed = row.getAttribute('aria-pressed') !== nextPressed;
    row.setAttribute('aria-pressed', nextPressed);
    row.querySelector('.profile-avatar-state')!.textContent = selected ? '佩戴中' : '选择';
    if (changed) {
      ctx.refresh(row);
      ctx.refresh(row.querySelector<HTMLElement>('.profile-avatar-choice')!);
    }
  }
}

export function renderProfileEditor(
  ctx: UiFactoryContext, profile: DiverProfileView, field: ProfileField, avatarId: number,
): HTMLElement {
  const copy = EDITORS[field];
  const avatar = field === 'avatarId';
  const { root, body } = popPanel(ctx, {
    ...copy, className: 'profile-panel profile-editor profile-editor--' + field,
    headerWedge: avatar
      ? [PL['editor-wedge-top'] + 18, PL['editor-wedge-bottom'] + 18]
      : [PL['editor-wedge-top'], PL['editor-wedge-bottom']],
  });
  dialog(root, 'ariaTitle' in copy ? copy.ariaTitle : copy.title);
  body.append(...(avatar ? avatarEditor(ctx) : profileTextEditor(ctx, profile[field], field)));
  const footer = el(ctx, 'footer', 'profile-editor-actions');
  footer.append(
    popButton(ctx, { label: '取消', keycap: 'ESC', tier: 's', shadow: 'none', action: 'close-modal', className: 'profile-editor-cancel' }),
    popButton(ctx, { label: avatar ? '确认' : '保存', tier: 'm', variant: 'primary', action: 'profile-save', dataset: { field }, className: 'profile-editor-save' }),
  );
  body.append(footer);
  if (avatar) syncProfileAvatarEditor(ctx, root, avatarId);
  return root;
}

const LICENSE_COLORS = {
  C: COLORS.ink, B: CONTRACT_GRADE_COLORS.b, A: CONTRACT_GRADE_COLORS.blue, S: CONTRACT_GRADE_COLORS.gold, SS: COLORS.accentCyan, SSS: COLORS.accentMagenta,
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
  root.append(vectorImg(ctx, 'profile-reward-art-image', '0 0 70 74', bills), el(ctx, 'span', 'profile-reward-yen', '¥'));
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
  const statusLabel = el(ctx, 'span', 'profile-reward-status');
  face.append(levelBadge(ctx, level.level), statusLabel);
  const art = el(ctx, 'div', 'profile-reward-art');
  const iconBox = ctx.drawPlate(art, 'xs', { fill: () => card.getAttribute('aria-pressed') === 'true' ? PC.warm : PC.paper });
  iconBox.setAttribute('aria-hidden', 'true');
  if (level.license) iconBox.append(contractIcon(ctx, level.license));
  if (level.money) iconBox.append(moneyIcon(ctx));
  if (level.tickets) iconBox.append(ticketIcon(ctx, level.tickets));
  const [title, description] = rewardCardCopy(level);
  face.append(art, el(ctx, 'strong', 'profile-reward-name', title),
    el(ctx, 'span', 'profile-reward-description', description),
    el(ctx, 'strong', 'profile-reward-threshold', level.merit ? '功勋 ' + yen(level.merit) : '已达成'));
  return {
    card,
    sync(profile: DiverProfileView, selectedLevel: number): boolean {
      const prevStatus = card.dataset.rewardStatus;
      const status = rewardStatus(profile, level);
      const justClaimed = prevStatus === 'claimable' && status === 'claimed';
      if (prevStatus !== status) {
        card.dataset.rewardStatus = status;
        statusLabel.textContent = STATUS_TEXT[status];
      }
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
  let selectedLevel = DIVER_LEVELS.find(level => rewardStatus(profile, level) === 'claimable')?.level
    ?? Math.min(profile.level + 1, DIVER_LEVELS.length);
  const back = popBackButton(ctx, { label: '返回档案', action: 'profile-back' });
  back.classList.add('profile-reward-back');
  const panel = popPanel(ctx, {
    title: '等级与奖励', subtitle: 'DIVER LICENSE', headerAction: back,
    className: 'profile-panel profile-rewards-panel', decorate: halftone,
    headerWedge: [PL['reward-wedge-top'], PL['reward-wedge-bottom']],
  });
  dialog(panel.root, '等级与奖励');

  const progressCard = el(ctx, 'section', 'profile-rewards-progress-card');
  const progressFace = ctx.drawPlate(progressCard, 'm');
  const progress = progressDetails(profile);
  const progressHeader = el(ctx, 'div', 'profile-progress-heading');
  progressHeader.append(levelBadge(ctx, profile.level),
    el(ctx, 'strong', 'profile-section-title', DIVER_LEVELS[profile.level - 1].title),
    el(ctx, 'span', 'profile-progress-hint', progress.hint));
  progressFace.append(progressHeader, popMeritProgress(ctx, progress.ratio, progress.badge));

  const pagers = el(ctx, 'div', 'profile-reward-pagers');
  const previous = popPagerButton(ctx, 'prev', 'profile-reward-page');
  previous.dataset.delta = '-1';
  const next = popPagerButton(ctx, 'next', 'profile-reward-page');
  next.dataset.delta = '1';
  pagers.append(previous, next);

  const rail = el(ctx, 'div', 'profile-reward-rail');
  const carousel = attachRewardRail(rail, previous, next);
  const cards = DIVER_LEVELS.map(level => renderRewardCard(ctx, level));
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
    for (const entry of cards) {
      if (entry.sync(profile, selectedLevel)) playClaimFeedback(entry.card);
    }
    const selected = DIVER_LEVELS[selectedLevel - 1];
    const status = rewardStatus(profile, selected);
    const detail = levelText(selectedLevel) + '   ' + rewardParts(selected).join('  +  ');
    const label = status === 'claimed' ? '已领取' : status === 'claimable' ? '领取奖励'
      : '还差 ' + yen(selected.merit - profile.merit) + ' 解锁';
    if (description.textContent !== detail) description.textContent = detail;
    if (claimText.textContent !== label) claimText.textContent = label;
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
