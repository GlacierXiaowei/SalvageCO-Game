// 沉船的画面：一个用米描述的体素模型（世界坐标，1/32 米），和 ship.ts 的碰撞盒出自同一份 SHIP 数据。
// 美术铁律 19、20：墙竖直；船是一块块木板拼的（板缝、错缝接头、两种木色交替），受过损伤（缺板、破洞）。
// 整船太大，不能一次栅格化：按 SHIP_CHUNKS 分块生成（src/logic/voxelize.ts 的 range），每块一个网格。
// 造型与细节均为实现暂定。纯 TS，不 import 引擎。
import { HATCHES, LEVELS, PROPS, SHIP, bulwarkRuns, type Prop } from './ship.ts';
import { VOXEL_UNIT, box, cyl, custom, ell, hash, torus, type Shape, type V3, type VoxelModel } from './voxel-shapes.ts';

const U = VOXEL_UNIT.standard;
const HL = SHIP.length / 2, HW = SHIP.width / 2;
const idx = (v: number) => Math.round(v / U);
const mod = (a: number, n: number) => ((a % n) + n) % n;
const h2 = (a: number, b: number) => hash(a * 12.9898 + b * 78.233);
const EPS = 1e-4;

/** 细节档位：实测三角数后定的（scripts/ship-stats.ts）。groove 为板缝是否凹进一格，否则只是一条深色线。 */
export interface ShipDetail { hullGroove: boolean; wallGroove: boolean; rivets: boolean; props: boolean }
export const SHIP_DETAIL: ShipDetail = { hullGroove: true, wallGroove: true, rivets: true, props: true };

interface PlankOptions {
  /** 木板走向的轴和墙厚的轴。 */
  run: 0 | 2; thick: 0 | 2;
  colors: readonly [string, string];
  groove: boolean;
  /** 只在这一面凹板缝（lo / hi 是墙厚方向的两个面）；另一面只画深色线。船壳外侧很少有人看，省三角形。默认两面都凹。 */
  side?: 'lo' | 'hi';
  /** 一块板的宽度和长度（格）。 */
  row?: number; joint?: number;
  carve?: (p: V3) => boolean;
}
/** 横铺的木板墙：奇偶行两种木色，行与行之间一道板缝，接头逐行错开。 */
function plankWall(min: V3, max: V3, o: PlankOptions): Shape {
  const row = o.row ?? 8, joint = o.joint ?? 80, y0 = idx(min[1]);
  const t0 = Math.ceil(min[o.thick] / U - 1e-9), t1 = Math.floor(max[o.thick] / U + 1e-9);
  return { kind: 'pattern', min, max, materialAt: p => {
    if (o.carve?.(p)) return null;
    const yi = idx(p[1]) - y0, r = Math.floor(yi / row);
    if (yi % row !== 0) {
      // 竖向接头只画一条深色线，不凹进：凹槽的侧面正对着沿墙看过去的视线，会被头灯照成一条条亮边。
      return mod(idx(p[o.run]) + r * 29, joint) !== 0 ? o.colors[r % 2] : 'wood-dark';
    }
    const ti = idx(p[o.thick]);
    return o.groove && ((ti === t0 && o.side !== 'hi') || (ti === t1 && o.side !== 'lo')) ? null : 'wood-dark';
  } };
}

/** 一层地板：木板沿船长方向铺，板缝是深色线，零星缺板（凹下两格，露出下面的深色龙骨）；舱口挖穿。 */
function plankFloor(top: number, hatches: readonly number[], wear: number): Shape {
  const topI = idx(top), z0 = idx(-HW);
  return { kind: 'pattern', min: [-HL, top - SHIP.slab, -HW], max: [HL, top, HW], materialAt: p => {
    if (Math.abs(p[2]) < SHIP.hatchHalfZ - EPS && hatches.some(h => Math.abs(p[0] - h) < SHIP.hatchHalf - EPS)) return null;
    const yi = idx(p[1]);
    if (yi < topI - 1) return 'wood-dark';
    const zi = idx(p[2]) - z0, plank = Math.floor(zi / 6), xi = idx(p[0]) + plank * 41, seg = Math.floor(xi / 96);
    if (h2(plank, seg) < wear) return null;
    if (yi < topI || zi % 6 === 0 || mod(xi, 96) === 0) return 'wood-dark';
    return h2(seg, plank) < 0.3 ? 'wood-mid' : 'teak';
  } };
}

