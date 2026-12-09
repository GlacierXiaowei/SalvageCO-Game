import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const AUDIO_DIR = resolve(ROOT, 'assets/audio');

// Match scripts/normalize-sfx.mjs loudness tiers & peak ceilings
const TIERS = {
  light: -24.0,
  standard: -18.0,
  heavy: -14.0,
};
const PEAK_CEILING_DBTP = -1.0;
const SAMPLE_PEAK_CEILING_DBFS = -1.0;
const LIMITER_CEILING_LINEAR = 0.82; // -1.72 dBFS keeps 4x oversampled true peak safely <= -1.0 dBTP

function createPrng(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** RBJ biquad filter processor (mono Float64Array). */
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

function bandPassCoeffs(freq, sampleRate, q = 2.0) {
  const w0 = (2 * Math.PI * freq) / sampleRate;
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

/**
 * Generates seamless periodic filtered noise of length `length` by filtering
 * a 3x tiled copy and taking the middle period so filter state wraps cleanly.
 */
function periodicBandPassNoise(length, sampleRate, lowHz, highHz, rng, q = Math.SQRT1_2) {
  const base = whiteNoise(length, rng);
  const tiled = new Float64Array(length * 3);
  tiled.set(base, 0);
  tiled.set(base, length);
  tiled.set(base, length * 2);

  const hp = applyBiquad(tiled, highPassCoeffs(lowHz, sampleRate, q));
  const lp = applyBiquad(hp, lowPassCoeffs(highHz, sampleRate, q));
  return lp.subarray(length, length * 2);
}

/**
 * Circular biquad pass for seamless loop post-EQ (filters 3x tiled copy and slices middle).
 */
function periodicBandLimit(samples, sampleRate, lowHz, highHz) {
  const n = samples.length;
  const tiled = new Float64Array(n * 3);
  tiled.set(samples, 0);
  tiled.set(samples, n);
  tiled.set(samples, n * 2);

  const hp = applyBiquad(tiled, highPassCoeffs(lowHz, sampleRate));
  const lp = applyBiquad(hp, lowPassCoeffs(highHz, sampleRate));
  return Float64Array.from(lp.subarray(n, n * 2));
}

function removeDc(samples) {
  let sum = 0;
  for (let i = 0; i < samples.length; i++) sum += samples[i];
  const mean = sum / samples.length;
  for (let i = 0; i < samples.length; i++) samples[i] -= mean;
}

function applyOneShotEdges(samples, sampleRate, fadeInSec, fadeOutSec) {
  const totalSamples = samples.length;
  const fadeInSamples = Math.max(1, Math.round(fadeInSec * sampleRate));
  for (let i = 0; i < fadeInSamples; i++) {
    const u = i / fadeInSamples;
    samples[i] *= 0.5 * (1 - Math.cos(Math.PI * u));
  }
  const fadeOutSamples = Math.max(2, Math.round(fadeOutSec * sampleRate));
  const fadeStart = totalSamples - fadeOutSamples;
  for (let i = 0; i < fadeOutSamples; i++) {
    const u = i / (fadeOutSamples - 1);
    samples[fadeStart + i] *= 0.5 * (1 + Math.cos(Math.PI * u));
  }
  samples[totalSamples - 1] = 0;
}

function preScalePeak(samples, targetLinear = 0.72) {
  let peak = 0;
  for (let i = 0; i < samples.length; i++) {
    const abs = Math.abs(samples[i]);
    if (abs > peak) peak = abs;
  }
  const scale = peak > 0 ? targetLinear / peak : 1;
  for (let i = 0; i < samples.length; i++) samples[i] *= scale;
}

/**
 * 1. gacha-spin-1.wav (~0.60s, 22050 Hz, standard -18 LUFS, seamless loop)
 * Single-slot mechanical drum/gear spin with 8 crisp brass/steel detent ticks.
 */
function synthGachaSpin1(sampleRate, durationSec) {
  const totalSamples = Math.round(sampleRate * durationSec);
  const actualDur = totalSamples / sampleRate;
  const rng = createPrng(0x47350001);

  const bearingNoise = periodicBandPassNoise(totalSamples, sampleRate, 160, 580, rng);
  const pawlScrape = periodicBandPassNoise(totalSamples, sampleRate, 1500, 4800, rng);
  const raw = new Float64Array(totalSamples);

  const tickCount = 8; // exact integer subdivisions -> 13.33 ticks/sec
  const tickPeriod = actualDur / tickCount;

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const drumMod = 1.0 + 0.14 * Math.sin((2 * Math.PI * tickCount * t) / actualDur);
    const housingBed =
      0.16 * drumMod * bearingNoise[i] +
      0.032 * Math.sin((2 * Math.PI * 16 * t) / actualDur + 0.4) * bearingNoise[i];

    // Circularly wrapped detent ticks
    let tickSum = 0;
    for (let k = 0; k < tickCount; k++) {
      const eventT = (k + 0.15) * tickPeriod;
      let dt = t - eventT;
      if (dt < 0) dt += actualDur;
      if (dt > 0.095) continue;

      const toothVar = 1.0 + (k % 2 === 0 ? 0.08 : -0.07);
      const attack = 1 - Math.exp(-dt / 0.00018);

      // Crisp striker click (pawl catching reel pin)
      const clickEnv = attack * Math.exp(-dt / 0.0014);
      const clickNoise = 0.44 * clickEnv * pawlScrape[i];
      const clickTone =
        0.24 *
        clickEnv *
        (Math.sin(2 * Math.PI * 2420 * toothVar * dt + 0.2) +
          0.65 * Math.sin(2 * Math.PI * 3710 * toothVar * dt + 0.8));

      // Mechanical reel tooth knock + drum housing body
      const knockEnv = attack * Math.exp(-dt / 0.0085);
      const knockBody =
        0.34 *
        knockEnv *
        (Math.sin(2 * Math.PI * 525 * toothVar * dt + 0.15) +
          0.52 * Math.sin(2 * Math.PI * 910 * toothVar * dt + 0.6) +
          0.26 * Math.sin(2 * Math.PI * 1410 * dt));

      const thudEnv = (1 - Math.exp(-dt / 0.0005)) * Math.exp(-dt / 0.015);
      const thud = 0.24 * thudEnv * Math.sin(2 * Math.PI * 195 * dt + 0.3);

      tickSum += clickNoise + clickTone + knockBody + thud;
    }

    // Gentle tanh keeps tick-to-bed crest factor tight so limiter isn't needed on loop
    raw[i] = Math.tanh(1.15 * (housingBed + tickSum));
  }

  const filtered = periodicBandLimit(raw, sampleRate, 85, 8600);
  removeDc(filtered);
  preScalePeak(filtered, 0.72);
  return filtered;
}

/**
 * 2. gacha-spin-10.wav (~0.80s, 22050 Hz, heavy -14 LUFS, seamless loop)
 * Heavier multi-gear industrial tumbler drive: 4 heavy drum strokes + 12 brass gear
 * mesh engagements + 20 rapid outer escapement pawls (deeper weight & faster cadence).
 */
function synthGachaSpin10(sampleRate, durationSec) {
  const totalSamples = Math.round(sampleRate * durationSec);
  const actualDur = totalSamples / sampleRate;
  const rng = createPrng(0x47350002);

  const ironRumble = periodicBandPassNoise(totalSamples, sampleRate, 68, 280, rng);
  const gearWhirr = periodicBandPassNoise(totalSamples, sampleRate, 520, 2100, rng);
  const ratchetSpark = periodicBandPassNoise(totalSamples, sampleRate, 1800, 5600, rng);
  const raw = new Float64Array(totalSamples);

  const drumCount = 4; // 5 Hz heavy tumbler cylinder strokes
  const gearCount = 12; // 15 Hz inner brass gear mesh
  const pawlCount = 20; // 25 Hz rapid outer escapement cadence

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const heavyMod = 1.0 + 0.22 * Math.sin((2 * Math.PI * drumCount * t) / actualDur);
    const meshMod = 1.0 + 0.16 * Math.sin((2 * Math.PI * gearCount * t) / actualDur + 0.7);
    const continuousBed = 0.36 * heavyMod * ironRumble[i] + 0.24 * meshMod * gearWhirr[i];

    // Layer A: 4 heavy tumbler barrel thumps
    let drumSum = 0;
    for (let k = 0; k < drumCount; k++) {
      const eventT = (k / drumCount) * actualDur;
      let dt = t - eventT;
      if (dt < 0) dt += actualDur;
      if (dt > 0.18) continue;

      const att = 1 - Math.exp(-dt / 0.0008);
      const env = att * Math.exp(-dt / 0.045);
      const pitchSweep = 2 * Math.PI * (76 * dt + (148 - 76) * 0.012 * (1 - Math.exp(-dt / 0.012)));
      drumSum +=
        0.44 * env * Math.tanh(1.45 * (Math.sin(pitchSweep) + 0.35 * Math.sin(2 * pitchSweep))) +
        0.22 * att * Math.exp(-dt / 0.025) * Math.sin(2 * Math.PI * 188 * dt + 0.3);
    }

    // Layer B: 12 mid-weight interlocking helical gear engagements
    let gearSum = 0;
    for (let k = 0; k < gearCount; k++) {
      const eventT = ((k + 0.35) / gearCount) * actualDur;
      let dt = t - eventT;
      if (dt < 0) dt += actualDur;
      if (dt > 0.08) continue;

      const att = 1 - Math.exp(-dt / 0.00025);
      const env = att * Math.exp(-dt / 0.012);
      gearSum +=
        0.26 *
        env *
        (Math.sin(2 * Math.PI * 335 * dt + 0.2) +
          0.55 * Math.sin(2 * Math.PI * 615 * dt + 0.9) +
          0.35 * gearWhirr[i]);
    }

    // Layer C: 20 crisp outer steel ratchet pawls (fast energetic cadence)
    let pawlSum = 0;
    for (let k = 0; k < pawlCount; k++) {
      const eventT = ((k + 0.5) / pawlCount) * actualDur;
      let dt = t - eventT;
      if (dt < 0) dt += actualDur;
      if (dt > 0.055) continue;

      const alt = k % 2 === 0 ? 1.0 : 0.88;
      const att = 1 - Math.exp(-dt / 0.00012);
      const env = att * Math.exp(-dt / 0.0028);
      pawlSum +=
        alt *
        (0.30 * env * ratchetSpark[i] +
          0.18 *
            env *
            (Math.sin(2 * Math.PI * 1680 * dt + 0.4) +
              0.55 * Math.sin(2 * Math.PI * 2890 * dt + 1.1)));
    }

    raw[i] = Math.tanh(1.35 * (continuousBed + drumSum + gearSum + pawlSum));
  }

  const filtered = periodicBandLimit(raw, sampleRate, 55, 8800);
  removeDc(filtered);
  preScalePeak(filtered, 0.72);
  return filtered;
}

