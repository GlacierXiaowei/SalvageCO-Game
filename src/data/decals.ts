// 贴画（负责人 11-11）：锈迹、水渍、藻、牌子、字用贴图做，不全做成 3D。纯 TS，不 import 引擎。
// 一个像素对应一格体素（DECAL_TEXEL 米），颜色只用 palette.ts 里的名字：贴画看起来是「画在方块上的」，不是另一种画风。
// assets/decals.pack.ts 把这里的像素变成贴图（最近邻采样、透明部分裁掉）。图案与位置均为实现暂定。
import { LEVELS, SHIP } from './ship.ts';
import { VOXEL_UNIT, type V3 } from './voxel-shapes.ts';

/** 贴画一个像素的边长（米）：和场景体素一样大。 */
export const DECAL_TEXEL = VOXEL_UNIT.standard;
/** 贴画离墙面的距离（米）：够近看不出是一张片，又不至于和墙面抢深度而闪烁。 */
export const DECAL_LIFT = 0.004;

export interface Decal {
  id: string;
  width: number;
  height: number;
  /** 第 x 列、第 y 行（从上往下）的颜色名；null 是透明。 */
  pixel: (x: number, y: number) => string | null;
}

/** 确定性的伪随机数（0–1）。 */
const hash = (n: number) => { const s = Math.sin(n * 91.7 + 47.3) * 43758.5453; return s - Math.floor(s); };

/** 楼层牌的 3×5 像素字形。 */
const GLYPHS: Record<string, string[]> = {
  'B': ['110', '101', '110', '101', '110'],
  'L': ['100', '100', '100', '100', '111'],
  '+': ['000', '010', '111', '010', '000'],
  '0': ['111', '101', '101', '101', '111'], '1': ['010', '110', '010', '010', '111'],
  '2': ['111', '001', '111', '100', '111'], '3': ['111', '001', '111', '001', '111'],
  '4': ['101', '101', '111', '001', '001'], '5': ['111', '100', '111', '001', '111'],
  '6': ['111', '100', '111', '101', '111'], '7': ['111', '001', '010', '010', '010'],
  '8': ['111', '101', '111', '101', '111'], '9': ['111', '101', '111', '001', '111'],
};

/** 从一个点往下淌的锈迹：中间长、两边短，每列长度不同，核心深、边缘浅。 */
function rustStreak(id: string, width: number, height: number, seed: number): Decal {
  const length = Array.from({ length: width }, (_, x) => {
    const centre = 1 - Math.abs(x - (width - 1) / 2) / (width / 2);
    return Math.round(height * (0.25 + 0.75 * centre * (0.55 + 0.45 * hash(seed + x))));
  });
  return { id, width, height, pixel: (x, y) => {
    if (y >= length[x]) return null;
    const tail = y / length[x];
    if (tail < 0.12) return 'rust-dark';
    return tail > 0.75 ? 'rust-light' : 'rust';
  } };
}

/** 水线下的藻和污垢：贴着墙根，上边缘参差不齐。 */
function algae(id: string, width: number, height: number, seed: number): Decal {
  const top = Array.from({ length: width }, (_, x) =>
    Math.round(height * (0.35 + 0.35 * Math.sin(x * 0.45 + seed) * 0.5 + 0.3 * hash(seed + x))));
  return { id, width, height, pixel: (x, y) => {
    const fromBottom = height - 1 - y;
    if (fromBottom > top[x]) return null;
    if (fromBottom === top[x]) return 'algae-light';
    return fromBottom < 2 ? 'grime' : 'algae';
  } };
}

/** 甲板号牌：黄黑警示条边框、深色底、白色数字（每笔 2×2 像素）。 */
function deckPlate(id: string, text: string): Decal {
  const width = text.length > 2 ? 30 : 24, height = 16, scale = 2, border = 2;
  const textWidth = text.length * 3 * scale + (text.length - 1) * scale;
  const left = Math.floor((width - textWidth) / 2), top = Math.floor((height - 5 * scale) / 2);
  return { id, width, height, pixel: (x, y) => {
    if (x < border || y < border || x >= width - border || y >= height - border)
      return ((x + y) >> 1) % 2 === 0 ? 'hazard' : 'glove';
    const cx = Math.floor((x - left) / scale), cy = Math.floor((y - top) / scale);
    const glyph = Math.floor(cx / 4), col = cx % 4;
    if (x >= left && cy >= 0 && cy < 5 && glyph < text.length && col < 3 && GLYPHS[text[glyph]][cy][col] === '1') return 'white';
    return 'paint-navy';
  } };
}

