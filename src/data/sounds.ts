// Kenney CC0；GUID 来自对应的缓冲式 WAV 导入旁注。
export const SOUNDS = {
  'book-flip-2': { guid: '01a25949-4e36-752e-970c-1d5f62964924' }, // 页签翻页（bookFlip2）
  'force-field-003': { guid: '01a25949-c0a2-7915-a073-1bdc4928ced2' }, // 潜能界面返回上一层
  'force-field-004': { guid: '01a2594a-2237-7c3b-b038-5c549f3d6214' }, // 潜能界面进入下一层
  'slime-001': { guid: '01a2594a-6cc0-70be-bc46-4f2b192903ec' }, // 怪物粘液，后续仅偶尔触发
} as const;
export type SoundId = keyof typeof SOUNDS;

export type AudioSettings = Record<'music' | 'sfx', number>;