/**
 * 3. gacha-reveal.wav (~0.18s, 44100 Hz, standard -18 LUFS)
 * Crisp mechanical shutter/card flip clack + tiny metal latch glint when a prize appears.
 */
function synthGachaReveal(sampleRate, durationSec) {
  const totalSamples = Math.round(sampleRate * durationSec);
  const rng = createPrng(0x47350003);

  const snapNoise = bandPassNoise(totalSamples, sampleRate, 1500, 6400, rng);
  const latchBrush = bandPassNoise(totalSamples, sampleRate, 3200, 9200, rng);
  const raw = new Float64Array(totalSamples);

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;

    // 1. Shutter / card flip clack at t = 0
    const clackAtt = 1 - Math.exp(-t / 0.00012);
    const phiClack = 2 * Math.PI * (175 * t + (420 - 175) * 0.0045 * (1 - Math.exp(-t / 0.0045)));
    const clackBody =
      0.72 * clackAtt * Math.exp(-t / 0.0085) * Math.tanh(1.25 * Math.sin(phiClack));
    const shutterCard =
      0.32 *
      clackAtt *
      Math.exp(-t / 0.006) *
      (Math.sin(2 * Math.PI * 940 * t + 0.3) + 0.52 * Math.sin(2 * Math.PI * 1560 * t + 0.9));
    const clackSnap = 0.58 * clackAtt * Math.exp(-t / 0.0018) * snapNoise[i];

    // 2. Tiny metal latch glint at t = 0.017s (inharmonic steel pin modes, no synth bell)
    let latchGlint = 0;
    const tGlint = t - 0.017;
    if (tGlint >= 0) {
      const gAtt = 1 - Math.exp(-tGlint / 0.0002);
      const pinModes =
        0.22 * Math.exp(-tGlint / 0.036) * Math.sin(2 * Math.PI * 2940 * tGlint + 0.2) +
        0.16 * Math.exp(-tGlint / 0.026) * Math.sin(2 * Math.PI * 4610 * tGlint + 0.85) +
        0.09 * Math.exp(-tGlint / 0.016) * Math.sin(2 * Math.PI * 6820 * tGlint + 0.4);
      const brush = 0.20 * Math.exp(-tGlint / 0.0035) * latchBrush[i];
      latchGlint = gAtt * (pinModes + brush);
    }

    raw[i] = clackBody + shutterCard + clackSnap + latchGlint;
  }

  const hp = applyBiquad(raw, highPassCoeffs(110, sampleRate));
  const filtered = applyBiquad(hp, lowPassCoeffs(11000, sampleRate));
  removeDc(filtered);
  applyOneShotEdges(filtered, sampleRate, 0.0004, 0.018);
  preScalePeak(filtered, 0.72);
  return filtered;
}

