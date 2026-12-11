// 全部材质的颜色表。纯色面（docs/art-rules.md）只定义底色，不贴图。
// assets/materials.pack.ts 按这张表生成材质资产；场景和显示层只能引用这里的名字。
export type Rgba = [number, number, number, number];

/** 受灯光影响的面。 */
export const LIT: Record<string, { color: Rgba }> = {
  hull: { color: [0.65, 0.69, 0.7, 1] },
  floor: { color: [0.28, 0.35, 0.36, 1] },
  boat: { color: [0.86, 0.88, 0.85, 1] },
  white: { color: [0.85, 0.87, 0.87, 1] },
  blue: { color: [0.2, 0.45, 0.75, 1] },
  purple: { color: [0.48, 0.25, 0.6, 1] },
  gold: { color: [0.75, 0.58, 0.21, 1] },
  red: { color: [0.8, 0.15, 0.2, 1] },
  // 作业平台大厅
  deck: { color: [0.2, 0.24, 0.26, 1] },
  steel: { color: [0.36, 0.41, 0.44, 1] },
  bulkhead: { color: [0.3, 0.38, 0.4, 1] },
  wood: { color: [0.45, 0.31, 0.18, 1] },
  paper: { color: [0.8, 0.74, 0.6, 1] },
  suit: { color: [0.82, 0.42, 0.14, 1] },
  hazard: { color: [0.85, 0.66, 0.12, 1] },
  // 潜水员的手套、鮟鱇的身体
  glove: { color: [0.1, 0.11, 0.12, 1] },
  angler: { color: [0.11, 0.15, 0.16, 1] },
};
/** 自发光的面，不受灯光影响：灯管、屏幕、导航标记，以及鮟鱇的诱饵灯（按品质色）。 */
export const UNLIT: Record<string, Rgba> = {
  marker: [0.18, 0.8, 0.63, 1],
  lamp: [1, 0.93, 0.78, 1],
  screen: [0.35, 0.9, 0.8, 1],
  'glow-gold': [0.95, 0.68, 0.2, 1],
  'glow-purple': [0.62, 0.32, 0.9, 1],
  'uv-purple': [0.22, 0.03, 0.96, 1],
  'glow-red': [0.95, 0.2, 0.26, 1],
};
/** 水面：双面可见。 */
export const WATER: Rgba = [0.16, 0.33, 0.37, 1];

/**
 * 体素模型的表面类别：同一类共用一个材质（白色底色 × 顶点色）。
 * 发光面就是它本来的颜色，不加亮、不加泛光：加亮会被色调映射压成白色，在黑暗里变成一块不照亮任何东西的白片。
 * 发光的东西要真的照亮周围：模型在发光位置放同色点光（voxel-samples.ts 的 lights，负责人 11-11）。数值均为实现暂定。
 */
export const VOXEL_SURFACES = {
  matte: { roughness: 1, metallic: 0, specular: 0, clearcoat: 0 },
  metal: { roughness: 1, metallic: 0, specular: 0, clearcoat: 0 },
  gloss: { roughness: 1, metallic: 0, specular: 0, clearcoat: 0 },
  glow: { strength: 1 },
  'cockpit-glass': { opacity: 0.055 },
} as const;
export type VoxelSurface = keyof typeof VOXEL_SURFACES;
export const VOXEL_SURFACE_ORDER: readonly VoxelSurface[] = ['matte', 'metal', 'gloss', 'glow', 'cockpit-glass'];

