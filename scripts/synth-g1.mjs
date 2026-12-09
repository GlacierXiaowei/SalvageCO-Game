import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const AUDIO_DIR = resolve(ROOT, 'assets/audio');

const TIERS = {
  light: -24.0,
  standard: -18.0,
  heavy: -14.0,
};

const PEAK_CEILING_DBTP = -1.0;
const SAMPLE_PEAK_CEILING_DBFS = -1.0;
const LIMITER_CEILING_LINEAR = 0.87;

function createPrng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** RBJ biquad filter coefficients & processor (mono Float64Array). */
function applyBiquad(samples, { b0, b1, b2, a0, a1, a2 }) {
  const nb0 = b0 / a0;
  const nb1 = b1 / a0;
  const nb2 = b2 / a0;
  const na1 = a1 / a0;
  const na2 = a2 / a0;

  const out = new Float64Array(samples.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < samples.length; i++) {
    const x0 = samples[i];
    const y0 = nb0 * x0 + nb1 * x1 + nb2 * x2 - na1 * y1 - na2 * y2;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
    out[i] = y0;
  }
  return out;
}

function highPassCoeffs(freq, sampleRate, q = Math.SQRT1_2) {
  const w0 = (2 * Math.PI * freq) / sampleRate;
  const cosW0 = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  return {
    b0: (1 + cosW0) / 2,
    b1: -(1 + cosW0),
    b2: (1 + cosW0) / 2,
    a0: 1 + alpha,
    a1: -2 * cosW0,
    a2: 1 - alpha,
  };
}

function lowPassCoeffs(freq, sampleRate, q = Math.SQRT1_2) {
  const w0 = (2 * Math.PI * freq) / sampleRate;
  const cosW0 = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  return {
    b0: (1 - cosW0) / 2,
    b1: 1 - cosW0,
    b2: (1 - cosW0) / 2,
    a0: 1 + alpha,
    a1: -2 * cosW0,
    a2: 1 - alpha,
  };
}

function bandPassNoise(length, sampleRate, lowHz, highHz, rng) {
  const white = new Float64Array(length);
  for (let i = 0; i < length; i++) {
    white[i] = rng() + rng() - 1;
  }
  const hp = applyBiquad(white, highPassCoeffs(lowHz, sampleRate));
  return applyBiquad(hp, lowPassCoeffs(highHz, sampleRate));
}

function pitchDropPhase(dt, fStart, fEnd, fTau) {
  return 2 * Math.PI * (fEnd * dt + (fStart - fEnd) * fTau * (1 - Math.exp(-dt / fTau)));
}

function envAttackDecay(dt, attackSec, decaySec) {
  if (dt < 0) return 0;
  return (1 - Math.exp(-dt / attackSec)) * Math.exp(-dt / decaySec);
}

/** Add a damped multi-mode mechanical impact/click at time offset `t0`. */
function addMechTap(buf, sampleRate, t0, {
  amp = 1,
  bodyAmp = 0.7,
  fStart = 240,
  fEnd = 100,
  fTau = 0.0045,
  bodyAttack = 0.0005,
  bodyDecay = 0.012,
  sat = 1.1,
  modes = [],
  noiseBuf = null,
  noiseAmp = 0,
  noiseAttack = 0.00015,
  noiseDecay = 0.0018,
}) {
  const startIdx = Math.max(0, Math.floor(t0 * sampleRate));
  for (let i = startIdx; i < buf.length; i++) {
    const dt = i / sampleRate - t0;
    if (dt < 0) continue;
    let v = 0;

    if (bodyAmp > 0) {
      const phi = pitchDropPhase(dt, fStart, fEnd, fTau);
      const bEnv = envAttackDecay(dt, bodyAttack, bodyDecay);
      const osc = Math.sin(phi) + 0.14 * Math.sin(2 * phi) * Math.exp(-dt / (bodyDecay * 0.6));
      v += bodyAmp * bEnv * Math.tanh(sat * osc);
    }

    for (let m = 0; m < modes.length; m++) {
      const mode = modes[m];
      const mEnv = envAttackDecay(dt, mode.attack ?? 0.00025, mode.decay);
      v += mode.amp * mEnv * Math.sin(2 * Math.PI * mode.freq * dt + (mode.phase ?? 0));
    }

    if (noiseBuf && noiseAmp > 0) {
      const nEnv = envAttackDecay(dt, noiseAttack, noiseDecay);
      v += noiseAmp * nEnv * noiseBuf[i];
    }

    buf[i] += amp * v;
  }
}

