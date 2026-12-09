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
const TARGET_PEAK_CEILING_DBTP = -1.2;
const SAMPLE_PEAK_CEILING_DBFS = -1.0;
const LIMITER_CEILING_LINEAR = 0.82; // -1.72 dBFS sample ceiling to prevent 4x oversampled true-peak overshoot

function createPrng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function clampFreq(freq, sampleRate) {
  return Math.max(15, Math.min(sampleRate * 0.45, freq));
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
  const w0 = (2 * Math.PI * clampFreq(freq, sampleRate)) / sampleRate;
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
  const w0 = (2 * Math.PI * clampFreq(freq, sampleRate)) / sampleRate;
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

function bandPassCoeffs(freq, sampleRate, q = 1.0) {
  const w0 = (2 * Math.PI * clampFreq(freq, sampleRate)) / sampleRate;
  const cosW0 = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * q);
  return {
    b0: alpha,
    b1: 0,
    b2: -alpha,
    a0: 1 + alpha,
    a1: -2 * cosW0,
    a2: 1 - alpha,
  };
}

function whiteNoise(length, rng) {
  const out = new Float64Array(length);
  for (let i = 0; i < length; i++) {
    out[i] = rng() + rng() - 1;
  }
  return out;
}

function bandPassNoise(length, sampleRate, lowHz, highHz, rng, q = Math.SQRT1_2) {
  const raw = whiteNoise(length, rng);
  const hp = applyBiquad(raw, highPassCoeffs(lowHz, sampleRate, q));
  return applyBiquad(hp, lowPassCoeffs(highHz, sampleRate, q));
}

/** Time-varying resonant low-pass / band-pass sweep for organic water rush and turbulence. */
function sweptBandNoise(length, sampleRate, startHz, endHz, tauSec, q, rng) {
  const src = whiteNoise(length, rng);
  const out = new Float64Array(length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    const freq = clampFreq(endHz + (startHz - endHz) * Math.exp(-t / tauSec), sampleRate);
    const w0 = (2 * Math.PI * freq) / sampleRate;
    const cosW0 = Math.cos(w0);
    const alpha = Math.sin(w0) / (2 * q);
    const a0 = 1 + alpha;
    const x0 = src[i];
    const y0 = (alpha * x0 - alpha * x2 + 2 * cosW0 * y1 - (1 - alpha) * y2) / a0;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
    out[i] = y0;
  }
  return out;
}

/** Short underwater cavity early reflections (avoids metallic comb ringing). */
function addWaterReflections(samples, sampleRate, wet = 0.24) {
  const taps = [
    { ms: 8.3, gain: 0.42 },
    { ms: 14.7, gain: -0.34 },
    { ms: 23.1, gain: 0.25 },
    { ms: 34.9, gain: -0.17 },
  ];
  const wetBuf = new Float64Array(samples.length);
  for (const tap of taps) {
    const delay = Math.round((tap.ms / 1000) * sampleRate);
    for (let i = delay; i < samples.length; i++) {
      wetBuf[i] += samples[i - delay] * tap.gain;
    }
  }
  const dampedWet = applyBiquad(wetBuf, lowPassCoeffs(1650, sampleRate));
  const out = new Float64Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    out[i] = samples[i] + wet * dampedWet[i];
  }
  return out;
}

/** Add organic cavitation micro-bubbles (short rising Minnaert pops embedded in turbulence). */
function addCavitationBubbles(target, sampleRate, opts) {
  const {
    startSec,
    endSec,
    count,
    minFreq,
    maxFreq,
    riseRatio = 0.28,
    minDurMs = 7,
    maxDurMs = 20,
    amp = 0.16,
    rng,
  } = opts;

  for (let b = 0; b < count; b++) {
    const frac = count > 1 ? b / (count - 1) : 0;
    const t0 = startSec + (endSec - startSec) * (0.15 * frac + 0.85 * rng());
    const i0 = Math.floor(t0 * sampleRate);
    if (i0 >= target.length) continue;

    // Slight pitch progression if minFreq differs across window
    const fBase = minFreq + (maxFreq - minFreq) * Math.pow(rng(), 1.15);
    const durSec = (minDurMs + (maxDurMs - minDurMs) * rng()) / 1000;
    const len = Math.min(target.length - i0, Math.round(durSec * sampleRate));
    const tau = durSec * 0.34;
    const bAmp = amp * (0.55 + 0.65 * rng());
    const phase0 = rng() * 2 * Math.PI;

    let phase = phase0;
    for (let k = 0; k < len; k++) {
      const dt = k / sampleRate;
      const env = (1 - Math.exp(-dt / 0.0009)) * Math.exp(-dt / tau);
      const fInst = clampFreq(fBase * (1 + riseRatio * (1 - Math.exp(-dt / (tau * 1.4)))), sampleRate);
      phase += (2 * Math.PI * fInst) / sampleRate;
      const pop = Math.sin(phase) + 0.18 * Math.sin(2 * phase);
      target[i0 + k] += bAmp * env * pop;
    }
  }
}

