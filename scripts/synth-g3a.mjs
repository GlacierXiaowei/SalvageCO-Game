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
const LIMITER_CEILING_LINEAR = 0.85; // ~ -1.41 dBFS sample ceiling so 4x oversampled true peak stays <= -1.0 dBTP

// ---------------------------------------------------------------------------
// Deterministic PRNG & Core DSP Helpers
// ---------------------------------------------------------------------------

function createPrng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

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

/** Filters a loop buffer over 2 concatenated periods and slices the 2nd period so filter state wraps seamlessly. */
function applyBiquadCircular(samples, coeffs) {
  const n = samples.length;
  const doubled = new Float64Array(n * 2);
  doubled.set(samples, 0);
  doubled.set(samples, n);
  const filtered = applyBiquad(doubled, coeffs);
  return filtered.slice(n, n * 2);
}

function highPassCoeffs(freq, sampleRate, q = Math.SQRT1_2) {
  const w0 = (2 * Math.PI * Math.min(freq, sampleRate * 0.45)) / sampleRate;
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
  const w0 = (2 * Math.PI * Math.min(freq, sampleRate * 0.45)) / sampleRate;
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

function bandPassNoise(length, sampleRate, lowHz, highHz, rng, q = Math.SQRT1_2) {
  const white = new Float64Array(length);
  for (let i = 0; i < length; i++) {
    white[i] = rng() + rng() - 1;
  }
  const hp = applyBiquad(white, highPassCoeffs(lowHz, sampleRate, q));
  return applyBiquad(hp, lowPassCoeffs(highHz, sampleRate, q));
}

/** Creates a seamless circular noise bed by equal-power crossfading an extended buffer before circular filtering. */
function createCircularBandNoise(length, sampleRate, lowHz, highHz, rng, q = Math.SQRT1_2) {
  const xfade = Math.min(Math.round(0.10 * sampleRate), Math.floor(length / 4));
  const raw = new Float64Array(length + xfade);
  for (let i = 0; i < raw.length; i++) {
    raw[i] = rng() + rng() - 1;
  }
  const looped = new Float64Array(length);
  looped.set(raw.subarray(0, length), 0);
  for (let i = 0; i < xfade; i++) {
    const u = i / xfade;
    const wIn = Math.sin(0.5 * Math.PI * u);
    const wOut = Math.cos(0.5 * Math.PI * u);
    looped[i] = wIn * raw[i] + wOut * raw[length + i];
  }
  const hp = applyBiquadCircular(looped, highPassCoeffs(lowHz, sampleRate, q));
  return applyBiquadCircular(hp, lowPassCoeffs(highHz, sampleRate, q));
}

/** Cytomic TPT SVF time-varying filter (unconditionally stable under fast cutoff sweeps). */
function applyTimeVaryingSvf(samples, sampleRate, mode, freqAtSample, q = 1.2) {
  const out = new Float64Array(samples.length);
  const k = 1 / q;
  let ic1eq = 0;
  let ic2eq = 0;
  for (let i = 0; i < samples.length; i++) {
    const fc = Math.max(20, Math.min(sampleRate * 0.43, freqAtSample(i)));
    const g = Math.tan((Math.PI * fc) / sampleRate);
    const a1 = 1 / (1 + g * (g + k));
    const a2 = g * a1;
    const a3 = g * a2;
    const v0 = samples[i];
    const v3 = v0 - ic2eq;
    const v1 = a1 * ic1eq + a2 * v3;
    const v2 = ic2eq + a2 * ic1eq + a3 * v3;
    ic1eq = 2 * v1 - ic1eq;
    ic2eq = 2 * v2 - ic2eq;
    out[i] = mode === 'bp' ? v1 : v2;
  }
  return out;
}

function addSample(buf, idx, val, circular) {
  if (circular) {
    const n = buf.length;
    const wrapped = ((idx % n) + n) % n;
    buf[wrapped] += val;
  } else if (idx >= 0 && idx < buf.length) {
    buf[idx] += val;
  }
}

/** Realistic underwater bubble: damped sinusoid with subtle upward pitch chirp as gas settles. */
function addBubble(buf, sr, startSec, f0, chirpRatio, decaySec, amp, phase = 0, circular = false) {
  const startIdx = Math.round(startSec * sr);
  const durSamples = Math.min(buf.length, Math.ceil(decaySec * 5.5 * sr));
  const attackTau = 0.0007;
  let phi = phase;
  for (let k = 0; k < durSamples; k++) {
    const t = k / sr;
    const instFreq = f0 * (1 + chirpRatio * (1 - Math.exp(-t / (decaySec * 0.45))));
    phi += (2 * Math.PI * instFreq) / sr;
    const env = (1 - Math.exp(-t / attackTau)) * Math.exp(-t / decaySec);
    addSample(buf, startIdx + k, amp * env * Math.sin(phi), circular);
  }
}

function addBubbleStream(
  buf,
  sr,
  rng,
  {
    startSec,
    endSec,
    count,
    fMin,
    fMax,
    decayMin = 0.009,
    decayMax = 0.024,
    ampMin = 0.03,
    ampMax = 0.11,
    chirpMin = 0.12,
    chirpMax = 0.28,
    circular = false,
  },
) {
  const span = Math.max(0.005, endSec - startSec);
  for (let b = 0; b < count; b++) {
    const frac = (b + 0.15 + 0.7 * rng()) / count;
    const t0 = startSec + frac * span;
    const f0 = fMin * Math.pow(fMax / fMin, rng());
    const decay = decayMin + (decayMax - decayMin) * rng();
    const amp = ampMin + (ampMax - ampMin) * rng();
    const chirp = chirpMin + (chirpMax - chirpMin) * rng();
    addBubble(buf, sr, t0, f0, chirp, decay, amp, rng() * Math.PI * 2, circular);
  }
}

/** Adds damped physical modal hit (latches, steel shafts, breech locks, shell impacts). */
function addModalHit(buf, sr, startSec, modes, masterAmp, attackTau = 0.00035, circular = false) {
  const startIdx = Math.round(startSec * sr);
  let maxDecay = 0.01;
  for (const m of modes) {
    if (m.decay > maxDecay) maxDecay = m.decay;
  }
  const durSamples = Math.min(buf.length, Math.ceil(maxDecay * 5.5 * sr));
  for (let k = 0; k < durSamples; k++) {
    const t = k / sr;
    const onset = 1 - Math.exp(-t / attackTau);
    let s = 0;
    for (const m of modes) {
      const fEnd = m.freq;
      const fStart = m.fStart ?? fEnd;
      const fTau = m.fTau ?? 0.004;
      const phi = m.fStart
        ? 2 * Math.PI * (fEnd * t + (fStart - fEnd) * fTau * (1 - Math.exp(-t / fTau))) + (m.phase ?? 0)
        : 2 * Math.PI * fEnd * t + (m.phase ?? 0);
      s += m.amp * Math.exp(-t / m.decay) * Math.sin(phi);
    }
    addSample(buf, startIdx + k, masterAmp * onset * s, circular);
  }
}

/** Adds short filtered noise burst for mechanical contacts, clicks, or wet tears. */
function addNoiseBurst(buf, sr, startSec, attackSec, decaySec, lowHz, highHz, amp, rng, circular = false) {
  const startIdx = Math.round(startSec * sr);
  const durSamples = Math.min(buf.length, Math.ceil((attackSec + decaySec * 5.5) * sr));
  const noise = bandPassNoise(durSamples, sr, lowHz, highHz, rng);
  for (let k = 0; k < durSamples; k++) {
    const t = k / sr;
    const env = (1 - Math.exp(-t / Math.max(0.0001, attackSec))) * Math.exp(-t / decaySec);
    addSample(buf, startIdx + k, amp * env * noise[k], circular);
  }
}

function scaleWithCrestControl(filtered, crestLimit = 3.8) {
  let peak = 0;
  let sumSq = 0;
  for (let i = 0; i < filtered.length; i++) {
    const v = filtered[i];
    sumSq += v * v;
    const abs = Math.abs(v);
    if (abs > peak) peak = abs;
  }
  const rms = Math.sqrt(sumSq / filtered.length) || 1;
  // Softly tame extreme 1ms transient spikes so heavy/mechanical clips reach target LUFS without clipping
  if (peak / rms > crestLimit) {
    const drive = 1 / (rms * (crestLimit * 0.88));
    peak = 0;
    for (let i = 0; i < filtered.length; i++) {
      filtered[i] = Math.tanh(filtered[i] * drive);
      const abs = Math.abs(filtered[i]);
      if (abs > peak) peak = abs;
    }
  }
  const preScale = peak > 0 ? 0.72 / peak : 1;
  for (let i = 0; i < filtered.length; i++) filtered[i] *= preScale;
  return filtered;
}

/** Finalize one-shot clip: HPF/LPF -> DC removal -> short fade-in/out -> crest control & peak pre-scale. */
function finalizeOneShot(raw, sr, hpHz, lpHz, fadeInSec = 0.0005, fadeOutSec = 0.014) {
  const hp = applyBiquad(raw, highPassCoeffs(hpHz, sr));
  const filtered = applyBiquad(hp, lowPassCoeffs(lpHz, sr));

  let sum = 0;
  for (let i = 0; i < filtered.length; i++) sum += filtered[i];
  const mean = sum / filtered.length;
  for (let i = 0; i < filtered.length; i++) filtered[i] -= mean;

  const fadeInSamples = Math.max(1, Math.round(fadeInSec * sr));
  for (let i = 0; i < fadeInSamples && i < filtered.length; i++) {
    const u = i / fadeInSamples;
    filtered[i] *= 0.5 * (1 - Math.cos(Math.PI * u));
  }

  const fadeOutSamples = Math.max(2, Math.round(fadeOutSec * sr));
  const fadeStart = Math.max(0, filtered.length - fadeOutSamples);
  for (let i = 0; i < fadeOutSamples && fadeStart + i < filtered.length; i++) {
    const u = i / (fadeOutSamples - 1);
    filtered[fadeStart + i] *= 0.5 * (1 + Math.cos(Math.PI * u));
  }
  filtered[filtered.length - 1] = 0;

  return scaleWithCrestControl(filtered, 3.8);
}

/** Finalize seamless loop: circular HPF/LPF -> DC removal -> soft peak control -> peak pre-scale. */
function finalizeLoop(raw, sr, hpHz, lpHz) {
  const hp = applyBiquadCircular(raw, highPassCoeffs(hpHz, sr));
  const filtered = applyBiquadCircular(hp, lowPassCoeffs(lpHz, sr));

  let sum = 0;
  for (let i = 0; i < filtered.length; i++) sum += filtered[i];
  const mean = sum / filtered.length;
  for (let i = 0; i < filtered.length; i++) filtered[i] -= mean;

  return scaleWithCrestControl(filtered, 3.4);
}

// ---------------------------------------------------------------------------
// 18 Clip Synthesizers
// ---------------------------------------------------------------------------

function synthToolSwitchDown(sr, totalSamples, rng) {
  const buf = new Float64Array(totalSamples);
  // Stage 1 (0-18ms): holster unclip detent release click + polymer thumb release
  addModalHit(
    buf,
    sr,
    0.001,
    [
      { fStart: 320, freq: 145, fTau: 0.003, decay: 0.007, amp: 0.55, phase: 0.1 },
      { freq: 1180, decay: 0.0045, amp: 0.42, phase: 0.5 },
      { freq: 2450, decay: 0.0032, amp: 0.30, phase: 1.1 },
    ],
    0.75,
    0.00018,
  );
  addNoiseBurst(buf, sr, 0.001, 0.00015, 0.0035, 1300, 4600, 0.42, rng);

  // Stage 2 (26-56ms): softer clip spring settle rebound
  addModalHit(
    buf,
    sr,
    0.027,
    [
      { fStart: 220, freq: 110, fTau: 0.003, decay: 0.008, amp: 0.36, phase: 0.2 },
      { freq: 890, decay: 0.0048, amp: 0.22, phase: 0.8 },
      { freq: 1880, decay: 0.003, amp: 0.15, phase: 0.3 },
    ],
    0.55,
    0.00025,
  );
  addNoiseBurst(buf, sr, 0.027, 0.0002, 0.0028, 900, 3200, 0.20, rng);

  return finalizeOneShot(buf, sr, 75, 5500, 0.0003, 0.009);
}

function synthToolSwitchUp(sr, totalSamples, rng) {
  const buf = new Float64Array(totalSamples);
  // Stage 1 (0-22ms): tool handle seating into palm/grip
  addModalHit(
    buf,
    sr,
    0.001,
    [
      { fStart: 210, freq: 92, fTau: 0.004, decay: 0.011, amp: 0.55, phase: 0.15 },
      { freq: 480, decay: 0.006, amp: 0.25, phase: 0.7 },
    ],
    0.65,
    0.0003,
  );
  addNoiseBurst(buf, sr, 0.002, 0.0004, 0.006, 380, 1450, 0.32, rng);

  // Stage 2 (28-68ms): firmer metallic lock-in snap detent
  addModalHit(
    buf,
    sr,
    0.029,
    [
      { fStart: 380, freq: 165, fTau: 0.003, decay: 0.009, amp: 0.52, phase: 0.2 },
      { freq: 1160, decay: 0.0085, amp: 0.48, phase: 0.4 },
      { freq: 2210, decay: 0.0062, amp: 0.36, phase: 1.0 },
      { freq: 3560, decay: 0.0042, amp: 0.22, phase: 0.2 },
    ],
    0.85,
    0.00015,
  );
  addNoiseBurst(buf, sr, 0.029, 0.00015, 0.0035, 1600, 5200, 0.45, rng);

  return finalizeOneShot(buf, sr, 75, 6200, 0.0003, 0.010);
}

function synthMeleeSwing(sr, totalSamples, rng) {
  const buf = new Float64Array(totalSamples);
  // Heavy turbulent water-displacement noise shaped by velocity curve
  const rawWater = new Float64Array(totalSamples);
  for (let i = 0; i < totalSamples; i++) {
    rawWater[i] = rng() + rng() - 1;
  }
  const sweptWater = applyTimeVaryingSvf(
    rawWater,
    sr,
    'bp',
    (i) => {
      const t = i / sr;
      // Peaks around t=0.075s
      const bell = Math.exp(-Math.pow((t - 0.075) / 0.055, 2));
      return 145 + 340 * bell;
    },
    1.35,
  );
  const darkChurn = bandPassNoise(totalSamples, sr, 65, 290, rng);

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sr;
    const strokeEnv = Math.sin(Math.PI * Math.min(1, t / 0.20)) * Math.exp(-t / 0.14);
    const pressurePulse = Math.exp(-Math.pow((t - 0.068) / 0.032, 2)) * Math.sin(2 * Math.PI * 72 * t);
    buf[i] = 1.65 * strokeEnv * sweptWater[i] + 0.95 * strokeEnv * darkChurn[i] + 0.22 * pressurePulse;
  }

  // Subtle wake micro-bubbles
  addBubbleStream(buf, sr, rng, {
    startSec: 0.085,
    endSec: 0.195,
    count: 8,
    fMin: 280,
    fMax: 780,
    decayMin: 0.011,
    decayMax: 0.022,
    ampMin: 0.035,
    ampMax: 0.08,
  });

  return finalizeOneShot(buf, sr, 42, 2050, 0.004, 0.025);
}