function finalizeRawSamples(raw, sampleRate, { hpHz = 70, lpHz = 7500, fadeInSec = 0.0004, fadeOutSec = 0.014, drive = 1.0 }) {
  if (drive > 1.0) {
    let maxAbs = 0;
    for (let i = 0; i < raw.length; i++) {
      const a = Math.abs(raw[i]);
      if (a > maxAbs) maxAbs = a;
    }
    if (maxAbs > 0) {
      const norm = 1 / maxAbs;
      for (let i = 0; i < raw.length; i++) {
        raw[i] = Math.tanh(drive * raw[i] * norm) / Math.tanh(drive);
      }
    }
  }

  const hp = applyBiquad(raw, highPassCoeffs(hpHz, sampleRate));
  const filtered = applyBiquad(hp, lowPassCoeffs(lpHz, sampleRate));

  let sum = 0;
  for (let i = 0; i < filtered.length; i++) sum += filtered[i];
  const mean = sum / filtered.length;
  for (let i = 0; i < filtered.length; i++) filtered[i] -= mean;

  const fadeInSamples = Math.max(1, Math.round(fadeInSec * sampleRate));
  for (let i = 0; i < fadeInSamples && i < filtered.length; i++) {
    const u = i / fadeInSamples;
    filtered[i] *= 0.5 * (1 - Math.cos(Math.PI * u));
  }

  const fadeOutSamples = Math.max(2, Math.round(fadeOutSec * sampleRate));
  const fadeStart = Math.max(0, filtered.length - fadeOutSamples);
  for (let i = 0; i < filtered.length - fadeStart; i++) {
    const u = i / (fadeOutSamples - 1);
    filtered[fadeStart + i] *= 0.5 * (1 + Math.cos(Math.PI * u));
  }
  filtered[filtered.length - 1] = 0;

  let peak = 0;
  for (let i = 0; i < filtered.length; i++) {
    const abs = Math.abs(filtered[i]);
    if (abs > peak) peak = abs;
  }
  const preScale = peak > 0 ? 0.72 / peak : 1;
  for (let i = 0; i < filtered.length; i++) filtered[i] *= preScale;

  return filtered;
}

// 1. ui-modal-close (~0.09s, 44100 Hz, light): crisp dry short pop-panel slide-snap closure
function synthModalClose(sampleRate) {
  const totalSamples = Math.round(sampleRate * 0.09);
  const rng = createPrng(0x4d434c31);
  const slideNoise = bandPassNoise(totalSamples, sampleRate, 1100, 3800, rng);
  const snapNoise = bandPassNoise(totalSamples, sampleRate, 1600, 5400, rng);
  const raw = new Float64Array(totalSamples);

  // Brief dry card/panel slide-in brush (0-26 ms)
  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    if (t < 0.032) {
      const slideEnv = Math.sin(Math.PI * Math.min(1, t / 0.028)) * Math.exp(-t / 0.022);
      raw[i] += 0.24 * slideEnv * slideNoise[i];
    }
  }

  // Primary panel edge snap at 22 ms
  addMechTap(raw, sampleRate, 0.022, {
    amp: 1.0,
    bodyAmp: 0.55,
    fStart: 225,
    fEnd: 120,
    fTau: 0.004,
    bodyAttack: 0.0003,
    bodyDecay: 0.008,
    sat: 1.05,
    modes: [
      { freq: 520, amp: 0.22, decay: 0.0055, phase: 0.2 },
      { freq: 1240, amp: 0.24, decay: 0.0032, phase: 0.7 },
      { freq: 2180, amp: 0.16, decay: 0.0022, phase: 1.1 },
    ],
    noiseBuf: snapNoise,
    noiseAmp: 0.52,
    noiseAttack: 0.0001,
    noiseDecay: 0.0014,
  });

  // Secondary micro detent settle at 31 ms
  addMechTap(raw, sampleRate, 0.031, {
    amp: 0.42,
    bodyAmp: 0.28,
    fStart: 290,
    fEnd: 155,
    fTau: 0.003,
    bodyAttack: 0.00025,
    bodyDecay: 0.0055,
    modes: [
      { freq: 1680, amp: 0.26, decay: 0.0024, phase: 0.4 },
      { freq: 2950, amp: 0.14, decay: 0.0018, phase: 1.3 },
    ],
    noiseBuf: snapNoise,
    noiseAmp: 0.45,
    noiseAttack: 0.0001,
    noiseDecay: 0.0011,
  });

  return finalizeRawSamples(raw, sampleRate, { hpHz: 95, lpHz: 7800, fadeInSec: 0.0004, fadeOutSec: 0.015 });
}

// 2. ui-btn-press (~0.055s, 44100 Hz, standard): duller, weightier hard mechanical keycap bottoming-out thump
function synthBtnPress(sampleRate) {
  const totalSamples = Math.round(sampleRate * 0.055);
  const rng = createPrng(0x42505232);
  const keyTapNoise = bandPassNoise(totalSamples, sampleRate, 650, 2300, rng);
  const plateNoise = bandPassNoise(totalSamples, sampleRate, 200, 680, rng);
  const raw = new Float64Array(totalSamples);

  addMechTap(raw, sampleRate, 0.0005, {
    amp: 1.0,
    bodyAmp: 0.88,
    fStart: 245,
    fEnd: 88,
    fTau: 0.0046,
    bodyAttack: 0.00045,
    bodyDecay: 0.011,
    sat: 1.18,
    modes: [
      { freq: 345, amp: 0.28, decay: 0.0068, phase: 0.15 },
      { freq: 510, amp: 0.17, decay: 0.0048, phase: 0.65 },
      { freq: 940, amp: 0.14, decay: 0.0020, phase: 0.3 },
    ],
    noiseBuf: keyTapNoise,
    noiseAmp: 0.36,
    noiseAttack: 0.00012,
    noiseDecay: 0.0012,
  });

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    raw[i] += 0.34 * envAttackDecay(t, 0.0004, 0.0085) * plateNoise[i];
  }

  return finalizeRawSamples(raw, sampleRate, { hpHz: 68, lpHz: 4600, fadeInSec: 0.0003, fadeOutSec: 0.012 });
}

