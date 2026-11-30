// 美术定稿用的体素样张（第二轮，2026-11-11）。不替换游戏里现有的模型，只在预览场景里出现。
// 精度（负责人 11-11 11:20）：物品用第一轮最细的一档（1/32 米），特殊情况再细（宝箱、小件、第一人称武器用 1/64 米）。
// 每个模型用米为单位的几何体描述，再按自己的体素边长栅格化（src/logic/voxelize.ts）。后写的形状盖过先写的。
// 颜色只用 palette.ts 里的名字。模型正前方为 -Z，原点在底面中心。尺寸与造型均为实现暂定。

import { VOXEL_UNIT, box, cbox, custom, curve, cyl, ell, hash, lathe, mirrorX, near, rbox, relief, rod, spike, torus,
  type ModelLight, type Shape, type V3, type VoxelModel } from './voxel-shapes.ts';
export * from './voxel-shapes.ts';

// ---- 宝箱 ----

/** 华丽宝箱的一套配色：参数化派生（铁律 17），同一个造型换材质就是另一个品质。 */
export interface ChestLook { frame: string; frameDeep: string; panel: string; inlay: string; seam: string; gem: string; crystals: boolean }
export const GOLD_CHEST: ChestLook = { frame: 'gold-bright', frameDeep: 'gold-deep', panel: 'enamel-blue', inlay: 'glow-blue', seam: 'glow-gold', gem: 'glow-blue', crystals: false };
export const CURSED_CHEST: ChestLook = { frame: 'brass', frameDeep: 'wood-dark', panel: 'enamel-purple', inlay: 'amethyst', seam: 'amethyst', gem: 'amethyst', crystals: true };

/**
 * 华丽宝箱（参考负责人 11-11 给的图）：金属框、四角立柱嵌发光条、正面三块面板（中间釉面圆徽，两侧浮雕），
 * 倒角箱盖带内凹釉面板，箱盖与箱体之间一道发光的缝。被诅咒的配色在箱盖上长出晶体。
 */
export function ornateChest(id: string, look: ChestLook): VoxelModel {
  const { frame, frameDeep, panel, inlay, seam, gem } = look;
  const W = 0.45, D = 0.29, top = 0.5, lidTop = 0.74, u = VOXEL_UNIT.detail;
  const shapes: Shape[] = [
    cbox([-W - 0.02, 0, -D - 0.02], [W + 0.02, 0.06, D + 0.02], 0.02, frameDeep),
    box([-W + 0.03, 0.06, -D + 0.03], [W - 0.03, top, D - 0.03], frameDeep),
    // 上下两道横框绕箱体一圈，凸出箱体一层。
    cbox([-W, 0.06, -D], [W, 0.12, D], 0.01, frame),
    cbox([-W, top - 0.06, -D], [W, top, D], 0.01, frame),
  ];
  // 四角立柱，正面和侧面各嵌一条发光条（先填发光色，再把外面一格挖掉，发光条就凹在立柱里）。
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx * (W - 0.035), z = sz * (D - 0.035);
    shapes.push(cbox([x - 0.045, 0.06, z - 0.045], [x + 0.045, top, z + 0.045], 0.015, frame));
    shapes.push(box([x - 0.012, 0.16, sz * D - 0.02], [x + 0.012, top - 0.1, sz * D + 0.02], inlay));
    shapes.push(box([x - 0.012, 0.16, sz * (D + 0.01) - u / 2], [x + 0.012, top - 0.1, sz * (D + 0.02)], null));
    shapes.push(box([sx * W - 0.02, 0.16, z - 0.012], [sx * W + 0.02, top - 0.1, z + 0.012], inlay));
    shapes.push(box([sx * (W + 0.01) - u / 2, 0.16, z - 0.012], [sx * (W + 0.02), top - 0.1, z + 0.012], null));
  }
  // 正面与背面：两根竖框把箱体分成三块面板。
  for (const x of [-0.15, 0.15]) shapes.push(cbox([x - 0.025, 0.12, -D], [x + 0.025, top - 0.06, D], 0.008, frame));
  // 中间面板：釉面，比箱体凸一层、比框凹一层。
  shapes.push(box([-0.125, 0.12, -D + 0.015], [0.125, top - 0.06, D - 0.015], panel));
  // 两侧面板：深色底上的浮雕，一圈边框、一个菱形、四角的卷草。
  const scroll = (a: number, b: number) => {
    const [hu, hv] = [0.1, 0.13];
    const border = Math.max(Math.abs(a) / hu, Math.abs(b) / hv);
    if (border > 0.88 && border <= 1) return true;
    const diamond = Math.abs(a) / 0.07 + Math.abs(b) / 0.1;
    if (near(diamond, 1, 0.22) || diamond < 0.25) return true;
    const ca = Math.abs(a) - hu * 0.62, cb = Math.abs(b) - hv * 0.62;
    return near(Math.hypot(ca, cb), 0.022, 0.012) && (ca * Math.sign(a || 1) > 0 || cb > 0);
  };
  for (const sz of [-1, 1]) for (const sx of [-1, 1]) {
    const cx = sx * 0.285;
    shapes.push(relief([cx - 0.105, 0.125, sz * D - 0.012], [cx + 0.105, top - 0.065, sz * D + 0.012], [0, 1], scroll, frame));
  }
  // 侧面：釉面板和一个铜拉环。
  for (const sx of [-1, 1]) {
    shapes.push(box([sx * W - 0.015, 0.12, -0.2], [sx * W + 0.015, top - 0.06, 0.2], panel));
    shapes.push(...[box([sx * (W + 0.005), 0.25, -0.05], [sx * (W + 0.02), 0.33, 0.05], frame)]);
    shapes.push(torus(2, [sx * (W + 0.035), 0.24, 0], 0.045, 0.009, frame, a => Math.sin(a) < 0.3));
  }
  // 正面圆徽：外圈金环、里面釉面，中心一颗宝石，四方尖角。背面只有金环。
  const my = 0.29;
  for (const sz of [-1, 1]) {
    const z = sz * (D + 0.005);
    shapes.push(cyl(2, [0, my, z], 0.09, 0.012, frame));
    shapes.push(cyl(2, [0, my, sz * (D + 0.01)], 0.07, 0.012, null));
    shapes.push(cyl(2, [0, my, sz * (D - 0.005)], 0.072, 0.008, panel));
    if (sz < 0) {
      shapes.push(relief([-0.07, my - 0.07, -D - 0.012], [0.07, my + 0.07, -D + 0.002], [0, 1], (a, b) =>
        Math.abs(a) / 0.065 + Math.abs(b) / 0.016 <= 1 || Math.abs(a) / 0.016 + Math.abs(b) / 0.065 <= 1, frame));
      shapes.push(ell([0, my, -D - 0.008], [0.024, 0.024, 0.02], gem));
    }
  }
  // 箱盖：倒角的箱体，顶面凹下一块釉面，釉面上一个金色菱形纹。
  shapes.push(
    cbox([-W + 0.005, top, -D + 0.005], [W - 0.005, lidTop, D - 0.005], 0.06, frameDeep),
    cbox([-W - 0.005, top, -D - 0.005], [W + 0.005, top + 0.06, D + 0.005], 0.012, frame),
    box([-W + 0.09, lidTop - 0.025, -D + 0.08], [W - 0.09, lidTop + 0.01, D - 0.08], null),
    box([-W + 0.09, lidTop - 0.04, -D + 0.08], [W - 0.09, lidTop - 0.025, D - 0.08], panel),
    relief([-W + 0.09, lidTop - 0.04, -D + 0.08], [W - 0.09, lidTop - 0.01, D - 0.08], [0, 2], (a, b) => {
      const k = Math.abs(a) / 0.3 + Math.abs(b) / 0.16;
      return near(k, 1, 0.12) || near(k, 0.55, 0.12) || k < 0.12;
    }, frame),
    // 箱盖斜面上的四条金棱：从顶面角落斜向箱盖底边的角。
    ...[-1, 1].flatMap(sx => [-1, 1].map(sz =>
      rod([sx * (W - 0.065), lidTop - 0.008, sz * (D - 0.065)], [sx * (W - 0.01), top + 0.065, sz * (D - 0.01)], 0.013, frame))),
  );
  // 箱缝：箱体顶框和箱盖底框之间挖一层，里面一层发光。
  shapes.push(
    box([-W - 0.03, top - 0.002, -D - 0.03], [W + 0.03, top + u - 0.002, D + 0.03], null),
    box([-W + 0.04, top - 0.002, -D + 0.04], [W - 0.04, top + u - 0.002, D - 0.04], seam),
  );
  // 锁：从箱盖垂下来的锁扣板，中间一个钥匙孔。
  shapes.push(
    cbox([-0.04, top - 0.1, -D - 0.025], [0.04, top + 0.08, -D - 0.005], 0.012, frame),
    box([-0.008, top - 0.07, -D - 0.03], [0.008, top - 0.03, -D - 0.015], 'iron'),
  );
  if (look.crystals) {
    // 被诅咒的宝箱：箱盖角上长出发光的晶体簇。
    for (const [x, z, h, lean] of [[-0.36, -0.2, 0.22, -0.4], [-0.3, -0.24, 0.13, 0.3], [0.37, 0.18, 0.18, 0.5], [0.33, 0.24, 0.1, -0.2], [-0.38, 0.22, 0.12, 0.1]] as const) {
      const base: V3 = [x, lidTop - 0.03, z];
      shapes.push(spike(base, [x + lean * h * 0.4, lidTop - 0.03 + h, z + lean * h * 0.25], 0.03 * (h / 0.2 + 0.4), 0.004, gem));
    }
  }
  // 前面宝石和箱缝照亮箱子正面与脚下；晶体照亮箱盖。
  const lights: ModelLight[] = [
    { at: [0, my - 0.1, -D - 0.4], color: gem, intensity: 0.15, range: 1.6 },
    { at: [0, top, -D - 0.2], color: seam, intensity: 0.25, range: 1.4 },
    ...(look.crystals ? [{ at: [0, lidTop + 0.18, 0] as V3, color: gem, intensity: 0.8, range: 2.5 }] : []),
  ];
  return { id, unit: VOXEL_UNIT.detail, pedestal: false, role: 'interactive', shapes, lights };
}

