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
const LIMITER_CEILING_LINEAR = 0.84; // -1.51 dBFS ceiling (with 4x oversampled limiting) to keep true peak <= -1.0 dBTP
const MAX_ABS_DC_OFFSET = 0.0005;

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
  const clamped = Math.min(freq, sampleRate * 0.46);
  const w0 = (2 * Math.PI * clamped) / sampleRate;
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

/** Time-varying Chamberlin SVF bandpass noise for water swirls, mesh slides, and wake sweeps. */
function addSweptBandNoise(buf, sampleRate, startSec, durSec, fStart, fEnd, q, amp, rng, envFn) {
  const startIdx = Math.max(0, Math.round(startSec * sampleRate));
  const len = Math.min(buf.length - startIdx, Math.round(durSec * sampleRate));
  if (len <= 0) return;

  const damp = 1 / Math.max(0.6, q);
  let low = 0;
  let band = 0;

  for (let i = 0; i < len; i++) {
    const u = i / Math.max(1, len - 1);
    const freq = Math.min(sampleRate * 0.42, fStart * Math.pow(fEnd / fStart, u));
    const f = 2 * Math.sin((Math.PI * freq) / sampleRate);
    const x = rng() + rng() - 1;

    low += f * band;
    const high = x - low - damp * band;
    band += f * high;

    const env = envFn ? envFn(u, i / sampleRate) : Math.sin(Math.PI * u);
    buf[startIdx + i] += amp * env * band;
  }
}

/** Minnaert-inspired underwater bubble pop with upward pitch glide. */
function addBubblePop(buf, sampleRate, startSec, fStart, fEnd, durSec, amp, phaseOffset = 0) {
  const startIdx = Math.max(0, Math.round(startSec * sampleRate));
  const len = Math.min(buf.length - startIdx, Math.round(durSec * sampleRate));
  if (len <= 0) return;

  const glideTau = durSec * 0.38;
  const decayTau = durSec * 0.28;
  const attackTau = Math.min(0.0018, durSec * 0.08);
  let phase = phaseOffset;

  for (let i = 0; i < len; i++) {
    const t = i / sampleRate;
    const f = fEnd - (fEnd - fStart) * Math.exp(-t / glideTau);
    phase += (2 * Math.PI * f) / sampleRate;
    const env = (1 - Math.exp(-t / attackTau)) * Math.exp(-t / decayTau);
    const taper = i > len - 16 ? (len - 1 - i) / 16 : 1;
    buf[startIdx + i] += amp * env * taper * Math.sin(phase);
  }
}

/** Damped pitch-swept body impact (thumps, latch clunks, gasket seals). */
function addPitchSweepBody(buf, sampleRate, startSec, fStart, fEnd, fTau, attackSec, decaySec, amp, drive = 1.0, harmonic2 = 0.14) {
  const startIdx = Math.max(0, Math.round(startSec * sampleRate));
  const maxLen = Math.min(buf.length - startIdx, Math.round((decaySec * 6.5 + attackSec) * sampleRate));
  if (maxLen <= 0) return;

  for (let i = 0; i < maxLen; i++) {
    const t = i / sampleRate;
    const phi = 2 * Math.PI * (fEnd * t + (fStart - fEnd) * fTau * (1 - Math.exp(-t / fTau)));
    const env = (1 - Math.exp(-t / attackSec)) * Math.exp(-t / decaySec);
    const osc = Math.sin(phi) + harmonic2 * Math.sin(2 * phi) * Math.exp(-t / (decaySec * 0.6));
    buf[startIdx + i] += amp * env * Math.tanh(drive * osc);
  }
}

/** Physical inharmonic modal strike (latches, metal treasure clinks, bolts). */
function addModalHit(buf, sampleRate, startSec, modes, amp, attackSec = 0.00035) {
  const startIdx = Math.max(0, Math.round(startSec * sampleRate));
  const maxDecay = Math.max(...modes.map(m => m.decaySec));
  const maxLen = Math.min(buf.length - startIdx, Math.round(maxDecay * 6.5 * sampleRate));
  if (maxLen <= 0) return;

  for (let i = 0; i < maxLen; i++) {
    const t = i / sampleRate;
    const attack = 1 - Math.exp(-t / attackSec);
    let sum = 0;
    for (const m of modes) {
      sum += m.gain * Math.exp(-t / m.decaySec) * Math.sin(2 * Math.PI * m.freq * t + (m.phase ?? 0));
    }
    buf[startIdx + i] += amp * attack * sum;
  }
}

