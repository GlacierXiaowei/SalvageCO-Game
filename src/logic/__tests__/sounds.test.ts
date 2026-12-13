import { allocateDiveLoot } from '../dive.ts';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { shipLayout } from '../../../assets/freighter-preview.pack.ts';
import { shipGallery } from '../../data/arena-ship-gallery.ts';
import { COMBAT, RULES } from '../../data/config.ts';
import { BGM, SOUNDS, type SoundId } from '../../data/sounds.ts';
import { damage, dropItem, stepDive } from '../dive.ts';
import { plain } from '../loot.ts';
import { acceptContract, applyEquipmentCommand, closePanel, createSession, finishDive, openPanel, purchaseKit, returnToBase, startDive,
  type Session } from '../session.ts';
import {
  createEelSlimeTracker,
  eelDistanceGain,
  eelSpatialVolume,
  isBlockedByFloorSlab,
  SOUND_DURATIONS,
  soundCues,
  soundSnapshot,
} from '../sound-cues.ts';

const AUDIO = fileURLToPath(new URL('../../../assets/audio/', import.meta.url));
const view = { alert: null as string | null, bagOpen: false };
const snap = (session: Session, extra: Partial<typeof view> = {}) => soundSnapshot(session, { ...view, ...extra });
/** 做一件事，返回它引出的声音。 */
const cuesOf = (session: Session, act: () => void, after: Partial<typeof view> = {}, before: Partial<typeof view> = {}) => {
  const a = snap(session, before);
  act();
  return soundCues(a, snap(session, after));
};
const HERE: [number, number, number] = [0, -10, 0];
const diving = (contract: 'C' | 'B' = 'C') => {
  const session = createSession(1);
  expect(startDive(session, contract)).toBe(true);
  return session;
};

/** PCM WAV 的格式、时长与采样峰值，直接从文件头和数据块读。 */
function wav(file: string) {
  const bytes = readFileSync(file), text = (at: number) => bytes.toString('latin1', at, at + 4);
  expect(text(0)).toBe('RIFF'); expect(text(8)).toBe('WAVE');
  let format = 0, channels = 0, bits = 0, byteRate = 0, data = 0, dataAt = 0;
  for (let at = 12; at + 8 <= bytes.length;) {
    const size = bytes.readUInt32LE(at + 4);
    if (text(at) === 'fmt ') {
      format = bytes.readUInt16LE(at + 8); channels = bytes.readUInt16LE(at + 10);
      byteRate = bytes.readUInt32LE(at + 16); bits = bytes.readUInt16LE(at + 22);
    } else if (text(at) === 'data') {
      data = size;
      dataAt = at + 8;
    }
    at += 8 + size + (size % 2);
  }
  let maxAmp = 0;
  for (let i = dataAt; i + 2 <= dataAt + data; i += 2) {
    const amp = Math.abs(bytes.readInt16LE(i)) / 32768;
    if (amp > maxAmp) maxAmp = amp;
  }
  const peakDbfs = maxAmp === 0 ? -Infinity : 20 * Math.log10(maxAmp);
  return { format, channels, bits, seconds: data / byteRate, size: bytes.length, peakDbfs };
}