function synthLanceStab(sr, totalSamples, rng) {
  const buf = new Float64Array(totalSamples);
  // Fast collar/shaft thrust impulse at start
  addModalHit(
    buf,
    sr,
    0.002,
    [
      { fStart: 280, freq: 115, fTau: 0.004, decay: 0.012, amp: 0.45 },
      { freq: 720, decay: 0.009, amp: 0.24 },
      { freq: 1460, decay: 0.0055, amp: 0.18 },
    ],
    0.65,
    0.0002,
  );

  // Sleek pointed hydrodynamic slice (higher velocity sweep than crowbar)
  const rawSlice = new Float64Array(totalSamples);
  for (let i = 0; i < totalSamples; i++) rawSlice[i] = rng() + rng() - 1;
  const sweptSlice = applyTimeVaryingSvf(
    rawSlice,
    sr,
    'bp',
    (i) => {
      const t = i / sr;
      return 260 + 820 * Math.exp(-t / 0.055);
    },
    1.85,
  );
  const wakeFizz = bandPassNoise(totalSamples, sr, 450, 2300, rng);

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sr;
    const jabEnv = (1 - Math.exp(-t / 0.008)) * Math.exp(-t / 0.068);
    const wakeEnv = (1 - Math.exp(-Math.max(0, t - 0.02) / 0.025)) * Math.exp(-t / 0.105);
    buf[i] += 1.9 * jabEnv * sweptSlice[i] + 0.55 * wakeEnv * wakeFizz[i];
  }

  // Crisp cavitation bubble trail
  addBubbleStream(buf, sr, rng, {
    startSec: 0.035,
    endSec: 0.215,
    count: 18,
    fMin: 560,
    fMax: 2050,
    decayMin: 0.007,
    decayMax: 0.016,
    ampMin: 0.035,
    ampMax: 0.10,
  });

  return finalizeOneShot(buf, sr, 55, 2700, 0.001, 0.024);
}

