import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const AUDIO_DIR = resolve(ROOT, 'assets/audio');
const OUTPUT_WAV = resolve(AUDIO_DIR, 'modal-pin-land.wav');
const TEMP_RAW_WAV = resolve(AUDIO_DIR, '.tmp-modal-pin-raw.wav');

const SAMPLE_RATE = 44100;
const DURATION_SEC = 0.12; // 5292 samples at 44100 Hz (within 0.11s-0.14s)
const SEED = 0x50494e31; // 'PIN1' deterministic seed

// Match scripts/normalize-sfx.mjs `standard` tier
const TARGET_LUFS = -18.0;
const PEAK_CEILING_DBTP = -1.0;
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
    // Sum of two uniforms -> triangular distribution in [-1, 1] with mean 0
    white[i] = rng() + rng() - 1;
  }
  const hp = applyBiquad(white, highPassCoeffs(lowHz, sampleRate));
  return applyBiquad(hp, lowPassCoeffs(highHz, sampleRate));
}

function synthesizeModalPin() {
  const totalSamples = Math.round(SAMPLE_RATE * DURATION_SEC);
  const rng = createPrng(SEED);

  // Filtered noise layers for physical board/contact texture
  const contactNoise = bandPassNoise(totalSamples, SAMPLE_RATE, 1400, 4200, rng);
  const boardNoise = bandPassNoise(totalSamples, SAMPLE_RATE, 300, 820, rng);

  const raw = new Float64Array(totalSamples);

  // Pitch sweep 300 Hz -> 115 Hz mostly over ~14 ms (tau = 0.0055 s)
  const fStart = 300;
  const fEnd = 115;
  const fTau = 0.0055;

  for (let i = 0; i < totalSamples; i++) {
    const t = i / SAMPLE_RATE;

    // 1. Main body (~0-55 ms): tight mid-low board resonance
    const phi = 2 * Math.PI * (fEnd * t + (fStart - fEnd) * fTau * (1 - Math.exp(-t / fTau)));
    const primaryEnv = (1 - Math.exp(-t / 0.0008)) * Math.exp(-t / 0.0145);
    const primaryOsc = Math.sin(phi) + 0.16 * Math.sin(2 * phi) * Math.exp(-t / 0.0085);
    const primaryBody = 0.78 * primaryEnv * Math.tanh(1.12 * primaryOsc);

    // Secondary rigid-board modes (~420-560 Hz) + woody damped noise
    const modeAttack = 1 - Math.exp(-t / 0.0006);
    const mode1 = 0.28 * modeAttack * Math.exp(-t / 0.0095) * Math.sin(2 * Math.PI * 435 * t + 0.18);
    const mode2 = 0.18 * modeAttack * Math.exp(-t / 0.0068) * Math.sin(2 * Math.PI * 545 * t + 0.42);
    const woodyBody = 0.34 * modeAttack * Math.exp(-t / 0.0105) * boardNoise[i];

    // 2. Contact transient (0-3 ms): crisp mechanical tap impulse + 1.4-4.2 kHz burst
    const tapEnv = (1 - Math.exp(-t / 0.00012)) * Math.exp(-t / 0.00065);
    const tapImpulse = 0.26 * tapEnv * Math.sin(2 * Math.PI * 1950 * t + 0.35);
    const tapNoiseEnv = (1 - Math.exp(-t / 0.00015)) * Math.exp(-t / 0.00125);
    const tapNoise = 0.46 * tapNoiseEnv * contactNoise[i];

    // 3. Tail nuance (2-28 ms): subtle metal thumbtack rim tap (tau 7-10 ms)
    const rimOnset = t < 0.0008 ? 0 : 1 - Math.exp(-(t - 0.0008) / 0.0012);
    const rim1 = 0.048 * Math.exp(-t / 0.009) * Math.sin(2 * Math.PI * 2620 * t + 0.25);
    const rim2 = 0.032 * Math.exp(-t / 0.0075) * Math.sin(2 * Math.PI * 4130 * t + 1.1);
    const rim3 = 0.014 * Math.exp(-t / 0.006) * Math.sin(2 * Math.PI * 5780 * t + 0.6);
    const metalRim = rimOnset * (rim1 + rim2 + rim3);

    raw[i] = primaryBody + mode1 + mode2 + woodyBody + tapImpulse + tapNoise + metalRim;
  }

  // High-pass above ~65 Hz (eliminate sub-bass rumble) + gentle 7.5 kHz rolloff (non-fatiguing)
  const hp = applyBiquad(raw, highPassCoeffs(74, SAMPLE_RATE));
  const filtered = applyBiquad(hp, lowPassCoeffs(7500, SAMPLE_RATE));

  // Remove any residual mean before end-taper so fade-out lands cleanly on zero
  let sum = 0;
  for (let i = 0; i < totalSamples; i++) sum += filtered[i];
  const mean = sum / totalSamples;
  for (let i = 0; i < totalSamples; i++) filtered[i] -= mean;

  // Gentle 0.4 ms fade-in and clean 14 ms fade-out to zero
  const fadeInSamples = Math.max(1, Math.round(0.0004 * SAMPLE_RATE));
  for (let i = 0; i < fadeInSamples; i++) {
    const u = i / fadeInSamples;
    filtered[i] *= 0.5 * (1 - Math.cos(Math.PI * u));
  }

  const fadeOutSamples = Math.round(0.014 * SAMPLE_RATE);
  const fadeStart = totalSamples - fadeOutSamples;
  for (let i = 0; i < fadeOutSamples; i++) {
    const u = i / (fadeOutSamples - 1);
    filtered[fadeStart + i] *= 0.5 * (1 + Math.cos(Math.PI * u));
  }
  filtered[totalSamples - 1] = 0;

  // Pre-scale raw peak to ~0.72 (-2.85 dBFS) before writing temp PCM16 WAV
  let peak = 0;
  for (let i = 0; i < totalSamples; i++) {
    const abs = Math.abs(filtered[i]);
    if (abs > peak) peak = abs;
  }
  const preScale = peak > 0 ? 0.72 / peak : 1;
  for (let i = 0; i < totalSamples; i++) filtered[i] *= preScale;

  return filtered;
}

