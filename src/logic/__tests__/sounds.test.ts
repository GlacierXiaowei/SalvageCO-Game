import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { COMBAT, RULES } from '../../data/config.ts';
import { AMBIENCE, FOOTSTEP, SOUNDS, type SoundId } from '../../data/sounds.ts';
import { damage, dropItem, stepDive } from '../dive.ts';
import { plain } from '../loot.ts';
import { acceptContract, closePanel, createSession, finishDive, openPanel, purchaseKit, returnToBase, startDive,
  type Session } from '../session.ts';
import { createStride, fadeToward, soundCues, soundSnapshot, stepStride } from '../sound-cues.ts';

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

/** PCM WAV 的格式和时长，直接从文件头读。 */
function wav(file: string) {
  const bytes = readFileSync(file), text = (at: number) => bytes.toString('latin1', at, at + 4);
  expect(text(0)).toBe('RIFF'); expect(text(8)).toBe('WAVE');
  let format = 0, channels = 0, bits = 0, byteRate = 0, data = 0;
  for (let at = 12; at + 8 <= bytes.length;) {
    const size = bytes.readUInt32LE(at + 4);
    if (text(at) === 'fmt ') {
      format = bytes.readUInt16LE(at + 8); channels = bytes.readUInt16LE(at + 10);
      byteRate = bytes.readUInt32LE(at + 16); bits = bytes.readUInt16LE(at + 22);
    } else if (text(at) === 'data') data = size;
    at += 8 + size + (size % 2);
  }
  return { format, channels, bits, seconds: data / byteRate, size: bytes.length };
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

  it('ships mono PCM16 copies whose length matches the table, within a small total size', () => {
    let total = 0;
    for (const id of ids) {
      const file = wav(`${AUDIO}${id}.wav`);
      expect([file.format, file.channels, file.bits], id).toEqual([1, 1, 16]);
      expect(Math.abs(file.seconds - SOUNDS[id].seconds), id).toBeLessThan(0.01);
      total += file.size;
    }
    // 整段解码进内存：全部片段加起来要远小于引擎默认的 64 MiB 音频缓存预算。
    expect(total).toBeLessThan(4 * 1024 * 1024);
  });

  it('keeps every volume, rate and voice count in a sane range', () => {
    for (const id of ids) {
      const sound: { volume: number; rate?: number; voices?: number } = SOUNDS[id];
      expect(sound.volume, id).toBeGreaterThan(0); expect(sound.volume, id).toBeLessThanOrEqual(1);
      expect(sound.rate ?? 1, id).toBeGreaterThanOrEqual(0.5); expect(sound.rate ?? 1, id).toBeLessThanOrEqual(1.5);
      expect(sound.voices ?? 1, id).toBeGreaterThanOrEqual(1); expect(sound.voices ?? 1, id).toBeLessThanOrEqual(4);
    }
    expect(ids).toContain(AMBIENCE.sound);
    for (const id of FOOTSTEP.sounds) expect(ids).toContain(id);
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
    expect(cuesOf(session, () => openPanel(session, 'board'))).toEqual(['ui-open']);
    expect(cuesOf(session, () => acceptContract(session, 'C'))).toEqual(['ui-confirm']);
    // 已经接下的合同再点一次：什么都没变，不出声。
    expect(cuesOf(session, () => acceptContract(session, 'C'))).toEqual([]);
    expect(cuesOf(session, () => closePanel(session))).toEqual(['ui-close']);
    openPanel(session, 'gear');
    expect(cuesOf(session, () => purchaseKit(session))).toEqual(['ui-confirm']);
    closePanel(session);
    expect(cuesOf(session, () => {}, { alert: 'noContract' })).toEqual(['ui-deny']);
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
    const session = diving('B'), dive = session.dive;
    const step = (input: Parameters<typeof stepDive>[6]) => () => stepDive(dive, 1 / 60, HERE, null, false, false, input);
    expect(cuesOf(session, step({ attack: true }))).toEqual(['swing']);
    expect(cuesOf(session, step({ tool: 'harpoon' }))).toEqual(['tool']);
    for (let i = 0; i < 60; i++) step({})();
    expect(cuesOf(session, step({ attack: true }))).toEqual(['fire']);
    // 冷却内不可重复射击，随后可以主动装填弹匣。
    expect(cuesOf(session, step({ attack: true }))).toEqual([]);
    expect(cuesOf(session, step({ reload: true }))).toEqual(['reload']);
    expect(cuesOf(session, step({ reload: true }))).toEqual([]);
  });

  it('marks a bite when durability drops and the repair kit when one is spent', () => {
    const session = createSession(1);
    openPanel(session, 'gear'); purchaseKit(session); closePanel(session);
    startDive(session, 'C');
    const dive = session.dive;
    expect(cuesOf(session, () => damage(dive, COMBAT.angler.damage))).toEqual(['bite']);
    stepDive(dive, 1 / 60, HERE, null, false, false, { tool: 'repair' });
    stepDive(dive, 1 / 60, HERE, null, false, false, { attack: true });
    expect(cuesOf(session, () => stepDive(dive, 5, HERE, null, false, false))).toEqual(['repair']);
  });

  it('marks hits, opened containers, pickups, swaps, drops and a full bag', () => {
    const session = diving(), dive = session.dive;
    expect(cuesOf(session, () => { dive.combat.hits += 1; })).toEqual(['hit']);
    expect(cuesOf(session, () => { dive.containers[0].opening.done = true; })).toEqual(['chest']);
    expect(cuesOf(session, () => { dive.bag.items.push(plain('valve')); })).toEqual(['pickup']);
    // 满包替换：件数不变，有一件被换下。
    expect(cuesOf(session, () => { dive.dropCount += 1; })).toEqual(['pickup']);
    expect(cuesOf(session, () => dropItem(dive, 0, HERE))).toEqual(['drop']);
    expect(cuesOf(session, () => { dive.full = true; })).toEqual(['ui-deny']);
    expect(cuesOf(session, () => {}, { bagOpen: true })).toEqual(['ui-open']);
    expect(cuesOf(session, () => {}, {}, { bagOpen: true })).toEqual(['ui-close']);
  });

  it('sounds the return warning once, as the countdown crosses it', () => {
    const session = diving(), dive = session.dive;
    dive.enteredWater = true; dive.oxygen = RULES.warningSeconds + 0.01;
    const tick = () => stepDive(dive, 1 / 30, HERE, null, false, false);
    expect(cuesOf(session, tick)).toEqual(['warning']);
    expect(cuesOf(session, tick)).toEqual([]);
  });

  it('ends a dive with one of two sounds, and only at the moment of settlement', () => {
    const home = diving();
    home.dive.phase = 'success';
    expect(cuesOf(home, () => finishDive(home))).toEqual(['success']);
    expect(cuesOf(home, () => {})).toEqual([]);
    expect(cuesOf(home, () => returnToBase(home))).toEqual(['ui-close']);

    // 紧急救援：背包清空、耐久归零都发生在同一步，只响救援这一声。
    const lost = diving();
    lost.dive.bag.items.push(plain('valve'));
    const before = snap(lost);
    damage(lost.dive, lost.dive.maxDurability);
    stepDive(lost.dive, 1 / 60, HERE, null, false, false);
    finishDive(lost);
    expect(lost.settlement?.failure).toBe('breach');
    expect(soundCues(before, snap(lost))).toEqual(['rescue']);
  });
});