/**
 * 4. result-success.wav (~0.65s, 22050 Hz, heavy -14 LUFS)
 * Heavy recovery capsule airlock latches slamming firmly shut on beat 1 +
 * sequential deadbolts seating + pressurized lock seal hiss & settle.
 */
function synthResultSuccess(sampleRate, durationSec) {
  const totalSamples = Math.round(sampleRate * durationSec);
  const rng = createPrng(0x47350004);

  const impactCrack = bandPassNoise(totalSamples, sampleRate, 550, 3400, rng);
  const boltSlide = bandPassNoise(totalSamples, sampleRate, 1100, 4200, rng);
  const sealHiss = bandPassNoise(totalSamples, sampleRate, 1400, 5600, rng);
  const raw = new Float64Array(totalSamples);

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;

    // Beat 1 (t = 0): Heavy airlock hatch slam
    const slamAtt = 1 - Math.exp(-t / 0.0004);
    const phiSlam = 2 * Math.PI * (58 * t + (162 - 58) * 0.014 * (1 - Math.exp(-t / 0.014)));
    const slamSub =
      0.66 *
      slamAtt *
      Math.exp(-t / 0.095) *
      Math.tanh(1.75 * (Math.sin(phiSlam) + 0.32 * Math.sin(2 * phiSlam)));

    const hullModes =
      slamAtt *
      (0.32 * Math.exp(-t / 0.115) * Math.sin(2 * Math.PI * 118 * t + 0.15) +
        0.24 * Math.exp(-t / 0.082) * Math.sin(2 * Math.PI * 214 * t + 0.7) +
        0.18 * Math.exp(-t / 0.052) * Math.sin(2 * Math.PI * 342 * t + 0.3) +
        0.12 * Math.exp(-t / 0.030) * Math.sin(2 * Math.PI * 520 * t + 1.1));
    const gasketCrack = 0.44 * (1 - Math.exp(-t / 0.00015)) * Math.exp(-t / 0.009) * impactCrack[i];

    // Event 2a (t = 0.115s): Secondary steel latch bolt 1 slides and seats
    let bolt1 = 0;
    const tb1 = t - 0.115;
    if (tb1 >= 0) {
      const bAtt = 1 - Math.exp(-tb1 / 0.0002);
      bolt1 =
        bAtt *
        (0.34 * Math.exp(-tb1 / 0.007) * boltSlide[i] +
          0.44 * Math.exp(-tb1 / 0.022) * Math.tanh(1.3 * Math.sin(2 * Math.PI * 415 * tb1 + 0.3)) +
          0.26 * Math.exp(-tb1 / 0.018) * Math.sin(2 * Math.PI * 765 * tb1 + 0.9) +
          0.16 * Math.exp(-tb1 / 0.024) * Math.sin(2 * Math.PI * 1290 * tb1));
    }

    // Event 2b (t = 0.195s): Primary heavy deadbolt locks solidly home
    let bolt2 = 0;
    const tb2 = t - 0.195;
    if (tb2 >= 0) {
      const bAtt = 1 - Math.exp(-tb2 / 0.00025);
      bolt2 =
        bAtt *
        (0.38 * Math.exp(-tb2 / 0.008) * boltSlide[i] +
          0.56 * Math.exp(-tb2 / 0.036) * Math.tanh(1.45 * Math.sin(2 * Math.PI * 285 * tb2 + 0.1)) +
          0.32 * Math.exp(-tb2 / 0.028) * Math.sin(2 * Math.PI * 635 * tb2 + 0.6) +
          0.18 * Math.exp(-tb2 / 0.055) * Math.sin(2 * Math.PI * 1080 * tb2 + 0.2) +
          0.11 * Math.exp(-tb2 / 0.068) * Math.sin(2 * Math.PI * 2140 * tb2));
    }

    // Event 3 (t = 0.220s -> 0.610s): Pressurized airlock seal equalization hiss + settle
    let seal = 0;
    const ts = t - 0.22;
    if (ts >= 0) {
      const hissEnv = (1 - Math.exp(-ts / 0.020)) * Math.exp(-ts / 0.145);
      const chamberSettle =
        0.24 * (1 - Math.exp(-ts / 0.012)) * Math.exp(-ts / 0.15) * Math.sin(2 * Math.PI * 86 * ts);
      seal = 0.44 * hissEnv * sealHiss[i] + chamberSettle;
    }

    raw[i] = Math.tanh(1.28 * (slamSub + hullModes + gasketCrack + bolt1 + bolt2 + seal));
  }

  const hp = applyBiquad(raw, highPassCoeffs(48, sampleRate));
  const filtered = applyBiquad(hp, lowPassCoeffs(8800, sampleRate));
  removeDc(filtered);
  applyOneShotEdges(filtered, sampleRate, 0.0005, 0.045);
  preScalePeak(filtered, 0.72);
  return filtered;
}

