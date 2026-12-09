import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const AUDIO_DIR = resolve(ROOT, 'assets/audio');
const PEAK_CEILING_DBTP = -1.0;
const LIMITER_CEILING_LINEAR = 0.87; // -1.21 dBFS sample ceiling to keep 4x oversampled true peak <= -1.0 dBTP

const TIERS = {
  light: -24.0,
  standard: -18.0,
  heavy: -14.0,
};

/** 片段 -> 来源路径（相对 .assetlib/extracted） -> 响度档位 */
const SFX_MANIFEST = [
  {
    id: 'book-flip-2',
    source: 'rpg-audio/library-4a1af0b7-2662-4691-a51e-c7d3ae1a50ca/Audio/bookFlip2.ogg',
    tier: 'light',
  },
  {
    id: 'force-field-004',
    source: 'sci-fi-sounds/library-7306ff5c-a762-4c5d-aba8-044ee11cf372/Audio/forceField_004.ogg',
    tier: 'standard',
  },
  {
    id: 'force-field-003',
    source: 'sci-fi-sounds/library-7306ff5c-a762-4c5d-aba8-044ee11cf372/Audio/forceField_003.ogg',
    tier: 'standard',
  },
  {
    id: 'slime-001',
    source: 'sci-fi-sounds/library-7306ff5c-a762-4c5d-aba8-044ee11cf372/Audio/slime_001.ogg',
    tier: 'standard',
  },
];

function resolveAssetLibRoot() {
  const candidates = [
    resolve(ROOT, '.assetlib/extracted'),
    resolve(ROOT, '../../forgeax-game/.assetlib/extracted'),
  ];
  for (const dir of candidates) {
    if (existsSync(dir)) return dir;
  }
  throw new Error(`Asset library directory not found. Checked:\n  - ${candidates.join('\n  - ')}`);
}

function measure(filePath, forceMono) {
  const args = ['-nostats', '-i', filePath];
  if (forceMono) args.push('-ac', '1');
  args.push('-filter_complex', 'ebur128=peak=true', '-f', 'null', '-');

  const res = spawnSync('ffmpeg', args, { encoding: 'utf8' });
  if (res.error) {
    if (res.error.code === 'ENOENT') throw new Error('ffmpeg executable not found in PATH.');
    throw res.error;
  }
  if (res.status !== 0) {
    throw new Error(`ffmpeg measure failed for ${filePath}:\n${res.stderr}`);
  }

  const log = `${res.stdout}\n${res.stderr}`;
  const durMatch = log.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  const summaryIdx = log.lastIndexOf('Summary:');
  const summary = summaryIdx >= 0 ? log.slice(summaryIdx) : log;
  const iMatch = summary.match(/I:\s*(-?\d+(?:\.\d+)?)\s*LUFS/);
  const peakMatch = summary.match(/Peak:\s*(-?\d+(?:\.\d+)?)\s*dBFS/);

  if (!durMatch || !iMatch || !peakMatch) {
    throw new Error(`Failed to parse ebur128 metrics for ${filePath}.\nLog tail:\n${summary}`);
  }

  const duration = Number(durMatch[1]) * 3600 + Number(durMatch[2]) * 60 + Number(durMatch[3]);
  return {
    duration,
    lufs: Number(iMatch[1]),
    truePeak: Number(peakMatch[1]),
  };
}

function normalizeClip(srcPath, outPath, targetLufs) {
  const before = measure(srcPath, true);
  const gainDb = targetLufs - before.lufs;
  const predictedPeak = before.truePeak + gainDb;

  const filters = [`volume=${gainDb.toFixed(2)}dB`];
  let limited = false;
  if (predictedPeak > PEAK_CEILING_DBTP) {
    filters.push(`alimiter=limit=${LIMITER_CEILING_LINEAR}:attack=0.1:release=50:level=disabled`);
    limited = true;
  }

  const res = spawnSync(
    'ffmpeg',
    ['-y', '-nostats', '-i', srcPath, '-ac', '1', '-af', filters.join(','), '-c:a', 'pcm_s16le', outPath],
    { encoding: 'utf8' },
  );
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(`ffmpeg normalize failed for ${srcPath}:\n${res.stderr}`);
  }

  const after = measure(outPath, false);
  return { before, after, gainDb, limited };
}

function exportBeforeWav(srcPath, beforePath) {
  const res = spawnSync(
    'ffmpeg',
    ['-y', '-nostats', '-i', srcPath, '-ac', '1', '-c:a', 'pcm_s16le', beforePath],
    { encoding: 'utf8' },
  );
  if (res.error) throw res.error;
  if (res.status !== 0) {
    throw new Error(`ffmpeg before-wav export failed for ${srcPath}:\n${res.stderr}`);
  }
}

function main() {
  const assetLibRoot = resolveAssetLibRoot();
  const compareDir = resolve(assetLibRoot, '../loudness-compare');
  mkdirSync(compareDir, { recursive: true });
  const entries = SFX_MANIFEST.map(item => {
    const srcPath = resolve(assetLibRoot, item.source);
    if (!existsSync(srcPath)) {
      throw new Error(`Missing source audio for "${item.id}": ${srcPath}`);
    }
    const targetLufs = TIERS[item.tier];
    if (targetLufs === undefined) {
      throw new Error(`Unknown tier "${item.tier}" for "${item.id}"`);
    }
    return { ...item, srcPath, outPath: resolve(AUDIO_DIR, `${item.id}.wav`), targetLufs };
  });

  console.log('id\ttier\ttarget\tbefore(dur/LUFS/dBTP)\tafter(dur/LUFS/dBTP)\tnote');
  let failed = false;
  for (const entry of entries) {
    const { before, after, gainDb, limited } = normalizeClip(entry.srcPath, entry.outPath, entry.targetLufs);
    exportBeforeWav(entry.srcPath, resolve(compareDir, `${entry.id}-before.wav`));
    copyFileSync(entry.outPath, resolve(compareDir, `${entry.id}-after.wav`));
    const notes = [`${gainDb >= 0 ? '+' : ''}${gainDb.toFixed(1)}dB`];
    if (limited) notes.push('limited');
    if (after.truePeak > PEAK_CEILING_DBTP) {
      notes.push(`PEAK_EXCEEDED(${after.truePeak})`);
      failed = true;
    }
    if (after.duration >= 1.0 && Math.abs(after.lufs - entry.targetLufs) > 1.0) {
      notes.push(`LUFS_OUT_OF_RANGE(${after.lufs})`);
      failed = true;
    }
    if (after.duration < 1.0) {
      notes.push('<1s_report_only');
    }
    console.log(
      `${entry.id}\t${entry.tier}\t${entry.targetLufs}\t${before.duration.toFixed(2)}s/${before.lufs.toFixed(1)}/${before.truePeak.toFixed(1)}\t${after.duration.toFixed(2)}s/${after.lufs.toFixed(1)}/${after.truePeak.toFixed(1)}\t${notes.join(', ')}`,
    );
  }
  if (failed) {
    process.exitCode = 1;
  }
}

main();
