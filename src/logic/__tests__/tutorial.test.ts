import { describe, expect, it } from 'vitest';
import { COMBAT, ECONOMY, TUTORIAL, UPGRADES } from '../../data/config.ts';
import { SAVE_VERSION, applySave, parseSave, toSave } from '../save.ts';
import { acceptContract, createSession, launch, purchaseKit, purchaseUpgrade } from '../session.ts';
import { TUTORIAL_STEPS, acknowledgeWelcome, createTutorial, finishTutorial, stepTutorial, tutorialDone, tutorialStep,
  type TutorialSignals } from '../tutorial.ts';

const idle: TutorialSignals = { screen: 'base', panel: null, contract: false, turned: 0, moved: 0,
  depth: 0, sprinting: false, opened: false, carrying: false, bagOpen: false, toolUsed: false };

describe('tutorial', () => {
  it('waits on the welcome text until the player starts, whatever else happens', () => {
    const t = createTutorial();
    expect(tutorialStep(t)).toBe('welcome');
    expect(stepTutorial(t, { ...idle, turned: 99, moved: 99 })).toBe(false);
    expect(tutorialStep(t)).toBe('welcome');
    expect(acknowledgeWelcome(t)).toBe(true);
    expect(acknowledgeWelcome(t)).toBe(false);
    expect(tutorialStep(t)).toBe('look');
  });
  it('advances one step at a time, only when the player actually does the thing', () => {
    const t = createTutorial();
    acknowledgeWelcome(t);
    stepTutorial(t, { ...idle, turned: TUTORIAL.turnRadians / 2 });
    expect(tutorialStep(t)).toBe('look');
    // 走动不算转视角。
    stepTutorial(t, { ...idle, moved: 50 });
    expect(tutorialStep(t)).toBe('look');
    expect(stepTutorial(t, { ...idle, turned: TUTORIAL.turnRadians / 2 })).toBe(true);
    expect(tutorialStep(t)).toBe('walk');
    stepTutorial(t, { ...idle, moved: TUTORIAL.walkMeters });
    expect(tutorialStep(t)).toBe('board');
    stepTutorial(t, { ...idle, panel: 'gear' });
    expect(tutorialStep(t)).toBe('board');
    stepTutorial(t, { ...idle, panel: 'board' });
    expect(tutorialStep(t)).toBe('accept');
    stepTutorial(t, { ...idle, contract: true });
    expect(tutorialStep(t)).toBe('launch');
    const dive: TutorialSignals = { ...idle, screen: 'dive', contract: true };
    stepTutorial(t, dive);
    expect(tutorialStep(t)).toBe('swim');
    stepTutorial(t, { ...dive, depth: TUTORIAL.swimDepth });
    expect(tutorialStep(t)).toBe('sprint');
    stepTutorial(t, { ...dive, sprinting: true });
    expect(tutorialStep(t)).toBe('open');
    stepTutorial(t, { ...dive, opened: true });
    expect(tutorialStep(t)).toBe('take');
    stepTutorial(t, { ...dive, opened: true, carrying: true });
    expect(tutorialStep(t)).toBe('bag');
    stepTutorial(t, { ...dive, bagOpen: true });
    expect(tutorialStep(t)).toBe('tools');
    stepTutorial(t, { ...dive, toolUsed: true });
    expect(tutorialStep(t)).toBe('return');
    expect(tutorialDone(t)).toBe(false);
    stepTutorial(t, { ...dive, screen: 'result' });
    expect(tutorialDone(t)).toBe(true);
    expect(tutorialStep(t)).toBe(null);
  });
  it('never traps a player who skips ahead, and ends with the first dive whatever its outcome', () => {
    const t = createTutorial();
    acknowledgeWelcome(t);
    // 没转视角没走路，直接接了合同：跳到下水。
    stepTutorial(t, { ...idle, contract: true });
    expect(tutorialStep(t)).toBe('launch');
    stepTutorial(t, { ...idle, screen: 'dive', contract: true });
    expect(tutorialStep(t)).toBe('swim');
    // 什么都没学就被救援了：引导结束，不在下一趟重来。
    stepTutorial(t, { ...idle, screen: 'result', contract: true });
    expect(tutorialDone(t)).toBe(true);
    expect(stepTutorial(t, idle)).toBe(false);
  });
  it('can be skipped or restored as finished', () => {
    const t = createTutorial();
    finishTutorial(t);
    expect(tutorialDone(t)).toBe(true);
    expect(tutorialDone(createTutorial(true))).toBe(true);
    expect(TUTORIAL_STEPS[0]).toBe('welcome');
  });
});

describe('save', () => {
  it('round-trips the company ledger, upgrades, kits and tutorial flag', () => {
    const s = createSession(7);
    s.company.money = 10_000_000;
    purchaseUpgrade(s, 'capacity'); purchaseUpgrade(s, 'suit'); purchaseUpgrade(s, 'suit');
    purchaseKit(s);
    s.company.sold = 1234; s.company.dives = 3; s.company.loan = 4_000_000;
    const data = JSON.parse(JSON.stringify(toSave(s, true)));
    const fresh = createSession(1);
    expect(applySave(fresh, data)).toMatchObject({ tutorialDone: true });
    expect(fresh.company).toEqual(s.company);
    expect(fresh.seed).toBe(7);
  });
  it('keeps repair kits that were carried into a dive the player quit halfway', () => {
    const s = createSession(1);
    purchaseKit(s); purchaseKit(s);
    acceptContract(s, 'C');
    expect(launch(s)).toBe(true);
    expect(s.company.kits).toBe(0);
    expect(toSave(s, false).kits).toBe(2);
  });
  it('rejects anything malformed and leaves the session untouched', () => {
    const good = toSave(createSession(1), false);
    const bad: unknown[] = [null, undefined, 'x', 42, [], {}, { ...good, version: SAVE_VERSION + 1 },
      { ...good, money: -1 }, { ...good, money: 1.5 }, { ...good, money: '100' }, { ...good, loan: Number.NaN },
      { ...good, kits: COMBAT.repairKit.carryMax + 1 }, { ...good, tutorialDone: 'yes' }, { ...good, upgrades: null },
      { ...good, upgrades: { capacity: UPGRADES.capacity.levels.length, suit: 0 } }, { ...good, upgrades: { capacity: 0 } }];
    for (const raw of bad) {
      expect(parseSave(raw), JSON.stringify(raw)).toBe(null);
      const s = createSession(1);
      expect(applySave(s, raw)).toBe(null);
      expect(s.company.money).toBe(ECONOMY.startMoney);
    }
    expect(parseSave(good)).toEqual(good);
  });
  it('is only applied in the hub, never over a dive in progress', () => {
    const s = createSession(1);
    acceptContract(s, 'C');
    launch(s);
    const data = { ...toSave(createSession(1), true), money: 5 };
    expect(applySave(s, data)).toBe(null);
    expect(s.company.money).toBe(ECONOMY.startMoney);
  });
});
