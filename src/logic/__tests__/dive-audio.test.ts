import { describe, expect, it } from 'vitest';
import { RULES } from '../../data/config.ts';
import { RoomParts } from '../../data/room-models.ts';
import { type Point } from '../../data/ship.ts';
import { type Piece } from '../freighter-layout.ts';
import { createDiveAudioTracker } from '../../view/dive-audio.ts';
import { createFreighterStream } from '../../view/freighter-streamer.ts';
import { SOUND_CONTROL_RESOURCE_KEY } from '../../view/sound-view.ts';
import { createDive, damage, dropItem, stepDive } from '../dive.ts';
import { plain } from '../loot.ts';

const HERE: Point = [0, -10, 0];

describe('dive audio tracker', () => {
  it('ignores initial snapshot on registration and resets on inactive or seed change', () => {
    const tracker = createDiveAudioTracker();
    const dive1 = createDive(1, true);
    dive1.bag.items.push(plain('knife'));
    dive1.containers[0].opening.done = true;

    // First active frame registers snapshot silently.
    expect(tracker.step(dive1, true)).toEqual([]);
    expect(tracker.step(dive1, true)).toEqual([]);

    // Becoming inactive resets tracker so re-entering does not replay.
    expect(tracker.step(dive1, false)).toEqual([]);
    dive1.bag.items.push(plain('watch'));
    expect(tracker.step(dive1, true)).toEqual([]);

    // Seed change resets snapshot cleanly.
    const dive2 = createDive(2, true);
    dive2.bag.items.push(plain('ruby'));
    expect(tracker.step(dive2, true)).toEqual([]);
    expect(tracker.step(null, true)).toEqual([]);
  });

  it('distinguishes normal pickup vs rare/antique pickup', () => {
    const tracker = createDiveAudioTracker();
    const dive = createDive(1, true);
    tracker.step(dive, true);

    dive.bag.items.push(plain('chip'));
    expect(tracker.step(dive, true)).toEqual([{ kind: 'ui', id: 'item-pickup' }]);

    dive.bag.items.push(plain('telescope'));
    expect(tracker.step(dive, true)).toEqual([{ kind: 'ui', id: 'item-pickup' }]);

    dive.bag.items.push(plain('amber'));
    expect(tracker.step(dive, true)).toEqual([{ kind: 'ui', id: 'item-pickup-rare' }]);

    dive.bag.items.push(plain('pearl'));
    expect(tracker.step(dive, true)).toEqual([{ kind: 'ui', id: 'item-pickup-rare' }]);

    dive.bag.items.push({ id: 'watch', antique: true, appraisal: 2 });
    expect(tracker.step(dive, true)).toEqual([{ kind: 'ui', id: 'item-pickup-rare' }]);
  });

  it('emits item-drop on explicit drop, swaps without double drop, and ignores rescue bag loss', () => {
    const tracker = createDiveAudioTracker();
    const dive = createDive(1, true);
    // Put rare item at the end and cheapest white item at index 0 to test swap target detection.
    for (let i = 0; i < RULES.slots - 1; i++) dive.bag.items.push(plain('knife'));
    dive.bag.items[0] = plain('chip');
    dive.bag.items.push(plain('telescope'));
    tracker.step(dive, true);

    // Explicit drop emits item-drop.
    expect(dropItem(dive, 0, HERE)).not.toBeNull();
    expect(tracker.step(dive, true)).toEqual([{ kind: 'ui', id: 'item-drop' }]);

    // Re-fill bag to full, then swap cheapest (index 0: chip) for rare amber via stepDive.
    dive.bag.items.unshift(plain('chip'));
    tracker.step(dive, true);
    dive.ground.push({ ...plain('amber'), uid: 'ground-amber', pos: [HERE[0], HERE[1], HERE[2] - 0.5], taken: false });
    stepDive(dive, 1 / 60, HERE, null, false, true);
    expect(dive.bag.items).toHaveLength(RULES.slots);
    expect(dive.bag.items[0].id).toBe('amber');
    expect(tracker.step(dive, true)).toEqual([{ kind: 'ui', id: 'item-pickup-rare' }]);

    // Rescue clears the bag and sets phase='failure' -> must NOT emit item-drop.
    damage(dive, dive.maxDurability);
    stepDive(dive, 1 / 60, HERE, null, false, false);
    expect(dive.phase).toBe('failure');
    expect(dive.bag.items).toHaveLength(0);
    expect(tracker.step(dive, true)).toEqual([]);
  });

  it('emits ui-deny once when bag full rejection triggers', () => {
    const tracker = createDiveAudioTracker();
    const dive = createDive(1, true);
    for (let i = 0; i < RULES.slots; i++) dive.bag.items.push(plain('ruby'));
    tracker.step(dive, true);

    dive.ground.push({ ...plain('chip'), uid: 'ground-chip', pos: [HERE[0], HERE[1], HERE[2] - 0.5], taken: false });
    stepDive(dive, 1 / 60, HERE, null, false, true);
    expect(dive.full).toBe(true);
    expect(tracker.step(dive, true)).toEqual([{ kind: 'ui', id: 'ui-deny' }]);

    // Still full next frame -> silent.
    expect(tracker.step(dive, true)).toEqual([]);
  });

  it('emits spatial container-ratchet with rising pitch on progress and stays silent when stalled, rolling back, or done', () => {
    const tracker = createDiveAudioTracker();
    const dive = createDive(1, true);
    const chest = dive.containers.find(c => c.kind === 'bronze')!;
    dive.containers = [chest];
    chest.contents = [plain('telescope')];
    tracker.step(dive, true);

    const target = { type: 'container', id: chest.id } as const;
    const rates: number[] = [];

    // Advance bronze chest (2s) step by step while holding F.
    for (let i = 0; i < 10; i++) {
      stepDive(dive, 0.1, HERE, target, true, i === 0);
      const cmds = tracker.step(dive, true);
      for (const cmd of cmds) {
        expect(cmd.kind).toBe('spatial');
        expect(cmd.id).toBe('container-ratchet');
        if (cmd.kind === 'spatial') {
          expect(cmd.pos).toEqual(chest.pos);
          rates.push(cmd.rate!);
        }
      }
    }
    expect(rates.length).toBe(3); // 0.20 (bucket 1), 0.35 (bucket 2), 0.50 (bucket 3)
    for (let i = 1; i < rates.length; i++) {
      expect(rates[i]).toBeGreaterThan(rates[i - 1]);
    }

    // Release F: tapGrace + deceleration still advance progress smoothly, then dwell & rollback must stay silent.
    for (let i = 0; i < 8; i++) {
      stepDive(dive, 0.1, HERE, target, false, false);
      tracker.step(dive, true);
    }
    const peakProgress = chest.opening.progress;
    for (let i = 0; i < 12; i++) {
      stepDive(dive, 0.1, HERE, target, false, false);
      expect(tracker.step(dive, true)).toEqual([]);
    }
    expect(chest.opening.progress).toBeLessThan(peakProgress);

    // Resume opening to completion -> ratchets up, then emits container-open (no ratchet on done tick).
    const completionCmds = [];
    for (let i = 0; i < 30 && !chest.opening.done; i++) {
      stepDive(dive, 0.1, HERE, target, true, i === 0);
      completionCmds.push(...tracker.step(dive, true));
    }
    expect(chest.opening.done).toBe(true);
    expect(completionCmds.at(-1)).toEqual({
      kind: 'spatial',
      id: 'container-open',
      pos: chest.pos,
    });

    // Dead clicks on already-opened container -> silent.
    stepDive(dive, 0.1, HERE, target, true, true);
    expect(tracker.step(dive, true)).toEqual([]);
  });

  it('emits container-open-rare for rare or antique contents including 0s small crates', () => {
    const tracker = createDiveAudioTracker();
    const dive = createDive(1, true);
    const small = dive.containers.find(c => c.kind === 'small')!;
    const chest = dive.containers.find(c => c.kind === 'bronze')!;
    small.contents = [plain('chip')];
    chest.contents = [plain('watch'), { id: 'amber', antique: true, appraisal: 1.5 }];
    dive.containers = [small, chest];
    tracker.step(dive, true);

    // 0s small crate opens immediately without ratchets -> container-open.
    stepDive(dive, 0.01, HERE, { type: 'container', id: small.id }, false, true);
    expect(small.opening.done).toBe(true);
    expect(tracker.step(dive, true)).toEqual([
      { kind: 'spatial', id: 'container-open', pos: small.pos },
    ]);

    // Bronze chest with antique amber -> container-open-rare on completion.
    chest.opening.progress = 0.99;
    tracker.step(dive, true);
    chest.opening.progress = 1;
    chest.opening.done = true;
    expect(tracker.step(dive, true)).toEqual([
      { kind: 'spatial', id: 'container-open-rare', pos: chest.pos },
    ]);
  });
});