/**
 * 斑驳的深海宝箱：深色木板拼的箱体（板缝是凹槽），铁包角和铁箍上铆钉，正面两块编织纹浮雕，
 * 中间一个铁圆盘挂着拉环。
 */
export function carvedChest(seam = 'glow-gold', id = 'chest-carved'): VoxelModel {
  const W = 0.4, D = 0.26, top = 0.42, lidTop = 0.6, u = VOXEL_UNIT.detail;
  const shapes: Shape[] = [
    box([-W, 0, -D], [W, top, D], 'wood-mid'),
    // 木板：每 0.1 米一道横向凹槽，槽底是更深的木色。
    custom([-W, 0, -D], [W, top, D], ([x, y, z]) =>
      near((y % 0.1 + 0.1) % 0.1, 0, u * 1.2) && y > 0.02 && (Math.abs(x) > W - u * 1.5 || Math.abs(z) > D - u * 1.5), null),
    box([-W + u, 0, -D + u], [W - u, top, D - u], 'wood-dark'),
  ];
  // 铁包角与上下铁箍，铜铆钉每 0.06 米一颗。
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) shapes.push(
    box([Math.min(sx * (W + 0.008), sx * (W - 0.05)), 0, Math.min(sz * (D + 0.008), sz * (D - 0.05))],
      [Math.max(sx * (W + 0.008), sx * (W - 0.05)), top, Math.max(sz * (D + 0.008), sz * (D - 0.05))], 'iron'));
  for (const y of [0.03, top - 0.03]) shapes.push(box([-W - 0.008, y - 0.025, -D - 0.008], [W + 0.008, y + 0.025, D + 0.008], 'iron'));
  for (const sz of [-1, 1]) for (let x = -W + 0.06; x <= W - 0.05; x += 0.06) for (const y of [0.03, top - 0.03])
    shapes.push(box([x - 0.008, y - 0.008, sz * (D + 0.016) - 0.008], [x + 0.008, y + 0.008, sz * (D + 0.016) + 0.008], 'brass'));
  // 正面编织纹：凹下一层的深色框里，两组斜线交织。
  const weave = (a: number, b: number) => {
    if (Math.max(Math.abs(a) / 0.085, Math.abs(b) / 0.12) > 0.9) return true;
    const p = 0.06, w = 0.014;
    const m = (t: number) => ((t % p) + p) % p;
    return Math.abs(m(a + b) - p / 2) < w || Math.abs(m(a - b) - p / 2) < w;
  };
  for (const x of [-0.25, 0.25]) shapes.push(
    box([x - 0.095, 0.08, -D - 0.002], [x + 0.095, top - 0.08, -D + u], 'wood-dark'),
    relief([x - 0.095, 0.08, -D - 0.002], [x + 0.095, top - 0.08, -D + 0.004], [0, 1], weave, 'wood-light'),
  );
  // 铁圆盘和拉环
  shapes.push(
    cyl(2, [0, 0.22, -D - 0.008], 0.075, 0.01, 'iron'),
    torus(2, [0, 0.22, -D - 0.012], 0.06, 0.006, 'brass'),
    ell([0, 0.27, -D - 0.022], [0.022, 0.016, 0.016], 'brass'),
    torus(2, [0, 0.2, -D - 0.03], 0.055, 0.009, 'brass', a => Math.sin(a) < 0.55),
  );
  // 箱盖：倒角、木板沿 X 方向，四周一圈铁边。
  shapes.push(
    cbox([-W, top, -D], [W, lidTop, D], 0.05, 'wood-mid'),
    custom([-W, top, -D], [W, lidTop, D], ([x, y, z]) => near((z % 0.087 + 0.087) % 0.087, 0, u * 1.2) && y > lidTop - u * 4, null),
    cbox([-W - 0.008, top, -D - 0.008], [W + 0.008, top + 0.04, D + 0.008], 0.008, 'iron'),
    ...[-0.25, 0.25].map(x => box([x - 0.025, top, -D - 0.006], [x + 0.025, lidTop + 0.004, D + 0.006], 'iron')),
    box([-W - 0.03, top - 0.002, -D - 0.03], [W + 0.03, top + u - 0.002, D + 0.03], null),
    box([-W + 0.04, top - 0.002, -D + 0.04], [W - 0.04, top + u - 0.002, D - 0.04], seam),
  );
  return { id, unit: VOXEL_UNIT.detail, pedestal: false, role: 'interactive', shapes,
    lights: [{ at: [0, top, -D - 0.2], color: seam, intensity: 0.25, range: 1.4 }] };
}

// ---- 怪物 ----

/**
 * 鮟鱇（GDD §12.4）：湿润的深色皮肤、偏浅的腹部、地包天的大嘴和参差的长牙、带光泽的眼睛、
 * 带鳍条的鳍，头顶弯杆挑一盏诱饵灯。
 */
