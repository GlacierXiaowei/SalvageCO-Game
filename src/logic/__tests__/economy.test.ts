import { SUB_DIVE } from '../../data/room-modules.ts';
import { describe, expect, it } from 'vitest';
import { CONTRACTS, CONTRACT_ORDER, ECONOMY, RULES } from '../../data/config.ts';
import { createDive, damage, sceneValue, stepDive } from '../dive.ts';
import { canTake, createCompany, maintenanceBill, payFee, repay, settle, unlockedContracts } from '../economy.ts';
import { addItem } from '../inventory.ts';
import { faceValue, plain } from '../loot.ts';
import { createSession, finishDive, repayLoan, returnToBase, startDive } from '../session.ts';
import { TUNING } from '../../data/config.ts';

describe('contracts and entry fee', () => {
  it('the free contract is always available, even with no money', () => {
    const company = createCompany();
    company.money = 0;
    expect(CONTRACTS.C.fee).toBe(0);
    expect(canTake(company, 'C')).toBe(true);
    expect(payFee(company, 'C')).toBe(true);
    expect(company.money).toBe(0);
  });
  it('the fee is paid up front and an unaffordable or locked contract changes nothing', () => {
    const company = createCompany();
    expect(payFee(company, 'A')).toBe(true);
    expect(company.money).toBe(ECONOMY.startMoney - CONTRACTS.A.fee);
    company.money = 100;
    expect(payFee(company, 'B')).toBe(false);
    expect(company.money).toBe(100);
    company.money = 10_000_000;
    expect(canTake(company, 'SSS')).toBe(false);
    expect(payFee(company, 'SSS')).toBe(false);
    expect(company.money).toBe(10_000_000);
  });
  it('tiers unlock by cumulative sales, in order, and never lock again', () => {
    const company = createCompany();
    expect(unlockedContracts(company)).toEqual(['C', 'B', 'A']);
    company.sold = ECONOMY.unlockAt.S;
    expect(unlockedContracts(company)).toEqual(['C', 'B', 'A', 'S']);
    company.sold = ECONOMY.unlockAt.SSS;
    company.money = 0;
    expect(unlockedContracts(company)).toEqual([...CONTRACT_ORDER]);
    const thresholds = CONTRACT_ORDER.map(id => ECONOMY.unlockAt[id]);
    expect([...thresholds].sort((a, b) => a - b)).toEqual(thresholds);
  });
  it('entry fees rise with the tier', () => {
    const fees = CONTRACT_ORDER.map(id => CONTRACTS[id].fee);
    expect([...fees].sort((a, b) => a - b)).toEqual(fees);
  });
});

describe('maintenance bill', () => {
  it('scales with durability lost, adds the breach surcharge, and never exceeds the cap', () => {
    expect(maintenanceBill(0, 100, false)).toEqual({ wear: 0, breach: 0, total: 0 });
    expect(maintenanceBill(50, 100, false).total).toBe(1500);
    expect(maintenanceBill(100, 100, false).total).toBe(ECONOMY.maintenance.wearMax);
    expect(maintenanceBill(100, 100, true).total).toBe(ECONOMY.maintenance.cap);
    expect(maintenanceBill(900, 100, true).total).toBeLessThanOrEqual(ECONOMY.maintenance.cap);
    expect(ECONOMY.maintenance.cap).toBeLessThan(10000);
  });
});

