import { describe, expect, it } from 'vitest';
import { COMBAT, CONTRACTS, ECONOMY, HUB, RULES, DURABILITY, UPGRADES } from '../../data/config.ts';
import { HUB_ORIGIN, HUB_SPAWN, STATIONS, hubSolids } from '../../data/hub.ts';
import { SHIP } from '../../data/ship.ts';
import { TUNING } from '../../data/config.ts';
import { buyKit, buyUpgrade, createCompany, upgradePrice, upgradeValue } from '../economy.ts';
import { stationAt, walkDelta } from '../hub.ts';
import { distance } from '../navigation.ts';
import { publicSession } from '../projection.ts';
import { acceptContract, closePanel, createSession, finishDive, launch, openPanel, purchaseKit, purchaseUpgrade,
  returnToBase } from '../session.ts';

describe('hub layout', () => {
  it('sits beyond the camera far plane from the wreck and the dive boat, so neither renders in the other', () => {
    expect(distance(HUB_ORIGIN, TUNING.ladder)).toBeGreaterThan(TUNING.cameraFar + 30);
    // 沉船最远的角到大厅也要超出远裁剪面。
    const corner = [SHIP.length / 2, SHIP.bottom, SHIP.width / 2] as const;
    expect(distance(HUB_ORIGIN, corner)).toBeGreaterThan(TUNING.cameraFar);
  });
  it('has unique solid ids, a floor under the spawn point, and a spawn that is not inside anything', () => {
    const solids = hubSolids();
    expect(new Set(solids.map(s => s.id)).size).toBe(solids.length);
    const inside = (p: readonly number[], pad = 0) => solids.filter(s => s.solid).some(s =>
      [0, 1, 2].every(axis => Math.abs(p[axis] - s.pos[axis]) < s.size[axis] / 2 + pad));
    expect(inside(HUB_SPAWN, TUNING.playerRadius - 0.06)).toBe(false);
    expect(inside([HUB_SPAWN[0], HUB_SPAWN[1] - TUNING.playerRadius - 0.2, HUB_SPAWN[2]])).toBe(true);
  });
  it('every station can be reached: there is a standing spot within interact range that is not inside a solid', () => {
    const solids = hubSolids().filter(s => s.solid);
    const blocked = (p: readonly number[]) => solids.some(s =>
      [0, 1, 2].every(axis => Math.abs(p[axis] - s.pos[axis]) < s.size[axis] / 2 + TUNING.playerRadius - 0.06));
    for (const station of STATIONS) {
      let reachable = false;
      for (let angle = 0; angle < Math.PI * 2 && !reachable; angle += Math.PI / 12) {
        for (const r of [1.2, 1.6, 2, 2.4]) {
          const spot = [station.pos[0] + Math.cos(angle) * r, HUB_SPAWN[1], station.pos[2] + Math.sin(angle) * r] as const;
          const eye = [spot[0], spot[1] + HUB.eye, spot[2]] as const;
          if (!blocked(spot) && distance(eye, station.pos) < HUB.interactDistance) { reachable = true; break; }
        }
      }
      expect(reachable, station.id).toBe(true);
    }
  });
});

describe('hub walking and stations', () => {
  it('walks on the horizontal plane at a constant speed, including diagonals', () => {
    expect(walkDelta(0, { forward: 1, right: 0 }, 1)).toEqual([0, -HUB.walkSpeed]);
    const [x, z] = walkDelta(0, { forward: 1, right: 1 }, 1);
    expect(Math.hypot(x, z)).toBeCloseTo(HUB.walkSpeed);
    expect(walkDelta(1.2, { forward: 0, right: 0 }, 1)).toEqual([0, 0]);
    const quarter = walkDelta(Math.PI / 2, { forward: 1, right: 0 }, 0.5);
    expect(quarter[0]).toBeCloseTo(HUB.walkSpeed / 2);
    expect(quarter[1]).toBeCloseTo(0);
  });
  it('selects the station the crosshair is on, only within reach', () => {
    const board = STATIONS.find(s => s.id === 'board')!.pos;
    // 站在公告板正前方 2 米，面朝 -z。
    const eye = [board[0], board[1], board[2] + 2] as const;
    expect(stationAt(eye, 0, 0)).toBe('board');
    expect(stationAt(eye, Math.PI, 0)).toBe(null);
    expect(stationAt([board[0], board[1], board[2] + HUB.interactDistance + 1], 0, 0)).toBe(null);
    expect(stationAt(eye, 0, 1.2)).toBe(null);
  });
});