function finalizeSamples(raw, sampleRate, { highPassHz = 45, lowPassHz = null, fadeInSec = 0.0005, fadeOutSec = 0.016, prePeak = 0.74 } = {}) {
  let buf = raw;
  if (highPassHz) {
    buf = applyBiquad(buf, highPassCoeffs(highPassHz, sampleRate));
  }
  if (lowPassHz) {
    buf = applyBiquad(buf, lowPassCoeffs(lowPassHz, sampleRate));
  }

  const n = buf.length;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += buf[i];
  const mean = sum / n;
  for (let i = 0; i < n; i++) buf[i] -= mean;

  const fadeInSamples = Math.max(1, Math.round(fadeInSec * sampleRate));
  for (let i = 0; i < fadeInSamples && i < n; i++) {
    const u = i / fadeInSamples;
    buf[i] *= 0.5 * (1 - Math.cos(Math.PI * u));
  }

  const fadeOutSamples = Math.max(2, Math.round(fadeOutSec * sampleRate));
  const fadeStart = Math.max(0, n - fadeOutSamples);
  for (let i = 0; i < n - fadeStart; i++) {
    const u = i / Math.max(1, n - fadeStart - 1);
    buf[fadeStart + i] *= 0.5 * (1 + Math.cos(Math.PI * u));
  }
  buf[n - 1] = 0;

  let peak = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(buf[i]);
    if (a > peak) peak = a;
  }
  const scale = peak > 0 ? prePeak / peak : 1;
  for (let i = 0; i < n; i++) buf[i] *= scale;
  return buf;
}

/** 1. mine-throw.wav (~0.22s, 44100 Hz, standard -18 LUFS) */
function synthMineThrow(sampleRate) {
  const n = Math.round(0.22 * sampleRate);
  const rng = createPrng(0x4d494e31);
  const raw = new Float64Array(n);

  const pinNoise = bandPassNoise(n, sampleRate, 1700, 5600, rng);
  const heavyDrag = sweptBandNoise(n, sampleRate, 460, 140, 0.085, 0.9, rng);
  const wakeRush = sweptBandNoise(n, sampleRate, 1750, 480, 0.095, 0.85, rng);

  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;

    // Arming pin snap (two crisp micro-clicks at 0 ms and 15 ms)
    const click1Env = (1 - Math.exp(-t / 0.00015)) * Math.exp(-t / 0.0022);
    const click1Metal = (0.55 * Math.sin(2 * Math.PI * 2420 * t) + 0.35 * Math.sin(2 * Math.PI * 3940 * t)) * Math.exp(-t / 0.0055);
    const t2 = t - 0.015;
    const click2Env = t2 >= 0 ? (1 - Math.exp(-t2 / 0.00015)) * Math.exp(-t2 / 0.0028) : 0;
    const click2Metal = t2 >= 0 ? 0.42 * Math.sin(2 * Math.PI * 3180 * t2) * Math.exp(-t2 / 0.0045) : 0;
    const pinSnap = 0.62 * click1Env * pinNoise[i] + 0.24 * click1Metal + 0.48 * click2Env * pinNoise[i] + 0.20 * click2Metal;

    // Heavy underwater toss whoosh peaking around 45-65 ms
    const tw = Math.max(0, t - 0.014);
    const whooshEnv = t >= 0.014 ? Math.pow(tw / 0.042, 1.35) * Math.exp(1 - tw / 0.042) : 0;
    const bodySwish = 0.78 * whooshEnv * Math.tanh(1.4 * heavyDrag[i]);
    const waterWake = 0.56 * whooshEnv * wakeRush[i];

    // Weighty arm heave thump
    const heaveEnv = t >= 0.016 ? (1 - Math.exp(-(t - 0.016) / 0.005)) * Math.exp(-(t - 0.016) / 0.036) : 0;
    const heave = 0.28 * heaveEnv * Math.sin(2 * Math.PI * (125 * tw - 45 * tw * Math.exp(-tw / 0.03)));

    raw[i] = pinSnap + bodySwish + waterWake + heave;
  }

  addCavitationBubbles(raw, sampleRate, {
    startSec: 0.06,
    endSec: 0.19,
    count: 8,
    minFreq: 260,
    maxFreq: 680,
    amp: 0.10,
    rng,
  });

  const wet = addWaterReflections(raw, sampleRate, 0.20);
  return finalizeSamples(wet, sampleRate, { highPassHz: 60, lowPassHz: 5200, fadeOutSec: 0.022 });
}

