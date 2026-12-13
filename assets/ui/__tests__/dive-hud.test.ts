import { publicDive } from '../../../src/logic/projection.ts';
import { createDive, stepDive, type DiveInput } from '../../../src/logic/dive.ts';
import { SUB_DIVE } from '../../../src/data/room-modules.ts';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { afterEach, expect, it, vi } from 'vitest';
import { RULES, TUNING } from '../../../src/data/config.ts';
import { ORDINARY_BERTHS, SHIP } from '../../../src/data/ship.ts';
import { publicChart, reveal, ROOMS } from '../../../src/logic/minimap.ts';
import { publicSession } from '../../../src/logic/projection.ts';
import { createSession } from '../../../src/logic/session.ts';
import { equipmentLimits, upgradeEquipment } from '../../../src/logic/equipment-bay.ts';
import { toSave } from '../../../src/logic/save.ts';
import { createDiveHud } from '../dive-hud.ts';
import { renderItemDetailModal, renderToolDetailModal } from '../dive-inventory.ts';
import { diveExitCue } from '../dive-minimap.ts';
import { createGuideView, type State } from '../guide-view.ts';
import { DIVE_HUD, DIVE_MAP, DIVE_MAP_VIEW, DIVE_PICKUP_QUALITY, STAGE } from '../tokens.ts';

afterEach(() => vi.unstubAllGlobals());

async function mount() {
  const { parseHTML } = createRequire(import.meta.resolve('@forgeax/engine/ui'))('linkedom');
  const { document } = parseHTML('<html><body></body></html>');
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  const host = document.createElement('div');
  document.body.append(host);
  const shadow = host.attachShadow({ mode: 'open' }) as ShadowRoot;
  shadow.innerHTML = await readFile(new URL('../../salvage.ui.html', import.meta.url), 'utf8');
  const view = createGuideView({ host, resourceUrl: (src: string) => ({ ok: true, value: src }) } as never, host, () => false);
  const swaps: Array<[number, number]> = [];
  const safetyConfirmCalls: number[] = [];
  const hud = createDiveHud({
    ...view,
    onSwapLoadout: (from, to) => swaps.push([from, to]),
    onOpenSafetyConfirm: index => safetyConfirmCalls.push(index),
  });
  const session = createSession(1);
  const state: State = {
    ...publicSession(session), screen: 'dive', pointerLocked: true, channel: 'salvage/state',
    position: [...SUB_DIVE.extraction], yaw: 0, pitch: 0, chart: publicChart(new Set(), SUB_DIVE.extraction),
    bagOpen: false, alert: null, saveLoaded: true, startSequence: 1, newGameSequence: 0,
    save: toSave(session, true), gallery: null, roomLab: false, roomLabSeed: 0,
    sceneMode: 'dive', sceneReady: true, sceneFailed: false,
  };
  const query = (selector: string) => shadow.querySelector<HTMLElement>(selector);
  return { state, query, render: () => hud.renderHud(state, false), shadow, hud, view, swaps, safetyConfirmCalls, document };
}

it('updates the stable clock and switches its pulse and amount at the low-oxygen boundary', async () => {
  const { state, query, render } = await mount();
  Object.assign(state, { oxygen: 582, value: 42800 });
  render();
  const clock = query('.pop-timer-clock');
  expect(clock?.textContent).toBe('09:42');
  expect(query('.pop-dive-cash')?.textContent).toBe('42,800');
  expect(decodeURIComponent(query('.pop-dive-cash .credit-star')!.getAttribute('src')!)).toContain('stroke="#FFFFFF"');
  expect(query('.pop-timer')?.dataset.lowOxygen).toBe('false');
  state.oxygen = RULES.warningSeconds + 0.01;
  render();
  expect(query('.pop-timer')?.dataset.lowOxygen).toBe('false');
  state.oxygen = RULES.warningSeconds;
  render();
  expect(query('.pop-timer-clock')).toBe(clock);
  expect(clock?.textContent).toBe('01:40');
  expect(query('.pop-timer')?.matches('[data-low-oxygen="true"].is-low')).toBe(true);
});

it('binds durability, inventory pressure, the three hotkeys and four visible tool slots', async () => {
  const { state, query, render, shadow } = await mount();
  Object.assign(state, { durability: 51, maxDurability: 100, kg: 9, capacityKg: 8, tool: 'harpoon', spears: 0,
    nightVision: true, nightVisionActive: true, nightVisionRatio: 1, potential: { equippedActive: 'surge', swimmerLevel: 1 },
    surge: { charges: 2, progress: 0.5 } });
  render();
  expect(query('.pop-progress--health')?.dataset.fillTone).toBe('white');
  expect(query('.dive-low-durability')?.hidden).toBe(true);
  state.durability = 50;
  render();
  expect(query('.pop-progress--health')?.dataset.fillTone).toBe('magenta');
  expect(query('.dive-low-durability')?.textContent).toBe('! 低耐久');
  expect(query('.dive-status')?.textContent).toBe('超重无子弹');
  expect(shadow.querySelectorAll('.dive-tools .pop-slot')).toHaveLength(4);
  expect(Array.from(shadow.querySelectorAll('.dive-wing kbd'), node => node.textContent)).toEqual(['E', 'N', 'I']);
  expect(query('.dive-wing--light .pop-slot')?.dataset.nightVision).toBe('true');
  expect(query('.dive-wing--light .pop-slot-count')).toBeNull();
  const lightIcon = query('.dive-wing--light img.pop-slot-icon') as HTMLImageElement | null;
  expect(lightIcon?.getAttribute('src')).toBe('ui/icons/dive-night-vision.svg');
  expect(query('.dive-wing--light .pop-slot-icon--tinted')).toBeNull();
  expect(query('.dive-wing--potential .pop-slot')?.dataset.hudFace).toBe('ready');
  expect(query('.dive-wing--bag .pop-slot-count')).toBeNull();
  expect(query('.dive-wing--bag .pop-slot')?.dataset.uiAction).toBe('toggle-bag');
  expect(query('[data-slot="dive-esc"]')).toBeNull();
});

