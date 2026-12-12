import { describe, expect, it } from 'vitest';
import { COMBAT, ECONOMY, UPGRADES } from '../../data/config.ts';
import { SAVE_VERSION, applySave, parseSave, toSave } from '../save.ts';
import { acceptContract, createSession, finishDive, launch, purchaseKit, purchaseUpgrade, startDive } from '../session.ts';

describe('save', () => {
  it('round-trips the company ledger, upgrades, kits and tutorial flag', () => {
    const s = createSession(7);
    s.company.money = 10_000_000;
    s.contractGuideSeen = true;
    purchaseUpgrade(s, 'capacity'); purchaseUpgrade(s, 'suit'); purchaseUpgrade(s, 'suit');
    purchaseKit(s);
    s.company.sold = 1234; s.company.dives = 3; s.company.loan = 4_000_000;
    const data = JSON.parse(JSON.stringify(toSave(s, true)));
    const fresh = createSession(1);
    expect(applySave(fresh, data)).toMatchObject({ tutorialDone: true, contractGuideSeen: true });
    expect(fresh.contractGuideSeen).toBe(true);
    expect(fresh.company).toEqual(s.company);
    expect(fresh.seed).toBe(7);
  });
  it('keeps repair kits that were carried into a dive the player quit halfway', () => {
    const s = createSession(1);
    purchaseKit(s); purchaseKit(s);
    acceptContract(s, 'C');
    expect(launch(s)).toBe(true);
    expect(s.company.kits).toBe(2);
    expect(toSave(s, false).kits).toBe(2);
  });
  it('accepts legacy saves missing tutorialDone and rejects malformed data', () => {
    const good = toSave(createSession(1), false);
    const { tutorialDone: _dropped, contractGuideSeen: _seen, ...withoutTutorialDone } = good;
    expect(parseSave(withoutTutorialDone)).toMatchObject({ tutorialDone: false, contractGuideSeen: false });

    const bad: unknown[] = [null, undefined, 'x', 42, [], {}, { ...good, version: SAVE_VERSION + 1 },
      { ...good, money: -1 }, { ...good, money: 1.5 }, { ...good, money: '100' }, { ...good, loan: Number.NaN },
      { ...good, kits: COMBAT.repairKit.carryMax + 1 }, { ...good, tutorialDone: 'yes' }, { ...good, contractGuideSeen: 'yes' }, { ...good, gameMode: 'invalid' },
      { ...good, tutorial: { completed: 'yes' } }, { ...good, upgrades: null },
      { ...good, upgrades: { capacity: UPGRADES.capacity.levels.length, suit: 0 } }, { ...good, upgrades: { capacity: 0 } }];
    for (const raw of bad) {
      expect(parseSave(raw), JSON.stringify(raw)).toBe(null);
      const s = createSession(1);
      expect(applySave(s, raw)).toBe(null);
      expect(s.company.money).toBe(ECONOMY.startMoney);
    }
    expect(parseSave(good)).toEqual(good);
  });
  it('migrates retired shop items at load without discarding the rest of the save', () => {
    const current = toSave(createSession(1), true);
    const old = {
      ...current,
      equipment: {
        ...current.equipment,
        owned: { flare: 2, shellPack: 1 },
        carried: ['product:flare', 'product:shellPack'],
      },
    };
    const restored = createSession(2);
    expect(applySave(restored, old)).toMatchObject({ tutorialDone: true });
    expect(restored.company.money).toBe(current.money);
    expect(restored.company.equipment.owned).toEqual({ shellPack: 1 });
    expect(restored.company.equipment.carried.slice(0, 2)).toEqual([null, 'product:shellPack']);
  });

  it('round-trips antique history and treats legacy history items as ordinary loot', () => {
    const session = createSession(1);
    startDive(session, 'C');
    session.dive.bag.items.push({ id: 'amber', antique: true, appraisal: 2 });
    session.dive.phase = 'success';
    finishDive(session);

    const saved = toSave(session), { stats } = saved.profile;
    const [row] = stats.history;
    const [{ id, value }] = row.items;
    expect(parseSave(saved)?.profile.stats.history[0].items).toEqual([{ id: 'amber', value, antique: true }]);
    const legacy = { ...saved, profile: { ...saved.profile, stats: {
      ...stats, history: [{ ...row, items: [{ id, value }] }],
    } } };
    expect(parseSave(legacy)?.profile.stats.history[0]).toEqual({ ...row, items: [{ id: 'amber', value, antique: false }] });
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
