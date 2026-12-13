import { MONSTER_KINDS, MONSTER_STATS } from '../../src/data/arena-gallery.ts';
import type { Quality } from '../../src/data/config.ts';
import type { SoundId } from '../../src/data/sounds.ts';
import { ZH } from '../../src/data/zh.ts';
import type { ContainerStatKey, DiveHistoryRecord, DiverProfileView } from '../../src/logic/diver-profile.ts';
import { creditAmount, popBackButton, popButton, popExpandButton, popPanel } from './components.ts';
import { createUiFactoryContext, el, iconImg, type UiFactoryContext } from './pop-plate.ts';
import { dialog, halftone, numberText, yen } from './profile-rewards-page.ts';
import { lootIcon, UI_ICONS } from './registry.ts';
import { COLORS, MOTION, PROFILE_DETAILS_LAYOUT as L, PROFILE_DETAILS_QUALITY as QUALITIES } from './tokens.ts';
import { cancelTweens, tweenFrames } from './tween.ts';

type DetailsContext = ReturnType<typeof createUiFactoryContext>;
type Tab = 'overview' | 'history';
const updates = new WeakMap<HTMLElement, (profile: DiverProfileView) => void>();
const CONTAINERS: Record<ContainerStatKey, string> = {
  crate: '小货匣', locker: '铁皮储物柜', copper: '斑驳铜箱', gold: '金质宝箱',
  platinum: '华丽白金箱', safe: '深海保险箱', ruby: '红宝石宝箱',
};
const MONSTERS: Readonly<Record<string, { label: string; icon: string }>> = {
  ...Object.fromEntries(MONSTER_KINDS.map(kind => [kind, {
    label: MONSTER_STATS[kind].name, icon: kind === 'eel' ? UI_ICONS.monsterAbyssEel : UI_ICONS.monsterAngler,
  }])),
  angler: { label: '鮟鱇', icon: UI_ICONS.monsterAngler },
  abyssEel: { label: '深渊鳗', icon: UI_ICONS.monsterAbyssEel },
};
const UNKNOWN_MONSTER = { label: '怪物', icon: UI_ICONS.monsterAngler };
const cssName = (name: string) => 'profile-details-' + name;
const twoDigits = (value: number) => String(value).padStart(2, '0');
const duration = (seconds: number) => `${twoDigits(Math.floor(seconds / 60))}:${twoDigits(Math.floor(seconds) % 60)}`;
const count = (number: number, unit: string) => `${numberText(number)} ${unit}`;
const canAnimate = (node: HTMLElement) =>
  node.ownerDocument.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches !== true
  && typeof node.animate === 'function';

function clearSlideStyles(node: HTMLElement): void {
  node.style.removeProperty('margin-top');
  node.style.removeProperty('margin-bottom');
  node.style.removeProperty('opacity');
}

function slideFadeIn(
  node: HTMLElement,
  channel: string,
  offsetY: number,
  durationMs: number,
  easing: string,
  delay = 0,
  balanceBottom = false,
): void {
  cancelTweens(node, channel);
  clearSlideStyles(node);
  if (!canAnimate(node)) return;
  const props = balanceBottom ? ['margin-top', 'margin-bottom', 'opacity'] : ['margin-top', 'opacity'];
  const from: Keyframe = balanceBottom
    ? { marginTop: `${offsetY}px`, marginBottom: `${-offsetY}px`, opacity: '0', easing }
    : { marginTop: `${offsetY}px`, opacity: '0', easing };
  const to: Keyframe = balanceBottom
    ? { marginTop: '0px', marginBottom: '0px', opacity: '1' }
    : { marginTop: '0px', opacity: '1' };
  const handle = tweenFrames(node, props, [from, to], {
    channel,
    duration: durationMs,
    delay,
    end: to as Record<string, string>,
  });
  void handle.finished.then(completed => {
    if (completed && node.isConnected) clearSlideStyles(node);
  });
}

function dateTime(timestamp: number) {
  const date = new Date(timestamp);
  return `${twoDigits(date.getMonth() + 1)}-${twoDigits(date.getDate())} ${twoDigits(date.getHours())}:${twoDigits(date.getMinutes())}`;
}

function valueNode(ctx: UiFactoryContext, value: string) {
  return el(ctx, 'strong', cssName('number'), value);
}

function column(ctx: UiFactoryContext, title: string) {
  const section = el(ctx, 'section', cssName('column'));
  ctx.drawPlate(section, 'm').append(el(ctx, 'h3', cssName('column-title'), title));
  return section;
}

