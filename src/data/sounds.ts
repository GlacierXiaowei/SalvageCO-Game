// 音效表。文件在 assets/audio/<名字>.wav，都是从造化素材库下载后另存的 PCM16 单声道副本（原包未改动，留在 .assetlib/）。
// guid 来自同名的 .wav.meta.json（forgeax asset import 生成）；seconds 是文件时长。sounds.test.ts 会核对这两项。
// volume、rate、voices、淡入淡出、步幅都是实现暂定：没有人听过实际效果，要由项目负责人试听后定。
//
// 来源：
//   西方魔幻音效库 western-fantasy-sfx 0.1.0（素材库，录音采样；包内 README 写明「不包含授权或再分发结论」）
//     bed    WF08_air 洞穴空气底层，取 0–26 秒交叉淡化成 24 秒循环（素材库里没有水下环境声，暂代）
//     chest  WF17_open 宝箱开启      swing  WF14_axe 重斧挥击
//     fire   WF16_crossbow 弩发射    bite   WF15_block 盾牌格挡的闷响
//   Kenney Impact Sounds 1.0（CC0）：hit = impactPunch_heavy_000，step-0/1/2 = footstep_concrete_000/001/002
//   Kenney Interface Sounds 1.0（CC0）：reload = switch_002，pickup = pluck_001，drop = drop_002，repair = maximize_003，
//     warning = error_006，success = confirmation_002，rescue = error_003，ui-open = open_001，ui-close = close_001，
//     ui-confirm = confirmation_001，ui-deny = error_004，tool = select_001
export interface Sound {
  guid: string;
  seconds: number;
  /** 线性音量 0–1。 */
  volume: number;
  /** 播放速度，同时改变音高；水下的声音放慢一点显得闷。缺省为 1。 */
  rate?: number;
  /** 同一种声音最多同时响几个；超过时停掉最早的那个。缺省为 1。 */
  voices?: number;
}

export const SOUNDS = {
  bed: { guid: '01a1c6d2-613b-71eb-95d7-fd870b85616c', seconds: 24, volume: 0.5 },
  chest: { guid: '01a1c6d2-6145-71ff-b5c9-19f70df5b48d', seconds: 1.265, volume: 0.5, rate: 0.85 },
  swing: { guid: '01a1c6d2-6164-7b41-a083-3893eabf13ed', seconds: 0.538, volume: 1, rate: 0.8 },
  fire: { guid: '01a1c6d2-6149-7daf-89d3-f816e8f01b74', seconds: 0.415, volume: 0.4, rate: 0.8 },
  bite: { guid: '01a1c6d2-6141-7e6b-8276-1e48a6820402', seconds: 0.439, volume: 1, rate: 0.8, voices: 2 },
  hit: { guid: '01a1c6d2-614b-7451-827e-7ef87ebba4f5', seconds: 0.649, volume: 0.45, rate: 0.85, voices: 2 },
  reload: { guid: '01a1c6d2-6150-71b3-8ec7-b7b379e84186', seconds: 0.608, volume: 0.4 },
  pickup: { guid: '01a1c6d2-614e-72fc-9b0c-a1e981deb76f', seconds: 0.1, volume: 0.35 },
  drop: { guid: '01a1c6d2-6147-7fc6-a0ce-52c14c19699b', seconds: 0.188, volume: 0.3 },
  repair: { guid: '01a1c6d2-6153-7868-b808-f05c2b89c52a', seconds: 0.212, volume: 0.35 },
  warning: { guid: '01a1c6d2-6176-7542-b252-f4bab2296c89', seconds: 0.5, volume: 0.45 },
  success: { guid: '01a1c6d2-6161-7d90-9685-8028818acf88', seconds: 0.539, volume: 0.4 },
  rescue: { guid: '01a1c6d2-6157-718f-b776-0fccf0121e87', seconds: 0.533, volume: 0.45 },
  'ui-open': { guid: '01a1c6d2-6173-7c9f-b6a7-9fb63164072b', seconds: 0.148, volume: 0.25 },
  'ui-close': { guid: '01a1c6d2-616c-7723-b38c-3f553be57215', seconds: 0.148, volume: 0.25 },
  'ui-confirm': { guid: '01a1c6d2-616e-706f-868f-b17717b15835', seconds: 0.29, volume: 0.3 },
  'ui-deny': { guid: '01a1c6d2-6170-7c9b-8e77-e3264e3a98e1', seconds: 0.104, volume: 0.3 },
  tool: { guid: '01a1c6d2-6169-7db9-90c0-608dc8bdab8e', seconds: 0.04, volume: 0.25 },
  'step-0': { guid: '01a1c6d2-6159-7ac0-85d0-6bb47453ae0c', seconds: 0.103, volume: 0.22, voices: 2 },
  'step-1': { guid: '01a1c6d2-615c-7ef4-9a0c-e50c719ef0ab', seconds: 0.105, volume: 0.22, voices: 2 },
  'step-2': { guid: '01a1c6d2-615f-74c6-bafc-b785b8c92c4a', seconds: 0.11, volume: 0.22, voices: 2 },
} as const satisfies Record<string, Sound>;
export type SoundId = keyof typeof SOUNDS;

/** 水下的环境底噪：只在潜水时循环，进出水各用 fade 秒淡入淡出。 */
export const AMBIENCE = { sound: 'bed', fade: 0.8 } as const satisfies { sound: SoundId; fade: number };
/** 大厅里的脚步：每走 stride 米响一声，三个变体轮着用。一帧里位移超过 jump 米算传送，不出声；小于 still 米算没动。 */
export const FOOTSTEP = { stride: 1.5, jump: 1, still: 0.002, sounds: ['step-0', 'step-1', 'step-2'] } as const satisfies
  { stride: number; jump: number; still: number; sounds: readonly SoundId[] };