/** Apply underwater shaping, symmetric soft-clipping for transient control, zero DC, and clean fade-out to 0. */
function finalizeSamples(raw, sampleRate, { hpHz = 55, lpHz = 2400, lpSecondPassHz = null, fadeInSec = 0.001, fadeOutSec = 0.018, softClipDrive = 1.35 }) {
  let processed = applyBiquad(raw, highPassCoeffs(hpHz, sampleRate));

  // Gentle symmetric soft-saturation on peak transients only (relative to maxAbs, keeping body linear)
  if (softClipDrive > 0) {
    let maxAbs = 0;
    for (let i = 0; i < processed.length; i++) {
      const a = Math.abs(processed[i]);
      if (a > maxAbs) maxAbs = a;
    }
    if (maxAbs > 0) {
      const invTanh = 1 / Math.tanh(softClipDrive);
      for (let i = 0; i < processed.length; i++) {
        processed[i] = Math.tanh(softClipDrive * (processed[i] / maxAbs)) * invTanh * maxAbs;
      }
    }
  }

  processed = applyBiquad(processed, lowPassCoeffs(lpHz, sampleRate));
  if (lpSecondPassHz) {
    processed = applyBiquad(processed, lowPassCoeffs(lpSecondPassHz, sampleRate));
  }

  // Zero residual DC mean before edge tapers
  let sum = 0;
  for (let i = 0; i < processed.length; i++) sum += processed[i];
  const mean = sum / processed.length;
  for (let i = 0; i < processed.length; i++) processed[i] -= mean;

  const fadeInSamples = Math.max(1, Math.round(fadeInSec * sampleRate));
  for (let i = 0; i < Math.min(fadeInSamples, processed.length); i++) {
    const u = i / fadeInSamples;
    processed[i] *= 0.5 * (1 - Math.cos(Math.PI * u));
  }

  const fadeOutSamples = Math.max(4, Math.round(fadeOutSec * sampleRate));
  const fadeStart = Math.max(0, processed.length - fadeOutSamples);
  const actualFadeLen = processed.length - fadeStart;
  for (let i = 0; i < actualFadeLen; i++) {
    const u = i / Math.max(1, actualFadeLen - 1);
    processed[fadeStart + i] *= 0.5 * (1 + Math.cos(Math.PI * u));
  }
  processed[processed.length - 1] = 0;

  let peak = 0;
  for (let i = 0; i < processed.length; i++) {
    const abs = Math.abs(processed[i]);
    if (abs > peak) peak = abs;
  }
  const preScale = peak > 0 ? 0.72 / peak : 1;
  for (let i = 0; i < processed.length; i++) processed[i] *= preScale;

  return processed;
}

/** 1. item-pickup.wav: underwater mesh bag slide + drawstring cinch snap */
function synthItemPickup(sampleRate, durationSec) {
  const rng = createPrng(0x4732_0001);
  const n = Math.round(sampleRate * durationSec);
  const buf = new Float64Array(n);

  // Damped underwater mesh/nylon slide (0-110 ms)
  addSweptBandNoise(buf, sampleRate, 0.002, 0.110, 520, 1450, 1.5, 0.56, rng, u => {
    const attack = Math.min(1, u / 0.18);
    const ripple = 0.78 + 0.22 * Math.sin(u * Math.PI * 5.0);
    return attack * (1 - 0.30 * u) * ripple;
  });

  // Soft muffled item settling thump inside bag (~32 ms)
  addPitchSweepBody(buf, sampleRate, 0.028, 210, 108, 0.009, 0.002, 0.022, 0.40, 1.05, 0.12);

  // Drawstring cinch zip (88-124 ms) leading into taut snap
  addSweptBandNoise(buf, sampleRate, 0.088, 0.036, 900, 1850, 2.2, 0.50, rng, u => Math.sin(Math.PI * u));

  // Taut drawstring/toggle cinch snap (~116 ms)
  addPitchSweepBody(buf, sampleRate, 0.116, 460, 185, 0.004, 0.0005, 0.014, 0.52, 1.25, 0.18);
  addModalHit(buf, sampleRate, 0.116, [
    { freq: 1180, decaySec: 0.010, gain: 0.36, phase: 0.2 },
    { freq: 1860, decaySec: 0.007, gain: 0.22, phase: 0.7 },
  ], 0.44, 0.0003);

  // Two tiny displaced-water micro-bubbles
  addBubblePop(buf, sampleRate, 0.055, 420, 680, 0.018, 0.14, 0.3);
  addBubblePop(buf, sampleRate, 0.132, 540, 860, 0.018, 0.15, 1.1);

  return finalizeSamples(buf, sampleRate, { hpHz: 65, lpHz: 2450, fadeInSec: 0.0012, fadeOutSec: 0.018, softClipDrive: 1.4 });
}

