import { describe, expect, it } from 'vitest';
import { CONTRACT_ORDER, ITEMS } from '../../data/config.ts';
import { generateContractBoard } from '../contract-board.ts';
import { publicSession } from '../projection.ts';
import { applySave, SAVE_VERSION, toSave } from '../save.ts';
import { abortDive, cancelFailedLaunch, createSession, finishDive, launch, refreshBoard, returnToBase, selectOffer } from '../session.ts';

describe('contract board', () => {
  it('generates the approved SS and SSS listing copy verbatim', () => {
    const board = generateContractBoard(17, 'SSS');
    expect(board.find(offer => offer.tier === 'SS')).toMatchObject({
      title: '金锚号远洋货轮抢险', location: '断崖海脊 -260m',
      client: '黑潮资产保全局', briefing: '“如果存活率高一些的话，这个合同还会更加抢手”',
    });
    expect(board.find(offer => offer.tier === 'SSS')).toMatchObject({
      title: '皇家海神号沉船打捞', location: '深渊断层 -340m',
      client: '匿名海外收藏家委托', briefing: '“你说这么肥的单子，为什么公司不自己去打捞呢......”',
    });
  });

  it('keeps each rank’s quality mix while varying its representative items', () => {
    const expected = {
      C: 'blue blue blue white white white',
      B: 'purple purple blue blue white white',
      A: 'gold gold purple purple blue blue',
      S: 'red red gold gold purple purple',
      SS: 'red red gold gold purple purple',
      SSS: 'red red gold gold purple purple',
    };
    const seen = new Set<string>();
    for (const tier of CONTRACT_ORDER) {
      for (let seed = 0; seed < 12; seed++) {
        const board = generateContractBoard(seed, tier);
        for (const offer of board) {
          expect(offer.outputs.map(id => ITEMS[id].quality).join(' ')).toBe(expected[offer.tier]);
          expect(new Set(offer.outputs).size).toBe(6);
        }
        if (tier === 'C') seen.add(board[0].outputs.join(' '));
      }
    }
    expect(seen.size).toBeGreaterThan(1);
  });

  it.each(CONTRACT_ORDER.map((tier, index) => [tier, index, [3, 5, 6, 7, 8, 9][index]] as const))(
    '%s offers %i tier index with %i slots, the top paid tiers, and free C contracts',
    (tier, index, slots) => {
      for (let seed = 0; seed < 24; seed++) {
        const board = generateContractBoard(seed, tier);
        const ranks = board.map(offer => CONTRACT_ORDER.indexOf(offer.tier));
        expect(board).toHaveLength(slots);
        expect(new Set(board.map(offer => offer.id)).size).toBe(slots);
        expect(ranks).toEqual([...ranks].sort((a, b) => b - a));
        expect(board.filter(offer => offer.tier === 'C' && offer.fee === 0)).toHaveLength(index === 0 ? 3 : 2);
        if (index >= 1) expect(ranks).toContain(index);
        if (index >= 2) expect(ranks).toContain(index - 1);
      }
    },
  );

  it('reproduces the board by seed and applies the published fee and estimate ranges', () => {
    const fee = [0, 5000, 20000, 50000, 120000, 300000];
    const min = [12000, 32000, 80000, 200000, 400000, 1200000];
    const max = [38000, 90000, 180000, 400000, 850000];
    const first = generateContractBoard(17, 'SSS');
    expect(generateContractBoard(17, 'SSS')).toEqual(first);
    expect(generateContractBoard(18, 'SSS')).not.toEqual(first);
    for (let seed = 0; seed < 32; seed++) {
      for (const offer of generateContractBoard(seed, 'SSS')) {
        const index = CONTRACT_ORDER.indexOf(offer.tier);
        expect(offer.fee).toBeGreaterThanOrEqual(fee[index] * 0.9);
        expect(offer.fee).toBeLessThanOrEqual(fee[index] * 1.2);
        expect(offer.fee % 100).toBe(0);
        expect(offer.estMin).toBeGreaterThanOrEqual(min[index] * 0.7);
        expect(offer.estMin).toBeLessThanOrEqual(min[index] * 1.3);
        if (offer.tier === 'SSS') expect(offer.estMax).toBeNull();
        else {
          expect(offer.estMax).toBeGreaterThanOrEqual(max[index] * 0.7);
          expect(offer.estMax).toBeLessThanOrEqual(max[index] * 1.3);
        }
      }
    }
  });

  it('consumes one ticket per refresh, clears selection, and rejects stale offers and empty tickets', () => {
    const s = createSession(17);
    expect(s.board).toHaveLength(3);
    expect(s.company.refreshTickets).toBe(0);
    s.company.refreshTickets = 3;
    const stale = s.board[0];
    expect(selectOffer(s, stale.id)).toBe(true);
    expect(refreshBoard(s)).toBe(true);
    expect(s.company.refreshTickets).toBe(2);
    expect(s.selectedOfferId).toBeNull();
    expect(launch(s, stale.id)).toBe(false);
    expect(refreshBoard(s)).toBe(true);
    expect(refreshBoard(s)).toBe(true);
    const current = s.board;
    expect(refreshBoard(s)).toBe(false);
    expect(s.company.refreshTickets).toBe(0);
    expect(s.board).toBe(current);
  });

  it.each(['success', 'failure'] as const)(
    'charges the exact displayed fee, accounts for it in %s, and refreshes for free on return',
    outcome => {
      const s = createSession(17);
      s.company.profile.merit = 25000;
      s.company.refreshTickets = 3;
      expect(refreshBoard(s)).toBe(true);
      expect(s.board).toHaveLength(5);
      const [offer] = s.board;
      const original = s.company.money;
      s.company.money = offer.fee - 1;
      expect(selectOffer(s, offer.id)).toBe(false);
      s.company.money = original;
      expect(selectOffer(s, offer.id)).toBe(true);
      s.company.money = offer.fee - 1;
      expect(launch(s, offer.id)).toBe(false);
      s.company.money = original;
      expect(launch(s, offer.id)).toBe(true);
      expect(s.company.money).toBe(original - offer.fee);
      if (outcome === 'failure') abortDive(s);
      else { s.dive.phase = 'success'; finishDive(s); }
      expect(s.settlement).toMatchObject({ outcome, fee: offer.fee, net: -offer.fee });
      expect(returnToBase(s)).toBe(true);
      expect(s.board[0].id).not.toBe(offer.id);
      expect(publicSession(s)).toMatchObject({ board: s.board, selectedOfferId: null, refreshTickets: 2 });
    },
  );

  it('restores the paid fee and unused supplies when the scene cannot start', () => {
    const s = createSession(17);
    s.company.profile.merit = 25000;
    s.company.kits = 1;
    s.company.refreshTickets = 1;
    refreshBoard(s);
    const { money, dives } = s.company;
    const [offer] = s.board;
    selectOffer(s, offer.id);
    expect(launch(s, offer.id)).toBe(true);
    expect(cancelFailedLaunch(s)).toBe(true);
    expect(s.screen).toBe('base');
    expect(s.company).toMatchObject({ money, dives, kits: 1 });
    expect(s.board[0]).toEqual(offer);
    expect(cancelFailedLaunch(s)).toBe(false);
  });

  it('preserves ticket count and the active board across reloads and migrates a v1 save', () => {
    const s = createSession(17);
    s.company.profile.merit = 285000;
    s.company.refreshTickets = 3;
    refreshBoard(s);
    const save = toSave(s, true);
    expect(save.version).toBe(SAVE_VERSION);
    const loaded = createSession(17);
    expect(applySave(loaded, save)).toMatchObject({ refreshTickets: 2 });
    expect(loaded.board).toEqual(s.board);
    const { refreshTickets: _tickets, boardSeed: _seed, profile: _profile, ...legacy } = save;
    legacy.sold = 285000;
    expect(applySave(loaded, legacy)).toMatchObject({ refreshTickets: 0 });
    expect(loaded.board).toHaveLength(6);
  });
});