/**
 * 5. result-rescue.wav (~0.80s, 22050 Hz, heavy -14 LUFS)
 * Emergency winch cable snapping taut on beat 1 + harsh mechanical klaxon-ratchet
 * warning pulses (3 cam-driven reed/diaphragm bursts, NO electronic siren tune).
 */
function synthResultRescue(sampleRate, durationSec) {
  const totalSamples = Math.round(sampleRate * durationSec);
  const rng = createPrng(0x47350005);

  const cableZing = bandPassNoise(totalSamples, sampleRate, 1800, 6200, rng);
  const ratchetGrind = bandPassNoise(totalSamples, sampleRate, 1400, 4800, rng);
  const hornFriction = bandPassNoise(totalSamples, sampleRate, 580, 2300, rng);
  const raw = new Float64Array(totalSamples);

  // Three urgent mechanical klaxon-ratchet bursts
  const bursts = [
    { start: 0.06, dur: 0.17, rate: 118 },
    { start: 0.285, dur: 0.17, rate: 122 },
    { start: 0.51, dur: 0.22, rate: 115 },
  ];

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;

    // Beat 1 (t = 0): Emergency winch cable snapping taut & iron brake clamp
    const snapAtt = 1 - Math.exp(-t / 0.00025);
    const phiBrake = 2 * Math.PI * (68 * t + (210 - 68) * 0.011 * (1 - Math.exp(-t / 0.011)));
    const brakeJolt =
      0.55 * snapAtt * Math.exp(-t / 0.048) * Math.tanh(1.65 * Math.sin(phiBrake));

    // Stiff steel wire tension twang (slight upward pitch pull as slack snaps tight)
    const tensionPull = 1.0 - 0.06 * Math.exp(-t / 0.016);
    const cableTwang =
      snapAtt *
      (0.30 * Math.exp(-t / 0.14) * Math.sin(2 * Math.PI * 285 * tensionPull * t + 0.1) +
        0.24 * Math.exp(-t / 0.10) * Math.sin(2 * Math.PI * 592 * tensionPull * t + 0.5) +
        0.16 * Math.exp(-t / 0.068) * Math.sin(2 * Math.PI * 940 * t + 0.9) +
        0.10 * Math.exp(-t / 0.042) * Math.sin(2 * Math.PI * 1410 * t + 0.2));
    const cableSnapNoise = 0.42 * snapAtt * Math.exp(-t / 0.009) * cableZing[i];

    // Harsh mechanical diaphragm klaxon + toothed ratchet wheel bursts
    let klaxonSum = 0;
    for (const b of bursts) {
      const tb = t - b.start;
      if (tb < 0 || tb > b.dur + 0.04) continue;

      const gateAtt = 1 - Math.exp(-tb / 0.004);
      const gateRel = tb <= b.dur ? 1 : Math.exp(-(tb - b.dur) / 0.012);
      const gate = gateAtt * gateRel;

      // Motor cam dragging slightly at onset of each burst -> authentic mechanical spin-up
      const camHz = b.rate * (1 - 0.08 * Math.exp(-tb / 0.025));
      const camPhase = (camHz * tb) % 1;
      // Sharp cam tooth plucking steel diaphragm + resonant metal horn bell
      const reedPulse = Math.exp(-camPhase / 0.28) - 0.38 * Math.exp(-camPhase / 0.62);
      const hornMetal =
        0.54 * Math.sin(2 * Math.PI * 785 * tb + 0.3 * reedPulse) +
        0.40 * Math.sin(2 * Math.PI * 1245 * tb + 0.5 * reedPulse) +
        0.26 * Math.sin(2 * Math.PI * 1960 * tb);

      // Discrete ratchet tooth click every 3 cam ticks (~38 Hz coarse gear chatter)
      const ratchetPhase = ((b.rate / 3) * tb) % 1;
      const ratchetTooth = Math.exp(-ratchetPhase / 0.16) * ratchetGrind[i];

      const rawKlaxon =
        0.72 * Math.tanh(2.2 * reedPulse) +
        0.48 * hornMetal +
        0.44 * hornFriction[i] +
        0.40 * ratchetTooth;

      klaxonSum += gate * 0.66 * Math.tanh(0.85 * rawKlaxon);
    }

    raw[i] = Math.tanh(1.15 * (brakeJolt + cableTwang + cableSnapNoise + klaxonSum));
  }

  const hp = applyBiquad(raw, highPassCoeffs(60, sampleRate));
  const filtered = applyBiquad(hp, lowPassCoeffs(8600, sampleRate));
  removeDc(filtered);
  applyOneShotEdges(filtered, sampleRate, 0.0004, 0.032);
  preScalePeak(filtered, 0.72);
  return filtered;
}