/** 2. item-pickup-rare.wav: bag cinch + bright damped physical metal treasure clink/glint */
function synthItemPickupRare(sampleRate, durationSec) {
  const rng = createPrng(0x4732_0002);
  const n = Math.round(sampleRate * durationSec);
  const buf = new Float64Array(n);

  // Mesh slide + drawstring cinch (0-110 ms)
  addSweptBandNoise(buf, sampleRate, 0.002, 0.095, 560, 1550, 1.5, 0.36, rng, u => Math.sin(Math.PI * u));
  addPitchSweepBody(buf, sampleRate, 0.025, 225, 112, 0.008, 0.002, 0.016, 0.28, 1.05, 0.1);
  addSweptBandNoise(buf, sampleRate, 0.082, 0.032, 950, 1900, 2.3, 0.40, rng, u => Math.sin(Math.PI * u));
  addPitchSweepBody(buf, sampleRate, 0.106, 440, 180, 0.0035, 0.0004, 0.010, 0.48, 1.2, 0.15);

  // Primary heavy bronze/gold relic clink inside mesh bag (~112 ms) - inharmonic metal modes, NOT synth chime
  const clickBurst1 = bandPassNoise(Math.round(sampleRate * 0.012), sampleRate, 1200, 2900, rng);
  const c1Start = Math.round(0.112 * sampleRate);
  for (let i = 0; i < clickBurst1.length && c1Start + i < n; i++) {
    buf[c1Start + i] += 0.42 * Math.exp(-(i / sampleRate) / 0.0018) * clickBurst1[i];
  }
  addModalHit(buf, sampleRate, 0.112, [
    { freq: 1140, decaySec: 0.068, gain: 0.46, phase: 0.1 },
    { freq: 1795, decaySec: 0.048, gain: 0.34, phase: 0.9 },
    { freq: 2480, decaySec: 0.032, gain: 0.22, phase: 1.7 },
    { freq: 685, decaySec: 0.042, gain: 0.25, phase: 0.4 },
  ], 0.68, 0.00025);

  // Secondary smaller treasure glint clink as item settles (~154 ms)
  addModalHit(buf, sampleRate, 0.154, [
    { freq: 1490, decaySec: 0.056, gain: 0.38, phase: 0.5 },
    { freq: 2290, decaySec: 0.038, gain: 0.26, phase: 1.3 },
    { freq: 890, decaySec: 0.034, gain: 0.18, phase: 2.1 },
  ], 0.52, 0.00025);

  // Subtle settling bubbles
  addBubblePop(buf, sampleRate, 0.072, 410, 660, 0.016, 0.09, 0.2);
  addBubblePop(buf, sampleRate, 0.195, 560, 910, 0.018, 0.10, 0.8);

  return finalizeSamples(buf, sampleRate, { hpHz: 65, lpHz: 2750, fadeInSec: 0.0012, fadeOutSec: 0.025 });
}

/** 3. item-drop.wav: hand-release hollow thump + 4 rising underwater bubble pops */
function synthItemDrop(sampleRate, durationSec) {
  const rng = createPrng(0x4732_0003);
  const n = Math.round(sampleRate * durationSec);
  const buf = new Float64Array(n);

  // Hand-release hollow underwater thump (0-80 ms) - distinctly low & downward
  addPitchSweepBody(buf, sampleRate, 0.003, 178, 64, 0.014, 0.0025, 0.028, 0.82, 1.15, 0.22);
  addSweptBandNoise(buf, sampleRate, 0.004, 0.068, 620, 190, 1.3, 0.34, rng, u => Math.sin(Math.PI * u) * (1 - 0.4 * u));

  // 4 distinct rising underwater bubble pops (bloop-bloop-bloop-blip)
  addBubblePop(buf, sampleRate, 0.056, 295, 475, 0.034, 0.54, 0.1);
  addBubblePop(buf, sampleRate, 0.102, 375, 595, 0.031, 0.48, 0.7);
  addBubblePop(buf, sampleRate, 0.150, 470, 745, 0.028, 0.42, 1.4);
  addBubblePop(buf, sampleRate, 0.198, 585, 910, 0.024, 0.34, 2.1);

  return finalizeSamples(buf, sampleRate, { hpHz: 48, lpHz: 1850, fadeInSec: 0.0015, fadeOutSec: 0.022 });
}

/** 4. container-ratchet.wav: single crisp underwater metal latch ratchet tooth click */
function synthContainerRatchet(sampleRate, durationSec) {
  const rng = createPrng(0x4732_0004);
  const n = Math.round(sampleRate * durationSec);
  const buf = new Float64Array(n);

  // Tooth pre-slide tick (0-8 ms)
  const preNoise = bandPassNoise(Math.round(sampleRate * 0.010), sampleRate, 900, 2600, rng);
  for (let i = 0; i < preNoise.length && i < n; i++) {
    buf[i] += 0.28 * Math.exp(-(i / sampleRate) / 0.002) * preNoise[i];
  }

  // Main pawl lock snap (7 ms)
  addPitchSweepBody(buf, sampleRate, 0.007, 420, 155, 0.0028, 0.00025, 0.0075, 0.58, 1.28, 0.22);
  addModalHit(buf, sampleRate, 0.007, [
    { freq: 860, decaySec: 0.010, gain: 0.45, phase: 0.1 },
    { freq: 1480, decaySec: 0.0075, gain: 0.36, phase: 0.9 },
    { freq: 2240, decaySec: 0.005, gain: 0.22, phase: 1.5 },
  ], 0.72, 0.00018);

  const clickNoise = bandPassNoise(Math.round(sampleRate * 0.014), sampleRate, 1100, 2800, rng);
  const cStart = Math.round(0.007 * sampleRate);
  for (let i = 0; i < clickNoise.length && cStart + i < n; i++) {
    buf[cStart + i] += 0.48 * Math.exp(-(i / sampleRate) / 0.0022) * clickNoise[i];
  }

  return finalizeSamples(buf, sampleRate, { hpHz: 80, lpHz: 2550, fadeInSec: 0.0004, fadeOutSec: 0.012 });
}

