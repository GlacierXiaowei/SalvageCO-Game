import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const AUDIO_DIR = resolve(ROOT, 'assets/audio');

const TIERS = {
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

function bandPassCoeffs(freq, sampleRate, q = 1.0) {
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
  const buf = new Float64Array(length);
  for (let i = 0; i < length; i++) {
    buf[i] = rng() + rng() - 1;
  }
  return buf;
}

function bandPassNoise(length, sampleRate, lowHz, highHz, rng, q = Math.SQRT1_2) {
  const raw = whiteNoise(length, rng);
  const hp = applyBiquad(raw, highPassCoeffs(lowHz, sampleRate, q));
  return applyBiquad(hp, lowPassCoeffs(highHz, sampleRate, q));
}

/** Zero-delay feedback state-variable filter for glitch-free swept resonances. */
function applySweptSvf(samples, sampleRate, freqFn, q = 1.6, mode = 'bp') {
  const out = new Float64Array(samples.length);
  const k = 1 / q;
  let ic1eq = 0;
  let ic2eq = 0;
  for (let i = 0; i < samples.length; i++) {
    const fc = Math.max(25, Math.min(sampleRate * 0.44, freqFn(i / sampleRate)));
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
    out[i] = mode === 'lp' ? v2 : mode === 'hp' ? v0 - k * v1 - v2 : v1;
  }
  return out;
}

/** Add an underwater rising-pitch bubble/cavitation micro-pop directly into target buffer. */
function addBubblePop(target, sampleRate, startSec, fStart, fRatio, durSec, amp, phase = 0) {
  const startIdx = Math.max(0, Math.round(startSec * sampleRate));
  const len = Math.max(8, Math.round(durSec * sampleRate));
  const endIdx = Math.min(target.length, startIdx + len);
  const tau = durSec * 0.34;
  for (let idx = startIdx; idx < endIdx; idx++) {
    const dt = (idx - startIdx) / sampleRate;
    const u = dt / durSec;
    const freq = fStart * Math.pow(fRatio, u);
    const attack = 1 - Math.exp(-dt / 0.0005);
    const env = attack * Math.exp(-dt / tau) * (1 - u * u);
    target[idx] += amp * env * Math.sin(2 * Math.PI * freq * dt + phase);
  }
}

/** Add short underwater early-reflection taps (low-passed, tight 5-18 ms spacing, no long reverb). */
function addShortWaterReflections(samples, sampleRate, taps) {
  const out = new Float64Array(samples);
  const wet = new Float64Array(samples.length);
  for (const { delayMs, gain } of taps) {
    const d = Math.round((delayMs / 1000) * sampleRate);
    for (let i = d; i < samples.length; i++) {
      wet[i] += samples[i - d] * gain;
    }
  }
  const damped = applyBiquad(wet, lowPassCoeffs(1650, sampleRate));
  for (let i = 0; i < out.length; i++) {
    out[i] += damped[i];
  }
  return out;
}

function finalizeBuffer(raw, sampleRate, hpHz, lpHz, fadeInSec, fadeOutSec, prePeak = 0.72) {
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
    const u = i / (filtered.length - fadeStart - 1);
    filtered[fadeStart + i] *= 0.5 * (1 + Math.cos(Math.PI * u));
  }
  filtered[filtered.length - 1] = 0;

  let peak = 0;
  for (let i = 0; i < filtered.length; i++) {
    const abs = Math.abs(filtered[i]);
    if (abs > peak) peak = abs;
  }
  const scale = peak > 0 ? prePeak / peak : 1;
  for (let i = 0; i < filtered.length; i++) filtered[i] *= scale;
  return filtered;
}