function maritimePaint(rgb: number, surface: VoxelSurface) {
  const channel = (shift: number) => {
    const c = ((rgb >> shift) & 255) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const color: Rgba = [channel(16), channel(8), channel(0), 1];
  return { color, surface };
}

const wallTop = maritimePaint(0xb2bec6, 'matte');
const wallMid = maritimePaint(0x3d667a, 'matte');
// Bake the translucent appearance into the wall paint, without a second surface.
const wallStains = Object.fromEntries(
  Object.entries({ top: wallTop, mid: wallMid }).flatMap(([band, base]) =>
    Object.entries({ brown: 0x6c5443, gray: 0x454b4c }).flatMap(([tone, rgb]) => {
      const tint = maritimePaint(rgb, 'matte').color;
      return [0.09, 0.19, 0.30, 0.41].map((opacity, i) => {
        const color: Rgba = [
          base.color[0] + (tint[0]-base.color[0])*opacity,
          base.color[1] + (tint[1]-base.color[1])*opacity,
          base.color[2] + (tint[2]-base.color[2])*opacity,
          1,
        ];
        return [`wall-${band}-${tone}-${i+1}`, { color, surface: 'matte' }];
      });
    })),
);

/** 体素模型专用的颜色（线性 RGB）。名字不在这里时去 LIT（哑光）、UNLIT（发光）里找。 */
export const VOXEL_PAINT: Record<string, { color: Rgba; surface: VoxelSurface }> = {
  'lobby-deck': maritimePaint(0x9ea7ac,'matte'),
  'lobby-weld': maritimePaint(0x889196,'matte'),
  'lobby-shell-steel': maritimePaint(0xcdd5da,'metal'),
  'lobby-sheet-edge': maritimePaint(0xb0bac0,'metal'),
  'lobby-girder': maritimePaint(0x768087,'metal'),
  'dna-wall-panel': maritimePaint(0x5b6770,'matte'),
  'dna-pillar-light': maritimePaint(0xc8d1d8,'matte'),
  'dna-trim-dark': maritimePaint(0x36414a,'matte'),
  'dna-floor-pad': maritimePaint(0x4b565f,'matte'),
  'dna-core-white': maritimePaint(0xe4fbff,'glow'),
  'dna-cyan-glow': maritimePaint(0x38d2ff,'glow'),
  'dna-screen-blue': maritimePaint(0x28a8e8,'glow'),
  'dna-steel-blue': maritimePaint(0x2c4962,'matte'),
  'dna-pipe-grey': maritimePaint(0x8b99a6,'matte'),
  'survey-floor': maritimePaint(0xacb7c0,'matte'),
  'survey-teal-steel': maritimePaint(0x18676b,'metal'),
  'survey-lamp': maritimePaint(0xe2f9ff,'glow'),
  'survey-indicator': maritimePaint(0xffc354,'glow'),
  'survey-crt': maritimePaint(0x23594b,'glow'),
  'survey-dna': maritimePaint(0x85efe2,'glow'),
  'survey-water-dark': maritimePaint(0x256586,'matte'),
  'survey-water-light': maritimePaint(0x4ebbd0,'matte'),
  'survey-haze': maritimePaint(0xa7d5e6,'matte'),
  'slot-red': maritimePaint(0xd9382e,'matte'),
  'slot-red-trim': maritimePaint(0xa8261e,'matte'),
  'slot-porcelain': maritimePaint(0xeef2f5,'matte'),
  'slot-silver': maritimePaint(0xb4c0ca,'matte'),
  'slot-steel': maritimePaint(0x7d8a96,'matte'),
  'slot-pipe-clamp': maritimePaint(0x5a6772,'matte'),
  'slot-charcoal': maritimePaint(0x2a3138,'matte'),
  'slot-gold': maritimePaint(0xf2b82e,'matte'),
  'survey-red': maritimePaint(0xe83b35,'matte'),
  'survey-basalt': maritimePaint(0x34424b,'matte'),
  'survey-white': maritimePaint(0xffffff,'matte'),
  'survey-silver': maritimePaint(0xbdced5,'metal'),
  'survey-yellow': maritimePaint(0xffca12,'matte'),
  'survey-glass': maritimePaint(0x124763,'gloss'),
  'sub-canopy': maritimePaint(0xffffff,'cockpit-glass'),
  'sub-instrument': maritimePaint(0x4096aa,'glow'),
  'survey-teal': maritimePaint(0x154e43,'matte'),
  'survey-cyan': maritimePaint(0x59ecdb,'gloss'),
  'survey-sea': maritimePaint(0x1684b7,'matte'),
  'item-walnut': maritimePaint(0x603524, 'matte'),
  'item-wood': maritimePaint(0x985938, 'matte'),
  'item-oil': maritimePaint(0xcc8b49, 'gloss'),
  'item-rope': maritimePaint(0xc5a16d, 'matte'),
  'item-wax': maritimePaint(0x9b2539, 'gloss'),
  'item-velvet': maritimePaint(0x732337, 'matte'),
  'item-ebony': maritimePaint(0x29303c, 'matte'),
  'item-brass': maritimePaint(0xb47738, 'metal'),
  'item-gold': maritimePaint(0xe6ae48, 'metal'),
  'item-foil': maritimePaint(0xffdb80, 'metal'),
  'item-jade': maritimePaint(0x379e73, 'gloss'),
  'item-nephrite': maritimePaint(0x19664f, 'gloss'),
  'item-vein': maritimePaint(0x85d5a3, 'gloss'),
  'item-silk': maritimePaint(0xf6bd48, 'matte'),
  'item-ruby': maritimePaint(0xc12950, 'gloss'),
  'item-ruby-deep': maritimePaint(0x69051d, 'gloss'),
  'item-ruby-red': maritimePaint(0xb90928, 'gloss'),
  'item-ruby-light': maritimePaint(0xf3304c, 'gloss'),
  'item-necklace-silver-light': maritimePaint(0xe6edf2, 'metal'),
  'item-necklace-silver-shadow': maritimePaint(0x919da8, 'metal'),
  'item-ruby-table': maritimePaint(0xe51a38, 'gloss'),
  'item-ruby-fire': maritimePaint(0xffa1ad, 'gloss'),
  'item-diamond': maritimePaint(0xe3f1ff, 'gloss'),
  'item-diamond-flash': maritimePaint(0xffffff, 'gloss'),
  'item-diamond-shadow': maritimePaint(0x9db8d2, 'gloss'),
  'item-gold-shadow': maritimePaint(0x9f6226, 'metal'),
  'item-jade-light': maritimePaint(0x5cbe90, 'gloss'),
  'item-haze-blue': maritimePaint(0x6d83d6, 'gloss'),
  'item-ember': maritimePaint(0xfc4b75, 'glow'),
  'item-amber': maritimePaint(0xebae49, 'gloss'),
  'item-insect': maritimePaint(0x3e271e, 'matte'),
  'item-wing': maritimePaint(0x85542d, 'gloss'),
  'item-abyss': maritimePaint(0x253975, 'gloss'),
  'item-nebula': maritimePaint(0x505ac8, 'gloss'),
  'item-star': maritimePaint(0x66dcdc, 'glow'),
  'item-silver': maritimePaint(0xa1c6d1, 'metal'),
  'item-wine': maritimePaint(0x4d1c33, 'matte'),
  'item-carmine': maritimePaint(0xa52d4b, 'matte'),
  'item-nap': maritimePaint(0xc34b60, 'matte'),
  'item-ivory': maritimePaint(0xede1c8, 'gloss'),
  'item-nacre-rose': maritimePaint(0xddbed1, 'gloss'),
  'item-nacre-sea': maritimePaint(0xb4d9d2, 'gloss'),
  'item-pearl-ink': maritimePaint(0x24293d, 'gloss'),
  'item-pearl-plum': maritimePaint(0x4a3c5a, 'gloss'),
  'item-pearl-teal': maritimePaint(0x305752, 'gloss'),
  'item-pearl-sheen': maritimePaint(0x687a83, 'gloss'),
  'item-porcelain': maritimePaint(0xe6e4dc, 'gloss'),
  'item-cobalt': maritimePaint(0x294576, 'gloss'),
  'item-cobalt-wash': maritimePaint(0x506fa1, 'gloss'),
  'item-rosewood': maritimePaint(0x683333, 'matte'),
  'item-candle': maritimePaint(0xe9dab9, 'matte'),
  'item-tallow': maritimePaint(0xf8ead3, 'matte'),
  'item-plate-silver': maritimePaint(0xc6c8cb, 'metal'),
  'item-rubber': maritimePaint(0x333442, 'matte'),
  'item-drone-shell': maritimePaint(0xc2ccd0, 'matte'),
  'item-drone-slate': maritimePaint(0x627581, 'matte'),
  'item-drone-blue': maritimePaint(0x346d99, 'matte'),
  'item-drone-lens': maritimePaint(0x13263b, 'matte'),
  'item-drone-port': maritimePaint(0xb64f46, 'glow'),
  'item-drone-starboard': maritimePaint(0x489866, 'glow'),
  'item-coral': maritimePaint(0xbb7970, 'gloss'),
  'item-coral-tip': maritimePaint(0xd59b88, 'gloss'),
  'item-midnight-enamel': maritimePaint(0x263951, 'gloss'),
  'item-lunar-platinum': maritimePaint(0xd3dce0, 'metal'),
  'item-sapphire': maritimePaint(0x426899, 'gloss'),
  'item-sapphire-flash': maritimePaint(0x729ac9, 'gloss'),
  'item-moonstone': maritimePaint(0x76a6b9, 'gloss'),
  'item-moonstone-flash': maritimePaint(0xb6d7db, 'gloss'),
  'item-sunstone-flash': maritimePaint(0xed8962, 'gloss'),
  'item-garnet': maritimePaint(0x842f44, 'gloss'),
  'item-shell-cream': maritimePaint(0xe3cfb0, 'gloss'),
  'item-shell-biscuit': maritimePaint(0xb6a18f, 'gloss'),
  'item-coral-oxblood': maritimePaint(0x834f50, 'gloss'),
  'item-coral-brick': maritimePaint(0xa36460, 'gloss'),
  'item-coral-cut': maritimePaint(0xdfc7bf, 'matte'),
  'item-saddle-leather': maritimePaint(0x573628, 'matte'),
  'item-titanium': maritimePaint(0x899ba8, 'metal'),
  'item-titanium-shadow': maritimePaint(0x536674, 'metal'),
  'item-rescue-orange': maritimePaint(0xfb7538, 'matte'),
  'item-pcb-mask': maritimePaint(0x174e46, 'gloss'),
  'item-pcb-edge': maritimePaint(0x263a44, 'gloss'),
  'item-verdigris': maritimePaint(0x59897d, 'matte'),
  'item-honed-steel': maritimePaint(0xe6eef3, 'metal'),
  'suit-silver': maritimePaint(0xc8d4dc, 'matte'),
  'suit-blue': maritimePaint(0x347caf, 'matte'),
  'suit-carbon': maritimePaint(0x38434b, 'matte'),
  'deck-plate-a': maritimePaint(0x7f919e, 'matte'),
  'deck-plate-b': maritimePaint(0x738592, 'matte'),
  'deck-seam': maritimePaint(0x586875, 'matte'),
  'deck-tread': maritimePaint(0x93a5b2, 'matte'),
  'hull-steel': maritimePaint(0x758a9c, 'matte'),
  'hull-steel-alt': maritimePaint(0x869cae, 'matte'),
  'hull-white': maritimePaint(0xf4f8fa, 'matte'),
  'hull-red': maritimePaint(0xce3834, 'matte'),
  'hull-rudder': maritimePaint(0xa82e2b, 'matte'),
  'super-white': maritimePaint(0xdce7ee, 'matte'),
  'super-trim': maritimePaint(0x3c5366, 'matte'),
  'deck-walkway': maritimePaint(0x61747f, 'matte'),
  'deck-line-yellow': maritimePaint(0xe6b22e, 'matte'),
  'seabed-mud': maritimePaint(0x1b313b, 'matte'),
  'seabed-berm': maritimePaint(0x29434d, 'matte'),
  'seabed-gravel': maritimePaint(0x3b4c50, 'matte'),
  'seabed-reef': maritimePaint(0x151f24, 'matte'),
  'seabed-weed': maritimePaint(0x355946, 'matte'),
  'seabed-shell': maritimePaint(0x6f7e82, 'matte'),
  'worn-steel': maritimePaint(0x69777b, 'matte'),
  'oxidized-steel': maritimePaint(0x504841, 'matte'),
  'wall-top': wallTop,
  'wall-mid': wallMid,
  ...wallStains,
  'wall-rib': maritimePaint(0x9aaab6, 'matte'),
  'wall-skirt': maritimePaint(0x253542, 'matte'),
  'door-frame': maritimePaint(0x506778, 'matte'),
  'door-leaf': maritimePaint(0x364f61, 'matte'),
  'galvanized-pipe': maritimePaint(0x778c9b, 'matte'),
  'cargo-blue': maritimePaint(0x2f6f8f, 'matte'),
  'safety-yellow': maritimePaint(0xc98b1d, 'matte'),
  'table-oak': maritimePaint(0xc49660, 'matte'),
  'wood-walnut': maritimePaint(0x916043, 'matte'),
  'enamel-cream': maritimePaint(0xe0d4b7, 'matte'),
  'frost-ice': maritimePaint(0xc4dae2, 'matte'),
  'med-white': maritimePaint(0xd7e5e3, 'matte'),
  'med-mint': maritimePaint(0x81c4af, 'matte'),
  'med-glass': maritimePaint(0x89cbd2, 'gloss'),
  'med-bottle-amber': maritimePaint(0x95561d, 'gloss'),
  'med-navy': maritimePaint(0x285378, 'matte'),
  'med-green': maritimePaint(0x168461, 'matte'),
  'med-coral': maritimePaint(0xdb574c, 'matte'),
  'med-amber': maritimePaint(0xeba92d, 'matte'),
  'med-cobalt': maritimePaint(0x285cb1, 'matte'),
  'stash-teak': maritimePaint(0x80422f, 'matte'),
  'stash-pine': maritimePaint(0xd5a05b, 'matte'),
  'stash-emerald': maritimePaint(0x205d4d, 'matte'),
  'stash-bottle-green': maritimePaint(0x184b37, 'gloss'),
  'stash-bottle-claret': maritimePaint(0x652b39, 'gloss'),
  'switchboard-jade': maritimePaint(0x397d60, 'matte'),
  'battery-cobalt': maritimePaint(0x2258a5, 'matte'),
  'rubber-carbon': maritimePaint(0x182634, 'matte'),
  'busbar-copper': maritimePaint(0xb26058, 'metal'),
  'retro-coral': maritimePaint(0xc4604a, 'matte'),
  'machine-dove': maritimePaint(0xA69F90, 'matte'),
  'machine-graphite': maritimePaint(0x52545A, 'matte'),
  'bench-ash': maritimePaint(0xA99A85, 'matte'),
  'machine-oxblood': maritimePaint(0x805754, 'matte'),
  'machine-ochre': maritimePaint(0xA48654, 'matte'),
  'machine-petrol': maritimePaint(0x527579, 'matte'),
  'oxide-red-primer': maritimePaint(0x986052, 'matte'),
  'machine-olive': maritimePaint(0x75855d, 'matte'),
  'copper-pipe': maritimePaint(0xb17554, 'metal'),
  'cushion-burgundy': maritimePaint(0x884650, 'matte'),
  'barnacle-shell': maritimePaint(0xbdb8a4, 'matte'),
  'marine-brass': maritimePaint(0xd4a243, 'metal'),
  'marine-steel': maritimePaint(0xb8c7d4, 'metal'),
  'marine-glass': maritimePaint(0x39768c, 'gloss'),
  'tube-seafoam': maritimePaint(0x81998f, 'matte'),
  'kelp-olive': maritimePaint(0x627845, 'matte'),
  'kelp-green': maritimePaint(0x416e58, 'matte'),
  'fire-pipe': { color: [0.68, 0.115, 0.025, 1], surface: 'metal' },
  'exit-amber': maritimePaint(0xaa8048, 'matte'),
  'vending-cyan': maritimePaint(0x4a7872, 'matte'),
  // 木头：深、中、浅三档，雕花和边框靠深浅分出层次。
  'wood-dark': { color: [0.09, 0.05, 0.03, 1], surface: 'matte' },
  'wood-mid': { color: [0.22, 0.12, 0.06, 1], surface: 'matte' },
  'wood-light': { color: [0.42, 0.26, 0.13, 1], surface: 'matte' },
  // 金属
  'gold-bright': { color: [1, 0.74, 0.32, 1], surface: 'metal' },
  'gold-deep': { color: [0.55, 0.33, 0.1, 1], surface: 'metal' },
  brass: { color: [0.62, 0.45, 0.2, 1], surface: 'metal' },
  iron: { color: [0.1, 0.1, 0.11, 1], surface: 'metal' },
  'steel-bright': { color: [0.55, 0.58, 0.6, 1], surface: 'metal' },
  // 白金（华丽宝箱的框）、铜、银
  platinum: { color: [0.74, 0.77, 0.84, 1], surface: 'metal' },
  'platinum-deep': { color: [0.2, 0.22, 0.32, 1], surface: 'metal' },
  copper: { color: [0.72, 0.33, 0.14, 1], surface: 'metal' },
  silver: { color: [0.72, 0.75, 0.8, 1], surface: 'metal' },
  // 釉面、玻璃、瓷
  'enamel-blue': { color: [0.03, 0.17, 0.5, 1], surface: 'gloss' },
  'enamel-deep': { color: [0.01, 0.05, 0.16, 1], surface: 'gloss' },
  porcelain: { color: [0.86, 0.87, 0.84, 1], surface: 'gloss' },
  cobalt: { color: [0.04, 0.12, 0.45, 1], surface: 'gloss' },
  'enamel-purple': { color: [0.12, 0.02, 0.2, 1], surface: 'gloss' },
  glass: { color: [0.03, 0.07, 0.09, 1], surface: 'gloss' },
  'enamel-red': { color: [0.38, 0.02, 0.04, 1], surface: 'gloss' },
  // 宝石：不发光，靠光泽（发光的东西必须真的照亮周围，铁律 22）。
  'gem-red': { color: [0.7, 0.02, 0.06, 1], surface: 'gloss' },
  'gem-green': { color: [0.03, 0.45, 0.2, 1], surface: 'gloss' },
  // 布、绒
  canvas: { color: [0.42, 0.35, 0.22, 1], surface: 'matte' },
  velvet: { color: [0.22, 0.02, 0.05, 1], surface: 'matte' },
  // 油漆（船）
  'paint-white': { color: [0.78, 0.8, 0.79, 1], surface: 'matte' },
  'paint-navy': { color: [0.05, 0.14, 0.3, 1], surface: 'matte' },
  'paint-red': { color: [0.42, 0.05, 0.04, 1], surface: 'matte' },
  'paint-grey': { color: [0.32, 0.35, 0.37, 1], surface: 'matte' },
  teak: { color: [0.32, 0.2, 0.1, 1], surface: 'matte' },
  rust: { color: [0.3, 0.12, 0.05, 1], surface: 'matte' },
  // 贴画用：锈渍、水线以下的藻和污垢。
  'rust-light': { color: [0.48, 0.2, 0.06, 1], surface: 'matte' },
  'rust-dark': { color: [0.14, 0.05, 0.02, 1], surface: 'matte' },
  algae: { color: [0.05, 0.11, 0.05, 1], surface: 'matte' },
  'algae-light': { color: [0.12, 0.22, 0.08, 1], surface: 'matte' },
  grime: { color: [0.06, 0.07, 0.06, 1], surface: 'matte' },
  // 鮟鱇：湿润的深色皮肤、稍浅的腹部、暗红口腔、带光泽的牙和眼睛。
  'angler-skin': { color: [0.035, 0.05, 0.055, 1], surface: 'gloss' },
  'angler-belly': { color: [0.1, 0.11, 0.1, 1], surface: 'matte' },
  'angler-fin': { color: [0.06, 0.08, 0.09, 1], surface: 'matte' },
  'angler-mouth': { color: [0.22, 0.03, 0.04, 1], surface: 'matte' },
  tooth: { color: [0.8, 0.78, 0.68, 1], surface: 'gloss' },
  eye: { color: [0.01, 0.01, 0.01, 1], surface: 'gloss' },
  'eye-ring': { color: [0.5, 0.45, 0.3, 1], surface: 'gloss' },
  // 发光：宝石与灯
  'interact-white': { color: [.74,.76,.78,1], surface:'glow' },
  'silver-aura': { color: [.70,.81,.94,1], surface:'glow' },
  'ruby-heart': { color: [.82,.022,.072,1], surface:'glow' },
  'ruby-facet': { color: [.43,.008,.065,1], surface:'gloss' },
  'copper-plate': maritimePaint(0xb76b50,'metal'),
  'copper-dark': maritimePaint(0x754437,'metal'),
  'copper-patina': maritimePaint(0x5e8877,'matte'),
  'glow-blue': { color: [0.05, 0.25, 0.9, 1], surface: 'glow' },
  'crab-flesh': maritimePaint(0xe7c4c2, 'matte'),
  'crab-fold': maritimePaint(0xb57e83, 'matte'),
  'eel-maw': maritimePaint(0x9d293e, 'matte'),
  'eel-hide': maritimePaint(0x234951, 'matte'),
  'eel-flank': maritimePaint(0x497478, 'matte'),
  'eel-organ': maritimePaint(0x366c74, 'matte'),
  'eel-belly': maritimePaint(0xa0afaf, 'matte'),
  'eel-charge': maritimePaint(0x42afe4, 'glow'),
  'mutant-cyst': maritimePaint(0xa22d61, 'gloss'),
  'drowned-skin': maritimePaint(0x799589, 'matte'),
  'spider-shell': maritimePaint(0x394153, 'matte'),
  'spider-ridge': maritimePaint(0x677080, 'matte'),
  // 紫水晶：偏深、饱和的紫。
  amethyst: { color: [0.32, 0.05, 0.68, 1], surface: 'glow' },
  // --- Stage 4A ---
  'pilot-enamel': maritimePaint(0x3f4e5c, 'matte'),
  'console-ink': maritimePaint(0x2d3945, 'matte'),
  'console-fascia': maritimePaint(0x98a7b3, 'matte'),
  'instrument-steel': maritimePaint(0x6e7f8d, 'matte'),
  'instrument-red': maritimePaint(0x813f43, 'matte'),
  'seat-charcoal': maritimePaint(0x475766, 'matte'),
  'crt-off': maritimePaint(0x28343b, 'matte'),
  'helm-brass': maritimePaint(0x968058, 'matte'),
  'chart-walnut': maritimePaint(0x5b4336, 'matte'),
  'projection-silver': maritimePaint(0xe2ebf3, 'matte'),
  'chart-ink': maritimePaint(0x406d91, 'matte'),
  'key-copper': maritimePaint(0x896c59, 'matte'),
  // --- Stage 4B ---
  'galley-inox': maritimePaint(0x8d9ca6, 'metal'),
  'galley-brushed': maritimePaint(0x5b6b77, 'metal'),
  'range-iron': maritimePaint(0x2c343d, 'metal'),
  'board-maple': maritimePaint(0xd79859, 'matte'),
  'tomato-skin': maritimePaint(0xe8493c, 'matte'),
  'garden-leaf': maritimePaint(0x57ac53, 'matte'),
  'carrot-skin': maritimePaint(0xf28a33, 'matte'),
  'flour-sacking': maritimePaint(0xc18c57, 'matte'),
  'tin-azure': maritimePaint(0x4296bb, 'matte'),
  'label-white': maritimePaint(0xf1f4ef, 'matte'),
  'oil-gold': maritimePaint(0xe4aa32, 'matte'),
  'steamer-enamel': maritimePaint(0x4e6c78, 'matte'),
  'extractor-shell': maritimePaint(0x6f7f8b, 'metal'),
  'extractor-filter': maritimePaint(0x283139, 'matte'),
  'pot-lip': maritimePaint(0xa7b2b7, 'metal'),
  'pump-casting': maritimePaint(0x3d5e57, 'matte'),
  'valve-bronze': maritimePaint(0x8f7748, 'metal'),
  'pipe-clamp': maritimePaint(0x6f7e89, 'metal'),
  'co2-oxblood': maritimePaint(0x843936, 'matte'),
  'pump-rib': maritimePaint(0x52756d, 'metal'),
  'hydraulic-return': maritimePaint(0x98483e, 'metal'),
  'fire-enamel': maritimePaint(0xd53c38, 'matte'),
  'cabinet-glazing': maritimePaint(0x82acbb, 'metal'),
  // --- Stage 4D ---
  'archive-green': maritimePaint(0x465852, 'metal'),
  'archive-face': maritimePaint(0x596c65, 'metal'),
  'recorder-orange': maritimePaint(0xfb6130, 'matte'),
  'file-paper': maritimePaint(0xecf3f4, 'matte'),
  'chart-water': maritimePaint(0xa6dce0, 'matte'),
  'locker-blue': maritimePaint(0x587b96, 'metal'),
  'overall-navy': maritimePaint(0x28496c, 'matte'),
  'wash-porcelain': maritimePaint(0xf4fafb, 'gloss'),
  'partition-aqua': maritimePaint(0x94bdbd, 'matte'),
  'mirror-silver': maritimePaint(0xb4d5e1, 'metal'),
  'supply-berry': maritimePaint(0xa64667, 'matte'),
  'cast-iron': maritimePaint(0x414c56, 'metal'),
  'oil-can': maritimePaint(0xad6336, 'matte'),
  'packing-film': maritimePaint(0xb3c6ce, 'matte'),
  // --- Stage 4C1 ---
  'fore-slate': maritimePaint(0x3b4b58, 'matte'),
  'fore-plate': maritimePaint(0x5a6b78, 'matte'),
  'fore-inox': maritimePaint(0x8899a6, 'matte'),
  'fore-forging': maritimePaint(0x35434c, 'matte'),
  'fore-chain-edge': maritimePaint(0x546471, 'matte'),
  'fore-label': maritimePaint(0xd8e1dd, 'matte'),
  'fore-primer': maritimePaint(0x984e42, 'matte'),
  'fore-ochre': maritimePaint(0xd19b2a, 'matte'),
  'fore-navy': maritimePaint(0x354f69, 'matte'),
  'fore-webbing': maritimePaint(0x7f8d83, 'matte'),
  'fore-flange': maritimePaint(0x7c8d9a, 'matte'),
  'fore-base': maritimePaint(0x2e3a45, 'matte'),
  'fore-emergency': maritimePaint(0xc93e38, 'matte'),
  'fore-bottle-silver': maritimePaint(0x95a5b0, 'matte'),
  'fore-timber': maritimePaint(0xc9955b, 'matte'),
  'fore-deck-plate': maritimePaint(0x465662, 'matte'),
  'fore-tread': maritimePaint(0x738490, 'matte'),
  'fore-hullgray': maritimePaint(0x71818d, 'matte'),
  // --- Stage 4C2 ---
  'wash-partition': maritimePaint(0x9fb3c0, 'matte'),
  'shower-curtain': maritimePaint(0xd5e0e6, 'matte'),
};
/**
 * 可交互的东西和场景要一眼分得开（负责人 11-11）：可交互的模型更细，颜色也更饱和、更亮一点。
 * saturation 是偏离灰度的倍数，brightness 是整体乘数；结果限制在 1 以内。发光面不调。数值为实现暂定。
 */
export const VOXEL_ROLES = {
  interactive: { saturation: 1.42, brightness: 1.15 },
  scenery: { saturation: 1.16, brightness: 1.06 },
} as const;
export type VoxelRole = keyof typeof VOXEL_ROLES;

function emphasize([r, g, b, a]: Rgba, role: VoxelRole): Rgba {
  const { saturation, brightness } = VOXEL_ROLES[role];
  const grey = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const k = (c: number) => Math.max(0, Math.min(1, (grey + (c - grey) * saturation) * brightness));
  return [k(r), k(g), k(b), a];
}

/** 体素模型里一种颜色名对应的顶点色和表面类别。 */
export function voxelColor(name: string, role: VoxelRole = 'scenery'): { color: Rgba; surface: VoxelSurface } {
  let paint: { color: Rgba; surface: VoxelSurface };
  if (Object.hasOwn(VOXEL_PAINT, name)) paint = VOXEL_PAINT[name];
  else if (Object.hasOwn(LIT, name)) paint = { color: LIT[name].color, surface: 'matte' };
  else if (Object.hasOwn(UNLIT, name)) paint = { color: UNLIT[name], surface: 'glow' };
  else throw new Error(`palette has no color named ${name}`);
  return paint.surface === 'glow' ? paint : { color: emphasize(paint.color, role), surface: paint.surface };
}
/** 点光的颜色：色板里的颜色把最大分量归一到 1，亮度只由灯的 intensity 决定。 */
export function lightColor(name: string): [number, number, number] {
  const [r, g, b] = voxelColor(name).color, top = Math.max(r, g, b, 1e-6);
  return [r / top, g / top, b / top];
}
/** 场景和显示层可以引用的全部材质名。 */
export const MATERIAL_NAMES: readonly string[] = [...Object.keys(LIT), ...Object.keys(UNLIT), 'water',
  ...VOXEL_SURFACE_ORDER.map(surface => `voxel-${surface}`)];