/** 5. container-open.wav: final latch unhook + heavy metal lid hinge lift + underwater air/bubble rush */
function synthContainerOpen(sampleRate, durationSec) {
  const rng = createPrng(0x4732_0005);
  const n = Math.round(sampleRate * durationSec);
  const buf = new Float64Array(n);

  // Final latch unhook (0-42 ms)
  addPitchSweepBody(buf, sampleRate, 0.003, 390, 135, 0.005, 0.0004, 0.015, 0.65, 1.25, 0.2);
  addModalHit(buf, sampleRate, 0.003, [
    { freq: 920, decaySec: 0.018, gain: 0.42, phase: 0.2 },
    { freq: 1640, decaySec: 0.012, gain: 0.28, phase: 1.1 },
  ], 0.56, 0.00025);

  // Heavy metal lid hinge lift & underwater pressure swell (35-260 ms)
  addPitchSweepBody(buf, sampleRate, 0.036, 165, 82, 0.025, 0.008, 0.085, 0.48, 1.1, 0.25);
  addSweptBandNoise(buf, sampleRate, 0.040, 0.220, 240, 880, 1.8, 0.36, rng, u => Math.sin(Math.PI * u));

  // Subtle steel hinge groan harmonics (50-220 ms)
  const hingeStart = Math.round(0.048 * sampleRate);
  const hingeLen = Math.round(0.175 * sampleRate);
  for (let i = 0; i < hingeLen && hingeStart + i < n; i++) {
    const t = i / sampleRate;
    const u = i / hingeLen;
    const env = Math.sin(Math.PI * u) * (0.65 + 0.35 * Math.sin(2 * Math.PI * 19 * t));
    const groan = 0.14 * Math.sin(2 * Math.PI * (205 + 35 * u) * t) + 0.08 * Math.sin(2 * Math.PI * (335 + 50 * u) * t);
    buf[hingeStart + i] += env * groan;
  }

  // Underwater air/bubble rush (110-405 ms)
  addSweptBandNoise(buf, sampleRate, 0.105, 0.295, 1350, 480, 1.1, 0.54, rng, u => Math.pow(Math.sin(Math.PI * u), 0.7));
  const bubbleTimes = [0.125, 0.165, 0.205, 0.250, 0.295, 0.340];
  for (let idx = 0; idx < bubbleTimes.length; idx++) {
    const f0 = 290 + idx * 55 + rng() * 45;
    addBubblePop(buf, sampleRate, bubbleTimes[idx], f0, f0 * 1.55, 0.028, 0.24 - idx * 0.02, rng() * 3);
  }

  return finalizeSamples(buf, sampleRate, { hpHz: 52, lpHz: 2250, fadeInSec: 0.001, fadeOutSec: 0.028 });
}

/** 6. container-open-rare.wav: pressurized latch pop + richer bubble burst + bright metallic treasure resonance */
function synthContainerOpenRare(sampleRate, durationSec) {
  const rng = createPrng(0x4732_0006);
  const n = Math.round(sampleRate * durationSec);
  const buf = new Float64Array(n);

  // Pressurized vacuum-seal latch pop (0-65 ms)
  addPitchSweepBody(buf, sampleRate, 0.002, 220, 56, 0.012, 0.001, 0.042, 0.72, 1.2, 0.24);
  addModalHit(buf, sampleRate, 0.003, [
    { freq: 810, decaySec: 0.028, gain: 0.36, phase: 0.1 },
    { freq: 1480, decaySec: 0.018, gain: 0.28, phase: 0.8 },
  ], 0.48, 0.0003);

  // Heavy bronze/iron lid swing + rich turbulent bubble burst (40-440 ms)
  addSweptBandNoise(buf, sampleRate, 0.040, 0.395, 1600, 390, 1.0, 0.76, rng, u => {
    const burst = 0.72 + 0.28 * Math.sin(u * Math.PI * 7.0);
    return Math.pow(Math.sin(Math.PI * u), 0.65) * burst;
  });
  for (let idx = 0; idx < 10; idx++) {
    const bt = 0.070 + idx * 0.036 + rng() * 0.012;
    const f0 = 250 + idx * 52 + rng() * 60;
    addBubblePop(buf, sampleRate, bt, f0, f0 * 1.6, 0.032, 0.28 - idx * 0.012, rng() * 4);
  }

  // Bright metallic antique treasure resonance (physical bronze/gold relic clinks inside chest cavity, NOT synth chord)
  addModalHit(buf, sampleRate, 0.160, [
    { freq: 940, decaySec: 0.165, gain: 0.38, phase: 0.2 },
    { freq: 1495, decaySec: 0.135, gain: 0.34, phase: 1.0 },
    { freq: 2140, decaySec: 0.095, gain: 0.26, phase: 1.9 },
    { freq: 585, decaySec: 0.125, gain: 0.24, phase: 0.5 },
  ], 0.72, 0.0006);

  addModalHit(buf, sampleRate, 0.225, [
    { freq: 1265, decaySec: 0.155, gain: 0.34, phase: 0.4 },
    { freq: 1985, decaySec: 0.115, gain: 0.28, phase: 1.4 },
    { freq: 2560, decaySec: 0.080, gain: 0.20, phase: 2.3 },
  ], 0.60, 0.0006);

  return finalizeSamples(buf, sampleRate, { hpHz: 48, lpHz: 2650, fadeInSec: 0.001, fadeOutSec: 0.038, softClipDrive: 1.65 });
}