function synthLanceChargeLoop(sr, totalSamples, rng) {
  const buf = new Float64Array(totalSamples);
  const baseHz = sr / totalSamples; // 1.25 Hz for 17640 samples @ 22050 Hz

  const fluidHiss = createCircularBandNoise(totalSamples, sr, 280, 1450, rng, 0.85);
  const lowChurn = createCircularBandNoise(totalSamples, sr, 65, 240, rng, 0.8);

  // Hydro-coil tension thrum: pulsed hydraulic/coil vibration at integer multiples of baseHz
  // 40 cycles = 50 Hz, 60 cycles = 75 Hz, 120 cycles = 150 Hz; slow pressure throb at 2 cycles = 2.5 Hz
  for (let i = 0; i < totalSamples; i++) {
    const u = i / totalSamples;
    const p1 = 2 * Math.PI * 40 * u; // 50 Hz
    const p2 = 2 * Math.PI * 60 * u; // 75 Hz
    const p3 = 2 * Math.PI * 120 * u; // 150 Hz
    const throb = 0.78 + 0.22 * Math.sin(2 * Math.PI * 2 * u);
    const flutter = 0.88 + 0.12 * Math.sin(2 * Math.PI * 7 * u + 0.7);

    // Nonlinear mechanical pulse (gritty hydro-coil hum, NOT clean sine)
    const rawCoil = 0.55 * Math.sin(p1) + 0.38 * Math.sin(p2 + 0.4) + 0.18 * Math.sin(p3 + 0.9);
    const coil = Math.tanh(2.1 * rawCoil) * throb * flutter;

    // Modulated pressurized fluid hiss + low hydro churn
    const fluid = (0.75 + 0.25 * Math.sin(2 * Math.PI * 2 * u + 0.3)) * fluidHiss[i];
    buf[i] = 0.34 * coil + 0.58 * fluid + 0.55 * lowChurn[i];
  }

  // Continuous circular stream of micro-bubbles around pressurized coil
  addBubbleStream(buf, sr, rng, {
    startSec: 0,
    endSec: totalSamples / sr,
    count: 24,
    fMin: 420,
    fMax: 1450,
    decayMin: 0.011,
    decayMax: 0.026,
    ampMin: 0.04,
    ampMax: 0.11,
    circular: true,
  });

  return finalizeLoop(buf, sr, 45, 1950);
}

function synthLanceThrust(sr, totalSamples, rng) {
  const buf = new Float64Array(totalSamples);
  // 0-25ms: heavy hydro-coil release latch slam
  addModalHit(
    buf,
    sr,
    0.001,
    [
      { fStart: 165, freq: 52, fTau: 0.009, decay: 0.035, amp: 0.85 },
      { freq: 590, decay: 0.014, amp: 0.35 },
      { freq: 1190, decay: 0.009, amp: 0.25 },
      { freq: 1920, decay: 0.006, amp: 0.16 },
    ],
    0.95,
    0.0003,
  );

  // Violent water-ripping surge
  const rawSurge = new Float64Array(totalSamples);
  for (let i = 0; i < totalSamples; i++) rawSurge[i] = rng() + rng() - 1;
  const ripNoise = applyTimeVaryingSvf(
    rawSurge,
    sr,
    'bp',
    (i) => {
      const t = i / sr;
      return 240 + 1350 * Math.exp(-t / 0.085);
    },
    1.15,
  );
  const subChurn = bandPassNoise(totalSamples, sr, 45, 220, rng);

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sr;
    const surgeEnv = (1 - Math.exp(-t / 0.007)) * Math.exp(-t / 0.125);
    const subEnv = (1 - Math.exp(-t / 0.012)) * Math.exp(-t / 0.155);
    buf[i] += 2.2 * surgeEnv * Math.tanh(1.5 * ripNoise[i]) + 1.3 * subEnv * subChurn[i];
  }

  // Dense turbulent cavitation wake
  addBubbleStream(buf, sr, rng, {
    startSec: 0.045,
    endSec: 0.385,
    count: 34,
    fMin: 260,
    fMax: 1750,
    decayMin: 0.010,
    decayMax: 0.028,
    ampMin: 0.04,
    ampMax: 0.13,
  });

  return finalizeOneShot(buf, sr, 38, 2800, 0.0006, 0.032);
}