/** 1. mon-drowned-scratch (~0.35s, 22050 Hz, -18 LUFS): waterlogged claw swipe + barnacle/flesh rasp. */
function synthDrownedScratch(sampleRate, durationSec) {
  const total = Math.round(sampleRate * durationSec);
  const rng = createPrng(0x4d445231);

  const sweepNoise = whiteNoise(total, rng);
  const waterWhoosh = applySweptSvf(
    sweepNoise,
    sampleRate,
    t => 140 + 310 * Math.sin(Math.PI * Math.min(1, t / 0.24)),
    1.35,
    'bp',
  );
  const raspNoise = bandPassNoise(total, sampleRate, 750, 2600, rng, 0.9);
  const fleshNoise = bandPassNoise(total, sampleRate, 260, 820, rng, 0.8);

  const raw = new Float64Array(total);
  const clawTimes = [0.048, 0.092, 0.136, 0.184, 0.228];

  for (let i = 0; i < total; i++) {
    const t = i / sampleRate;

    // Sluggish waterlogged arm displacement
    const swipeEnv = (1 - Math.exp(-t / 0.025)) * Math.exp(-Math.max(0, t - 0.08) / 0.095);
    const armWeight = 0.55 * swipeEnv * waterWhoosh[i];

    // Heavy wet thud when swipe catches
    const dtHit = t - 0.072;
    let thud = 0;
    if (dtHit >= 0) {
      const f = 56 + 68 * Math.exp(-dtHit / 0.014);
      thud = 0.34 * (1 - Math.exp(-dtHit / 0.002)) * Math.exp(-dtHit / 0.045) * Math.sin(2 * Math.PI * f * dtHit);
    }

    // Dragging barnacle/calcified claw serrated rasp bursts
    let barnacleRasp = 0;
    for (let k = 0; k < clawTimes.length; k++) {
      const dt = t - clawTimes[k];
      if (dt >= 0 && dt < 0.065) {
        const toothEnv = (1 - Math.exp(-dt / 0.0015)) * Math.exp(-dt / 0.016);
        const gritMod = 0.65 + 0.35 * Math.sin(2 * Math.PI * (145 + k * 28) * dt);
        const modal = 0.26 * Math.sin(2 * Math.PI * (860 + k * 140) * dt) * Math.exp(-dt / 0.011)
          + 0.18 * Math.sin(2 * Math.PI * (1520 + k * 190) * dt) * Math.exp(-dt / 0.008);
        barnacleRasp += toothEnv * (0.95 * gritMod * raspNoise[i] + modal);
      }
    }

    // Wet flesh squelch drag
    const squelchEnv = (1 - Math.exp(-Math.max(0, t - 0.05) / 0.018)) * Math.exp(-Math.max(0, t - 0.09) / 0.085);
    const wetSquelch = t > 0.05 ? 0.42 * squelchEnv * Math.tanh(1.8 * fleshNoise[i]) : 0;

    raw[i] = armWeight + thud + Math.tanh(1.35 * barnacleRasp) * 0.68 + wetSquelch;
  }

  // Heavy sluggish bubbles trailing off the waterlogged swipe
  const bubbles = [
    [0.145, 210, 1.45, 0.022, 0.14],
    [0.185, 290, 1.50, 0.018, 0.12],
    [0.230, 240, 1.40, 0.020, 0.11],
    [0.275, 360, 1.45, 0.015, 0.09],
    [0.305, 430, 1.38, 0.013, 0.06],
  ];
  for (const [ts, f0, ratio, dur, amp] of bubbles) {
    addBubblePop(raw, sampleRate, ts, f0, ratio, dur, amp, rng() * Math.PI * 2);
  }

  const spacious = addShortWaterReflections(raw, sampleRate, [
    { delayMs: 8.5, gain: 0.18 },
    { delayMs: 16.0, gain: 0.10 },
  ]);
  return finalizeBuffer(spacious, sampleRate, 50, 2800, 0.004, 0.024, 0.72);
}

