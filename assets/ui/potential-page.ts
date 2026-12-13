import { CORE_POTENTIAL_LEVELS, potentialUpgradeTerms, type CorePotentialLevelSpec, type CorePotentialState } from '../../src/logic/core-potential.ts';
import { creditAmount, popBackButton, popButton, popCashCapsule, popPanel, type UiFactoryContext } from './components.ts';
import { chamferPolygonPath, el, plateFace, vectorPath } from './pop-plate.ts';
import { CHAMFERS, COLORS, POTENTIAL_ART, POTENTIAL_LAYOUT, STROKES } from './tokens.ts';

const levels = CORE_POTENTIAL_LEVELS.swimmer;
const maxLevel = levels.length - 1;
const swimmer = '游泳健将';
export const potentialMoney = (amount: number) => amount.toLocaleString('en-US');
export const potentialPercent = (ratio: number) => Math.round(ratio * 100) + '%';
export const potentialStaminaCostCopy = (bonus: number) => '体力消耗 -' + potentialPercent(1 - 1 / (1 + bonus));

function header(ctx: UiFactoryContext, money: number) {
  const root = el(ctx, 'header', 'contracts-header potential-header');
  const back = popBackButton(ctx, { action: 'contract-back' });
  back.classList.add('contract-back');
  root.append(back, el(ctx, 'h1', 'contracts-heading', '核心潜能'),
    popCashCapsule(ctx, money.toLocaleString('en-US'), 'contracts-cash potential-cash'));
  return root;
}

function skillIcon(ctx: UiFactoryContext, locked = false, large = false) {
  const box = el(ctx, 'span', 'potential-icon' + (large ? ' potential-icon--large' : ''));
  const L = POTENTIAL_LAYOUT;
  ctx.draw(box, (w, h, style) => {
    const fill = style.getPropertyValue('--potential-icon-fill').trim();
    const ink = style.getPropertyValue('--potential-icon-ink').trim();
    const width = large ? L['detail-bolt-w'] : locked ? L['lock-w'] : L['bolt-w'];
    const height = large ? L['detail-bolt-h'] : locked ? L['lock-h'] : L['bolt-h'];
    const glyph = locked ? vectorPath(POTENTIAL_ART.lock, 'none', ink, POTENTIAL_ART.lockStroke) : vectorPath(POTENTIAL_ART.bolt, ink);
    const art = '<svg x="' + (w - width) / 2 + '" y="' + (h - height) / 2 + '" width="' + width +
      '" height="' + height + '" viewBox="' + (locked ? '0 0 24 24' : POTENTIAL_ART.boltViewBox) + '">' + glyph + '</svg>';
    return plateFace(chamferPolygonPath(w, h, large ? CHAMFERS.m : CHAMFERS.s), fill, COLORS.ink, STROKES.control, art);
  });
  return box;
}

function levelBadge(ctx: UiFactoryContext, text: string) {
  const badge = el(ctx, 'span', 'potential-node-badge');
  ctx.draw(badge, (w, h) => ({ markup: vectorPath(chamferPolygonPath(w, h, POTENTIAL_ART.badgeCut), COLORS.ink) }));
  badge.append(el(ctx, 'span', '', text));
  return badge;
}

function potentialNode(ctx: UiFactoryContext, index: number, label: string, level: number) {
  const locked = index !== 0;
  const root = el(ctx, 'div', 'potential-node-position');
  const button = popButton(ctx, { label, tier: 'm', disabled: locked,
    action: locked ? undefined : 'potential-focus', className: 'potential-node' + (locked ? ' potential-node--locked' : '') });
  const content = button.querySelector('.pop-btn-content')!;
  content.prepend(skillIcon(ctx, locked));
  if (locked) content.append(el(ctx, 'span', 'potential-node-subtitle', '暂未开放'));
  content.append(levelBadge(ctx, locked ? 'LOCK' : 'LV.' + level));
  const wire = el(ctx, 'span', 'potential-wire');
  const anchor = el(ctx, 'span', 'potential-anchor');
  wire.setAttribute('aria-hidden', 'true');
  anchor.setAttribute('aria-hidden', 'true');
  root.append(wire, anchor, button);
  return root;
}

function effectLines(spec: CorePotentialLevelSpec, unlock = false) {
  if (spec.level === 0) return ['未激活（默认基础游泳速度）'];
  const recovery = spec.recoveryReduction ? '（体力恢复时间 -' + potentialPercent(spec.recoveryReduction) + '）' : '';
  return [
    '游泳速度  +' + potentialPercent(spec.speedBonus),
    potentialStaminaCostCopy(spec.staminaBonus) + recovery,
    unlock ? '解锁主动技能 [突飞猛进]' : '主动技能突飞猛进，冷却 ' + spec.cooldownSeconds + ' 秒',
  ];
}

