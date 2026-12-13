import { ARSENAL } from '../../src/data/combat-arsenal.ts';
import { CORE_POTENTIAL_LEVELS, FIRST_POTENTIAL_UPGRADE_COST, RESERVE_FLOOR, type PotentialUpgradeRejection } from '../../src/logic/core-potential.ts';
import { creditAmount, creditCopy, popButton, popConfirmModal, popPanel, type UiFactoryContext } from './components.ts';
import { chamferPolygonPath, el, vectorPath } from './pop-plate.ts';
import { potentialMoney, potentialPercent, potentialStaminaCostCopy } from './potential-page.ts';
import { COLORS, POTENTIAL_LAYOUT, TREASURE_LAYOUT } from './tokens.ts';

const levels = CORE_POTENTIAL_LEVELS.swimmer;

function modalDots() {
  const L = TREASURE_LAYOUT;
  const r = L['modal-dot-size'] / 2;
  return Array.from({ length: 3 }, (_, row) => Array.from({ length: 6 }, (_, col) => {
    const x = L['modal-dot-x'] + r + col * L['modal-dot-step-x'] + (row % 2) * L['modal-dot-stagger'];
    const y = L['modal-dot-y'] + r + row * L['modal-dot-step-y'];
    return '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="' + COLORS.halftoneDark + '"/>';
  }).join('')).join('');
}

function modalFrame(ctx: UiFactoryContext, kind: 'info' | 'details', title: string) {
  const { root, body } = popPanel(ctx, {
    title, className: 'treasure-info-panel potential-modal', closeAction: 'close-modal',
    headerWedge: [TREASURE_LAYOUT['modal-wedge-top'], TREASURE_LAYOUT['modal-wedge-bottom']], decorate: modalDots,
  });
  root.dataset.modalKind = 'potential-' + kind;
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', title);
  body.append(popButton(ctx, {
    label: '确认', tier: 'm', variant: 'primary', shadow: 'yellow', action: 'close-modal',
    className: 'pop-modal-confirm-btn treasure-info-confirm',
  }));
  return { root, body };
}

function tag(ctx: UiFactoryContext, text: string, tone: 'normal' | 'current' | 'alert' = 'normal') {
  const label = el(ctx, 'dt', 'potential-modal-tag potential-modal-tag--' + tone);
  const fill = tone === 'normal' ? COLORS.ink : tone === 'current' ? COLORS.hazardYellow : COLORS.accentMagenta;
  ctx.draw(label, (w, h) => ({ markup: vectorPath(chamferPolygonPath(w, h, POTENTIAL_LAYOUT['modal-tag-cut']), fill) }));
  label.append(el(ctx, 'span', '', text));
  return label;
}

function ruleRow(ctx: UiFactoryContext, title: string, copy: string | readonly (string | number)[], alert = false) {
  const row = el(ctx, 'div', 'potential-rule-row');
  const description = el(ctx, 'dd', 'potential-rule-copy');
  description.append(...(typeof copy === 'string' ? [copy] : creditCopy(ctx, 'dark', copy)));
  row.append(tag(ctx, title, alert ? 'alert' : 'normal'), description);
  return row;
}

export function renderPotentialInfo(ctx: UiFactoryContext) {
  const { root, body } = modalFrame(ctx, 'info', '潜能说明');
  const rules = el(ctx, 'dl', 'potential-rules');
  rules.append(
    ruleRow(ctx, '潜能机制', '所有已解锁潜能的被动效果永久常驻激活\n主动技能需要手动携带后才可在下潜中触发'),
    ruleRow(ctx, '携带上限', '主动技能每次仅可携带 1 个'),
    ruleRow(ctx, '升级限制', ['首次升级核心潜能仅需 ', FIRST_POTENTIAL_UPGRADE_COST,
      ' 且不限保留信用点\n第 2 次起恢复阶梯价，升级扣费后持有信用点须 ≥ ', RESERVE_FLOOR], true),
  );
  body.append(rules);
  return root;
}

