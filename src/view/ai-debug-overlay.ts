import type { EntityHandle } from '@forgeax/engine/ecs';
import type { Point } from '../data/ship.ts';
import { MONSTER_STATS } from '../data/arena-gallery.ts';
import type { Brain } from '../logic/monster-ai.ts';
import type { ArenaSandbox } from '../logic/monster-arena.ts';
import type { Quat } from '../logic/placement.ts';
import { SAFE_ENTER, SAFE_EXIT } from '../logic/ship-nav3d.ts';

/**
 * 实船 AI 实时调试叠层：F8 开关，或 URL 参数 ?ai-debug=1 默认开启。
 * 关闭时 draw() 第一行直接返回：不遍历怪物、不建字符串、不占实体，对正式玩法零开销。
 */
export interface AiDebugDeps<M, X> {
  box: M;
  /** 折线 / 目标点 / 进入框 / 退出框四种材质。 */
  mats: { path: X; target: X; enter: X; exit: X };
  entity(name: string, mesh: M, mats: X[], pos: Point): EntityHandle;
  transform(e: EntityHandle, pos: Point, quat?: Quat, size?: Point): void;
  remove(e: EntityHandle): void;
}

const HIDDEN: Point = [0, -200, 0];
const TINY: Point = [0.001, 0.001, 0.001];
const IDENTITY: Quat = [0, 0, 0, 1];
const BRAIN_LABEL: Record<Brain['phase'], string> = { patrol: 'Patrol', chase: 'Chase', watch: 'Watch', investigate: 'Investigate' };

function brainLabel(b: Brain): string {
  if (b.relocating) return 'Relocate';
  if (b.phase === 'patrol' && b.grace > 0) return 'Cooldown';
  return BRAIN_LABEL[b.phase];
}

/** 把 +Z 转到 dir 的四元数（dir 为单位向量）。 */
function aimZ(dir: Point): Quat {
  const w = 1 + dir[2];
  if (w < 1e-6) return [1, 0, 0, 0];
  const l = Math.hypot(-dir[1], dir[0], 0, w);
  return [-dir[1] / l, dir[0] / l, 0, w / l];
}

export function createAiDebugOverlay<M, X>(d: AiDebugDeps<M, X>) {
  let on = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('ai-debug') === '1';
  let panel: HTMLPreElement | null = null;
  let lastText = 0;
  const pools = new Map<X, EntityHandle[]>();
  const used = new Map<X, number>();

  const onKey = (e: KeyboardEvent) => {
    if (e.code !== 'F8') return;
    e.preventDefault();
    on = !on;
    if (!on) release();
  };
  if (typeof window !== 'undefined') window.addEventListener('keydown', onKey);

  function release() {
    for (const list of pools.values()) for (const e of list) d.remove(e);
    pools.clear();
    used.clear();
    panel?.remove();
    panel = null;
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

  return {
    draw(s: ArenaSandbox) {
      if (!on) return;
      const ai = s.arena.ship;
      if (!ai) return;
      used.clear();
      for (const r of ai.gallery.regions) {
        if (!r.shaft) continue;
        for (const h of [0.05, 1.5]) {
          frame(d.mats.enter, r.min, r.max, SAFE_ENTER, r.min[1] + h, 0.05);
          frame(d.mats.exit, r.min, r.max, SAFE_EXIT, r.min[1] + h, 0.025);
        }
      }
      const lines: string[] = [];
      const outside = ai.nav.outsideShip(s.position);
      lines.push(`[AI DEBUG] F8 toggle | safe: ${ai.playerSafe ? (outside ? 'SEA (outside hull)' : 'SHAFT') : 'no'} | shaft in ${SAFE_ENTER}m / out ${SAFE_EXIT}m`);
      for (const t of s.targets) {
        const m = t.monster, b = ai.brains.get(t.id);
        if (!m || !b || t.hp <= 0) continue;
        const dist = Math.hypot(t.pos[0] - s.position[0], t.pos[1] - s.position[1], t.pos[2] - s.position[2]);
        const timer = b.phase === 'watch' ? ` watch ${Math.max(0, b.countdown).toFixed(2)}s` : b.grace > 0 ? ` grace ${b.grace.toFixed(1)}s` : '';
        lines.push(`${MONSTER_STATS[b.kind].name}#${t.id} ${brainLabel(b)} | ${m.phase} | ${dist.toFixed(1)}m | wp ${b.path.length}${timer}${b.unreach > 0 ? ` unreach ${b.unreach.toFixed(1)}` : ''}`);
        let prev: Point = t.pos;
        for (const n of b.path) { segment(d.mats.path, prev, n.p, 0.04); prev = n.p; }
        if (b.path.length) marker(d.mats.target, b.path[b.path.length - 1].p, 0.2);
      }
      for (const [mat, list] of pools) for (let i = used.get(mat) ?? 0; i < list.length; i++) d.transform(list[i], HIDDEN, IDENTITY, TINY);
      const now = performance.now();
      if (now - lastText < 100) return;
      lastText = now;
      if (!panel) {
        panel = document.createElement('pre');
        panel.style.cssText = 'position:fixed;left:8px;top:8px;margin:0;padding:6px 8px;z-index:99999;pointer-events:none;'
          + 'font:12px/1.35 monospace;color:#9ef;background:rgba(0,0,0,.6);white-space:pre';
        document.body.appendChild(panel);
      }
      panel.textContent = lines.join('\n');
    },
    dispose() {
      if (typeof window !== 'undefined') window.removeEventListener('keydown', onKey);
      release();
    },
  };
}