describe('sound table', () => {
  const ids = Object.keys(SOUNDS) as SoundId[];

  it('names exactly the files in assets/audio, with the guid from each import meta', () => {
    const files = readdirSync(AUDIO).filter(name => name.endsWith('.wav')).map(name => name.slice(0, -4)).sort();
    expect(files).toEqual([...ids].sort());
    for (const id of ids) {
      const meta = JSON.parse(readFileSync(`${AUDIO}${id}.wav.meta.json`, 'utf8'));
      expect(meta.importer, id).toBe('audio');
      expect(meta.importSettings.playback, id).toBe('buffer');
      expect(meta.subAssets[0].guid, id).toBe(SOUNDS[id].guid);
    }
    expect(new Set(ids.map(id => SOUNDS[id].guid)).size).toBe(ids.length);
  });

  it('registers every BGM as a buffered Ogg Vorbis import with its actual duration', () => {
    const tracks = Object.entries(BGM);
    expect(readdirSync(AUDIO).filter(name => name.endsWith('.ogg')).sort())
      .toEqual(tracks.map(([id]) => `${id}.ogg`).sort());
    const guids = new Set(ids.map(id => String(SOUNDS[id].guid)));
    for (const [id, track] of tracks) {
      const meta = JSON.parse(readFileSync(`${AUDIO}${id}.ogg.meta.json`, 'utf8'));
      expect([meta.importer, meta.importSettings.playback, meta.subAssets[0].guid], id)
        .toEqual(['audio', 'buffer', track.guid]);
      expect(guids.has(track.guid), id).toBe(false);
      guids.add(track.guid);
      const audio = readFileSync(`${AUDIO}${id}.ogg`);
      expect(audio.toString('ascii', 0, 4), id).toBe('OggS');
      const header = audio.indexOf('\x01vorbis');
      expect(header, id).toBeGreaterThanOrEqual(0);
      expect(audio[header + 11], id).toBe(2);
      const rate = audio.readUInt32LE(header + 12);
      expect(rate, id).toBe(48000);
      let at = 0;
      let frames = 0;
      while (at < audio.length) {
        expect(audio.toString('ascii', at, at + 4), id).toBe('OggS');
        frames = Number(audio.readBigInt64LE(at + 6));
        const segments = audio[at + 26];
        const payload = audio.subarray(at + 27, at + 27 + segments);
        at += 27 + segments + payload.reduce((sum, count) => sum + count, 0);
      }
      expect(frames / rate, id).toBeCloseTo(track.duration, 5);
    }
  });

  it('ships mono PCM16 copies within a small total size', () => {
    let total = 0;
    for (const id of ids) {
      const file = wav(`${AUDIO}${id}.wav`);
      expect([file.format, file.channels, file.bits], id).toEqual([1, 1, 16]);
      expect(file.seconds, id).toBeGreaterThan(0);
      total += file.size;
    }
    // 整段解码进内存：全部片段加起来要远小于引擎默认的 64 MiB 音频缓存预算。
    expect(total).toBeLessThan(4 * 1024 * 1024);
  });

  it('keeps sample peak at or below -1.0 dBFS across all WAVs', () => {
    for (const id of ids) {
      const file = wav(`${AUDIO}${id}.wav`);
      expect(file.peakDbfs, id).toBeLessThanOrEqual(-1.0);
    }
  });

  it('keeps SOUND_DURATIONS aligned with WAV headers', () => {
    for (const id of ids) {
      const file = wav(`${AUDIO}${id}.wav`);
      expect(Math.abs(SOUND_DURATIONS[id] - file.seconds), id).toBeLessThan(0.02);
    }
  });

});