function metric(ctx: UiFactoryContext, title: string, className: string) {
  const root = el(ctx, 'div', `${cssName('metric')} ${cssName(className)}`);
  const value = valueNode(ctx, '');
  root.append(el(ctx, 'span', cssName('metric-label'), title), value);
  return { root, value };
}

function line(ctx: UiFactoryContext, title: string, className = '') {
  const root = el(ctx, 'div', `${cssName('line')} ${className}`);
  const label = el(ctx, 'span', cssName('line-label'), title);
  const value = valueNode(ctx, '');
  root.append(label, value);
  return { root, label, value };
}

function qualityColors(root: HTMLElement, quality: Quality) {
  root.style.setProperty('--fx-details-quality-fill', QUALITIES[quality].fill);
  root.style.setProperty('--fx-details-quality-ink', QUALITIES[quality].ink);
  root.style.setProperty('--fx-details-quality-border', QUALITIES[quality].border);
}

function renderOverview(ctx: UiFactoryContext) {
  const root = el(ctx, 'div', cssName('overview'));
  const economy = column(ctx, '经济');
  const loot = column(ctx, '战利品');
  const escaping = column(ctx, '撤离数据');

  const moneyCards = el(ctx, 'div', cssName('money-cards'));
  const merit = metric(ctx, '累计打捞总值', 'metric-merit');
  const treasure = metric(ctx, '深海秘宝消费', 'metric-treasure');
  const fee = metric(ctx, '入场费总支出', 'metric-small');
  const equipment = metric(ctx, '修补与升级支出', 'metric-small');
  moneyCards.append(merit.root, treasure.root, fee.root, equipment.root);
  const economyList = el(ctx, 'div', cssName('economy-list'));
  const highestSalvage = line(ctx, '单次最高带回收益');
  const appraisals = line(ctx, '古董鉴定次数');
  const multiplier = line(ctx, '古董鉴定最高倍率');
  economyList.append(highestSalvage.root, appraisals.root, multiplier.root);
  economy.append(moneyCards, economyList);

  const containers = el(ctx, 'div', cssName('containers'));
  const containerRows = (Object.keys(CONTAINERS) as ContainerStatKey[]).map(kind => {
    const row = line(ctx, CONTAINERS[kind]);
    containers.append(row.root);
    return { kind, value: row.value };
  });
  const qualities = el(ctx, 'div', cssName('qualities'));
  const qualityRows = (Object.keys(QUALITIES) as Quality[]).map(quality => {
    const row = line(ctx, QUALITIES[quality].label, cssName('quality'));
    qualityColors(row.root, quality);
    qualities.append(row.root);
    return { quality, value: row.value };
  });
  const best = el(ctx, 'div', cssName('best'));
  const bestName = el(ctx, 'strong', cssName('best-name'));
  const bestValue = valueNode(ctx, '');
  best.append(el(ctx, 'h4', cssName('best-title'), '最高单件记录'), bestName, bestValue);
  loot.append(el(ctx, 'h4', cssName('containers-label'), '累积开启容器'), containers,
    el(ctx, 'h4', cssName('quality-label'), '各品质件数分布'), qualities, best);

  const escapeCards = el(ctx, 'div', cssName('escape-cards'));
  const rate = metric(ctx, '撤离率', 'metric-rate');
  const rateNote = el(ctx, 'span', cssName('rate-note'));
  rate.root.append(rateNote);
  const longest = metric(ctx, '最长游玩时长', 'metric-duration');
  escapeCards.append(rate.root, longest.root);
  const exploration = el(ctx, 'div', cssName('exploration'));
  const defeated = line(ctx, '击败怪物');
  const rescues = line(ctx, '紧急救援次数', cssName('rescue'));
  exploration.append(defeated.root, rescues.root);
  escaping.append(escapeCards, el(ctx, 'h4', cssName('exploration-label'), '探索数据'), exploration);
  root.append(economy, loot, escaping);

  function sync({ merit: merits, stats }: DiverProfileView) {
    for (const [node, amount] of [[merit.value, merits], [treasure.value, stats.treasureSpent],
      [fee.value, stats.entryFeeSpent], [equipment.value, stats.equipmentSpent], [highestSalvage.value, stats.bestSalvage]] as const) {
      const copy = yen(amount);
      if (node.textContent !== copy) node.replaceChildren(creditAmount(ctx, copy, 'dark'));
    }
    appraisals.value.textContent = count(stats.antiquesAppraised, '次');
    multiplier.value.textContent = stats.bestAntiqueMultiplier > 0
      ? `${Number(stats.bestAntiqueMultiplier.toFixed(2))}x` : '—';
    for (const { kind, value } of containerRows) value.textContent = count(stats.containersByKind[kind], '个');
    for (const { quality, value } of qualityRows) value.textContent = count(stats.lootByQuality[quality], '件');
    const item = stats.bestItem;
    qualityColors(best, item?.quality ?? 'white');
    best.dataset.empty = String(item === null);
    bestName.textContent = item ? `${ZH.names[item.id]}  ${QUALITIES[item.quality].piece} ${item.weightKg}kg` : '暂无打捞记录';
    const bestCopy = item ? yen(item.value) : '';
    if (bestValue.textContent !== bestCopy) bestValue.replaceChildren(...(item ? [creditAmount(ctx, bestCopy, 'dark')] : []));
    rate.value.textContent = `${stats.extractionRate.toFixed(1)}%`;
    rateNote.textContent = `总场次 ${numberText(stats.completedDives)}\n安全撤离 ${numberText(stats.successfulDives)}`;
    longest.value.textContent = duration(stats.longestExplorationSeconds);
    defeated.value.textContent = count(stats.defeatedMonsters, '次');
    rescues.value.textContent = count(stats.rescues, '次');
  }

  return { root, sync };
}