export function angler(lure = 'glow-gold', id = 'angler'): VoxelModel {
  const skin = 'angler-skin', fin = 'angler-fin';
  const head = (p: V3) => ((p[0]) / 0.46) ** 2 + ((p[1] - 0.5) / 0.4) ** 2 + ((p[2] + 0.02) / 0.5) ** 2 <= 1;
  const body = (p: V3) => ((p[0]) / 0.3) ** 2 + ((p[1] - 0.52) / 0.3) ** 2 + ((p[2] - 0.42) / 0.42) ** 2 <= 1;
  const shapes: Shape[] = [
    custom([-0.46, 0.1, -0.52], [0.46, 0.9, 0.84], p => head(p) || body(p), skin),
    // 腹部：下半身偏浅。
    custom([-0.46, 0.1, -0.52], [0.46, 0.36, 0.84], p => (head(p) || body(p)) && p[1] < 0.34 - 0.05 * Math.max(0, p[2]), 'angler-belly'),
    // 下颌前突（地包天）：一个压扁的椭球，下半边是腹部色。
    ell([0, 0.3, -0.3], [0.42, 0.14, 0.4], skin),
    custom([-0.42, 0.16, -0.7], [0.42, 0.27, 0.1], ([x, y, z]) => (x / 0.42) ** 2 + ((y - 0.3) / 0.14) ** 2 + ((z + 0.3) / 0.4) ** 2 <= 1, 'angler-belly'),
    // 口腔：先填一个暗红的椭球，再从前面挖开一个稍小的。
    ell([0, 0.43, -0.36], [0.36, 0.13, 0.32], 'angler-mouth'),
    custom([-0.34, 0.33, -0.8], [0.34, 0.53, -0.3], ([x, y, z]) => (x / 0.32) ** 2 + ((y - 0.43) / 0.095) ** 2 + ((z + 0.62) / 0.3) ** 2 <= 1, null),
  ];
  // 上下两排长短不一的尖牙，往嘴里斜。
  for (let i = 0; i < 9; i++) {
    const x = -0.28 + i * 0.07, len = 0.07 + 0.06 * hash(i);
    shapes.push(spike([x, 0.53, -0.5 + Math.abs(x) * 0.45], [x * 0.95, 0.53 - len, -0.46 + Math.abs(x) * 0.45], 0.014, 0.003, 'tooth'));
  }
  for (let i = 0; i < 8; i++) {
    const x = -0.25 + i * 0.07 + 0.035, len = 0.08 + 0.07 * hash(i + 20);
    shapes.push(spike([x, 0.39, -0.62 + Math.abs(x) * 0.6], [x * 0.95, 0.39 + len, -0.56 + Math.abs(x) * 0.6], 0.015, 0.003, 'tooth'));
  }
  // 眼睛：黄褐色的眼圈、黑色瞳孔。
  shapes.push(...mirrorX(ell([0.27, 0.72, -0.26], [0.09, 0.08, 0.08], 'eye-ring')));
  shapes.push(...mirrorX(ell([0.31, 0.74, -0.29], [0.055, 0.05, 0.05], 'eye')));
  // 皮肤上的瘤：让轮廓不那么光滑。
  for (let i = 0; i < 12; i++) {
    const a = hash(i + 40) * Math.PI * 2, b = 0.2 + hash(i + 60) * 0.9;
    const p: V3 = [Math.cos(a) * Math.sin(b) * 0.44, 0.5 + Math.cos(b) * 0.38, -0.05 + Math.sin(a) * Math.sin(b) * 0.46];
    if (p[2] < -0.3 && p[1] < 0.6) continue;
    shapes.push(ell(p, [0.035, 0.03, 0.035], skin));
  }
  // 胸鳍：鳍膜加三根鳍条。
  shapes.push(...mirrorX(custom([0.3, 0.12, -0.05], [0.62, 0.42, 0.35], ([x, y, z]) => {
    const a = (x - 0.3) / 0.32, b = (z + 0.05) / 0.4;
    return a >= 0 && b >= 0 && b <= 1 - a * 0.4 && Math.abs(y - (0.38 - a * 0.22)) < 0.02 + 0.01 * (1 - a);
  }, fin)));
  for (const [dx, dz] of [[0.28, 0.0], [0.3, 0.15], [0.26, 0.3]] as const) shapes.push(...mirrorX(rod([0.32, 0.38, dz], [0.32 + dx, 0.18, dz + 0.04], 0.012, skin)));
  // 背鳍：一排鲻条加一层薄膜。
  for (let i = 0; i < 5; i++) {
    const z = 0.15 + i * 0.1, h = 0.22 - i * 0.03;
    shapes.push(spike([0, 0.78 - i * 0.02, z], [0, 0.78 - i * 0.02 + h, z + 0.06], 0.016, 0.004, skin));
  }
  shapes.push(custom([-0.012, 0.75, 0.12], [0.012, 1.0, 0.66], ([, y, z]) => y < 0.78 + 0.16 - (z - 0.15) * 0.3, fin));
  // 尾柄与尾鳍：扇形，鲻条放射。
  shapes.push(
    ell([0, 0.52, 0.86], [0.12, 0.16, 0.16], skin),
    custom([-0.016, 0.22, 0.9], [0.016, 0.82, 1.3], ([, y, z]) => {
      const a = Math.atan2(y - 0.52, z - 0.92), r = Math.hypot(y - 0.52, z - 0.92);
      return Math.abs(a) < 0.75 && r < 0.36 - 0.08 * Math.cos(a * 4);
    }, fin),
    ...[-0.6, -0.3, 0, 0.3, 0.6].map(a => rod([0, 0.52, 0.92], [0, 0.52 + Math.sin(a) * 0.32, 0.92 + Math.cos(a) * 0.32], 0.012, skin)),
  );
  // 诱饵灯：从头顶弯向前的细杆，末端一个发光的球和几根丝。
  const stalk: V3[] = [[0, 0.86, -0.2], [0, 1.08, -0.3], [0, 1.16, -0.5], [0, 1.1, -0.68], [0, 0.98, -0.76]];
  for (let i = 1; i < stalk.length; i++) shapes.push(rod(stalk[i - 1], stalk[i], 0.016 - i * 0.002, skin));
  shapes.push(ell([0, 0.92, -0.78], [0.06, 0.07, 0.06], lure));
  for (const a of [-0.5, 0, 0.5]) shapes.push(rod([0, 0.86, -0.78], [Math.sin(a) * 0.06, 0.78, -0.78 - Math.cos(a) * 0.03], 0.006, lure));
  return { id, unit: VOXEL_UNIT.standard, pedestal: false, role: 'interactive', shapes,
    lights: [{ at: [0, 0.92, -0.85], color: lure, intensity: 0.8, range: 3 }] };
}

// ---- 武器 ----

// Grid coordinates below are voxel centres. All diving equipment, including its moving parts,
// is sampled at detail precision; an index stripe always survives the voxel pass.
const u = VOXEL_UNIT.detail;
type Paint = string | null;
const metres = (x: number, y: number, z: number): V3 => [x*u, y*u, z*u];
const pt = (p: V3) => metres(...p);
const plate = (a: V3, b: V3, bevel: number, color: Paint) => cbox(pt(a), pt(b), bevel*u, color);
const pad = (a: V3, b: V3, radius: number, color: Paint) => rbox(pt(a), pt(b), radius*u, color);
const barrel = (axis: 0|1|2, at: V3, radius: number, half: number, color: Paint) => cyl(axis, pt(at), radius*u, half*u, color);
const link = (a: V3, b: V3, radius: number, color: Paint) => rod(pt(a), pt(b), radius*u, color);
const taper = (a: V3, b: V3, wide: number, narrow: number, color: Paint) => spike(pt(a), pt(b), wide*u, narrow*u, color);
const loop = (axis: 0|1|2, at: V3, major: number, tube: number, color: Paint) => torus(axis, pt(at), major*u, tube*u, color);
function gridModel(id: string, shapes: Shape[], pivot?: V3): VoxelModel {
  return {id, shapes, unit:u, pedestal:true, role:'interactive', pivot};
}
const rubber='rubber-carbon', alloy='steel-bright', pearl='med-white', violet='purple';

// Positive Y faces the player on a gauge set into the top of a housing.
function dial(x: number, y: number, z: number, radius: number): Shape[] {
  const shapes = [barrel(1,[x,y,z],radius,1.4,'brass'), barrel(1,[x,y+1.5,z],radius-1,.6,pearl)];
  for (const a of [-2.25,-1.45,-.65,.15,.95,1.75,2.3]) {
    const dx=Math.sin(a), dz=-Math.cos(a);
    shapes.push(link([x+dx*(radius-1.7),y+2,z+dz*(radius-1.7)],
      [x+dx*(radius-1),y+2,z+dz*(radius-1)],.56,'paint-navy'));
  }
  shapes.push(link([x,y+2.1,z],[x+radius*.47,y+2.1,z-radius*.37],.64,'paint-red'));
  return shapes;
}

export function diverGauntlet(): VoxelModel {
  const shapes: Shape[] = [
    taper([1,-1,6],[0,2,-21],5.8,4.25,'suit'),
    pad([-3.2,1,-17],[4.5,6,4],2,'paint-navy'),
    plate([-3,4,-15],[3.8,7,2],1.2,'med-cobalt'),
    plate([-2,6,-13],[3,7.6,-11],.35,'enamel-cream'),
    plate([-2,6,-8],[3,7.6,-6],.35,'enamel-cream'),
    barrel(2,[0,2,-18],4.8,1.6,rubber), barrel(2,[0,2,-21],5.1,1.35,'brass'),
    barrel(2,[0,2,-22.8],4.6,.8,'worn-steel'),
    pad([.2,1,-30],[4.5,7.1,-22],1.7,rubber),
    plate([2,5,-29],[4.5,7.6,-23],1.15,'paint-navy'),
    link([-2.7,5.8,-27],[-3.3,7,-23.6],1.35,rubber),
    link([-3.3,7,-23.6],[-.4,7.3,-23.1],1.4,'worn-steel'),
    ...dial(0,6,-16.7,3.5)
  ];
  // Four separate curled fingers wrap the handle and keep an open socket through the fist.
  for(let i=0;i<4;i++){
    const y=1+i*1.8, z=-28.7-i*.35;
    shapes.push(link([2.9,y,z],[.2,y,z-1.7],1.15,rubber),
      link([.2,y,z-1.7],[-2.6,y,z-.2],1.1,'glove'),
      link([-2.6,y,z-.2],[-2.8,y,z+1.5],1.05,'glove'),
      pad([2,y-.6,z-1],[3.8,y+.6,z+.5],.4,'worn-steel'));
  }
  for(const side of [-1,1]) shapes.push(link([side*3.5,2,4],[side*4,2,-15],.85,'canvas'));
  return gridModel('hand',shapes);
}