function writeMonoPcm16Wav(filePath, samples, sampleRate) {
  const numSamples = samples.length;
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);

  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8, 'ascii');
  buf.write('fmt ', 12, 'ascii');
  buf.writeUInt32LE(16, 16); // PCM fmt chunk size
  buf.writeUInt16LE(1, 20); // PCM format = 1
  buf.writeUInt16LE(1, 22); // mono
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28); // byteRate
  buf.writeUInt16LE(2, 32); // blockAlign
  buf.writeUInt16LE(16, 34); // bitsPerSample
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
    samplePeakDbfs: maxAmp === 0 ? -Infinity : 20 * Math.log10(maxAmp),
    dcOffset: sum / sampleCount,
    lastSample: bytes.readInt16LE(dataAt + data - 2),
  };
}

function main() {
  const samples = synthesizeModalPin();
  writeMonoPcm16Wav(TEMP_RAW_WAV, samples, SAMPLE_RATE);

  try {
    const directBefore = runFfmpegEbur128(TEMP_RAW_WAV);
    // Clips shorter than 400 ms hit EBU R128's -70.0 LUFS gating floor when unlooped;
    // looping fills the 400 ms integration window so we measure true active clip loudness.
    const activeBefore = directBefore.lufs <= -69.0
      ? runFfmpegEbur128(TEMP_RAW_WAV, `aloop=loop=7:size=${samples.length}`)
      : directBefore;

    const gainDb = TARGET_LUFS - activeBefore.lufs;
    const predictedPeak = directBefore.truePeak + gainDb;

    const filters = [`volume=${gainDb.toFixed(2)}dB`];
    let limited = false;
    if (predictedPeak > PEAK_CEILING_DBTP) {
      filters.push(`alimiter=limit=${LIMITER_CEILING_LINEAR}:attack=0.1:release=50:level=disabled`);
      limited = true;
    }

    const res = spawnSync(
      'ffmpeg',
      ['-y', '-nostats', '-i', TEMP_RAW_WAV, '-ac', '1', '-ar', String(SAMPLE_RATE), '-af', filters.join(','), '-c:a', 'pcm_s16le', OUTPUT_WAV],
      { encoding: 'utf8' },
    );
    if (res.error) throw res.error;
    if (res.status !== 0) {
      throw new Error(`ffmpeg normalize failed:\n${res.stderr}`);
    }

    const directAfter = runFfmpegEbur128(OUTPUT_WAV);
    const activeAfter = runFfmpegEbur128(OUTPUT_WAV, `aloop=loop=7:size=${samples.length}`);
    const wavInfo = inspectWavMetrics(OUTPUT_WAV);

    console.log(JSON.stringify({
      output: OUTPUT_WAV,
      before: {
        directLufs: directBefore.lufs,
        activeLufs: activeBefore.lufs,
        truePeakDbtp: directBefore.truePeak,
      },
      normalize: {
        targetLufs: TARGET_LUFS,
        gainDb: Number(gainDb.toFixed(2)),
        predictedPeakDbtp: Number(predictedPeak.toFixed(2)),
        limited,
      },
      after: {
        directLufs: directAfter.lufs,
        activeLufs: activeAfter.lufs,
        truePeakDbtp: directAfter.truePeak,
        samplePeakDbfs: Number(wavInfo.samplePeakDbfs.toFixed(2)),
        seconds: wavInfo.seconds,
        sampleRate: wavInfo.sampleRate,
        channels: wavInfo.channels,
        bits: wavInfo.bits,
        dataBytes: wavInfo.data,
        byteRate: wavInfo.byteRate,
        dcOffset: Number(wavInfo.dcOffset.toFixed(6)),
        lastSample: wavInfo.lastSample,
      },
    }, null, 2));

    if (directAfter.truePeak > PEAK_CEILING_DBTP || wavInfo.samplePeakDbfs > -1.0) {
      process.exitCode = 1;
    }
  } finally {
    if (existsSync(TEMP_RAW_WAV)) {
      unlinkSync(TEMP_RAW_WAV);
    }
  }
}

main();