// 3. ui-btn-release (~0.05s, 44100 Hz, light): lighter, crisper keycap spring-back click from the same key
function synthBtnRelease(sampleRate) {
  const totalSamples = Math.round(sampleRate * 0.05);
  const rng = createPrng(0x42524c33);
  const upNoise = bandPassNoise(totalSamples, sampleRate, 1700, 5800, rng);
  const shellNoise = bandPassNoise(totalSamples, sampleRate, 600, 1800, rng);
  const raw = new Float64Array(totalSamples);

  addMechTap(raw, sampleRate, 0.0005, {
    amp: 1.0,
    bodyAmp: 0.42,
    fStart: 410,
    fEnd: 215,
    fTau: 0.003,
    bodyAttack: 0.0002,
    bodyDecay: 0.0055,
    sat: 1.04,
    modes: [
      { freq: 640, amp: 0.22, decay: 0.0042, phase: 0.25 },
      { freq: 1580, amp: 0.32, decay: 0.0024, phase: 0.85 },
      { freq: 2740, amp: 0.20, decay: 0.0018, phase: 1.4 },
    ],
    noiseBuf: upNoise,
    noiseAmp: 0.56,
    noiseAttack: 0.00009,
    noiseDecay: 0.0010,
  });

  // Subtle spring-back housing settle at 8.5 ms
  addMechTap(raw, sampleRate, 0.0085, {
    amp: 0.28,
    bodyAmp: 0.16,
    fStart: 480,
    fEnd: 260,
    fTau: 0.0025,
    bodyAttack: 0.00018,
    bodyDecay: 0.004,
    modes: [
      { freq: 2120, amp: 0.24, decay: 0.0020, phase: 0.5 },
      { freq: 3480, amp: 0.12, decay: 0.0014, phase: 1.1 },
    ],
    noiseBuf: upNoise,
    noiseAmp: 0.42,
    noiseAttack: 0.00008,
    noiseDecay: 0.0009,
  });

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    raw[i] += 0.18 * envAttackDecay(t, 0.0002, 0.0045) * shellNoise[i];
  }

  return finalizeRawSamples(raw, sampleRate, { hpHz: 145, lpHz: 8200, fadeInSec: 0.00025, fadeOutSec: 0.012 });
}

// 4. ui-confirm (~0.11s, 44100 Hz, standard): dry mechanical latch/relay confirm click-thud (NO synth melody/beep)
function synthConfirm(sampleRate) {
  const totalSamples = Math.round(sampleRate * 0.11);
  const rng = createPrng(0x434f4e34);
  const clickNoise = bandPassNoise(totalSamples, sampleRate, 1300, 4600, rng);
  const housingNoise = bandPassNoise(totalSamples, sampleRate, 280, 920, rng);
  const raw = new Float64Array(totalSamples);

  // Stage 1: Trigger release micro-click (0 ms)
  addMechTap(raw, sampleRate, 0.001, {
    amp: 0.64,
    bodyAmp: 0.40,
    fStart: 360,
    fEnd: 170,
    fTau: 0.0032,
    bodyAttack: 0.00025,
    bodyDecay: 0.0065,
    modes: [
      { freq: 1460, amp: 0.26, decay: 0.0025, phase: 0.3 },
      { freq: 2560, amp: 0.16, decay: 0.0019, phase: 0.9 },
    ],
    noiseBuf: clickNoise,
    noiseAmp: 0.50,
    noiseAttack: 0.0001,
    noiseDecay: 0.0012,
  });

  // Stage 2: Firm relay/latch seat click-thud (22 ms)
  addMechTap(raw, sampleRate, 0.022, {
    amp: 1.0,
    bodyAmp: 0.82,
    fStart: 275,
    fEnd: 108,
    fTau: 0.005,
    bodyAttack: 0.0004,
    bodyDecay: 0.013,
    sat: 1.14,
    modes: [
      { freq: 440, amp: 0.24, decay: 0.008, phase: 0.2 },
      { freq: 1180, amp: 0.22, decay: 0.0045, phase: 0.6 },
      { freq: 2090, amp: 0.14, decay: 0.0032, phase: 1.2 },
    ],
    noiseBuf: clickNoise,
    noiseAmp: 0.44,
    noiseAttack: 0.00012,
    noiseDecay: 0.0018,
  });

  for (let i = 0; i < totalSamples; i++) {
    const dt = i / sampleRate - 0.022;
    if (dt >= 0) {
      raw[i] += 0.28 * envAttackDecay(dt, 0.0004, 0.010) * housingNoise[i];
    }
  }

  return finalizeRawSamples(raw, sampleRate, { hpHz: 75, lpHz: 7200, fadeInSec: 0.0004, fadeOutSec: 0.018 });
}