/** 7. move-dash.wav: E forward surge - pressurized water jet cavitation burst + turbulent wake sweep */
function synthMoveDash(sampleRate, durationSec) {
  const rng = createPrng(0x4732_0007);
  const n = Math.round(sampleRate * durationSec);
  const buf = new Float64Array(n);

  // Initial pressurized hydro-jet thump & valve release (0-80 ms)
  addPitchSweepBody(buf, sampleRate, 0.002, 155, 50, 0.016, 0.0025, 0.044, 0.72, 1.15, 0.16);

  // Cavitation crackle bursts in first 140 ms (symmetric amplitude modulation)
  const cavLen = Math.round(sampleRate * 0.150);
  const cavNoise = bandPassNoise(cavLen, sampleRate, 550, 2400, rng);
  for (let i = 0; i < cavLen && i < n; i++) {
    const t = i / sampleRate;
    const microCrack = rng() > 0.82 ? 1.55 : 0.75;
    const env = (1 - Math.exp(-t / 0.005)) * Math.exp(-t / 0.058);
    buf[i] += 0.64 * env * microCrack * cavNoise[i];
  }

  // Turbulent wake sweep: bandpass sweeping 1650 Hz -> 340 Hz
  addSweptBandNoise(buf, sampleRate, 0.010, 0.360, 1650, 340, 1.15, 0.96, rng, u => {
    const attack = Math.min(1, u / 0.08);
    return attack * Math.pow(1 - u, 0.68);
  });

  // Low hull/suit water displacement rumble
  addSweptBandNoise(buf, sampleRate, 0.006, 0.340, 260, 110, 1.0, 0.62, rng, u => Math.sin(Math.PI * u));

  // Trailing cavitation bubbles
  for (let idx = 0; idx < 6; idx++) {
    const bt = 0.095 + idx * 0.042 + rng() * 0.01;
    const f0 = 330 + idx * 45 + rng() * 40;
    addBubblePop(buf, sampleRate, bt, f0, f0 * 1.45, 0.024, 0.22 - idx * 0.015, rng() * 2);
  }

  return finalizeSamples(buf, sampleRate, { hpHz: 46, lpHz: 2300, fadeInSec: 0.0015, fadeOutSec: 0.032, softClipDrive: 1.75 });
}

/** 8. door-open.wav: watertight bulkhead dog-handle unlatch + heavy steel hinge swing + muffled water swirl */
function synthDoorOpen(sampleRate, durationSec) {
  const rng = createPrng(0x4732_0008);
  const n = Math.round(sampleRate * durationSec);
  const buf = new Float64Array(n);

  // Dog-handle unlatch: lever pull (2 ms) + cam release (44 ms)
  addPitchSweepBody(buf, sampleRate, 0.002, 310, 120, 0.005, 0.0005, 0.014, 0.52, 1.2, 0.16);
  addModalHit(buf, sampleRate, 0.002, [
    { freq: 690, decaySec: 0.018, gain: 0.34, phase: 0.2 },
    { freq: 1240, decaySec: 0.012, gain: 0.22, phase: 1.0 },
  ], 0.45, 0.00025);

  addPitchSweepBody(buf, sampleRate, 0.044, 240, 88, 0.008, 0.0008, 0.024, 0.68, 1.25, 0.22);
  addModalHit(buf, sampleRate, 0.044, [
    { freq: 520, decaySec: 0.028, gain: 0.38, phase: 0.4 },
    { freq: 960, decaySec: 0.018, gain: 0.26, phase: 1.3 },
    { freq: 1580, decaySec: 0.011, gain: 0.16, phase: 0.7 },
  ], 0.55, 0.0003);

  // Heavy steel hinge swing (85-410 ms): deep steel bulkhead mass + subtle greased iron pivot groan
  const hingeStart = Math.round(0.085 * sampleRate);
  const hingeLen = Math.round(0.320 * sampleRate);
  for (let i = 0; i < hingeLen && hingeStart + i < n; i++) {
    const t = i / sampleRate;
    const u = i / hingeLen;
    const env = Math.sin(Math.PI * u) * (0.72 + 0.28 * Math.sin(2 * Math.PI * 13 * t));
    const steelBody = 0.24 * Math.sin(2 * Math.PI * (112 + 18 * u) * t)
      + 0.14 * Math.sin(2 * Math.PI * (186 + 24 * u) * t)
      + 0.07 * Math.sin(2 * Math.PI * (302 + 30 * u) * t);
    buf[hingeStart + i] += env * steelBody;
  }

  // Muffled underwater water swirl as bulkhead opens (120-530 ms)
  addSweptBandNoise(buf, sampleRate, 0.120, 0.410, 210, 740, 1.2, 0.54, rng, u => {
    const swell = Math.sin(Math.PI * u);
    return swell * (0.82 + 0.18 * Math.sin(u * Math.PI * 3.0));
  });

  // Two muted deep bubbles from threshold equalization
  addBubblePop(buf, sampleRate, 0.210, 240, 380, 0.036, 0.18, 0.4);
  addBubblePop(buf, sampleRate, 0.340, 310, 490, 0.032, 0.15, 1.5);

  return finalizeSamples(buf, sampleRate, { hpHz: 46, lpHz: 1650, fadeInSec: 0.001, fadeOutSec: 0.035 });
}