/** 警示牌：黄色三角、黑边、中间一个感叹号。 */
function warningSign(id: string): Decal {
  const width = 17, height = 15;
  return { id, width, height, pixel: (x, y) => {
    const half = (y + 1) * (width / 2) / height, dx = Math.abs(x - (width - 1) / 2);
    if (dx > half) return null;
    if (dx > half - 1.2 || y === height - 1) return 'glove';
    if (x === (width - 1) / 2 && ((y >= 5 && y <= 10) || y === 12)) return 'glove';
    return 'hazard';
  } };
}

function exitSign(id:string, chipped:boolean):Decal {
  const rows=['111010101110111','100010100100010','110001000100010','100010100100010','111010101110010'];
  return {id,width:32,height:10,pixel:(x,y)=>{
    if(chipped && x>=27+Math.floor(y/2))return null;
    return rows[y>>1][(x>>1)-1]==='1'?'glove':null;
  }};
}

export const DECALS: readonly Decal[] = [
  { id:'crew-notices', width:26, height:18, pixel:(x,y)=>{
    if(x>=2&&x<=12&&y>=2&&y<=15){
      if(y===3&&x===7)return 'retro-coral';
      if(y>=6&&y%3===0&&x>=4&&x<=10)return 'door-frame';
      return 'enamel-cream';
    }
    if(x>=15&&x<=24&&y>=4&&y<=14){
      if(y<12&&Math.abs(x-19)<=Math.floor((y-5)/2))return x===19&&y>=8?'glove':'hazard';
      return 'wall-top';
    }
    return null;
  }},
  { id: 'mess-menu', width: 28, height: 18, pixel: (x,y) => {
    if (y === 5 && x > 2 && x < 25) return 'table-oak';
    if (y >= 1 && y <= 3 && x > 7 && x < 20 && (x+y)%5 !== 0) return 'enamel-cream';
    for (const [row,end] of [[8,14],[11,19],[14,12]]) {
      if (y === row && ((x >= 3 && x <= end && x !== 8) || x === 23 || x === 24)) return 'wall-top';
    }
    return null;
  } },
  { id: 'mess-roster', width: 42, height: 18, pixel: (x,y) => {
    for (const [left,top,w,h,paper] of [[2,2,10,13,'enamel-cream'],[15,4,12,10,'wall-top'],[30,1,9,13,'table-oak']] as const) {
      const u=x-left,v=y-top;
      if (u<0 || u>=w || v<0 || v>=h) continue;
      if (v===0 && u===(w>>1)) return 'retro-coral';
      if (v>=3 && v%3===0 && u>=2 && u<w-2) return 'door-frame';
      return paper;
    }
    return null;
  } },
  { id: 'mess-soda', width: 22, height: 5, pixel: (x,y) => {
    const rows=['01110111011000100','01000101010101010','01110101010101110','00010101010101010','01110111011001010'];
    return rows[y][x-2]==='1' ? 'enamel-cream' : null;
  } },
  { id:'lab-first-aid',width:19,height:19,pixel:(x,y)=>
    ((x>=7 && x<=11 && y>=3 && y<=15) || (y>=7 && y<=11 && x>=3 && x<=15))?'kelp-green':'wall-top' },
  { id: 'lab-stripes', width: 42, height: 8, pixel: (x,y) => ((x+y)>>2)%2 ? 'hazard' : 'glove' },
  exitSign('lab-exit',true),
  exitSign('lab-exit-intact',false),
  rustStreak('rust-porthole', 14, 36, 3),
  rustStreak('rust-rivet', 6, 22, 11),
  rustStreak('rust-rivet-2', 5, 16, 17),
  algae('algae-base', 96, 14, 5),
  deckPlate('plate-03', '03'),
  deckPlate('deck-b1', 'B1'),
  deckPlate('deck-b2', 'B2'),
  deckPlate('deck-l0', 'L0'),
  deckPlate('deck-l1', 'L+1'),
  deckPlate('deck-l2', 'L+2'),
  warningSign('warning'),
  // 沉船里各舱门口的号牌。
  ...['01', '02', '04', '05', '06', '07', '08', '09', '10'].map(text => deckPlate(`plate-${text}`, text)),
];

/**
 * 贴在一个模型正面（朝 -Z 的面）上的贴画：center 是贴画中心在模型坐标里的 x、y，face 是形状里写的那个面的 z。
 * 体素网格的表面比形状外扩半格（格子中心落在形状边界上），摆放时要减去半格；见 decalFaceZ。
 */
export interface DecalPlacement { decal: string; center: readonly [number, number]; face: number }

/** 第 i 张贴画在模型坐标里的 z：网格表面再往外抬 DECAL_LIFT，后贴的再远一点，重叠处不抢深度。 */
export const decalFaceZ = (placement: DecalPlacement, unit: number, index: number): number =>
  placement.face - unit / 2 - DECAL_LIFT * (1 + index * 0.5);

