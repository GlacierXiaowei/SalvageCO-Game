import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { COMBAT, RULES } from '../../data/config.ts';
import { SOUNDS, type SoundId } from '../../data/sounds.ts';
import { damage, dropItem, stepDive } from '../dive.ts';
import { plain } from '../loot.ts';
import { acceptContract, closePanel, createSession, finishDive, openPanel, purchaseKit, returnToBase, startDive,
  type Session } from '../session.ts';
import { soundCues, soundSnapshot } from '../sound-cues.ts';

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
    const session = diving('B'), dive = session.dive;
    const step = (input: Parameters<typeof stepDive>[6]) => () => stepDive(dive, 1 / 60, HERE, null, false, false, input);
    expect(cuesOf(session, step({ attack: true }))).toEqual(['melee-swung']);
    expect(cuesOf(session, step({ tool: 'harpoon' }))).toEqual(['tool-changed']);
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
    expect(cuesOf(session, () => { dive.combat.hits += 1; })).toEqual(['target-hit']);
    expect(cuesOf(session, () => { dive.containers[0].opening.done = true; })).toEqual(['container-opened']);
    expect(cuesOf(session, () => { dive.bag.items.push(plain('valve')); })).toEqual(['item-picked-up']);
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
    lost.dive.bag.items.push(plain('valve'));
    const before = snap(lost);
    damage(lost.dive, lost.dive.maxDurability);
    stepDive(lost.dive, 1 / 60, HERE, null, false, false);
    finishDive(lost);
    expect(lost.settlement?.failure).toBe('breach');
    expect(soundCues(before, snap(lost))).toEqual(['dive-rescued']);
  });
});
