import { describe, expect, it } from 'vitest';
import { ARENA_LAYOUT } from '../../data/arena-gallery.ts';
import { ARSENAL as A } from '../../data/combat-arsenal.ts';
import {
  createCombatSandbox,
  hurtPlayer,
  stepCombatSandbox,
  stunPlayer,
  type CombatLabInput,
  type CombatLayout,
  type CombatSandbox,
  type Target,
} from '../combat-sandbox.ts';
import {
  createArena,
  landOnFloor,
  stepMonsterArena,
  type ArenaInput,
  type ArenaSandbox,
} from '../monster-arena.ts';
import { createCombatAudioTracker, type CombatAudioCommand } from '../../view/combat-audio.ts';

const DT = 1 / 60;

const idle = (o: Partial<ArenaInput> = {}): ArenaInput => ({
  forward: 0,
  right: 0,
  up: 0,
  sprint: false,
  yaw: 0,
  pitch: 0,
  held: false,
  pressed: false,
  released: false,
  dash: false,
  reload: false,
  reset: false,
  hurt: false,
  ...o,
} as CombatLabInput);

function makeLayout(targets: CombatLayout['targets'] = [], solids: CombatLayout['solids'] = []): CombatLayout {
  return { spawn: [0, 0, 0], solids, targets };
}

function arenaWith(slot: number, ahead: number, active = false): { s: ArenaSandbox; t: Target } {
  const s = createArena(ARENA_LAYOUT, []);
  stepMonsterArena(s, idle({ spawn: slot, toggleMode: active }), DT);
  const t = s.targets[0];
  const m = t.monster!;
  if (m.kind === 'spider') landOnFloor(t, m);
  t.pos = [s.position[0], t.pos[1], s.position[2] - ahead];
  m.yaw = 0;
  m.fwd = [0, 0, 1];
  return { s, t };
}

const uiIds = (cmds: CombatAudioCommand[]) => cmds.filter(c => c.kind === 'ui').map(c => c.id);
const spatialIds = (cmds: CombatAudioCommand[]) => cmds.filter(c => c.kind === 'spatial').map(c => c.id);
const loops = (cmds: CombatAudioCommand[]) =>
  cmds.filter((c): c is Extract<CombatAudioCommand, { kind: 'loop' }> => c.kind === 'loop');