/** 2. mine-blast.wav (~0.72s, 22050 Hz, heavy -14 LUFS) */
function synthMineBlast(sampleRate) {
  const n = Math.round(0.72 * sampleRate);
  const rng = createPrng(0x4d424c32);
  const raw = new Float64Array(n);

  const shockSnapNoise = bandPassNoise(n, sampleRate, 260, 2400, rng);
  const roarNoise = sweptBandNoise(n, sampleRate, 560, 95, 0.19, 0.82, rng);
  const collapseNoise = bandPassNoise(n, sampleRate, 90, 580, rng);
  const foamNoise = bandPassNoise(n, sampleRate, 380, 2700, rng);

  const fStart = 142;
  const fEnd = 41;
  const fTau = 0.052;

  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;

    // Initial shockwave impulse (controlled rise, punchy)
    const snapEnv = (1 - Math.exp(-t / 0.0012)) * Math.exp(-t / 0.018);
    const snap = 0.48 * snapEnv * shockSnapNoise[i];

    // Deep concussive underwater thump (sustain-weighted for -14 LUFS without clipping)
    const phi = 2 * Math.PI * (fEnd * t + (fStart - fEnd) * fTau * (1 - Math.exp(-t / fTau)));
    const bodyEnv = (1 - Math.exp(-t / 0.0035)) * Math.exp(-t / 0.115);
    const bodyOsc = Math.sin(phi) + 0.28 * Math.sin(2 * phi) * Math.exp(-t / 0.045);
    const shockThump = 0.72 * bodyEnv * Math.tanh(1.35 * bodyOsc);

    // Blast roar turbulence
    const roarEnv = (1 - Math.exp(-t / 0.008)) * Math.exp(-t / 0.21);
    const roar = 0.72 * roarEnv * Math.tanh(1.45 * roarNoise[i]);

    // Secondary water column collapse / bubble pulse rebound (~0.10-0.42s)
    const tc = Math.max(0, t - 0.095);
    const collapseEnv = t >= 0.095 ? Math.pow(tc / 0.085, 1.35) * Math.exp(1 - tc / 0.085) : 0;
    const collapseThud = 0.40 * collapseEnv * Math.sin(2 * Math.PI * (56 * tc + 24 * 0.05 * (1 - Math.exp(-tc / 0.05))));
    const collapseWater = 0.56 * collapseEnv * collapseNoise[i];

    // Churning water & cavitation foam tail
    const tf = Math.max(0, t - 0.035);
    const foamEnv = t >= 0.035 ? (1 - Math.exp(-tf / 0.035)) * Math.exp(-tf / 0.24) : 0;
    const foam = 0.44 * foamEnv * foamNoise[i];

    raw[i] = Math.tanh(1.15 * (snap + shockThump + roar + collapseThud + collapseWater)) + 1.12 * foam;
  }

  addCavitationBubbles(raw, sampleRate, {
    startSec: 0.12,
    endSec: 0.66,
    count: 30,
    minFreq: 185,
    maxFreq: 860,
    minDurMs: 8,
    maxDurMs: 22,
    amp: 0.16,
    rng,
  });

  const wet = addWaterReflections(raw, sampleRate, 0.30);
  return finalizeSamples(wet, sampleRate, { highPassHz: 50, lowPassHz: 4400, fadeInSec: 0.001, fadeOutSec: 0.045 });
}

/** 3. repair-start.wav (~0.20s, 44100 Hz, standard -18 LUFS) */
function synthRepairStart(sampleRate) {
  const n = Math.round(0.20 * sampleRate);
  const rng = createPrng(0x52535433);
  const raw = new Float64Array(n);

  const capNoise = bandPassNoise(n, sampleRate, 900, 3800, rng);
  const sleeveNoise = bandPassNoise(n, sampleRate, 1250, 4400, rng);
  const hissNoise = bandPassNoise(n, sampleRate, 2200, 7400, rng);

  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;

    // 0-55ms: Airtight rubber-seal canister uncap (short upward vacuum-pop + cap snap)
    const popPhi = 2 * Math.PI * (305 * t - (305 - 160) * 0.007 * (1 - Math.exp(-t / 0.007)));
    const popEnv = (1 - Math.exp(-t / 0.0007)) * Math.exp(-t / 0.014);
    const pop = 0.56 * popEnv * Math.tanh(1.35 * Math.sin(popPhi));
    const capBurst = 0.48 * (1 - Math.exp(-t / 0.0004)) * Math.exp(-t / 0.007) * capNoise[i];

    // 52-108ms: Collar twist friction
    const ts = t - 0.052;
    const sleeveEnv = ts >= 0 ? (1 - Math.exp(-ts / 0.004)) * Math.exp(-ts / 0.016) : 0;
    const sleeve = 0.34 * sleeveEnv * sleeveNoise[i];

    // 112ms: Crisp stainless needle-valve click
    const tv = t - 0.112;
    const valveEnv = tv >= 0 ? (1 - Math.exp(-tv / 0.0002)) * Math.exp(-tv / 0.0042) : 0;
    const valveBody = tv >= 0 ? 0.34 * Math.exp(-tv / 0.0055) * (Math.sin(2 * Math.PI * 2380 * tv) + 0.65 * Math.sin(2 * Math.PI * 4620 * tv)) : 0;
    const valveClick = 0.52 * valveEnv * sleeveNoise[i] + valveBody;

    // 118-192ms: Initial pressurized micro-hiss prime
    const th = t - 0.118;
    const hissEnv = th >= 0 ? (1 - Math.exp(-th / 0.006)) * Math.exp(-th / 0.032) : 0;
    const hiss = 0.46 * hissEnv * hissNoise[i];

    raw[i] = pop + capBurst + sleeve + valveClick + hiss;
  }

  return finalizeSamples(raw, sampleRate, { highPassHz: 85, lowPassHz: 8200, fadeOutSec: 0.016 });
}