/**
 * 6. result-merit-tick.wav (~0.045s, 44100 Hz, light -24 LUFS)
 * Tiny dry mechanical odometer click for merit bar roll-up.
 */
function synthResultMeritTick(sampleRate, durationSec) {
  const totalSamples = Math.round(sampleRate * durationSec);
  const rng = createPrng(0x47350006);

  const clickNoise = bandPassNoise(totalSamples, sampleRate, 1800, 6800, rng);
  const raw = new Float64Array(totalSamples);

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const att = 1 - Math.exp(-t / 0.00009);

    // Tiny micro-knock of digit wheel advancing one notch
    const phi = 2 * Math.PI * (390 * t + (710 - 390) * 0.0022 * (1 - Math.exp(-t / 0.0022)));
    const drumClick = 0.55 * att * Math.exp(-t / 0.0038) * Math.sin(phi);
    const housingRes =
      0.30 * att * Math.exp(-t / 0.0048) * Math.sin(2 * Math.PI * 1140 * t + 0.25) +
      0.16 * att * Math.exp(-t / 0.0032) * Math.sin(2 * Math.PI * 1790 * t + 0.7);
    const toothSnap =
      0.56 * att * Math.exp(-t / 0.00095) * clickNoise[i] +
      0.22 * att * Math.exp(-t / 0.00065) * Math.sin(2 * Math.PI * 2950 * t + 0.4);

    raw[i] = drumClick + housingRes + toothSnap;
  }

  const hp = applyBiquad(raw, highPassCoeffs(220, sampleRate));
  const filtered = applyBiquad(hp, lowPassCoeffs(8500, sampleRate));
  removeDc(filtered);
  applyOneShotEdges(filtered, sampleRate, 0.00025, 0.008);
  preScalePeak(filtered, 0.72);
  return filtered;
}