function synthHarpoonFire(sr, totalSamples, rng) {
  const buf = new Float64Array(totalSamples);
  // 1. Trigger sear & bolt rail release snap (0-16ms)
  addModalHit(
    buf,
    sr,
    0.0005,
    [
      { freq: 1380, decay: 0.006, amp: 0.45 },
      { freq: 2480, decay: 0.0045, amp: 0.35 },
      { freq: 3820, decay: 0.0032, amp: 0.20 },
    ],
    0.80,
    0.00015,
  );
  addNoiseBurst(buf, sr, 0.0005, 0.00015, 0.004, 1500, 5000, 0.55, rng);

  // 2. Taut composite bowstring twang-snap underwater (3-135ms)
  // Stiff string partials: f_n = n * f(t) * sqrt(1 + B*n^2), damped fast by water
  const stringModes = [1, 2, 3, 4, 5];
  const B = 0.014;
  const fStart = 158;
  const fEnd = 104;
  const fTau = 0.014;
  for (let i = 0; i < totalSamples; i++) {
    const t = i / sr - 0.002;
    if (t < 0) continue;
    const attack = 1 - Math.exp(-t / 0.0009);
    const phiBase = 2 * Math.PI * (fEnd * t + (fStart - fEnd) * fTau * (1 - Math.exp(-t / fTau)));
    let str = 0;
    for (let idx = 0; idx < stringModes.length; idx++) {
      const n = stringModes[idx];
      const stiff = Math.sqrt(1 + B * n * n);
      const decay = 0.052 / Math.pow(n, 0.72);
      const amp = 0.48 / Math.pow(n, 1.05);
      str += amp * Math.exp(-t / decay) * Math.sin(n * stiff * phiBase + idx * 0.4);
    }
    buf[i] += 0.92 * attack * Math.tanh(1.45 * str);
  }

  // 3. Bolt water wake & wake bubbles (20-265ms)
  const rawWake = new Float64Array(totalSamples);
  for (let i = 0; i < totalSamples; i++) rawWake[i] = rng() + rng() - 1;
  const wake = applyTimeVaryingSvf(
    rawWake,
    sr,
    'bp',
    (i) => 380 + 1250 * Math.exp(-(i / sr) / 0.075),
    1.5,
  );
  for (let i = 0; i < totalSamples; i++) {
    const t = i / sr;
    if (t < 0.014) continue;
    const env = (1 - Math.exp(-(t - 0.014) / 0.012)) * Math.exp(-t / 0.088);
    buf[i] += 1.45 * env * wake[i];
  }

  addBubbleStream(buf, sr, rng, {
    startSec: 0.05,
    endSec: 0.255,
    count: 14,
    fMin: 520,
    fMax: 1850,
    decayMin: 0.008,
    decayMax: 0.019,
    ampMin: 0.03,
    ampMax: 0.085,
  });

  return finalizeOneShot(buf, sr, 52, 3400, 0.0004, 0.025);
}

function synthHarpoonReload(sr, totalSamples, rng) {
  const buf = new Float64Array(totalSamples);
  // 1. Underwater braided-cable draw: 8 tightening ratchet pawl clicks + cable tension rub
  const clicks = [0.018, 0.054, 0.088, 0.120, 0.150, 0.178, 0.205, 0.230];
  for (let c = 0; c < clicks.length; c++) {
    const pitchScale = 1 + c * 0.045;
    addModalHit(
      buf,
      sr,
      clicks[c],
      [
        { freq: 920 * pitchScale, decay: 0.0055, amp: 0.36 },
        { freq: 1860 * pitchScale, decay: 0.004, amp: 0.26 },
        { freq: 2950 * pitchScale, decay: 0.0028, amp: 0.15 },
      ],
      0.52,
      0.00018,
    );
    addNoiseBurst(buf, sr, clicks[c], 0.0002, 0.0035, 1100, 3600, 0.22, rng);
  }

  const cableRub = bandPassNoise(totalSamples, sr, 420, 1750, rng);
  const waterChurn = bandPassNoise(totalSamples, sr, 90, 380, rng);
  for (let i = 0; i < totalSamples; i++) {
    const t = i / sr;
    if (t > 0.010 && t < 0.255) {
      const env = Math.sin(Math.PI * ((t - 0.010) / 0.245));
      buf[i] += 0.38 * env * cableRub[i] + 0.32 * env * waterChurn[i];
    }
  }

  // 2. Crisp metal bolt breech lock (two-stage seat + snap lock)
  addModalHit(
    buf,
    sr,
    0.272,
    [
      { fStart: 320, freq: 155, fTau: 0.004, decay: 0.011, amp: 0.45 },
      { freq: 1080, decay: 0.007, amp: 0.32 },
    ],
    0.72,
    0.00025,
  );
  addModalHit(
    buf,
    sr,
    0.312,
    [
      { fStart: 420, freq: 195, fTau: 0.003, decay: 0.010, amp: 0.55 },
      { freq: 1480, decay: 0.011, amp: 0.52 },
      { freq: 2620, decay: 0.0075, amp: 0.38 },
      { freq: 3850, decay: 0.0045, amp: 0.22 },
    ],
    0.92,
    0.00015,
  );
  addNoiseBurst(buf, sr, 0.312, 0.00015, 0.004, 1500, 4400, 0.42, rng);

  return finalizeOneShot(buf, sr, 60, 3900, 0.002, 0.025);
}

function synthHarpoonStick(sr, totalSamples, rng) {
  const buf = new Float64Array(totalSamples);
  // 1. Heavy steel dart punching into bulkhead plate
  addModalHit(
    buf,
    sr,
    0.0005,
    [
      { fStart: 220, freq: 78, fTau: 0.005, decay: 0.018, amp: 0.72 },
      { freq: 235, decay: 0.024, amp: 0.42 },
      { freq: 1420, decay: 0.005, amp: 0.38 },
      { freq: 2780, decay: 0.0035, amp: 0.24 },
    ],
    0.95,
    0.00015,
  );
  addNoiseBurst(buf, sr, 0.0005, 0.00015, 0.0045, 950, 4200, 0.58, rng);

  // 2. Damped steel shaft bending vibration underwater
  addModalHit(
    buf,
    sr,
    0.004,
    [
      { fStart: 342, freq: 312, fTau: 0.009, decay: 0.044, amp: 0.56, phase: 0.1 },
      { freq: 685, decay: 0.032, amp: 0.36, phase: 0.6 },
      { freq: 1140, decay: 0.021, amp: 0.22, phase: 1.3 },
      { freq: 1760, decay: 0.013, amp: 0.12, phase: 0.4 },
    ],
    0.72,
    0.0012,
  );

  addBubbleStream(buf, sr, rng, {
    startSec: 0.018,
    endSec: 0.135,
    count: 6,
    fMin: 480,
    fMax: 1250,
    decayMin: 0.008,
    decayMax: 0.016,
    ampMin: 0.025,
    ampMax: 0.06,
  });

  return finalizeOneShot(buf, sr, 50, 3600, 0.0003, 0.020);
}

function synthHarpoonRetrieve(sr, totalSamples, rng) {
  const buf = new Float64Array(totalSamples);
  // 1. Metallic dart tug-free scrape
  addNoiseBurst(buf, sr, 0.002, 0.002, 0.014, 1200, 3400, 0.42, rng);
  addModalHit(
    buf,
    sr,
    0.006,
    [
      { freq: 1580, decay: 0.011, amp: 0.34 },
      { freq: 2740, decay: 0.007, amp: 0.22 },
    ],
    0.58,
    0.0005,
  );

  // 2. Underwater tug-free vacuum suction pop (fast upward cavity collapse)
  addBubble(buf, sr, 0.036, 155, 1.45, 0.012, 0.68, 0.0);
  addNoiseBurst(buf, sr, 0.036, 0.0004, 0.006, 350, 1800, 0.36, rng);

  // 3. Small trailing bubbles + reel catch tick
  addBubbleStream(buf, sr, rng, {
    startSec: 0.056,
    endSec: 0.140,
    count: 4,
    fMin: 640,
    fMax: 1380,
    decayMin: 0.009,
    decayMax: 0.018,
    ampMin: 0.06,
    ampMax: 0.14,
  });

  return finalizeOneShot(buf, sr, 55, 3400, 0.0006, 0.016);
}