export function supportGauntlet(): VoxelModel {
  const shapes = [
    taper([-17,-11,20],[-5,-4,5],5.5,4.1,'suit'),
    link([-17,-9,20],[-7,-2,7],2.3,'med-cobalt'),
    taper([-7,-4,7],[-4.8,-2.9,4.5],4.8,4.6,'brass'),
    pad([-6,-4,-3],[-.5,2,5],1.8,rubber), link([-3,1,2],[2,2.5,3],1.25,'glove'),
  ];
  for(let i=0;i<4;i++) shapes.push(link([-3,-2,-3+i*1.6],[2.8,-1.6,-3+i*1.6],1,rubber),
    link([2.8,-1.6,-3+i*1.6],[3.8,.9,-3+i*1.6],1,'worn-steel'));
  return gridModel('support-hand',shapes);
}

export function salvageCrowbar(): VoxelModel {
  const shapes = [
    custom(metres(-2.1,-12,-1.8),metres(2.1,32,1.8),([x,,z])=>Math.abs(x)+.6*Math.abs(z)<=2.14*u,'med-cobalt'),
    plate([-.55,8,-1.9],[.55,31,-1.3],.12,alloy),
    link([0,31,0],[0,35,-3],2.05,'med-cobalt'), link([0,35,-3],[0,34,-6],2.05,alloy),
    plate([-2.6,29,-10],[2.6,34.5,-5.5],.8,alloy),
    custom(metres(-3,27,-11),metres(3,33,-6),([,y,z])=>y/u < 34+(z/u+6)*.8,alloy),
    plate([-.55,26,-12],[.55,33,-8],.25,null),
    taper([0,-10,0],[0,-14,1],1.9,1.3,alloy),
    plate([-2.3,-17,.4],[2.3,-13,1.7],.45,alloy),
    barrel(1,[0,0,0],2.4,6.2,rubber),
    barrel(1,[0,-6.5,0],2.45,.67,'brass'), barrel(1,[0,6.5,0],2.45,.67,'brass'),
  ];
  for(const y of [-4,-1,2,5]) shapes.push(loop(1,[0,y,0],2.05,.68,'machine-graphite'));
  return gridModel('crowbar',shapes);
}

function shaftGrip(z: number, length: number, radius: number): Shape[] {
  const shapes=[barrel(2,[0,0,z],radius,length/2,rubber)];
  for(let i=0;i<length;i+=3){
    const p=z-length/2+i;
    shapes.push(link([-radius*.8,-radius*.6,p],[radius*.85,-radius*.5,p+1.8],.7,'canvas'),
      link([-radius*.8,radius*.6,p],[radius*.85,radius*.5,p+1.8],.7,'canvas'));
  }
  return shapes;
}
export function lanceBody(): VoxelModel {
  return gridModel('whaler',[
    barrel(2,[0,0,-13],1.85,45,'worn-steel'), barrel(2,[0,0,-36],2.05,14,violet),
    ...shaftGrip(0,16,2.4), ...shaftGrip(-25,9,2.5),
    ...[-53,-34,13,22].map(z=>barrel(2,[0,0,z],2.15,1.2,'brass')),
    taper([0,0,23],[0,0,30],2.5,3.4,'platinum-deep'),
    loop(0,[0,0,33],3.2,.95,'brass'),
    taper([0,0,-50],[0,0,-57],2.6,1.75,'brass'),
  ]);
}
export const LANCE_TIP_AT: V3=metres(0,0,-56);
export function lanceTip(): VoxelModel {
  const shapes=[taper([0,0,1],[0,0,-12],2.6,.66,alloy),
    plate([-1.2,-1.3,-3],[1.2,1.3,1],.5,'enamel-purple')];
  for(const s of [-1,1]) shapes.push(taper([0,0,-7],[s*4.4,0,-2],1.6,.55,alloy),
    taper([0,0,-3],[s*3,0,1],1.4,.55,'platinum'));
  return gridModel('whaler-tip',shapes);
}

// Shared drawing for the gun's visible dart and the recoverable flying dart.
function dartShapes(y: number, z: number): Shape[] {
  const shapes=[barrel(2,[0,y,z],.92,23,alloy),
    taper([0,y,z-22],[0,y,z-29],1.6,.56,'platinum'),
    barrel(2,[0,y,z+18],1.2,3,'marker'), barrel(2,[0,y,z+22],1.35,.8,'hazard')];
  for(const s of [-1,1]) shapes.push(taper([0,y,z-24],[s*2.8,y,z-20],1,.5,alloy),
    link([0,y,z+14],[s*2,y,z+21],.7,'safety-yellow'));
  return shapes;
}
export function salvageDart(): VoxelModel {
  return {...gridModel('spear',dartShapes(0,0)), lights:[{at:metres(0,2,19),color:'marker',intensity:.08,range:.8}]};
}

export function harpoonGun(loaded=true, id='harpoon'): VoxelModel {
  const shapes: Shape[] = [
    pad([-2,-5,-1.8],[2,4,2],.9,rubber), plate([-3,3,-8],[3,8,8],1.3,'enamel-purple'),
    link([0,5,6],[0,8,18],2.7,'wood-walnut'), link([0,2,6],[0,3,18],1.2,'wood-walnut'),
    plate([-2,1,17],[2,10,20],1.1,rubber),
    barrel(2,[0,5,-20],2.8,14.5,alloy), barrel(2,[0,2,-18],3,10,violet),
    ...[-28,-14,-9].map(z=>barrel(2,[0,2,z],3.25,1,'brass')),
    plate([-3,5,-36],[3,8,-32],1,'iron'),
    link([-2,8,-34],[-2,8,-6],.8,'platinum-deep'),link([2,8,-34],[2,8,-6],.8,'platinum-deep'),
    plate([-1.3,6,-35],[1.3,8.7,-3],.3,null),
    link([0,3,-2],[0,-1,-3],.75,'brass'),link([0,-2,-1],[0,-2,-6.5],.72,alloy),
    link([0,-2,-6.5],[0,4,-8],.72,alloy),
    plate([-3.5,5,1],[3.5,7,3],.5,'brass'),
  ];
  for(const side of [-1,1]) for(const z of [-7,-2,6]) shapes.push(barrel(0,[side*3,6,z],.85,.6,'platinum'));
  if(loaded) shapes.push(...dartShapes(8,-24));
  return {...gridModel(id,shapes),lights:loaded?[{at:metres(0,9,-5),color:'marker',intensity:.08,range:.8}]:[]};
}

export const PUMP_AT: V3=metres(0,2,-20);
export function twinPump(): VoxelModel {
  return gridModel('twin-pump',[
    pad([-4.5,-2,-5],[4.5,2,5],1.3,rubber),
    ...[-4,-1,2,4].map(z=>plate([-4.8,-2.6,z-.45],[4.8,1.8,z+.45],.45,'safety-yellow')),
    plate([-2,-2.8,-4],[2,-2.3,4],.3,'platinum-deep'),
  ]);
}
export function twinBody(): VoxelModel {
  const shapes: Shape[]=[
    pad([-2,-5,-1],[2,5,2.5],1,rubber),
    plate([-5,4,-11],[5,11,6],1.6,'safety-yellow'),
    plate([-4.8,4,4],[4.8,10,8],1.1,'platinum-deep'),
    link([0,5,7],[0,3,14],2.7,'wood-walnut'),plate([-3,1,13],[3,8,16],1,'machine-graphite'),
    barrel(2,[0,1,-8],3.4,8,'gold-deep'),barrel(2,[0,1,-14],3.6,1,'brass'),
    ...dial(0,12,-4,3.6), link([0,-2,-1],[0,-2,-5],.8,alloy),link([0,-2,-5],[0,4,-6],.8,alloy)
  ];
  for(const x of [-2.9,2.9]) {
    shapes.push(barrel(2,[x,7,-22],2.8,13,'worn-steel'),barrel(2,[x,7,-35],3.2,2,'brass'),
      barrel(2,[x,7,-37],2.1,1.85,null),barrel(2,[x,7,-35.2],1.8,.4,rubber),
      link([x,3,-12],[x,3,-29],.9,alloy));
  }
  for(const side of [-1,1]) {
    for(const z of [-10,-7,-4]) shapes.push(plate([side*5-.45,6,z-.5],[side*5+.45,8,z+.5],.2,rubber));
    shapes.push(barrel(0,[side*5,7,2],1,.7,'brass'));
  }
  return gridModel('twin',shapes);
}