/** 门洞：先放一圈凸出墙面一格的门框，再把洞挖穿。lo–hi 是碰撞盒里留出的那个洞（含墙厚）。 */
function doorway(lo: V3, hi: V3, thick: 0 | 2, frame: string): Shape[] {
  const wide = thick === 0 ? 2 : 0;
  const fLo = [...lo], fHi = [...hi], cLo = [...lo], cHi = [...hi];
  fLo[thick] -= U; fHi[thick] += U; fLo[wide] -= 0.125; fHi[wide] += 0.125; fHi[1] += 0.125;
  cLo[thick] -= 3 * U; cHi[thick] += 3 * U; cLo[wide] += EPS; cHi[wide] -= EPS; cLo[1] += U / 2; cHi[1] -= EPS;
  return [box(fLo as unknown as V3, fHi as unknown as V3, frame), box(cLo as unknown as V3, cHi as unknown as V3, null)];
}

/** 钢舱壁：灰漆钢板，每米一道竖缝、腰间一道横缝，墙根一条深色踢脚。 */
function steelWall(min: V3, max: V3): Shape {
  const y0 = idx(min[1]), t0 = Math.ceil(min[0] / U - 1e-9), t1 = Math.floor(max[0] / U + 1e-9);
  return { kind: 'pattern', min, max, materialAt: p => {
    const yi = idx(p[1]) - y0;
    if (yi < 6) return 'iron';
    if (mod(idx(p[2]), 32) !== 0 && yi !== 52) return 'paint-grey';
    const ti = idx(p[0]);
    return SHIP_DETAIL.wallGroove && (ti === t0 || ti === t1) ? null : 'iron';
  } };
}

// ---- 杂物 ----