describe('combat audio tracker', () => {
  it('emits two-stage tool switch down/up after 55ms and resets timer on rapid re-switch', () => {
    const s = createCombatSandbox(makeLayout());
    const tracker = createCombatAudioTracker();
    expect(tracker.step(DT, s, true)).toEqual([]);

    stepCombatSandbox(s, idle({ slot: 2 }), DT);
    expect(tracker.step(DT, s, true)).toEqual([{ kind: 'ui', id: 'tool-switch-down' }]);

    // 30ms later: still within 55ms, re-switch to slot 3 resets timer without premature up.
    stepCombatSandbox(s, idle(), 0.03);
    expect(tracker.step(0.03, s, true)).toEqual([]);

    stepCombatSandbox(s, idle({ slot: 3 }), DT);
    expect(tracker.step(DT, s, true)).toEqual([{ kind: 'ui', id: 'tool-switch-down' }]);

    // 40ms after second switch (< 55ms): still silent; +20ms (>= 55ms): emits tool-switch-up once.
    stepCombatSandbox(s, idle(), 0.04);
    expect(tracker.step(0.04, s, true)).toEqual([]);
    stepCombatSandbox(s, idle(), 0.02);
    expect(tracker.step(0.02, s, true)).toEqual([{ kind: 'ui', id: 'tool-switch-up' }]);
    expect(tracker.step(0.02, s, true)).toEqual([]);

    // T-reset keeps same tool and must not emit switch sound.
    stepCombatSandbox(s, idle({ reset: true }), DT);
    expect(tracker.step(DT, s, true)).toEqual([]);
  });

  it('emits melee-swing for crowbar and empty-hand, and move-dash for E dash', () => {
    const s = createCombatSandbox(makeLayout());
    const tracker = createCombatAudioTracker();
    tracker.step(DT, s, true);

    stepCombatSandbox(s, idle({ pressed: true }), DT);
    expect(uiIds(tracker.step(DT, s, true))).toEqual(['melee-swing']);

    // Empty hand (slot 8 -> undefined); wait past crowbar cooldown before swinging.
    stepCombatSandbox(s, idle({ slot: 8 }), DT);
    expect(uiIds(tracker.step(DT, s, true))).toEqual(['tool-switch-down']);
    stepCombatSandbox(s, idle(), 0.4);
    expect(uiIds(tracker.step(0.4, s, true))).toEqual(['tool-switch-up']);
    stepCombatSandbox(s, idle({ pressed: true }), DT);
    expect(uiIds(tracker.step(DT, s, true))).toEqual(['melee-swing']);

    stepCombatSandbox(s, idle({ dash: true }), DT);
    expect(uiIds(tracker.step(DT, s, true))).toEqual(['move-dash']);
  });

  it('handles steel lance stab, charge loop, thrust, and interrupt', () => {
    const s = createCombatSandbox(makeLayout());
    const tracker = createCombatAudioTracker();
    tracker.step(DT, s, true);

    stepCombatSandbox(s, idle({ slot: 2 }), DT);
    tracker.step(DT, s, true);
    stepCombatSandbox(s, idle(), 0.06);
    tracker.step(0.06, s, true);

    // Quick tap -> stab.
    stepCombatSandbox(s, idle({ pressed: true, held: true }), DT);
    expect(tracker.step(DT, s, true)).toEqual([]);
    stepCombatSandbox(s, idle({ released: true }), DT);
    expect(uiIds(tracker.step(DT, s, true))).toEqual(['lance-stab']);

    // Wait cooldown, then hold past chargeDelay -> charge loop -> release thrust.
    for (let i = 0; i < 45; i++) {
      stepCombatSandbox(s, idle(), DT);
      tracker.step(DT, s, true);
    }
    stepCombatSandbox(s, idle({ pressed: true, held: true }), DT);
    tracker.step(DT, s, true);
    let sawChargeLoop = false;
    for (let i = 0; i < 15; i++) {
      stepCombatSandbox(s, idle({ held: true }), DT);
      const cmds = tracker.step(DT, s, true);
      if (loops(cmds).some(l => l.key === 'lance-charge' && l.id === 'lance-charge-loop')) {
        sawChargeLoop = true;
      }
    }
    expect(sawChargeLoop).toBe(true);

    stepCombatSandbox(s, idle({ released: true }), DT);
    const releaseCmds = tracker.step(DT, s, true);
    expect(loops(releaseCmds)).toEqual([{ kind: 'loop', key: 'lance-charge', id: null }]);
    expect(uiIds(releaseCmds)).toEqual(['lance-thrust']);

    // Wait cooldown, charge again, and interrupt with stun -> stops loop without thrust.
    for (let i = 0; i < 45; i++) {
      stepCombatSandbox(s, idle(), DT);
      tracker.step(DT, s, true);
    }
    stepCombatSandbox(s, idle({ pressed: true, held: true }), DT);
    tracker.step(DT, s, true);
    for (let i = 0; i < 15; i++) {
      stepCombatSandbox(s, idle({ held: true }), DT);
      tracker.step(DT, s, true);
    }
    expect(s.charging).toBe(true);
    stunPlayer(s, 0.5);
    const interruptCmds = tracker.step(DT, s, true);
    expect(interruptCmds).toEqual([{ kind: 'loop', key: 'lance-charge', id: null }]);
  });

  it('transitions hydraulic saw through start, idle, flesh, shell, and overheat stop', () => {
    const s = createCombatSandbox(
      makeLayout([
        { id: 'flesh', pos: [0, 0, -1.2], size: [0.8, 1.8, 0.8], shield: false, movable: false },
        { id: 'crab-dummy', pos: [4, 0, -1.2], size: [0.8, 1.8, 0.8], shield: true, movable: false },
      ]),
    );
    const tracker = createCombatAudioTracker();
    tracker.step(DT, s, true);

    stepCombatSandbox(s, idle({ slot: 5 }), DT);
    tracker.step(DT, s, true);
    stepCombatSandbox(s, idle(), 0.06);
    tracker.step(0.06, s, true);

    // Face +X (open air): start + idle loop.
    stepCombatSandbox(s, idle({ yaw: -Math.PI / 2, held: true }), DT);
    expect(tracker.step(DT, s, true)).toEqual([
      { kind: 'ui', id: 'saw-start' },
      { kind: 'loop', key: 'saw', id: 'saw-idle-loop' },
    ]);

    // Steady-state frame emits nothing.
    stepCombatSandbox(s, idle({ yaw: -Math.PI / 2, held: true }), DT);
    expect(tracker.step(DT, s, true)).toEqual([]);

    // Aim at flesh target (yaw=0 -> -Z): switches to saw-cut-flesh-loop.
    stepCombatSandbox(s, idle({ yaw: 0, held: true }), DT);
    expect(loops(tracker.step(DT, s, true))).toEqual([
      { kind: 'loop', key: 'saw', id: 'saw-cut-flesh-loop' },
    ]);

    // Move next to shielded target and aim at it: switches to saw-cut-shell-loop.
    s.position = [4, 0, 0];
    stepCombatSandbox(s, idle({ yaw: 0, held: true }), DT);
    expect(loops(tracker.step(DT, s, true))).toEqual([
      { kind: 'loop', key: 'saw', id: 'saw-cut-shell-loop' },
    ]);

    // Hold until overheat: emits saw-overheat and stops saw loop once.
    let overheatCmds: CombatAudioCommand[] = [];
    for (let i = 0; i < 300 && !s.overheated; i++) {
      stepCombatSandbox(s, idle({ yaw: 0, held: true }), DT);
      const cmds = tracker.step(DT, s, true);
      if (uiIds(cmds).includes('saw-overheat')) overheatCmds = cmds;
    }
    expect(s.overheated).toBe(true);
    expect(uiIds(overheatCmds)).toContain('saw-overheat');
    expect(loops(overheatCmds)).toEqual([{ kind: 'loop', key: 'saw', id: null }]);
  });

  it('tracks harpoon fire, wall stick, reload, and ground retrieve', () => {
    const s = createCombatSandbox(
      makeLayout([], [{ min: [-2, -2, -3.5], max: [2, 2, -3.0] }]),
    );
    const tracker = createCombatAudioTracker();
    tracker.step(DT, s, true);

    stepCombatSandbox(s, idle({ slot: 3 }), DT);
    tracker.step(DT, s, true);
    stepCombatSandbox(s, idle(), 0.06);
    tracker.step(0.06, s, true);

    stepCombatSandbox(s, idle({ pressed: true }), DT);
    expect(uiIds(tracker.step(DT, s, true))).toEqual(['harpoon-fire']);

    let stuckCmds: CombatAudioCommand[] = [];
    for (let i = 0; i < 30; i++) {
      stepCombatSandbox(s, idle(), DT);
      const cmds = tracker.step(DT, s, true);
      if (spatialIds(cmds).includes('harpoon-stick')) stuckCmds = cmds;
    }
    expect(spatialIds(stuckCmds)).toEqual(['harpoon-stick']);

    // Reload triggers harpoon-reload once.
    stepCombatSandbox(s, idle({ reload: true }), DT);
    expect(uiIds(tracker.step(DT, s, true))).toEqual(['harpoon-reload']);
    for (let i = 0; i < 100; i++) {
      stepCombatSandbox(s, idle(), DT);
      expect(uiIds(tracker.step(DT, s, true))).toEqual([]);
    }

    // Walk toward the stuck harpoon on the wall to retrieve it.
    let retrieved = false;
    for (let i = 0; i < 40; i++) {
      stepCombatSandbox(s, idle({ forward: 1 }), 0.05);
      const cmds = tracker.step(0.05, s, true);
      if (uiIds(cmds).includes('harpoon-retrieve')) {
        retrieved = true;
        break;
      }
    }
    expect(retrieved).toBe(true);
  });

  it('tracks shotgun fire, close knockback punch, miss without knockback, and reload', () => {
    const s = createCombatSandbox(
      makeLayout([
        { id: 't1', pos: [-0.2, 0, -1.8], size: [0.6, 1.8, 0.6], shield: false, movable: false },
        { id: 't2', pos: [0.2, 0, -1.8], size: [0.6, 1.8, 0.6], shield: false, movable: false },
      ]),
    );
    const tracker = createCombatAudioTracker();
    tracker.step(DT, s, true);

    stepCombatSandbox(s, idle({ slot: 4 }), DT);
    tracker.step(DT, s, true);
    stepCombatSandbox(s, idle(), 0.06);
    tracker.step(0.06, s, true);

    // Hit two close targets -> 1 shotgun-fire + 1 shotgun-knockback + 2 hit-flesh.
    stepCombatSandbox(s, idle({ pressed: true }), DT);
    const hitCmds = tracker.step(DT, s, true);
    expect(uiIds(hitCmds)).toEqual(['shotgun-fire', 'shotgun-knockback']);
    expect(spatialIds(hitCmds)).toEqual(['hit-flesh', 'hit-flesh']);

    for (let i = 0; i < 70; i++) {
      stepCombatSandbox(s, idle(), DT);
      tracker.step(DT, s, true);
    }

    // Miss into empty water (+Z) -> shotgun-fire only.
    stepCombatSandbox(s, idle({ yaw: Math.PI, pressed: true }), DT);
    const missCmds = tracker.step(DT, s, true);
    expect(uiIds(missCmds)).toEqual(['shotgun-fire']);
    expect(spatialIds(missCmds)).toEqual([]);

    stepCombatSandbox(s, idle({ reload: true }), DT);
    expect(uiIds(tracker.step(DT, s, true))).toEqual(['shotgun-reload']);
  });

  it('tracks shock mine throw and spatial blast', () => {
    const s = createCombatSandbox(
      makeLayout([{ id: 't1', pos: [0, 0, -3], size: [0.8, 1.8, 0.8], shield: true, movable: false }]),
    );
    const tracker = createCombatAudioTracker();
    tracker.step(DT, s, true);

    stepCombatSandbox(s, idle({ slot: 6 }), DT);
    tracker.step(DT, s, true);
    stepCombatSandbox(s, idle(), 0.06);
    tracker.step(0.06, s, true);

    stepCombatSandbox(s, idle({ pressed: true }), DT);
    tracker.step(DT, s, true);
    let sawThrow = false;
    let sawBlast = false;
    let sawBreak = false;
    for (let i = 0; i < 180; i++) {
      stepCombatSandbox(s, idle(), DT);
      const cmds = tracker.step(DT, s, true);
      if (uiIds(cmds).includes('mine-throw')) sawThrow = true;
      if (spatialIds(cmds).includes('mine-blast')) sawBlast = true;
      if (spatialIds(cmds).includes('hit-shield-break')) sawBreak = true;
    }
    expect(sawThrow).toBe(true);
    expect(sawBlast).toBe(true);
    expect(sawBreak).toBe(true);
  });

  it('tracks repair start, loop, completion, and interruption', () => {
    const s = createCombatSandbox(makeLayout());
    const tracker = createCombatAudioTracker();
    tracker.step(DT, s, true);

    stepCombatSandbox(s, idle({ slot: 7 }), DT);
    tracker.step(DT, s, true);
    stepCombatSandbox(s, idle(), 0.06);
    tracker.step(0.06, s, true);

    // Take damage first so repair can start.
    hurtPlayer(s, 50, [0, 0, -2]);
    expect(uiIds(tracker.step(DT, s, true))).toEqual(['player-hurt']);

    // Start repair -> repair-start + repair-loop.
    stepCombatSandbox(s, idle({ pressed: true }), DT);
    expect(tracker.step(DT, s, true)).toEqual([
      { kind: 'ui', id: 'repair-start' },
      { kind: 'loop', key: 'repair', id: 'repair-loop' },
    ]);

    // Interrupt by moving -> stops repair loop without repair-done.
    stepCombatSandbox(s, idle({ forward: 1 }), DT);
    expect(tracker.step(DT, s, true)).toEqual([
      { kind: 'loop', key: 'repair', id: null },
    ]);

    // Restart and finish full 5s repair -> stops loop once and emits repair-done.
    stepCombatSandbox(s, idle({ pressed: true }), DT);
    expect(uiIds(tracker.step(DT, s, true))).toEqual(['repair-start']);
    let doneCmds: CombatAudioCommand[] = [];
    for (let i = 0; i < Math.ceil(A.repair.time / 0.1) + 2; i++) {
      stepCombatSandbox(s, idle(), 0.1);
      const cmds = tracker.step(0.1, s, true);
      if (uiIds(cmds).includes('repair-done')) doneCmds = cmds;
    }
    expect(uiIds(doneCmds)).toEqual(['repair-done']);
    expect(loops(doneCmds)).toEqual([{ kind: 'loop', key: 'repair', id: null }]);
  });

  it('distinguishes hit-flesh, hit-shell, hit-shield-break, and deduplicates monster-death', () => {
    const { s, t } = arenaWith(4, 1.3, false); // Hermit crab with shield.
    const tracker = createCombatAudioTracker();
    tracker.step(DT, s, true);

    // Crowbar hit on crab shell -> hit-shell once, then wait past crowbar cooldown (0.4s).
    stepMonsterArena(s, idle({ pressed: true }), DT);
    let hitCmds: CombatAudioCommand[] = [];
    for (let i = 0; i < 30; i++) {
      stepMonsterArena(s, idle(), DT);
      const cmds = tracker.step(DT, s, true);
      if (spatialIds(cmds).length) hitCmds = cmds;
    }
    expect(spatialIds(hitCmds)).toEqual(['hit-shell']);

    // Break shield with mine at 8m -> break emits hit-shield-break once, hit emits hit-flesh (shield broke first).
    t.pos = [s.position[0], t.pos[1], s.position[2] - 8];
    stepMonsterArena(s, idle({ slot: 6 }), DT);
    tracker.step(DT, s, true);
    stepMonsterArena(s, idle({ pressed: true }), DT);
    tracker.step(DT, s, true);
    let breakCount = 0;
    for (let i = 0; i < 180 && t.shield; i++) {
      stepMonsterArena(s, idle(), DT);
      const cmds = tracker.step(DT, s, true);
      breakCount += spatialIds(cmds).filter(id => id === 'hit-shield-break').length;
    }
    expect(t.shield).toBe(false);
    expect(breakCount).toBe(1);

    // Kill exposed/unshielded crab with shotgun -> monster-death fires ONCE despite hit.kill + death event + hp<=0.
    stepMonsterArena(s, idle({ slot: 4 }), DT);
    tracker.step(DT, s, true);
    t.pos = [s.position[0], t.pos[1], s.position[2] - 1.8];
    stepMonsterArena(s, idle({ pressed: true }), DT);
    const killCmds = tracker.step(DT, s, true);
    expect(t.hp).toBe(0);
    expect(spatialIds(killCmds).filter(id => id === 'monster-death')).toHaveLength(1);
    expect(spatialIds(killCmds)).toContain('hit-flesh');

    // Subsequent frames must not re-fire monster-death.
    stepMonsterArena(s, idle(), DT);
    expect(spatialIds(tracker.step(DT, s, true))).toEqual([]);
  });

  it('emits spatial monster threat audio for all 5 monster kinds', () => {
    // 1. Drowned scratch
    {
      const { s, t } = arenaWith(1, 0.9, true);
      const tracker = createCombatAudioTracker();
      tracker.step(DT, s, true);
      let scratches = 0;
      for (let i = 0; i < 90; i++) {
        stepMonsterArena(s, idle(), DT);
        scratches += spatialIds(tracker.step(DT, s, true)).filter(id => id === 'mon-drowned-scratch').length;
      }
      expect(t.monster?.kind).toBe('drowned');
      expect(scratches).toBeGreaterThanOrEqual(1);
    }

    // 2. Eel charge (windup) + discharge (bolt)
    {
      const { s, t } = arenaWith(2, 6.5, true);
      const tracker = createCombatAudioTracker();
      tracker.step(DT, s, true);
      let charges = 0;
      let discharges = 0;
      for (let i = 0; i < 180; i++) {
        stepMonsterArena(s, idle(), DT);
        const ids = spatialIds(tracker.step(DT, s, true));
        charges += ids.filter(id => id === 'mon-eel-charge').length;
        discharges += ids.filter(id => id === 'mon-eel-discharge').length;
      }
      expect(t.monster?.kind).toBe('eel');
      expect(charges).toBeGreaterThanOrEqual(1);
      expect(discharges).toBeGreaterThanOrEqual(1);
    }

    // 3. Spider scrape (windup + leap) + bite (monsterStrike)
    {
      const { s, t } = arenaWith(3, 1.0, true);
      const tracker = createCombatAudioTracker();
      tracker.step(DT, s, true);
      let scrapes = 0;
      let bites = 0;
      for (let i = 0; i < 90; i++) {
        stepMonsterArena(s, idle(), DT);
        const ids = spatialIds(tracker.step(DT, s, true));
        scrapes += ids.filter(id => id === 'mon-spider-scrape').length;
        bites += ids.filter(id => id === 'mon-spider-bite').length;
      }
      expect(scrapes).toBeGreaterThanOrEqual(1);
      expect(bites).toBeGreaterThanOrEqual(1);

      // Also verify leap triggers mon-spider-scrape.
      t.monster!.phase = 'leap';
      t.monster!.phaseTime = 0;
      expect(spatialIds(tracker.step(DT, s, true))).toEqual(['mon-spider-scrape']);
    }

    // 4. Juggernaut slam
    {
      const { s } = arenaWith(5, 1.4, true);
      const tracker = createCombatAudioTracker();
      tracker.step(DT, s, true);
      let slams = 0;
      for (let i = 0; i < 150; i++) {
        stepMonsterArena(s, idle(), DT);
        slams += spatialIds(tracker.step(DT, s, true)).filter(id => id === 'mon-juggernaut-slam').length;
      }
      expect(slams).toBeGreaterThanOrEqual(1);
    }

    // 5. Crab melee strike emits no separate monster attack sound.
    {
      const { s } = arenaWith(4, 1.1, true);
      const tracker = createCombatAudioTracker();
      tracker.step(DT, s, true);
      const allSpatial: string[] = [];
      for (let i = 0; i < 120; i++) {
        stepMonsterArena(s, idle(), DT);
        allSpatial.push(...spatialIds(tracker.step(DT, s, true)));
      }
      expect(allSpatial).toEqual([]);
    }
  });

  it('stops all loops and clears state on inactive, sandbox swap, time rewind, or reset()', () => {
    const s1 = createCombatSandbox(makeLayout());
    const tracker = createCombatAudioTracker();
    tracker.step(DT, s1, true);

    stepCombatSandbox(s1, idle({ slot: 5 }), DT);
    tracker.step(DT, s1, true);
    stepCombatSandbox(s1, idle({ held: true }), DT);
    expect(loops(tracker.step(DT, s1, true))).toEqual([{ kind: 'loop', key: 'saw', id: 'saw-idle-loop' }]);

    // Becoming inactive stops all three loops once, then stays silent.
    expect(tracker.step(DT, s1, false)).toEqual([
      { kind: 'loop', key: 'lance-charge', id: null },
      { kind: 'loop', key: 'saw', id: null },
      { kind: 'loop', key: 'repair', id: null },
    ]);
    expect(tracker.step(DT, s1, false)).toEqual([]);

    // Sandbox swap stops all loops and re-baselines.
    const s2 = createCombatSandbox(makeLayout());
    tracker.step(DT, s2, true);
    stepCombatSandbox(s2, idle({ slot: 2 }), DT);
    tracker.step(DT, s2, true);
    const s3 = createCombatSandbox(makeLayout());
    expect(tracker.step(DT, s3, true)).toEqual([
      { kind: 'loop', key: 'lance-charge', id: null },
      { kind: 'loop', key: 'saw', id: null },
      { kind: 'loop', key: 'repair', id: null },
    ]);

    // Time rewind emits loop stops and re-baselines.
    stepCombatSandbox(s3, idle(), 0.2);
    tracker.step(0.2, s3, true);
    s3.time = 0.01;
    expect(tracker.step(DT, s3, true)).toEqual([
      { kind: 'loop', key: 'lance-charge', id: null },
      { kind: 'loop', key: 'saw', id: null },
      { kind: 'loop', key: 'repair', id: null },
    ]);

    expect(tracker.reset()).toEqual([
      { kind: 'loop', key: 'lance-charge', id: null },
      { kind: 'loop', key: 'saw', id: null },
      { kind: 'loop', key: 'repair', id: null },
    ]);
  });
});