function synthShotgunFire(sr, totalSamples, rng) {
  const buf = new Float64Array(totalSamples);
  // 1. Pneumatic exhaust valve punch + hydro shockwave boom
  addModalHit(
    buf,
    sr,
    0.0005,
    [
      { fStart: 135, freq: 38, fTau: 0.018, decay: 0.075, amp: 1.05 },
      { fStart: 260, freq: 72, fTau: 0.011, decay: 0.042, amp: 0.65 },
      { freq: 520, decay: 0.012, amp: 0.25 },
    ],
    1.15,
    0.0002,
  );

  // 2. Compressed-air blast turbulence + underwater boom body
  const blastNoise = bandPassNoise(totalSamples, sr, 70, 1650, rng);
  const airCrack = bandPassNoise(totalSamples, sr, 650, 3200, rng);
  for (let i = 0; i < totalSamples; i++) {
    const t = i / sr;
    const boomEnv = (1 - Math.exp(-t / 0.0012)) * Math.exp(-t / 0.095);
    const crackEnv = (1 - Math.exp(-t / 0.0005)) * Math.exp(-t / 0.048);
    buf[i] += 1.95 * boomEnv * Math.tanh(1.6 * blastNoise[i]) + 1.15 * crackEnv * airCrack[i];
  }

  // 3. Compressed air/water cavitation crackle: dense collapsing bubbles + micro-snaps
  addBubbleStream(buf, sr, rng, {
    startSec: 0.030,
    endSec: 0.395,
    count: 48,
    fMin: 320,
    fMax: 2650,
    decayMin: 0.006,
    decayMax: 0.022,
    ampMin: 0.045,
    ampMax: 0.145,
    chirpMin: 0.15,
    chirpMax: 0.35,
  });

  // Extra sporadic cavitation micro-pop bursts in wake
  for (let c = 0; c < 18; c++) {
    const t0 = 0.045 + 0.31 * Math.pow(rng(), 1.3);
    addNoiseBurst(buf, sr, t0, 0.0002, 0.005, 800, 2900, 0.24 * (1 - t0 / 0.42), rng);
  }

  return finalizeOneShot(buf, sr, 32, 2600, 0.0004, 0.036);
}

function synthShotgunReload(sr, totalSamples, rng) {
  const buf = new Float64Array(totalSamples);
  // 1. Twin-barrel break open (0.015 - 0.100s)
  addModalHit(
    buf,
    sr,
    0.014,
    [
      { freq: 1750, decay: 0.005, amp: 0.36 },
      { freq: 2920, decay: 0.0035, amp: 0.24 },
    ],
    0.65,
    0.00018,
  );
  addModalHit(
    buf,
    sr,
    0.044,
    [
      { fStart: 195, freq: 88, fTau: 0.006, decay: 0.018, amp: 0.62 },
      { freq: 430, decay: 0.014, amp: 0.36 },
      { freq: 820, decay: 0.009, amp: 0.25 },
    ],
    0.85,
    0.0003,
  );
  addNoiseBurst(buf, sr, 0.042, 0.001, 0.014, 320, 1600, 0.34, rng);

  // 2. Shell 1 load (slide + rim seat at 0.178s)
  addNoiseBurst(buf, sr, 0.130, 0.004, 0.018, 650, 2300, 0.28, rng);
  addModalHit(
    buf,
    sr,
    0.178,
    [
      { fStart: 310, freq: 145, fTau: 0.003, decay: 0.009, amp: 0.45 },
      { freq: 1290, decay: 0.007, amp: 0.38 },
      { freq: 2380, decay: 0.0045, amp: 0.24 },
    ],
    0.72,
    0.0002,
  );

  // 3. Shell 2 load (slide + rim seat at 0.282s)
  addNoiseBurst(buf, sr, 0.236, 0.004, 0.017, 700, 2450, 0.28, rng);
  addModalHit(
    buf,
    sr,
    0.282,
    [
      { fStart: 335, freq: 158, fTau: 0.003, decay: 0.009, amp: 0.45 },
      { freq: 1390, decay: 0.007, amp: 0.38 },
      { freq: 2510, decay: 0.0045, amp: 0.24 },
    ],
    0.72,
    0.0002,
  );

  // 4. Breech lock slam (0.365s heavy steel slam + 0.405s latch snap)
  addModalHit(
    buf,
    sr,
    0.365,
    [
      { fStart: 165, freq: 62, fTau: 0.007, decay: 0.025, amp: 0.88 },
      { freq: 390, decay: 0.016, amp: 0.45 },
      { freq: 870, decay: 0.012, amp: 0.36 },
      { freq: 1710, decay: 0.008, amp: 0.26 },
    ],
    1.05,
    0.0002,
  );
  addNoiseBurst(buf, sr, 0.365, 0.0003, 0.012, 500, 3200, 0.46, rng);

  addModalHit(
    buf,
    sr,
    0.406,
    [
      { freq: 1560, decay: 0.0075, amp: 0.38 },
      { freq: 2680, decay: 0.005, amp: 0.26 },
    ],
    0.68,
    0.00018,
  );

  return finalizeOneShot(buf, sr, 48, 3600, 0.0015, 0.028);
}

function synthShotgunKnockback(sr, totalSamples, rng) {
  const buf = new Float64Array(totalSamples);
  // 1. Close-range shockwave thump (tight, chest-hitting hydro wallop)
  addModalHit(
    buf,
    sr,
    0.0005,
    [
      { fStart: 168, freq: 48, fTau: 0.014, decay: 0.055, amp: 1.0 },
      { fStart: 360, freq: 105, fTau: 0.007, decay: 0.028, amp: 0.65 },
      { freq: 680, decay: 0.009, amp: 0.25 },
    ],
    1.10,
    0.00018,
  );
  addNoiseBurst(buf, sr, 0.0005, 0.0004, 0.028, 120, 620, 0.85, rng);

  // 2. Bright water-spray burst (atomized spray 750-4400 Hz)
  const rawSpray = new Float64Array(totalSamples);
  for (let i = 0; i < totalSamples; i++) rawSpray[i] = rng() + rng() - 1;
  const spray = applyTimeVaryingSvf(
    rawSpray,
    sr,
    'bp',
    (i) => {
      const t = i / sr;
      return 950 + 2100 * Math.exp(-t / 0.11);
    },
    0.85,
  );
  for (let i = 0; i < totalSamples; i++) {
    const t = i / sr;
    if (t < 0.012) continue;
    const env = (1 - Math.exp(-(t - 0.012) / 0.008)) * Math.exp(-t / 0.115);
    buf[i] += 1.95 * env * spray[i];
  }

  // Bright splash/spray bubble crackle
  addBubbleStream(buf, sr, rng, {
    startSec: 0.025,
    endSec: 0.355,
    count: 38,
    fMin: 720,
    fMax: 3100,
    decayMin: 0.005,
    decayMax: 0.016,
    ampMin: 0.04,
    ampMax: 0.125,
  });

  return finalizeOneShot(buf, sr, 38, 4400, 0.0004, 0.032);
}