/** 木箱：深色边框，六个面各凹进一块浅色板。 */
export function crate(min: V3, max: V3): Shape[] {
  const edge = 3 * U;
  const out: Shape[] = [box(min, max, 'wood-mid'),
    box([min[0] + U, min[1] + U, min[2] + U], [max[0] - U, max[1] - U, max[2] - U], 'wood-light')];
  for (const axis of [0, 1, 2]) for (const far of [false, true]) {
    const lo = min.map((v, i) => i === axis ? (far ? max[i] - U + EPS : min[i] - U) : v + edge);
    const hi = max.map((v, i) => i === axis ? (far ? max[i] + U : min[i] + U - EPS) : v - edge);
    out.push(box(lo as unknown as V3, hi as unknown as V3, null));
  }
  return out;
}
/** 木桶：竖放，两道铁箍，桶盖凹下一格。 */
function barrel(cx: number, y0: number, cz: number, r: number, h: number): Shape[] {
  const mid = y0 + h / 2;
  return [
    cyl(1, [cx, mid, cz], r, h / 2, 'wood-mid'),
    cyl(1, [cx, mid, cz], r - 0.06, h / 2, 'wood-dark'),
    cyl(1, [cx, y0 + h, cz], r - 0.06, U * 0.9, null),
    ...[0.22, 0.78].map(k => cyl(1, [cx, y0 + h * k, cz], r + U * 0.6, 0.03, 'iron')),
  ];
}
function propShapes(p: Prop): Shape[] {
  const [x0, y0, z0] = p.min, [x1, y1, z1] = p.max, cz = (z0 + z1) / 2;
  switch (p.kind) {
    case 'crates': return [
      ...crate([x0, y0, z0 + 0.1], [x0 + 0.75, y0 + 0.8, z0 + 0.85]),
      ...crate([x0 + 0.8, y0, z0 + 0.3], [x1, y0 + 0.8, z1]),
      ...crate([x0 + 0.45, y0 + 0.8 + U, z0 + 0.35], [x0 + 1.1, y1, z0 + 0.95]),
    ];
    case 'barrels': return [...barrel(x0 + 0.375, y0, cz, 0.36, y1 - y0), ...barrel(x1 - 0.375, y0, cz, 0.36, (y1 - y0) * 0.9)];
    case 'bunk': {
      const out: Shape[] = [];
      for (const x of [x0, x1 - 2 * U]) for (const z of [z0, z1 - 2 * U]) out.push(box([x, y0, z], [x + 2 * U, y1, z + 2 * U], 'iron'));
      for (const y of [y0 + 0.3, y0 + 1.0]) out.push(
        box([x0, y, z0], [x1, y + 0.08, z1], 'wood-mid'),
        box([x0 + 0.08, y + 0.08, z0 + 0.06], [x1 - 0.08, y + 0.17, z1 - 0.06], 'paint-navy'),
        box([x0 + 0.12, y + 0.17, z0 + 0.12], [x0 + 0.5, y + 0.2, z1 - 0.12], 'paper'));
      return out;
    }
    case 'table': return [
      box([x0, y1 - 0.08, z0 + 0.35], [x1, y1, z1], 'teak'),
      ...[x0 + 0.1, x1 - 0.16].flatMap(x => [z0 + 0.42, z1 - 0.12].map(z => box([x, y0, z], [x + 0.06, y1 - 0.08, z + 0.06], 'iron'))),
      box([x0 + 0.1, y0 + 0.38, z0], [x1 - 0.1, y0 + 0.45, z0 + 0.28], 'wood-mid'),
      ...[x0 + 0.2, x1 - 0.26].map(x => box([x, y0, z0 + 0.1], [x + 0.06, y0 + 0.38, z0 + 0.18], 'iron')),
      cyl(1, [x0 + 0.6, y1 + U, cz + 0.15], 0.11, U * 0.6, 'porcelain'),
      cyl(1, [x1 - 0.5, y1 + 0.05, cz + 0.25], 0.045, 0.05, 'brass'),
    ];
    case 'engine': return [
      box([x0, y0, z0 + 0.1], [x1, y0 + 0.8, z1 - 0.1], 'iron'),
      // 机座一圈黄黑警示条。
      { kind: 'pattern', min: [x0 - U, y0, z0 + 0.1 - U], max: [x1 + U, y0 + 0.12, z1 - 0.1 + U],
        materialAt: q => (mod(idx(q[0]) + idx(q[1]) + idx(q[2]), 8) < 4 ? 'hazard' : 'glove') },
      ...[0.4, 0.95, 1.5, 2.05].flatMap(dx => [
        cyl(1, [x0 + dx, y0 + 0.95, cz], 0.2, 0.15, 'paint-grey'),
        cyl(1, [x0 + dx, y0 + 1.12, cz], 0.09, 0.05, 'brass')]),
      cyl(0, [(x0 + x1) / 2, y0 + 0.92, cz + 0.32], 0.07, (x1 - x0) / 2 - 0.1, 'brass'),
      cyl(0, [x1 - 0.06, y0 + 0.5, cz], 0.45, 0.06, 'rust'),
      cyl(0, [x1 - 0.02, y0 + 0.5, cz], 0.12, 0.08, 'steel-bright'),
    ];
    case 'chains': {
      const cx = (x0 + x1) / 2, out: Shape[] = [ell([cx, y0, cz], [(x1 - x0) / 2, y1 - y0 - 0.1, (z1 - z0) / 2], 'iron')];
      for (let i = 0; i < 9; i++) {
        const a = i * 2.4, r = 0.15 + 0.38 * hash(i + 3), lx = cx + Math.cos(a) * r, lz = cz + Math.sin(a) * r * 0.8;
        const ly = y0 + (y1 - y0 - 0.1) * Math.sqrt(Math.max(0, 1 - (r / 0.75) ** 2)) + 0.02;
        out.push(torus(i % 2 ? 0 : 1, [lx, ly, lz], 0.1, 0.03, i % 3 ? 'steel-bright' : 'rust'));
      }
      return out;
    }
    case 'desk': return [
      box([x0 + 0.05, y0, z0 + 0.05], [x1 - 0.05, y1 - 0.06, z1 - 0.05], 'wood-mid'),
      box([x0 + 0.5, y0, z0 - U], [x1 - 0.5, y1 - 0.2, z1 - 0.3], null),
      box([x0, y1 - 0.06, z0], [x1, y1, z1], 'teak'),
      ...[x0 + 0.27, x1 - 0.27].flatMap(x => [0.2, 0.45].map(dy => box([x - 0.06, y0 + dy, z0 + 0.05 - U], [x + 0.06, y0 + dy + 0.03, z0 + 0.05], 'brass'))),
      box([x0 + 0.35, y1, z0 + 0.2], [x0 + 0.95, y1 + U, z1 - 0.15], 'paper'),
      cyl(1, [x1 - 0.3, y1 + 0.06, cz], 0.06, 0.06, 'brass'),
    ];
    case 'mast': {
      const cx = (x0 + x1) / 2;
      return [
        cyl(1, [cx, (y0 + y1) / 2, cz], 0.28, (y1 - y0) / 2, 'wood-mid'),
        ...[0.15, 1.2, 2.2].map(dy => cyl(1, [cx, y0 + dy, cz], 0.28 + U * 0.6, 0.05, 'iron')),
        // 断口：顶上参差不齐。
        custom([x0, y1 - 0.6, z0], [x1, y1 + U, z1], q => q[1] > y1 - 0.6 * hash(idx(q[0]) * 5.3 + idx(q[2]) * 1.7), null),
      ];
    }
    case 'winch': {
      const cx = (x0 + x1) / 2;
      return [
        box([x0, y0, z0], [x1, y0 + 0.12, z1], 'iron'),
        ...[x0 + 0.1, x1 - 0.2].map(x => box([x, y0, z0 + 0.15], [x + 0.1, y1, z1 - 0.15], 'iron')),
        cyl(0, [cx, y0 + 0.5, cz], 0.3, (x1 - x0) / 2 - 0.2, 'rust'),
        cyl(0, [cx, y0 + 0.5, cz], 0.33, 0.3, 'paper'),
        cyl(0, [x1 - 0.05, y0 + 0.5, cz], 0.2, 0.05, 'brass'),
      ];
    }
  }
}

