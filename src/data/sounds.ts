// Kenney CC0；GUID 来自对应的缓冲式 WAV 导入旁注。
export const SOUNDS = {
  'book-flip-2': { guid: '01a25949-4e36-752e-970c-1d5f62964924' }, // 页签翻页（bookFlip2）
  'force-field-003': { guid: '01a25949-c0a2-7915-a073-1bdc4928ced2' }, // 潜能界面返回上一层
  'force-field-004': { guid: '01a2594a-2237-7c3b-b038-5c549f3d6214' }, // 潜能界面进入下一层
  'slime-001-a': { guid: '01a25a58-1bcb-71e0-b035-3e51c27d60bf' }, // 怪物粘液组第 1 段，后续随机触发
  'slime-001-b': { guid: '01a25a58-74f8-7fa0-a442-8d03758d35ad' }, // 怪物粘液组第 2 段，后续随机触发
  'slime-001-c': { guid: '01a25a58-d886-728f-8505-e1933992261a' }, // 怪物粘液组第 3 段，后续随机触发
  'slime-001-hit': { guid: '01a25b23-fe9c-7cbc-b4d5-f5e356457424' }, // 异化电鳗专属受击短音（0.50s）
  'modal-pin-land': { guid: '01a25b5a-278b-795f-add6-bbfb813e8cca' }, // 弹窗图钉落位短音（0.12s）
} as const;
export type SoundId = keyof typeof SOUNDS;

export type AudioSettings = Record<'music' | 'sfx', number>;