function synthSawStart(sr, totalSamples, rng) {
  const buf = new Float64Array(totalSamples);
  // 1. Hydraulic valve engage clunk + fluid rush (8-60ms)
  addModalHit(
    buf,
    sr,
    0.008,
    [
      { fStart: 220, freq: 95, fTau: 0.005, decay: 0.014, amp: 0.65 },
      { freq: 840, decay: 0.009, amp: 0.38 },
      { freq: 1620, decay: 0.006, amp: 0.25 },
    ],
    0.85,
    0.0002,
  );
  addNoiseBurst(buf, sr, 0.010, 0.004, 0.025, 450, 2400, 0.55, rng);

  // 2. Spooling up toothed hydraulic chain impulses (14 Hz -> 40 Hz from t=0.04s to 0.30s)
  let tImpulse = 0.042;
  let toothIdx = 0;
  while (tImpulse < 0.292) {
    const progress = (tImpulse - 0.042) / 0.250;
    const rate = 14 + 26 * progress; // 14 Hz -> 40 Hz
    const toothAmp = 0.32 + 0.45 * progress;
    const accent = toothIdx % 4 === 0 ? 1.25 : 0.92;
    addModalHit(
      buf,
      sr,
      tImpulse,
      [
        { freq: 240 + 140 * progress, decay: 0.011, amp: 0.45 },
        { freq: 720 + 180 * progress, decay: 0.007, amp: 0.32 },
        { freq: 1380 + 260 * progress, decay: 0.0045, amp: 0.22 },
      ],
      toothAmp * accent,
      0.0003,
    );
    addNoiseBurst(buf, sr, tImpulse, 0.0003, 0.005, 500, 2400, 0.22 * toothAmp, rng);
    tImpulse += 1 / rate;
    toothIdx++;
  }

  // 3. Hydraulic fluid cavitation bed growing as motor spools up
  const fluidNoise = bandPassNoise(totalSamples, sr, 260, 1750, rng);
  const pumpChurn = bandPassNoise(totalSamples, sr, 60, 240, rng);
  for (let i = 0; i < totalSamples; i++) {
    const t = i / sr;
    if (t < 0.035) continue;
    const ramp = Math.min(1, (t - 0.035) / 0.22);
    buf[i] += ramp * (0.48 * fluidNoise[i] + 0.55 * pumpChurn[i]);
  }

  addBubbleStream(buf, sr, rng, {
    startSec: 0.08,
    endSec: 0.285,
    count: 10,
    fMin: 380,
    fMax: 1200,
    decayMin: 0.009,
    decayMax: 0.018,
    ampMin: 0.03,
    ampMax: 0.075,
  });

  return finalizeOneShot(buf, sr, 52, 2750, 0.001, 0.022);
}

function synthSawIdleLoop(sr, totalSamples, rng) {
  const buf = new Float64Array(totalSamples);
  const dur = totalSamples / sr; // 0.60 s
  // 24 chain teeth in 0.60s = exact 40.0 Hz tooth cadence
  const teeth = 24;
  for (let k = 0; k < teeth; k++) {
    const t0 = (k / teeth) * dur;
    const accent = k % 4 === 0 ? 1.25 : 0.90;
    const jitterFreq = 1 + (rng() - 0.5) * 0.06;
    addModalHit(
      buf,
      sr,
      t0,
      [
        { freq: 380 * jitterFreq, decay: 0.011, amp: 0.42 },
        { freq: 760 * jitterFreq, decay: 0.0075, amp: 0.30 },
        { freq: 1380 * jitterFreq, decay: 0.005, amp: 0.22 },
      ],
      0.52 * accent,
      0.00025,
      true,
    );
  }

  // Hydraulic pump pulses (exact integer cycles: 42 cycles = 70 Hz, 84 cycles = 140 Hz)
  const cavHiss = createCircularBandNoise(totalSamples, sr, 300, 1850, rng, 0.85);
  const pumpNoise = createCircularBandNoise(totalSamples, sr, 70, 280, rng, 0.8);
  for (let i = 0; i < totalSamples; i++) {
    const u = i / totalSamples;
    const toothMod = 0.72 + 0.28 * Math.sin(2 * Math.PI * teeth * u);
    const pumpWave = Math.tanh(1.8 * (0.65 * Math.sin(2 * Math.PI * 42 * u) + 0.35 * Math.sin(2 * Math.PI * 84 * u + 0.5)));
    buf[i] += 0.26 * pumpWave + 0.58 * toothMod * cavHiss[i] + 0.52 * pumpNoise[i];
  }

  addBubbleStream(buf, sr, rng, {
    startSec: 0,
    endSec: dur,
    count: 14,
    fMin: 350,
    fMax: 1300,
    decayMin: 0.009,
    decayMax: 0.020,
    ampMin: 0.035,
    ampMax: 0.085,
    circular: true,
  });

  return finalizeLoop(buf, sr, 48, 2500);
}

function synthSawCutFleshLoop(sr, totalSamples, rng) {
  const buf = new Float64Array(totalSamples);
  const dur = totalSamples / sr; // ~0.55 s
  // Bogged-down slower tooth cadence: 15 teeth (~27.3 Hz) with cyclic load-torque wobble
  const teeth = 15;
  for (let k = 0; k < teeth; k++) {
    const u = k / teeth;
    const wobble = 0.004 * Math.sin(2 * Math.PI * 2 * u);
    const t0 = u * dur + wobble;
    const loadAmp = 0.82 + 0.28 * Math.sin(2 * Math.PI * 2 * u + 0.4);
    addModalHit(
      buf,
      sr,
      t0,
      [
        { freq: 145 + 35 * rng(), decay: 0.015, amp: 0.55 },
        { freq: 340 + 60 * rng(), decay: 0.010, amp: 0.34 },
      ],
      0.58 * loadAmp,
      0.0005,
      true,
    );
    // Wet muffled fibrous tear burst on each tooth bite
    addNoiseBurst(buf, sr, t0, 0.001, 0.014, 170, 780, 0.62 * loadAmp, rng, true);
  }

  // Bogged hydraulic strain grumble (28 cycles ~ 50.9 Hz, 42 cycles ~ 76.4 Hz) + wet churn
  const wetChurn = createCircularBandNoise(totalSamples, sr, 140, 720, rng, 0.9);
  for (let i = 0; i < totalSamples; i++) {
    const u = i / totalSamples;
    const bogWobble = 0.78 + 0.22 * Math.sin(2 * Math.PI * 2 * u);
    const strain = Math.tanh(2.2 * (0.65 * Math.sin(2 * Math.PI * 28 * u) + 0.35 * Math.sin(2 * Math.PI * 42 * u + 0.8)));
    buf[i] += 0.28 * bogWobble * strain + 0.68 * bogWobble * wetChurn[i];
  }

  // Heavy deep-toned glug-bubbles escaping wet flesh cut
  addBubbleStream(buf, sr, rng, {
    startSec: 0,
    endSec: dur,
    count: 14,
    fMin: 185,
    fMax: 520,
    decayMin: 0.020,
    decayMax: 0.044,
    ampMin: 0.07,
    ampMax: 0.17,
    circular: true,
  });
  addBubbleStream(buf, sr, rng, {
    startSec: 0,
    endSec: dur,
    count: 10,
    fMin: 540,
    fMax: 1050,
    decayMin: 0.010,
    decayMax: 0.022,
    ampMin: 0.04,
    ampMax: 0.095,
    circular: true,
  });

  return finalizeLoop(buf, sr, 38, 1450);
}