export const BLADE_AT: V3=metres(0,6,-26);
export function cutterBlade(): VoxelModel {
  const shapes: Shape[]=[barrel(0,[0,0,0],10,1.05,'worn-steel'),loop(0,[0,0,0],9,1,'platinum'),
    barrel(0,[0,0,0],4,1.6,'iron'),barrel(0,[0,0,0],2,2,'brass')];
  for(let i=0;i<16;i++){
    const a=Math.PI*i/8, lead=a+.15;
    shapes.push(taper([0,9.3*Math.cos(a),9.3*Math.sin(a)],
      [0,12*Math.cos(lead),12*Math.sin(lead)],1.5,.8,alloy));
    if(i%2===0) shapes.push(barrel(0,[0,6.5*Math.cos(a),6.5*Math.sin(a)],1.25,2.3,null));
  }
  return gridModel('cutter-blade',shapes);
}
export function cutterBody(): VoxelModel {
  const shapes: Shape[]=[
    pad([-2,-4,-1.4],[2,5,2.5],.9,rubber),
    plate([-5.5,2,-18],[5.5,12,0],2,'enamel-red'),pad([-4,3,-2],[4,10,5],1.2,'machine-graphite'),
    plate([-4.5,0,-16],[4.5,3.5,-2],1,'brass'),
    barrel(2,[4,5,-11],2.4,7,'paint-red'),barrel(2,[-4,5,-11],2.4,7,'paint-red'),
    plate([-2.5,4,-27],[2.5,9,-16],1.3,'platinum-deep'),
    barrel(0,[0,6,-26],2.5,3.4,'brass'),
    custom(metres(-2.2,8,-37),metres(2.2,20,-15),([,y,z])=>{
      const r=Math.hypot(y/u-6,z/u+26); return r>=12.2 && r<=14;
    },'paint-red'),
    ...dial(0,12,-6,3.5),
  ];
  for(const side of [-1,1]){
    const x=side*6;
    shapes.push(link([x,5,-17],[x,11,-18],1.1,alloy),link([x,11,-18],[x,14,-14],1.1,alloy),
      link([x,14,-14],[x,14,-10],1.2,rubber),
      link([x,4,-4],[side*7,0,3],1.2,rubber),link([side*7,0,3],[x,1,7],1.1,rubber),
      link([x,1,7],[side*3,6,5],1.1,rubber),barrel(0,[x,4,-4],1.5,1,'brass'));
    for(const z of [-15,-12,-9]) shapes.push(plate([x-.45,7,z-.5],[x+.45,9,z+.5],.2,rubber));
  }
  shapes.push(link([-6,14,-12],[6,14,-12],1.7,rubber));
  return gridModel('cutter',shapes);
}

export function pulseMine(): VoxelModel {
  const profile=curve([[-7*u,3*u],[-5*u,6*u],[-2*u,7*u],[3*u,7*u],[6*u,5*u],[7*u,3*u]]);
  const shapes: Shape[]=[
    lathe(-7*u,7*u,7*u,profile,'platinum-deep'),
    lathe(-2*u,3*u,7.4*u,y=>profile(y)+.4*u,'enamel-purple'),
    lathe(1*u,2*u,7.6*u,y=>profile(y)+.6*u,'safety-yellow'),
    barrel(1,[0,7,0],3.6,1,'brass'),loop(0,[1,10,0],2.6,.9,alloy)
  ];
  for(let i=0;i<6;i++){
    const a=Math.PI*i/3, x=Math.cos(a), z=Math.sin(a);
    shapes.push(link([x*5,3,z*5],[x*8.8,4.7,z*8.8],1.1,'worn-steel'),
      taper([x*8.4,4.5,z*8.4],[x*9.4,5.3,z*9.4],1.6,.9,'safety-yellow'),
      link([x*5,-4.5,z*5],[x*6.4,-6.4,z*6.4],1.1,violet));
  }
  return gridModel('pulse-mine',shapes,metres(0,-5,0));
}

export const NEEDLE_AT: V3=metres(0,5,-18), SERUM_AT: V3=metres(0,5,-9);
export function injectorNeedle(y=0,z=0): VoxelModel {
  return gridModel('injector-needle',[barrel(2,[0,y,z],1.15,2,'brass'),taper([0,y,z-1],[0,y,z-6],.95,.5,'platinum')]);
}
export function injectorSerum(y=0,z=0): VoxelModel {
  return gridModel('injector-serum',[barrel(2,[0,y,z],1.95,4.8,'med-mint'),
    barrel(2,[0,y,z-4],1.98,.65,'med-white')]);
}
export function injectorBody(): VoxelModel {
  const shapes: Shape[]=[
    pad([-2,-3,-1],[2,4,2],1,'med-cobalt'),
    barrel(2,[0,5,-1],3.5,3.2,'med-cobalt'),barrel(2,[0,5,-15],3,1.3,'med-cobalt'),
    barrel(2,[0,5,-17],2.05,1.2,'brass'),barrel(2,[0,5,4],1.2,3.2,alloy),
    plate([-2.7,3,7],[2.7,7,8.5],.8,'med-white'),
    // Open two sight windows in the glass sleeve to expose the separate liquid surface.
    barrel(2,[0,5,-9],2.9,5,'med-glass'),barrel(2,[0,5,-9],2.1,5.2,null),
    plate([-3.5,3.8,-14],[3.5,6.1,-4],.2,null),
    plate([-2,7,-4],[2,8.7,-2],.45,pearl),plate([-.6,7.7,-5],[.6,8.8,-1.4],.2,'med-coral')
  ];
  for(const z of [-13,-11,-9,-7,-5]) shapes.push(link([-.4,7.7,z],[z%4===-1?1.4:.7,7.7,z],.5,pearl));
  return gridModel('injector',shapes);
}

export function panoramaOptics(): VoxelModel {
  const shapes: Shape[]=[
    plate([-6,-1,-4],[6,4,0],1,'gold-deep'),plate([-3,2,-4],[3,5,-1],.8,'brass'),
    pad([-6,-2,2],[6,4,5],1.3,rubber),
    plate([-2,-2,1],[2,1,6],.7,null),
  ];
  for(const x of [-4.5,4.5]){
    shapes.push(barrel(2,[x,1,-2],3.4,4.5,'safety-yellow'),barrel(2,[x,1,-6],3.8,1.3,'brass'),
      barrel(2,[x,1,-7.3],3.1,.65,'glass'),barrel(2,[x,1,-8.1],2.4,.5,'med-glass'),
      link([x-.7,2.4,-8.4],[x+.5,2.4,-8.4],.65,'frost-ice'),barrel(2,[x,1,3],3,1.25,rubber),
      link([x*1.48,2,0],[x*1.85,1,9],1.1,'wood-walnut'),
      link([x*1.85,1,9],[x*1.25,-.5,13],1.1,'wood-walnut'));
  }
  shapes.push(link([-5.7,-.5,13],[5.7,-.5,13],1.25,'canvas'),plate([4,-2,9],[7,2,11],.55,'brass'),
    plate([5,-.5,9],[6,.4,11.5],.2,null));
  return gridModel('panorama',shapes);
}


// ---- 打捞物 ----

/** 金条：上窄下宽、棱角倒圆，顶面压一个凹下去的印记。 */
export function goldBar(bright = 'gold-bright', deep = 'gold-deep', id = 'gold-bar'): VoxelModel {
  const h = 0.09;
  return { id, unit: VOXEL_UNIT.detail, pedestal: true, role: 'interactive', shapes: [
    custom([-0.16, 0, -0.07], [0.16, h, 0.07], ([x, y, z]) => {
      const k = y / h, hx = 0.16 - 0.03 * k, hz = 0.07 - 0.02 * k;
      const ex = Math.max(0, Math.abs(x) - (hx - 0.012)), ez = Math.max(0, Math.abs(z) - (hz - 0.012)), ey = Math.max(0, y - (h - 0.012));
      return Math.abs(x) <= hx && Math.abs(z) <= hz && Math.hypot(ex, ez, ey) <= 0.012;
    }, bright),
    box([-0.08, h - 0.008, -0.03], [0.08, h + 0.01, 0.03], null),
    box([-0.08, h - 0.016, -0.03], [0.08, h - 0.008, 0.03], deep),
    relief([-0.07, h - 0.016, -0.022], [0.07, h - 0.002, 0.022], [0, 2], (a, b) =>
      (near(a, -0.045, 0.012) || near(a, 0.045, 0.012)) || (Math.abs(a) < 0.03 && near(Math.abs(b), 0.012, 0.008)), bright),
  ] };
}