// 5. ui-deny (~0.15s, 44100 Hz, standard): dry mechanical double-stop blocked clack (two short dull low knocks, NO synth buzzer)
function synthDeny(sampleRate) {
  const totalSamples = Math.round(sampleRate * 0.15);
  const rng = createPrng(0x44454e35);
  const knockNoise = bandPassNoise(totalSamples, sampleRate, 260, 1150, rng);
  const clackNoise = bandPassNoise(totalSamples, sampleRate, 800, 2400, rng);
  const raw = new Float64Array(totalSamples);

  // Knock 1 (1 ms)
  addMechTap(raw, sampleRate, 0.001, {
    amp: 0.92,
    bodyAmp: 0.85,
    fStart: 180,
    fEnd: 80,
    fTau: 0.0045,
    bodyAttack: 0.0005,
    bodyDecay: 0.0115,
    sat: 1.15,
    modes: [
      { freq: 245, amp: 0.28, decay: 0.0072, phase: 0.1 },
      { freq: 390, amp: 0.18, decay: 0.0052, phase: 0.7 },
    ],
    noiseBuf: knockNoise,
    noiseAmp: 0.42,
    noiseAttack: 0.0002,
    noiseDecay: 0.0042,
  });
  addMechTap(raw, sampleRate, 0.001, {
    amp: 0.35,
    bodyAmp: 0,
    noiseBuf: clackNoise,
    noiseAmp: 0.55,
    noiseAttack: 0.00012,
    noiseDecay: 0.0016,
  });

  // Knock 2 (58 ms): firmer, slightly lower blocked stop
  addMechTap(raw, sampleRate, 0.058, {
    amp: 1.0,
    bodyAmp: 0.90,
    fStart: 164,
    fEnd: 74,
    fTau: 0.0048,
    bodyAttack: 0.0005,
    bodyDecay: 0.013,
    sat: 1.18,
    modes: [
      { freq: 222, amp: 0.30, decay: 0.008, phase: 0.25 },
      { freq: 358, amp: 0.18, decay: 0.0056, phase: 0.85 },
    ],
    noiseBuf: knockNoise,
    noiseAmp: 0.45,
    noiseAttack: 0.0002,
    noiseDecay: 0.0048,
  });
  addMechTap(raw, sampleRate, 0.058, {
    amp: 0.38,
    bodyAmp: 0,
    noiseBuf: clackNoise,
    noiseAmp: 0.55,
    noiseAttack: 0.00012,
    noiseDecay: 0.0016,
  });

  return finalizeRawSamples(raw, sampleRate, { hpHz: 65, lpHz: 3800, fadeInSec: 0.0004, fadeOutSec: 0.020 });
}

// 6. ui-contract-stamp (~0.20s, 44100 Hz, heavy): heavy industrial ink-stamp ker-chunk + spring latch snap
function synthContractStamp(sampleRate) {
  const totalSamples = Math.round(sampleRate * 0.20);
  const rng = createPrng(0x53544d36);
  const deskNoise = bandPassNoise(totalSamples, sampleRate, 150, 720, rng);
  const steelNoise = bandPassNoise(totalSamples, sampleRate, 1000, 4000, rng);
  const snapNoise = bandPassNoise(totalSamples, sampleRate, 1600, 5200, rng);
  const raw = new Float64Array(totalSamples);

  // "ker-": guide-sleeve pre-contact slide & pin click (0-14 ms)
  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    if (t < 0.016) {
      raw[i] += 0.30 * envAttackDecay(t, 0.0004, 0.007) * steelNoise[i];
    }
  }
  addMechTap(raw, sampleRate, 0.003, {
    amp: 0.62,
    bodyAmp: 0.45,
    fStart: 320,
    fEnd: 165,
    fTau: 0.0032,
    bodyAttack: 0.0002,
    bodyDecay: 0.008,
    modes: [{ freq: 1120, amp: 0.28, decay: 0.0038 }],
    noiseBuf: steelNoise,
    noiseAmp: 0.44,
    noiseAttack: 0.0001,
    noiseDecay: 0.0018,
  });

  // "-CHUNK!": heavy stamp slam on desk/clipboard (16 ms)
  addMechTap(raw, sampleRate, 0.016, {
    amp: 1.0,
    bodyAmp: 0.96,
    fStart: 205,
    fEnd: 70,
    fTau: 0.0075,
    bodyAttack: 0.0005,
    bodyDecay: 0.030,
    sat: 1.38,
    modes: [
      { freq: 295, amp: 0.36, decay: 0.018, phase: 0.4 },
      { freq: 640, amp: 0.24, decay: 0.012, phase: 0.9 },
      { freq: 1140, amp: 0.14, decay: 0.008, phase: 1.3 },
    ],
    noiseBuf: steelNoise,
    noiseAmp: 0.40,
    noiseAttack: 0.00015,
    noiseDecay: 0.0032,
  });

  for (let i = 0; i < totalSamples; i++) {
    const dt = i / sampleRate - 0.016;
    if (dt >= 0) {
      raw[i] += 0.58 * envAttackDecay(dt, 0.0006, 0.022) * deskNoise[i];
    }
  }

  // Spring latch rebound snap (86 ms)
  addMechTap(raw, sampleRate, 0.086, {
    amp: 0.78,
    bodyAmp: 0.52,
    fStart: 330,
    fEnd: 145,
    fTau: 0.0036,
    bodyAttack: 0.00025,
    bodyDecay: 0.010,
    sat: 1.2,
    modes: [
      { freq: 1440, amp: 0.30, decay: 0.0055, phase: 0.4 },
      { freq: 2480, amp: 0.20, decay: 0.0040, phase: 1.0 },
      { freq: 3680, amp: 0.10, decay: 0.0028, phase: 0.6 },
    ],
    noiseBuf: snapNoise,
    noiseAmp: 0.52,
    noiseAttack: 0.00012,
    noiseDecay: 0.0020,
  });

  return finalizeRawSamples(raw, sampleRate, { hpHz: 66, lpHz: 7200, fadeInSec: 0.0004, fadeOutSec: 0.022, drive: 1.85 });
}