/** 船舱墙样张上的贴画（配合 voxel-samples.ts 的 hullWall）。 */
export const DECAL_PLACEMENTS: Record<string, DecalPlacement[]> = {
  'hull-wall': [
    { decal: 'rust-porthole', center: [-0.35, 0.65], face: 0 },
    { decal: 'rust-rivet', center: [1.0, 1.55], face: -0.06 },
    { decal: 'rust-rivet-2', center: [-1.0, 1.85], face: -0.06 },
    { decal: 'algae-base', center: [0.0, 0.34], face: 0 },
    { decal: 'plate-03', center: [0.55, 1.75], face: 0 },
    { decal: 'warning', center: [0.55, 1.15], face: 0 },
  ],
};

// ---- 沉船里的贴画（美术铁律 20、21：锈迹、藻、牌子用贴画）----

/** 世界里的一张贴画：pos 是贴画中心，yaw 是绕 Y 轴的转角（贴画片默认朝 -Z）。 */
export interface WorldDecal { decal: string; pos: V3; yaw: number }
export type WallNormal = '+x' | '-x' | '+z' | '-z';
/** 朝向为 normal 的墙面上的贴画：face 是形状里墙面的坐标，along 是沿墙的坐标，y 是贴画中心的高度。 */
export function onWall(decal: string, normal: WallNormal, face: number, along: number, y: number): WorldDecal {
  const sign = normal[0] === '+' ? 1 : -1, out = face + sign * (VOXEL_UNIT.standard / 2 + DECAL_LIFT);
  return normal[1] === 'z' ? { decal, pos: [along, y, out], yaw: sign > 0 ? Math.PI : 0 }
    : { decal, pos: [out, y, along], yaw: sign > 0 ? -Math.PI / 2 : Math.PI / 2 };
}
/** 贴画朝向的单位法线（由 yaw 算出）。 */
export const decalNormal = (d: WorldDecal): V3 => [-Math.sin(d.yaw), 0, -Math.cos(d.yaw)];

const PLATE_TEXT: Record<2 | 3, readonly (string | null)[]> = {
  2: ['08', '04', '04', null, '05', '06', '07'],
  3: ['10', '01', '02', null, '03', '03', '09'],
};
export const WRECK_DECALS: readonly WorldDecal[] = (() => {
  const out: WorldDecal[] = [];
  const HW = SHIP.width / 2, hullFace = HW - SHIP.hull, aisleFace = SHIP.aisle - SHIP.partition / 2;
  const streaks = ['rust-porthole', 'rust-rivet', 'rust-rivet-2'];
  const height = (id: string) => DECALS.find(d => d.id === id)!.height * DECAL_TEXEL;
  for (const { level, floor } of LEVELS) {
    // 钢舱壁：从腰间的横缝往下淌的锈迹，每面一道，左右交替。
    SHIP.bulkheads.slice(1, -1).forEach((x, i) => {
      for (const side of [-1, 1]) {
        const id = streaks[(i + level + (side > 0 ? 1 : 0)) % streaks.length];
        const z = ((i + level) % 2 ? 1 : -1) * side * (4.6 + (i % 3) * 0.5);
        out.push(onWall(id, side > 0 ? '+x' : '-x', x + side * SHIP.wall / 2, z, floor + 1.625 - height(id) / 2));
      }
    });
    // 走廊隔墙上，每个舱门旁边一块号牌。
    PLATE_TEXT[level].forEach((text, s) => {
      if (text === null) return;
      const mid = (SHIP.bulkheads[s] + SHIP.bulkheads[s + 1]) / 2;
      for (const side of [-1, 1]) out.push(onWall(`plate-${text}`, side > 0 ? '-z' : '+z', side * aisleFace, mid + 1.7, floor + 1.75));
    });
  }
  // 第 3 层船壳内侧的墙根：藻和污垢，落在两根钢肋之间。
  const algaeY = SHIP.bottom + height('algae-base') / 2;
  for (const x of [-34, -26, -14, -2, 6, 14, 26, 34]) out.push(onWall('algae-base', '-z', hullFace, x, algaeY));
  for (const x of [-38, -26, -2, 10, 22, 34]) out.push(onWall('algae-base', '+z', -hullFace, x, algaeY));
  // 警示牌：2 号货舱的破洞旁边、通往破洞那间舱和机舱的门旁边。
  out.push(onWall('warning', '+z', -hullFace, SHIP.hole[0] - SHIP.holeHalf[0] - 1, SHIP.bottom + 1.5));
  for (const s of [2, 6]) {
    const mid = (SHIP.bulkheads[s] + SHIP.bulkheads[s + 1]) / 2;
    out.push(onWall('warning', '+z', -aisleFace, mid - 1.7, SHIP.bottom + 1.75));
  }
  return out;
})();