function overview(ctx: UiFactoryContext, level: number) {
  const list = el(ctx, 'dl', 'potential-levels');
  for (const spec of levels.slice(1)) {
    const row = el(ctx, 'div', 'potential-level-row');
    if (spec.level === level) row.dataset.currentLevel = 'true';
    const recovery = spec.recoveryReduction ? '    体力恢复时间 -' + potentialPercent(spec.recoveryReduction) : '';
    const bonuses = '游泳速度 +' + potentialPercent(spec.speedBonus) + '    ' +
      potentialStaminaCostCopy(spec.staminaBonus) + recovery;
    const skill = spec.level === 1
      ? '解锁主动技能 [突飞猛进]，冷却 ' + spec.cooldownSeconds + ' 秒'
      : '主动技能突飞猛进，冷却 ' + spec.cooldownSeconds + ' 秒';
    const cost = el(ctx, 'dd', 'potential-level-cost');
    cost.append(creditAmount(ctx, potentialMoney(spec.cost), 'dark'));
    row.append(tag(ctx, 'LV.' + spec.level, spec.level === level ? 'current' : 'normal'), cost,
      el(ctx, 'dd', 'potential-level-copy', bonuses + '\n' + skill));
    list.append(row);
  }
  return list;
}

function skillDetails(ctx: UiFactoryContext, level: number) {
  const { range, duration, damage, max } = ARSENAL.dash;
  const initial = levels[1].cooldownSeconds;
  const cooldown = levels[level].cooldownSeconds ?? '未解锁';
  const current = typeof cooldown === 'number' ? cooldown + ' 秒' : cooldown;
  const rules = el(ctx, 'dl', 'potential-rules potential-rules--skill');
  rules.append(
    ruleRow(ctx, '突飞猛进', `冷却 ${current}（初始等级冷却 ${initial} 秒），最多充能${max}次，开局默认充能两层`),
    ruleRow(ctx, '技能详细', `按E向准星方向冲刺${range}米，持续${duration}秒，可直接穿过怪物。释放期间免疫一切伤害，对路径上所有敌人各造成1次固定${damage}点伤害`),
  );
  return rules;
}

export function renderPotentialDetails(ctx: UiFactoryContext, level: number) {
  const { root, body } = modalFrame(ctx, 'details', '游泳健将');
  for (const tab of ['levels', 'skill'] as const) {
    const page = el(ctx, 'div', 'potential-tab-page');
    page.dataset.potentialTab = tab;
    page.hidden = tab !== 'levels';
    const tabs = el(ctx, 'div', 'potential-tabs');
    tabs.setAttribute('aria-label', '游泳健将详细页签');
    for (const id of ['levels', 'skill'] as const) {
      const selected = id === tab;
      const button = popButton(ctx, {
        label: id === 'levels' ? '升级总览' : '技能说明', tier: 'xs', variant: selected ? 'selected' : 'default',
        action: 'potential-tab-' + id, className: 'potential-tab',
      });
      button.setAttribute('aria-pressed', String(selected));
      tabs.append(button);
    }
    page.append(tabs, tab === 'levels' ? overview(ctx, level) : skillDetails(ctx, level));
    body.append(page);
  }
  return root;
}

export function renderPotentialFeedback(ctx: UiFactoryContext, result: PotentialUpgradeRejection) {
  const funds = result.reason === 'insufficient-funds';
  const root = popConfirmModal(ctx, {
    title: '核心潜能',
    heading: funds ? '信用点不足' : '资金不足',
    message: funds ? '本次费用 ' + potentialMoney(result.cost) + ' 信用点'
      : '升级扣费后，持有信用点须 ≥ ' + potentialMoney(RESERVE_FLOOR) + ' 信用点',
    showCancel: false, confirmAction: 'close-modal', cancelAction: 'close-modal',
  });
  root.dataset.modalKind = 'potential-feedback';
  return root;
}
