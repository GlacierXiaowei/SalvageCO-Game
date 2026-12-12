import {
  DIVER_AVATAR_IDS, DIVER_LEVELS, DIVER_NICKNAME_MAX, DIVER_SIGNATURE_MAX, type DiverProfileView,
} from '../../src/logic/diver-profile.ts';
import { creditCopy, creditStar, popButton, popMeritProgress, popPanel, vectorPath, type UiFactoryContext } from './components.ts';
import {
  PROFILE_REWARD_PAGE_SIZE, cardStatus, dialog, el, halftone, levelBadge, levelText,
  numberText, progressDetails, rewardCardCopy, vectorImg, yen,
} from './profile-rewards-page.ts';
import { UI_ICONS } from './registry.ts';
import { COLORS, MOTION, OFFSETS, PROFILE_COLORS as PC, PROFILE_LAYOUT as PL, STROKES, chamferPolygonPath } from './tokens.ts';
import { cancelTweens, tweenFrames, tweenTo } from './tween.ts';

export { renderLevelRewards } from './profile-rewards-page.ts';

type ProfileField = 'nickname' | 'signature' | 'avatarId';
const AVATAR_NAMES = ['经典打捞头盔', '深海探照黄盔', '亮青涂装面罩', '红宝石潜渊面甲'];
const AVATAR_VISORS = [COLORS.accentCyan, COLORS.hazardYellow, COLORS.accentCyan, COLORS.darkTextMuted];
const AVATAR_BACKS = [COLORS.hazardYellow, COLORS.hazardYellow, COLORS.accentCyan, PC.track];
const SIGNATURE_PLACEHOLDER = '尚未输入签名（点击编辑）';

function editControl(ctx: UiFactoryContext, field: ProfileField, label: string, className: string) {
  const button = el(ctx, 'button', 'profile-edit-control ' + className);
  button.type = 'button';
  button.dataset.uiAction = 'profile-edit';
  button.dataset.field = field;
  button.setAttribute('aria-label', label);
  return button;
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

function detailLine(ctx: UiFactoryContext, key: string, value: string | number) {
  const row = el(ctx, 'div', 'profile-detail-line');
  const text = el(ctx, 'strong', 'profile-detail-value');
  if (typeof value === 'number') text.append(creditStar(ctx, 'dark', true), el(ctx, 'span', 'profile-detail-amount', yen(value)));
  else text.textContent = value;
  row.append(el(ctx, 'span', 'profile-detail-label', key), text);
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
  cover.append(more, coverDropdownMenu(ctx), avatar,
    el(ctx, 'span', 'profile-cover-label', '深海打捞部 正式船员'));

  const nickname = editControl(ctx, 'nickname', '修改昵称', 'profile-id-nickname');
  nickname.append(el(ctx, 'strong', 'profile-id-name', profile.nickname),
    vectorImg(ctx, 'profile-edit-icon', '0 0 20 20',
      vectorPath('M2 14L13 3L17 7L6 18H2Z M14 2L16 0L20 4L18 6Z', COLORS.ink)));
  const fields = el(ctx, 'div', 'profile-id-fields');
  const level = DIVER_LEVELS[profile.level - 1];
  fields.append(
    detailLine(ctx, '潜水证等级', levelText(profile.level) + '  ' + level.title),
    detailLine(ctx, '持有信用点', cash),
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
  const hint = el(ctx, 'span', 'profile-summary-hint');
  hint.append(...creditCopy(ctx, 'dark', progress.hint), profile.level < DIVER_LEVELS.length ? ' 打捞功勋' : '');
  heading.append(el(ctx, 'h3', 'profile-section-title', '潜水证等级'), levelBadge(ctx, profile.level), hint, rewardsBtn);
  const rail = el(ctx, 'div', 'profile-mini-rail');
  const start = Math.min(profile.level - 1, DIVER_LEVELS.length - PROFILE_REWARD_PAGE_SIZE);
  for (const level of profile.rewards.slice(start, start + PROFILE_REWARD_PAGE_SIZE)) {
    const card = el(ctx, 'article', 'profile-mini-card');
    card.dataset.rewardStatus = level.status;
    const content = ctx.drawPlate(card, 'xs', { fill: level.status === 'next' ? PC.warm : PC.paper });
    const [title, description] = rewardCardCopy(level);
    cardStatus(ctx, level, content);
    const name = el(ctx, 'strong', 'profile-mini-name');
    name.append(...creditCopy(ctx, 'dark', title));
    const copy = el(ctx, 'span', 'profile-mini-copy');
    copy.append(...creditCopy(ctx, 'dark', description));
    content.append(name, copy);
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
    nextButton(ctx, '查看详细数据', 'profile-details', 'profile-details-link'));
  const grid = el(ctx, 'div', 'profile-stat-grid');
  for (const [name, value] of [
    ['累计下潜次数', numberText(s.dives) + ' 次'], ['安全撤离率', rate],
    ['累计打捞总值', profile.merit], ['单次最高收益', s.bestSalvage],
    ['最深下潜深度', s.deepestMeters === null ? '—' : numberText(Math.round(s.deepestMeters)) + ' m'], ['平均探索时间', clockText(s.averageExplorationSeconds)],
  ] as const) {
    const metric = el(ctx, 'div', 'profile-stat-metric');
    const metricValue = el(ctx, 'strong', 'profile-stat-value');
    metricValue.append(...creditCopy(ctx, 'dark', [value]));
    ctx.drawPlate(metric, 'xs', { fill: PC.paper }).append(el(ctx, 'span', 'profile-stat-label', name), metricValue);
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
    title, closeAction: 'close-modal', className: 'profile-panel',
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
      if (row.querySelector('.profile-detail-label')?.textContent === '持有信用点') {
        const value = row.querySelector('.profile-detail-amount');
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
  nickname: { title: '修改昵称' },
  signature: { title: '个性签名', ariaTitle: '修改个性签名' },
  avatarId: { title: '更换头像' },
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