/** 2. mon-eel-charge (~0.48s, 22050 Hz, -18 LUFS): bio-electric arc buildup + water-ion sizzle (NO synth sweep). */
function synthEelCharge(sampleRate, durationSec) {
  const total = Math.round(sampleRate * durationSec);
  const rng = createPrng(0x4d454332);

  const sizzleNoise = bandPassNoise(total, sampleRate, 2100, 6500, rng, 0.85);
  const midIonNoise = bandPassNoise(total, sampleRate, 700, 2100, rng, 0.9);
  const rawArcs = new Float64Array(total);

  // Accelerating stochastic micro-arc discharge train (dielectric breakdown in salt water)
  let tArc = 0.012;
  while (tArc < durationSec - 0.02) {
    const progress = tArc / durationSec;
    const rate = 24 + 125 * progress * progress; // 24 Hz -> 149 Hz crackling
    const dtStep = (-Math.log(Math.max(1e-4, 1 - rng())) / rate) * (0.55 + 0.9 * rng());
    const startIdx = Math.round(tArc * sampleRate);
    const arcSamples = Math.max(4, Math.round((0.0012 + 0.0022 * rng()) * sampleRate));
    const arcFreq = 1650 + 3200 * rng();
    const polarity = rng() < 0.5 ? -1 : 1;
    const amp = (0.18 + 0.65 * Math.pow(progress, 1.15)) * (0.5 + 0.85 * rng());

    for (let j = 0; j < arcSamples && startIdx + j < total; j++) {
      const dt = j / sampleRate;
      const env = Math.exp(-dt / 0.00055);
      // Asymmetric snap + damped high-freq resonance
      rawArcs[startIdx + j] += amp * env * (polarity * 0.45 + 0.55 * Math.sin(2 * Math.PI * arcFreq * dt));
    }
    tArc += Math.max(0.0022, dtStep);
  }

  // Band-shape arcs so they sit in realistic salty water discharge spectrum
  const shapedArcs = applyBiquad(rawArcs, highPassCoeffs(950, sampleRate));
  const raw = new Float64Array(total);

  // Jittered organic muscle flutter (NO pure 60Hz hum or clean oscillator)
  let flutterPhase = 0;
  let flutterFreq = 34;

  for (let i = 0; i < total; i++) {
    const t = i / sampleRate;
    const u = Math.min(1, t / (durationSec - 0.02));
    const buildEnv = Math.pow(u, 1.35) * (1 - Math.exp(-t / 0.02));

    if (i % 64 === 0) {
      flutterFreq = 28 + 26 * rng();
    }
    flutterPhase += (2 * Math.PI * flutterFreq) / sampleRate;
    const flutter = 0.58 + 0.42 * Math.sin(flutterPhase);

    // Water-ion electrolysis sizzle rising in density
    const sizzle = 0.52 * buildEnv * flutter * sizzleNoise[i];
    // Mid-band salty crackle bed
    const ionBed = 0.34 * Math.pow(u, 1.1) * midIonNoise[i];
    // Subtle sub-dermal electric muscle tension (irregular noise-modulated pulse, NOT a clean tone)
    const tension = 0.14 * buildEnv * Math.tanh(2.2 * Math.sin(flutterPhase * 2.7 + 0.9 * midIonNoise[i]));

    raw[i] = Math.tanh(1.4 * shapedArcs[i]) * 0.92 + sizzle + ionBed + tension;
  }

  // Tiny boiling micro-cavitation pops around the eel's ionized head
  for (let k = 0; k < 18; k++) {
    const popTime = 0.12 + (durationSec - 0.15) * Math.pow(k / 18, 0.72) + (rng() - 0.5) * 0.015;
    if (popTime > 0.05 && popTime < durationSec - 0.025) {
      addBubblePop(raw, sampleRate, popTime, 920 + 1500 * rng(), 1.32, 0.005 + 0.004 * rng(), 0.09 + 0.08 * (k / 18), rng() * 6.28);
    }
  }

  return finalizeBuffer(raw, sampleRate, 65, 6800, 0.006, 0.018, 0.72);
}