it('renders a 3-layer round-cap stamina arc and hides the fill dot at zero stamina', async () => {
  const { state, query, render, shadow } = await mount();
  const paths = [...shadow.querySelectorAll('.dive-stamina svg path')];
  expect(paths).toHaveLength(3);
  expect(paths.map(p => p.getAttribute('stroke-linecap'))).toEqual(['round', 'round', 'round']);
  expect(paths.map(p => p.getAttribute('stroke-width'))).toEqual(['10', '6', '5']);
  state.stamina = state.staminaMax * 0.5;
  render();
  expect(paths[2].getAttribute('visibility')).toBe('visible');
  expect(paths[1].getAttribute('stroke')).toBe('#475569');
  state.stamina = 0;
  state.exhausted = true;
  render();
  expect(query('.dive-stamina')?.hidden).toBe(false);
  expect(paths[1].getAttribute('stroke')).toBe('#FF467B');
  expect(paths[2].getAttribute('visibility')).toBe('hidden');
});

it('shows directional stamina changes and only shows the extraction arrow off screen outside the wreck', async () => {
  const { state, query, render } = await mount();
  state.position = [SUB_DIVE.extraction[0], SUB_DIVE.extraction[1], SUB_DIVE.extraction[2] + 10];
  state.stamina = state.staminaMax;
  render();
  expect(query('.dive-stamina')?.hidden).toBe(true);
  expect(query('.dive-exit-arrow')?.hidden).toBe(true);
  state.yaw = Math.PI;
  state.stamina -= 5;
  render();
  expect(query('.dive-stamina')?.dataset.flow).toBe('draining');
  expect(query('.dive-exit-arrow')?.hidden).toBe(false);
  state.stamina += 1;
  const room = ROOMS.find(r => r.deck === 'L0')!;
  state.position = [(SHIP.bridge.x0 + SHIP.bridge.x1) / 2, SHIP.deck + 1, 0];
  state.chart = { ...publicChart(new Set(['L0:24:0']), [24, -27, 0]), room: room.id };
  render();
  expect(query('.dive-stamina')?.dataset.flow).toBe('recovering');
  expect(query('.dive-exit-arrow')?.hidden).toBe(true);
  expect(query('.dive-map-regions canvas')?.dataset.mapDeck).toBe('L0');
  expect(query('.dive-map-player')?.style.left).toBe(`${DIVE_HUD.mapSize / 2}px`);
  expect(query('.dive-map-player')).toBeTruthy();
  expect(query('.dive-map-legend')?.textContent).toBe('L0M');
  state.position = [state.position[0], -21, 12];
  state.pitch = -Math.PI / 3;
  render();
  expect(query('.dive-exit-arrow')?.hidden).toBe(false);
});

it('hides the extraction arrow in the B2 stairs and engine room until the player is outside', async () => {
  const { state, query, render } = await mount();
  state.yaw = Math.PI;
  state.pitch = 0;
  const arrow = query('.dive-exit-arrow')!;

  state.position = [24, -34, 0]; // V4 stairs
  render();
  expect(arrow.hidden).toBe(true);

  state.position = [36, -34, 0]; // RM-L03
  render();
  expect(arrow.hidden).toBe(true);

  state.position = [44, -34, 0]; // RM-L03 stern boundary
  render();
  expect(arrow.hidden).toBe(true);

  state.position = [45, -34, 0];
  render();
  expect(arrow.hidden).toBe(false);
});

it('keeps the upward extraction arrow from covering the oxygen clock', async () => {
  const { state, query, render } = await mount();
  state.position = [SUB_DIVE.extraction[0], SUB_DIVE.extraction[1] - 3, SUB_DIVE.extraction[2] + 2];
  render();
  const arrow = query('.dive-exit-arrow')!;
  expect(arrow.hidden).toBe(false);
  const centerX = Number.parseFloat(arrow.style.left);
  expect(centerX + 26 <= 840 || centerX - 26 >= 1080).toBe(true);
  expect(Number.parseFloat(arrow.style.top)).toBeLessThan(84);
  const rotation = arrow.style.transform.match(/rotate\(([^)]+)rad\)/)?.[1];
  expect(Number(rotation)).toBeCloseTo(0);
});

it('unlocks deck tabs on the first visit and shows real containers at the fog edge without targeting them', async () => {
  const { state, query, render, shadow } = await mount();
  const berth = ORDINARY_BERTHS.find(b => b.id === 'middle-2')!;
  state.containers = [{ ...berth, pos: [...berth.pos], opening: { done: false } }] as State['containers'];
  state.position = [24, -27, 0];
  const explored = new Set<string>();
  const revealAt = (pos: Parameters<typeof reveal>[1]) => {
    reveal(explored, pos);
    state.chart = publicChart(explored, [24, -27, 0]);
  };
  state.chart = publicChart(explored, [24, -27, 0]);
  Object.assign(state, { mapOpen: true, pointerLocked: false });
  const map = '[data-slot="dive-map"]';
  const tabs = () => [...shadow.querySelectorAll<HTMLElement>(`${map} button[data-deck]:not([hidden])`)].map(el => el.dataset.deck);
  render();
  expect(query(map)?.hidden).toBe(false);
  expect(query('[data-slot="prompt"]')?.hidden).toBe(true);
  expect(tabs()).toEqual([]);
  revealAt([24, -27, 0]);
  render();
  expect(tabs()).toEqual(['L0']);
  revealAt([24, -31, 0]);
  render();
  expect(tabs()).toEqual(['L0', 'B1']);
  query(`${map} [data-deck="B1"]`)!.click();
  expect(query(`${map} .dive-deck-art`)?.dataset.mapDeck).toBe('B1');
  expect(query(`${map} .dive-map-chest`)).toBeNull();
  revealAt([14, -30, 1.5]);
  render();
  expect(query(`${map} .dive-map-chest`)?.getAttribute('alt')).toBe('未开宝箱');
  state.containers[0].opening.done = true;
  render();
  expect(query(`${map} .dive-map-chest`)?.getAttribute('alt')).toBe('已开宝箱');
  expect(query(`${map} .dive-map-player`)?.hidden).toBe(true);
  query(`${map} .dive-map-actions button:last-child`)!.click();
  expect(query(`${map} [data-deck="L0"]`)?.getAttribute('aria-pressed')).toBe('true');
  expect(query(`${map} .dive-map-player`)?.hidden).toBe(false);

  state.mapMonsters = [{ id: 'near', pos: [24, -27, 2] }];
  render();
  const monster = query(`${map} .dive-map-monster`);
  expect(monster).not.toBeNull();
  const previousTop = monster?.style.top;
  state.mapMonsters = [{ id: 'near', pos: [24, -27, 3] }];
  render();
  expect(query(`${map} .dive-map-monster`)).toBe(monster);
  expect(monster?.style.top).not.toBe(previousTop);

  state.mapMonsters = [];
  state.chart = publicChart(new Set(), [24, -27, 0]);
  render();
  expect(tabs()).toEqual([]);
  expect(query(`${map} .dive-map-viewport`)?.hasAttribute('data-locked')).toBe(true);
  expect(query(`${map} .dive-map-monster`)).toBeNull();
});