/** 4. repair-loop.wav (~0.65s, 22050 Hz, light -24 LUFS, SEAMLESS ZERO-CLICK WRAP) */
function synthRepairLoop(sampleRate) {
  const n = Math.round(0.65 * sampleRate); // 14332 samples
  const rng = createPrng(0x524c5034);

  // Build 1-period raw noise buffers, then tile 3x for IIR filtering so filter transients vanish cleanly
  const rawHiss = whiteNoise(n, rng);
  const rawFluid = whiteNoise(n, rng);
  const rawMicro = whiteNoise(n, rng);

  // Sparse micro-bubbles/droplets inside the fluid line (circularly wrapped across [0, n))
  const microBurst = new Float64Array(n);
  const pulseCount = 3; // 3 injector strokes per 0.65s loop
  for (let p = 0; p < pulseCount; p++) {
    const center = (p + 0.22) / pulseCount;
    for (let k = 0; k < 5; k++) {
      const idx0 = Math.floor(((center + (rng() - 0.3) * 0.14 + 1) % 1) * n);
      const len = Math.round((0.008 + 0.012 * rng()) * sampleRate);
      const freq = 520 + 680 * rng();
      const bAmp = 0.12 * (0.6 + 0.6 * rng());
      for (let m = 0; m < len; m++) {
        const dt = m / sampleRate;
        const env = (1 - Math.exp(-dt / 0.0012)) * Math.exp(-dt / (len / sampleRate * 0.35));
        microBurst[(idx0 + m) % n] += bAmp * env * Math.sin(2 * Math.PI * freq * dt) * 0.4 + bAmp * env * rawMicro[(idx0 + m) % n];
      }
    }
  }

  const tile3 = (buf) => {
    const out = new Float64Array(n * 3);
    out.set(buf, 0);
    out.set(buf, n);
    out.set(buf, n * 2);
    return out;
  };

  // Filter on 3x tiled buffers, take middle slice [n, 2n)
  const hiss3 = applyBiquad(applyBiquad(tile3(rawHiss), highPassCoeffs(1650, sampleRate)), lowPassCoeffs(5800, sampleRate));
  const nozzle3 = applyBiquad(applyBiquad(tile3(rawHiss), highPassCoeffs(550, sampleRate)), lowPassCoeffs(1450, sampleRate));
  const fluid3 = applyBiquad(applyBiquad(tile3(rawFluid), highPassCoeffs(130, sampleRate)), lowPassCoeffs(390, sampleRate));
  const micro3 = applyBiquad(applyBiquad(tile3(microBurst), highPassCoeffs(450, sampleRate)), lowPassCoeffs(2800, sampleRate));

  const out = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const idx = n + i;
    // Strictly periodic 3-cycle injector pump envelope
    const phase = (2 * Math.PI * pulseCount * i) / n;
    const stroke = 0.5 + 0.5 * Math.cos(phase - 0.42 * Math.sin(phase));
    const hissMod = 0.48 + 0.52 * stroke;
    const fluidMod = 0.38 + 0.62 * Math.pow(stroke, 1.4);

    out[i] = 0.54 * hissMod * hiss3[idx] + 0.32 * hissMod * nozzle3[idx] + 0.46 * fluidMod * fluid3[idx] + 0.42 * micro3[idx];
  }

  // Remove DC offset uniformly (preserving periodic continuity between out[n-1] and out[0])
  let sum = 0;
  for (let i = 0; i < n; i++) sum += out[i];
  const mean = sum / n;
  for (let i = 0; i < n; i++) out[i] -= mean;

  // Scale raw peak to 0.72 without boundary fade so loop wrap stays mathematically seamless
  let peak = 0;
  for (let i = 0; i < n; i++) {
    const a = Math.abs(out[i]);
    if (a > peak) peak = a;
  }
  const scale = peak > 0 ? 0.72 / peak : 1;
  for (let i = 0; i < n; i++) out[i] *= scale;
  return out;
}

/** 5. repair-done.wav (~0.28s, 44100 Hz, standard -18 LUFS) */
function synthRepairDone(sampleRate) {
  const n = Math.round(0.28 * sampleRate);
  const rng = createPrng(0x52444e35);
  const raw = new Float64Array(n);

  const snapNoise = bandPassNoise(n, sampleRate, 1300, 5200, rng);
  const releaseNoise = sweptBandNoise(n, sampleRate, 3600, 1200, 0.105, 0.85, rng);

  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;

    // 0-60ms: Double-stage seal-clamp snap (pre-catch at 0ms + main clamp lock at 15ms)
    const preEnv = (1 - Math.exp(-t / 0.0003)) * Math.exp(-t / 0.004);
    const pre = 0.30 * preEnv * snapNoise[i] + 0.18 * Math.exp(-t / 0.006) * Math.sin(2 * Math.PI * 1950 * t);

    const tc = t - 0.015;
    const clampEnv = tc >= 0 ? (1 - Math.exp(-tc / 0.00035)) * Math.exp(-tc / 0.009) : 0;
    const clampModes = tc >= 0
      ? Math.exp(-tc / 0.014) * (0.36 * Math.sin(2 * Math.PI * 940 * tc) + 0.28 * Math.sin(2 * Math.PI * 1890 * tc) + 0.18 * Math.sin(2 * Math.PI * 3320 * tc))
      : 0;
    const clampThud = tc >= 0 ? 0.38 * Math.exp(-tc / 0.018) * Math.sin(2 * Math.PI * (120 * tc + 135 * 0.006 * (1 - Math.exp(-tc / 0.006)))) : 0;
    const clamp = Math.tanh(1.25 * (0.48 * clampEnv * snapNoise[i] + clampModes + clampThud));

    // 62-268ms: Crisp pneumatic pressure release vent ("psssht")
    const tr = t - 0.062;
    const relEnv = tr >= 0 ? (1 - Math.exp(-tr / 0.004)) * Math.exp(-tr / 0.072) : 0;
    const release = 0.92 * relEnv * Math.tanh(1.2 * releaseNoise[i]);

    raw[i] = pre + clamp + release;
  }

  return finalizeSamples(raw, sampleRate, { highPassHz: 75, lowPassHz: 8500, fadeOutSec: 0.022 });
}