/** 3. mon-eel-discharge (~0.42s, 22050 Hz, -14 LUFS): high-voltage underwater electric arc snap + cavitation crack. */
function synthEelDischarge(sampleRate, durationSec) {
  const total = Math.round(sampleRate * durationSec);
  const rng = createPrng(0x4d454433);

  const crackNoise = bandPassNoise(total, sampleRate, 1100, 6800, rng, 0.8);
  const lowBlast = bandPassNoise(total, sampleRate, 80, 620, rng, 0.9);
  const arcSparkTrain = new Float64Array(total);

  // Violent burst of ragged secondary spark spikes across first 170 ms
  const burstWindows = [
    [0.000, 0.022, 1.0],
    [0.036, 0.072, 0.55],
    [0.085, 0.125, 0.40],
    [0.140, 0.175, 0.26],
  ];
  for (const [wStart, wEnd, wGain] of burstWindows) {
    let t = wStart;
    while (t < wEnd) {
      const idx = Math.round(t * sampleRate);
      const len = Math.max(4, Math.round((0.001 + 0.002 * rng()) * sampleRate));
      const f = 1400 + 3600 * rng();
      const sgn = rng() < 0.5 ? -1 : 1;
      const a = wGain * (0.45 + 0.55 * rng());
      for (let j = 0; j < len && idx + j < total; j++) {
        const dt = j / sampleRate;
        arcSparkTrain[idx + j] += a * Math.exp(-dt / 0.0006) * (0.5 * sgn + 0.5 * Math.sin(2 * Math.PI * f * dt));
      }
      t += 0.0016 + 0.0028 * rng();
    }
  }

  const raw = new Float64Array(total);
  let buzzPhase = 0;

  for (let i = 0; i < total; i++) {
    const t = i / sampleRate;

    // Initial hydro-shock punch (high-voltage underwater plasma expansion)
    const shockFreq = 56 + 175 * Math.exp(-t / 0.014);
    const shockPunch = 0.65 * (1 - Math.exp(-t / 0.0005)) * Math.exp(-t / 0.042) * Math.sin(2 * Math.PI * shockFreq * t);

    // Jagged erratic underwater plasma whip (noise-jittered frequency, heavily clipped)
    const buzzHz = 155 + 135 * (rng() - 0.5);
    buzzPhase += (2 * Math.PI * buzzHz) / sampleRate;
    const arcEnv = (1 - Math.exp(-t / 0.0008)) * Math.exp(-t / 0.088);
    const arcWhip = 0.72 * arcEnv * Math.tanh(3.4 * (Math.sin(buzzPhase) + 0.65 * crackNoise[i]));

    // Broadband cavitation crack + denser boiling hiss body
    const snapEnv = (1 - Math.exp(-t / 0.0003)) * Math.exp(-t / 0.025);
    const fizzEnv = (1 - Math.exp(-t / 0.0015)) * Math.exp(-t / 0.165);
    const crack = 0.55 * snapEnv * crackNoise[i] + 0.52 * fizzEnv * crackNoise[i] + 0.62 * Math.exp(-t / 0.13) * lowBlast[i];

    raw[i] = Math.tanh(1.55 * (shockPunch + arcWhip + crack + 0.62 * Math.tanh(1.4 * arcSparkTrain[i])));
  }

  // Boiling cavitation bubble column collapsing after the high-voltage discharge
  for (let k = 0; k < 24; k++) {
    const popTime = 0.022 + 0.34 * Math.pow(k / 24, 0.85) + (rng() - 0.5) * 0.012;
    if (popTime > 0.015 && popTime < durationSec - 0.025) {
      const f0 = 380 + 1750 * rng();
      const amp = (0.20 - 0.10 * (k / 24)) * (0.6 + 0.7 * rng());
      addBubblePop(raw, sampleRate, popTime, f0, 1.38 + 0.25 * rng(), 0.008 + 0.010 * rng(), amp, rng() * 6.28);
    }
  }

  const spacious = addShortWaterReflections(raw, sampleRate, [
    { delayMs: 6.5, gain: 0.22 },
    { delayMs: 13.5, gain: 0.12 },
  ]);
  return finalizeBuffer(spacious, sampleRate, 50, 7200, 0.001, 0.024, 0.72);
}

