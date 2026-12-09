import { ARSENAL as A, type LabTool } from '../data/combat-arsenal.ts';
import type { Point } from '../data/ship.ts';
import type { SoundId } from '../data/sounds.ts';
import { shielded, type CombatSandbox, type LabEvent } from '../logic/combat-sandbox.ts';
import type { ArenaSandbox, MonsterPhase } from '../logic/monster-arena.ts';

export type CombatAudioCommand =
  | { kind: 'ui'; id: SoundId; rate?: number }
  | { kind: 'spatial'; id: SoundId; pos: Point; volume?: number; rate?: number }
  | { kind: 'loop'; key: string; id: SoundId | null; spatial?: boolean; pos?: Point; volume?: number };

const SWITCH_UP_DELAY = 0.055;
const LOOP_KEYS = ['lance-charge', 'saw', 'repair'] as const;

const copyPoint = (p: Point): Point => [p[0], p[1], p[2]];
const dist3 = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

interface TrackedProjectile {
  kind: 'harpoon' | 'mine';
  flying: boolean;
}

export function createCombatAudioTracker() {
  let lastSandbox: CombatSandbox | ArenaSandbox | null = null;
  let lastTime = 0;
  let lastSwitchedAt = -1;
  let lastHand: CombatSandbox['hand'] | null = null;
  let lastTool: LabTool | null = null;
  let switchUpRemaining = 0;
  let lastEmptySwingAt = -1;
  let wasCharging = false;
  let lastReloadLeft = 0;
  let lastReloadTool: LabTool | null = null;
  let wasSawing = false;
  let activeSawLoop: SoundId | null = null;
  let wasOverheated = false;
  let wasRepairing = false;
  let lastHarpoonTotal = 0;
  let lastEventId = 0;

  const projectiles = new Map<number, TrackedProjectile>();
  const targetHp = new Map<string, number>();
  const deadMonsterIds = new Set<string>();
  const monsterPhases = new Map<string, MonsterPhase>();

  function stopAllLoops(commands: CombatAudioCommand[]): void {
    for (const key of LOOP_KEYS) {
      commands.push({ kind: 'loop', key, id: null });
    }
  }

  function clearState(): void {
    lastSandbox = null;
    lastTime = 0;
    lastSwitchedAt = -1;
    lastHand = null;
    lastTool = null;
    switchUpRemaining = 0;
    lastEmptySwingAt = -1;
    wasCharging = false;
    lastReloadLeft = 0;
    lastReloadTool = null;
    wasSawing = false;
    activeSawLoop = null;
    wasOverheated = false;
    wasRepairing = false;
    lastHarpoonTotal = 0;
    lastEventId = 0;
    projectiles.clear();
    targetHp.clear();
    deadMonsterIds.clear();
    monsterPhases.clear();
  }

  function baselineSandbox(sandbox: CombatSandbox | ArenaSandbox, dt: number): void {
    lastSandbox = sandbox;
    lastTime = sandbox.time;
    lastHarpoonTotal = sandbox.loaded + sandbox.reserve;

    // Attach mid-session without replaying historical events or initial zero-state transitions.
    if (sandbox.time <= dt + 1e-6) {
      if (sandbox.time === 0) {
        lastSwitchedAt = sandbox.switchedAt;
        lastHand = sandbox.hand;
        lastTool = sandbox.tool;
      } else {
        lastSwitchedAt = 0;
        lastTime = 0;
        lastHand = null;
        lastTool = null;
      }
      lastEmptySwingAt = -1;
      lastEventId = 0;
      return;
    }

    lastSwitchedAt = sandbox.switchedAt;
    lastHand = sandbox.hand;
    lastTool = sandbox.tool;
    lastEmptySwingAt = sandbox.emptySwingAt;
    wasCharging = sandbox.charging;
    lastReloadLeft = sandbox.reloadLeft;
    lastReloadTool = sandbox.reloadLeft > 0 ? sandbox.tool : null;
    wasSawing = sandbox.sawing;
    wasOverheated = sandbox.overheated;
    wasRepairing = sandbox.repairing;

    for (const e of sandbox.events) {
      if (e.at < sandbox.time - dt - 1e-6) lastEventId = Math.max(lastEventId, e.id);
    }
    for (const p of sandbox.projectiles) {
      if (!p.flying && p.age > dt + 1e-6) {
        projectiles.set(p.id, { kind: p.kind, flying: p.flying });
      }
    }
    for (const t of sandbox.targets) {
      targetHp.set(t.id, t.hp);
      if (t.monster) {
        if (t.hp <= 0 && t.monster.deathTime > dt + 1e-6) deadMonsterIds.add(t.id);
        if (t.monster.phaseTime > dt + 1e-6) monsterPhases.set(t.id, t.monster.phase);
      }
    }
  }

  function step(dt: number, sandbox: CombatSandbox | ArenaSandbox | null, active: boolean): CombatAudioCommand[] {
    const commands: CombatAudioCommand[] = [];
    if (!active || !sandbox) {
      if (lastSandbox !== null) {
        stopAllLoops(commands);
        clearState();
      }
      return commands;
    }

    if (lastSandbox !== null && (sandbox !== lastSandbox || sandbox.time < lastTime)) {
      stopAllLoops(commands);
      clearState();
    }

    if (lastSandbox === null) {
      baselineSandbox(sandbox, dt);
    }

    // Tick pending tool-switch-up timer before checking for a new switch so back-to-back switches reset it.
    if (switchUpRemaining > 0) {
      switchUpRemaining -= dt;
      if (switchUpRemaining <= 1e-6) {
        switchUpRemaining = 0;
        commands.push({ kind: 'ui', id: 'tool-switch-up' });
      }
    }

    const handOrToolChanged = lastHand !== null
      && (sandbox.hand !== lastHand || (sandbox.hand === 'weapon' && sandbox.tool !== lastTool));
    const switchedAtAdvanced = sandbox.switchedAt !== lastSwitchedAt && lastSwitchedAt >= 0 && sandbox.time > lastTime;
    if (handOrToolChanged || switchedAtAdvanced) {
      commands.push({ kind: 'ui', id: 'tool-switch-down' });
      switchUpRemaining = SWITCH_UP_DELAY;
    }
    lastSwitchedAt = sandbox.switchedAt;
    lastHand = sandbox.hand;
    lastTool = sandbox.tool;

    if (sandbox.emptySwingAt >= 0 && sandbox.emptySwingAt !== lastEmptySwingAt) {
      commands.push({ kind: 'ui', id: 'melee-swing' });
    }
    lastEmptySwingAt = sandbox.emptySwingAt;

    const newEvents: LabEvent[] = [];
    for (const e of sandbox.events) {
      if (e.id > lastEventId) newEvents.push(e);
    }
    if (newEvents.length > 0) {
      lastEventId = newEvents[newEvents.length - 1].id;
    }

    const hasHarpoonHit = newEvents.some(e => e.kind === 'hit' && e.source === 'harpoon');
    const hasShotgunKnockback = newEvents.some(
      e => e.kind === 'hit' && e.source === 'shotgun' && (e.heavy || dist3(sandbox.position, e.pos) <= A.shotgun.fullRange + 0.5),
    );

    if (sandbox.charging && !wasCharging) {
      commands.push({ kind: 'loop', key: 'lance-charge', id: 'lance-charge-loop' });
    } else if (!sandbox.charging && wasCharging) {
      commands.push({ kind: 'loop', key: 'lance-charge', id: null });
    }
    wasCharging = sandbox.charging;

    if (sandbox.reloadLeft > 0 && (lastReloadLeft <= 0 || sandbox.tool !== lastReloadTool)) {
      if (sandbox.tool === 'harpoon') commands.push({ kind: 'ui', id: 'harpoon-reload' });
      else if (sandbox.tool === 'shotgun') commands.push({ kind: 'ui', id: 'shotgun-reload' });
    }
    lastReloadLeft = sandbox.reloadLeft;
    lastReloadTool = sandbox.reloadLeft > 0 ? sandbox.tool : null;

    if (sandbox.sawing && !wasSawing) {
      commands.push({ kind: 'ui', id: 'saw-start' });
    }
    let desiredSawLoop: SoundId | null = null;
    if (sandbox.sawing) {
      if (sandbox.sawTargets.some(t => shielded(t))) desiredSawLoop = 'saw-cut-shell-loop';
      else if (sandbox.sawTargets.length > 0) desiredSawLoop = 'saw-cut-flesh-loop';
      else desiredSawLoop = 'saw-idle-loop';
    }
    if (sandbox.overheated && !wasOverheated) {
      commands.push({ kind: 'ui', id: 'saw-overheat' });
      if (activeSawLoop !== null || wasSawing) {
        commands.push({ kind: 'loop', key: 'saw', id: null });
      }
      activeSawLoop = null;
    } else if (desiredSawLoop !== activeSawLoop) {
      commands.push({ kind: 'loop', key: 'saw', id: desiredSawLoop });
      activeSawLoop = desiredSawLoop;
    }
    wasSawing = sandbox.sawing;
    wasOverheated = sandbox.overheated;

    let stoppedRepairLoop = false;
    if (sandbox.repairing && !wasRepairing) {
      commands.push({ kind: 'ui', id: 'repair-start' });
      commands.push({ kind: 'loop', key: 'repair', id: 'repair-loop' });
    } else if (!sandbox.repairing && wasRepairing) {
      commands.push({ kind: 'loop', key: 'repair', id: null });
      stoppedRepairLoop = true;
    }
    wasRepairing = sandbox.repairing;

    // Detect monster deaths by target hp transition first so hit/death events never double-fire.
    const seenTargetIds = new Set<string>();
    const diedPositionsThisTick: Point[] = [];
    for (const t of sandbox.targets) {
      seenTargetIds.add(t.id);
      const prevHp = targetHp.get(t.id);
      targetHp.set(t.id, t.hp);
      if (!t.monster) continue;
      if (t.hp > 0) {
        deadMonsterIds.delete(t.id);
      } else if (!deadMonsterIds.has(t.id) && (prevHp === undefined ? t.monster.deathTime <= dt + 1e-6 : prevHp > 0)) {
        deadMonsterIds.add(t.id);
        const pos = copyPoint(t.pos);
        diedPositionsThisTick.push(pos);
        commands.push({ kind: 'spatial', id: 'monster-death', pos, volume: 1 });
      }
    }
    for (const id of targetHp.keys()) {
      if (!seenTargetIds.has(id)) {
        targetHp.delete(id);
        deadMonsterIds.delete(id);
      }
    }

    const isDeathAlreadyHandled = (pos: Point): boolean => {
      if (diedPositionsThisTick.some(p => dist3(p, pos) <= 1.0)) return true;
      return sandbox.targets.some(t => t.monster && deadMonsterIds.has(t.id) && dist3(t.pos, pos) <= 1.0);
    };

    for (const e of newEvents) {
      switch (e.kind) {
        case 'swing':
          commands.push({ kind: 'ui', id: 'melee-swing' });
          break;
        case 'stab':
          commands.push({ kind: 'ui', id: 'lance-stab' });
          break;
        case 'thrust':
          commands.push({ kind: 'ui', id: 'lance-thrust' });
          break;
        case 'dash':
          commands.push({ kind: 'ui', id: 'move-dash' });
          break;
        case 'harpoon':
          commands.push({ kind: 'ui', id: 'harpoon-fire' });
          break;
        case 'shotgun':
          commands.push({ kind: 'ui', id: 'shotgun-fire' });
          if (hasShotgunKnockback) commands.push({ kind: 'ui', id: 'shotgun-knockback' });
          break;
        case 'throw':
          commands.push({ kind: 'ui', id: 'mine-throw' });
          break;
        case 'blast':
          commands.push({ kind: 'spatial', id: 'mine-blast', pos: copyPoint(e.pos), volume: 1 });
          break;
        case 'hit':
          commands.push({ kind: 'spatial', id: e.shielded ? 'hit-shell' : 'hit-flesh', pos: copyPoint(e.pos), volume: 1 });
          if (e.kill && !isDeathAlreadyHandled(e.pos)) {
            const pos = copyPoint(e.pos);
            diedPositionsThisTick.push(pos);
            commands.push({ kind: 'spatial', id: 'monster-death', pos, volume: 1 });
          }
          break;
        case 'break':
          commands.push({ kind: 'spatial', id: 'hit-shield-break', pos: copyPoint(e.pos), volume: 1 });
          break;
        case 'heal':
          if (!stoppedRepairLoop) {
            commands.push({ kind: 'loop', key: 'repair', id: null });
            stoppedRepairLoop = true;
          }
          commands.push({ kind: 'ui', id: 'repair-done' });
          break;
        case 'playerHit':
          commands.push({ kind: 'ui', id: 'player-hurt' });
          break;
        case 'bolt':
          commands.push({ kind: 'spatial', id: 'mon-eel-discharge', pos: copyPoint(e.pos), volume: 1 });
          break;
        case 'monsterStrike':
          if (e.monster === 'drowned') {
            commands.push({ kind: 'spatial', id: 'mon-drowned-scratch', pos: copyPoint(e.pos), volume: 1 });
          } else if (e.monster === 'spider') {
            commands.push({ kind: 'spatial', id: 'mon-spider-bite', pos: copyPoint(e.pos), volume: 1 });
          } else if (e.monster === 'juggernaut') {
            commands.push({ kind: 'spatial', id: 'mon-juggernaut-slam', pos: copyPoint(e.pos), volume: 1 });
          }
          break;
        case 'death':
          if (!isDeathAlreadyHandled(e.pos)) {
            const pos = copyPoint(e.pos);
            diedPositionsThisTick.push(pos);
            commands.push({ kind: 'spatial', id: 'monster-death', pos, volume: 1 });
          }
          break;
      }
    }

    if ('arena' in sandbox) {
      const seenMonsters = new Set<string>();
      for (const t of sandbox.targets) {
        if (!t.monster) continue;
        seenMonsters.add(t.id);
        const m = t.monster;
        const prevPhase = monsterPhases.get(t.id);
        if (t.hp > 0 && m.phase !== 'dead') {
          if (
            m.kind === 'eel'
            && m.phase === 'windup'
            && (prevPhase !== undefined ? prevPhase !== 'windup' : m.phaseTime <= dt + 1e-6)
          ) {
            commands.push({ kind: 'spatial', id: 'mon-eel-charge', pos: copyPoint(t.pos), volume: 1 });
          }
          if (
            m.kind === 'spider'
            && (m.phase === 'windup' || m.phase === 'leap')
            && (prevPhase !== undefined ? prevPhase !== m.phase : m.phaseTime <= dt + 1e-6)
          ) {
            commands.push({ kind: 'spatial', id: 'mon-spider-scrape', pos: copyPoint(t.pos), volume: 1 });
          }
        }
        monsterPhases.set(t.id, m.phase);
      }
      for (const id of monsterPhases.keys()) {
        if (!seenMonsters.has(id)) monsterPhases.delete(id);
      }
    }

    const currentProjectileIds = new Set<number>();
    for (const p of sandbox.projectiles) {
      currentProjectileIds.add(p.id);
      const prev = projectiles.get(p.id);
      if (p.kind === 'harpoon') {
        const justStopped = prev ? (prev.flying && !p.flying) : (!p.flying && p.age <= dt + 1e-6);
        if (justStopped && !p.target && !hasHarpoonHit) {
          commands.push({ kind: 'spatial', id: 'harpoon-stick', pos: copyPoint(p.pos), volume: 1 });
        }
      }
      projectiles.set(p.id, { kind: p.kind, flying: p.flying });
    }
    let retrievedHarpoon = false;
    const harpoonTotal = sandbox.loaded + sandbox.reserve;
    for (const [id, prev] of projectiles) {
      if (currentProjectileIds.has(id)) continue;
      if (prev.kind === 'harpoon' && !prev.flying && harpoonTotal > lastHarpoonTotal && sandbox.time > lastTime) {
        retrievedHarpoon = true;
      }
      projectiles.delete(id);
    }
    if (retrievedHarpoon) {
      commands.push({ kind: 'ui', id: 'harpoon-retrieve' });
    }
    lastHarpoonTotal = harpoonTotal;

    lastTime = sandbox.time;
    return commands;
  }

  function reset(): CombatAudioCommand[] {
    const commands: CombatAudioCommand[] = [];
    stopAllLoops(commands);
    clearState();
    return commands;
  }

  return { step, reset };
}