describe('freighter door spatial audio', () => {
  it('emits spatial door-open / door-close on toggleDoor and stays silent on locked doors', async () => {
    let serial = 0;
    const ok = <T>(value: T) => ({ unwrap: () => value });
    const spatialCalls: Array<{ id: string; pos: Point }> = [];
    const soundControl = {
      playUi() {},
      playSpatial(id: string, pos: Point) { spatialCalls.push({ id, pos }); },
      setLoop() {},
    };
    const world = {
      spawn() { return ok(++serial); },
      despawn() { return ok(undefined); },
      hasResource(key: string) { return key === SOUND_CONTROL_RESOURCE_KEY; },
      getResource(key: string) {
        if (key === SOUND_CONTROL_RESOURCE_KEY) return soundControl;
        throw new Error(`Unexpected resource ${key}`);
      },
    };
    const assets = { parseGuid: (g: string) => g, async load() { return ok(++serial); }, release() { return ok(undefined); } };
    const doorPiece: Piece = {
      key: 'door-a', pos: [0, 0, 0], framePos: [1, 0, 2], outside: false, turns: 0, opened: false,
      parts: () => new RoomParts('door-a'),
    };
    const lockedPiece: Piece = {
      key: 'door-b', pos: [10, 0, 0], framePos: [11, 0, 2], outside: false, turns: 0, opened: false,
      parts: () => new RoomParts('door-b'),
    };
    const player = { position: [101, 1.1, 2] as Point };
    const aiGallery = {
      pieces: [], views: [], regions: [], solids: [], seals: [], surfaces: [], spawn: [0, 0, 0] as Point, squad: [],
      doors: [
        { id: 'd1', pos: [101, 0, 2] as Point, normal: [0, 0, 1] as Point, width: 1.6, height: 2.2, rooms: ['a', 'b'] as [string, string], hinged: true, locked: false, opened: false, progress: 0, turns: 0, flip: false },
        { id: 'd2', pos: [111, 0, 2] as Point, normal: [0, 0, 1] as Point, width: 1.6, height: 2.2, rooms: ['b', 'c'] as [string, string], hinged: true, locked: true, opened: false, progress: 0, turns: 0, flip: false },
      ],
    };
    const stream = createFreighterStream(
      { world, assets, salvagePlayer: player } as never,
      { meshes: { 'door-a': 'door-a', 'door-b': 'door-b' }, materials: ['steel'], deckMaterial: 'deck', decals: {} },
      [doorPiece, lockedPiece],
      100,
      false,
      undefined,
      aiGallery,
    );
    stream.update(0.016, () => 50);
    await new Promise<void>(resolve => setImmediate(resolve));

    stream.toggleDoor();
    stream.toggleDoor();
    expect(spatialCalls).toEqual([
      { id: 'door-open', pos: [101, 1.1, 2] },
      { id: 'door-close', pos: [101, 1.1, 2] },
    ]);

    spatialCalls.length = 0;
    player.position = [111, 1.1, 2];
    stream.toggleDoor();
    expect(spatialCalls).toEqual([]);
    stream.dispose();
  });
});
