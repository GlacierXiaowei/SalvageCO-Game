import {
  popBackButton, popButton, popCashCapsule, popCloseButton, popExpandButton, popFilterButton, popKeycap,
  popPagerButton, popPotentialEntry, popProgressBar, popSidebarTab, popSquareSlot, popTopTimer,
} from './components.ts';
import { ALL_REGISTERED_RESOURCES, ITEM_ICONS, LOADING_PATTERNS, TOOL_ICONS, UI_ICONS } from './registry.ts';
import { LOADING_THEMES } from './tokens.ts';
import type { TutorialPositionPreset } from './tokens/tutorial.ts';
import { createTutorialOverlay, type TutorialOverlay } from './tutorial-overlay.ts';
import type { GuideView } from './guide-view.ts';

type ShowcaseDeps = Pick<GuideView, 'slot' | 'uiCtx' | 'rebuild' | 'el' | 'resolveUrl'>
  & Partial<Pick<GuideView, 'reducedMotion' | 'win'>>;

const TUTORIAL_POS_LABELS: Record<TutorialPositionPreset, string> = {
  top: '上',
  bottom: '下',
  left: '左',
  right: '右',
  center: '中',
};

export function createShowcase(deps: ShowcaseDeps, kitTheme: string | null) {
  const { slot, uiCtx, rebuild, el, resolveUrl } = deps;
  let showcasePage = 1;
  let showcaseClicks = 0;
  let showcaseFilter = false;
  let showcaseExpanded = false;
  let tutorialPos: TutorialPositionPreset = 'center';
  let tutorialOverlay: TutorialOverlay | null = null;
  let showcaseObserver: MutationObserver | null = null;

  const ensureTutorialOverlay = () => {
    if (!tutorialOverlay) {
      tutorialOverlay = createTutorialOverlay({
        uiCtx,
        stage: slot('stage'),
        doc: uiCtx.doc,
        win: deps.win,
        reducedMotion: deps.reducedMotion,
      });
    }
    return tutorialOverlay;
  };

  function showInfoSample(pos: TutorialPositionPreset, step: 1 | 2 = 1) {
    const overlay = ensureTutorialOverlay();
    const feedback = slot('showcase').querySelector<HTMLElement>('.showcase-feedback');
    if (step === 1) {
      overlay.show({
        mode: 'info',
        position: pos,
        text: '欢迎来到{{深海回收公司}}！按{{空格}}或点击空白处继续查看下一步引导定位。',
        onAdvance: () => {
          const nextPos: TutorialPositionPreset = pos === 'bottom' ? 'center' : 'bottom';
          tutorialPos = nextPos;
          syncTutorialPosButtons(nextPos);
          showInfoSample(nextPos, 2);
          if (feedback) feedback.textContent = `信息态已推进至 ${TUTORIAL_POS_LABELS[nextPos]}  ${++showcaseClicks}`;
        },
      });
    } else {
      overlay.show({
        mode: 'info',
        position: pos,
        text: '信息态已平滑移动至{{新预设位置}}，再次点击或按{{空格}}即可收起引导框。',
        onAdvance: () => {
          overlay.hide();
          if (feedback) feedback.textContent = `信息态示例已完成  ${++showcaseClicks}`;
        },
      });
    }
  }

  function syncTutorialPosButtons(active: TutorialPositionPreset) {
    const showcase = slot('showcase');
    for (const button of showcase.querySelectorAll<HTMLButtonElement>('[data-preview="tutorial-pos"]')) {
      const selected = button.dataset.pos === active;
      button.classList.toggle('pop-btn--selected', selected);
      button.classList.toggle('pop-btn--dark-default', !selected);
      button.setAttribute('aria-pressed', String(selected));
      uiCtx.refresh(button);
    }
  }

  function updateShowcase(target: HTMLElement) {
    const showcase = slot('showcase');
    const feedback = showcase.querySelector<HTMLElement>('.showcase-feedback')!;
    const { preview } = target.dataset;
    const label = target.getAttribute('aria-label') || target.textContent?.trim();
    let message = label ? `已点击 ${label}` : '';
    if (preview === 'equipment' || preview === 'buy') {
      for (const tab of showcase.querySelectorAll<HTMLButtonElement>('.pop-sidebar-tab')) {
        const selected = tab === target;
        tab.classList.toggle('pop-btn--selected', selected);
        tab.classList.toggle('pop-btn--default', !selected);
        tab.classList.toggle('pop-shadow--yellow', selected);
        tab.classList.toggle('pop-shadow--cyan', !selected);
        tab.setAttribute('aria-pressed', String(selected));
        uiCtx.refresh(tab);
      }
      message = `已切换到${label}`;
    } else if (preview === 'prev' || preview === 'next') {
      showcasePage = (showcasePage - 1 + (preview === 'next' ? 1 : 2)) % 3 + 1;
      showcase.querySelector('.showcase-page')!.textContent = `${showcasePage} / 3`;
      message = `已翻到第 ${showcasePage} 页`;
    } else if (preview === 'expand') {
      showcaseExpanded = !showcaseExpanded;
      target.classList.toggle('is-expanded', showcaseExpanded);
      target.setAttribute('aria-expanded', String(showcaseExpanded));
      showcase.querySelector<HTMLElement>('.showcase-details')!.hidden = !showcaseExpanded;
      message = showcaseExpanded ? '已展开示例说明' : '已折叠示例说明';
    } else if (preview === 'filter') {
      showcaseFilter = !showcaseFilter;
      target.setAttribute('aria-pressed', String(showcaseFilter));
      target.classList.toggle('pop-btn--selected', showcaseFilter);
      target.classList.toggle('pop-btn--default', !showcaseFilter);
      for (const control of showcase.querySelectorAll<HTMLElement>('.pop-tier--xs')) {
        control.hidden = showcaseFilter;
      }
      uiCtx.refresh(target);
      message = showcaseFilter ? '已开启样板筛选' : '已关闭样板筛选';
    } else if (preview === 'tutorial-pos') {
      const nextPos = (target.dataset.pos as TutorialPositionPreset) ?? 'center';
      tutorialPos = nextPos;
      syncTutorialPosButtons(nextPos);
      const overlay = ensureTutorialOverlay();
      if (overlay.isVisible()) {
        overlay.setPosition(nextPos);
      } else {
        showInfoSample(nextPos, 1);
      }
      message = `引导框位置：${TUTORIAL_POS_LABELS[nextPos]}`;
    } else if (preview === 'tutorial-info') {
      showInfoSample(tutorialPos, 1);
      message = `预览信息态打字机（${TUTORIAL_POS_LABELS[tutorialPos]}）`;
    } else if (preview === 'tutorial-guide') {
      const overlay = ensureTutorialOverlay();
      const guidePos: TutorialPositionPreset = tutorialPos === 'right' || tutorialPos === 'bottom' ? 'left' : tutorialPos;
      overlay.show({
        mode: 'guide',
        position: guidePos,
        text: '请点击右侧脉冲高亮框内的{{撬棍}}装备槽，暗幕会拦截其余区域点击。',
        target: () => showcase.querySelector<HTMLElement>('[data-preview="tutorial-target"]'),
      });
      message = '预览引导态围洞 + 闪烁光标';
    } else if (preview === 'tutorial-hide') {
      tutorialOverlay?.hide();
      message = '已隐藏引导框';
    } else if (preview === 'tutorial-target') {
      if (tutorialOverlay?.isVisible()) {
        tutorialOverlay.hide();
        message = '已命中洞口目标：撬棍';
      }
    }
    feedback.textContent = `${message}  ${++showcaseClicks}`;
  }

  const buildShowcase = () => {
    rebuild('showcase', 'pop-component-showcase-v1', parent => {
      const header = el('div', 'showcase-header');
      const titleGroup = el('div');
      titleGroup.append(
        el('span', 'showcase-title', '波普 UI 工程底座 & 公共组件样板'),
        el('span', 'showcase-sub', 'POP UI COMPONENTS // 63 SVGS & 8 PLATES'),
      );
      const feedback = el('output', 'showcase-feedback', '点击控件可查看反馈');
      feedback.setAttribute('role', 'status');
      header.append(titleGroup, feedback, popCloseButton(uiCtx, { theme: 'dark', action: 'toggle-showcase' }));

      const oneTheme = kitTheme === 'light' || kitTheme === 'dark';
      const grid = el('div', oneTheme ? 'showcase-grid showcase-grid--single' : 'showcase-grid');

      // 左区：浅色主组件库 pZJ7i
      const lightZone = el('div', 'showcase-zone showcase-zone--light');
      lightZone.append(el('div', 'showcase-zone-title', 'pZJ7i // 浅色波普组件库'));

      const row1 = el('div', 'showcase-row');
      const prev = popPagerButton(uiCtx, 'prev', 'showcase-feedback');
      const next = popPagerButton(uiCtx, 'next', 'showcase-feedback');
      const expand = popExpandButton(uiCtx, false, 'showcase-feedback');
      const filter = popFilterButton(uiCtx, 'showcase-feedback');
      prev.dataset.preview = 'prev';
      next.dataset.preview = 'next';
      expand.dataset.preview = 'expand';
      filter.dataset.preview = 'filter';
      filter.setAttribute('aria-pressed', 'false');
      expand.setAttribute('aria-controls', 'pop-showcase-details');
      row1.append(
        popBackButton(uiCtx, { action: 'toggle-showcase' }),
        popCloseButton(uiCtx, { theme: 'light', action: 'toggle-showcase' }),
        popSidebarTab(uiCtx, { label: '装备', selected: false, action: 'showcase-feedback', dataset: { preview: 'equipment' } }),
        popSidebarTab(uiCtx, { label: '购买', selected: true, action: 'showcase-feedback', dataset: { preview: 'buy' } }),
        prev, el('span', 'showcase-page', '1 / 3'), next, expand, filter,
      );

      const row2 = el('div', 'showcase-row');
      row2.append(
        popButton(uiCtx, { label: 'XS 迷你签', tier: 'xs', variant: 'default', action: 'showcase-feedback' }),
        popButton(uiCtx, { label: 'S 常规钮', tier: 's', variant: 'selected', action: 'showcase-feedback' }),
        popButton(uiCtx, { label: '确认主钮', tier: 's', variant: 'primary', action: 'preview-confirm-light', className: 'pop-modal-confirm-btn' }),
        popButton(uiCtx, { label: '取消', tier: 's', variant: 'default', shadow: 'none', keycap: 'ESC', action: 'preview-confirm-light', className: 'pop-modal-cancel-btn' }),
        popCashCapsule(uiCtx, '100,000'),
        popKeycap(uiCtx, 'SPACE', 'dark'),
        popKeycap(uiCtx, 'E', 'yellow'),
      );

      const row3 = el('div', 'showcase-row');
      row3.append(
        popPotentialEntry(uiCtx, '突飞猛进', 'showcase-feedback'),
        popButton(uiCtx, {
          label: '打开「尚未完成」弹窗',
          tier: 's',
          variant: 'default',
          iconSrc: UI_ICONS.settingsGear,
          action: 'unfinished',
          dataset: { feature: '深海秘宝', theme: 'light' },
        }),
      );

      const loadingBar = popProgressBar(uiCtx, { variant: 'loading', ratio: 0.74, badgeText: '74%' });

      const themeRow = el('div', 'showcase-row');
      for (const [id, theme] of Object.entries(LOADING_THEMES)) {
        const chip = el('span', `showcase-theme-chip showcase-theme-chip--${id}`);
        const img = el('img');
        img.src = resolveUrl(LOADING_PATTERNS.helm);
        img.alt = theme.name;
        chip.append(img, el('span', '', theme.name));
        themeRow.append(chip);
      }

      const details = el('p', 'showcase-details', '此处展示展开与折叠状态。');
      details.id = 'pop-showcase-details';
      details.hidden = true;
      lightZone.append(row1, details, row2, row3, loadingBar, themeRow);

      // 右区：深色水下组件库 e9Ow3
      const darkZone = el('div', 'showcase-zone showcase-zone--dark');
      darkZone.append(el('div', 'showcase-zone-title', 'e9Ow3 // 深色水下组件库'));

      const darkRow1 = el('div', 'showcase-row');
      darkRow1.append(
        popTopTimer(uiCtx, '09:42', false),
        popTopTimer(uiCtx, '02:15', true),
        popCloseButton(uiCtx, { theme: 'dark', action: 'toggle-showcase' }),
        popKeycap(uiCtx, 'I', 'yellow'),
      );

      const darkRow2 = el('div', 'showcase-row');
      darkRow2.append(
        popProgressBar(uiCtx, { variant: 'health', ratio: 1.0, badgeText: '100/100', fillTone: 'white' }),
        popProgressBar(uiCtx, { variant: 'health', ratio: 0.38, badgeText: '38/100', fillTone: 'magenta' }),
      );

      const darkRow3 = el('div', 'showcase-row');
      darkRow3.append(
        popSquareSlot(uiCtx, { size: 'hud', theme: 'dark' }),
        popSquareSlot(uiCtx, {
          size: 'hud', theme: 'dark', label: '撬棍', action: 'showcase-feedback',
          dataset: { preview: 'tutorial-target' }, iconSrc: TOOL_ICONS.crowbar, keycap: '1', selected: true, durabilityRatio: 1,
        }),
        popSquareSlot(uiCtx, { size: 'hud', theme: 'dark', label: '鱼叉枪', action: 'showcase-feedback', iconSrc: TOOL_ICONS.harpoon, keycap: '2', countText: '6', durabilityRatio: 0.8 }),
        popSquareSlot(uiCtx, { size: 'hud', theme: 'dark', label: '维修包', action: 'showcase-feedback', iconSrc: TOOL_ICONS.repair, keycap: '3', countText: '2' }),
        popSquareSlot(uiCtx, { size: 'hud', theme: 'dark', label: '核心潜能', action: 'showcase-feedback', iconSrc: UI_ICONS.potentialSkillBolt, keycap: 'E', countText: '2/3' }),
        popSquareSlot(uiCtx, { size: 'bag', theme: 'dark', label: '红宝石', action: 'showcase-feedback', iconSrc: ITEM_ICONS.ruby }),
        popSquareSlot(uiCtx, { size: 'bag', theme: 'dark', label: '王冠', action: 'showcase-feedback', iconSrc: ITEM_ICONS.crown }),
      );

      const darkRow4 = el('div', 'showcase-row');
      darkRow4.append(
        popButton(uiCtx, { label: '取消', tier: 's', variant: 'dark-default', keycap: 'ESC', action: 'preview-confirm-dark', className: 'pop-modal-cancel-btn' }),
        popButton(uiCtx, { label: '深色确认', tier: 's', variant: 'dark-primary', action: 'preview-confirm-dark', className: 'pop-modal-confirm-btn' }),
        popButton(uiCtx, {
          label: '深色未完成弹窗',
          tier: 's',
          variant: 'dark-default',
          action: 'unfinished',
          dataset: { feature: '水下设置', theme: 'dark' },
        }),
      );

      const tutorialRow = el('div', 'showcase-row');
      for (const pos of ['top', 'bottom', 'left', 'right', 'center'] as const) {
        const posBtn = popButton(uiCtx, {
          label: TUTORIAL_POS_LABELS[pos],
          tier: 's',
          variant: pos === tutorialPos ? 'selected' : 'dark-default',
          shadow: 'none',
          action: 'showcase-feedback',
          dataset: { preview: 'tutorial-pos', pos },
          className: 'showcase-tutorial-btn',
        });
        posBtn.setAttribute('aria-pressed', String(pos === tutorialPos));
        tutorialRow.append(posBtn);
      }
      tutorialRow.append(
        popButton(uiCtx, {
          label: '信息态打字机',
          tier: 's',
          variant: 'dark-default',
          shadow: 'none',
          action: 'showcase-feedback',
          dataset: { preview: 'tutorial-info' },
          className: 'showcase-tutorial-btn',
        }),
        popButton(uiCtx, {
          label: '引导态围洞+光标',
          tier: 's',
          variant: 'dark-default',
          shadow: 'none',
          action: 'showcase-feedback',
          dataset: { preview: 'tutorial-guide' },
          className: 'showcase-tutorial-btn',
        }),
        popButton(uiCtx, {
          label: '隐藏',
          tier: 's',
          variant: 'dark-default',
          shadow: 'none',
          action: 'showcase-feedback',
          dataset: { preview: 'tutorial-hide' },
          className: 'showcase-tutorial-btn',
        }),
      );

      darkZone.append(
        darkRow1,
        darkRow2,
        darkRow3,
        darkRow4,
        el('div', 'showcase-zone-title', '引导框原型预览 // TUTORIAL OVERLAY'),
        tutorialRow,
      );
      if (!showcaseObserver && typeof MutationObserver !== 'undefined') {
        const showcaseSlot = slot('showcase');
        showcaseObserver = new MutationObserver(() => {
          if (showcaseSlot.hidden) tutorialOverlay?.hide();
        });
        showcaseObserver.observe(showcaseSlot, { attributes: true, attributeFilter: ['hidden'] });
      }
      lightZone.hidden = kitTheme === 'dark';
      darkZone.hidden = kitTheme === 'light';
      grid.append(lightZone, darkZone);

      // 底部全量 63 枚 SVG 图标验收条
      const iconPaths = ALL_REGISTERED_RESOURCES.filter(p => p.endsWith('.svg'));
      const iconsBar = el('div', 'showcase-icons-bar');
      iconsBar.append(el('div', 'showcase-zone-title', `SVG REGISTRY CHECK // ${iconPaths.length} ICONS LOADED`));
      const iconsGrid = el('div', 'showcase-icons-grid');
      for (const path of iconPaths) {
        const cell = el('div', 'showcase-icon-cell');
        cell.title = path;
        const img = el('img');
        img.src = resolveUrl(path);
        img.alt = path;
        cell.append(img);
        iconsGrid.append(cell);
      }
      iconsBar.append(iconsGrid);

      parent.append(header, grid, iconsBar);
    });
  };
  const dispose = () => {
    showcaseObserver?.disconnect();
    showcaseObserver = null;
    tutorialOverlay?.dispose();
    tutorialOverlay = null;
  };
  return { buildShowcase, updateShowcase, dispose };
}