function synthSawCutShellLoop(sr, totalSamples, rng) {
  const buf = new Float64Array(totalSamples);
  const dur = totalSamples / sr; // ~0.55 s
  // Harsh metallic chatter: 22 tooth hits (~40 Hz) + deterministic stick-slip double chatter
  const teeth = 22;
  for (let k = 0; k < teeth; k++) {
    const u = k / teeth;
    const t0 = u * dur + (rng() - 0.5) * 0.003;
    const plateJitter = 0.94 + 0.12 * rng();
    addModalHit(
      buf,
      sr,
      t0,
      [
        { freq: 635 * plateJitter, decay: 0.018, amp: 0.42 },
        { freq: 1125 * plateJitter, decay: 0.015, amp: 0.46 },
        { freq: 1790 * plateJitter, decay: 0.012, amp: 0.40 },
        { freq: 2640 * plateJitter, decay: 0.0085, amp: 0.30 },
        { freq: 3460 * plateJitter, decay: 0.006, amp: 0.20 },
      ],
      0.56,
      0.00018,
      true,
    );
    // Stick-slip double chatter on every 3rd tooth
    if (k % 3 === 1) {
      addModalHit(
        buf,
        sr,
        t0 + 0.009,
        [
          { freq: 1290 * plateJitter, decay: 0.011, amp: 0.38 },
          { freq: 2180 * plateJitter, decay: 0.008, amp: 0.32 },
          { freq: 3150 * plateJitter, decay: 0.005, amp: 0.20 },
        ],
        0.44,
        0.00015,
        true,
      );
    }
  }

  // Harsh rusted-steel abrasion hiss + hydraulic bogged strain underneath
  const metalGrind = createCircularBandNoise(totalSamples, sr, 1050, 4150, rng, 0.85);
  const lowArmor = createCircularBandNoise(totalSamples, sr, 90, 420, rng, 0.8);
  for (let i = 0; i < totalSamples; i++) {
    const u = i / totalSamples;
    const chatterMod = 0.68 + 0.32 * Math.sin(2 * Math.PI * teeth * u);
    const strain = Math.tanh(2.0 * Math.sin(2 * Math.PI * 36 * u));
    buf[i] = Math.tanh(1.35 * (buf[i] + 0.68 * chatterMod * metalGrind[i])) + 0.22 * strain + 0.38 * lowArmor[i];
  }

  addBubbleStream(buf, sr, rng, {
    startSec: 0,
    endSec: dur,
    count: 10,
    fMin: 480,
    fMax: 1650,
    decayMin: 0.008,
    decayMax: 0.018,
    ampMin: 0.035,
    ampMax: 0.085,
    circular: true,
  });

  return finalizeLoop(buf, sr, 55, 4300);
}

function synthSawOverheat(sr, totalSamples, rng) {
  const buf = new Float64Array(totalSamples);
  // 1. Motor stall down (0 - 0.21s): tooth rate drops from 40 Hz -> dead stop
  let tImp = 0.005;
  let k = 0;
  while (tImp < 0.198) {
    const u = tImp / 0.205;
    const rate = Math.max(6, 40 * (1 - 0.85 * u * u));
    const amp = 0.62 * (1 - 0.45 * u);
    addModalHit(
      buf,
      sr,
      tImp,
      [
        { freq: 360 * (1 - 0.45 * u), decay: 0.012, amp: 0.45 },
        { freq: 780 * (1 - 0.40 * u), decay: 0.008, amp: 0.30 },
        { freq: 1320 * (1 - 0.35 * u), decay: 0.005, amp: 0.20 },
      ],
      amp,
      0.00025,
    );
    tImp += 1 / rate;
    k++;
  }

  // Falling hydraulic pump groan
  let phiGroan = 0;
  for (let i = 0; i < Math.round(0.215 * sr); i++) {
    const t = i / sr;
    const f = 148 * Math.exp(-t / 0.14);
    phiGroan += (2 * Math.PI * f) / sr;
    const env = Math.sin(Math.PI * (t / 0.215));
    buf[i] += 0.28 * env * Math.tanh(2.1 * Math.sin(phiGroan));
  }

  // 2. Thermal trip clunk at 0.188s
  addModalHit(
    buf,
    sr,
    0.188,
    [
      { fStart: 195, freq: 74, fTau: 0.005, decay: 0.018, amp: 0.82 },
      { freq: 560, decay: 0.012, amp: 0.42 },
      { freq: 1240, decay: 0.009, amp: 0.34 },
      { freq: 2150, decay: 0.006, amp: 0.22 },
    ],
    0.98,
    0.0002,
  );

  // 3. Pressurized steam / hydraulic relief hiss (0.195 - 0.54s)
  const rawSteam = bandPassNoise(totalSamples, sr, 850, 4350, rng);
  const lowVent = bandPassNoise(totalSamples, sr, 180, 680, rng);
  for (let i = 0; i < totalSamples; i++) {
    const t = i / sr;
    if (t < 0.192) continue;
    const dt = t - 0.192;
    const env = (1 - Math.exp(-dt / 0.006)) * Math.exp(-dt / 0.145);
    buf[i] += 1.45 * env * rawSteam[i] + 0.52 * env * lowVent[i];
  }

  // Boiling / sizzling steam micro-bubbles in water
  addBubbleStream(buf, sr, rng, {
    startSec: 0.205,
    endSec: 0.515,
    count: 24,
    fMin: 680,
    fMax: 2550,
    decayMin: 0.006,
    decayMax: 0.017,
    ampMin: 0.035,
    ampMax: 0.105,
  });

  return finalizeOneShot(buf, sr, 46, 4400, 0.001, 0.035);
}

// ---------------------------------------------------------------------------
// Manifest
// ---------------------------------------------------------------------------