it('limits drag to the map plus edge padding and clamps again when zooming out', async () => {
  const { state, query, render, document } = await mount();
  state.position = [24, -27, 0];
  state.chart = publicChart(new Set(['L0:24:0']), [24, -27, 0]);
  state.mapOpen = true;
  render();
  const viewport = query('.dive-map-viewport')!;
  const svg = query('.dive-map-viewport .dive-deck-art')!;
  const { viewWidth: width, viewHeight: height } = DIVE_MAP;
  const { panMargin } = DIVE_MAP_VIEW;
  Object.defineProperties(viewport, {
    getBoundingClientRect: { value: () => ({ left: 0, top: 0, width, height }) },
    setPointerCapture: { value: () => {} },
  });
  const fire = (target: HTMLElement, type: string, props: object = {}) => {
    target.dispatchEvent(Object.assign(new document.defaultView!.Event(type, { cancelable: true }), props));
  };
  const move = (n: number) => fire(viewport, 'pointermove', { pointerId: 1, clientX: n, clientY: n });
  const position = () => svg.style.transform.match(/-?[\d.]+(?=px)/g)!.map(Number);

  fire(viewport, 'pointerdown', { button: 0, pointerId: 1, clientX: 0, clientY: 0 });
  move(10000);
  expect(position()[0]).toBeCloseTo(panMargin);
  expect(position()[1]).toBeCloseTo((height - parseFloat(svg.style.height)) / 2 + panMargin);

  const slider = query('.dive-map-slider') as HTMLInputElement;
  slider.value = '1';
  fire(slider, 'input');
  move(-10000);
  expect(position()[0] + parseFloat(svg.style.width)).toBeCloseTo(width - panMargin);
  expect(position()[1] + parseFloat(svg.style.height)).toBeCloseTo(height - panMargin);

  slider.value = '0';
  fire(slider, 'input');
  expect(position()[0]).toBeCloseTo(-panMargin);
  expect(position()[1]).toBeCloseTo((height - parseFloat(svg.style.height)) / 2 - panMargin);
});

it('shows only a centered player marker in each map when the level has no chart', async () => {
  const { state, query, render, document } = await mount();
  state.position = [24, -27, 0];
  const chart = publicChart(new Set(['L0:24:0']), [24, -27, 0]);
  state.chart = chart;
  state.mapOpen = true;
  render();
  state.chart = null;
  render();

  const viewport = query('.dive-map-viewport')!;
  const arrow = query('.dive-map-viewport .dive-map-player')!;
  const mini = query('.dive-map-regions .dive-map-player')!;
  expect(arrow.hidden).toBe(false);
  expect(arrow.style.left).toBe(`${DIVE_MAP.viewWidth / 2}px`);
  expect(arrow.style.top).toBe(`${DIVE_MAP.viewHeight / 2}px`);
  expect(mini.hidden).toBe(false);
  expect(mini.style.left).toBe(`${DIVE_HUD.mapSize / 2}px`);
  expect(mini.style.top).toBe(`${DIVE_HUD.mapSize / 2}px`);
  expect(query('.dive-map-regions canvas')?.dataset.mapDeck).toBeUndefined();
  expect(query('.dive-map-viewport canvas')?.dataset.mapDeck).toBeUndefined();
  expect(query('.dive-map-legend')?.hidden).toBe(true);
  expect(query('.dive-map-screen-legend')?.hidden).toBe(true);
  expect((query('.dive-map-slider') as HTMLInputElement).disabled).toBe(true);
  const fire = (type: string, props: object) =>
    viewport.dispatchEvent(Object.assign(new document.defaultView!.Event(type, { cancelable: true }), props));
  fire('pointerdown', { button: 0, pointerId: 1, clientX: 0, clientY: 0 });
  expect(viewport.hasAttribute('data-dragging')).toBe(false);
  expect(fire('wheel', { deltaY: -1 })).toBe(true);

  state.mapOpen = false;
  render();
  expect(query('[data-slot="dive-map"]')?.hidden).toBe(true);
  state.chart = chart;
  state.mapOpen = true;
  render();
  expect(viewport.hasAttribute('data-locked')).toBe(false);
  expect(query('.dive-map-viewport canvas')?.dataset.mapDeck).toBe('L0');
});

it('projects a depleting light and keeps the unlimited helmet meter full', () => {
  const session = createSession(42);
  session.dive.lightSeconds = equipmentLimits(session.company).lightSeconds / 2;
  expect(publicSession(session).lightRatio).toBe(.5);
  session.company.money = 100000;
  expect(upgradeEquipment(session.company, 'helmet')).toBe(true);
  expect(upgradeEquipment(session.company, 'helmet')).toBe(true);
  session.dive.lightSeconds = equipmentLimits(session.company).lightSeconds;
  expect(session.dive.lightSeconds).toBe(Infinity);
  expect(publicSession(session).lightRatio).toBe(1);
});

