import { readFile } from 'node:fs/promises';
import { expect, it } from 'vitest';
import { COMBAT, CONTRACT_ORDER, ITEMS, UPGRADES } from '../../../src/data/config.ts';
import { STATIONS } from '../../../src/data/hub.ts';
import { money, short, ZH } from '../../../src/data/zh.ts';
import { TUTORIAL_STEPS } from '../../../src/logic/tutorial.ts';
import { SLOT_NAMES } from '../slots.ts';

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
it('authors the HUD within the engine UI profile: no inline styles, no handlers, no unsupported CSS', async () => {
  const html = await source('salvage.ui.html');
  expect(html).not.toMatch(/\sstyle=/);
  expect(html).not.toMatch(/\son[a-z]+=/);
  const css = await source('salvage.ui.css');
  expect(css).not.toMatch(/backdrop-filter\s*:/);
  expect(css).not.toMatch(/position\s*:\s*sticky/);
  // 面板上不堆按键说明：按键只由控制器在准星下方和新手引导里生成。
  expect(html).not.toMatch(/WASD|Shift|Space|Esc/);
});