describe('eel slime loop and spatial attenuation', () => {
  it('waits 5-15s per live eel, draws uniformly from 3 slices, and restarts wait only after playback ends', () => {
    const seq = [0.1, 0.7, 0.05, 0.2, 0.45, 0.85];
    let cursor = 0;
    const tracker = createEelSlimeTracker(() => seq[cursor++] ?? 0.5);
    const eel1 = { id: 'eel-1', pos: [0, -24, 0] as const, alive: true, hp: 50, chasing: false };
    const eel2 = { id: 'eel-2', pos: [4, -24, 0] as const, alive: true, hp: 50, chasing: false };

    // Initial register sets independent waits: eel-1 = 5 + 0.1*10 = 6.0s, eel-2 = 5 + 0.7*10 = 12.0s.
    expect(tracker.step(0.1, [eel1, eel2])).toEqual([]);
    expect(tracker.step(5.9, [eel1, eel2])).toEqual([]);

    // At 6.0s elapsed after init, eel-1 triggers clip 0 (0.05 -> slime-001-a, 1.85s); next wait draw 0.2 -> 7.0s.
    expect(tracker.step(0.1, [eel1, eel2])).toEqual([
      { id: 'eel-1', kind: 'start', clip: 'slime-001-a', pos: eel1.pos },
    ]);
    // During clip playback (1.0s < 1.85s), no stop or re-trigger.
    expect(tracker.step(1.0, [eel1, eel2])).toEqual([]);
    // At 1.85s playback end, eel-1 stops and starts its 7.0s wait.
    expect(tracker.step(0.85, [eel1, eel2])).toEqual([{ id: 'eel-1', kind: 'stop' }]);

    // After 4.2s more (total 6.05s from start of eel-2 wait), eel-2 still waits; at 12.0s (4.15 + 1.85? wait: 5.9+0.1+1.0+0.85=7.85s elapsed since init).
    expect(tracker.step(4.1, [eel1, eel2])).toEqual([]);
    // Now 11.95s elapsed for eel-2, +0.1s -> 12.05s triggers eel-2 with clip 1 (0.45 -> slime-001-b, 1.05s).
    expect(tracker.step(0.1, [eel1, eel2])).toEqual([
      { id: 'eel-2', kind: 'start', clip: 'slime-001-b', pos: eel2.pos },
    ]);
    // Death stops playing eel immediately and drops loop; removal does the same.
    expect(tracker.step(0.2, [eel1, { ...eel2, alive: false }])).toEqual([
      { id: 'eel-2', kind: 'stop' },
    ]);
    // eel-1 still needs 7.0 - (4.1 + 0.1 + 0.2) = 2.6s; verify exact post-clip wait timing.
    expect(tracker.step(2.55, [eel1])).toEqual([]);
    expect(tracker.step(0.1, [eel1])).toEqual([
      { id: 'eel-1', kind: 'start', clip: 'slime-001-c', pos: eel1.pos },
    ]);
    expect(tracker.step(0.1, [])).toEqual([{ id: 'eel-1', kind: 'stop' }]);
  });

  it('plays 0.50s hit sound on actual hp loss without restarting during combos, and restarts wait afterward', () => {
    // draws: init eel1=10s, init eel2=12s, after hit1(chasing=false)->6.0s, clip1->0.45(b), after hit2(chasing=true)->3.4s, clip2->0.45(b)
    const seq = [0.5, 0.7, 0.1, 0.45, 0.2, 0.45];
    let cursor = 0;
    const tracker = createEelSlimeTracker(() => seq[cursor++] ?? 0.5);
    const eel1 = { id: 'eel-1', pos: [0, -24, 0] as const, alive: true, hp: 50, chasing: false };
    const eel2 = { id: 'eel-2', pos: [4, -24, 0] as const, alive: true, hp: 50, chasing: false };

    expect(tracker.step(0.1, [eel1, eel2])).toEqual([]);
    // Equal or higher hp never triggers hit sound.
    expect(tracker.step(0.1, [eel1, eel2])).toEqual([]);
    expect(tracker.step(0.1, [{ ...eel1, hp: 55 }, eel2])).toEqual([]);

    // Damage during wait cancels wait and immediately plays slime-001-hit (only eel1).
    expect(tracker.step(0.1, [{ ...eel1, hp: 40 }, eel2])).toEqual([
      { id: 'eel-1', kind: 'start', clip: 'slime-001-hit', pos: eel1.pos },
    ]);
    // Combo hits during the 0.50s hit clip do not restart, stack, or queue.
    expect(tracker.step(0.2, [{ ...eel1, hp: 30 }, eel2])).toEqual([]);
    expect(tracker.step(0.2, [{ ...eel1, hp: 20 }, eel2])).toEqual([]);
    // At 0.50s end, stops hit clip and draws next wait (calm: 5 + 0.1*10 = 6.0s).
    expect(tracker.step(0.1, [{ ...eel1, hp: 20 }, eel2])).toEqual([{ id: 'eel-1', kind: 'stop' }]);
    expect(tracker.step(5.9, [{ ...eel1, hp: 20 }, eel2])).toEqual([]);

    // Now ambient clip plays (draw clip from seq fallback 0.5 -> slime-001-b, 1.05s).
    expect(tracker.step(0.1, [{ ...eel1, hp: 20 }, eel2])).toEqual([
      { id: 'eel-1', kind: 'start', clip: 'slime-001-b', pos: eel1.pos },
    ]);
    // Hit while ambient is playing immediately overrides with slime-001-hit.
    expect(tracker.step(0.2, [{ ...eel1, hp: 10, chasing: true }, eel2])).toEqual([
      { id: 'eel-1', kind: 'start', clip: 'slime-001-hit', pos: eel1.pos },
    ]);
    // After 0.50s while chasing, redraws 3-5s wait (3 + 0.2*2 = 3.4s).
    expect(tracker.step(0.5, [{ ...eel1, hp: 10, chasing: true }, eel2])).toEqual([
      { id: 'eel-1', kind: 'stop' },
    ]);
    expect(tracker.step(3.3, [{ ...eel1, hp: 10, chasing: true }, eel2])).toEqual([]);
    expect(tracker.step(0.1, [{ ...eel1, hp: 10, chasing: true }, eel2])).toEqual([
      { id: 'eel-1', kind: 'start', clip: 'slime-001-b', pos: eel1.pos },
    ]);

    // Fatal hit (alive=false) stops playback immediately without playing hit loop further.
    expect(tracker.step(0.1, [{ ...eel1, hp: 0, alive: false }, eel2])).toEqual([
      { id: 'eel-1', kind: 'stop' },
    ]);
  });

  it('redraws wait once to 3-5s on entering chase, keeps playing clips intact, and restores 5-15s on exit', () => {
    // draws: init calm(0.9->14s), enterChase(0.25->3.5s), ambient clip(0.05->slime-001-a), post-ambient chase wait(0.5->4.0s),
    //        second ambient clip(0.45->slime-001-b), exit-chase wait(0.8->13.0s)
    const seq = [0.9, 0.25, 0.05, 0.5, 0.45, 0.8];
    let cursor = 0;
    const tracker = createEelSlimeTracker(() => seq[cursor++] ?? 0.5);
    const calm = { id: 'eel-1', pos: [0, -24, 0] as const, alive: true, hp: 50, chasing: false };
    const chase = { ...calm, chasing: true };

    // Init calm wait = 14.0s.
    expect(tracker.step(0.1, [calm])).toEqual([]);
    // Enter chase while waiting -> immediately redraws to 3.5s (and does not redraw on subsequent chasing ticks).
    expect(tracker.step(0.1, [chase])).toEqual([]);
    for (let i = 0; i < 34; i++) expect(tracker.step(0.1, [chase])).toEqual([]);
    expect(tracker.step(0.1, [chase])).toEqual([
      { id: 'eel-1', kind: 'start', clip: 'slime-001-a', pos: chase.pos },
    ]);
    // Leave chase while ambient clip is playing -> lets slime-001-a (1.85s) finish, wait is drawn as chasing=true (4.0s) if still chasing.
    expect(tracker.step(1.0, [chase])).toEqual([]);
    expect(tracker.step(0.85, [chase])).toEqual([{ id: 'eel-1', kind: 'stop' }]);

    // After 4.0s chasing wait, plays slime-001-b (1.05s); exit chase mid-clip -> still finishes clip, then draws calm wait 13.0s.
    expect(tracker.step(4.0, [chase])).toEqual([
      { id: 'eel-1', kind: 'start', clip: 'slime-001-b', pos: chase.pos },
    ]);
    expect(tracker.step(0.5, [calm])).toEqual([]);
    expect(tracker.step(0.55, [calm])).toEqual([{ id: 'eel-1', kind: 'stop' }]);
    expect(tracker.step(12.9, [calm])).toEqual([]);
    expect(tracker.step(0.1, [calm])).toEqual([
      { id: 'eel-1', kind: 'start', clip: 'slime-001-b', pos: calm.pos },
    ]);
  });

  it('attenuates by 3D distance, mutes at >= 8m, blocks through floor slabs, and stays audible in open atriums', () => {
    expect(eelDistanceGain(2)).toBe(1);
    expect(eelDistanceGain(7)).toBeCloseTo(0.5, 5);
    expect(eelDistanceGain(8)).toBe(0);
    expect(eelDistanceGain(10)).toBe(0);

    const gallery = shipGallery(shipLayout(4));
    const lobby = gallery.regions.find(r => r.id === 'b1StairLobby')!;
    const hold = gallery.regions.find(r => r.id === 'RM-L02')!;
    const corr = gallery.regions.find(r => r.id === 'westCorridor')!;

    // 1. 隔着完整楼板（B1 楼梯厅站在实体楼板上方 vs B2 走廊或相邻舱室正下方，距离约 4m < 8m）：必须静音。
    const aboveX = (lobby.min[0] + lobby.max[0]) / 2;
    const aboveZ = (lobby.min[2] + lobby.max[2]) / 2;
    const listenerB1: [number, number, number] = [aboveX, lobby.min[1] + 1.4, aboveZ];
    const eelBelowB2: [number, number, number] = [aboveX, lobby.min[1] - 2.4, aboveZ];
    expect(Math.hypot(listenerB1[0] - eelBelowB2[0], listenerB1[1] - eelBelowB2[1], listenerB1[2] - eelBelowB2[2])).toBeLessThan(8);
    expect(isBlockedByFloorSlab(listenerB1, eelBelowB2, gallery.solids)).toBe(true);
    expect(eelSpatialVolume(listenerB1, eelBelowB2, gallery.solids)).toBe(0);

    // 2. 同一跨层挑空舱（RM-L02 西侧上层栈道内沿望向中央挑空下层，距离 < 8m 且无完整楼板隔挡）：可听。
    const holdMidX = (hold.min[0] + hold.max[0]) / 2;
    const holdMidZ = (hold.min[2] + hold.max[2]) / 2;
    const holdCatwalkEdge: [number, number, number] = [hold.min[0] + 2.2, hold.min[1] + 4.8, holdMidZ];
    const holdLower: [number, number, number] = [holdMidX - 2.0, hold.min[1] + 1.2, holdMidZ];
    expect(Math.hypot(
      holdCatwalkEdge[0] - holdLower[0],
      holdCatwalkEdge[1] - holdLower[1],
      holdCatwalkEdge[2] - holdLower[2],
    )).toBeLessThan(8);
    expect(isBlockedByFloorSlab(holdCatwalkEdge, holdLower, gallery.solids)).toBe(false);
    expect(eelSpatialVolume(holdCatwalkEdge, holdLower, gallery.solids)).toBeGreaterThan(0);

    // 3. 同层 B2 走廊内 < 8m 可听、>= 8m 静音。
    const corrY = corr.min[1] + 1.4;
    const corrMidZ = (corr.min[2] + corr.max[2]) / 2;
    expect(eelSpatialVolume([corr.min[0] + 4, corrY, corrMidZ], [corr.min[0] + 9, corrY, corrMidZ], gallery.solids)).toBeGreaterThan(0);
    expect(eelSpatialVolume([corr.min[0] + 2, corrY, corrMidZ], [corr.min[0] + 10.5, corrY, corrMidZ], gallery.solids)).toBe(0);
  });
});