it('shows the opening bar and compact F hint, then selects just one pickup row and marks full bags', async () => {
  const { state, query, render, shadow } = await mount();
  const chest = { id: 'c', pos: [0, -28, 0], opening: { started: true, done: false, progress: .64 } } as State['containers'][number];
  Object.assign(state, { target: { type: 'container', id: chest.id }, containers: [chest] });
  render();
  expect(query('.reticle')?.hidden).toBe(false);
  expect(query('.dive-action')?.textContent).toBe('F打开');
  expect(query('.dive-open')?.hidden).toBe(false);
  expect(query('.dive-open .dive-meter-fill')?.style.width).toBe('64%');
  expect(query('.dive-charge')?.hidden).toBe(true);
  expect(query('.dive-tool-progress')?.hidden).toBe(true);
  const item = { id: 'watch', antique: false, price: 1500, kg: 0.2, pos: [...state.position] };
  state.bag = { items: Array.from({ length: RULES.slots }, () => ({ id: 'chip', antique: false, price: 800, kg: 0.5 })) };
  Object.assign(state, { target: { type: 'item', id: 'b' }, ground: [{ ...item, uid: 'a' }, { ...item, uid: 'b' }], full: true });
  chest.opening.done = true;
  render();
  expect(query('.dive-open')?.hidden).toBe(true);
  expect(shadow.querySelectorAll('.dive-pickup-row')).toHaveLength(2);
  expect(shadow.querySelectorAll('.dive-pickup-row kbd')).toHaveLength(1);
  expect(query('.dive-pickup-row[data-selected="true"]')?.textContent).toContain('自动替换F');
  expect(query('.dive-take-all')?.textContent).toBe('全部拾取G');
});

it('always highlights one pickup row with F even without crosshair aim and slides the 4-row window', async () => {
  const { state, query, render, shadow } = await mount();
  const base = state.position;
  state.target = null;
  state.selectedPickupUid = null;
  state.ground = Array.from({ length: 6 }, (_, i) => ({
    uid: `item-${i}`,
    id: 'watch' as const,
    antique: false,
    price: 500 + i * 100,
    kg: 1,
    pos: [base[0] + i * 0.2, base[1], base[2]],
  }));
  render();
  expect(query('.dive-pickup')?.hidden).toBe(false);
  expect(shadow.querySelectorAll('.dive-pickup-row')).toHaveLength(4);
  expect(shadow.querySelectorAll('.dive-pickup-row kbd')).toHaveLength(1);
  expect(query('.dive-pickup-row[data-selected="true"] .dive-pickup-meta')?.textContent).toContain('1,000');

  state.selectedPickupUid = 'item-4';
  render();
  const rows = [...shadow.querySelectorAll('.dive-pickup-row')];
  expect(rows).toHaveLength(4);
  expect(rows.map(r => r.querySelector('.dive-pickup-meta')?.textContent?.trim())).toEqual([
    '600  1 kg',
    '700  1 kg',
    '800  1 kg',
    '900  1 kg',
  ]);
  expect(rows[3].getAttribute('data-selected')).toBe('true');
  expect(rows[3].querySelector('kbd')?.textContent).toBe('F');
});

it('keeps the N keycap yellow-on-dark when night vision is active and aligns HUD margins to 24px', async () => {
  const { state, query, render } = await mount();
  state.nightVision = true;
  state.nightVisionActive = true;
  render();
  const nKeycap = query('.dive-wing--light .pop-keycap');
  expect(nKeycap?.classList.contains('pop-keycap--dark')).toBe(true);
  const hudCss = await readFile(new URL('../styles/08-dive.hud.css', import.meta.url), 'utf8');
  expect(hudCss).not.toMatch(/data-night-vision="true"\]\s*\+\s*\.pop-keycap/);
  expect(hudCss).not.toMatch(/data-night-vision="false"\][^}]*opacity:\s*0\.52/);

  expect(DIVE_HUD).toMatchObject({
    timerX: 840, timerY: 24, cashX: 860, cashY: 98,
    mapX: 24, mapY: 24, slotY: 956, potentialX: 24, lightX: 1738, bagX: 1824, toolX: 795,
    healthX: 740, healthY: 913, warningX: 620, warningY: 914, statusX: 780, statusY: 876,
    openingLabelY: 726, openingMeterY: 756, toolLabelY: 800, toolMeterY: 829,
    staminaX: 412, staminaY: 472, actionX: 666, actionY: 524, pickupX: 1272, pickupY: 353,
    exitInsetX: 50, exitInsetY: 50,
  });
  expect(DIVE_HUD.slotY + DIVE_HUD.slotSize).toBe(1028);
  expect(DIVE_HUD.bagX + DIVE_HUD.slotSize).toBe(STAGE.width - 24);
  const rightCue = diveExitCue({ position: [SUB_DIVE.extraction[0] - 20, SUB_DIVE.extraction[1], SUB_DIVE.extraction[2]], yaw: 0, pitch: 0 })!;
  expect(rightCue.x + DIVE_HUD.exitSize / 2).toBeCloseTo(STAGE.width - 24);
  const leftCue = diveExitCue({ position: [SUB_DIVE.extraction[0] - 20, SUB_DIVE.extraction[1], SUB_DIVE.extraction[2]], yaw: Math.PI, pitch: 0 })!;
  expect(leftCue.x - DIVE_HUD.exitSize / 2).toBeCloseTo(24);
});

it('shows magazine / combined reserve on the belt and individual gun and pack totals in I', async () => {
  const { state, render, shadow } = await mount();
  const d = createDive(1,{contract:'C', loadout:['product:shotgun','fixed:harpoon','product:shellPack',null,null,null,null,null]});
  state.bagOpen = true;
  const counts = (selector: string) => Array.from(shadow.querySelectorAll(selector), n=>n.textContent);
  const check = (belt: string, gun: string, pack: string) => {
    Object.assign(state, publicDive(d));
    render();
    expect(counts('.dive-tools .pop-slot-count')).toEqual([belt,'4/12']);
    expect(counts('.dive-inv-slot--permanent .pop-slot-count')).toEqual([gun,'16']);
    expect(counts('.dive-inv-slot--reserve .pop-slot-count')).toEqual([pack]);
  };
  const tick = (dt:number,input:DiveInput) => stepDive(d,dt,[0,-9,38],null,false,false,input);
  check('2/18','8','12');
  tick(1.2,{attack:true}); tick(1.2,{attack:true});
  check('0/18','6','12');
  tick(.01,{reload:true}); tick(1.5,{});
  check('2/16','8','10');
});

