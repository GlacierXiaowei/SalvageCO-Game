import { storage } from 'zaohua-platform-sdk';
import { SAVE_KEY } from '../../src/logic/save.ts';

/** 存档的读写口。界面侧持有（引擎侧可能在 Worker 里，碰不到平台 SDK）。 */
export interface SaveStore {
  get(): Promise<unknown>;
  set(value: unknown): Promise<void>;
}
/** 造化平台云存档；本地开发时 SDK 自带的替身落到 localStorage。读写失败不影响游玩，只在控制台留一条警告。 */
export const platformStore: SaveStore = {
  async get() {
    try { return await storage.get(SAVE_KEY); }
    catch (cause) { console.warn('[salvage] 读取存档失败，按新档开始', cause); return null; }
  },
  async set(value) {
    try { await storage.set(SAVE_KEY, value); }
    catch (cause) { console.warn('[salvage] 写入存档失败', cause); }
  },
};