describe('sound cues', () => {
  it('is silent when nothing changes', () => {
    const session = createSession(1);
    expect(cuesOf(session, () => {})).toEqual([]);
    const dive = diving();
    expect(cuesOf(dive, () => stepDive(dive.dive, 1 / 60, HERE, null, false, false))).toEqual([]);
  });

  it('marks hub panels, accepted contracts, purchases and a refused launch', () => {
    const session = createSession(1);
    expect(cuesOf(session, () => openPanel(session, 'board'))).toEqual(['panel-opened']);
    expect(cuesOf(session, () => acceptContract(session, 'C'))).toEqual(['action-confirmed']);
    // 已经接下的合同再点一次：什么都没变，不出声。
    expect(cuesOf(session, () => acceptContract(session, 'C'))).toEqual([]);
    expect(cuesOf(session, () => closePanel(session))).toEqual(['panel-closed']);
    openPanel(session, 'gear');
    expect(cuesOf(session, () => purchaseKit(session))).toEqual(['action-confirmed']);
    closePanel(session);
    expect(cuesOf(session, () => {}, { alert: 'noContract' })).toEqual(['action-denied']);
    expect(cuesOf(session, () => {}, { alert: 'noContract' }, { alert: 'noContract' })).toEqual([]);
  });

  it('stays silent when money changes with no panel open, as when a save is loaded', () => {
    const session = createSession(1);
    expect(cuesOf(session, () => { session.company.money -= 5000; })).toEqual([]);
  });

  it('does not replay the previous dive when a new one starts', () => {
    const session = createSession(1);
    acceptContract(session, 'C');
    expect(cuesOf(session, () => startDive(session, 'C'))).toEqual([]);
  });

  it('marks each tool: swing, fire, reload, switch, repair', () => {
    const session = createSession(1);
    applyEquipmentCommand(session, { action: 'equipment-buy', pending: ['crowbar', 'harpoon', null, null, null, null, null, null] });
    startDive(session, 'C');
    const dive = session.dive;
    const step = (input: Parameters<typeof stepDive>[6]) => () => stepDive(dive, 1 / 60, HERE, null, false, false, input);
    expect(cuesOf(session, step({ attack: true }))).toEqual(['melee-swung']);
    expect(cuesOf(session, step({ toolSlot: 1 }))).toEqual(['tool-changed']);
    for (let i = 0; i < 60; i++) step({})();
    expect(cuesOf(session, step({ attack: true }))).toEqual(['shot-fired']);
    // 冷却内不可重复射击，随后可以主动装填弹匣。
    expect(cuesOf(session, step({ attack: true }))).toEqual([]);
    expect(cuesOf(session, step({ reload: true }))).toEqual(['reload-started']);
    expect(cuesOf(session, step({ reload: true }))).toEqual([]);
  });

  it('marks a bite when durability drops and the repair kit when one is spent', () => {
    const session = createSession(1);
    openPanel(session, 'gear'); purchaseKit(session); closePanel(session);
    startDive(session, 'C');
    const dive = session.dive;
    expect(cuesOf(session, () => damage(dive, COMBAT.angler.damage))).toEqual(['durability-lost']);
    stepDive(dive, 1 / 60, HERE, null, false, false, { tool: 'repair' });
    stepDive(dive, 1 / 60, HERE, null, false, false, { attack: true });
    expect(cuesOf(session, () => stepDive(dive, 5, HERE, null, false, false))).toEqual(['repair-kit-spent']);
  });

  it('marks hits, opened containers, pickups, swaps, drops and a full bag', () => {
    const session = diving(), dive = session.dive;
    allocateDiveLoot(dive);
    expect(cuesOf(session, () => { dive.combat.hits += 1; })).toEqual(['target-hit']);
    expect(cuesOf(session, () => { dive.containers[0].opening.done = true; })).toEqual(['container-opened']);
    expect(cuesOf(session, () => { dive.bag.items.push(plain('knife')); })).toEqual(['item-picked-up']);
    // 满包替换：件数不变，有一件被换下。
    expect(cuesOf(session, () => { dive.dropCount += 1; })).toEqual(['item-picked-up']);
    expect(cuesOf(session, () => dropItem(dive, 0, HERE))).toEqual(['item-dropped']);
    expect(cuesOf(session, () => { dive.full = true; })).toEqual(['action-denied']);
    expect(cuesOf(session, () => {}, { bagOpen: true })).toEqual(['panel-opened']);
    expect(cuesOf(session, () => {}, {}, { bagOpen: true })).toEqual(['panel-closed']);
  });

  it('sounds the return warning once, as the countdown crosses it', () => {
    const session = diving(), dive = session.dive;
    dive.enteredWater = true; dive.oxygen = RULES.warningSeconds + 0.01;
    const tick = () => stepDive(dive, 1 / 30, HERE, null, false, false);
    expect(cuesOf(session, tick)).toEqual(['return-threshold-crossed']);
    expect(cuesOf(session, tick)).toEqual([]);
  });

  it('ends a dive with one of two sounds, and only at the moment of settlement', () => {
    const home = diving();
    home.dive.phase = 'success';
    expect(cuesOf(home, () => finishDive(home))).toEqual(['dive-succeeded']);
    expect(cuesOf(home, () => {})).toEqual([]);
    expect(cuesOf(home, () => returnToBase(home))).toEqual(['panel-closed']);

    // 紧急救援：背包清空、耐久归零都发生在同一步，只响救援这一声。
    const lost = diving();
    lost.dive.bag.items.push(plain('knife'));
    const before = snap(lost);
    damage(lost.dive, lost.dive.maxDurability);
    stepDive(lost.dive, 1 / 60, HERE, null, false, false);
    finishDive(lost);
    expect(lost.settlement?.failure).toBe('breach');
    expect(soundCues(before, snap(lost))).toEqual(['dive-rescued']);
  });
});