/** 6. hit-flesh.wav (~0.18s, 44100 Hz, heavy -14 LUFS) */
function synthHitFlesh(sampleRate) {
  const n = Math.round(0.18 * sampleRate);
  const rng = createPrng(0x48464c36);
  const raw = new Float64Array(n);

  const slapNoise = bandPassNoise(n, sampleRate, 220, 1200, rng);
  const wetSquelch = bandPassNoise(n, sampleRate, 170, 820, rng);

  const fStart = 185;
  const fEnd = 62;
  const fTau = 0.018;

  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;

    // Heavy submerged meaty impact thump (fuller mid-low punch so -14 LUFS needs no clipping limiter)
    const phi = 2 * Math.PI * (fEnd * t + (fStart - fEnd) * fTau * (1 - Math.exp(-t / fTau)));
    const thumpEnv = (1 - Math.exp(-t / 0.0018)) * Math.exp(-t / 0.048);
    const thump = 0.72 * thumpEnv * Math.tanh(1.65 * (Math.sin(phi) + 0.36 * Math.sin(2 * phi)));

    // Wet surface slap
    const slapEnv = (1 - Math.exp(-t / 0.0008)) * Math.exp(-t / 0.018);
    const slap = 0.80 * slapEnv * Math.tanh(1.65 * slapNoise[i]);

    // Viscous wet displacement tail
    const tw = Math.max(0, t - 0.006);
    const squelchEnv = t >= 0.006 ? (1 - Math.exp(-tw / 0.004)) * Math.exp(-tw / 0.052) : 0;
    const squelch = 0.84 * squelchEnv * Math.tanh(1.4 * wetSquelch[i]);

    raw[i] = Math.tanh(1.22 * (thump + slap + squelch));
  }

  addCavitationBubbles(raw, sampleRate, {
    startSec: 0.022,
    endSec: 0.135,
    count: 6,
    minFreq: 170,
    maxFreq: 390,
    minDurMs: 8,
    maxDurMs: 16,
    amp: 0.17,
    rng,
  });

  const wet = addWaterReflections(raw, sampleRate, 0.28);
  return finalizeSamples(wet, sampleRate, { highPassHz: 58, lowPassHz: 1900, fadeOutSec: 0.024 });
}

/** 7. hit-shell.wav (~0.22s, 44100 Hz, standard -18 LUFS) */
function synthHitShell(sampleRate) {
  const n = Math.round(0.22 * sampleRate);
  const rng = createPrng(0x48534837);
  const raw = new Float64Array(n);

  const strikeNoise = bandPassNoise(n, sampleRate, 1500, 5200, rng);
  const scrapeNoise = sweptBandNoise(n, sampleRate, 3200, 1200, 0.024, 1.8, rng);

  // Cast rusted bronze bell-armor modal partials (inharmonic thick bell resonances)
  const modes = [
    { freq: 472, tau: 0.078, amp: 0.48 },
    { freq: 748, tau: 0.064, amp: 0.38 },
    { freq: 759, tau: 0.060, amp: 0.26 },
    { freq: 1185, tau: 0.044, amp: 0.30 },
    { freq: 1690, tau: 0.028, amp: 0.20 },
    { freq: 2480, tau: 0.016, amp: 0.12 },
  ];

  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;

    // Hard glancing strike transient + deflect scrape
    const strikeEnv = (1 - Math.exp(-t / 0.00025)) * Math.exp(-t / 0.004);
    const scrapeEnv = (1 - Math.exp(-t / 0.001)) * Math.exp(-t / 0.022);
    const strike = 0.50 * strikeEnv * strikeNoise[i] + 0.56 * scrapeEnv * scrapeNoise[i];

    // Dull armored mass rebound
    const massEnv = (1 - Math.exp(-t / 0.0006)) * Math.exp(-t / 0.018);
    const massThud = 0.30 * massEnv * Math.sin(2 * Math.PI * (120 * t + 95 * 0.005 * (1 - Math.exp(-t / 0.005))));

    // Bronze bell-armor ring
    const ringAttack = 1 - Math.exp(-t / 0.0006);
    let bellRing = 0;
    for (let m = 0; m < modes.length; m++) {
      const md = modes[m];
      bellRing += md.amp * Math.exp(-t / md.tau) * Math.sin(2 * Math.PI * md.freq * t + m * 0.45);
    }

    raw[i] = Math.tanh(0.92 * (strike + massThud + ringAttack * bellRing));
  }

  const wet = addWaterReflections(raw, sampleRate, 0.24);
  return finalizeSamples(wet, sampleRate, { highPassHz: 95, lowPassHz: 4600, fadeOutSec: 0.024 });
}