/** 4. mon-spider-scrape (~0.28s, 44100 Hz, -18 LUFS): rapid multi-claw metallic scraping on steel wall/deck. */
function synthSpiderScrape(sampleRate, durationSec) {
  const total = Math.round(sampleRate * durationSec);
  const rng = createPrng(0x4d535334);

  const scrapeNoise = bandPassNoise(total, sampleRate, 2100, 7800, rng, 0.85);
  const waterNoise = bandPassNoise(total, sampleRate, 450, 2600, rng, 0.9);
  const raw = new Float64Array(total);

  // 7 rapid claw strikes accelerating on steel bulkhead before pounce
  const clawStrikes = [
    { t: 0.005, dur: 0.032, pitchShift: 0.94, gain: 0.70 },
    { t: 0.044, dur: 0.030, pitchShift: 1.03, gain: 0.82 },
    { t: 0.081, dur: 0.028, pitchShift: 0.98, gain: 0.88 },
    { t: 0.116, dur: 0.026, pitchShift: 1.08, gain: 0.94 },
    { t: 0.149, dur: 0.025, pitchShift: 1.01, gain: 0.98 },
    { t: 0.179, dur: 0.024, pitchShift: 1.11, gain: 1.00 },
    { t: 0.207, dur: 0.026, pitchShift: 0.96, gain: 0.92 },
  ];

  const steelModes = [1460, 2290, 3580, 5050];
  const wallModes = [188, 312, 468];

  for (let i = 0; i < total; i++) {
    const t = i / sampleRate;
    let legs = 0;
    let wall = 0;

    for (let s = 0; s < clawStrikes.length; s++) {
      const strike = clawStrikes[s];
      const dt = t - strike.t;
      if (dt >= 0) {
        // Sharp initial claw-tip contact tap + stick-slip scrape
        if (dt < strike.dur + 0.015) {
          const tapEnv = (1 - Math.exp(-dt / 0.00018)) * Math.exp(-dt / 0.0018);
          const scrapeEnv = (1 - Math.exp(-dt / 0.0012)) * Math.exp(-dt / (strike.dur * 0.42));
          // Stick-slip chatter modulation (chitin claw skipping over painted steel)
          const stickSlip = 0.55 + 0.45 * Math.sin(2 * Math.PI * (340 + s * 45) * dt + 0.7 * scrapeNoise[i]);

          let steelModal = 0;
          for (let m = 0; m < steelModes.length; m++) {
            const f = steelModes[m] * strike.pitchShift;
            const tau = 0.009 / (1 + 0.35 * m);
            steelModal += (0.34 / (m + 1)) * Math.exp(-dt / tau) * Math.sin(2 * Math.PI * f * dt + s * 0.8);
          }
          legs += strike.gain * (
            0.55 * tapEnv * scrapeNoise[i]
            + 0.78 * scrapeEnv * stickSlip * scrapeNoise[i]
            + 0.52 * scrapeEnv * steelModal
          );
        }

        // Hollow steel wall/deck thrum excited by each strike
        if (dt < 0.09) {
          const wEnv = (1 - Math.exp(-dt / 0.001)) * Math.exp(-dt / 0.022);
          for (let m = 0; m < wallModes.length; m++) {
            wall += strike.gain * (0.11 / (m + 1)) * wEnv * Math.sin(2 * Math.PI * wallModes[m] * dt + s);
          }
        }
      }
    }

    const waterEnv = (1 - Math.exp(-t / 0.015)) * Math.exp(-Math.max(0, t - 0.16) / 0.075);
    raw[i] = legs + wall + 0.24 * waterEnv * waterNoise[i];
  }

  const spacious = addShortWaterReflections(raw, sampleRate, [
    { delayMs: 5.2, gain: 0.19 },
    { delayMs: 11.4, gain: 0.10 },
  ]);
  return finalizeBuffer(spacious, sampleRate, 85, 9200, 0.002, 0.020, 0.72);
}