it('renders the three-section underwater I inventory, quality borders, loadout swap, and safety box states', async () => {
  const { state, query, render, shadow, hud, swaps } = await mount();
  state.bagOpen = true;
  state.bag = {
    items: [
      { id: 'ruby', antique: false, price: 600000, kg: 0.1 },
      { id: 'amber', antique: true, price: 37500, kg: 0.8 },
    ],
  };
  state.loadout = [
    { id: 'crowbar', name: '撬棍', category: 'weapon', icon: 'crowbar', key: 'fixed:crowbar' },
    { id: 'harpoon', name: '鱼叉枪', category: 'weapon', icon: 'harpoon', key: 'fixed:harpoon' },
    { id: 'repair', name: '便携修复器', category: 'item', icon: 'repair', key: 'product:repair' },
    null,
    { id: 'shockMine', name: '震荡水雷×4', category: 'item', icon: 'shockMine', key: 'product:shockMine' },
    null, null, null,
  ];
  state.safetyBox = null;
  render();

  expect(DIVE_HUD).toMatchObject({
    invX: 1492, invY: 164, invWidth: 376, invHeight: 740,
    detailWidth: 496, detailHeight: 336,
    reticleX: 942, reticleY: 538, reticleWidth: 36, reticleHeight: 4, reticleLeg: 14,
    chargeX: 939, chargeY: 554, chargeWidth: 42, chargeHeight: 6,
    promptY: 594, promptWidth: 200, promptHeight: 48,
  });
  expect(query('.dive-inventory-panel .pop-panel-title')?.textContent).toBe('背包');
  expect(query('.dive-inventory-panel .pop-panel-subtitle')).toBeNull();
  expect(query('.dive-inventory-panel .pop-close-btn--dark')).toBeTruthy();

  const lootSlots = [...shadow.querySelectorAll<HTMLElement>('.dive-inv-grid--loot .dive-inv-slot')];
  expect(lootSlots).toHaveLength(8);
  expect(lootSlots[0].style.borderColor).toBe('');
  expect(lootSlots[1].style.borderColor).toBe('');
  expect(lootSlots[0].textContent).toBe('');
  expect(lootSlots[0].dataset.uiAction).toBe('open-item-detail');

  expect(shadow.querySelectorAll('.dive-inv-grid--reserve .dive-inv-slot')).toHaveLength(4);
  expect(query('.dive-inv-permanent-label')?.textContent).toBe('常驻物品');
  const permSlots = [...shadow.querySelectorAll<HTMLElement>('.dive-inv-grid--permanent .dive-inv-slot')];
  expect(permSlots).toHaveLength(4);
  expect(permSlots.map(n => n.querySelector('.pop-slot-key')?.textContent)).toEqual(['1', '2', '3', '4']);
  expect(permSlots[1].querySelector('.pop-slot-bar')).toBeTruthy();
  expect(permSlots[1].querySelector('.pop-slot-count')?.textContent).toBe('16');

  // Filled reserve and permanent tool slots open detail modal on click (swap is drag-only).
  const reserve0 = shadow.querySelector<HTMLElement>('.dive-inv-grid--reserve .dive-inv-slot[data-loadout-index="4"]')!;
  expect(reserve0.dataset.uiAction).toBe('open-tool-detail');
  expect(permSlots[0].dataset.uiAction).toBe('open-tool-detail');
  expect(permSlots[3].dataset.uiAction).toBeUndefined();
  expect(hud.handleInventoryAction('open-tool-detail', reserve0)).toBe(false);
  expect(swaps).toEqual([]);

  // Safety box locked -> disabled button with Lv.5 hint.
  expect(query('.dive-inv-safe-hint')?.textContent).toBe('Lv.5 背包解锁');
  expect((query('.dive-inv-safe-btn') as HTMLButtonElement).disabled).toBe(true);

  // Safety box unlocked & empty -> no yellow diamond, disabled 保存 button.
  state.safetyBox = { item: null };
  render();
  expect(query('.dive-inv-safe-deposit')).toBeNull();
  expect(query('.dive-inv-safe-hint')?.textContent).toBe('将藏品拖拽到此处');
  const safeBtn = query('.dive-inv-safe-btn') as HTMLButtonElement;
  expect(safeBtn.disabled).toBe(true);
  expect(safeBtn.textContent).toBe('保存');
  expect(safeBtn.dataset.uiAction).toBeUndefined();

  // Safety box filled -> shows item name & 取出 button.
  state.safetyBox = { item: { id: 'amber', antique: true, price: 37500, kg: 0.8 } };
  render();
  expect(query('.dive-inv-safe-hint')?.textContent).toBe('[古董] 虫珀原石标本');
  expect(query('.dive-inv-safe-btn')?.textContent).toBe('取出');
  expect(query('.dive-inv-safe-btn')?.dataset.uiAction).toBe('safety-remove');
});