/**
 * 7. result-level-up.wav (~0.40s, 22050 Hz, heavy -14 LUFS)
 * Solid industrial rank stamp slamming down + crisp metallic lock chime on rank-up burst.
 */
function synthResultLevelUp(sampleRate, durationSec) {
  const totalSamples = Math.round(sampleRate * durationSec);
  const rng = createPrng(0x47350007);

  const stampCrack = bandPassNoise(totalSamples, sampleRate, 950, 4800, rng);
  const hammerNoise = bandPassNoise(totalSamples, sampleRate, 2200, 6400, rng);
  const raw = new Float64Array(totalSamples);

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;

    // 1. Solid industrial rank stamp at t = 0
    const stampAtt = 1 - Math.exp(-t / 0.00028);
    const phiStamp = 2 * Math.PI * (76 * t + (235 - 76) * 0.009 * (1 - Math.exp(-t / 0.009)));
    const stampBody =
      0.80 *
      stampAtt *
      Math.exp(-t / 0.026) *
      Math.tanh(1.38 * (Math.sin(phiStamp) + 0.24 * Math.sin(2 * phiStamp)));
    const platenModes =
      stampAtt *
      (0.28 * Math.exp(-t / 0.042) * Math.sin(2 * Math.PI * 148 * t + 0.2) +
        0.22 * Math.exp(-t / 0.028) * Math.sin(2 * Math.PI * 295 * t + 0.7) +
        0.14 * Math.exp(-t / 0.018) * Math.sin(2 * Math.PI * 475 * t + 0.4));
    const stampSnap = 0.54 * stampAtt * Math.exp(-t / 0.0032) * stampCrack[i];

    // 2. Crisp twin metallic lock chime bars triggered by the rank stamp (bar ratios 1 : 2.76 : 5.39)
    let chime = 0;
    const t1 = t - 0.028;
    if (t1 >= 0) {
      const a1 = 1 - Math.exp(-t1 / 0.00018);
      chime +=
        a1 *
        (0.32 * Math.exp(-t1 / 0.12) * Math.sin(2 * Math.PI * 980 * t1 + 0.15) +
          0.16 * Math.exp(-t1 / 0.065) * Math.sin(2 * Math.PI * 2705 * t1 + 0.6) +
          0.07 * Math.exp(-t1 / 0.032) * Math.sin(2 * Math.PI * 5280 * t1 + 0.2) +
          0.22 * Math.exp(-t1 / 0.0018) * hammerNoise[i]);
    }

    const t2 = t - 0.082;
    if (t2 >= 0) {
      const a2 = 1 - Math.exp(-t2 / 0.00018);
      chime +=
        a2 *
        (0.36 * Math.exp(-t2 / 0.145) * Math.sin(2 * Math.PI * 1310 * t2 + 0.25) +
          0.18 * Math.exp(-t2 / 0.078) * Math.sin(2 * Math.PI * 3615 * t2 + 0.9) +
          0.08 * Math.exp(-t2 / 0.036) * Math.sin(2 * Math.PI * 7060 * t2 + 0.4) +
          0.24 * Math.exp(-t2 / 0.0018) * hammerNoise[i]);
    }

    raw[i] = Math.tanh(1.22 * (stampBody + platenModes + stampSnap + chime));
  }

  const hp = applyBiquad(raw, highPassCoeffs(64, sampleRate));
  const filtered = applyBiquad(hp, lowPassCoeffs(9200, sampleRate));
  removeDc(filtered);
  applyOneShotEdges(filtered, sampleRate, 0.00035, 0.030);
  preScalePeak(filtered, 0.72);
  return filtered;
}

