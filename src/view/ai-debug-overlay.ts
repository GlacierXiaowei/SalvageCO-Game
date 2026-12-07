import type { EntityHandle } from '@forgeax/engine/ecs';
import type { Face } from '../data/arena-ship-gallery.ts';
import type { Point } from '../data/ship.ts';
import type { ArenaSandbox } from '../logic/monster-arena.ts';
import type { Quat } from '../logic/placement.ts';
import { SAFE_ENTER, SAFE_EXIT } from '../logic/ship-nav3d.ts';

/**
 * 实船 AI 实时调试叠层（兼容天工 Worker，零 DOM / window 依赖）：
 * 开关状态由 player.ts 通过原生键盘 F8 与 ?ai-debug=1 写入 ArenaState.debug；
 * 文字摘要由 monster-arena.ts 的 arenaHud 直接通过现有左上角 HUD 通道输出。
 * 关闭时 draw() 首行直接返回并释放全部实体，对正式玩法零开销。
 */
export interface AiDebugDeps<M, X> {
  box: M;
  /** 折线 / 目标点 / 梯井进入框 / 梯井退出框 / 当前舱室可爬墙面边框五种材质。 */
  mats: { path: X; target: X; enter: X; exit: X; face: X };
  entity(name: string, mesh: M, mats: X[], pos: Point): EntityHandle;
  transform(e: EntityHandle, pos: Point, quat?: Quat, size?: Point): void;
  remove(e: EntityHandle): void;
}

const HIDDEN: Point = [0, -200, 0];
const TINY: Point = [0.001, 0.001, 0.001];
const IDENTITY: Quat = [0, 0, 0, 1];

/** 把 +Z 转到 dir 的四元数（dir 为单位向量）。 */
function aimZ(dir: Point): Quat {
  const w = 1 + dir[2];
  if (w < 1e-6) return [1, 0, 0, 0];
  const l = Math.hypot(-dir[1], dir[0], 0, w);
  return [-dir[1] / l, dir[0] / l, 0, w / l];
}

export function createAiDebugOverlay<M, X>(d: AiDebugDeps<M, X>) {
  let active = false;
  const pools = new Map<X, EntityHandle[]>();
  const used = new Map<X, number>();

  function release() {
    for (const list of pools.values()) for (const e of list) d.remove(e);
    pools.clear();
    used.clear();
    active = false;
  }

  function cuboid(mat: X, center: Point, size: Point, quat: Quat = IDENTITY) {
    const list = pools.get(mat) ?? [];
    pools.set(mat, list);
    const i = used.get(mat) ?? 0;
    used.set(mat, i + 1);
    if (i >= list.length) list.push(d.entity('ai-debug-' + list.length, d.box, [mat], center));
    d.transform(list[i], center, quat, size);
  }
  function segment(mat: X, a: Point, b: Point, w: number) {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2], len = Math.hypot(dx, dy, dz);
    if (len < 1e-4) return;
    cuboid(mat, [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2], [w, w, len], aimZ([dx / len, dy / len, dz / len]));
  }
  function marker(mat: X, at: Point, size: number) { cuboid(mat, at, [size, size, size]); }
  function frame(mat: X, min: Point, max: Point, inset: number, y: number, w: number) {
    const x0 = min[0] + inset, x1 = max[0] - inset, z0 = min[2] + inset, z1 = max[2] - inset;
    if (x1 <= x0 || z1 <= z0) return;
    segment(mat, [x0, y, z0], [x1, y, z0], w);
    segment(mat, [x1, y, z0], [x1, y, z1], w);
    segment(mat, [x1, y, z1], [x0, y, z1], w);
    segment(mat, [x0, y, z1], [x0, y, z0], w);
  }
  function faceFrame(mat: X, f: Face, w: number) {
    const plane = f.at + f.sign * 0.03;
    const pt = (lat: number, y: number): Point => f.axis === 0 ? [plane, y, lat] : [lat, y, plane];
    const bl = pt(f.span[0], f.bottom), br = pt(f.span[1], f.bottom);
    const tr = pt(f.span[1], f.top), tl = pt(f.span[0], f.top);
    segment(mat, bl, br, w);
    segment(mat, br, tr, w);
    segment(mat, tr, tl, w);
    segment(mat, tl, bl, w);
  }

  return {
    draw(s: ArenaSandbox) {
      if (!s.arena.debug || !s.arena.ship) {
        if (active) release();
        return;
      }
      active = true;
      const ai = s.arena.ship;
      used.clear();
      for (const r of ai.gallery.regions) {
        if (!r.shaft) continue;
        for (const h of [0.05, 1.5]) {
          frame(d.mats.enter, r.min, r.max, SAFE_ENTER, r.min[1] + h, 0.05);
          frame(d.mats.exit, r.min, r.max, SAFE_EXIT, r.min[1] + h, 0.025);
        }
      }
      const here = ai.nav.region(s.position);
      if (here) {
        for (const f of ai.gallery.surfaces) {
          if (f.region === here.id) faceFrame(d.mats.face, f, 0.035);
        }
      }
      for (const t of s.targets) {
        const m = t.monster, b = ai.brains.get(t.id);
        if (!m || !b || t.hp <= 0) continue;
        let prev: Point = t.pos;
        for (const n of b.path) { segment(d.mats.path, prev, n.p, 0.04); prev = n.p; }
        if (b.path.length) marker(d.mats.target, b.path[b.path.length - 1].p, 0.2);
      }
      for (const [mat, list] of pools) for (let i = used.get(mat) ?? 0; i < list.length; i++) d.transform(list[i], HIDDEN, IDENTITY, TINY);
    },
    dispose() {
      release();
    },
  };
}
