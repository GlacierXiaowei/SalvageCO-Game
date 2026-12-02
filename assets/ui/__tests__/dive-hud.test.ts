import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { afterEach, expect, it, vi } from 'vitest';
import { RULES, TUNING } from '../../../src/data/config.ts';
import { SHIP } from '../../../src/data/ship.ts';
import { publicChart, ROOMS } from '../../../src/logic/minimap.ts';
import { publicSession } from '../../../src/logic/projection.ts';
import { createSession } from '../../../src/logic/session.ts';
import { equipmentLimits, upgradeEquipment } from '../../../src/logic/equipment-bay.ts';
import { toSave } from '../../../src/logic/save.ts';
import { createDiveHud } from '../dive-hud.ts';
import { createGuideView, type State } from '../guide-view.ts';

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
  const hud = createDiveHud(view);
  const session = createSession(1);
  const state: State = {
    ...publicSession(session), screen: 'dive', pointerLocked: true, coach: null, channel: 'salvage/state',
    position: [...TUNING.ladder], yaw: 0, pitch: 0, chart: { deck: 1, room: null, zone: null, explored: [] },
    bagOpen: false, alert: null, coachIndex: 0, coachTotal: 0, saveLoaded: true, newGameSequence: 0,
    save: toSave(session, true), gallery: null, roomLab: false, roomLabSeed: 0,
    sceneMode: 'dive', sceneReady: true, sceneFailed: false,
  };
  const query = (selector: string) => shadow.querySelector<HTMLElement>(selector);
  return { state, query, render: () => hud.renderHud(state, false), shadow };
}

it('updates the stable clock and switches its pulse and amount at the low-oxygen boundary', async () => {
  const { state, query, render } = await mount();
  Object.assign(state, { oxygen: 582, value: 42800 });
  render();
  const clock = query('.pop-timer-clock');
  expect(clock?.textContent).toBe('09:42');
  expect(query('.pop-dive-cash')?.textContent).toBe('¥42,800');
  expect(query('.pop-timer')?.dataset.lowOxygen).toBe('false');
  state.oxygen = RULES.warningSeconds + 0.01;
  render();
  expect(query('.pop-timer')?.dataset.lowOxygen).toBe('false');
  state.oxygen = RULES.warningSeconds;
  render();
  expect(query('.pop-timer-clock')).toBe(clock);
  expect(clock?.textContent).toBe('03:00');
  expect(query('.pop-timer')?.matches('[data-low-oxygen="true"].is-low')).toBe(true);
});

it('binds durability, inventory pressure, the three hotkeys and four visible tool slots', async () => {
  const { state, query, render, shadow } = await mount();
  Object.assign(state, { durability: 51, maxDurability: 100, kg: 9, capacityKg: 8, tool: 'harpoon', spears: 0,
    nightVision: true, potential: { equippedActive: 'surge', swimmerLevel: 1 } });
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
  state.position = [TUNING.ladder[0], TUNING.ladder[1], TUNING.ladder[2] + 10];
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
  const room = ROOMS.find(r => r.id === 'd1-bridge')!;
  state.position = [(room.x0 + room.x1) / 2, SHIP.deck + 1, (room.z0 + room.z1) / 2];
  state.chart = { ...publicChart([], [0, 0, 0]), deck: room.deck, room: room.id, explored: [room.id] };
  render();
  expect(query('.dive-stamina')?.dataset.flow).toBe('recovering');
  expect(query('.dive-exit-arrow')?.hidden).toBe(true);
  expect(query('.dive-map-room')).toBeTruthy();
  expect(query('.dive-map-player')).toBeTruthy();
  expect(query('.dive-map-legend')?.textContent).toBe('L0M');
  state.position[1] = SHIP.deck + SHIP.bridge.height + 1;
  state.pitch = -Math.PI / 3;
  render();
  expect(query('.dive-exit-arrow')?.hidden).toBe(false);
});

it('keeps the upward extraction arrow from covering the oxygen clock', async () => {
  const { state, query, render } = await mount();
  state.position = [TUNING.ladder[0], TUNING.ladder[1] - 3, TUNING.ladder[2] + 2];
  render();
  const arrow = query('.dive-exit-arrow')!;
  expect(arrow.hidden).toBe(false);
  const centerX = Number.parseFloat(arrow.style.left);
  expect(centerX + 26 <= 840 || centerX - 26 >= 1080).toBe(true);
  expect(Number.parseFloat(arrow.style.top)).toBeLessThan(84);
  const rotation = arrow.style.transform.match(/rotate\(([^)]+)rad\)/)?.[1];
  expect(Number(rotation)).toBeCloseTo(0);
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
  const chest = { id: 'c', opening: { started: true, done: false, progress: .64 } } as State['containers'][number];
  Object.assign(state, { target: { type: 'container', id: chest.id }, containers: [chest] });
  render();
  expect(query('.reticle')?.hidden).toBe(false);
  expect(query('.dive-action')?.textContent).toBe('F打开');
  expect(query('.dive-open')?.hidden).toBe(false);
  expect(query('.dive-open .dive-meter-fill')?.style.width).toBe('64%');
  expect(query('.dive-charge')?.hidden).toBe(true);
  expect(query('.dive-tool-progress')?.hidden).toBe(true);
  const item = { id: 'watch', antique: false, price: 800, kg: 2, pos: [...state.position] };
  Object.assign(state, { target: { type: 'item', id: 'b' }, ground: [{ ...item, uid: 'a' }, { ...item, uid: 'b' }], full: true });
  chest.opening.done = true;
  render();
  expect(query('.dive-open')?.hidden).toBe(true);
  expect(shadow.querySelectorAll('.dive-pickup-row')).toHaveLength(2);
  expect(shadow.querySelectorAll('.dive-pickup-row kbd')).toHaveLength(1);
  expect(query('.dive-pickup-row[data-selected="true"]')?.textContent).toContain('自动替换F');
  expect(query('.dive-take-all')?.textContent).toBe('全部拾取G');
});