const SPECS = [
  {
    id: 'gacha-spin-1',
    sampleRate: 22050,
    durationSec: 0.60,
    tier: 'standard',
    isLoop: true,
    synth: synthGachaSpin1,
  },
  {
    id: 'gacha-spin-10',
    sampleRate: 22050,
    durationSec: 0.80,
    tier: 'heavy',
    isLoop: true,
    synth: synthGachaSpin10,
  },
  {
    id: 'gacha-reveal',
    sampleRate: 44100,
    durationSec: 0.18,
    tier: 'standard',
    isLoop: false,
    synth: synthGachaReveal,
  },
  {
    id: 'result-success',
    sampleRate: 22050,
    durationSec: 0.65,
    tier: 'heavy',
    isLoop: false,
    synth: synthResultSuccess,
  },
  {
    id: 'result-rescue',
    sampleRate: 22050,
    durationSec: 0.80,
    tier: 'heavy',
    isLoop: false,
    synth: synthResultRescue,
  },
  {
    id: 'result-merit-tick',
    sampleRate: 44100,
    durationSec: 0.045,
    tier: 'light',
    isLoop: false,
    synth: synthResultMeritTick,
  },
  {
    id: 'result-level-up',
    sampleRate: 22050,
    durationSec: 0.40,
    tier: 'heavy',
    isLoop: false,
    synth: synthResultLevelUp,
  },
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

  const firstSample = bytes.readInt16LE(dataAt);
  const lastSample = bytes.readInt16LE(dataAt + data - 2);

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
  };
}