/** 8. hit-shield-break.wav (~0.42s, 22050 Hz, heavy -14 LUFS) */
function synthHitShieldBreak(sampleRate) {
  const n = Math.round(0.42 * sampleRate);
  const rng = createPrng(0x48534238);
  const raw = new Float64Array(n);

  const crackNoise = bandPassNoise(n, sampleRate, 550, 5600, rng);
  const shardNoise = bandPassNoise(n, sampleRate, 850, 4800, rng);
  const popWaterNoise = sweptBandNoise(n, sampleRate, 2200, 360, 0.13, 0.85, rng);

  // Staggered shattering metallic shard impacts
  const shards = [
    { t0: 0.020, f1: 1120, f2: 1740, tau: 0.024, amp: 0.46 },
    { t0: 0.046, f1: 1480, f2: 2390, tau: 0.021, amp: 0.42 },
    { t0: 0.075, f1: 960, f2: 1580, tau: 0.026, amp: 0.38 },
    { t0: 0.110, f1: 1850, f2: 2920, tau: 0.018, amp: 0.32 },
    { t0: 0.146, f1: 1260, f2: 2040, tau: 0.020, amp: 0.26 },
    { t0: 0.188, f1: 1620, f2: 2510, tau: 0.016, amp: 0.20 },
  ];

  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;

    // 0-50ms: Heavy armor plate fracture crunch + tension snap
    const crackEnv = (1 - Math.exp(-t / 0.0005)) * Math.exp(-t / 0.026);
    const bucklePhi = 2 * Math.PI * (240 * t + 190 * 0.015 * (1 - Math.exp(-t / 0.015)));
    const buckle = 0.56 * Math.exp(-t / 0.032) * Math.tanh(1.35 * (Math.sin(bucklePhi) + 0.45 * Math.sin(2.43 * bucklePhi)));
    const crack = 0.85 * crackEnv * crackNoise[i] + buckle;

    // Shattering metallic shard transients
    let shatters = 0;
    for (let s = 0; s < shards.length; s++) {
      const sh = shards[s];
      const dt = t - sh.t0;
      if (dt >= 0) {
        const sEnv = (1 - Math.exp(-dt / 0.00035)) * Math.exp(-dt / sh.tau);
        const ring = Math.sin(2 * Math.PI * sh.f1 * dt) + 0.72 * Math.sin(2 * Math.PI * sh.f2 * dt + 0.7);
        shatters += sh.amp * sEnv * (0.55 * ring + 0.78 * shardNoise[i]);
      }
    }

    // Underwater shell-rupture pressure pop (30-380ms)
    const tp = t - 0.028;
    const popEnv = tp >= 0 ? (1 - Math.exp(-tp / 0.004)) * Math.exp(-tp / 0.088) : 0;
    const popThump = tp >= 0
      ? 0.72 * popEnv * Math.tanh(1.3 * Math.sin(2 * Math.PI * (52 * tp + 92 * 0.028 * (1 - Math.exp(-tp / 0.028)))))
      : 0;
    const waterBurst = tp >= 0 ? 0.64 * (1 - Math.exp(-tp / 0.008)) * Math.exp(-tp / 0.16) * popWaterNoise[i] : 0;

    raw[i] = Math.tanh(1.18 * (crack + shatters + popThump + waterBurst));
  }

  addCavitationBubbles(raw, sampleRate, {
    startSec: 0.06,
    endSec: 0.37,
    count: 18,
    minFreq: 210,
    maxFreq: 860,
    minDurMs: 7,
    maxDurMs: 18,
    amp: 0.16,
    rng,
  });

  const wet = addWaterReflections(raw, sampleRate, 0.28);
  return finalizeSamples(wet, sampleRate, { highPassHz: 52, lowPassHz: 5400, fadeOutSec: 0.030 });
}

/** 9. player-hurt.wav (~0.28s, 44100 Hz, heavy -14 LUFS) */
function synthPlayerHurt(sampleRate) {
  const n = Math.round(0.28 * sampleRate);
  const rng = createPrng(0x50485239);
  const raw = new Float64Array(n);

  const dentNoise = bandPassNoise(n, sampleRate, 420, 3200, rng);
  const scrapeNoise = bandPassNoise(n, sampleRate, 700, 2600, rng);

  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;

    // Metal diving-suit plate denting buckle & impact
    const dentEnv = (1 - Math.exp(-t / 0.0006)) * Math.exp(-t / 0.024);
    const bucklePhi = 2 * Math.PI * (225 * t + 185 * 0.015 * (1 - Math.exp(-t / 0.015)));
    const plateDent = 0.62 * dentEnv * Math.tanh(1.55 * Math.sin(bucklePhi)) + 0.68 * dentEnv * dentNoise[i];

    // Secondary metallic plate flex rattle (~14-75ms)
    const tr = t - 0.014;
    const rattleEnv = tr >= 0 ? (1 - Math.exp(-tr / 0.0025)) * Math.exp(-tr / 0.028) : 0;
    const rattle = 0.44 * rattleEnv * scrapeNoise[i];

    // Hollow helmet / chest-suit internal thud (enclosed low-mid cavity modes)
    const thudAttack = 1 - Math.exp(-t / 0.002);
    const chestSub = 0.72 * thudAttack * Math.exp(-t / 0.078) * Math.sin(2 * Math.PI * (50 * t + 58 * 0.024 * (1 - Math.exp(-t / 0.024))));
    const helmetCavity = thudAttack * Math.exp(-t / 0.072) * (
      0.58 * Math.sin(2 * Math.PI * 144 * t + 0.2) +
      0.34 * Math.sin(2 * Math.PI * 238 * t + 0.9) +
      0.18 * Math.sin(2 * Math.PI * 356 * t + 1.6)
    );

    raw[i] = Math.tanh(1.22 * (plateDent + rattle + chestSub + helmetCavity));
  }

  const wet = addWaterReflections(raw, sampleRate, 0.20);
  return finalizeSamples(wet, sampleRate, { highPassHz: 52, lowPassHz: 3200, fadeOutSec: 0.028 });
}