// 7. ui-equip-repair (~0.28s, 44100 Hz, standard): wrench/ratchet tightening double-bite + firm metal seat
function synthEquipRepair(sampleRate) {
  const totalSamples = Math.round(sampleRate * 0.28);
  const rng = createPrng(0x52455037);
  const pawlNoise = bandPassNoise(totalSamples, sampleRate, 1700, 5400, rng);
  const steelNoise = bandPassNoise(totalSamples, sampleRate, 420, 1850, rng);
  const raw = new Float64Array(totalSamples);

  const addRatchetClick = (t0, amp, pitchScale) => {
    addMechTap(raw, sampleRate, t0, {
      amp,
      bodyAmp: 0.42,
      fStart: 320 * pitchScale,
      fEnd: 145 * pitchScale,
      fTau: 0.0032,
      bodyAttack: 0.0002,
      bodyDecay: 0.0065,
      sat: 1.15,
      modes: [
        { freq: 1880 * pitchScale, amp: 0.28, decay: 0.0040, phase: 0.2 },
        { freq: 3120 * pitchScale, amp: 0.18, decay: 0.0028, phase: 0.9 },
      ],
      noiseBuf: pawlNoise,
      noiseAmp: 0.52,
      noiseAttack: 0.0001,
      noiseDecay: 0.0016,
    });
  };

  // Bite 1: 3 rapid ratchet teeth (2, 20, 37 ms)
  addRatchetClick(0.002, 0.70, 0.95);
  addRatchetClick(0.020, 0.76, 1.00);
  addRatchetClick(0.037, 0.82, 1.05);

  // Bite 2: 3 slightly tighter ratchet teeth (86, 102, 117 ms)
  addRatchetClick(0.086, 0.78, 1.06);
  addRatchetClick(0.102, 0.84, 1.12);
  addRatchetClick(0.117, 0.90, 1.18);

  // Subtle steel wrench sleeve friction under the two bites
  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const b1 = t >= 0.002 && t < 0.052 ? Math.sin(Math.PI * (t - 0.002) / 0.05) : 0;
    const b2 = t >= 0.086 && t < 0.136 ? Math.sin(Math.PI * (t - 0.086) / 0.05) : 0;
    raw[i] += 0.22 * (b1 + b2) * steelNoise[i];
  }

  // Firm metal torque seat clunk at 168 ms
  addMechTap(raw, sampleRate, 0.168, {
    amp: 1.0,
    bodyAmp: 0.92,
    fStart: 255,
    fEnd: 92,
    fTau: 0.0065,
    bodyAttack: 0.00045,
    bodyDecay: 0.021,
    sat: 1.28,
    modes: [
      { freq: 395, amp: 0.30, decay: 0.014, phase: 0.15 },
      { freq: 740, amp: 0.22, decay: 0.0115, phase: 0.6 },
      { freq: 1340, amp: 0.16, decay: 0.0085, phase: 1.1 },
      { freq: 2210, amp: 0.10, decay: 0.006, phase: 0.4 },
    ],
    noiseBuf: steelNoise,
    noiseAmp: 0.46,
    noiseAttack: 0.00018,
    noiseDecay: 0.0038,
  });

  return finalizeRawSamples(raw, sampleRate, { hpHz: 70, lpHz: 7400, fadeInSec: 0.0004, fadeOutSec: 0.025, drive: 1.5 });
}