function historyTile(ctx: UiFactoryContext, image: string, name: string, caption: string | number) {
  const root = el(ctx, 'div', cssName('tile'));
  const square = el(ctx, 'div', cssName('tile-square'));
  const isItem = typeof caption === 'number';
  root.title = name;
  square.append(iconImg(ctx, image, cssName(isItem ? 'tile-item-icon' : 'tile-monster-icon')));
  const label = el(ctx, 'span', cssName(isItem ? 'tile-price' : 'tile-count'));
  if (isItem) label.append(creditAmount(ctx, yen(caption), 'dark'));
  else label.append(name, el(ctx, 'span', cssName('tile-quantity'), caption));
  root.append(square, label);
  return root;
}

function tileGroup(ctx: UiFactoryContext, title: string, tiles: readonly HTMLElement[]) {
  const section = el(ctx, 'section', cssName('tile-group'));
  const grid = el(ctx, 'div', cssName('tiles'));
  grid.append(...(tiles.length ? tiles : [el(ctx, 'span', cssName('empty-group'), '无')]));
  section.append(el(ctx, 'h4', cssName('tile-title'), title), grid);
  return section;
}

function historyCard(ctx: UiFactoryContext, record: DiveHistoryRecord, expanded: Set<string>, refreshScrollbar: () => void) {
  const root = el(ctx, 'article', cssName('history-card'));
  root.dataset.recordId = record.id;
  const content = ctx.drawPlate(root, 's');
  const header = el(ctx, 'div', cssName('history-header'));
  const stamp = el(ctx, 'span', `contract-stamp ${cssName('stamp')}`, record.contract);
  stamp.dataset.tier = record.contract;
  const location = el(ctx, 'h3', cssName('location'), record.location);
  const time = el(ctx, 'time', cssName('time'), `${dateTime(record.timestamp)}  ${duration(record.durationSeconds)}`);
  time.dateTime = new Date(record.timestamp).toISOString();
  const net = el(ctx, 'strong', cssName('net'), `净收益 ${record.net > 0 ? '+' : record.net < 0 ? '-' : ''}`);
  net.append(creditAmount(ctx, yen(Math.abs(record.net)), 'dark'));
  net.dataset.tone = record.net > 0 ? 'positive' : record.net < 0 ? 'negative' : 'neutral';
  const status = el(ctx, 'span', cssName('status'));
  status.dataset.outcome = record.outcome;
  ctx.drawPlate(status, 'xs', { fill: record.outcome === 'success' ? COLORS.accentCyan : COLORS.accentMagenta });
  status.append(el(ctx, 'span', cssName('status-label'), record.outcome === 'success' ? '安全撤离' : '紧急救援'));
  const button = popExpandButton(ctx, expanded.has(record.id), 'profile-details-expand');
  button.classList.add(cssName('expand'));
  header.append(stamp, location, time, net, status, button);
  const body = el(ctx, 'div', cssName('expanded'));
  body.hidden = !expanded.has(record.id);
  const monsterGroup = tileGroup(ctx, '击败怪物', record.defeatedMonsters.map(({ kind, count }) => {
    const { label, icon } = Object.hasOwn(MONSTERS, kind) ? MONSTERS[kind] : UNKNOWN_MONSTER;
    return historyTile(ctx, icon, label, ` ×${numberText(count)}`);
  }));
  const itemGroup = tileGroup(ctx, '带回物品', record.items.map(item => historyTile(ctx, lootIcon(item), ZH.names[item.id], item.value)));
  const groups = [monsterGroup, itemGroup];
  body.append(monsterGroup, itemGroup);
  root.addEventListener('click', event => {
    if (body.contains(event.target as Node)) return;
    const open = body.hidden === true;
    for (const group of groups) {
      cancelTweens(group, 'details-expand');
      clearSlideStyles(group);
    }
    body.hidden = !open;
    if (open) expanded.add(record.id);
    else expanded.delete(record.id);
    button.classList.toggle('is-expanded', open);
    button.setAttribute('aria-expanded', String(open));
    ctx.refresh(button);
    ctx.refresh(root);
    refreshScrollbar();
    if (open) {
      const { duration: revealMs, offsetY, easing } = MOTION.detailsExpandReveal;
      for (const group of groups) {
        slideFadeIn(group, 'details-expand', -offsetY, revealMs, easing, 0, true);
      }
    }
  });
  content.append(header, body);
  return root;
}

