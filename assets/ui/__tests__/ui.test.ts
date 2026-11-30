import { readdir, readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { COMBAT, CONTRACT_ORDER, ITEMS, UPGRADES } from '../../../src/data/config.ts';
import { STATIONS } from '../../../src/data/hub.ts';
import { money, short, ZH } from '../../../src/data/zh.ts';
import { abortDive, acceptContract, createSession, launch } from '../../../src/logic/session.ts';
import { TUTORIAL_STEPS, acknowledgeWelcome, createTutorial, stepTutorial, tutorialStep } from '../../../src/logic/tutorial.ts';
import { addItem } from '../../../src/logic/inventory.ts';
import { plain } from '../../../src/logic/loot.ts';
import { popConfirmModal, popUnfinishedModal, type UiFactoryContext } from '../components.ts';
import { ALL_REGISTERED_RESOURCES, BG_PLATES, ITEM_ICONS, TOOL_ICONS } from '../registry.ts';
import { SLOT_NAMES } from '../slots.ts';
import { UI_CSS_VARIABLES, computeStageScale } from '../tokens.ts';

it('keeps the equipment checkbox and full durability treatment on shared layout tokens', async () => {
  const css = await source('salvage.ui.css');
  expect(UI_CSS_VARIABLES['--fx-eq-checkbox-size']).toBe('26px');
  expect(UI_CSS_VARIABLES['--fx-eq-meter-inset']).toBe('2px');
  expect(UI_CSS_VARIABLES['--fx-eq-detail-meter-inset']).toBe('2px');
  expect(UI_CSS_VARIABLES['--fx-eq-meter-gap']).toBe('2px');
  expect(UI_CSS_VARIABLES['--fx-eq-detail-meter-gap']).toBe('3px');
  expect(css).toMatch(/\.equipment-durability-track\s*\{[^}]*padding:\s*var\(--equipment-meter-gap\)/);
  expect(css).toMatch(/\.equipment-durability-fill\[data-full="true"\]\s*\{\s*clip-path: polygon/);
  expect(css).toMatch(/\.equipment-durability-fill\[data-full="false"\]\s*\{\s*clip-path: polygon/);
  expect(css).not.toMatch(/\.equipment-(?:filter(?:-modal|-group|-options)?|toggle-track|toggle-thumb)\b/);
});

const source = (name: string) => readFile(new URL(`../../${name}`, import.meta.url), 'utf8');

it('formats salvage values as readable Chinese currency amounts', () => {
  expect(money(600000)).toBe('600,000');
  expect(short(2400)).toBe('2,400');
  expect(short(36000)).toBe('3.6 万');
});

it('has copy for every item, contract, station, upgrade, tool and tutorial step', () => {
  // GDD §6.3 第一版物品表共 14 种，每种都要有中文名。
  expect(Object.keys(ZH.names).sort()).toEqual(Object.keys(ITEMS).sort());
  expect(Object.keys(ZH.briefs).sort()).toEqual([...CONTRACT_ORDER].sort());
  expect(Object.keys(ZH.stations).sort()).toEqual(STATIONS.map(s => s.id).sort());
  expect(Object.keys(ZH.upgrades).sort()).toEqual(Object.keys(UPGRADES).sort());
  expect(Object.keys(ZH.tools).sort()).toEqual([...COMBAT.tools].sort());
  expect(Object.keys(ZH.coach).sort()).toEqual([...TUTORIAL_STEPS].sort());
  for (const step of TUTORIAL_STEPS) {
    if (step === 'welcome') continue;
    expect(ZH.coach[step].title, step).not.toBe('');
    expect(ZH.coach[step].body, step).not.toBe('');
  }
});

it('keeps the slot list and the authored HTML in step, with no duplicates on either side', async () => {
  const html = await source('salvage.ui.html');
  const authored = [...html.matchAll(/data-slot="([^"]+)"/g)].map(m => m[1]);
  expect(new Set(authored).size, 'duplicate data-slot in HTML').toBe(authored.length);
  expect(new Set(SLOT_NAMES).size, 'duplicate name in SLOT_NAMES').toBe(SLOT_NAMES.length);
  expect([...authored].sort()).toEqual([...SLOT_NAMES].sort());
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
  const diskAssets = [
    ...iconsDir.filter(f => f.endsWith('.svg')).map(f => `ui/icons/${f}`),
    ...bgDir.filter(f => f.endsWith('.png')).map(f => `ui/bg/${f}`),
  ].sort();
  expect(iconsDir.filter(f => f.endsWith('.svg'))).toHaveLength(63);
  expect(bgDir.filter(f => f.endsWith('.png'))).toHaveLength(8);
  expect([...ALL_REGISTERED_RESOURCES].sort()).toEqual(diskAssets);

  const meta = JSON.parse(await source('salvage.ui.html.meta.json'));
  expect([...(meta.importSettings?.resources ?? [])].sort()).toEqual(diskAssets);
  for (const plate of Object.values(BG_PLATES)) {
    expect(diskAssets).toContain(plate.src);
  }
});

it('keeps tokens.ts CSS variables synchronized with salvage.ui.css and computes 1920x1080 stage scale', async () => {
  const css = await source('salvage.ui.css');
  for (const [varName, value] of Object.entries(UI_CSS_VARIABLES)) {
    expect(css, varName).toContain(`${varName}: ${value};`);
  }
  expect(computeStageScale(1920, 1080)).toBe(1);
  expect(computeStageScale(1280, 720)).toBeCloseTo(1280 / 1920, 6);
});

it('keeps page shadows in the shared token factory and renders M-tier confirmations without a close X', async () => {
  for (const page of ['start-pages.ts', 'hub-pages.ts', 'contract-pages.ts', 'equipment-pages.ts']) {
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

it('supports direct dive abort rescue and skips hub walking tutorial steps when hub walking is disabled', () => {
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

  const t = createTutorial();
  acknowledgeWelcome(t);
  stepTutorial(t, {
    screen: 'base', panel: null, contract: false, turned: 0, moved: 0,
    depth: 0, sprinting: false, opened: false, carrying: false, bagOpen: false, toolUsed: false,
    hubWalkDisabled: true,
  });
  expect(tutorialStep(t)).toBe('accept');
});