// 8. ui-equip-buy (~0.18s, 44100 Hz, standard): mechanical counter wheel clicking/clacking cleanly one notch
function synthEquipBuy(sampleRate) {
  const totalSamples = Math.round(sampleRate * 0.18);
  const rng = createPrng(0x42555938);
  const gearNoise = bandPassNoise(totalSamples, sampleRate, 1300, 4600, rng);
  const drumNoise = bandPassNoise(totalSamples, sampleRate, 300, 1100, rng);
  const raw = new Float64Array(totalSamples);

  // Pawl release tick (1 ms)
  addMechTap(raw, sampleRate, 0.001, {
    amp: 0.72,
    bodyAmp: 0.46,
    fStart: 360,
    fEnd: 175,
    fTau: 0.0032,
    bodyAttack: 0.0002,
    bodyDecay: 0.007,
    modes: [
      { freq: 1740, amp: 0.28, decay: 0.0032, phase: 0.3 },
      { freq: 2880, amp: 0.16, decay: 0.0022, phase: 0.9 },
    ],
    noiseBuf: gearNoise,
    noiseAmp: 0.48,
    noiseAttack: 0.0001,
    noiseDecay: 0.0015,
  });

  // Counter drum advances and clacks one notch (24 ms)
  addMechTap(raw, sampleRate, 0.024, {
    amp: 1.0,
    bodyAmp: 0.86,
    fStart: 320,
    fEnd: 132,
    fTau: 0.0050,
    bodyAttack: 0.00035,
    bodyDecay: 0.016,
    sat: 1.24,
    modes: [
      { freq: 540, amp: 0.28, decay: 0.012, phase: 0.2 },
      { freq: 890, amp: 0.26, decay: 0.0095, phase: 0.55 },
      { freq: 1590, amp: 0.19, decay: 0.0065, phase: 1.05 },
      { freq: 2620, amp: 0.11, decay: 0.0042, phase: 0.7 },
    ],
    noiseBuf: gearNoise,
    noiseAmp: 0.46,
    noiseAttack: 0.00012,
    noiseDecay: 0.0024,
  });

  for (let i = 0; i < totalSamples; i++) {
    const dt = i / sampleRate - 0.024;
    if (dt >= 0) {
      raw[i] += 0.36 * envAttackDecay(dt, 0.0004, 0.012) * drumNoise[i];
    }
  }

  // Clean detent catch settle tick (66 ms)
  addMechTap(raw, sampleRate, 0.066, {
    amp: 0.62,
    bodyAmp: 0.38,
    fStart: 400,
    fEnd: 195,
    fTau: 0.003,
    bodyAttack: 0.00018,
    bodyDecay: 0.007,
    modes: [
      { freq: 1410, amp: 0.26, decay: 0.0042, phase: 0.4 },
      { freq: 2420, amp: 0.15, decay: 0.0028, phase: 1.1 },
    ],
    noiseBuf: gearNoise,
    noiseAmp: 0.46,
    noiseAttack: 0.0001,
    noiseDecay: 0.0015,
  });

  return finalizeRawSamples(raw, sampleRate, { hpHz: 80, lpHz: 7400, fadeInSec: 0.00035, fadeOutSec: 0.020, drive: 1.65 });
}

// 9. ui-upgrade-done (~0.32s, 22050 Hz, heavy): mechanical ratchet assembly + firm final lock-in clunk
function synthUpgradeDone(sampleRate) {
  const totalSamples = Math.round(sampleRate * 0.32);
  const rng = createPrng(0x55504739);
  const pawlNoise = bandPassNoise(totalSamples, sampleRate, 1100, 4000, rng);
  const steelNoise = bandPassNoise(totalSamples, sampleRate, 300, 1450, rng);
  const heavyNoise = bandPassNoise(totalSamples, sampleRate, 140, 680, rng);
  const raw = new Float64Array(totalSamples);

  // 5-tooth mechanical ratchet assembly wind-up (0-110 ms)
  const teethTimes = [0.002, 0.028, 0.053, 0.077, 0.100];
  for (let k = 0; k < teethTimes.length; k++) {
    const scale = 0.92 + k * 0.07;
    const amp = 0.78 + k * 0.06;
    addMechTap(raw, sampleRate, teethTimes[k], {
      amp,
      bodyAmp: 0.64,
      fStart: 270 * scale,
      fEnd: 122 * scale,
      fTau: 0.0045,
      bodyAttack: 0.0003,
      bodyDecay: 0.011,
      sat: 1.25,
      modes: [
        { freq: 1340 * scale, amp: 0.28, decay: 0.0055, phase: 0.4 * k },
        { freq: 2180 * scale, amp: 0.16, decay: 0.0036, phase: 1.0 },
      ],
      noiseBuf: pawlNoise,
      noiseAmp: 0.48,
      noiseAttack: 0.00014,
      noiseDecay: 0.0022,
    });
  }

  // Firm final industrial lock-in clunk (145 ms)
  addMechTap(raw, sampleRate, 0.145, {
    amp: 1.0,
    bodyAmp: 0.96,
    fStart: 196,
    fEnd: 72,
    fTau: 0.009,
    bodyAttack: 0.0007,
    bodyDecay: 0.038,
    sat: 1.45,
    modes: [
      { freq: 275, amp: 0.36, decay: 0.024, phase: 0.55 },
      { freq: 505, amp: 0.26, decay: 0.018, phase: 1.15 },
      { freq: 860, amp: 0.20, decay: 0.013, phase: 0.35 },
      { freq: 1460, amp: 0.13, decay: 0.009, phase: 0.85 },
    ],
    noiseBuf: steelNoise,
    noiseAmp: 0.44,
    noiseAttack: 0.0002,
    noiseDecay: 0.0048,
  });

  for (let i = 0; i < totalSamples; i++) {
    const dt = i / sampleRate - 0.145;
    if (dt >= 0) {
      raw[i] += 0.62 * envAttackDecay(dt, 0.0007, 0.030) * heavyNoise[i];
    }
  }

  // Final latch detent snap at 198 ms
  addMechTap(raw, sampleRate, 0.198, {
    amp: 0.66,
    bodyAmp: 0.44,
    fStart: 300,
    fEnd: 140,
    fTau: 0.0038,
    bodyAttack: 0.00025,
    bodyDecay: 0.010,
    modes: [
      { freq: 1280, amp: 0.26, decay: 0.0055, phase: 0.3 },
      { freq: 2140, amp: 0.15, decay: 0.0038, phase: 0.9 },
    ],
    noiseBuf: pawlNoise,
    noiseAmp: 0.44,
    noiseAttack: 0.00012,
    noiseDecay: 0.0020,
  });

  // Safe LPF well below 22050 Hz Nyquist (11025 Hz)
  return finalizeRawSamples(raw, sampleRate, { hpHz: 70, lpHz: 6400, fadeInSec: 0.00045, fadeOutSec: 0.028, drive: 2.2 });
}