/** 10. monster-death.wav (~0.55s, 22050 Hz, standard -18 LUFS) */
function synthMonsterDeath(sampleRate) {
  const n = Math.round(0.55 * sampleRate);
  const rng = createPrng(0x4d445430);
  const raw = new Float64Array(n);

  const slumpNoise = sweptBandNoise(n, sampleRate, 480, 110, 0.14, 0.9, rng);
  const wetCollapse = bandPassNoise(n, sampleRate, 140, 620, rng);
  const trailNoise = bandPassNoise(n, sampleRate, 320, 1550, rng);

  for (let i = 0; i < n; i++) {
    const t = i / sampleRate;

    // Muffled underwater body collapse (heavy downward deflation + wet slump)
    const phi = 2 * Math.PI * (42 * t + 88 * 0.065 * (1 - Math.exp(-t / 0.065)));
    const collapseEnv = (1 - Math.exp(-t / 0.008)) * Math.exp(-t / 0.115);
    const bodyCollapse = 0.72 * collapseEnv * Math.tanh(1.25 * (Math.sin(phi) + 0.24 * Math.sin(2 * phi)));

    const slumpWater = 0.62 * (1 - Math.exp(-t / 0.006)) * Math.exp(-t / 0.12) * slumpNoise[i];

    // Secondary soft floor/water slump around 90ms
    const ts = t - 0.075;
    const slump2Env = ts >= 0 ? Math.pow(ts / 0.045, 1.2) * Math.exp(1 - ts / 0.045) : 0;
    const slump2 = 0.40 * slump2Env * wetCollapse[i];

    // Soft rising water trail wake (120-520ms)
    const tt = t - 0.10;
    const trailEnv = tt >= 0 ? (1 - Math.exp(-tt / 0.04)) * Math.exp(-tt / 0.18) : 0;
    const trail = 0.26 * trailEnv * trailNoise[i];

    raw[i] = bodyCollapse + slumpWater + slump2 + trail;
  }

  // Rising final bubble trail (gradually ascending pitch & shrinking size over 0.10-0.51s)
  for (let band = 0; band < 3; band++) {
    const startSec = 0.10 + band * 0.13;
    const endSec = Math.min(0.51, startSec + 0.15);
    addCavitationBubbles(raw, sampleRate, {
      startSec,
      endSec,
      count: 7 + band,
      minFreq: 210 + band * 125,
      maxFreq: 460 + band * 240,
      riseRatio: 0.34,
      minDurMs: 9 - band,
      maxDurMs: 21 - band * 3,
      amp: 0.14 - band * 0.02,
      rng,
    });
  }

  const wet = addWaterReflections(raw, sampleRate, 0.28);
  return finalizeSamples(wet, sampleRate, { highPassHz: 40, lowPassHz: 2400, fadeInSec: 0.003, fadeOutSec: 0.042 });
}

const CLIPS = [
  { id: 'mine-throw', sampleRate: 44100, tier: 'standard', synth: synthMineThrow, checkLoop: false },
  { id: 'mine-blast', sampleRate: 22050, tier: 'heavy', synth: synthMineBlast, checkLoop: false },
  { id: 'repair-start', sampleRate: 44100, tier: 'standard', synth: synthRepairStart, checkLoop: false },
  { id: 'repair-loop', sampleRate: 22050, tier: 'light', synth: synthRepairLoop, checkLoop: true },
  { id: 'repair-done', sampleRate: 44100, tier: 'standard', synth: synthRepairDone, checkLoop: false },
  { id: 'hit-flesh', sampleRate: 44100, tier: 'heavy', synth: synthHitFlesh, checkLoop: false },
  { id: 'hit-shell', sampleRate: 44100, tier: 'standard', synth: synthHitShell, checkLoop: false },
  { id: 'hit-shield-break', sampleRate: 22050, tier: 'heavy', synth: synthHitShieldBreak, checkLoop: false },
  { id: 'player-hurt', sampleRate: 44100, tier: 'heavy', synth: synthPlayerHurt, checkLoop: false },
  { id: 'monster-death', sampleRate: 22050, tier: 'standard', synth: synthMonsterDeath, checkLoop: false },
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
  let first = 0;
  let second = 0;
  let prevLast = 0;
  let last = 0;
  for (let idx = 0; idx < sampleCount; idx++) {
    const rawInt = bytes.readInt16LE(dataAt + idx * 2);
    const val = rawInt / 32768;
    if (idx === 0) first = val;
    if (idx === 1) second = val;
    if (idx === sampleCount - 2) prevLast = val;
    if (idx === sampleCount - 1) last = val;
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
    seconds: Number((data / byteRate).toFixed(4)),
    samplePeakDbfs: maxAmp === 0 ? -Infinity : Number((20 * Math.log10(maxAmp)).toFixed(2)),
    dcOffset: Number((sum / sampleCount).toFixed(6)),
    wrapDelta: Number(Math.abs(first - last).toFixed(6)),
    wrapSlopeJump: Number(Math.abs((first - last) - (second - first)).toFixed(6)),
    lastSample: Math.round(last * 32768),
  };
}