describe('settlement', () => {
  it('sells everything brought back; antiques sell at their appraised value, not face value', () => {
    const company = createCompany(), dive = createDive(1, { contract: 'A' });
    payFee(company, 'A');
    addItem(dive.bag, plain('telescope'));
    addItem(dive.bag, { id: 'amber', antique: true, appraisal: 2 });
    dive.phase = 'success';
    const before = company.money;
    const s = settle(company, dive);
    expect(s.outcome).toBe('success');
    expect(s.items.map(i => i.value)).toEqual([5000, 75000]);
    expect(s.items[1].face).toBe(37500);
    expect(s.sales).toBe(80000);
    expect(company.money).toBe(before + 80000);
    expect(company.sold).toBe(80000);
    expect(s.net).toBe(80000 - CONTRACTS.A.fee);
  });
  it('rescue loses the bag and the fee and adds no fine beyond the ordinary bill', () => {
    const company = createCompany(), dive = createDive(1, { contract: 'A' });
    payFee(company, 'A');
    addItem(dive.bag, plain('clipper'));
    stepDive(dive, 1, [0, -5, 4], null, false, false);
    stepDive(dive, RULES.oxygenSeconds, [0, -5, 4], null, false, false);
    expect(dive.phase).toBe('failure');
    const before = company.money, loan = company.loan;
    const s = settle(company, dive);
    expect(s.outcome).toBe('failure');
    expect(s.sales).toBe(0);
    expect(s.bill.total).toBe(0);
    expect(company.money).toBe(before);
    expect(company.loan).toBe(loan);
    expect(s.net).toBe(-CONTRACTS.A.fee);
  });
  it('a breach costs the capped bill and nothing else', () => {
    const company = createCompany(), dive = createDive(1, { contract: 'B' });
    payFee(company, 'B');
    stepDive(dive, 1, [0, -5, 4], null, false, false);
    damage(dive, 1000);
    stepDive(dive, 0.1, [0, -5, 4], null, false, false);
    const before = company.money;
    const s = settle(company, dive);
    expect(s.failure).toBe('breach');
    expect(s.bill.total).toBe(ECONOMY.maintenance.cap);
    expect(company.money).toBe(before - ECONOMY.maintenance.cap);
  });
  it('an unaffordable bill is deferred onto the loan instead of blocking the player', () => {
    const company = createCompany(), dive = createDive(1, { contract: 'C' });
    company.money = 1000;
    damage(dive, 50);
    dive.phase = 'success';
    const loan = company.loan;
    const s = settle(company, dive);
    expect(s.bill.total).toBe(1500);
    expect(s.deferred).toBe(500);
    expect(company.money).toBe(0);
    expect(company.loan).toBe(loan + 500);
    expect(canTake(company, 'C')).toBe(true);
  });
  it('repayment is limited by cash and by what is still owed', () => {
    const company = createCompany();
    expect(repay(company, 30000)).toBe(30000);
    expect(company.loan).toBe(ECONOMY.loan - 30000);
    expect(repay(company, 10_000_000)).toBe(ECONOMY.startMoney - 30000);
    expect(company.money).toBe(0);
    company.money = 99_999_999;
    repay(company, 99_999_999);
    expect(company.loan).toBe(0);
    expect(repay(company, 1)).toBe(0);
    expect(repay(company, -5)).toBe(0);
  });
});

describe('session loop', () => {
  it('runs base -> dive -> result -> base and settles each dive exactly once', () => {
    const s = createSession(100);
    expect(s.screen).toBe('base');
    expect(finishDive(s)).toBe(null);
    expect(startDive(s, 'A')).toBe(true);
    expect(s.screen).toBe('dive');
    expect(s.dive.contract).toBe('A');
    expect(s.company.money).toBe(ECONOMY.startMoney - CONTRACTS.A.fee);
    expect(startDive(s, 'A')).toBe(false);
    expect(finishDive(s)).toBe(null);
    addItem(s.dive.bag, plain('seal'));
    stepDive(s.dive, 0.1, SUB_DIVE.extraction, { type: 'boat', id: 'boat' }, false, true);
    const settlement = finishDive(s)!;
    expect(settlement.sales).toBe(150000);
    expect(s.screen).toBe('result');
    const money = s.company.money;
    expect(finishDive(s)).toBe(null);
    expect(s.company.money).toBe(money);
    expect(repayLoan(s, 10000)).toBe(0);
    expect(returnToBase(s)).toBe(true);
    expect(repayLoan(s, 10000)).toBe(10000);
    expect(returnToBase(s)).toBe(false);
  });
  it('each dive gets a new seed, so container contents differ between dives', () => {
    const s = createSession(100);
    startDive(s, 'A');
    const first = s.dive.seed;
    s.dive.phase = 'success';
    finishDive(s); returnToBase(s);
    startDive(s, 'A');
    expect(s.dive.seed).not.toBe(first);
  });
  it('a broke player can always go again on the free contract', () => {
    const s = createSession(100);
    s.company.money = 0;
    expect(startDive(s, 'B')).toBe(false);
    expect(s.screen).toBe('base');
    expect(startDive(s, 'C')).toBe(true);
  });
});

describe('design invariants', () => {
  // 铁律 1 的适用范围见 GDD §6.1：「场内值得拿的东西远多于背包」只在高等级合同成立。
  it('from S tier up, the scene holds far more value than one bag can carry', () => {
    for (const id of ['S', 'SS', 'SSS'] as const) {
      for (let seed = 0; seed < 40; seed++) {
        const dive = createDive(seed, { contract: id, supplement: false });
        const all = [...dive.ground, ...dive.containers.flatMap(c => c.contents)].map(faceValue).sort((a, b) => b - a);
        const best = all.slice(0, RULES.slots).reduce((sum, v) => sum + v, 0);
        expect(all.length, `${id} seed ${seed} item count`).toBeGreaterThan(RULES.slots);
        expect(sceneValue(dive), `${id} seed ${seed}`).toBeGreaterThan(best);
      }
    }
  });
  it('a typical paid dive is worth more than its entry fee', () => {
    for (const id of ['B', 'A', 'S', 'SS', 'SSS'] as const) {
      let sum = 0;
      for (let seed = 0; seed < 200; seed++) sum += sceneValue(createDive(seed, { contract: id, supplement: false }));
      expect(sum / 200, id).toBeGreaterThan(CONTRACTS[id].fee);
    }
  });
});