const SPECS = [
  { id: 'ui-modal-close', sampleRate: 44100, tier: 'light', synthesize: synthModalClose },
  { id: 'ui-btn-press', sampleRate: 44100, tier: 'standard', synthesize: synthBtnPress },
  { id: 'ui-btn-release', sampleRate: 44100, tier: 'light', synthesize: synthBtnRelease },
  { id: 'ui-confirm', sampleRate: 44100, tier: 'standard', synthesize: synthConfirm },
  { id: 'ui-deny', sampleRate: 44100, tier: 'standard', synthesize: synthDeny },
  { id: 'ui-contract-stamp', sampleRate: 44100, tier: 'heavy', synthesize: synthContractStamp },
  { id: 'ui-equip-repair', sampleRate: 44100, tier: 'standard', synthesize: synthEquipRepair },
  { id: 'ui-equip-buy', sampleRate: 44100, tier: 'standard', synthesize: synthEquipBuy },
  { id: 'ui-upgrade-done', sampleRate: 22050, tier: 'heavy', synthesize: synthUpgradeDone },
];

function writeMonoPcm16Wav(filePath, samples, sampleRate) {
  const numSamples = samples.length;
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);

  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36, 'ascii');
  buf.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < numSamples; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    const int16 = Math.round(clamped * 32767);
    buf.writeInt16LE(int16, 44 + i * 2);
  }

  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, buf);
}

function runFfmpegEbur128(filePath, extraFilter = null) {
  const filterChain = extraFilter ? `${extraFilter},ebur128=peak=true` : 'ebur128=peak=true';
  const res = spawnSync('ffmpeg', ['-nostats', '-i', filePath, '-filter_complex', filterChain, '-f', 'null', '-'], {
    encoding: 'utf8',
  });
  if (res.error) {
    if (res.error.code === 'ENOENT') throw new Error('ffmpeg executable not found in PATH.');
    throw res.error;
  }
  if (res.status !== 0) {
    throw new Error(`ffmpeg ebur128 failed for ${filePath}:\n${res.stderr}`);
  }

  const log = `${res.stdout}\n${res.stderr}`;
  const summaryIdx = log.lastIndexOf('Summary:');
  const summary = summaryIdx >= 0 ? log.slice(summaryIdx) : log;
  const iMatch = summary.match(/I:\s*(-?\d+(?:\.\d+)?)\s*LUFS/);
  const peakMatch = summary.match(/Peak:\s*(-?\d+(?:\.\d+)?)\s*dBFS/);
  if (!iMatch || !peakMatch) {
    throw new Error(`Failed to parse ebur128 metrics for ${filePath}.\nLog:\n${summary}`);
  }
  return {
    lufs: Number(iMatch[1]),
    truePeak: Number(peakMatch[1]),
  };
}

function inspectWavMetrics(filePath) {
  const bytes = readFileSync(filePath);
  const text = at => bytes.toString('latin1', at, at + 4);
  if (text(0) !== 'RIFF' || text(8) !== 'WAVE') {
    throw new Error(`Invalid WAV container: ${filePath}`);
  }

  let format = 0;
  let channels = 0;
  let sampleRate = 0;
  let byteRate = 0;
  let bits = 0;
  let data = 0;
  let dataAt = 0;

  for (let at = 12; at + 8 <= bytes.length;) {
    const size = bytes.readUInt32LE(at + 4);
    const id = text(at);
    if (id === 'fmt ') {
      format = bytes.readUInt16LE(at + 8);
      channels = bytes.readUInt16LE(at + 10);
      sampleRate = bytes.readUInt32LE(at + 12);
      byteRate = bytes.readUInt32LE(at + 16);
      bits = bytes.readUInt16LE(at + 22);
    } else if (id === 'data') {
      data = size;
      dataAt = at + 8;
    }
    at += 8 + size + (size % 2);
  }

  const sampleCount = data / 2;
  let maxAmp = 0;
  let sum = 0;
  for (let i = dataAt; i + 2 <= dataAt + data; i += 2) {
    const val = bytes.readInt16LE(i) / 32768;
    sum += val;
    const abs = Math.abs(val);
    if (abs > maxAmp) maxAmp = abs;
  }

  return {
    format,
    channels,
    sampleRate,
    byteRate,
    bits,
    data,
    sampleCount,
    seconds: data / byteRate,
    sizeBytes: statSync(filePath).size,
    samplePeakDbfs: maxAmp === 0 ? -Infinity : 20 * Math.log10(maxAmp),
    dcOffset: sum / sampleCount,
    lastSample: bytes.readInt16LE(dataAt + data - 2),
  };
}