function processClip(clip) {
  const outWav = resolve(AUDIO_DIR, `${clip.id}.wav`);
  const tempRaw = resolve(AUDIO_DIR, `.tmp-${clip.id}-raw.wav`);
  const targetLufs = TIERS[clip.tier];
  const samples = clip.synth(clip.sampleRate);
  writeMonoPcm16Wav(tempRaw, samples, clip.sampleRate);

  try {
    const directBefore = runFfmpegEbur128(tempRaw);
    const activeBefore = runFfmpegEbur128(tempRaw, `aloop=loop=7:size=${samples.length}`);

    const gainDb = targetLufs - activeBefore.lufs;
    const predictedPeak = Math.max(directBefore.truePeak, activeBefore.truePeak) + gainDb;

    const filters = [`volume=${gainDb.toFixed(2)}dB`];
    let limited = false;
    if (predictedPeak > TARGET_PEAK_CEILING_DBTP) {
      filters.push(`alimiter=limit=${LIMITER_CEILING_LINEAR}:attack=0.1:release=50:level=disabled`);
      limited = true;
    }

    const res = spawnSync(
      'ffmpeg',
      ['-y', '-nostats', '-i', tempRaw, '-ac', '1', '-ar', String(clip.sampleRate), '-af', filters.join(','), '-c:a', 'pcm_s16le', outWav],
      { encoding: 'utf8' },
    );
    if (res.error) throw res.error;
    if (res.status !== 0) {
      throw new Error(`ffmpeg normalize failed for ${clip.id}:\n${res.stderr}`);
    }

    let directAfter = runFfmpegEbur128(outWav);
    let activeAfter = runFfmpegEbur128(outWav, `aloop=loop=7:size=${samples.length}`);
    let wavInfo = inspectWavMetrics(outWav);

    // If 4x oversampled true-peak still exceeded ceiling (e.g. low-frequency inter-sample overshoot),
    // trim linearly so truePeak <= -1.1 dBTP without further nonlinear limiting.
    const maxTruePeak = Math.max(directAfter.truePeak, activeAfter.truePeak);
    if (maxTruePeak > -1.15 || wavInfo.samplePeakDbfs > SAMPLE_PEAK_CEILING_DBFS) {
      const trimDb = (TARGET_PEAK_CEILING_DBTP - maxTruePeak);
      const tempTrim = resolve(AUDIO_DIR, `.tmp-${clip.id}-trim.wav`);
      const trimRes = spawnSync(
        'ffmpeg',
        ['-y', '-nostats', '-i', outWav, '-ac', '1', '-ar', String(clip.sampleRate), '-af', `volume=${trimDb.toFixed(2)}dB`, '-c:a', 'pcm_s16le', tempTrim],
        { encoding: 'utf8' },
      );
      if (trimRes.error) throw trimRes.error;
      if (trimRes.status !== 0) {
        throw new Error(`ffmpeg trim failed for ${clip.id}:\n${trimRes.stderr}`);
      }
      writeFileSync(outWav, readFileSync(tempTrim));
      unlinkSync(tempTrim);
      directAfter = runFfmpegEbur128(outWav);
      activeAfter = runFfmpegEbur128(outWav, `aloop=loop=7:size=${samples.length}`);
      wavInfo = inspectWavMetrics(outWav);
    }

    const passed =
      wavInfo.format === 1 &&
      wavInfo.channels === 1 &&
      wavInfo.bits === 16 &&
      wavInfo.sampleRate === clip.sampleRate &&
      directAfter.truePeak <= PEAK_CEILING_DBTP &&
      activeAfter.truePeak <= PEAK_CEILING_DBTP &&
      wavInfo.samplePeakDbfs <= SAMPLE_PEAK_CEILING_DBFS &&
      (!clip.checkLoop || (wavInfo.wrapDelta <= 0.02 && !limited));

    return {
      id: clip.id,
      tier: clip.tier,
      targetLufs,
      sampleRate: wavInfo.sampleRate,
      seconds: wavInfo.seconds,
      sizeBytes: wavInfo.sizeBytes,
      samplePeakDbfs: wavInfo.samplePeakDbfs,
      truePeakDbtp: Number(Math.max(directAfter.truePeak, activeAfter.truePeak).toFixed(2)),
      activeLufs: activeAfter.lufs,
      directLufs: directAfter.lufs,
      gainDb: Number(gainDb.toFixed(2)),
      limited,
      dcOffset: wavInfo.dcOffset,
      ...(clip.checkLoop ? { wrapDelta: wavInfo.wrapDelta, wrapSlopeJump: wavInfo.wrapSlopeJump } : {}),
      passed,
    };
  } finally {
    if (existsSync(tempRaw)) {
      unlinkSync(tempRaw);
    }
  }
}

function main() {
  const results = CLIPS.map(processClip);
  console.log(JSON.stringify(results, null, 2));
  const failed = results.filter(r => !r.passed);
  if (failed.length > 0) {
    console.error(`Failed clips: ${failed.map(f => f.id).join(', ')}`);
    process.exitCode = 1;
  }
}

main();