/** 古董花瓶：白瓷底、钓蓝花纹（口沿、颈部竖纹、肩部波浪、腹部卷草、底足）。 */
export function vase(): VoxelModel {
  const radius = curve([[0, 0.075], [0.03, 0.08], [0.04, 0.09], [0.2, 0.165], [0.37, 0.06], [0.43, 0.058], [0.48, 0.08], [0.5, 0.082]]);
  const shell = VOXEL_UNIT.detail * 2.5, rMax = 0.17;
  const paint = (y0: number, y1: number, pattern: (a: number, y: number) => boolean) => lathe(y0, y1, rMax, radius, 'cobalt', pattern, shell);
  return { id: 'vase', unit: VOXEL_UNIT.detail, pedestal: true, role: 'interactive', shapes: [
    lathe(0, 0.5, rMax, radius, 'porcelain'),
    paint(0, 0.035, () => true),
    paint(0.465, 0.5, () => true),
    paint(0.38, 0.45, a => near(((a * 12 / Math.PI) % 2 + 2) % 2, 1, 0.5)),
    paint(0.285, 0.34, (a, y) => near(y, 0.31 + 0.014 * Math.sin(a * 10), 0.016)),
    paint(0.27, 0.278, () => true),
    paint(0.1, 0.25, (a, y) => {
      const k = ((a * 3 / Math.PI) % 2 + 2) % 2 - 1, v = (y - 0.175) / 0.065;
      return near(Math.hypot(k * 0.8, v), 0.7, 0.2) && !(k > 0 && v > 0) || Math.hypot(k * 0.8, v) < 0.18;
    }),
    paint(0.07, 0.078, () => true),
    cyl(1, [0, 0.47, 0], 0.045, 0.06, null),
  ] };
}

/** 罗盘：黄铜圆壳、纸表盘上的十字方位星和刻度、红钢两色指针、一个吊环。最小的一件。 */
export function compass(): VoxelModel {
  return { id: 'compass', unit: VOXEL_UNIT.detail, pedestal: true, role: 'interactive', shapes: [
    lathe(0, 0.045, 0.09, y => 0.075 + Math.min(y, 0.045 - y) * 0.3, 'brass'),
    cyl(1, [0, 0.045, 0], 0.062, 0.012, null),
    cyl(1, [0, 0.03, 0], 0.062, 0.006, 'paper'),
    relief([-0.06, 0.03, -0.06], [0.06, 0.04, 0.06], [0, 2], (a, b) => {
      const r = Math.hypot(a, b), t = Math.atan2(b, a);
      if (r > 0.052 && r < 0.058 && near(((t * 16 / Math.PI) % 2 + 2) % 2, 1, 0.35)) return true;
      return Math.abs(a) / 0.012 + Math.abs(b) / 0.05 <= 1 || Math.abs(a) / 0.05 + Math.abs(b) / 0.012 <= 1;
    }, 'iron'),
    spike([0, 0.042, 0], [0, 0.042, -0.048], 0.01, 0.002, 'red'),
    spike([0, 0.042, 0], [0, 0.042, 0.048], 0.01, 0.002, 'steel-bright'),
    cyl(1, [0, 0.046, 0], 0.008, 0.004, 'brass'),
    torus(1, [0, 0.042, 0], 0.07, 0.006, 'brass'),
    box([-0.012, 0.015, -0.1], [0.012, 0.035, -0.078], 'brass'),
    torus(0, [0, 0.025, -0.11], 0.018, 0.005, 'brass'),
  ] };
}

// ---- 船 ----

/**
 * 船桥（作业平台改成大船后的上层建筑样张）：不是方盒。两层都是前圆后方的 D 形平面，墙向上微收；
 * 上层一圈前倾的窗、前伸的遮阳棚；下层侧墙一排舱窗、后面一扇门；顶上桶杆、灯和雷达罩。
 */