it('supports pointer drag-and-drop for weapons/tools and loot slots and styles the harpoon bar white & centered', async () => {
  const { state, query, render, shadow, hud, swaps, safetyConfirmCalls, document } = await mount();
  const view = document.defaultView!;
  state.bagOpen = true;
  state.bag = {
    items: [
      { id: 'ruby', antique: false, price: 600000, kg: 0.1 },
      { id: 'amber', antique: true, price: 37500, kg: 0.8 },
    ],
  };
  state.loadout = [
    { id: 'crowbar', name: '撬棍', category: 'weapon', icon: 'crowbar', key: 'fixed:crowbar' },
    { id: 'harpoon', name: '鱼叉枪', category: 'weapon', icon: 'harpoon', key: 'fixed:harpoon' },
    null, null,
    { id: 'shockMine', name: '震荡水雷×4', category: 'item', icon: 'shockMine', key: 'product:shockMine' },
    null, null, null,
  ];
  state.safetyBox = { item: null };
  render();

  const diveCss = await readFile(new URL('../styles/08-dive.css', import.meta.url), 'utf8');
  expect(diveCss).toMatch(/\.dive-inv-slot\s+\.pop-slot-bar-fill\s*\{\s*background:\s*var\(--fx-color-white\);/);
  expect(diveCss).toMatch(/\.dive-inv-slot\s+\.pop-slot-bar\s*\{[^}]*left:\s*var\(--fx-dive-inv-slot-bar-x\);[^}]*right:\s*var\(--fx-dive-inv-slot-bar-x\);[^}]*bottom:\s*var\(--fx-dive-inv-slot-bar-bottom\);/);

  const rect = (left: number, top: number, size = 60) => () => ({
    left, top, right: left + size, bottom: top + size, width: size, height: size,
  });
  const ptr = (node: Element, type: string, clientX: number, clientY: number) =>
    node.dispatchEvent(Object.assign(new view.Event(type, { bubbles: true, cancelable: true }), {
      button: 0, isPrimary: true, pointerId: 1, clientX, clientY,
    }));

  // 1. Drag weapon from reserve slot 4 to permanent slot 3.
  const reserve0 = query('.dive-inv-slot[data-loadout-index="4"]')!;
  const perm3 = query('.dive-inv-slot[data-loadout-index="3"]')!;
  Object.defineProperty(reserve0, 'getBoundingClientRect', { value: rect(100, 100) });
  Object.defineProperty(perm3, 'getBoundingClientRect', { value: rect(300, 200) });
  ptr(reserve0, 'pointerdown', 120, 120);
  ptr(reserve0, 'pointermove', 320, 220);
  expect(reserve0.dataset.dragging).toBe('true');
  expect(perm3.dataset.dropTarget).toBe('true');
  ptr(reserve0, 'pointerup', 320, 220);
  expect(swaps).toEqual([[4, 3]]);

  // 2. Drag loot item from visual slot 0 to empty visual slot 5 and preserve across bag reopen.
  const loot0 = query('.dive-inv-grid--loot [data-loot-slot="0"]')!;
  const loot5 = query('.dive-inv-grid--loot [data-loot-slot="5"]')!;
  const safeSection = query('.dive-inv-section--safe')!;
  Object.defineProperty(loot0, 'getBoundingClientRect', { value: rect(100, 50) });
  Object.defineProperty(loot5, 'getBoundingClientRect', { value: rect(200, 120) });
  Object.defineProperty(safeSection, 'getBoundingClientRect', { value: rect(100, 400, 200) });
  ptr(loot0, 'pointerdown', 120, 70);
  ptr(loot0, 'pointermove', 220, 140);
  expect(loot5.dataset.dropTarget).toBe('true');
  ptr(loot0, 'pointerup', 220, 140);

  const movedSlots = [...shadow.querySelectorAll<HTMLElement>('.dive-inv-grid--loot .dive-inv-slot')];
  expect(movedSlots[0].classList.contains('dive-inv-slot--empty')).toBe(true);
  expect(movedSlots[1].dataset.index).toBe('1');
  expect(movedSlots[5].dataset.index).toBe('0');

  // Reopen bag on same dive keeps rearranged positions; notifyBagRemoved shifts remaining indices cleanly.
  state.bagOpen = false;
  render();
  state.bagOpen = true;
  render();
  expect(query('.dive-inv-grid--loot [data-loot-slot="5"]')?.dataset.index).toBe('0');
  hud.notifyBagRemoved(0);
  state.bag = { items: [state.bag.items[1]] };
  render();
  expect(query('.dive-inv-grid--loot [data-loot-slot="1"]')?.dataset.index).toBe('0');
  expect(query('.dive-inv-grid--loot [data-loot-slot="5"]')?.classList.contains('dive-inv-slot--empty')).toBe(true);

  // 3. Drag loot item from visual slot 1 onto safety box stages it without opening confirm, and closing bag clears the stage.
  const loot1 = query('.dive-inv-grid--loot [data-loot-slot="1"]')!;
  const safeBox = query('.dive-inv-section--safe')!;
  Object.defineProperty(loot1, 'getBoundingClientRect', { value: rect(100, 50) });
  Object.defineProperty(safeBox, 'getBoundingClientRect', { value: rect(100, 400, 200) });
  ptr(loot1, 'pointerdown', 120, 70);
  ptr(loot1, 'pointermove', 150, 450);
  expect(query('.dive-inv-safe-slot')?.dataset.dropTarget).toBe('true');
  ptr(loot1, 'pointerup', 150, 450);
  expect(safetyConfirmCalls).toEqual([]);
  expect(query('.dive-inv-safe-slot')?.classList.contains('dive-inv-slot--filled')).toBe(true);
  expect(query('.dive-inv-safe-hint')?.textContent).toBe('[古董] 虫珀原石标本');
  const stagedSaveBtn = query('.dive-inv-safe-btn') as HTMLButtonElement;
  expect(stagedSaveBtn.disabled).toBe(false);
  expect(stagedSaveBtn.dataset.uiAction).toBe('open-safety-confirm');
  expect(stagedSaveBtn.dataset.index).toBe('0');
  expect(query('.dive-inv-grid--loot [data-loot-slot="1"]')?.dataset.index).toBe('0');

  state.bagOpen = false;
  render();
  state.bagOpen = true;
  render();
  expect(query('.dive-inv-safe-slot')?.classList.contains('dive-inv-slot--empty')).toBe(true);
  expect(query('.dive-inv-safe-hint')?.textContent).toBe('将藏品拖拽到此处');
  expect((query('.dive-inv-safe-btn') as HTMLButtonElement).disabled).toBe(true);

  // Prompt uses j6lOi dark chamfered plate with plain "点击画面继续" copy even after entering water.
  state.bagOpen = false;
  state.pointerLocked = false;
  state.enteredWater = true;
  render();
  const prompt = query('[data-slot="prompt"]')!;
  expect(prompt.hidden).toBe(false);
  expect(prompt.textContent).toBe('点击画面继续');
  expect(prompt.querySelector('.pop-vector')).toBeTruthy();
});