/** 整艘沉船的形状（世界坐标）。后写的盖过先写的。 */
export function shipModel(detail: ShipDetail = SHIP_DETAIL): VoxelModel {
  const shapes: Shape[] = [];
  const { hull, wall, partition, aisle, doorHalf, doorHeight, slab } = SHIP;
  const wood = ['teak', 'wood-mid'] as const;
  const y0 = SHIP.seabed, y1 = SHIP.deck;
  // 船壳。左舷在 2 号货舱有一个破洞：边缘按 1/8 米的块参差，洞口只比碰撞盒留的洞大，不会更小。
  const [hx, hy] = SHIP.hole, [hw, hh] = SHIP.holeHalf;
  const breach = (p: V3): boolean => {
    const jag = 0.35 * hash(Math.floor(p[0] * 8) * 7.3 + Math.floor(p[1] * 8) * 3.1);
    return Math.abs(p[0] - hx) < hw + jag && p[1] < hy + hh + jag;
  };
  shapes.push(
    plankWall([-HL, y0, -HW], [HL, y1, -HW + hull], { run: 0, thick: 2, colors: wood, groove: detail.hullGroove, side: 'hi', carve: breach }),
    plankWall([-HL, y0, HW - hull], [HL, y1, HW], { run: 0, thick: 2, colors: wood, groove: detail.hullGroove, side: 'lo' }),
    plankWall([-HL, y0, -HW], [-HL + hull, y1, HW], { run: 2, thick: 0, colors: wood, groove: detail.hullGroove, side: 'hi' }),
    plankWall([HL - hull, y0, -HW], [HL, y1, HW], { run: 2, thick: 0, colors: wood, groove: detail.hullGroove, side: 'lo' }),
  );
  // 钢肋：每 4 米一根，贴在船壳内侧，上面一排铆钉。有横舱壁的地方不放。
  for (let x = -36; x <= 36; x += 4) {
    if ((SHIP.bulkheads as readonly number[]).includes(x)) continue;
    for (const s of [-1, 1]) {
      const face = s * (HW - hull), tip = s * (HW - hull - 2 * U);
      shapes.push(box([x - 2 * U, SHIP.bottom, Math.min(face, tip)], [x + 2 * U, y1 - slab, Math.max(face, tip)], 'iron'));
      if (detail.rivets) for (let y = SHIP.bottom + 0.5; y < y1 - slab - 0.2; y += 0.5) {
        const z = s * (HW - hull - 3 * U);
        shapes.push(box([x - U / 4, y - U / 4, z - U / 4], [x + U / 4, y + U / 4, z + U / 4], 'steel-bright'));
      }
    }
  }
  // 三层地板。甲板风化得最厉害，缺板最多。
  shapes.push(plankFloor(SHIP.bottom, [], 0.012), plankFloor(SHIP.middle, HATCHES.middle, 0.012), plankFloor(SHIP.deck, HATCHES.deck, 0.03));
  // 天花板下的横梁：每 4 米一根，避开舱口。
  for (const [top, hatches] of [[SHIP.deck, HATCHES.deck], [SHIP.middle, HATCHES.middle]] as const) {
    for (let x = -38; x <= 38; x += 4) {
      if (hatches.some(h => Math.abs(x - h) < SHIP.hatchHalf + 0.3)) continue;
      shapes.push(box([x - 2 * U, top - slab - 0.125, -HW + hull], [x + 2 * U, top - slab - U / 2, HW - hull], 'wood-mid'));
    }
  }
  // 舱口围板：一圈矮铁框。
  for (const [top, hatches] of [[SHIP.deck, HATCHES.deck], [SHIP.middle, HATCHES.middle]] as const) for (const h of hatches) {
    shapes.push(
      box([h - SHIP.hatchHalf - 0.09, top + U / 2, -SHIP.hatchHalfZ - 0.09], [h + SHIP.hatchHalf + 0.09, top + 0.09, SHIP.hatchHalfZ + 0.09], 'iron'),
      box([h - SHIP.hatchHalf + EPS, top - slab - 0.2, -SHIP.hatchHalfZ + EPS], [h + SHIP.hatchHalf - EPS, top + 0.2, SHIP.hatchHalfZ - EPS], null));
  }
  for (const { floor: f, ceiling: c } of LEVELS) {
    // 横舱壁（钢）和走廊上的门洞。
    for (const x of SHIP.bulkheads.slice(1, -1)) {
      shapes.push(steelWall([x - wall / 2, f, -HW + hull], [x + wall / 2, c, HW - hull]),
        ...doorway([x - wall / 2, f, -doorHalf], [x + wall / 2, f + doorHeight, doorHalf], 0, 'iron'));
    }
    // 走廊两侧的木隔墙，每个舱室在中点开门。中段没有隔墙。
    for (let i = 1; i < SHIP.bulkheads.length; i++) {
      const a = SHIP.bulkheads[i - 1], b = SHIP.bulkheads[i], mid = (a + b) / 2;
      if (a < 0 && b > 0) continue;
      for (const z of [-aisle, aisle]) {
        shapes.push(plankWall([a, f, z - partition / 2], [b, c, z + partition / 2],
          { run: 0, thick: 2, colors: ['wood-mid', 'wood-light'], groove: detail.wallGroove }),
        ...doorway([mid - doorHalf, f, z - partition / 2], [mid + doorHalf, f + doorHeight, z + partition / 2], 2, 'wood-dark'));
      }
    }
  }
  // 舷墙：三行木板，顶上一条压顶木。
  const top = y1 + SHIP.bulwark;
  const rail = (min: V3, max: V3, run: 0 | 2) => {
    const thick = run === 0 ? 2 : 0, capLo = [...min], capHi = [...max];
    capLo[thick] -= U; capHi[thick] += U; capLo[1] = max[1] - 2 * U;
    shapes.push(plankWall(min, max, { run, thick, colors: wood, groove: detail.hullGroove }),
      box(capLo as unknown as V3, capHi as unknown as V3, 'wood-light'));
  };
  for (const [a, b] of bulwarkRuns('port')) rail([a, y1, -HW], [b, top, -HW + wall], 0);
  for (const [a, b] of bulwarkRuns('star')) rail([a, y1, HW - wall], [b, top, HW], 0);
  rail([-HL, y1, -HW], [-HL + wall, top, HW], 2);
  rail([HL - wall, y1, -HW], [HL, top, HW], 2);
  // 教学安全屋沿用驾驶楼的墙体、舱窗和出挑屋顶。
  const { x0, x1, halfZ, height, doorHalf: bd } = SHIP.bridge, roof = y1 + height;
  const painted = (min: V3, max: V3, insideFace: (p: V3) => boolean): Shape => {
    const base = idx(min[1]);
    return { kind: 'pattern', min, max, materialAt: p => {
      if (insideFace(p)) return 'med-green';
      const yi = idx(p[1]) - base;
      return yi < 20 ? 'paint-navy' : yi < 23 ? 'brass' : 'paint-white';
    } };
  };
  const innerZ = halfZ - partition;
  shapes.push(
    painted([x1 - partition, y1, -halfZ], [x1, roof, halfZ], p => p[0] === x1 - partition && Math.abs(p[2]) <= innerZ),
    painted([x0, y1, -halfZ], [x0 + partition, roof, halfZ], p => p[0] === x0 + partition && Math.abs(p[2]) <= innerZ),
  );
  for (const s of [-1, 1]) {
    const zA = s > 0 ? halfZ - partition : -halfZ, zB = s > 0 ? halfZ : -halfZ + partition, zc = (zA + zB) / 2;
    shapes.push(painted([x0, y1, zA], [x1, roof, zB],
      p => p[2] === s * innerZ && p[0] >= x0 + partition && p[0] <= x1 - partition));
    for (const x of [32, 34, 36]) shapes.push(
      cyl(2, [x, y1 + 1.6, zc], 0.28, partition / 2 + U, 'brass'), cyl(2, [x, y1 + 1.6, zc], 0.19, partition, null));
    // 正面的窗：灰框，挖穿。
    const wA = s > 0 ? 1.25 : -2.75, wB = s > 0 ? 2.75 : -1.25;
    shapes.push(box([x0 - U, y1 + 1.1, wA - 0.1], [x0 + partition + U, y1 + 2.2, wB + 0.1], 'paint-grey'),
      box([x0 - 3 * U, y1 + 1.2, wA], [x0 + partition + 3 * U, y1 + 2.1, wB], null));
  }
  shapes.push(...doorway([x0, y1, -bd], [x0 + partition, y1 + doorHeight, bd], 0, 'paint-grey'),
    box([x0 - 0.15, roof, -halfZ - 0.15], [x1 + 0.15, roof + slab, halfZ + 0.15], 'paint-grey'),
    box([x0 - 0.15, roof, -halfZ - 0.15], [x1 + 0.15, roof + 2 * U, halfZ + 0.15], 'paint-navy'));
  if (detail.props) for (const p of PROPS) shapes.push(...propShapes(p));
  return { id: 'wreck', unit: U, pedestal: false, role: 'scenery', shapes };
}

