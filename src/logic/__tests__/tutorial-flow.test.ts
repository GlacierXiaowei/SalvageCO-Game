import { describe, expect, it } from 'vitest';
import { TUNING } from '../../data/config.ts';
import { TUTORIAL_CHECKPOINT, TUTORIAL_SUB } from '../../data/tutorial-ship.ts';
import { createTutorialGates, dropItem, stepDive, targetAt } from '../dive.ts';
import { EQUIPMENT_DURABILITY, equipmentView } from '../equipment-bay.ts';
import { createRng, rollKind } from '../loot.ts';
import { publicSession } from '../projection.ts';
import { applySave, parseSave, toSave } from '../save.ts';
import { createNewGame, createSession, finishDive, launch, refreshBoard, returnToBase, selectOffer, setSkipTutorial } from '../session.ts';
import { createTutorialArena, createTutorialSceneState, spawnTutorialCrab, startTutorialCheckpoint, stepTutorialScene, tutorialWaveState } from '../tutorial-scene.ts';

describe('formal tutorial', () => {
  it.each(['normal', 'fast'] as const)('opens %s at the approved balance and only damages gear for the tutorial', mode => {
    const guided = createNewGame(1, mode);
    expect(guided.company.money).toBe(580_000);
    expect(guided.company.refreshTickets).toBe(0);
    expect(guided.company.equipment.durability).toEqual({ suit: 20, helmet: 20, oxygen: 15 });
    expect(equipmentView(guided.company).repairCost).toBe(450);
    const skipped = createNewGame(1, mode, true);
    expect(skipped.company.money).toBe(580_000);
    expect(skipped.company.equipment.durability).toEqual(EQUIPMENT_DURABILITY);
    expect(publicSession(skipped).tutorialFlow).toMatchObject({ active: false, skipTutorial: true, stepPhase: 'done' });
    expect(toSave(skipped).tutorialDone).toBe(true);
  });

  function signedTutorial() {
    const session = createNewGame(1, 'fast');
    expect(selectOffer(session, session.board[1].id)).toBe(true);
    expect(launch(session, session.board[1].id)).toBe(true);
    expect(session.tutorialPhase).toBe('underwater');
    return session;
  }

  it('keeps three identical free contracts until tutorial extraction, then awards official merit', () => {
    const session = createNewGame(1, 'fast');
    const cards = session.board.map(({ id, ...card }) => card);
    expect(cards).toHaveLength(3);
    expect(cards[0]).toMatchObject({
      title: '新手关卡', client: '海域管理集团外包部', tier: 'C', fee: 0, estMin: 35_400, estMax: 35_400, outputs: ['porcelain'],
    });
    expect(cards).toEqual([cards[0], cards[0], cards[0]]);
    session.company.refreshTickets = 1;
    expect(refreshBoard(session)).toBe(false);
    expect(session.company.refreshTickets).toBe(1);
    const diveSession = signedTutorial();
    diveSession.dive.bag.items = rollKind('bronze', createRng(TUNING.seed));
    diveSession.dive.phase = 'success';
    expect(finishDive(diveSession)?.sales).toBe(35_400);
    expect(diveSession.company.profile.merit).toBe(1_390_400);
    expect(returnToBase(diveSession)).toBe(true);
    expect(diveSession.board.some(o => o.tier === 'S')).toBe(true);
    expect(diveSession.tutorialPhase).toBe('lobby_outro');
  });

  it('skips underwater without settlement, preserves the recovered loot and saves the preference', () => {
    const session = signedTutorial();
    const { money, equipment, profile } = session.company;
    const carried = [...equipment.carried];
    session.dive.bag.items = rollKind('bronze', createRng(TUNING.seed));
    expect(setSkipTutorial(session, true)).toBe(true);
    expect(session.screen).toBe('base');
    expect(session.settlement).toBeNull();
    expect(session.company.money).toBe(money);
    expect(session.company.dives).toBe(0);
    expect(profile.merit).toBe(1_355_000);
    expect(equipment.carried).toEqual(carried);
    expect(equipment.loot[0]).toMatchObject({ id: 'porcelain', antique: true, value: 35_400 });
    const restored = createSession(1);
    expect(applySave(restored, toSave(session))).toMatchObject({ skipTutorial: true, tutorialDone: true });
    const { skipTutorial, ...legacy } = toSave(session);
    expect(parseSave(legacy)?.skipTutorial).toBe(false);
  });

  it('blocks F and manual discard until explicitly opened', () => {
    const { dive } = signedTutorial();
    const here = TUTORIAL_SUB.extraction;
    dive.extractionPoint = here;
    dive.tutorialGates = createTutorialGates();
    dive.bag.items = rollKind('bronze', createRng(TUNING.seed));
    stepDive(dive, 0, here, targetAt(dive, here, 0, 0), true, true);
    expect(dive.phase).toBe('playing');
    expect(dropItem(dive, 0, here)).toBeNull();
    expect(dive.bag.items).toHaveLength(1);
    dive.tutorialGates.allowDiscard = true;
    expect(dropItem(dive, 0, here)?.id).toBe('porcelain');
    dive.tutorialGates.allowExtract = true;
    stepDive(dive, 0, here, targetAt(dive, here, 0, 0), true, true);
    expect(dive.phase).toBe('success');
  });

  it('reopens at wave one past W2 and waits for the crab command after wave two', () => {
    const scene = createTutorialSceneState();
    const arena = createTutorialArena(scene);
    startTutorialCheckpoint(scene, arena);
    expect(arena.position).toEqual(TUTORIAL_CHECKPOINT);
    expect(scene.gates).toEqual({ W1: true, W2: true, W3: false });
    expect(tutorialWaveState(scene.encounter)).toBe('wave1');
    const kill = () => arena.targets.filter(t => t.monster).forEach(t => t.hp = 0);
    const step = (dt: number) => stepTutorialScene(scene, arena.position, arena, dt, { pauseBeforeCrab: true });
    expect(spawnTutorialCrab(scene, arena)).toBe(false);
    kill(); step(0); step(1);
    expect(tutorialWaveState(scene.encounter)).toBe('wave2');
    kill(); step(0); step(30);
    expect(tutorialWaveState(scene.encounter)).toBe('waiting_crab_brief');
    expect(spawnTutorialCrab(scene, arena)).toBe(true);
    expect(tutorialWaveState(scene.encounter)).toBe('wave3');
    kill(); step(0);
    expect(scene.gates.W3).toBe(true);
  });
});
