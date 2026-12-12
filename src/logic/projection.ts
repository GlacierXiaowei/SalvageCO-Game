import { packReserve } from './shell-packs.ts';
import { ARSENAL } from '../data/combat-arsenal.ts';
import { weaponProgress } from './combat-sandbox.ts';
import { COMBAT, CONTRACTS, CONTRACT_ORDER, ECONOMY, ITEMS, STAMINA, UPGRADES, type ContractId, type UpgradeId } from '../data/config.ts';
import { createTutorialSignals, type Dive, type TutorialSignals } from './dive.ts';
import type { GameMode } from './game-mode.ts';
import type { TutorialWaypointStage, TutorialWaveState } from './tutorial-scene.ts';
import { contractMerit, diverProfileView } from './diver-profile.ts';
import { canTake, isUnlocked, upgradePrice, upgradeValue } from './economy.ts';
import { carriedToolView, equipmentLimits, equipmentView } from './equipment-bay.ts';
import { isGogglesSlot } from './consumable-slots.ts';
import { bagKg, bagValue } from './inventory.ts';
import { faceValue, type Loot } from './loot.ts';
import { canEditSkipTutorial, type Session, type TutorialStepPhase } from './session.ts';
import { TREASURE_SKINS, treasureDrawAvailability } from './treasure-gacha.ts';

/** 界面可见的一件物品：只有表面估价，没有隐藏的鉴定倍率。 */
export type PublicItem = { id: Loot['id']; antique: boolean; price: number; kg: number };
const publicItem = (loot: Loot): PublicItem =>
  ({ id: loot.id, antique: loot.antique, price: faceValue(loot), kg: ITEMS[loot.id].kg });

/**
 * 发给界面和只读投影的状态。这里是唯一的出口：
 * 未开启容器的内容、古董的隐藏鉴定倍率都不能从这里漏出去（GDD §6.2、§6.4）。
 */
export function publicDive(dive: Dive) {
  const c = dive.combat;
  const bar = weaponProgress(c);
  return {
    seed: dive.seed, contract: dive.contract, oxygen: dive.oxygen, phase: dive.phase, failure: dive.failure,
    enteredWater: dive.enteredWater, full: dive.full,
    hasNightVision: dive.hasNightVision,
    nightVisionActive: dive.nightVisionActive,
    nightVisionRatio: dive.maxNightVisionSeconds > 0 ? Math.min(1, dive.nightVisionSeconds / dive.maxNightVisionSeconds) : 0,
    target: dive.target ? { ...dive.target } : null,
    ...(dive.redDoors.length ? {
      redDoors: dive.redDoors.map(door => ({ id: door.id, locked: door.locked, opening: { ...door.opening } })),
      redDoorPrompt: dive.redDoorPrompt,
    } : {}),
    selectedPickupUid: dive.selectedPickupUid,
    ...(dive.nearbyPickupUids ? { nearbyPickupUids: [...dive.nearbyPickupUids] } : {}),
    stamina: dive.stamina, staminaMax: STAMINA.max, exhausted: dive.exhausted,
    surge: c.surgeCooldown === null ? null : {
      charges: c.charges, progress: c.recharging / c.surgeCooldown,
    },
    durability: dive.durability, maxDurability: dive.maxDurability, capacityKg: dive.capacityKg,
    notice: dive.notice ? { dropped: { ...dive.notice.dropped, price: faceValue(dive.notice.dropped) },
      taken: { ...dive.notice.taken, price: faceValue(dive.notice.taken) } } : null,
    // 道具栏状态。怪物的位置和诱饵不在这里：鮟鱇靠的就是玩家看不出它是怪（GDD §12.4）。
    tool: c.tool, loaded: c.loaded > 0, reloading: c.reloadLeft > 0, spears: c.loaded + c.reserve,
    harpoonMag: c.loaded, harpoonReserve: c.reserve,
    shotgunMag: c.shotgunLoaded, shotgunReserve: c.shotgunReserve + packReserve(c.ammoSlots),
    shotgunAmmo: c.shotgunLoaded + c.shotgunReserve, mines: c.mines, sawRatio: c.sawSeconds / ARSENAL.saw.seconds,
    harpoonReloadRatio: c.tool === 'harpoon' && c.reloadLeft > 0 ? 1 - c.reloadLeft / ARSENAL.harpoon.reload : Number(c.loaded > 0),
    safe: c.safe,
    ...(c.charging ? { spearCharge: c.charge } : {}),
    ...(bar ? { diveToolProgress: { label: bar.label, ratio: bar.progress, recovering: bar.tone === 'white' } } : {}),
    kits: dive.combat.kits, hits: dive.combat.hits, activeSlot: dive.activeSlot,
    hurtAt: c.hurtAt, markAt: c.markAt, mark: c.mark, combatTime: c.time, surgeCharges: c.charges,
    loadout: dive.loadout?.map(key => key === null ? null : carriedToolView(key, isGogglesSlot(key)
      ? { id: 'goggles', seconds: dive.nightVisionSeconds } : dive.slotInstances?.[key])) ?? null,
    bag: { items: dive.bag.items.map(publicItem) }, kg: bagKg(dive.bag), value: bagValue(dive.bag),
    safetyBox: dive.safetyBox ? { item: dive.safetyBox.item ? publicItem(dive.safetyBox.item) : null } : null,
    containers: dive.containers.map(c => ({ id: c.id, kind: c.kind, pos: [...c.pos], level: c.level, zone: c.zone,
      test: c.test, opening: { ...c.opening }, lid: c.lid })),
    ground: dive.ground.filter(i => !i.taken).map(i => ({ uid: i.uid, pos: [...i.pos], ...publicItem(i) })),
  };
}