function effectBox(ctx: UiFactoryContext, title: string, lines: readonly string[], next = false) {
  const box = el(ctx, 'section', 'potential-effect' + (next ? ' potential-effect--next' : ''));
  ctx.draw(box, (w, h, style) => plateFace(chamferPolygonPath(w, h, POTENTIAL_LAYOUT['effect-cut']),
    style.getPropertyValue('--potential-effect-fill').trim(), COLORS.ink, STROKES.control));
  box.append(el(ctx, 'h3', 'potential-effect-title', title));
  const list = el(ctx, 'div', 'potential-effect-copy');
  for (const line of lines) list.append(el(ctx, 'p', '', line));
  box.append(list);
  return box;
}

function detailDots() {
  const L = POTENTIAL_LAYOUT;
  return Array.from({ length: 3 }, (_, row) => Array.from({ length: 4 - row }, (_, col) => {
    const r = L['detail-dot-size'] / 2;
    const x = L['detail-dot-x'] + col * L['detail-dot-dx'] + (row % 2) * L['detail-dot-dx'] / 2 + r;
    const y = L['detail-dot-y'] + row * L['detail-dot-dy'] + r;
    return '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="' + COLORS.halftoneDark + '"/>';
  }).join('')).join('');
}

function detail(ctx: UiFactoryContext, state: CorePotentialState) {
  const level = state.swimmerLevel;
  const current = levels[level];
  const next = levels[level + 1];
  const equipped = state.equippedActive === 'surge';
  const wrap = el(ctx, 'aside', 'potential-detail');
  wrap.setAttribute('aria-label', '潜能升级详情');
  const { root, body } = popPanel(ctx, {
    title: '', tier: 'l', className: 'potential-detail-panel', headerWedge: [0, 0], decorate: detailDots,
  });
  const progress = el(ctx, 'div', 'potential-progress');
  progress.setAttribute('role', 'progressbar');
  progress.setAttribute('aria-label', '潜能等级');
  progress.setAttribute('aria-valuenow', String(level));
  progress.setAttribute('aria-valuemax', String(maxLevel));
  const fill = el(ctx, 'span', 'potential-progress-fill');
  fill.style.width = level / maxLevel * 100 + '%';
  progress.append(fill);
  const terms = potentialUpgradeTerms(state, 'swimmer');
  body.append(
    skillIcon(ctx, false, true),
    el(ctx, 'h2', 'potential-detail-title', swimmer),
    el(ctx, 'p', 'potential-detail-level', 'Lv.' + level + (next ? ' → Lv.' + next.level : ' 已满级')),
    popButton(ctx, { label: '详细', tier: 'xs', action: 'potential-details', className: 'potential-more' }),
    el(ctx, 'p', 'potential-progress-label', '潜能等级  Lv.' + level + ' / ' + maxLevel),
    progress,
    effectBox(ctx, '当前等级效果', effectLines(current)),
    effectBox(ctx, terms ? (terms.discounted ? '下级效果（首次特惠）' : '下级效果') : '已满级',
      next ? effectLines(next, level === 0) : ['游泳健将已升至最高等级'], true),
  );
  const upgradeLabel = !terms ? '已满级' : terms.discounted ? (level === 0 ? '首次特惠解锁' : '首次特惠升级') : (level === 0 ? '解锁' : '升级');
  const upgrade = popButton(ctx, { label: upgradeLabel, tier: 'm',
    action: 'potential-upgrade', disabled: !terms, className: 'potential-upgrade' });
  if (terms) {
    const cost = el(ctx, 'span', 'potential-upgrade-cost');
    cost.append(creditAmount(ctx, potentialMoney(terms.cost), 'dark'));
    upgrade.querySelector('.pop-btn-content')!.append(cost);
  }
  const carry = popButton(ctx, {
    label: level === 0 ? '未解锁主动技能' : equipped ? '已携带' : '携带', tier: 'm', variant: equipped ? 'selected' : 'default',
    action: 'potential-equip', disabled: level === 0, className: 'potential-equip',
  });
  carry.setAttribute('aria-pressed', String(equipped));
  wrap.append(root, upgrade, carry);
  return wrap;
}

export function renderPotentialPage(ctx: UiFactoryContext, money: number, state: CorePotentialState, lobbyPreview = false) {
  const page = el(ctx, 'main', lobbyPreview ? 'potential-page potential-page--lobby' : 'potential-page');
  page.setAttribute('aria-label', '核心潜能');
  const nodes = el(ctx, 'div', 'potential-nodes');
  [swimmer, '潜能序列 II', '潜能序列 III', '潜能序列 IV'].forEach((label, index) => {
    nodes.append(potentialNode(ctx, index, label, state.swimmerLevel));
  });
  page.append(header(ctx, money), popButton(ctx, {
    label: '潜能说明', tier: 'flat', action: 'potential-info', className: 'potential-info',
  }), nodes, detail(ctx, state));
  return page;
}