/** 一块的格子下标范围：半开区间 [lo, hi)。第 k 格的中心在 k × unit。 */
export type ShipBand = 'low' | 'mid' | 'top';
export type ShipHalf = 'bow' | 'stern';
/** 这一块的网格在哪个 Pack 里（assets/shared/asset-refs.ts 的 PACKAGE_IDS 的键）。 */
export const wreckPackKey = (c: { band: ShipBand; half: ShipHalf }) => `wreck-${c.band}-${c.half}` as const;
export interface ShipChunk { id: string; band: ShipBand; half: ShipHalf; lo: readonly [number, number, number]; hi: readonly [number, number, number] }
/**
 * 分块：沿船长每 8 米一段，高度按三层切（第 3 层连底板、第 2 层连中层地板、甲板及以上），宽度不切。
 * 10 × 3 = 30 块，每块最多 1700 万格（一格一个字节，生成完就丢）。
 */
export const SHIP_CHUNKS: readonly ShipChunk[] = (() => {
  const out: ShipChunk[] = [];
  const cut = (y: number) => idx(y) - 4;
  const bands: [ShipBand, number, number][] = [['low', idx(SHIP.seabed) - 2, cut(SHIP.middle - SHIP.slab)],
    ['mid', cut(SHIP.middle - SHIP.slab), cut(SHIP.deck - SHIP.slab)], ['top', cut(SHIP.deck - SHIP.slab), idx(SHIP.deck + 3.6)]];
  const span = 256, first = idx(-HL), pieces = Math.ceil(idx(SHIP.length) / span);
  for (let i = 0; i < pieces; i++) for (const [name, a, b] of bands) {
    out.push({ id: `${String(i).padStart(2, '0')}-${name}`, band: name, half: i < pieces / 2 ? 'bow' : 'stern',
      lo: [i === 0 ? first - 16 : first + i * span, a, idx(-HW) - 16], hi: [i === pieces - 1 ? first + pieces * span + 16 : first + (i + 1) * span, b, idx(HW) + 16] });
  }
  return out;
})();