function processClip(spec) {
  const outWav = resolve(AUDIO_DIR, `${spec.id}.wav`);
  const tmpRaw = resolve(AUDIO_DIR, `.tmp-${spec.id}-raw.wav`);
  const targetLufs = TIERS[spec.tier];

  const samples = spec.synth(spec.sampleRate, spec.durationSec);
  writeMonoPcm16Wav(tmpRaw, samples, spec.sampleRate);

  try {
    const directBefore = runFfmpegEbur128(tmpRaw);
    // Ensure >= 1.2s of looped audio so EBU R128 never hits the -70 LUFS short-clip gating floor
    const loopCopies = Math.max(7, Math.ceil(1.2 / spec.durationSec) - 1);
    const activeBefore =
      directBefore.lufs <= -69.0 || spec.isLoop || spec.durationSec < 1.0
        ? runFfmpegEbur128(tmpRaw, `aloop=loop=${loopCopies}:size=${samples.length}`)
        : directBefore;

    const gainDb = targetLufs - activeBefore.lufs;
    const predictedPeak = directBefore.truePeak + gainDb;

    const filters = [];
    let limited = false;
    if (spec.isLoop && predictedPeak > PEAK_CEILING_DBTP) {
      // Tile 3x before limiting and trim middle cycle so loop boundary remains seamless
      filters.push(
        `aloop=loop=2:size=${samples.length}`,
        `volume=${gainDb.toFixed(2)}dB`,
        `alimiter=limit=${LIMITER_CEILING_LINEAR}:attack=0.1:release=50:level=disabled`,
        `atrim=start_sample=${samples.length}:end_sample=${samples.length * 2}`,
        'asetpts=PTS-STARTPTS',
      );
      limited = true;
    } else {
      filters.push(`volume=${gainDb.toFixed(2)}dB`);
      if (predictedPeak > PEAK_CEILING_DBTP) {
        filters.push(`alimiter=limit=${LIMITER_CEILING_LINEAR}:attack=0.1:release=50:level=disabled`);
        limited = true;
      }
    }

    const res = spawnSync(
      'ffmpeg',
      ['-y', '-nostats', '-i', tmpRaw, '-ac', '1', '-ar', String(spec.sampleRate), '-af', filters.join(','), '-c:a', 'pcm_s16le', outWav],
      { encoding: 'utf8' },
    );
    if (res.error) throw res.error;
    if (res.status !== 0) {
      throw new Error(`ffmpeg normalize failed for ${spec.id}:\n${res.stderr}`);
    }

    const directAfter = runFfmpegEbur128(outWav);
    const activeAfter = runFfmpegEbur128(outWav, `aloop=loop=${loopCopies}:size=${samples.length}`);
    const wavInfo = inspectWavMetrics(outWav);

    const passed =
      wavInfo.format === 1 &&
      wavInfo.channels === 1 &&
      wavInfo.bits === 16 &&
      wavInfo.sampleRate === spec.sampleRate &&
      directAfter.truePeak <= PEAK_CEILING_DBTP &&
      wavInfo.samplePeakDbfs <= SAMPLE_PEAK_CEILING_DBFS;

    return {
      id: spec.id,
      tier: spec.tier,
      isLoop: spec.isLoop,
      seconds: Number(wavInfo.seconds.toFixed(4)),
      sizeBytes: wavInfo.sizeBytes,
      sampleRate: wavInfo.sampleRate,
      samplePeakDbfs: Number(wavInfo.samplePeakDbfs.toFixed(2)),
      truePeakDbtp: Number(directAfter.truePeak.toFixed(2)),
      activeLufs: Number(activeAfter.lufs.toFixed(2)),
      directLufs: Number(directAfter.lufs.toFixed(2)),
      gainDb: Number(gainDb.toFixed(2)),
      limited,
      dcOffset: Number(wavInfo.dcOffset.toFixed(6)),
      firstSample: wavInfo.firstSample,
      lastSample: wavInfo.lastSample,
      boundaryJump: Math.abs(wavInfo.firstSample - wavInfo.lastSample),
      passed,
    };
  } finally {
    if (existsSync(tmpRaw)) {
      unlinkSync(tmpRaw);
    }
  }
}

function main() {
  const results = [];
  let allPassed = true;
  for (const spec of SPECS) {
    const metrics = processClip(spec);
    results.push(metrics);
    if (!metrics.passed) {
      allPassed = false;
    }
  }
  console.log(JSON.stringify(results, null, 2));
  if (!allPassed) {
    process.exitCode = 1;
  }
}

main();