/** 9. door-close.wav: heavy watertight door swing + firm rubber gasket seal thud + dog-latch lock */
function synthDoorClose(sampleRate, durationSec) {
  const rng = createPrng(0x4732_0009);
  const n = Math.round(sampleRate * durationSec);
  const buf = new Float64Array(n);

  // Heavy watertight door swing rushing toward frame (0-185 ms)
  addSweptBandNoise(buf, sampleRate, 0.005, 0.180, 180, 680, 1.1, 0.62, rng, u => Math.pow(u, 1.05) * Math.sin(Math.PI * 0.85 * u));

  // Firm rubber gasket seal thud (178 ms) - dense low-end watertight compression
  addPitchSweepBody(buf, sampleRate, 0.178, 132, 43, 0.016, 0.0018, 0.054, 0.84, 1.25, 0.22);
  addModalHit(buf, sampleRate, 0.178, [
    { freq: 215, decaySec: 0.042, gain: 0.42, phase: 0.1 },
    { freq: 370, decaySec: 0.026, gain: 0.24, phase: 0.8 },
  ], 0.48, 0.0008);

  // Dog-latch lock: bar seats (315 ms) + handle locks down (370 ms)
  addPitchSweepBody(buf, sampleRate, 0.315, 340, 130, 0.004, 0.0005, 0.016, 0.56, 1.2, 0.15);
  addModalHit(buf, sampleRate, 0.315, [
    { freq: 560, decaySec: 0.022, gain: 0.36, phase: 0.3 },
    { freq: 1020, decaySec: 0.014, gain: 0.24, phase: 1.2 },
  ], 0.52, 0.0003);

  addPitchSweepBody(buf, sampleRate, 0.370, 290, 108, 0.005, 0.0005, 0.020, 0.62, 1.25, 0.18);
  addModalHit(buf, sampleRate, 0.370, [
    { freq: 720, decaySec: 0.024, gain: 0.38, phase: 0.2 },
    { freq: 1320, decaySec: 0.015, gain: 0.26, phase: 0.9 },
  ], 0.58, 0.0003);

  return finalizeSamples(buf, sampleRate, { hpHz: 42, lpHz: 1550, fadeInSec: 0.0015, fadeOutSec: 0.030, softClipDrive: 1.6 });
}

/** 10. door-pry.wav: crowbar lever metal strain + iron bolt snapping free + water burst */
function synthDoorPry(sampleRate, durationSec) {
  const rng = createPrng(0x4732_0010);
  const n = Math.round(sampleRate * durationSec);
  const buf = new Float64Array(n);

  // Crowbar lever metal strain (0-182 ms): rising stick-slip metal tension & rust grind
  const strainLen = Math.round(0.185 * sampleRate);
  const strainNoise = bandPassNoise(strainLen, sampleRate, 420, 2100, rng);
  for (let i = 0; i < strainLen && i < n; i++) {
    const t = i / sampleRate;
    const u = i / strainLen;
    const stickSlip = 0.60 + 0.40 * Math.sin(2 * Math.PI * (24 + 18 * u) * t);
    const ramp = Math.pow(u, 0.75) * (1 - 0.12 * u);
    const modes = 0.32 * Math.sin(2 * Math.PI * (285 + 65 * u) * t)
      + 0.24 * Math.sin(2 * Math.PI * (470 + 95 * u) * t)
      + 0.16 * Math.sin(2 * Math.PI * (830 + 130 * u) * t);
    buf[i] += ramp * stickSlip * (modes + 0.48 * strainNoise[i]);
  }

  // Iron bolt snapping free (180 ms): violent steel fracture + hull shockwave
  addPitchSweepBody(buf, sampleRate, 0.180, 200, 58, 0.011, 0.0006, 0.044, 0.78, 1.3, 0.24);
  addModalHit(buf, sampleRate, 0.180, [
    { freq: 640, decaySec: 0.052, gain: 0.44, phase: 0.1 },
    { freq: 1180, decaySec: 0.038, gain: 0.36, phase: 0.7 },
    { freq: 1840, decaySec: 0.026, gain: 0.26, phase: 1.4 },
    { freq: 2420, decaySec: 0.018, gain: 0.18, phase: 2.1 },
  ], 0.70, 0.0003);

  // Trapped compartment water burst (190-490 ms)
  addSweptBandNoise(buf, sampleRate, 0.190, 0.300, 1750, 360, 1.05, 0.84, rng, u => Math.pow(Math.sin(Math.PI * u), 0.6));
  for (let idx = 0; idx < 6; idx++) {
    const bt = 0.220 + idx * 0.042 + rng() * 0.01;
    const f0 = 280 + idx * 55 + rng() * 50;
    addBubblePop(buf, sampleRate, bt, f0, f0 * 1.55, 0.028, 0.26 - idx * 0.02, rng() * 3);
  }

  return finalizeSamples(buf, sampleRate, { hpHz: 48, lpHz: 2450, fadeInSec: 0.0015, fadeOutSec: 0.032, softClipDrive: 1.7 });
}