function processClip(spec) {
  const targetLufs = TIERS[spec.tier];
  const samples = spec.synthesize(spec.sampleRate);
  const tempRawWav = resolve(AUDIO_DIR, `.tmp-${spec.id}-raw.wav`);
  const outputWav = resolve(AUDIO_DIR, `${spec.id}.wav`);
  const loopCount = Math.max(7, Math.ceil((spec.sampleRate * 1.2) / samples.length));
  const loopFilter = `aloop=loop=${loopCount}:size=${samples.length}`;

  writeMonoPcm16Wav(tempRawWav, samples, spec.sampleRate);

  try {
    const directBefore = runFfmpegEbur128(tempRawWav);
    const activeBefore = directBefore.lufs <= -69.0
      ? runFfmpegEbur128(tempRawWav, loopFilter)
      : directBefore;

    const gainDb = targetLufs - activeBefore.lufs;
    const predictedPeak = directBefore.truePeak + gainDb;

    const filters = [`volume=${gainDb.toFixed(2)}dB`];
    let limited = false;
    if (predictedPeak > PEAK_CEILING_DBTP) {
      filters.push(`alimiter=limit=${LIMITER_CEILING_LINEAR}:attack=0.1:release=50:level=disabled`);
      limited = true;
    }

    const res = spawnSync(
      'ffmpeg',
      ['-y', '-nostats', '-i', tempRawWav, '-ac', '1', '-ar', String(spec.sampleRate), '-af', filters.join(','), '-c:a', 'pcm_s16le', outputWav],
      { encoding: 'utf8' },
    );
    if (res.error) throw res.error;
    if (res.status !== 0) {
      throw new Error(`ffmpeg normalize failed for ${spec.id}:\n${res.stderr}`);
    }

    let directAfter = runFfmpegEbur128(outputWav);
    let wavInfo = inspectWavMetrics(outputWav);

    // Safety pass: if inter-sample true peak still exceeded -1.0 dBTP, trim post-limiter output cleanly
    if (directAfter.truePeak > PEAK_CEILING_DBTP || wavInfo.samplePeakDbfs > SAMPLE_PEAK_CEILING_DBFS) {
      const overshootDb = Math.max(
        directAfter.truePeak - PEAK_CEILING_DBTP,
        wavInfo.samplePeakDbfs - SAMPLE_PEAK_CEILING_DBFS,
      );
      const trimDb = -(overshootDb + 0.15);
      const retryFilters = [...filters, `volume=${trimDb.toFixed(2)}dB`];
      const retry = spawnSync(
        'ffmpeg',
        ['-y', '-nostats', '-i', tempRawWav, '-ac', '1', '-ar', String(spec.sampleRate), '-af', retryFilters.join(','), '-c:a', 'pcm_s16le', outputWav],
        { encoding: 'utf8' },
      );
      if (retry.error) throw retry.error;
      if (retry.status !== 0) {
        throw new Error(`ffmpeg retry normalize failed for ${spec.id}:\n${retry.stderr}`);
      }
      directAfter = runFfmpegEbur128(outputWav);
      wavInfo = inspectWavMetrics(outputWav);
    }

    const activeAfter = runFfmpegEbur128(outputWav, loopFilter);

    const passed =
      wavInfo.format === 1 &&
      wavInfo.channels === 1 &&
      wavInfo.bits === 16 &&
      wavInfo.sampleRate === spec.sampleRate &&
      wavInfo.samplePeakDbfs <= SAMPLE_PEAK_CEILING_DBFS &&
      directAfter.truePeak <= PEAK_CEILING_DBTP &&
      Math.abs(wavInfo.dcOffset) < 0.002 &&
      Math.abs(wavInfo.lastSample) <= 2;

    if (!passed) {
      process.exitCode = 1;
    }

    return {
      id: spec.id,
      tier: spec.tier,
      targetLufs,
      sampleRate: wavInfo.sampleRate,
      channels: wavInfo.channels,
      bits: wavInfo.bits,
      seconds: Number(wavInfo.seconds.toFixed(4)),
      sizeBytes: wavInfo.sizeBytes,
      dataBytes: wavInfo.data,
      byteRate: wavInfo.byteRate,
      samplePeakDbfs: Number(wavInfo.samplePeakDbfs.toFixed(2)),
      truePeakDbtp: Number(directAfter.truePeak.toFixed(2)),
      activeLufs: Number(activeAfter.lufs.toFixed(2)),
      dcOffset: Number(wavInfo.dcOffset.toFixed(6)),
      lastSample: wavInfo.lastSample,
      limited,
      passed,
    };
  } finally {
    if (existsSync(tempRawWav)) {
      unlinkSync(tempRawWav);
    }
  }
}

function main() {
  const results = SPECS.map(processClip);
  console.log(JSON.stringify(results, null, 2));
}

main();