describe('upgrades and supplies', () => {
  it('starts at the base values and each tier costs more and gives more', () => {
    const company = createCompany();
    expect(upgradeValue(company, 'capacity')).toBe(RULES.capacityKg);
    expect(upgradeValue(company, 'suit')).toBe(DURABILITY.max);
    for (const up of Object.values(UPGRADES)) {
      expect(up.prices).toHaveLength(up.levels.length - 1);
      expect([...up.levels].sort((a, b) => a - b)).toEqual([...up.levels]);
      expect([...up.prices].sort((a, b) => a - b)).toEqual([...up.prices]);
    }
  });
  it('buying an upgrade charges once, stops at the top tier, and refuses when money is short', () => {
    const company = createCompany();
    company.money = UPGRADES.capacity.prices[0] - 1;
    expect(buyUpgrade(company, 'capacity')).toBe(false);
    expect(company.upgrades.capacity).toBe(0);
    company.money = 10_000_000;
    let spent = 0;
    for (const price of UPGRADES.capacity.prices) { expect(buyUpgrade(company, 'capacity')).toBe(true); spent += price; }
    expect(company.money).toBe(10_000_000 - spent);
    expect(upgradeValue(company, 'capacity')).toBe(UPGRADES.capacity.levels.at(-1));
    expect(upgradePrice(company, 'capacity')).toBe(null);
    expect(buyUpgrade(company, 'capacity')).toBe(false);
    expect(company.money).toBe(10_000_000 - spent);
  });
  it('repair kits are capped at what one dive can carry', () => {
    const company = createCompany();
    for (let i = 0; i < COMBAT.repairKit.carryMax; i++) expect(buyKit(company)).toBe(true);
    expect(buyKit(company)).toBe(false);
    expect(company.kits).toBe(COMBAT.repairKit.carryMax);
    expect(company.money).toBe(ECONOMY.startMoney - COMBAT.repairKit.carryMax * COMBAT.repairKit.price);
    const broke = createCompany();
    broke.money = COMBAT.repairKit.price - 1;
    expect(buyKit(broke)).toBe(false);
  });
});

describe('hub session', () => {
  it('accepting a contract only selects it; the fee is charged when the boat launches', () => {
    const s = createSession(1);
    expect(launch(s)).toBe(false);
    expect(acceptContract(s, 'SSS')).toBe(false);
    expect(acceptContract(s, 'A')).toBe(true);
    expect(s.company.money).toBe(ECONOMY.startMoney);
    expect(s.screen).toBe('base');
    expect(launch(s)).toBe(true);
    expect(s.screen).toBe('dive');
    expect(s.dive.contract).toBe('A');
    expect(s.company.money).toBe(ECONOMY.startMoney - CONTRACTS.A.fee);
  });
  it('panels open only in the hub and close on launch', () => {
    const s = createSession(1);
    expect(openPanel(s, 'board')).toBe(true);
    expect(s.panel).toBe('board');
    closePanel(s);
    expect(s.panel).toBe(null);
    openPanel(s, 'gear');
    acceptContract(s, 'C');
    launch(s);
    expect(s.panel).toBe(null);
    expect(openPanel(s, 'board')).toBe(false);
    expect(purchaseKit(s)).toBe(false);
    expect(purchaseUpgrade(s, 'suit')).toBe(false);
  });
  it('a dive uses the purchased capacity, suit and kits, and unused kits come back even after a rescue', () => {
    const s = createSession(1);
    s.company.money = 10_000_000;
    purchaseUpgrade(s, 'capacity'); purchaseUpgrade(s, 'suit');
    purchaseKit(s); purchaseKit(s);
    acceptContract(s, 'C');
    expect(launch(s)).toBe(true);
    expect(s.dive.capacityKg).toBe(UPGRADES.capacity.levels[1]);
    expect(s.dive.maxDurability).toBe(UPGRADES.suit.levels[1]);
    expect(s.dive.durability).toBe(UPGRADES.suit.levels[1]);
    expect(s.dive.combat.kits).toBe(2);
    expect(s.company.kits).toBe(0);
    s.dive.combat.kits = 1;
    s.dive.phase = 'failure'; s.dive.failure = 'oxygen';
    finishDive(s);
    expect(s.company.kits).toBe(1);
    expect(returnToBase(s)).toBe(true);
    // 免费合同始终付得起，选中的合同保留到下一趟。
    expect(s.contract).toBe('C');
  });
  it('a selected contract is dropped once the player can no longer pay for it', () => {
    const s = createSession(1);
    acceptContract(s, 'A');
    s.company.money = 0;
    expect(launch(s)).toBe(false);
    expect(s.contract).toBe(null);
    expect(s.screen).toBe('base');
  });
  it('the public state carries the hub panel, selection, upgrades and kits, and never a hidden appraisal', () => {
    const s = createSession(1);
    openPanel(s, 'gear');
    acceptContract(s, 'B');
    const view = publicSession(s);
    expect(view.panel).toBe('gear');
    expect(view.selected).toBe('B');
    expect(view.company.upgrades.map(u => u.id).sort()).toEqual(['capacity', 'suit']);
    expect(view.company.upgrades[0]).toMatchObject({ level: 0, affordable: true });
    expect(view.company.kits).toMatchObject({ count: 0, max: COMBAT.repairKit.carryMax });
    expect(JSON.stringify(view)).not.toContain('appraisal');
    expect(JSON.stringify(view)).not.toContain('contents');
  });
});