/** 11. nv-toggle.wav: rugged helmet toggle switch clack + brief damped relay/capacitor micro-whir (NO synth beep) */
function synthNvToggle(sampleRate, durationSec) {
  const rng = createPrng(0x4732_0011);
  const n = Math.round(sampleRate * durationSec);
  const buf = new Float64Array(n);

  // Step 1: Switch actuator break-over tick (0-12 ms)
  addPitchSweepBody(buf, sampleRate, 0.001, 480, 185, 0.0028, 0.00025, 0.008, 0.42, 1.15, 0.15);

  // Step 2: Solid waterproof toggle detent snap-clack against helmet housing (13 ms)
  addPitchSweepBody(buf, sampleRate, 0.013, 330, 120, 0.0048, 0.0003, 0.016, 0.66, 1.25, 0.18);
  addModalHit(buf, sampleRate, 0.013, [
    { freq: 1120, decaySec: 0.012, gain: 0.38, phase: 0.2 },
    { freq: 1890, decaySec: 0.0085, gain: 0.25, phase: 1.0 },
    { freq: 2460, decaySec: 0.006, gain: 0.16, phase: 1.7 },
  ], 0.56, 0.00025);

  const clackNoise = bandPassNoise(Math.round(sampleRate * 0.016), sampleRate, 1100, 2900, rng);
  const clackStart = Math.round(0.013 * sampleRate);
  for (let i = 0; i < clackNoise.length && clackStart + i < n; i++) {
    buf[clackStart + i] += 0.42 * Math.exp(-(i / sampleRate) / 0.0028) * clackNoise[i];
  }

  // Step 3: Brief damped electromechanical relay/capacitor micro-whir (24-126 ms)
  // Built from damped broadband coil/brush noise + micro relay armature pulses (no tonal sine beep!)
  const whirStart = Math.round(0.024 * sampleRate);
  const whirLen = Math.round(0.102 * sampleRate);
  const coilHiss = bandPassNoise(whirLen, sampleRate, 1350, 2750, rng, 1.3);
  for (let i = 0; i < whirLen && whirStart + i < n; i++) {
    const t = i / sampleRate;
    const env = (1 - Math.exp(-t / 0.006)) * Math.exp(-t / 0.036);
    const chatter = 0.65 + 0.35 * Math.sin(2 * Math.PI * (115 + 45 * Math.exp(-t / 0.025)) * t);
    buf[whirStart + i] += 0.34 * env * chatter * coilHiss[i];
  }

  return finalizeSamples(buf, sampleRate, { hpHz: 75, lpHz: 2700, fadeInSec: 0.0004, fadeOutSec: 0.016, softClipDrive: 1.65 });
}

const CLIPS = [
  { id: 'item-pickup', sampleRate: 44100, durationSec: 0.18, tier: 'standard', synth: synthItemPickup },
  { id: 'item-pickup-rare', sampleRate: 44100, durationSec: 0.28, tier: 'standard', synth: synthItemPickupRare },
  { id: 'item-drop', sampleRate: 44100, durationSec: 0.26, tier: 'standard', synth: synthItemDrop },
  { id: 'container-ratchet', sampleRate: 44100, durationSec: 0.08, tier: 'light', synth: synthContainerRatchet },
  { id: 'container-open', sampleRate: 22050, durationSec: 0.42, tier: 'standard', synth: synthContainerOpen },
  { id: 'container-open-rare', sampleRate: 22050, durationSec: 0.55, tier: 'heavy', synth: synthContainerOpenRare },
  { id: 'move-dash', sampleRate: 22050, durationSec: 0.38, tier: 'heavy', synth: synthMoveDash },
  { id: 'door-open', sampleRate: 22050, durationSec: 0.55, tier: 'standard', synth: synthDoorOpen },
  { id: 'door-close', sampleRate: 22050, durationSec: 0.48, tier: 'standard', synth: synthDoorClose },
  { id: 'door-pry', sampleRate: 22050, durationSec: 0.50, tier: 'heavy', synth: synthDoorPry },
  { id: 'nv-toggle', sampleRate: 44100, durationSec: 0.14, tier: 'standard', synth: synthNvToggle },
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
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(1, 22); // mono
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
    sizeBytes: statSync(filePath).size,
    seconds: data / byteRate,
    samplePeakDbfs: maxAmp === 0 ? -Infinity : 20 * Math.log10(maxAmp),
    dcOffset: sum / sampleCount,
    lastSample: bytes.readInt16LE(dataAt + data - 2),
  };
}