export function bridge(): VoxelModel {
  const u = VOXEL_UNIT.standard;
  /** D 形平面：后半是宽 2×half 的矩形（z 从 front 到 back），前半是半径 half 的半圆，圆心在 front。 */
  const inD = (x: number, z: number, half: number, front: number, back: number) =>
    z > back ? false : z >= front ? Math.abs(x) <= half : Math.hypot(x, z - front) <= half;
  const deckFront = -2.0, deckBack = 2.6, deckHalf = 2.6;
  const lower = { y0: 0.2, y1: 2.4, half: 1.9, front: -0.6, back: 2.0, wall: 0.1 };
  const upper = { y0: 2.55, y1: 4.1, half: 1.55, front: -0.2, back: 1.5, wall: 0.08 };
  // 墙一律竖直：斜墙每向里收一格就露出一小条朝上的台阶面，弧形墙上会变成一片亮点（铁律 9–10 要避免的脏感）。
  // 弧线只放在平面上（D 形），高度方向用挑檐和腰线分层次。
  const lean = (_y: number, _y0: number) => 0;
  const shapes: Shape[] = [
    // 甲板：柚木色，每 0.15 米一道深色板缝，侧边漆灰。
    custom([-deckHalf, 0, deckFront - deckHalf], [deckHalf, 0.2, deckBack], ([x, , z]) => inD(x, z, deckHalf, deckFront, deckBack), 'paint-grey'),
    custom([-deckHalf, 0.16, deckFront - deckHalf], [deckHalf, 0.2, deckBack], ([x, , z]) =>
      inD(x, z, deckHalf - 0.08, deckFront, deckBack - 0.08), 'teak'),
    custom([-deckHalf, 0.18, deckFront - deckHalf], [deckHalf, 0.2, deckBack], ([x, , z]) =>
      inD(x, z, deckHalf - 0.08, deckFront, deckBack - 0.08) && near(((x % 0.15) + 0.15) % 0.15, 0, u * 0.9), 'wood-dark'),
  ];
  // 甲板边的栏杆：立柱沿 D 形边缘等距排，上面两道横杆。
  const railAt = (half: number, front: number, back: number, y0: number, height: number, skipDoor = false) => {
    const posts: V3[] = [];
    for (let a = -Math.PI; a <= 0.001; a += Math.PI / 10) posts.push([Math.cos(a) * half, y0, front + Math.sin(a) * half]);
    for (let z = front + 0.5; z <= back; z += 0.5) for (const s of [-1, 1]) posts.push([s * half, y0, z]);
    for (const p of posts) if (!(skipDoor && p[2] > back - 0.3)) shapes.push(box([p[0] - 0.025, y0, p[2] - 0.025], [p[0] + 0.025, y0 + height, p[2] + 0.025], 'paint-white'));
    for (const [h, r] of [[height, 0.03], [height * 0.5, 0.018]] as const) shapes.push(custom([-half - r, y0 + h - r, front - half - r], [half + r, y0 + h + r, back], ([x, , z]) => {
      const d = z >= front ? Math.abs(Math.abs(x) - half) : Math.abs(Math.hypot(x, z - front) - half);
      return d <= r;
    }, 'paint-white'));
  };
  railAt(deckHalf - 0.05, deckFront, deckBack - 0.05, 0.2, 1.0);
  // 下层：白墙、海军蓝裙边，墙向上微收，内部挖空。
  const house = (l: typeof lower, inset: number) => ([x, y, z]: V3) => inD(x, z, l.half + lean(y, l.y0) - inset, l.front, l.back - inset);
  shapes.push(
    custom([-lower.half, lower.y0, lower.front - lower.half], [lower.half, lower.y1, lower.back], house(lower, 0), 'paint-white'),
    custom([-lower.half, lower.y0, lower.front - lower.half], [lower.half, lower.y0 + 0.55, lower.back], house(lower, 0), 'paint-navy'),
    custom([-lower.half, lower.y0 + 0.55, lower.front - lower.half], [lower.half, lower.y0 + 0.6, lower.back], house(lower, 0), 'gold-bright'),
    custom([-lower.half, lower.y0, lower.front - lower.half], [lower.half, lower.y1 - 0.12, lower.back], house(lower, lower.wall), null),
  );
  // 舱窗：侧墙一排黄铜圈，中间挖穿；前面圆弧上也开三个。
  const porthole = (x: number, y: number, z: number, axis: 0 | 2) => {
    shapes.push(cyl(axis, [x, y, z], 0.2, 0.07, 'brass'));
    shapes.push(cyl(axis, [x, y, z], 0.14, 0.2, null));
  };
  for (const z of [0.0, 0.7, 1.4]) for (const s of [-1, 1]) porthole(s * (lower.half + lean(1.4, lower.y0) - 0.03), 1.4, z, 0);
  porthole(0, 1.4, lower.front - lower.half + 0.03, 2);
  // 前弧上斜着的两个舱窗：用斜轴的圆盘。
  for (const s of [-1, 1]) {
    const a = -Math.PI / 2 + s * 0.6, r = lower.half + lean(1.4, lower.y0);
    const c: V3 = [Math.cos(a) * r, 1.4, lower.front + Math.sin(a) * r], n = [Math.cos(a), 0, Math.sin(a)];
    shapes.push(custom([c[0] - 0.25, 1.15, c[2] - 0.25], [c[0] + 0.25, 1.65, c[2] + 0.25], ([x, y, z]) => {
      const d = [x - c[0], y - c[1], z - c[2]], along = d[0] * n[0] + d[2] * n[2];
      return Math.abs(along) <= 0.07 && Math.hypot(d[0] - along * n[0], d[1], d[2] - along * n[2]) <= 0.2;
    }, 'brass'));
    shapes.push(custom([c[0] - 0.3, 1.1, c[2] - 0.3], [c[0] + 0.3, 1.7, c[2] + 0.3], ([x, y, z]) => {
      const d = [x - c[0], y - c[1], z - c[2]], along = d[0] * n[0] + d[2] * n[2];
      return Math.abs(along) <= 0.2 && Math.hypot(d[0] - along * n[0], d[1], d[2] - along * n[2]) <= 0.14;
    }, null));
  }
  // 后墙的门：门框凸出，门板凹进，黄铜把手，门上一盏灯。
  shapes.push(
    rbox([-0.5, lower.y0, lower.back - 0.06], [0.5, 2.15, lower.back + 0.04], 0.1, 'paint-grey'),
    rbox([-0.4, lower.y0 + 0.1, lower.back - 0.2], [0.4, 2.05, lower.back + 0.1], 0.08, null),
    rbox([-0.4, lower.y0 + 0.1, lower.back - 0.12], [0.4, 2.05, lower.back - 0.06], 0.08, 'paint-grey'),
    box([0.25, 1.1, lower.back - 0.06], [0.32, 1.16, lower.back + 0.02], 'brass'),
    rbox([-0.1, 2.2, lower.back - 0.02], [0.1, 2.3, lower.back + 0.08], 0.03, 'lamp'),
  );
  // 下层顶板：稍微出挑，是上层的地板。
  shapes.push(custom([-lower.half - 0.15, lower.y1, lower.front - lower.half - 0.15], [lower.half + 0.15, upper.y0, lower.back + 0.15],
    ([x, , z]) => inD(x, z, lower.half + 0.1, lower.front, lower.back + 0.1), 'paint-grey'));
  railAt(lower.half + 0.02, lower.front, lower.back, upper.y0, 0.9, true);
  // 上层：形状同下层但更小；前半圆的窗带向外前倾。
  const bridgeWall = ([x, y, z]: V3) => {
    return inD(x, z, upper.half, upper.front, upper.back);
  };
  shapes.push(
    custom([-upper.half - 0.2, upper.y0, upper.front - upper.half - 0.2], [upper.half + 0.2, upper.y1, upper.back], bridgeWall, 'paint-white'),
    custom([-upper.half - 0.2, upper.y0, upper.front - upper.half - 0.2], [upper.half + 0.2, upper.y1 - 0.1, upper.back], ([x, y, z]) => {
      return inD(x, z, upper.half - upper.wall, upper.front, upper.back - upper.wall);
    }, null),
  );
  // 窗带：窗户挖穿，窗间留白色窗框。前半圆按角度分格，侧面按长度分格。
  shapes.push(custom([-upper.half - 0.3, 3.1, upper.front - upper.half - 0.3], [upper.half + 0.3, 3.8, upper.back - 0.2], ([x, y, z]) => {
    if (y < 3.12 || y > 3.78) return false;
    if (z < upper.front) {
      const a = Math.atan2(z - upper.front, x);
      return !near(((a / (Math.PI / 7)) % 1 + 1) % 1, 0, 0.12);
    }
    return !near((((z - upper.front) / 0.55) % 1 + 1) % 1, 0, 0.14) && z < upper.back - 0.3;
  }, null));
  // 窗下一道黄铜腻子、窗上一道海军蓝带。
  shapes.push(custom([-upper.half - 0.3, 3.0, upper.front - upper.half - 0.3], [upper.half + 0.3, 3.1, upper.back], ([x, y, z]) =>
    inD(x, z, upper.half + 0.04, upper.front, upper.back) && !inD(x, z, upper.half - upper.wall, upper.front, upper.back - upper.wall), 'brass'));
  shapes.push(custom([-upper.half - 0.3, 3.82, upper.front - upper.half - 0.3], [upper.half + 0.3, 4.1, upper.back], ([x, y, z]) =>
    inD(x, z, upper.half + 0.14, upper.front, upper.back) && !inD(x, z, upper.half - upper.wall, upper.front, upper.back - upper.wall) && y >= 3.82, 'paint-navy'));
  // 室内：舵轮和仪表台
  shapes.push(
    cbox([-0.7, upper.y0, upper.front - 1.0], [0.7, 3.25, upper.front - 0.6], 0.05, 'paint-grey'),
    box([-0.6, 3.2, upper.front - 0.95], [0.6, 3.26, upper.front - 0.75], 'screen'),
    rod([0, 3.0, upper.front - 0.4], [0, 3.15, upper.front - 0.55], 0.03, 'wood-mid'),
    torus(2, [0, 3.2, upper.front - 0.58], 0.18, 0.02, 'wood-mid'),
    ...[0, 1, 2, 3, 4, 5].map(i => rod([0, 3.2, upper.front - 0.58], [Math.cos(i * Math.PI / 3) * 0.24, 3.2 + Math.sin(i * Math.PI / 3) * 0.24, upper.front - 0.58], 0.012, 'wood-mid')),
  );
  // 遮阳棚顶：比上层大一圈、向前多伸，边上一道蓝线。
  const roof = { half: upper.half + 0.35 };
  shapes.push(
    custom([-roof.half, upper.y1, upper.front - roof.half - 0.2], [roof.half, upper.y1 + 0.16, upper.back + 0.15], ([x, , z]) =>
      inD(x, z, roof.half, upper.front - 0.15, upper.back + 0.15), 'paint-white'),
    custom([-roof.half, upper.y1, upper.front - roof.half - 0.2], [roof.half, upper.y1 + 0.05, upper.back + 0.15], ([x, , z]) =>
      inD(x, z, roof.half, upper.front - 0.15, upper.back + 0.15), 'paint-navy'),
  );
  // 桶杆：主杆、横桁、两盏航行灯、顶上白灯；旁边一个雷达罩和一只汽笛。
  const mz = upper.back - 0.5, roofTop = upper.y1 + 0.16;
  shapes.push(
    cyl(1, [0, roofTop + 0.8, mz], 0.05, 0.8, 'paint-white'),
    box([-0.7, roofTop + 1.1, mz - 0.03], [0.7, roofTop + 1.16, mz + 0.03], 'paint-white'),
    ell([-0.68, roofTop + 1.2, mz], [0.05, 0.06, 0.05], 'glow-red'),
    ell([0.68, roofTop + 1.2, mz], [0.05, 0.06, 0.05], 'marker'),
    ell([0, roofTop + 1.65, mz], [0.06, 0.07, 0.06], 'lamp'),
    cyl(1, [0.8, roofTop + 0.15, upper.front + 0.4], 0.05, 0.15, 'paint-grey'),
    ell([0.8, roofTop + 0.38, upper.front + 0.4], [0.3, 0.12, 0.3], 'paint-white'),
    cyl(1, [-0.7, roofTop + 0.1, upper.front + 0.6], 0.03, 0.1, 'brass'),
    spike([-0.7, roofTop + 0.22, upper.front + 0.6], [-0.7, roofTop + 0.22, upper.front + 0.25], 0.02, 0.08, 'brass'),
  );
  // 后面通往上层的梯子
  for (const s of [-1, 1]) shapes.push(rod([1.2 + s * 0.22, lower.y0, lower.back + 0.55], [1.2 + s * 0.22, upper.y0 + 0.9, lower.back + 0.1], 0.025, 'paint-grey'));
  for (let i = 1; i < 9; i++) {
    const t = i / 9, y = lower.y0 + t * (upper.y0 + 0.9 - lower.y0), z = lower.back + 0.55 - t * 0.45;
    shapes.push(box([0.98, y - 0.015, z - 0.04], [1.42, y + 0.015, z + 0.04], 'paint-grey'));
  }
  // 救生圈：红白相间，挂在下层侧墙。
  for (const s of [-1, 1]) {
    const x = s * (lower.half + lean(1.0, lower.y0) + 0.06);
    shapes.push(torus(0, [x, 1.0, 1.05], 0.2, 0.06, 'paint-white'));
    shapes.push(torus(0, [x, 1.0, 1.05], 0.2, 0.065, 'red', a => near(((a / (Math.PI / 2)) % 1 + 1) % 1, 0.5, 0.45)));
  }
  // 舱内上下两层各一盏暖光（从窗里看得见），门灯照亮后甲板。
  const lights: ModelLight[] = [
    { at: [0, 1.5, 0.8], color: 'lamp', intensity: 5, range: 5 },
    { at: [0, 3.4, 0.4], color: 'lamp', intensity: 5, range: 5 },
    { at: [0, 2.2, lower.back + 0.3], color: 'lamp', intensity: 1.2, range: 3 },
  ];
  return { id: 'bridge', unit: VOXEL_UNIT.standard, pedestal: false, role: 'scenery', shapes, lights };
}

