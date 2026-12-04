import type { EntityHandle } from '@forgeax/engine/ecs';
import type { ContractId } from '../data/config.ts';
import type { GalleryStop } from '../data/gallery.ts';
import type { StationId } from '../data/hub.ts';
import type { V3 } from '../logic/movement.ts';
import type { Dive } from '../logic/dive.ts';
import type { Session } from '../logic/session.ts';
import type { SoundReport } from '../logic/sound-cues.ts';
/** 相机动态视角提示状态（供 camera.pack 读取并平滑插值 FOV）。 */
export interface FovCue {
  readonly mode: 'normal' | 'sprint' | 'saw' | 'charge' | 'dash';
  readonly charge: number;
}
/** 潜水状态平铺在本对象上（它同时就是 session.dive），显示层直接读取。 */
export interface SalvagePlayer extends Dive {
  entity: EntityHandle;
  yaw: number;
  pitch: number;
  /** 碰撞球的球心。潜水时就是眼睛的位置；大厅里眼睛在它上方 HUB.eye。 */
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
  /** 音效显示层回报的情况（src/view/sound-view.ts 写入）；没有挂音效层时为空。 */
  sound?: SoundReport;
  /** 在体素样张预览场景里时是哪一份（src/data/gallery.ts）；不在时为 null。预览时 session 停在大厅不动。 */
  gallery: GalleryStop | null;
  roomLab: boolean;
  roomLabSeed: number;
  toggleFreighterDoor?: () => void;
  reportLoadProgress?: (percent: number, stage?: string) => void;
  roomLabSearch?: string;
  /** 预览/实机夜视仪开关（按 N 切换，或 URL 传 &nv=1 默认开启）。 */
  nightVision: boolean;
  /** session.screen 决定当前是大厅（base）、潜水（dive）还是结算（result）。 */
  session: Session;
  /** 直接选合同出发（测试与调试入口）；付不起或未解锁时返回 false 且不改变任何状态。 */
  begin(contract: ContractId): boolean;
}
declare module '@forgeax/engine/plugin' {
  interface EngineContextServices {
    salvagePlayer: SalvagePlayer;
  }
}