function historyScroll(ctx: UiFactoryContext) {
  const root = el(ctx, 'div', cssName('history-panel'));
  const list = el(ctx, 'div', cssName('history'));
  list.tabIndex = 0;
  const track = el(ctx, 'div', cssName('scroll-track'));
  track.setAttribute('aria-hidden', 'true');
  const thumb = el(ctx, 'span', cssName('scroll-thumb'));
  track.append(thumb);
  root.append(list, track);
  const inset = L['scroll-thumb-inset'];
  const height = L['scroll-track-h'] - 2 * inset;
  let thumbHeight = height;
  function refresh() {
    const maxScroll = list.scrollHeight - list.clientHeight;
    track.hidden = !(maxScroll > 0);
    if (track.hidden) return;
    thumbHeight = Math.min(height - 1, Math.max(L['scroll-thumb-min'], Math.round(height * list.clientHeight / list.scrollHeight)));
    thumb.style.height = `${thumbHeight}px`;
    thumb.style.top = `${inset + Math.round((height - thumbHeight) * list.scrollTop / maxScroll)}px`;
  }
  function drag(event: PointerEvent) {
    const rect = track.getBoundingClientRect();
    const y = (event.clientY - rect.top) * L['scroll-track-h'] / rect.height;
    list.scrollTop = (y - inset - thumbHeight / 2) / (height - thumbHeight) * (list.scrollHeight - list.clientHeight);
  }
  track.addEventListener('pointerdown', event => {
    if (event.button !== 0) return;
    track.setPointerCapture(event.pointerId);
    drag(event);
  });
  track.addEventListener('pointermove', event => {
    if (track.hasPointerCapture(event.pointerId)) drag(event);
  });
  list.addEventListener('scroll', refresh);
  return { root, list, refresh };
}