/** 5. mon-spider-bite (~0.26s, 44100 Hz, -14 LUFS): sudden heavy chitinous mandible snap + wet crunch. */
function synthSpiderBite(sampleRate, durationSec) {
  const total = Math.round(sampleRate * durationSec);
  const rng = createPrng(0x4d534235);

  const chitinNoise = bandPassNoise(total, sampleRate, 1400, 6200, rng, 0.8);
  const crunchNoise = bandPassNoise(total, sampleRate, 750, 4200, rng, 0.85);
  const wetNoise = bandPassNoise(total, sampleRate, 220, 920, rng, 0.9);
  const raw = new Float64Array(total);

  // Two interlocking mandibles slamming shut 6.5 ms apart after a 12ms scissor zip
  const jawHits = [0.012, 0.0185];
  const chitinModes = [740, 1290, 2140, 3480];
  const crunchSpikes = [0.022, 0.036, 0.051, 0.068, 0.087, 0.108, 0.132];

  for (let i = 0; i < total; i++) {
    const t = i / sampleRate;

    // Brief scissor pre-slide (0-14 ms)
    const preEnv = t < 0.018 ? (1 - Math.exp(-t / 0.002)) * Math.exp(-Math.max(0, t - 0.01) / 0.004) : 0;
    const preZip = 0.28 * preEnv * chitinNoise[i];

    // Heavy mandible exoskeleton clack
    let snap = 0;
    for (let j = 0; j < jawHits.length; j++) {
      const dt = t - jawHits[j];
      if (dt >= 0) {
        const jGain = j === 0 ? 1.0 : 0.78;
        const bodyF = 88 + 195 * Math.exp(-dt / 0.006);
        const jawBody = 0.65 * (1 - Math.exp(-dt / 0.0003)) * Math.exp(-dt / 0.019) * Math.sin(2 * Math.PI * bodyF * dt);
        const clackBurst = 0.72 * (1 - Math.exp(-dt / 0.00015)) * Math.exp(-dt / 0.0038) * chitinNoise[i];

        let shellModes = 0;
        for (let m = 0; m < chitinModes.length; m++) {
          const tau = 0.0085 / (1 + 0.32 * m);
          shellModes += (0.28 / (m + 1)) * Math.exp(-dt / tau) * Math.sin(2 * Math.PI * chitinModes[m] * (1 + j * 0.07) * dt);
        }
        snap += jGain * (jawBody + clackBurst + 0.58 * (1 - Math.exp(-dt / 0.0002)) * shellModes);
      }
    }

    // Wet crunch & tearing bursts following mandible closure
    let crunch = 0;
    for (let k = 0; k < crunchSpikes.length; k++) {
      const dt = t - crunchSpikes[k];
      if (dt >= 0 && dt < 0.055) {
        const amp = Math.pow(0.88, k);
        const env = (1 - Math.exp(-dt / 0.0004)) * Math.exp(-dt / 0.012);
        crunch += amp * 0.85 * env * crunchNoise[i];
      }
    }
    const wetEnv = t >= 0.012 ? (1 - Math.exp(-(t - 0.012) / 0.003)) * Math.exp(-(t - 0.012) / 0.088) : 0;
    const wetSquelch = 0.78 * wetEnv * Math.tanh(2.1 * wetNoise[i]);

    raw[i] = Math.tanh(1.75 * (preZip + Math.tanh(1.35 * snap) + Math.tanh(1.5 * crunch) * 0.92 + wetSquelch));
  }

  // Tight underwater bite displacement pops
  const pops = [
    [0.032, 310, 1.45, 0.015, 0.17],
    [0.064, 460, 1.40, 0.013, 0.14],
    [0.105, 390, 1.38, 0.014, 0.12],
    [0.155, 540, 1.35, 0.012, 0.08],
  ];
  for (const [ts, f0, r, dur, amp] of pops) {
    addBubblePop(raw, sampleRate, ts, f0, r, dur, amp, rng() * 6.28);
  }

  const spacious = addShortWaterReflections(raw, sampleRate, [
    { delayMs: 6.0, gain: 0.20 },
    { delayMs: 12.5, gain: 0.11 },
  ]);
  return finalizeBuffer(spacious, sampleRate, 60, 8400, 0.001, 0.020, 0.72);
}