/**
 * 小船：4.4 米长的工作艇。白色船身、红色船底漆、海军蓝腰线、圆的护舷木，柚木座板和地板，船尾挂机，
 * 右舷挂一架导航色的登船梯，船尾立一根带航行灯的杆。船头朝 -Z。
 */
export function boat(): VoxelModel {
  const beam = 0.85, top = 0.8, wall = 0.09;
  const bow = (z: number) => Math.max(0, Math.min(1, (-0.8 - z) / 1.4));
  // 船舷竖直（理由同船桥的墙）；船头收尖只在平面上。
  const half = (z: number, _y: number) => beam * Math.sqrt(1 - bow(z) ** 2);
  const hull = (y0: number, y1: number, material: string | null, inset = 0, grow = 0): Shape => ({
    kind: 'custom', min: [-beam - grow, y0, -2.2 - grow], max: [beam + grow, y1, 2.2 + grow], material,
    inside: ([x, y, z]) => {
      const bottom = 0.35 * bow(z) ** 2 + (inset ? wall : 0);
      const h = half(z, y);
      if (y < bottom || h <= 0) return false;
      // 船尾的两个角倒圆。
      const sternX = Math.max(0, Math.abs(x) - (h - 0.2)), sternZ = Math.max(0, z - (2.2 - inset - 0.2));
      return Math.abs(x) <= h - inset + grow && z <= 2.2 - inset + grow && Math.hypot(sternX, sternZ) <= 0.2 + grow - inset * 0;
    },
  });
  return { id: 'boat', unit: VOXEL_UNIT.standard, pedestal: false, role: 'scenery', shapes: [
    hull(0, top, 'paint-white'),
    hull(0, 0.22, 'paint-red'),
    hull(0.42, 0.5, 'paint-navy'),
    // 护舷木：舷缘外侧一圈凸出的柚木。
    hull(top - 0.07, top + 0.02, 'teak', 0, 0.035),
    hull(0, top + 0.1, null, wall),
    box([-0.45, 0.09, -1.0], [0.45, 0.14, 2.05], 'teak'),
    custom([-0.45, 0.13, -1.0], [0.45, 0.14, 2.05], ([x]) => near(((x % 0.15) + 0.15) % 0.15, 0, 0.02), 'wood-dark'),
    ...[-0.4, 0.8].map(z => cbox([-0.74, 0.42, z - 0.16], [0.74, 0.5, z + 0.16], 0.02, 'teak')),
    // 船头系缆桩
    box([-0.06, top, -1.65], [0.06, top + 0.05, -1.55], 'brass'),
    // 舷外机：圆角罩、脚、螺旋桨。
    rbox([-0.16, 0.55, 2.2], [0.16, 1.0, 2.6], 0.07, 'iron'),
    rbox([-0.165, 0.85, 2.18], [0.165, 0.92, 2.62], 0.03, 'hazard'),
    rbox([-0.05, -0.3, 2.32], [0.05, 0.56, 2.46], 0.03, 'iron'),
    ell([0, -0.32, 2.4], [0.05, 0.06, 0.1], 'iron'),
    ...[0, 1, 2].map(i => rod([0, -0.32, 2.5], [Math.cos(i * 2.1) * 0.13, -0.32 + Math.sin(i * 2.1) * 0.13, 2.5], 0.022, 'brass')),
    // 登船梯
    box([0.86, -0.8, 0.6], [0.91, top + 0.05, 0.65], 'marker'),
    box([0.86, -0.8, 0.95], [0.91, top + 0.05, 1.0], 'marker'),
    ...[-0.6, -0.3, 0, 0.3].map(y => box([0.86, y - 0.025, 0.6], [0.91, y + 0.025, 1.0], 'steel-bright')),
    // 航行灯杆
    cyl(1, [0, 1.15, 1.85], 0.03, 0.65, 'steel-bright'),
    ell([0, 1.85, 1.85], [0.06, 0.08, 0.06], 'lamp'),
  ] };
}

/**
 * 沉船里的一段舱墙（场景）：一块块横铺的木板（板缝、错缝的接头、两种木色交替），两根带铆钉的钢肋，
 * 一个舱窗，右上角破了一个洞；前面一小段纵铺的甲板，缺了两块。锈迹、藻、牌子是贴画（decals.ts）。
 * 正面是 z = 0，钢肋的正面是 z = -0.06。
 */
export function hullWall(): VoxelModel {
  const W = 1.6, deck = 0.12, top = 2.4, plank = 0.2, u = VOXEL_UNIT.standard;
  const row = (y: number) => Math.floor((y - deck) / plank);
  const shapes: Shape[] = [
    // 甲板：沿 z 铺，每 0.15 米一道板缝。
    box([-W, 0, -1.3], [W, deck, 0], 'teak'),
    custom([-W, deck - u, -1.3], [W, deck, 0], ([x]) => near(((x % 0.15) + 0.15) % 0.15, 0, u * 0.9), 'wood-dark'),
    // 缺了两块甲板：露出下面的暗色龙骨。
    box([-1.2, 0.03, -1.3], [-0.9, deck + 0.01, -0.35], null),
    box([-1.2, 0, -1.3], [-0.9, 0.03, -0.35], 'wood-dark'),
    // 墙：横铺的木板，奇偶行两种木色。
    custom([-W, deck, 0], [W, top, 0.15], ([, y]) => row(y) % 2 === 0, 'wood-mid'),
    custom([-W, deck, 0], [W, top, 0.15], ([, y]) => row(y) % 2 === 1, 'teak'),
    // 板缝：横缝和错开的竖向接头，凹进一格。
    custom([-W, deck, 0], [W, top, u], ([x, y]) => {
      const r = row(y), joint = ((x + 0.6 * (r % 3)) % 1.2 + 1.2) % 1.2;
      return near(y - deck - r * plank, 0, u * 0.9) || near(joint, 0, u * 0.9);
    }, null),
    box([-W, deck, u], [W, top, 2 * u], 'wood-dark'),
    // 墙根一道钢踢脚板，和墙面齐平（贴画要贴在同一个面上）。
    box([-W, deck, 0], [W, deck + 0.16, 0.15], 'paint-grey'),
    // 舱窗：黄铜圈，中间挖穿。
    cyl(2, [-0.35, 1.45, 0.05], 0.24, 0.09, 'brass'),
    cyl(2, [-0.35, 1.45, 0.05], 0.16, 0.2, null),
    // 右上角破洞：边缘参差的断口，断口外一圈露出木色断面。
    custom([1.12, 1.8, -0.1], [1.55, 2.4, 0.25], ([x, y]) => {
      const r = Math.hypot((x - 1.34) / 0.2, (y - 2.08) / 0.26);
      return r < 0.85 + 0.25 * hash(Math.floor(x / u) * 7 + Math.floor(y / u));
    }, null),
  ];
  // 钢肋：竖在墙前，每 0.2 米一颗铆钉。
  for (const x of [-1.0, 1.0]) {
    shapes.push(box([x - 0.1, deck, -0.06], [x + 0.1, top, 0], 'iron'));
    for (let y = deck + 0.2; y < top - 0.05; y += 0.2) for (const s of [-1, 1])
      shapes.push(box([x + s * 0.06 - u / 2, y - u / 2, -0.06 - u], [x + s * 0.06 + u / 2, y + u / 2, -0.06], 'steel-bright'));
  }
  return { id: 'hull-wall', unit: VOXEL_UNIT.standard, pedestal: false, role: 'scenery', shapes };
}

/** 预览场景里从左到右的摆放顺序。 */
export const VOXEL_SAMPLES: readonly VoxelModel[] = [
  angler(), ornateChest('chest-gold', GOLD_CHEST), ornateChest('chest-cursed', CURSED_CHEST), carvedChest(),
  harpoonGun(), goldBar(), vase(), compass(), hullWall(), bridge(), boat(),
];