it('shares the center HUD with combat labs and hides it in a safe zone', async () => {
  const { state, hud, render, query, shadow } = await mount();
  Object.assign(state, { spearCharge: 0.6, markAt: 1, combatTime: 1, mark: 'kill' });
  render();
  const reticle = query('.reticle')!;
  const mark = query('.combat-hitmark')!;
  const charge = query('.dive-charge')!;
  expect(shadow.querySelectorAll('.reticle, .combat-hitmark, .dive-charge')).toHaveLength(3);
  expect([reticle.hidden, charge.hidden, mark.classList.contains('kill')]).toEqual([false, false, true]);
  hud.renderAim({ safe: true, spearCharge: 0.6, markAt: 1, combatTime: 1, mark: 'kill' }, true);
  expect([reticle.hidden, charge.hidden, mark.classList.contains('active')]).toEqual([true, true, false]);
  hud.renderAim({ safe: false, markAt: 2, combatTime: 2, mark: 'shell' }, true);
  expect([reticle.hidden, charge.hidden, mark.classList.contains('shell')]).toEqual([false, true, true]);
});

it('triggers the centered hitmark on formal dive hits and resets across dives', async () => {
  const { state, query, render, document } = await mount();
  const mark = query('[data-slot="dive-hitmark"]')!;
  expect(mark.classList.contains('combat-hitmark')).toBe(true);
  expect(mark.classList.contains('active')).toBe(false);

  // Flesh hit within 0.3s window triggers active without shell/kill classes.
  Object.assign(state, { markAt: 1.2, combatTime: 1.25, mark: 'flesh' });
  render();
  expect(mark.classList.contains('active')).toBe(true);
  expect(mark.classList.contains('shell')).toBe(false);
  expect(mark.classList.contains('kill')).toBe(false);

  // Kill hit adds kill class.
  Object.assign(state, { markAt: 2.0, combatTime: 2.05, mark: 'kill' });
  render();
  expect(mark.classList.contains('active')).toBe(true);
  expect(mark.classList.contains('kill')).toBe(true);
  mark.dispatchEvent(new document.defaultView!.Event('animationend'));
  render();
  expect(mark.classList.contains('active')).toBe(false);
  expect(mark.classList.contains('kill')).toBe(false);

  // Leaving dive clears classes and resets lastMarkAt so a new dive at t=0.5 still triggers.
  state.screen = 'base';
  render();
  expect(mark.classList.contains('active')).toBe(false);
  expect(mark.classList.contains('kill')).toBe(false);

  state.screen = 'dive';
  Object.assign(state, { markAt: 0.5, combatTime: 0.55, mark: 'shell' });
  render();
  expect(mark.classList.contains('active')).toBe(true);
  expect(mark.classList.contains('shell')).toBe(true);
});

it('orders pickup rows by distance ascending while highlighting the highest-priced item by default', async () => {
  const { state, render, shadow } = await mount();
  const base = state.position;
  state.selectedPickupUid = null;
  state.ground = [
    { uid: 'far-ruby', id: 'ruby', antique: false, price: 600000, kg: 0.1, pos: [base[0] + 0.9, base[1], base[2]] },
    { uid: 'near-chip', id: 'chip', antique: false, price: 800, kg: 0.5, pos: [base[0] + 0.2, base[1], base[2]] },
    { uid: 'mid-knife', id: 'knife', antique: false, price: 2500, kg: 0.6, pos: [base[0] + 0.5, base[1], base[2]] },
  ];
  render();
  const rows = [...shadow.querySelectorAll('.dive-pickup-row')];
  expect(rows.map(r => r.querySelector('.dive-pickup-meta')?.textContent?.trim())).toEqual([
    '800  0.5 kg',
    '2,500  0.6 kg',
    '600,000  0.1 kg',
  ]);
  expect(rows.map(r => r.getAttribute('data-selected'))).toEqual(['false', 'false', 'true']);
  expect(rows[2].querySelector('kbd')?.textContent).toBe('F');
});

it('shows the 自动替换 tag only when the selected pickup item can replace an item in a full bag', async () => {
  const { state, query, render } = await mount();
  const base = state.position;
  state.selectedPickupUid = 'watch-1';
  state.ground = [{ uid: 'watch-1', id: 'watch', antique: false, price: 1500, kg: 0.2, pos: [...base] }];

  // Bag not full -> no 自动替换 tag even if state.full is stale.
  state.full = true;
  state.bag = { items: Array.from({ length: RULES.slots - 1 }, () => ({ id: 'chip', antique: false, price: 800, kg: 0.5 })) };
  render();
  expect(query('.dive-replacement')).toBeNull();

  // Bag full, but cheapest bag item is pricier than ground item -> no tag.
  state.bag = { items: Array.from({ length: RULES.slots }, () => ({ id: 'seal', antique: false, price: 150000, kg: 1.5 })) };
  render();
  expect(query('.dive-replacement')).toBeNull();

  // Bag full, cheapest bag item equals ground item price -> no tag.
  state.bag = { items: Array.from({ length: RULES.slots }, () => ({ id: 'watch', antique: false, price: 1500, kg: 0.2 })) };
  render();
  expect(query('.dive-replacement')).toBeNull();

  // Bag full and ground item is strictly pricier than cheapest bag item -> shows 自动替换.
  state.bag = {
    items: [
      ...Array.from({ length: RULES.slots - 1 }, () => ({ id: 'seal' as const, antique: false, price: 150000, kg: 1.5 })),
      { id: 'chip', antique: false, price: 800, kg: 0.5 },
    ],
  };
  render();
  expect(query('.dive-replacement')?.textContent).toBe('自动替换');
});

it('omits reload bars on hotbar weapon slots while keeping saw durability and the center reload bar', async () => {
  const { state, query, render, shadow } = await mount();
  state.loadout = [
    { id: 'crowbar', name: '撬棍', category: 'weapon', icon: 'crowbar', key: 'fixed:crowbar' },
    { id: 'harpoon', name: '鱼叉枪', category: 'weapon', icon: 'harpoon', key: 'fixed:harpoon' },
    { id: 'shotgun', name: '喷子', category: 'weapon', icon: 'shotgun', key: 'product:shotgun' },
    { id: 'saw', name: '破拆锯', category: 'weapon', icon: 'saw', key: 'product:saw' },
    null, null, null, null,
  ];
  state.harpoonReloadRatio = 0.45;
  state.sawRatio = 0.6;
  state.diveToolProgress = { label: '弩箭装填中', ratio: 0.45, recovering: true };
  render();

  const slots = [...shadow.querySelectorAll<HTMLElement>('.dive-tools .pop-slot')];
  expect(slots).toHaveLength(4);
  expect(slots[0].querySelector('.pop-slot-bar')).toBeNull();
  expect(slots[1].querySelector('.pop-slot-bar')).toBeNull();
  expect(slots[2].querySelector('.pop-slot-bar')).toBeNull();
  const sawFill = slots[3].querySelector<HTMLElement>('.pop-slot-bar-fill');
  expect(sawFill).toBeTruthy();
  expect(sawFill?.style.width).toBe('60.0%');

  expect(query('[data-slot="dive-tool-progress"]')?.hidden).toBe(false);
  expect(query('[data-slot="dive-tool-label"]')?.textContent).toBe('弩箭装填中');
  expect(query('[data-slot="dive-tool-fill"]')?.style.width).toBe('45%');
});