/** 6. mon-juggernaut-slam (~0.65s, 22050 Hz, -14 LUFS): massive hydraulic hammer on deck + hull thrum + water shock. */
function synthJuggernautSlam(sampleRate, durationSec) {
  const total = Math.round(sampleRate * durationSec);
  const rng = createPrng(0x4d4a5336);

  const swingNoise = bandPassNoise(total, sampleRate, 260, 1600, rng, 0.9);
  const clangNoise = bandPassNoise(total, sampleRate, 450, 3400, rng, 0.85);
  const shockNoise = bandPassNoise(total, sampleRate, 60, 520, rng, 0.85);
  const raw = new Float64Array(total);

  const impactAt = 0.022;
  // Deep structural steel ship hull modes with subtle beating pairs
  const hullModes = [
    { f: 56, amp: 0.44, tau: 0.30 },
    { f: 91, amp: 0.38, tau: 0.26 },
    { f: 94.5, amp: 0.30, tau: 0.25 },
    { f: 141, amp: 0.28, tau: 0.19 },
    { f: 146, amp: 0.22, tau: 0.18 },
    { f: 217, amp: 0.20, tau: 0.13 },
    { f: 332, amp: 0.14, tau: 0.085 },
    { f: 498, amp: 0.09, tau: 0.055 },
  ];
  const chainClanks = [0.052, 0.091, 0.138, 0.189, 0.246];

  for (let i = 0; i < total; i++) {
    const t = i / sampleRate;

    // Hydraulic piston pre-rush leading into the hammer strike
    const preEnv = t < impactAt + 0.006 ? (1 - Math.exp(-t / 0.006)) * Math.exp(-Math.max(0, t - impactAt) / 0.005) : 0;
    const pistonRush = 0.34 * preEnv * swingNoise[i];

    const dt = t - impactAt;
    let impact = 0;
    let hullThrum = 0;
    let shock = 0;
    let chains = 0;

    if (dt >= 0) {
      // Massive hammer-on-steel sub-punch
      const punchFreq = 41 + 108 * Math.exp(-dt / 0.015);
      const punchEnv = (1 - Math.exp(-dt / 0.0006)) * Math.exp(-dt / 0.11);
      const punch = 0.78 * punchEnv * Math.tanh(1.5 * Math.sin(2 * Math.PI * punchFreq * dt));

      // Iron hammer anvil crack
      const strikeEnv = (1 - Math.exp(-dt / 0.0003)) * Math.exp(-dt / 0.016);
      const strike = 0.60 * strikeEnv * clangNoise[i];
      impact = punch + strike;

      // Deep steel deck plate thrum
      const thrumAttack = 1 - Math.exp(-dt / 0.0022);
      for (let m = 0; m < hullModes.length; m++) {
        const mode = hullModes[m];
        hullThrum += mode.amp * thrumAttack * Math.exp(-dt / mode.tau) * Math.sin(2 * Math.PI * mode.f * dt + m * 0.45);
      }

      // Underwater radial floor shockwave
      const shockEnv = (1 - Math.exp(-dt / 0.004)) * Math.exp(-dt / 0.22);
      shock = 0.82 * shockEnv * Math.tanh(1.5 * shockNoise[i]);

      // Heavy rusted chains & armor plates rattling post-slam
      for (let c = 0; c < chainClanks.length; c++) {
        const dc = t - chainClanks[c];
        if (dc >= 0 && dc < 0.095) {
          const cAmp = Math.pow(0.78, c) * 0.28;
          const cEnv = (1 - Math.exp(-dc / 0.0005)) * Math.exp(-dc / 0.017);
          const cMetal = Math.sin(2 * Math.PI * (640 + c * 115) * dc) * 0.55
            + Math.sin(2 * Math.PI * (1190 + c * 180) * dc) * 0.45;
          chains += cAmp * cEnv * (0.6 * clangNoise[i] + 0.4 * cMetal);
        }
      }
    }

    raw[i] = Math.tanh(1.45 * (pistonRush + Math.tanh(1.25 * (impact + hullThrum)) + shock + chains));
  }

  // Deep underwater shockwave cavitation bubbles
  for (let k = 0; k < 14; k++) {
    const popTime = 0.065 + 0.44 * (k / 14) + (rng() - 0.5) * 0.025;
    if (popTime > 0.04 && popTime < durationSec - 0.04) {
      const f0 = 165 + 420 * rng();
      const amp = (0.14 - 0.07 * (k / 14)) * (0.65 + 0.65 * rng());
      addBubblePop(raw, sampleRate, popTime, f0, 1.38 + 0.22 * rng(), 0.014 + 0.014 * rng(), amp, rng() * 6.28);
    }
  }

  const spacious = addShortWaterReflections(raw, sampleRate, [
    { delayMs: 11.0, gain: 0.22 },
    { delayMs: 21.5, gain: 0.13 },
  ]);
  return finalizeBuffer(spacious, sampleRate, 36, 5200, 0.002, 0.036, 0.72);
}