const CLIPS = [
  { id: 'tool-switch-down', sampleRate: 44100, seconds: 0.07, tier: 'light', seed: 0x47334101, loop: false, synth: synthToolSwitchDown },
  { id: 'tool-switch-up', sampleRate: 44100, seconds: 0.08, tier: 'standard', seed: 0x47334102, loop: false, synth: synthToolSwitchUp },
  { id: 'melee-swing', sampleRate: 44100, seconds: 0.22, tier: 'standard', seed: 0x47334103, loop: false, synth: synthMeleeSwing },
  { id: 'lance-stab', sampleRate: 44100, seconds: 0.24, tier: 'standard', seed: 0x47334104, loop: false, synth: synthLanceStab },
  { id: 'lance-charge-loop', sampleRate: 22050, seconds: 0.80, tier: 'standard', seed: 0x47334105, loop: true, synth: synthLanceChargeLoop },
  { id: 'lance-thrust', sampleRate: 22050, seconds: 0.42, tier: 'heavy', seed: 0x47334106, loop: false, synth: synthLanceThrust },
  { id: 'harpoon-fire', sampleRate: 44100, seconds: 0.28, tier: 'heavy', seed: 0x47334107, loop: false, synth: synthHarpoonFire },
  { id: 'harpoon-reload', sampleRate: 22050, seconds: 0.40, tier: 'standard', seed: 0x47334108, loop: false, synth: synthHarpoonReload },
  { id: 'harpoon-stick', sampleRate: 44100, seconds: 0.18, tier: 'standard', seed: 0x47334109, loop: false, synth: synthHarpoonStick },
  { id: 'harpoon-retrieve', sampleRate: 44100, seconds: 0.16, tier: 'standard', seed: 0x4733410a, loop: false, synth: synthHarpoonRetrieve },
  { id: 'shotgun-fire', sampleRate: 22050, seconds: 0.42, tier: 'heavy', seed: 0x4733410b, loop: false, synth: synthShotgunFire },
  { id: 'shotgun-reload', sampleRate: 22050, seconds: 0.52, tier: 'standard', seed: 0x4733410c, loop: false, synth: synthShotgunReload },
  { id: 'shotgun-knockback', sampleRate: 22050, seconds: 0.38, tier: 'heavy', seed: 0x4733410d, loop: false, synth: synthShotgunKnockback },
  { id: 'saw-start', sampleRate: 22050, seconds: 0.30, tier: 'standard', seed: 0x4733410e, loop: false, synth: synthSawStart },
  { id: 'saw-idle-loop', sampleRate: 22050, seconds: 0.60, tier: 'standard', seed: 0x4733410f, loop: true, synth: synthSawIdleLoop },
  { id: 'saw-cut-flesh-loop', sampleRate: 22050, seconds: 0.55, tier: 'heavy', seed: 0x47334110, loop: true, synth: synthSawCutFleshLoop },
  { id: 'saw-cut-shell-loop', sampleRate: 22050, seconds: 0.55, tier: 'heavy', seed: 0x47334111, loop: true, synth: synthSawCutShellLoop },
  { id: 'saw-overheat', sampleRate: 22050, seconds: 0.55, tier: 'heavy', seed: 0x47334112, loop: false, synth: synthSawOverheat },
];

// ---------------------------------------------------------------------------
// WAV I/O, FFmpeg EBU R128 Normalization & Inspection
// ---------------------------------------------------------------------------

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
  const text = (at) => bytes.toString('latin1', at, at + 4);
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

  const firstSample = bytes.readInt16LE(dataAt) / 32768;
  const lastSample = bytes.readInt16LE(dataAt + data - 2) / 32768;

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
    firstSample,
    lastSample,
    seamDelta: Math.abs(firstSample - lastSample),
  };
}

function processClip(clip) {
  const totalSamples = Math.round(clip.sampleRate * clip.seconds);
  const rng = createPrng(clip.seed);
  const samples = clip.synth(clip.sampleRate, totalSamples, rng);

  const outWav = resolve(AUDIO_DIR, `${clip.id}.wav`);
  const tmpWav = resolve(AUDIO_DIR, `.tmp-${clip.id}-raw.wav`);
  const targetLufs = TIERS[clip.tier];

  writeMonoPcm16Wav(tmpWav, samples, clip.sampleRate);

  try {
    const directBefore = runFfmpegEbur128(tmpWav);
    const activeBefore =
      directBefore.lufs <= -69.0 || clip.seconds < 0.45
        ? runFfmpegEbur128(tmpWav, `aloop=loop=7:size=${samples.length}`)
        : directBefore;

    const gainDb = targetLufs - activeBefore.lufs;
    const predictedPeak = directBefore.truePeak + gainDb;

    let postTrimDb = 0;
    let limited = false;
    let directAfter;
    let activeAfter;
    let wavInfo;

    for (let attempt = 0; attempt < 4; attempt++) {
      const filters = [];

      if (clip.loop && predictedPeak > PEAK_CEILING_DBTP) {
        // Run limiter over 3 concatenated copies and slice the middle copy so loop seam has steady gain state
        filters.push(`aloop=loop=2:size=${samples.length}`);
        filters.push(`volume=${gainDb.toFixed(2)}dB`);
        filters.push(`alimiter=limit=${LIMITER_CEILING_LINEAR}:attack=0.1:release=50:level=disabled`);
        filters.push(`atrim=start_sample=${samples.length}:end_sample=${samples.length * 2}`);
        filters.push('asetpts=PTS-STARTPTS');
        limited = true;
      } else {
        filters.push(`volume=${gainDb.toFixed(2)}dB`);
        if (predictedPeak > PEAK_CEILING_DBTP) {
          filters.push(`alimiter=limit=${LIMITER_CEILING_LINEAR}:attack=0.1:release=50:level=disabled`);
          limited = true;
        }
      }
      if (postTrimDb < 0) {
        filters.push(`volume=${postTrimDb.toFixed(2)}dB`);
      }

      const res = spawnSync(
        'ffmpeg',
        ['-y', '-nostats', '-i', tmpWav, '-ac', '1', '-ar', String(clip.sampleRate), '-af', filters.join(','), '-c:a', 'pcm_s16le', outWav],
        { encoding: 'utf8' },
      );
      if (res.error) throw res.error;
      if (res.status !== 0) {
        throw new Error(`ffmpeg normalize failed for ${clip.id}:\n${res.stderr}`);
      }

      directAfter = runFfmpegEbur128(outWav);
      activeAfter = runFfmpegEbur128(outWav, `aloop=loop=7:size=${samples.length}`);
      wavInfo = inspectWavMetrics(outWav);

      if (directAfter.truePeak <= PEAK_CEILING_DBTP && wavInfo.samplePeakDbfs <= SAMPLE_PEAK_CEILING_DBFS) {
        break;
      }
      const excess = Math.max(directAfter.truePeak - PEAK_CEILING_DBTP, wavInfo.samplePeakDbfs - SAMPLE_PEAK_CEILING_DBFS);
      postTrimDb -= Math.max(0.25, excess + 0.20);
    }

    const passed =
      wavInfo.format === 1 &&
      wavInfo.channels === 1 &&
      wavInfo.bits === 16 &&
      wavInfo.sampleRate === clip.sampleRate &&
      directAfter.truePeak <= PEAK_CEILING_DBTP &&
      wavInfo.samplePeakDbfs <= SAMPLE_PEAK_CEILING_DBFS;

    return {
      id: clip.id,
      tier: clip.tier,
      sampleRate: wavInfo.sampleRate,
      seconds: Number(wavInfo.seconds.toFixed(4)),
      sizeBytes: wavInfo.sizeBytes,
      samplePeakDbfs: Number(wavInfo.samplePeakDbfs.toFixed(2)),
      truePeakDbtp: Number(directAfter.truePeak.toFixed(2)),
      activeLufs: Number(activeAfter.lufs.toFixed(2)),
      limited,
      loop: clip.loop,
      seamDelta: clip.loop ? Number(wavInfo.seamDelta.toFixed(5)) : undefined,
      passed,
    };
  } finally {
    if (existsSync(tmpWav)) {
      unlinkSync(tmpWav);
    }
  }
}

function main() {
  const results = [];
  let allPassed = true;
  let totalBytes = 0;

  for (const clip of CLIPS) {
    const r = processClip(clip);
    results.push(r);
    totalBytes += r.sizeBytes;
    if (!r.passed) allPassed = false;
  }

  console.log(JSON.stringify({ totalClips: results.length, totalBytes, allPassed, results }, null, 2));
  if (!allPassed) {
    process.exitCode = 1;
  }
}

main();
