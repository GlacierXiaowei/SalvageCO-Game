import { FixedUpdate, Time, Update } from '@forgeax/engine/ecs';
import { INPUT_SNAPSHOT_RESOURCE_KEY, type InputSnapshot } from '@forgeax/engine/input';
import type { Plugin } from '@forgeax/engine/plugin';
import { ATMOSPHERE } from '../data/config.ts';
import { isInsideShip } from '../logic/atmosphere.ts';
import './types.ts';

/**
 * 水下焦散显示层（S14-T3）。
 * 只驱动 `material/voxel-matte`（salvage_underwater::caustics）的 `causticsStrength`：
 * 船外露天 → 淡入到 1；封闭舱室 / 大厅 / 结算 / 夜视仪 → 约 0.6s 淡出到 0，归零后不再写材质，也不再有任何波纹计算。
 * 开关：URL `?caustics=1` / `?caustics=0`（缺省 0）；潜水、样张、room-lab 里按 KeyC 实时切换。
 */

export const CAUSTICS_TOGGLE_KEY = 'KeyC';
/** 强度量化步长：最多 64 档，避免每帧无意义地重写材质。 */
const QUANT = 64;

export type CausticsScreen = 'base' | 'dive' | 'result';

export interface CausticsSituation {
  /** 玩家是否开启（URL 缺省值 + KeyC 切换后的状态）。 */
  enabled: boolean;
  screen: CausticsScreen;
  roomLab: boolean;
  gallery: boolean;
  nightVision: boolean;
  /** 玩家坐标（碰撞球心 = 第一人称视点）。 */
  position: readonly [number, number, number];
}

/** 解析 `?caustics=1` / `?caustics=0`；缺省或其他值返回 fallback（默认关）。 */
export function parseCausticsParam(search: string | undefined | null, fallback = false): boolean {
  if (!search) return fallback;
  const value = new URLSearchParams(search).get('caustics');
  return value === '1' ? true : value === '0' ? false : fallback;
}

/** KeyC 只在潜水、样张预览、room-lab 里生效；大厅与结算按键不改状态。 */
export function canToggleCaustics(s: Pick<CausticsSituation, 'screen' | 'roomLab' | 'gallery'>): boolean {
  return s.roomLab || s.gallery || s.screen === 'dive';
}
export function toggleCaustics(enabled: boolean, keyPressed: boolean, s: Pick<CausticsSituation, 'screen' | 'roomLab' | 'gallery'>): boolean {
  return keyPressed && canToggleCaustics(s) ? !enabled : enabled;
}

/**
 * 焦散目标强度（0 或 1）：
 * - 未开启 / 大厅 / 结算 / 夜视仪 → 0；
 * - room-lab 与样张是编辑预览场景，按开关直接给 1，方便目视检查；
 * - 正常潜水：玩家位于封闭货轮舱室内（isInsideShip）→ 0，船外 → 1。
 */
export function causticsTarget(s: CausticsSituation): 0 | 1 {
  if (!s.enabled || s.nightVision) return 0;
  if (s.roomLab || s.gallery) return 1;
  if (s.screen !== 'dive') return 0;
  return isInsideShip(s.position) ? 0 : 1;
}

/** 指数平滑（与相机 outsideMix 同一手法与时间常数）；贴近目标时直接吸附。 */
export function stepCausticsMix(current: number, target: number, dt: number, tau: number = ATMOSPHERE.dive.transitionSeconds): number {
  const next = current + (target - current) * (1 - Math.exp(-Math.max(0, dt) / tau));
  return Math.abs(target - next) < 1e-3 ? target : next;
}

export const quantizeCaustics = (v: number): number => Math.round(Math.max(0, Math.min(1, v)) * QUANT) / QUANT;

export interface UnderwaterCausticsConfig {
  /** 要驱动的哑光体素材质 GUID（assets.parseGuid 可解析的字符串；通常是 material/voxel-matte）。 */
  matteMaterialGuids: string[];
  /** 没有 URL 参数时的默认开关；缺省 false。 */
  defaultEnabled?: boolean;
  /** 淡入淡出时间常数（秒）；缺省与相机船内外过渡一致（0.6）。 */
  transitionSeconds?: number;
}

export const underwaterCaustics: Plugin.Object<UnderwaterCausticsConfig> = {
  name: 'salvage/underwater-caustics', inject: ['world', 'assets', 'salvagePlayer'],
  async apply(ctx, config) {
    const { world, assets, salvagePlayer: player } = ctx;
    if (!assets) throw new Error('Underwater caustics require assets');
    const tau = config.transitionSeconds ?? ATMOSPHERE.dive.transitionSeconds;
    const urlSearch = (globalThis as { location?: { search?: string } }).location?.search;
    // room-lab 经 host message 带来的 search 优先于页面自身的 search。
    const resolveDefault = () => {
      const lab = player.roomLabSearch;
      if (lab && new URLSearchParams(lab).has('caustics')) return parseCausticsParam(lab, config.defaultEnabled ?? false);
      return parseCausticsParam(urlSearch, config.defaultEnabled ?? false);
    };
    await ctx.effect(async function* () {
      const handles: ReturnType<Awaited<ReturnType<typeof assets.load<'material'>>>['unwrap']>[] = [];
      for (const guid of config.matteMaterialGuids) {
        const result = await assets.load(assets.parseGuid(guid), 'material');
        if (!result.ok) continue;
        handles.push(result.value);
        yield () => assets.release(result.value).unwrap();
      }
      let enabled = resolveDefault();
      let mix: number | null = null, shown = 0;
      const write = (value: number) => {
        shown = value;
        for (const h of handles) assets.update(h, { values: { causticsStrength: value } }).unwrap();
      };
      world.addSystem(Update, {
        name: 'salvage-underwater-caustics', after: [FixedUpdate, 'salvage-input'], queries: [],
        fn() {
          const input = world.getResource<InputSnapshot>(INPUT_SNAPSHOT_RESOURCE_KEY);
          const screen = player.session.screen as CausticsScreen;
          const situation: CausticsSituation = {
            enabled, screen, roomLab: player.roomLab, gallery: player.gallery !== null,
            nightVision: player.nightVision, position: player.position,
          };
          enabled = toggleCaustics(enabled, input.keyboard.justPressedCode(CAUSTICS_TOGGLE_KEY), situation);
          situation.enabled = enabled;
          const target = causticsTarget(situation);
          // 已完全关闭且目标仍是 0：什么都不做（室内 / 大厅零开销）。
          if (target === 0 && mix === 0 && shown === 0) return;
          const inBase = screen === 'base' && !player.roomLab && player.gallery === null;
          if (mix === null || inBase) mix = target;
          else mix = stepCausticsMix(mix, target, Math.min(0.05, world.getResource(Time).delta), tau);
          const q = quantizeCaustics(mix);
          if (q !== shown) write(q);
        },
      }).unwrap();
      yield () => world.removeSystem(Update, 'salvage-underwater-caustics').unwrap();
      // 卸载时把材质还原到基线。
      yield () => { if (shown !== 0) write(0); };
    });
  },
};
