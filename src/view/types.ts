import type { EntityHandle } from '@forgeax/engine/ecs';
import type { ContractId, ItemId } from '../data/config.ts';
import type { GalleryStop } from '../data/gallery.ts';
import type { StationId } from '../data/hub.ts';
import type { LobbyCameraTween } from '../logic/lobby-camera.ts';
import type { V3 } from '../logic/movement.ts';
import type { Dive } from '../logic/dive.ts';
import type { Session } from '../logic/session.ts';
import type { TutorialSceneState } from '../logic/tutorial-scene.ts';
import type { ItemRefs } from './collectible-fx.ts';
/** 相机动态视角提示状态（供 camera.pack 读取并平滑插值 FOV）。 */
export interface FovCue {
  readonly mode: 'normal' | 'sprint' | 'saw' | 'charge' | 'dash';
  readonly charge: number;
}
export type SceneMode = 'none' | 'dive' | 'gallery' | 'room-lab' | 'lobby';

/** 潜水状态平铺在本对象上（它同时就是 session.dive），显示层直接读取。 */
export interface SalvagePlayer extends Dive {
  entity: EntityHandle | null;
  desiredStage(): SceneMode;
  sceneMode: SceneMode;
  sceneReady: boolean;
  sceneFailed: boolean;
  diveWarmupRequested?: boolean;
  sceneLoadProgress: number;
  sceneLoadStage: string;
  reportLoadProgress(progress: number, stage?: string): void;
  onStageChange?: () => void;
  bindSceneEntity(mode: SceneMode, entity: EntityHandle | null, failed?: boolean): void;
  yaw: number;
  pitch: number;
  /** 碰撞球的球心，也是第一人称视点。 */
  position: V3;
  bagOpen: boolean;
  pointerLocked: boolean;
  message: string;
  /** 动态视野状态。 */
  fovCue?: FovCue;
  /** 屏幕震动（显示层写入，camera.pack 只叠加到相机 Transform，不改 yaw/pitch）；amp 0..1，left/duration 秒。 */
  shake?: { amp: number; left: number; duration: number };
  /** 开火冲击（喷子）：FOV 瞬间弹宽 fov 度、镜头上抬 pitch 弧度，按 (left/duration)² 回落；同样只作用于相机。 */
  punch?: { fov: number; pitch: number; left: number; duration: number };
  /** 大厅里准星对准、且够得着的设施。 */
  station: StationId | null;
  /** 月池控制台拒绝下水的原因（没接合同 / 付不起）；几秒后清掉。 */
  alert: string | null;
  /** 在体素样张预览场景里时是哪一份（src/data/gallery.ts）；不在时为 null。预览时 session 停在大厅不动。 */
  gallery: GalleryStop | null;
  roomLab: boolean;
  inspectLab?: boolean;
  tutorialMode?: boolean;
  tutorialScene?: TutorialSceneState;
  extractionPoint?: readonly [number, number, number];
  waypoints?: readonly { id: string; label?: string; pos: readonly [number, number, number] }[];
  roomLabSeed: number;
  toggleFreighterDoor?: () => void;
  roomLabSearch?: string;
  /** `?room-lab=lobby` 下 2D UI 发往 3D 预览相机的高优先转场请求与机位回传。 */
  lobbyCameraRequest?: LobbyCameraTween;
  lobbyResetRequested?: boolean;
  lobbyTreasureSpin?: number;
  lobbyTreasureSettled?: number;
  setLobbyStation?: (index: number) => void;
  /** 预览/实机夜视仪开关（按 N 切换，或 URL 传 &nv=1 默认开启）。 */
  nightVision: boolean;
  /** 头灯压暗过渡（camera.pack 每帧写入）：0 = 头灯开启、完全压暗到 HEADLAMP.surfaceDim，1 = 不压暗；未写入时按 1。 */
  lampSurface?: number;
  /** 结算 3D 背景过渡期是否激活（用于驱动 3D 海底压暗幕布与释放守卫）。 */
  resultBackdropActive?: boolean;
  /** 结算开场 3D 平面体素特效触发信号（仅在 result 3D 背景期由 UI 砸字时刻下发）。 */
  resultVfxCue?: { id: number; outcome: 'success' | 'rescue' | 'clear' } | null;
  /** 紧急救援砸字瞬间的短促镜头微震（撤离成功不震）。 */
  resultShake?: { amp: number; left: number; dur: number } | null;
  /** session.screen 决定当前是大厅（base）、潜水（dive）还是结算（result）。 */
  session: Session;
  /** 直接选合同出发（测试与调试入口）；付不起或未解锁时返回 false 且不改变任何状态。 */
  begin(contract: ContractId): boolean;
}

export function reportViewAssetProgress(
  player: SalvagePlayer, total: number, start: number, end: number, stage: string,
): () => void {
  let completed = 0;
  let last = start;
  player.reportLoadProgress?.(total === 0 ? end : start, stage);
  return () => {
    const progress = start + Math.floor((++completed / total) * (end - start));
    if (progress - last < 3 && completed !== total) return;
    last = progress;
    player.reportLoadProgress?.(progress, stage);
  };
}

declare module '@forgeax/engine/plugin' {
  interface EngineContextServices {
    salvagePlayer: SalvagePlayer;
    collectibleRefs?: { refs: ItemRefs; itemRadii: Record<ItemId, number> };
  }
}
