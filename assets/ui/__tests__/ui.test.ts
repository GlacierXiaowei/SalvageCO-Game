import { readdir, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { afterEach, expect, it, vi } from 'vitest';
import { publicSession } from '../../../src/logic/projection.ts';
import { toSave } from '../../../src/logic/save.ts';
import { createGuideUi } from '../guide-controller.ts';
import { COMBAT, CONTRACT_ORDER, ITEMS, UPGRADES } from '../../../src/data/config.ts';
import { STATIONS } from '../../../src/data/hub.ts';
import { money, short, ZH } from '../../../src/data/zh.ts';
import { abortDive, acceptContract, applyProfileCommand, createSession, launch } from '../../../src/logic/session.ts';
import { addItem } from '../../../src/logic/inventory.ts';
import { plain } from '../../../src/logic/loot.ts';
import { popConfirmModal, popUnfinishedModal, type UiFactoryContext } from '../components.ts';
import { ALL_REGISTERED_RESOURCES, BG_PLATES, ITEM_ICONS, TOOL_ICONS } from '../registry.ts';
import { SLOT_NAMES } from '../slots.ts';
import { STAGE, MOTION, OFFSETS, UI_CSS_VARIABLES, computeStageScale } from '../tokens.ts';

it('keeps the equipment checkbox and full durability treatment on shared layout tokens', async () => {
  const css = await source('salvage.ui.css');
  expect(UI_CSS_VARIABLES['--fx-eq-checkbox-size']).toBe('26px');
  expect(UI_CSS_VARIABLES['--fx-eq-meter-inset']).toBe('2px');
  expect(UI_CSS_VARIABLES['--fx-eq-detail-meter-inset']).toBe('2px');
  expect(UI_CSS_VARIABLES['--fx-eq-meter-gap']).toBe('2px');
  expect(UI_CSS_VARIABLES['--fx-eq-detail-meter-gap']).toBe('3px');
  expect(UI_CSS_VARIABLES['--fx-board-info-width']).toBe('120px');
  expect(UI_CSS_VARIABLES['--fx-board-info-height']).toBe('44px');
  expect(UI_CSS_VARIABLES['--fx-board-info-cut']).toBe('8px');
  expect(css).toMatch(/\.contract-info\s*\{[^}]*width:\s*var\(--fx-board-info-width\)/);
  expect(css).toMatch(/\.equipment-durability-track\s*\{[^}]*padding:\s*var\(--equipment-meter-gap\)/);
  expect(css).toMatch(/\.equipment-durability-fill\[data-full="true"\]\s*\{\s*clip-path: polygon/);
  expect(css).toMatch(/\.equipment-durability-fill\[data-full="false"\]\s*\{\s*clip-path: polygon/);
  expect(css).not.toMatch(/\.equipment-(?:filter(?:-modal|-group|-options)?|toggle-track|toggle-thumb)\b/);
});

const source = (name: string) => readFile(new URL(`../../${name}`, import.meta.url), 'utf8');

it('keeps each UI source file at or below 900 lines', async () => {
  const root = new URL('../', import.meta.url);
  async function uiSources(dir: URL, prefix = ''): Promise<string[]> {
    const entries = await readdir(dir, { withFileTypes: true });
    const files = await Promise.all(entries.map(entry => {
      const path = prefix + entry.name;
      if (entry.isDirectory() && entry.name !== '__tests__') {
        return uiSources(new URL(`${entry.name}/`, dir), `${path}/`);
      }
      if (entry.isFile() && (/\.ts$/.test(path) || /^styles\/[^/]+\.css$/.test(path))) return [path];
      return [];
    }));
    return files.flat();
  }

  const sizes = await Promise.all((await uiSources(root)).sort().map(async file => {
    const text = await readFile(new URL(file, root), 'utf8');
    return { file, lines: text.replace(/\r?\n$/, '').split(/\r?\n/).length };
  }));
  expect(sizes.filter(({ lines }) => lines > 900)).toEqual([]);
});

it('ships exactly the CSS assembled from the tokens and ordered source styles', async () => {
  const { assembleUiCss } = createRequire(import.meta.url)('../../../scripts/build-ui-css.mjs') as {
    assembleUiCss(): string;
  };
  const shipped = await readFile(new URL('../../salvage.ui.css', import.meta.url));
  expect(shipped.equals(Buffer.from(assembleUiCss()))).toBe(true);
});

it('formats salvage values as readable Chinese currency amounts', () => {
  expect(money(600000)).toBe('600,000');
  expect(short(2400)).toBe('2,400');
  expect(short(36000)).toBe('3.6 万');
});

it('has copy for every item, contract, station, upgrade and tool', () => {
  // GDD §6.3 第一版物品表共 14 种，每种都要有中文名与简短描述。
  expect(Object.keys(ZH.names).sort()).toEqual(Object.keys(ITEMS).sort());
  expect(Object.keys(ZH.itemDescs).sort()).toEqual(Object.keys(ITEMS).sort());
  for (const id of Object.keys(ITEMS) as Array<keyof typeof ITEMS>) {
    expect(ZH.itemDescs[id].trim().length, id).toBeGreaterThan(0);
  }
  expect(Object.keys(ZH.briefs).sort()).toEqual([...CONTRACT_ORDER].sort());
  expect(Object.keys(ZH.stations).sort()).toEqual(STATIONS.map(s => s.id).sort());
  expect(Object.keys(ZH.upgrades).sort()).toEqual(Object.keys(UPGRADES).sort());
  expect(Object.keys(ZH.tools).sort()).toEqual([...COMBAT.tools].sort());
});

it('keeps the slot list and the authored HTML in step, with no duplicates on either side', async () => {
  const html = await source('salvage.ui.html');
  const authored = [...html.matchAll(/data-slot="([^"]+)"/g)].map(m => m[1]);
  expect(new Set(authored).size, 'duplicate data-slot in HTML').toBe(authored.length);
  expect(new Set(SLOT_NAMES).size, 'duplicate name in SLOT_NAMES').toBe(SLOT_NAMES.length);
  expect([...authored].sort()).toEqual([...SLOT_NAMES].sort());
  expect(authored).toContain('dive-minimap');
  expect(authored).toContain('dive-pickup');
  expect(authored).not.toContain('dive-esc');
});

it('authors the UI within the engine UI profile: no inline svg/styles/handlers and no unsupported CSS', async () => {
  const html = await source('salvage.ui.html');
  expect(html).not.toMatch(/<svg[\s>]/i);
  expect(html).not.toMatch(/\sstyle=/);
  expect(html).not.toMatch(/\son[a-z]+=/);
  expect(html).not.toMatch(/WASD|Shift|Space|Esc/);
  const css = await source('salvage.ui.css');
  expect(css).not.toMatch(/backdrop-filter\s*:/);
  expect(css).not.toMatch(/position\s*:\s*sticky/);
  expect(css).not.toMatch(/outline-offset\s*:/);
  expect(css).not.toMatch(/clip-path\s*:[^;]*\b(evenodd|round|margin-box)\b/);
});

it('registers every SVG icon, PNG plate, item icon, tool icon and matches meta resources', async () => {
  expect(Object.keys(ITEM_ICONS).sort()).toEqual(Object.keys(ITEMS).sort());
  for (const tool of COMBAT.tools) {
    expect(TOOL_ICONS[tool]).toMatch(/^ui\/icons\/.+\.svg$/);
  }
  const iconsDir = await readdir(new URL('../icons/', import.meta.url));
  const bgDir = await readdir(new URL('../bg/', import.meta.url));
  const mapsDir = await readdir(new URL('../maps/', import.meta.url));
  const diskAssets = [
    ...iconsDir.filter(f => /\.(svg|png)$/.test(f)).map(f => `ui/icons/${f}`),
    ...bgDir.filter(f => f.endsWith('.png')).map(f => `ui/bg/${f}`),
    ...mapsDir.filter(f => f.endsWith('.svg')).map(f => `ui/maps/${f}`),
  ].sort();
  expect(iconsDir.filter(f => f.endsWith('.svg')).length).toBeGreaterThan(0);
  expect(bgDir.filter(f => f.endsWith('.png')).length).toBeGreaterThan(0);
  expect([...ALL_REGISTERED_RESOURCES].sort()).toEqual(diskAssets);

  const meta = JSON.parse(await source('salvage.ui.html.meta.json'));
  expect([...(meta.importSettings?.resources ?? [])].sort()).toEqual(diskAssets);
  for (const plate of Object.values(BG_PLATES)) {
    expect(diskAssets).toContain(plate.src);
  }
});

it('keeps tokens.ts CSS variables synchronized with salvage.ui.css and computes 1920x1080 stage scale', async () => {
  const css = await source('salvage.ui.css');
  expect(UI_CSS_VARIABLES['--fx-color-contract-red']).toBe('#FF334B');
  for (const [varName, value] of Object.entries(UI_CSS_VARIABLES)) {
    expect(css, varName).toContain(`${varName}: ${value};`);
  }
  expect(css).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.hub-profile-reward-dot:not\(\[hidden\]\)[^{]*\{\s*animation:\s*none;/);
  expect(css).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.profile-rewards-dot:not\(\[hidden\]\)[^{]*\{\s*animation:\s*none;/);
  expect(css).toMatch(/@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*?\.profile-cover-menu-item[\s\S]*?transition:\s*none;/);
  expect(computeStageScale(1920, 1080)).toBe(1);
  expect(computeStageScale(1280, 720)).toBeCloseTo(1280 / 1920, 6);
});

it('keeps page shadows in the shared token factory and renders M-tier confirmations without a close X', async () => {
  for (const page of ['start-pages.ts', 'hub-pages.ts', 'contract-pages.ts', 'equipment-pages.ts', 'profile-pages.ts']) {
    const code = await source('ui/' + page);
    expect(code, page).not.toMatch(/\boffset\s*:\s*[+-]?\d|\bshadow\s*:\s*\[[^,]+,\s*[+-]?\d|['"]--fx-offset['"]|\b(?:paintPlate|drawFrame|drawLayered)\s*\(/);
  }

  type TestNode = { readonly className: string; readonly children: TestNode[] };
  const makeNode = () => {
    const children: TestNode[] = [];
    return {
      className: '', dataset: {}, children,
      append: (...nodes: TestNode[]) => children.push(...nodes),
      setAttribute() {},
    };
  };
  const ctx: UiFactoryContext = {
    doc: { createElement: makeNode } as unknown as Document,
    resolveUrl: src => src,
    draw() {}, refresh() {},
    drawLayered: node => node,
    drawPlate: node => node,
  };
  const find = (node: TestNode, name: string): TestNode | undefined =>
    node.className.split(' ').includes(name) ? node : node.children.map(child => find(child, name)).find(Boolean);
  for (const theme of ['light', 'dark'] as const) {
    const options = { theme, title: '确认', heading: '确认', message: '', confirmAction: 'confirm', cancelAction: 'cancel' };
    for (const modal of [popConfirmModal(ctx, options), popUnfinishedModal(ctx, { theme })]) {
      const tree = modal as unknown as TestNode;
      expect(find(tree, 'pop-close-btn')).toBeUndefined();
      expect(find(tree, 'pop-modal-confirm-btn')?.className.split(' ')).toContain('pop-tier--m');
    }
  }
});

it('supports direct dive abort rescue', () => {
  const session = createSession(1);
  acceptContract(session, 'C');
  expect(launch(session)).toBe(true);
  addItem(session.dive.bag, plain('ruby'));
  const settled = abortDive(session);
  expect(settled).not.toBeNull();
  expect(settled?.outcome).toBe('failure');
  expect(settled?.failure).toBe('oxygen');
  expect(settled?.items).toEqual([]);
  expect(session.screen).toBe('result');
});

let disposeProfileUi: (() => void) | undefined;
afterEach(() => {
  disposeProfileUi?.();
  disposeProfileUi = undefined;
  vi.unstubAllGlobals();
});

it('opens the diver profile from the badge and menu, keeping it mounted under each editor', async () => {
  const css = await source('salvage.ui.css');
  expect(css).not.toMatch(/\.hub-profile-open:hover\b|\.profile-edit-control:hover\b|\.profile-avatar-option:hover/);
  expect(css).toMatch(/\.pop-shadow\s*\{[^}]*left:\s*0;\s*top:\s*0;/);
  expect(css).toMatch(/\.profile-cover-more\s*>\s*\.pop-face[\s\S]*?height:\s*100%;/);
  expect(css).toMatch(/\.profile-editor-field\s*>\s*\.pop-face\s*\{\s*height:\s*100%;\s*\}/);
  expect(css).toMatch(/\.profile-editor-input\s*\{[^}]*inset:\s*0;[^}]*width:\s*100%;[^}]*height:\s*100%;/);

  const view = await mountProfileUi();
  view.click('open-profile');
  const profile = await view.openDialog('潜水员档案');

  const more = profile.querySelector<HTMLButtonElement>('.profile-cover-more')!;
  const dropdown = profile.querySelector<HTMLElement>('.profile-cover-menu')!;
  expect(dropdown.hidden).toBe(true);
  expect(more.getAttribute('aria-expanded')).toBe('false');
  expect([...dropdown.querySelectorAll('.profile-cover-menu-item')].map(el => el.textContent?.trim()))
    .toEqual(['昵称', '个性签名', '头像']);

  more.click();
  expect(dropdown.hidden).toBe(false);
  expect(more.getAttribute('aria-expanded')).toBe('true');
  more.click();
  expect(dropdown.hidden).toBe(true);
  expect(more.getAttribute('aria-expanded')).toBe('false');

  more.click();
  expect(dropdown.hidden).toBe(false);
  view.key('Escape');
  expect(dropdown.hidden).toBe(true);
  expect(profile.isConnected).toBe(true);

  more.click();
  expect(dropdown.hidden).toBe(false);
  profile.querySelector<HTMLElement>('.profile-summary')!.click();
  expect(dropdown.hidden).toBe(true);
  expect(profile.isConnected).toBe(true);

  for (const [field, label] of [
    ['nickname', '修改昵称'], ['signature', '修改个性签名'], ['avatarId', '更换头像'],
  ]) {
    more.click();
    expect(dropdown.hidden).toBe(false);
    dropdown.querySelector<HTMLElement>(`[data-field="${field}"]`)!.click();
    expect(dropdown.hidden).toBe(true);
    const editor = await view.openDialog(label);
    expect(profile.isConnected).toBe(true);
    expect(profile.closest<HTMLElement>('.modal-stack-entry')?.inert).toBe(true);
    expect(editor.querySelector('.pop-modal-pin-close, .pop-close-button, .profile-signature-clear')).toBeNull();
    expect(editor.textContent).toContain('取消');
    if (field === 'nickname') {
      const input = editor.querySelector<HTMLInputElement>('[name="nickname"]')!;
      input.value = '夜航员';
      view.click('profile-save');
      await vi.waitFor(() => expect(profile.textContent).toContain('夜航员'), { interval: 5 });
    } else {
      view.key('Escape');
    }
    await vi.waitFor(() => expect(editor.isConnected).toBe(false), { interval: 5 });
    expect(profile.closest<HTMLElement>('.modal-stack-entry')?.inert).toBe(false);
  }

  for (const [selector, label] of [
    ['.profile-id-nickname', '修改昵称'],
    ['.profile-id-signature', '修改个性签名'],
    ['.profile-id-avatar', '更换头像'],
  ]) {
    profile.querySelector<HTMLElement>(selector)!.click();
    const editor = await view.openDialog(label);
    view.key('Escape');
    await vi.waitFor(() => expect(editor.isConnected).toBe(false), { interval: 5 });
  }

  view.key('Escape');
  await vi.waitFor(() => expect(profile.isConnected).toBe(false), { interval: 5 });
  view.click('hub-menu');
  const menu = await view.openDialog('菜单');
  view.click('open-profile', '.hub-profile--menu');
  await view.openDialog('潜水员档案');
  await vi.waitFor(() => expect(menu.isConnected).toBe(false), { interval: 5 });
}, 10_000);

it('shows the selected promotion details, claims a reward, and returns to the diver profile in 2D', async () => {
  const view = await mountProfileUi();
  const badge = view.query('.hub-profile--badge .hub-profile-reward-dot');
  expect(badge?.hidden).toBe(false);
  const cash = view.session.company.money;
  const tickets = view.session.company.refreshTickets;

  view.click('open-profile');
  await view.openDialog('潜水员档案');
  expect(view.query('.profile-merit-number')?.textContent).toBe('0 / 45,000');
  expect(view.query('.profile-summary-hint')?.textContent).toContain('距 Lv. 03 还差 45,000');
  view.click('profile-rewards');
  await view.openDialog('等级与奖励');
  expect(view.query('.profile-progress-hint')?.textContent).toBe('距 Lv. 03 还差 45,000');
  expect(view.query('.profile-merit-number')?.textContent).toBe('0 / 45,000');
  expect(view.canvas.style.visibility).toBe('visible');
  const card1 = view.query('.profile-reward-card[data-level="1"]')!;
  const card2 = view.query('.profile-reward-card[data-level="2"]')!;
  const card3 = view.query('.profile-reward-card[data-level="3"]')!;
  expect(card1.querySelector('.profile-reward-description')?.textContent).toBe('解锁免费合同');
  expect(card2.querySelector('.profile-reward-threshold-text')?.textContent).toBe('已达成');
  expect(card3.querySelector('.profile-reward-threshold-text')?.textContent).toBe('本级需 45,000');
  expect(card1.querySelector('.profile-reward-status')?.textContent).toBe('实习打捞员');
  expect(card2.querySelector('.profile-reward-status')?.textContent).toBe('见习潜水员');
  expect(card3.querySelector('.profile-reward-status')?.textContent).toBe('正式打捞员');
  expect(card1.querySelector<HTMLElement>('.profile-reward-threshold-dot')?.hidden).toBe(true);
  expect(card2.querySelector<HTMLElement>('.profile-reward-threshold-dot')?.hidden).toBe(false);
  expect(card3.querySelector<HTMLElement>('.profile-reward-threshold-dot')?.hidden).toBe(true);
  view.click('profile-reward-select', '[data-level="1"]');
  expect(view.query('.profile-reward-detail')?.textContent?.replace(/\s+/g, ' ')).toBe('Lv. 01 C 级合同许可');
  view.click('profile-reward-select', '[data-level="2"]');
  view.click('profile-claim', '[data-level="2"]');
  await vi.waitFor(() => {
    expect(view.session.company.money).toBe(cash + 100_000);
    expect(view.session.company.refreshTickets).toBe(tickets + 2);
    const claim = view.query('[data-ui-action="profile-claim"][data-level="2"]') as HTMLButtonElement;
    expect(claim.textContent).toContain('已领取');
    expect(claim.disabled).toBe(true);
    expect(card2.querySelector('.profile-reward-status')?.textContent).toBe('见习潜水员');
    expect(card2.querySelector<HTMLElement>('.profile-reward-threshold-dot')?.hidden).toBe(true);
  });
  view.click('profile-back');
  await view.openDialog('潜水员档案');
  expect(view.query('.profile-rewards-panel')).toBeNull();
  view.key('Escape');
  await vi.waitFor(() => expect(view.query('.hub-profile--badge .hub-profile-reward-dot')?.hidden).toBe(true));
  expect(view.canvas.style.visibility).toBe('visible');
});

it('opens career data, switches tabs and refreshes expandable history after a state update', async () => {
  const view = await mountProfileUi();
  view.click('open-profile');
  await view.openDialog('潜水员档案');
  view.click('profile-details');
  const details = await view.openDialog('详细数据');
  expect(Array.from(details.querySelectorAll('.profile-details-column h3'), node => node.textContent)).toEqual(['经济', '战利品', '撤离数据']);
  expect(view.query('.profile-details-season')?.hidden).toBe(false);
  expect(view.audioPlays).toEqual(['ui-confirm', 'modal-pin-land', 'ui-modal-close']);
  view.click('profile-details-tab', '[data-tab="overview"]');
  expect(view.audioPlays).toEqual(['ui-confirm', 'modal-pin-land', 'ui-modal-close']);
  view.click('profile-details-tab', '[data-tab="history"]');
  expect(view.audioPlays).toEqual(['ui-confirm', 'modal-pin-land', 'ui-modal-close', 'book-flip-2']);
  view.click('profile-details-tab', '[data-tab="history"]');
  expect(view.audioPlays).toEqual(['ui-confirm', 'modal-pin-land', 'ui-modal-close', 'book-flip-2']);
  view.click('profile-details-tab', '[data-tab="overview"]');
  expect(view.audioPlays).toEqual(['ui-confirm', 'modal-pin-land', 'ui-modal-close', 'book-flip-2', 'book-flip-2']);
  view.click('profile-details-tab', '[data-tab="history"]');
  expect(view.query('.profile-details-season')?.hidden).toBe(true);
  expect(view.query('.profile-details-history')?.textContent).toContain('暂无历史下潜战绩');

  const record = {
    id: 'dive-1', contract: 'B', location: '测试货舱', timestamp: new Date(2026, 10, 29, 13, 10).getTime(),
    durationSeconds: 526, outcome: 'success', net: 12_400,
    defeatedMonsters: ['drowned', 'crab', 'eel', 'spider', 'juggernaut', 'angler'].map((kind, i) => ({ kind, count: i + 1 })),
    items: [{ id: 'watch', value: 800, antique: false }],
  } satisfies typeof view.session.company.profile.stats.history[number];
  view.session.company.profile.stats.history.push(record);
  view.send();
  const card = view.query('.profile-details-history-card')!;
  expect(card.textContent).toContain('11-29 13:10  08:46');
  expect(card.textContent).toContain('+12,400');
  const body = card.querySelector<HTMLElement>('.profile-details-expanded')!;
  const vector = card.querySelector<HTMLImageElement>('.pop-vector')!;
  vi.stubGlobal('getComputedStyle', (element: HTMLElement) => element.style);
  Object.defineProperties(card, { offsetWidth: { value: 1244 }, offsetHeight: { get: () => body.hidden ? 84 : 236 } });
  expect(body.hidden).toBe(true);
  view.click('profile-details-expand');
  expect(body.hidden).toBe(false);
  const expandedVector = vector.src;
  expect(decodeURIComponent(expandedVector)).toContain('L1244 236');
  expect([...body.querySelectorAll('.profile-details-tile-count')].map(tile => tile.textContent)).toEqual([
    '溺尸 ×1', '锈钟寄居蟹 ×2', '异化电鳗 ×3', '深海巨蛛 ×4', '锈铁重装潜航傀 ×5', '鮟鱇 ×6',
  ]);
  expect(body.textContent).toContain('800');
  expect(body.querySelectorAll('.profile-details-tile-square')).toHaveLength(7);
  view.send();
  expect(view.query('.profile-details-history-card')).toBe(card);
  card.click();
  expect(body.hidden).toBe(true);
  expect(vector.src).not.toBe(expandedVector);
  view.click('profile-details-tab', '[data-tab="overview"]');
  expect(view.query('.profile-details-season')?.hidden).toBe(false);
  view.click('profile-back');
  await view.openDialog('潜水员档案');
  expect(details.isConnected).toBe(false);
});

it('uses the same reward scroll position for dragging, wheel and pager without selecting on release', async () => {
  const view = await mountProfileUi();
  view.click('open-profile');
  await view.openDialog('潜水员档案');
  view.click('profile-rewards');
  await view.openDialog('等级与奖励');
  const rail = view.query('.profile-reward-rail')!;
  const previous = view.query('[data-delta="-1"]') as HTMLButtonElement;
  const next = view.query('[data-delta="1"]') as HTMLButtonElement;
  const firstCard = rail.querySelector('[data-level="1"]')!;
  Object.defineProperties(rail, {
    scrollLeft: { value: 0, writable: true },
    clientWidth: { value: 1292 },
    scrollWidth: { value: 3110 },
    getBoundingClientRect: { value: () => ({ width: 646 }) },
    setPointerCapture: { value: () => {} },
  });
  rail.dispatchEvent(new view.Event('scroll'));
  expect(previous.disabled).toBe(true);

  const pointer = (type: string, clientX: number) => rail.dispatchEvent(Object.assign(new view.Event(type), {
    button: 0, pointerId: 1, clientX,
  }));
  pointer('pointerdown', 400);
  pointer('pointermove', 399);
  expect(rail.scrollLeft).toBe(0);
  pointer('pointermove', 300);
  pointer('pointerup', 300);
  rail.dispatchEvent(Object.assign(new view.Event('click', { bubbles: true }), { detail: 1 }));
  expect(rail.scrollLeft).toBe(200);
  expect(previous.disabled).toBe(false);
  expect(firstCard.getAttribute('aria-pressed')).toBe('false');

  rail.dispatchEvent(Object.assign(new view.Event('wheel', { cancelable: true }), { deltaX: 0, deltaY: 100, deltaMode: 0 }));
  expect(rail.scrollLeft).toBeGreaterThan(200);
  next.click();
  next.click();
  expect(rail.scrollLeft).toBe(1818);
  expect(next.disabled).toBe(true);
  previous.click();
  previous.click();
  expect(rail.scrollLeft).toBe(0);
  // Releasing a drag over the rail suppresses the captured rail click without swallowing the next card click.
  pointer('pointerdown', 300);
  pointer('pointermove', 250);
  pointer('pointerup', 250);
  rail.dispatchEvent(Object.assign(new view.Event('click', { bubbles: true }), { detail: 1 }));
  expect(rail.scrollLeft).toBe(100);
  firstCard.dispatchEvent(Object.assign(new view.Event('click', { bubbles: true }), { detail: 1 }));
  expect(firstCard.getAttribute('aria-pressed')).toBe('true');
  rail.querySelector<HTMLElement>('[data-level="2"]')!.click();
  expect(firstCard.getAttribute('aria-pressed')).toBe('false');
  firstCard.dispatchEvent(Object.assign(new view.Event('click', { bubbles: true }), { detail: 0 }));
  expect(rail.querySelector('[data-level="1"]')?.getAttribute('aria-pressed')).toBe('true');
});

async function mountProfileUi(reducedMotion = true) {
  const { parseHTML } = createRequire(import.meta.resolve('@forgeax/engine/ui'))('linkedom') as {
    parseHTML(html: string): Window & typeof globalThis;
  };
  const view = parseHTML('<html><body><div id="app-shell"><canvas id="app"></canvas></div></body></html>');
  const doc = view.document;
  const startedAt = performance.now();
  const animateCalls: Array<{ el: HTMLElement; frames: Keyframe[]; timing: KeyframeAnimationOptions }> = [];
  if (!reducedMotion) {
    view.HTMLElement.prototype.animate = function (frames: Keyframe[], timing: KeyframeAnimationOptions) {
      animateCalls.push({ el: this, frames, timing });
      return { finished: Promise.resolve(), cancel() {} } as unknown as Animation;
    };
  }
  Object.defineProperty(doc, 'defaultView', { value: Object.assign(new EventTarget(), {
    location: { search: '' }, performance: { now: () => (performance.now() - startedAt) * 6 },
    matchMedia: () => ({ matches: reducedMotion }),
    getComputedStyle: (node: HTMLElement) => node.style,
    requestAnimationFrame: (fn: FrameRequestCallback) => setTimeout(() => fn((performance.now() - startedAt) * 6), 1),
    cancelAnimationFrame: clearTimeout,
  }) });
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('HTMLButtonElement', view.HTMLButtonElement);
  vi.stubGlobal('CSS', { escape: (value: string) => value });
  Object.defineProperty(doc.body, 'getBoundingClientRect', { value: () => STAGE });

  const session = createSession(11);
  session.company.profile.merit = 15_000;
  let startSequence = 0;
  const send = () => port.dispatchEvent(new MessageEvent('message', { data: {
    ...publicSession(session), channel: 'salvage/state', saveLoaded: true, save: toSave(session, true),
    newGameSequence: 0, startSequence, sceneMode: startSequence ? 'lobby' : 'none',
    sceneCamera: 'ready', sceneReady: startSequence > 0, lobbyStationIndex: 0, lobbyStationSeq: 1,
  } }));
  const audioPlays: string[] = [];
  class ProfilePort extends EventTarget {
    start() {}
    postMessage(message: Record<string, unknown>) {
      if (message.action === 'audio-play') {
        audioPlays.push(String(message.id));
        return;
      }
      queueMicrotask(() => {
        if (message.action === 'start') startSequence++;
        else applyProfileCommand(session, message);
        send();
        if (message.action === 'start') queueMicrotask(() => {
          for (let frameId = 1; frameId <= MOTION.renderFrameCount; frameId++) doc.defaultView!.dispatchEvent(new CustomEvent('forgeax:frame-completed', { detail: {
            frameId, presentation: 'ready', barrelDistortion: { camera: {} },
          } }));
        });
      });
    }
  }
  const port = new ProfilePort();
  const instance = await createGuideUi({ guid: 'profile-test', html: await source('salvage.ui.html'), css: '' }, {
    uiRoot: doc.body,
    controlMode: { read: () => 'pointer', subscribe: () => () => {} },
    port: port as unknown as MessagePort,
  }, { get: async () => toSave(session, true), set: async () => {} });
  disposeProfileUi = () => instance.dispose();
  const shadow = instance.host.shadowRoot!;
  const query = (selector: string) => shadow.querySelector<HTMLElement>(selector);
  const click = (action: string, suffix = '') => {
    const button = query(`[data-ui-action="${action}"]${suffix}`);
    expect(button, action + suffix).not.toBeNull();
    button!.click();
  };
  const key = (code: string) => {
    doc.dispatchEvent(Object.assign(new view.Event('keydown', { cancelable: true }), { code }));
  };
  const openDialog = (label: string) => vi.waitFor(() => {
    const dialog = query(`.modal-stack-entry[data-modal-phase="open"] [role="dialog"][aria-label="${label}"]`);
    expect(dialog, label).not.toBeNull();
    return dialog!;
  }, { interval: 5 });
  const loading = query('[data-slot="loading-screen"]')!;
  await vi.waitFor(() => expect(loading.hidden).toBe(true), { interval: 5 });
  click('menu-enter');
  await vi.waitFor(() => expect(query('[data-slot="hub"]')?.hidden).toBe(false), { interval: 5 });
  await vi.waitFor(() => expect(loading.hidden).toBe(true), { interval: 5 });
  return { session, query, click, key, openDialog, send, animateCalls, audioPlays, Event: view.Event, canvas: doc.querySelector<HTMLElement>('canvas#app')! };
}

it('animates hub badge hover/press, profile stagger, cover dropdown, avatar switch, and reward claim feedback cleanly', async () => {
  const view = await mountProfileUi(false);

  // Hub badge .hub-profile-open drives .hub-profile--badge layered hover & press travel.
  const badge = view.query('.hub-profile--badge')!;
  const badgeOpen = view.query('.hub-profile-open')!;
  view.animateCalls.length = 0;
  badgeOpen.dispatchEvent(new view.Event('pointerover', { bubbles: true }));
  expect(view.animateCalls.some(c => c.el === badge.querySelector('.pop-face') && c.frames.at(-1)?.left === `-${MOTION.hoverTravel}px`)).toBe(true);
  expect(view.animateCalls.some(c => c.el === badge.querySelector('.pop-shadow') && c.frames.at(-1)?.marginLeft === `${OFFSETS.m + MOTION.hoverTravel}px`)).toBe(true);
  badgeOpen.dispatchEvent(Object.assign(new view.Event('pointerdown', { bubbles: true }), { button: 0 }));
  expect(badge.classList.contains('is-pop-pressed')).toBe(true);
  badgeOpen.dispatchEvent(new view.Event('pointerout', { bubbles: true }));

  // Open diver-profile -> Beat 2 internal stagger + merit fill, no transform on text containers.
  view.animateCalls.length = 0;
  view.click('open-profile');
  const profile = await view.openDialog('潜水员档案');
  expect(view.animateCalls.some(c => c.el.classList.contains('profile-id-card') && c.frames[0]?.marginLeft === `${MOTION.profileEnterStagger.cardOffsetX}px`)).toBe(true);
  expect(view.animateCalls.some(c => c.el.classList.contains('profile-summary') && c.frames[0]?.marginTop === `${MOTION.profileEnterStagger.summaryOffsetY}px`)).toBe(true);
  expect(view.animateCalls.some(c => c.el.classList.contains('profile-stat-metric'))).toBe(true);
  expect(view.animateCalls.some(c => c.el.classList.contains('profile-merit-fill') && c.frames[0]?.width === '0%')).toBe(true);
  for (const call of view.animateCalls) {
    if (call.el.classList.contains('profile-id-card') || call.el.classList.contains('profile-summary') || call.el.classList.contains('profile-stats') || call.el.classList.contains('profile-stat-metric')) {
      expect(call.frames.every(f => f.transform === undefined)).toBe(true);
    }
  }

  // Cover dropdown menu opens with integer margin-top + delayed cyan shadow, and closes cleanly on rapid toggle / Escape.
  const more = profile.querySelector<HTMLElement>('.profile-cover-more')!;
  const dropdown = profile.querySelector<HTMLElement>('.profile-cover-menu')!;
  await vi.waitFor(() => expect(profile.closest<HTMLElement>('.modal-stack-entry')?.dataset.modalReveal).toBe('settled'), { interval: 5 });
  view.animateCalls.length = 0;
  more.click();
  expect(dropdown.hidden).toBe(false);
  expect(more.getAttribute('aria-expanded')).toBe('true');
  expect(view.animateCalls.some(c => c.el === dropdown && c.frames[0]?.marginTop === `-${MOTION.profileCoverMenuOffset}px` && c.frames.every(f => f.transform === undefined))).toBe(true);
  expect(view.animateCalls.some(c => c.el === dropdown.querySelector(':scope > .pop-shadow') && c.timing.delay === MOTION.profileCoverMenuShadowDelay)).toBe(true);
  more.click();
  expect(more.getAttribute('aria-expanded')).toBe('false');
  await vi.waitFor(() => expect(dropdown.hidden).toBe(true), { interval: 5 });

  // Avatar editor switches highlight border/shadow/preview pop, and saving updates profile without re-entering modal.
  more.click();
  dropdown.querySelector<HTMLElement>('[data-field="avatarId"]')!.click();
  const avatarEditor = await view.openDialog('更换头像');
  view.animateCalls.length = 0;
  avatarEditor.querySelector<HTMLElement>('[data-avatar-id="2"]')!.click();
  expect(avatarEditor.querySelector('[data-avatar-id="2"]')?.getAttribute('aria-pressed')).toBe('true');
  expect(view.animateCalls.some(c => c.el.classList.contains('profile-avatar-art') && c.frames[0]?.transform === 'scale(0.86)')).toBe(true);
  view.animateCalls.length = 0;
  view.click('profile-save');
  await vi.waitFor(() => expect(avatarEditor.isConnected).toBe(false), { interval: 5 });
  expect(profile.querySelector<HTMLElement>('.profile-id-avatar')?.dataset.currentAvatarId).toBe('2');
  expect(view.animateCalls.some(c => c.el === profile)).toBe(false);

  // Switch to level rewards, claim Lv.2, verify bounce + pure graphic icon pop + cash hop + dot fade-out.
  view.click('profile-rewards');
  const rewards = await view.openDialog('等级与奖励');
  view.click('profile-reward-select', '[data-level="2"]');
  view.animateCalls.length = 0;
  view.click('profile-claim', '[data-level="2"]');
  await vi.waitFor(() => expect(view.session.company.profile.claimedLevels).toContain(2), { interval: 5 });
  expect(view.animateCalls.some(c => c.el === rewards.querySelector('.profile-reward-card[data-level="2"]') && c.frames.every(f => f.transform === undefined))).toBe(true);
  expect(view.animateCalls.some(c => c.el.classList.contains('profile-reward-art-image'))).toBe(true);
  expect(view.animateCalls.some(c => c.el.hasAttribute('data-company-money') && c.frames.every(f => f.transform === undefined))).toBe(true);
  await vi.waitFor(() => expect(view.query('.hub-profile--badge .hub-profile-reward-dot')?.hidden).toBe(true), { interval: 5 });
});
