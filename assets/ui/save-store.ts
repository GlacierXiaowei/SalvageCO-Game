import { storage } from 'zaohua-platform-sdk';
import { SAVE_KEY } from '../../src/logic/save.ts';
import type { AudioSettings } from '../../src/data/sounds.ts';

/** 存档的读写口。界面侧持有（引擎侧可能在 Worker 里，碰不到平台 SDK）。 */
export interface SaveStore {
  get(): Promise<unknown>;
  set(value: unknown): Promise<void>;
}
/** 造化平台云存档；本地开发时 SDK 自带的替身落到 localStorage。读写失败不影响游玩，只在控制台留一条警告。 */
function saveStore(key: string): SaveStore {
  return {
    async get() {
      try { return await storage.get(key); }
      catch (cause) { console.warn('[salvage] 读取存档失败，按新档开始', cause); return null; }
    },
    async set(value) {
      try { await storage.set(key, value); }
      catch (cause) { console.warn('[salvage] 写入存档失败', cause); }
    },
  };
}

export const platformStore = saveStore(SAVE_KEY);
export const testAccountStore = saveStore('deep-salvage/test-account-save');

const SETTINGS_KEY = 'deep-salvage/settings';
const DEFAULT_VOLUME = 1;
const volumeOrDefault = (value: unknown) =>
  typeof value === 'number' && value >= 0 && value <= 1 ? value : DEFAULT_VOLUME;

export function parseAudioSettings(value: unknown): AudioSettings {
  const audio = (value as { audio?: Partial<Record<keyof AudioSettings, unknown>> } | null)?.audio;
  return { music: volumeOrDefault(audio?.music), sfx: volumeOrDefault(audio?.sfx) };
}

export async function loadAudioSettings(): Promise<AudioSettings> {
  try { return parseAudioSettings(await storage.get(SETTINGS_KEY)); }
  catch (cause) {
    console.warn('[salvage] 读取音频设置失败，使用默认音量', cause);
    return parseAudioSettings(null);
  }
}

export async function saveAudioSettings(audio: AudioSettings): Promise<void> {
  try { await storage.set(SETTINGS_KEY, { audio }); }
  catch (cause) { console.warn('[salvage] 写入音频设置失败', cause); }
}