describe('footsteps and ambience', () => {
  it('steps once per stride and cycles the variants', () => {
    const stride = createStride(), heard: (SoundId | null)[] = [];
    for (let i = 0; i < Math.round(FOOTSTEP.stride * 3 / 0.05) + 1; i++) heard.push(stepStride(stride, 0.05));
    expect(heard.filter(Boolean)).toEqual([...FOOTSTEP.sounds]);
  });

  it('ignores standing jitter and teleports', () => {
    const stride = createStride();
    for (let i = 0; i < 10000; i++) expect(stepStride(stride, FOOTSTEP.still / 2)).toBeNull();
    stepStride(stride, FOOTSTEP.stride - 0.1);
    expect(stepStride(stride, 400)).toBeNull();
    // 传送之后重新起步，不会马上响一声。
    expect(stepStride(stride, 0.2)).toBeNull();
  });

  it('fades the bed in and out over the configured time and clamps at both ends', () => {
    let level = 0;
    for (let t = 0; t < AMBIENCE.fade / 2; t += 0.01) level = fadeToward(level, true, 0.01);
    expect(level).toBeGreaterThan(0.4); expect(level).toBeLessThan(0.6);
    for (let i = 0; i < 200; i++) level = fadeToward(level, true, 0.01);
    expect(level).toBe(1);
    for (let i = 0; i < 200; i++) level = fadeToward(level, false, 0.01);
    expect(level).toBe(0);
  });
});