export function publicCompany(session: Session) {
  const { company } = session;
  return {
    money: company.money, loan: company.loan, sold: company.sold, dives: company.dives,
    repaySteps: [...ECONOMY.repaySteps],
    equipment: equipmentView(company),
    profile: diverProfileView(company.profile, company.dives),
    upgrades: (Object.keys(UPGRADES) as UpgradeId[]).map(id => {
      const price = upgradePrice(company, id), level = company.upgrades[id];
      return { id, level, maxLevel: UPGRADES[id].levels.length - 1, value: upgradeValue(company, id),
        next: UPGRADES[id].levels[level + 1] ?? null, price, affordable: price !== null && company.money >= price };
    }),
    kits: { count: company.kits, max: COMBAT.repairKit.carryMax, price: COMBAT.repairKit.price, restore: COMBAT.repairKit.restore,
      affordable: company.kits < COMBAT.repairKit.carryMax && company.money >= COMBAT.repairKit.price },
    contracts: CONTRACT_ORDER.map((id: ContractId) => ({ id, fee: CONTRACTS[id].fee, unlocked: isUnlocked(company, id),
      affordable: canTake(company, id), unlockAt: contractMerit(id) })),
  };
}

export type TutorialFlowSnapshot = {
  active: boolean; mode: GameMode; skipTutorial: boolean; canEditSkipTutorial: boolean; isTutorialDive: boolean; stepPhase: TutorialStepPhase;
  diveAttempt: number; deathCheckpointActive: boolean; extractUnlocked: boolean;
  waypointStage: TutorialWaypointStage; waveState: TutorialWaveState;
  chestLooted: boolean; inSafeRoom: boolean; activeSlotTool: string | null;
  signals: TutorialSignals;
};

type TutorialDiveProjection = Pick<TutorialFlowSnapshot, 'diveAttempt' | 'waypointStage' | 'waveState' | 'signals'>;

export function publicSession(session: Session, tutorial?: TutorialDiveProjection) {
  const s = session.settlement;
  const meritAfter = session.company.profile.merit;
  const treasure = session.company.treasure;
  const batch = session.lastTreasureBatch;
  const lightMax = equipmentLimits(session.company).lightSeconds;
  const isTutorialDive = session.tutorialPhase === 'underwater' && session.screen === 'dive';
  const dive = session.dive;
  const gates = isTutorialDive ? dive.tutorialGates : undefined;
  const activeSlotKey = isTutorialDive ? dive.loadout?.[dive.activeSlot] : null;
  const canEditSkip = canEditSkipTutorial(session);
  const tutorialFlow: TutorialFlowSnapshot = {
    active: session.tutorialPhase !== 'done', mode: session.gameMode,
    skipTutorial: canEditSkip ? session.pendingSkipTutorial : session.skipTutorial, canEditSkipTutorial: canEditSkip,
    isTutorialDive, stepPhase: session.tutorialPhase, diveAttempt: tutorial?.diveAttempt ?? 0,
    deathCheckpointActive: gates?.deathCheckpointActive ?? false, extractUnlocked: gates?.allowExtract ?? false,
    waypointStage: isTutorialDive ? tutorial?.waypointStage ?? 'none' : 'none',
    waveState: isTutorialDive ? tutorial?.waveState ?? 'idle' : 'idle',
    chestLooted: isTutorialDive && dive.bag.items.length > 0,
    inSafeRoom: isTutorialDive && dive.combat.safe,
    activeSlotTool: activeSlotKey ? isGogglesSlot(activeSlotKey) ? 'goggles' : dive.combat.tool : null,
    signals: { ...(tutorial?.signals ?? createTutorialSignals()) },
  };
  return {
    screen: session.screen, panel: session.panel, selected: session.contract, company: publicCompany(session),
    board: session.board.map(offer => ({ ...offer, layers: [...offer.layers], outputs: [...offer.outputs] })),
    selectedOfferId: session.selectedOfferId, refreshTickets: session.company.refreshTickets,
    tutorialFlow,
    potential: { ...session.company.potential },
    lightRatio: lightMax === Infinity ? 1 : Math.min(1, session.dive.lightSeconds / lightMax),
    treasure: { totalDraws: treasure.totalDraws, ownedSkinCount: treasure.ownedSkins.length, totalSkinCount: TREASURE_SKINS.length,
      draws: {
        1: treasureDrawAvailability(session.company.money, treasure.totalDraws, 1),
        10: treasureDrawAvailability(session.company.money, treasure.totalDraws, 10),
      },
      lastBatch: batch ? { ...batch, rewards: batch.rewards.map(reward => ({ ...reward })) } : null },
    // 结算时才揭晓古董的真实价值。
    settlement: s ? { outcome: s.outcome, failure: s.failure, contract: s.contract, sales: s.sales, fee: s.fee,
      meritAfter, meritBefore: Math.max(0, meritAfter - s.sales),
      bill: { ...s.bill }, deferred: s.deferred, net: s.net, items: s.items.map(i => ({ ...i })) } : null,
    ...publicDive(session.dive),
  };
}

export type PublicState = Omit<ReturnType<typeof publicSession>, 'tutorialFlow'> & { tutorialFlow?: TutorialFlowSnapshot };