function processClip(clip) {
  const targetLufs = TIERS[clip.tier];
  const outputWav = resolve(AUDIO_DIR, `${clip.id}.wav`);
  const tempRawWav = resolve(AUDIO_DIR, `.tmp-${clip.id}-raw.wav`);
  const samples = clip.synth(clip.sampleRate, clip.durationSec);
  const loopCount = Math.max(7, Math.ceil(1.6 / clip.durationSec));

  writeMonoPcm16Wav(tempRawWav, samples, clip.sampleRate);

  try {
    const directBefore = runFfmpegEbur128(tempRawWav);
    const activeBefore = runFfmpegEbur128(tempRawWav, `aloop=loop=${loopCount}:size=${samples.length}`);

    const gainDb = targetLufs - activeBefore.lufs;
    const predictedPeak = directBefore.truePeak + gainDb;

    const filters = [`volume=${gainDb.toFixed(2)}dB`];
    let limited = false;
    if (predictedPeak > PEAK_CEILING_DBTP) {
      // 4x oversample into limiter so inter-sample true peaks stay <= -1.0 dBTP after downsampling
      const oversampledRate = clip.sampleRate * 4;
      filters.push(
        `aresample=${oversampledRate}`,
        `alimiter=limit=${LIMITER_CEILING_LINEAR}:attack=0.5:release=50:level=disabled`,
        `aresample=${clip.sampleRate}`,
      );
      limited = true;
    }

    const res = spawnSync(
      'ffmpeg',
      ['-y', '-nostats', '-i', tempRawWav, '-ac', '1', '-ar', String(clip.sampleRate), '-af', filters.join(','), '-c:a', 'pcm_s16le', outputWav],
      { encoding: 'utf8' },
    );
    if (res.error) throw res.error;
    if (res.status !== 0) {
      throw new Error(`ffmpeg normalize failed for ${clip.id}:\n${res.stderr}`);
    }

    const directAfter = runFfmpegEbur128(outputWav);
    const activeAfter = runFfmpegEbur128(outputWav, `aloop=loop=${loopCount}:size=${samples.length}`);
    const wavInfo = inspectWavMetrics(outputWav);

    const failures = [];
    if (wavInfo.format !== 1 || wavInfo.channels !== 1 || wavInfo.bits !== 16) {
      failures.push(`invalid PCM16 mono format (${wavInfo.format}/${wavInfo.channels}/${wavInfo.bits})`);
    }
    if (wavInfo.sampleRate !== clip.sampleRate) {
      failures.push(`sampleRate ${wavInfo.sampleRate} !== ${clip.sampleRate}`);
    }
    if (directAfter.truePeak > PEAK_CEILING_DBTP) {
      failures.push(`truePeakDbtp ${directAfter.truePeak} > ${PEAK_CEILING_DBTP}`);
    }
    if (wavInfo.samplePeakDbfs > SAMPLE_PEAK_CEILING_DBFS) {
      failures.push(`samplePeakDbfs ${wavInfo.samplePeakDbfs.toFixed(2)} > ${SAMPLE_PEAK_CEILING_DBFS}`);
    }
    if (Math.abs(wavInfo.dcOffset) > MAX_ABS_DC_OFFSET) {
      failures.push(`dcOffset ${wavInfo.dcOffset.toFixed(6)} exceeds ±${MAX_ABS_DC_OFFSET}`);
    }
    if (wavInfo.lastSample !== 0) {
      failures.push(`lastSample ${wavInfo.lastSample} !== 0`);
    }

    return {
      id: clip.id,
      tier: clip.tier,
      targetLufs,
      limited,
      seconds: Number(wavInfo.seconds.toFixed(4)),
      sizeBytes: wavInfo.sizeBytes,
      sampleRate: wavInfo.sampleRate,
      samplePeakDbfs: Number(wavInfo.samplePeakDbfs.toFixed(2)),
      truePeakDbtp: Number(directAfter.truePeak.toFixed(2)),
      activeLufs: Number(activeAfter.lufs.toFixed(2)),
      dcOffset: Number(wavInfo.dcOffset.toFixed(6)),
      lastSample: wavInfo.lastSample,
      failures,
    };
  } finally {
    if (existsSync(tempRawWav)) {
      unlinkSync(tempRawWav);
    }
  }
}

function main() {
  const results = [];
  let hasFailures = false;

  for (const clip of CLIPS) {
    const result = processClip(clip);
    results.push(result);
    if (result.failures.length > 0) {
      hasFailures = true;
    }
  }

  console.log(JSON.stringify(results, null, 2));
  if (hasFailures) {
    process.exitCode = 1;
  }
}

main();