const CLIPS = [
  { id: 'mon-drowned-scratch', sampleRate: 22050, durationSec: 0.35, tier: 'standard', synth: synthDrownedScratch },
  { id: 'mon-eel-charge', sampleRate: 22050, durationSec: 0.48, tier: 'standard', synth: synthEelCharge },
  { id: 'mon-eel-discharge', sampleRate: 22050, durationSec: 0.42, tier: 'heavy', synth: synthEelDischarge },
  { id: 'mon-spider-scrape', sampleRate: 44100, durationSec: 0.28, tier: 'standard', synth: synthSpiderScrape },
  { id: 'mon-spider-bite', sampleRate: 44100, durationSec: 0.26, tier: 'heavy', synth: synthSpiderBite },
  { id: 'mon-juggernaut-slam', sampleRate: 22050, durationSec: 0.65, tier: 'heavy', synth: synthJuggernautSlam },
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

function processClip(clip) {
  const { id, sampleRate, durationSec, tier, synth } = clip;
  const targetLufs = TIERS[tier];
  const outputWav = resolve(AUDIO_DIR, `${id}.wav`);
  const tempRawWav = resolve(AUDIO_DIR, `.tmp-${id}-raw.wav`);
  const tempTrimWav = resolve(AUDIO_DIR, `.tmp-${id}-trim.wav`);

  const samples = synth(sampleRate, durationSec);
  writeMonoPcm16Wav(tempRawWav, samples, sampleRate);

  const loopCount = Math.max(3, Math.ceil(2.0 / durationSec) - 1);
  const loopFilter = `aloop=loop=${loopCount}:size=${samples.length}`;

  try {
    const directBefore = runFfmpegEbur128(tempRawWav);
    const activeBefore = directBefore.lufs <= -69.0 || durationSec < 0.8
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
      ['-y', '-nostats', '-i', tempRawWav, '-ac', '1', '-ar', String(sampleRate), '-af', filters.join(','), '-c:a', 'pcm_s16le', outputWav],
      { encoding: 'utf8' },
    );
    if (res.error) throw res.error;
    if (res.status !== 0) {
      throw new Error(`ffmpeg normalize failed for ${id}:\n${res.stderr}`);
    }

    let directAfter = runFfmpegEbur128(outputWav);
    let wavInfo = inspectWavMetrics(outputWav);

    // Guard against inter-sample true peak overshoot after limiting / PCM16 quantization
    if (directAfter.truePeak > PEAK_CEILING_DBTP || wavInfo.samplePeakDbfs > SAMPLE_PEAK_CEILING_DBFS) {
      const overshoot = Math.max(
        directAfter.truePeak - PEAK_CEILING_DBTP,
        wavInfo.samplePeakDbfs - SAMPLE_PEAK_CEILING_DBFS,
      );
      const trimDb = -(overshoot + 0.15);
      const trimRes = spawnSync(
        'ffmpeg',
        ['-y', '-nostats', '-i', outputWav, '-ac', '1', '-ar', String(sampleRate), '-af', `volume=${trimDb.toFixed(2)}dB`, '-c:a', 'pcm_s16le', tempTrimWav],
        { encoding: 'utf8' },
      );
      if (trimRes.error) throw trimRes.error;
      if (trimRes.status !== 0) throw new Error(`ffmpeg peak trim failed for ${id}:\n${trimRes.stderr}`);
      writeFileSync(outputWav, readFileSync(tempTrimWav));
      directAfter = runFfmpegEbur128(outputWav);
      wavInfo = inspectWavMetrics(outputWav);
    }

    const activeAfter = runFfmpegEbur128(outputWav, loopFilter);

    const passed = wavInfo.format === 1
      && wavInfo.channels === 1
      && wavInfo.bits === 16
      && wavInfo.sampleRate === sampleRate
      && directAfter.truePeak <= PEAK_CEILING_DBTP
      && wavInfo.samplePeakDbfs <= SAMPLE_PEAK_CEILING_DBFS;

    if (!passed) {
      process.exitCode = 1;
    }

    return {
      id,
      tier,
      targetLufs,
      seconds: Number(wavInfo.seconds.toFixed(6)),
      sizeBytes: wavInfo.sizeBytes,
      sampleRate: wavInfo.sampleRate,
      channels: wavInfo.channels,
      bits: wavInfo.bits,
      samplePeakDbfs: Number(wavInfo.samplePeakDbfs.toFixed(2)),
      truePeakDbtp: Number(directAfter.truePeak.toFixed(2)),
      activeLufs: Number(activeAfter.lufs.toFixed(2)),
      directLufs: Number(directAfter.lufs.toFixed(2)),
      dcOffset: Number(wavInfo.dcOffset.toFixed(6)),
      lastSample: wavInfo.lastSample,
      limited,
      passed,
    };
  } finally {
    if (existsSync(tempRawWav)) unlinkSync(tempRawWav);
    if (existsSync(tempTrimWav)) unlinkSync(tempTrimWav);
  }
}

function main() {
  const results = CLIPS.map(processClip);
  console.log(JSON.stringify(results, null, 2));
}

main();