it('renders item detail with drop + centered Y inspect (no safety-store) and tool detail with inspect only for 7 modeled tools', async () => {
  const { view } = await mount();
  const modal = renderItemDetailModal(view.uiCtx, { id: 'amber', antique: false, price: 25000, kg: 0.8 }, 2, true);
  expect(modal.querySelector('[data-ui-action="open-safety-confirm"]')).toBeNull();
  const inspectBtn = modal.querySelector<HTMLButtonElement>('[data-ui-action="inspect-item"]');
  const dropBtn = modal.querySelector<HTMLButtonElement>('[data-ui-action="drop"]');
  expect(inspectBtn).toBeTruthy();
  expect(dropBtn).toBeTruthy();
  expect(inspectBtn?.classList.contains('pop-btn--dark-primary')).toBe(true);
  expect(inspectBtn?.querySelector('.pop-btn-label')?.textContent).toBe('检视');
  expect(inspectBtn?.querySelector('.pop-btn-wedge .pop-keycap--dark')?.textContent).toBe('Y');
  expect(inspectBtn?.dataset.index).toBe('2');
  expect(dropBtn?.classList.contains('pop-btn--dark-default')).toBe(true);
  expect(dropBtn?.querySelector('.pop-btn-label')?.textContent).toBe('丢弃');
  expect(dropBtn?.querySelector('.pop-keycap')).toBeNull();

  // 7 modeled weapons/tools show only the inspect button (no drop); shell pack and utility items show no action buttons.
  const crowbarModal = renderToolDetailModal(view.uiCtx, { index: 0, id: 'crowbar', icon: 'crowbar', name: '精密撬棍', meta: '武器', inspectable: true });
  const toolInspectBtn = crowbarModal.querySelector<HTMLButtonElement>('[data-ui-action="inspect-tool"]');
  expect(toolInspectBtn?.classList.contains('pop-btn--dark-primary')).toBe(true);
  expect(toolInspectBtn?.querySelector('.pop-btn-wedge .pop-keycap--dark')?.textContent).toBe('Y');
  expect(crowbarModal.querySelector('[data-ui-action="drop"]')).toBeNull();

  const shellPackModal = renderToolDetailModal(view.uiCtx, { index: 4, id: 'shellPack', icon: 'spareTool', name: '气动霰弹组', meta: '道具    余量 8', inspectable: false });
  expect(shellPackModal.querySelector('.dive-detail-actions')).toBeNull();
  const oxygenModal = renderToolDetailModal(view.uiCtx, { index: 5, id: 'strongOxygen', icon: 'oxygenTank', name: '强效氧气瓶', meta: '道具', inspectable: false });
  expect(oxygenModal.querySelector('.dive-detail-actions')).toBeNull();
});

it('switches dive-light between helmetLight and nightVision icons, labels, and independent durability bars', async () => {
  const { state, query, render } = await mount();
  state.hasNightVision = false;
  state.nightVisionActive = false;
  state.nightVision = false;
  state.lightRatio = 0.4;
  state.nightVisionRatio = 0.75;
  render();
  expect(query('.dive-wing--light .pop-slot')?.dataset.nightVision).toBe('false');
  expect(query('.dive-wing--light .pop-slot-icon--tinted')?.style.maskImage).toContain('equip-helmet-light.svg');
  expect(query('.dive-wing--light .pop-slot-bar-fill')?.style.width).toBe('40%');

  state.hasNightVision = true;
  state.nightVisionActive = true;
  state.nightVision = true;
  render();
  expect(query('.dive-wing--light .pop-slot')?.dataset.nightVision).toBe('true');
  expect((query('.dive-wing--light img.pop-slot-icon') as HTMLImageElement | null)?.getAttribute('src')).toBe('ui/icons/dive-night-vision.svg');
  expect(query('.dive-wing--light .pop-slot-bar-fill')?.style.width).toBe('75%');
});

it('keeps the crowbar track in the hotbar and inventory even at zero uses', async () => {
  const { state, render, query } = await mount();
  const d = createDive(1, { loadout: ['fixed:crowbar', null, null, null, null, null, null, null] });
  for (const uses of [2, 1, 0]) {
    d.slotInstances!['fixed:crowbar'].uses = uses;
    Object.assign(state, publicDive(d), { bagOpen: true, pointerLocked: false });
    render();
    for (const selector of ['.dive-tools', '[data-loadout-index="0"]']) {
      expect(query(selector + ' .pop-slot-bar-fill')?.style.width).toBe((uses * 50).toFixed(1) + '%');
    }
  }
});

it('keeps the carried goggles photo and remaining life in the hotbar and bag', async () => {
  const { state, render, query } = await mount();
  Object.assign(state, { bagOpen: true, pointerLocked: false, hasNightVision: true, nightVisionRatio: 0.35,
    loadout: [null, null, null, { id: 'goggles', key: 'inst:goggles:1', name: '全景夜视仪', icon: 'helmetLight', durabilityRatio: 0.35 },
      null, null, null, null] });
  render();
  for (const selector of ['.dive-tools', '[data-loadout-index="3"]']) {
    expect(query(selector + ' img.pop-slot-icon--photo')?.getAttribute('src')).toContain('goggles.png');
    expect(query(selector + ' .pop-slot-bar-fill')?.style.width).toBe('35.0%');
  }
});