export function renderProfileDetails(ctx: DetailsContext, profile: DiverProfileView): HTMLElement {
  const back = popBackButton(ctx, { label: '返回档案', action: 'profile-back' });
  back.classList.add('profile-reward-back');
  const { root, body } = popPanel(ctx, {
    title: '详细数据', headerAction: back,
    className: 'profile-panel profile-details-panel', decorate: halftone,
    headerWedge: [L['header-wedge-top'], L['header-wedge-bottom']],
  });
  dialog(root, '详细数据');
  const tabBar = el(ctx, 'div', cssName('tabs'));
  tabBar.setAttribute('role', 'tablist');
  tabBar.setAttribute('aria-label', '详细数据分类');
  const tabs: Record<Tab, HTMLButtonElement> = {
    overview: popButton(ctx, { tier: 'xs', label: '总览', className: cssName('tab-overview'),
      variant: 'selected', action: 'profile-details-tab', dataset: { tab: 'overview' } }),
    history: popButton(ctx, { tier: 'xs', label: '历史战绩', className: cssName('tab-history'),
      action: 'profile-details-tab', dataset: { tab: 'history' } }),
  };
  const season = popButton(ctx, { tier: 'xs', label: '该赛季', className: cssName('season') });
  const seasonGroup = el(ctx, 'div', cssName('season-group'));
  season.tabIndex = -1;
  seasonGroup.append(season);
  tabBar.append(tabs.overview, tabs.history);
  const overview = renderOverview(ctx);
  const { root: historyPanel, list: history, refresh: refreshScrollbar } = historyScroll(ctx);
  const expanded = new Set<string>();
  let overviewKey = '';
  let historyKey = '';

  for (const tab of Object.keys(tabs) as Tab[]) {
    const button = tabs[tab];
    const panel = tab === 'overview' ? overview.root : historyPanel;
    button.id = cssName('tab-' + tab);
    panel.id = cssName('tabpanel-' + tab);
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-controls', panel.id);
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', button.id);
    button.addEventListener('click', () => select(tab));
    button.addEventListener('keydown', event => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
      event.preventDefault();
      const next = tab === 'overview' ? 'history' : 'overview';
      select(next);
      tabs[next].focus();
    });
  }

  let currentTab: Tab | null = null;
  function select(tab: Tab) {
    if (tab === currentTab) return;
    const animateSwitch = currentTab !== null;
    currentTab = tab;
    for (const child of overview.root.children) {
      cancelTweens(child as HTMLElement, 'details-tab');
      clearSlideStyles(child as HTMLElement);
    }
    cancelTweens(historyPanel, 'details-tab');
    clearSlideStyles(historyPanel);
    cancelTweens(seasonGroup, 'details-season');
    delete seasonGroup.dataset.leaving;
    clearSlideStyles(seasonGroup);

    overview.root.hidden = tab !== 'overview';
    season.hidden = seasonGroup.hidden = overview.root.hidden;
    historyPanel.hidden = tab !== 'history';
    refreshScrollbar();
    for (const key of Object.keys(tabs) as Tab[]) {
      const button = tabs[key];
      const active = key === tab;
      button.setAttribute('aria-selected', String(active));
      button.tabIndex = active ? 0 : -1;
      button.classList.toggle('pop-btn--selected', active);
      button.classList.toggle('pop-btn--default', !active);
      button.classList.toggle('pop-shadow--yellow', active);
      button.classList.toggle('pop-shadow--cyan', !active);
      ctx.refresh(button);
    }
    if (!animateSwitch) return;
    (ctx as DetailsContext & { playSfx?: (id: SoundId) => void }).playSfx?.('book-flip-2');
    const { duration: tabMs, offsetY: tabOffsetY, staggerStepMs, easing: tabEasing } = MOTION.detailsTabEnter;
    if (tab === 'overview') {
      const columns = Array.from(overview.root.children) as HTMLElement[];
      columns.forEach((col, index) => {
        slideFadeIn(col, 'details-tab', tabOffsetY, tabMs, tabEasing, index * staggerStepMs, true);
      });
      slideFadeIn(seasonGroup, 'details-season', MOTION.detailsSeasonEnter.offsetY, MOTION.detailsSeasonEnter.duration, MOTION.detailsSeasonEnter.easing);
      return;
    }
    slideFadeIn(historyPanel, 'details-tab', tabOffsetY, tabMs, tabEasing);
    if (!canAnimate(seasonGroup)) return;
    seasonGroup.dataset.leaving = 'true';
    const leaveEnd = { marginTop: `${MOTION.detailsSeasonLeave.offsetY}px`, opacity: '0' };
    const leave = tweenFrames(seasonGroup, ['margin-top', 'opacity'], [
      { marginTop: '0px', opacity: '1', easing: MOTION.detailsSeasonLeave.easing },
      leaveEnd,
    ], {
      channel: 'details-season',
      duration: MOTION.detailsSeasonLeave.duration,
      end: leaveEnd,
    });
    void leave.finished.then(completed => {
      if (!completed || !seasonGroup.isConnected) return;
      delete seasonGroup.dataset.leaving;
      clearSlideStyles(seasonGroup);
    });
  }

  body.append(tabBar, seasonGroup, overview.root, historyPanel);
  select('overview');
  updates.set(root, next => {
    const { history: records, ...stats } = next.stats;
    const nextOverviewKey = JSON.stringify([next.merit, stats]);
    if (nextOverviewKey !== overviewKey) {
      overviewKey = nextOverviewKey;
      overview.sync(next);
    }
    const nextHistoryKey = JSON.stringify(records);
    if (nextHistoryKey === historyKey) return;
    historyKey = nextHistoryKey;
    const retained = new Set(records.map(row => row.id));
    for (const id of expanded) if (!retained.has(id)) expanded.delete(id);
    const top = history.scrollTop;
    for (const group of history.querySelectorAll<HTMLElement>('.profile-details-tile-group')) {
      cancelTweens(group, 'details-expand');
    }
    ctx.release(history);
    history.replaceChildren(...(records.length
      ? records.map(row => historyCard(ctx, row, expanded, refreshScrollbar))
      : [el(ctx, 'p', cssName('empty-history'), '暂无历史下潜战绩')]));
    history.scrollTop = top;
    refreshScrollbar();
  });
  syncProfileDetails(root, profile);
  return root;
}

export function syncProfileDetails(root: HTMLElement, profile: DiverProfileView): void {
  updates.get(root)!(profile);
}
