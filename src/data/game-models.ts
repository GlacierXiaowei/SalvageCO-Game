// 游戏里用的体素模型（美术铁律 7、17、18、22）：容器、怪物、第一人称的手和工具、叉子、小船。
// 宝箱、鮟鱇、鱼叉枪、小船直接用美术定稿的样张造型（voxel-samples.ts），换配色派生出各档；其余是这里新做的。
// 尺寸、造型、配色均为实现暂定。纯 TS，不 import 引擎；assets/models.pack.ts 把它们变成网格。
import type { ContainerKind, ItemId, Quality, Tool } from './config.ts';
import { ITEM_MODELS } from './item-models.ts';
import { GOLD_CHEST, angler, boat, harpoonGun, ornateChest, type ChestLook } from './voxel-samples.ts';
import { VOXEL_UNIT, box, cbox, custom, cyl, ell, lathe, near, rbox, relief, rod, spike, torus,
  type ModelLight, type Shape, type V3, type VoxelModel } from './voxel-shapes.ts';

const fine = VOXEL_UNIT.detail, coarse = VOXEL_UNIT.standard;

// ---- 容器 ----

/**
 * 一个容器分成两个网格：箱体，和会转动的箱盖或柜门。lid 的网格原点在铰链上（VoxelModel.pivot）。
 * axis 是铰链的轴：'x' 为箱盖向后掀开，'y' 为柜门向外拉开。light 是箱缝或指示灯的同色点光（箱体坐标）。
 */
export interface ContainerModel { body: VoxelModel; lid: VoxelModel; hinge: V3; axis: 'x' | 'y'; light?: ModelLight }

/** 把一个完整的宝箱沿箱缝切成箱体和箱盖；发光的箱缝留在箱体上，掀开以后看得见。 */
function splitChest(full: VoxelModel, cut: number, depth: number): ContainerModel {
  const hinge: V3 = [0, cut, depth];
  return {
    body: { ...full, id: `${full.id}-body`, lights: undefined, clip: p => p[1] < cut },
    lid: { ...full, id: `${full.id}-lid`, lights: undefined, clip: p => p[1] >= cut, pivot: hinge },
    hinge, axis: 'x',
    // 样张里第一盏是宝石前的灯，箱缝的灯排在它后面；每个容器只留箱缝这一盏，控制灯的总数。
    light: full.lights?.[full.lights.length > 1 ? 1 : 0],
  };
}
const PLATINUM_CHEST: ChestLook = { frame: 'platinum', frameDeep: 'platinum-deep', panel: 'enamel-purple', inlay: 'amethyst', seam: 'amethyst', gem: 'amethyst', crystals: false };
const RUBY_CHEST: ChestLook = { frame: 'gold-bright', frameDeep: 'gold-deep', panel: 'enamel-red', inlay: 'glow-red', seam: 'glow-red', gem: 'glow-red', crystals: true };
const ornate = (id: string, look: ChestLook) => splitChest(ornateChest(id, look), 0.5 + fine - 0.002, 0.29);

type Heirloom = 'gold' | 'platinum' | 'ruby';

// Maritime chests share joinery and a removable tray. The lid profile, hardware
// and engraving change with the commission, while every surface stays on the 1/64 grid.
function maritimeChest(kind: Heirloom | 'bronze'): ContainerModel {
  const bronze = kind === 'bronze', gold = kind === 'gold', ruby = kind === 'ruby';
  const W = bronze ? .40 : .455, D = bronze ? .255 : .292, cut = bronze ? .375 : .438;
  const rim = bronze ? 'copper' : kind === 'platinum' ? 'platinum' : 'gold-bright';
  const shadow = bronze ? 'oxidized-steel' : kind === 'platinum' ? 'platinum-deep' : 'gold-deep';
  const panel = bronze ? 'wood-walnut' : gold ? 'paint-navy' : ruby ? 'enamel-red' : 'enamel-purple';
  const seam = bronze ? 'glow-blue' : gold ? 'glow-gold' : ruby ? 'glow-red' : 'amethyst';
  const lining = bronze ? 'teak' : gold ? 'canvas' : 'velvet';
  const body: Shape[] = [
    cbox([-W, 0, -D], [W, .075, D], .035, shadow),
    cbox([-W+.014, .06, -D+.014], [W-.014, cut, D-.014], .035, panel),
    cbox([-W, cut-.063, -D], [W, cut-.019, D], .022, rim),
    cbox([-W+.016, cut-.019, -D+.016], [W-.016, cut, D-.016], .02, shadow),
  ];
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const x = sx*(W-.048), z = sz*(D-.048);
    body.push(cbox([x-.05,.036,z-.05],[x+.05,cut,z+.05],.016,shadow),
      cbox([x-.036,.073,z-.052],[x+.036,cut-.032,z+.052],.012,rim));
  }
  // Carve through the rim, then fit a lined floor and a shallow tray on runners.
  body.push(cbox([-W+.044,.074,-D+.044],[W-.044,cut+fine,D-.044],.025,null),
    cbox([-W+.046,.076,-D+.046],[W-.046,.096,D-.046],.024,lining),
    box([.08,.228,-D+.044],[W-.037,.249,D-.044],shadow),
    box([.094,.248,-D+.046],[W-.044,.265,D-.046],lining),
    box([.077,.238,-D+.044],[.102,.285,D-.044],rim));
  for (const sz of [-1,1]) {
    const face = sz*(D-.01);
    for (const sx of [-1,1]) {
      const x = sx*W*.53;
      body.push(box([x-.105,cut-.025,face-.012],[x+.105,cut-.012,face+.012],seam));
      // Bronze wave, gold compass, platinum lozenge lattice and ruby scallop fans.
      body.push(relief([x-.13,.10,face-.013],[x+.13,cut-.078,face+.013],[0,1],(a,b)=>{
        if (bronze) return Math.abs(b - .03*Math.sin(a*35)) < .012;
        if (gold) return Math.abs(Math.hypot(a,b)-.071)<.011 || Math.abs(a)*.3+Math.abs(b)<.013;
        if (!ruby) return Math.abs((Math.abs(a)+Math.abs(b))% .085-.043)<.012;
        return Math.abs(Math.hypot(a,b+.115)% .055-.026)<.009 ||
          (Math.abs(a)<.09 && Math.abs(Math.sin(Math.atan2(b+.115,a)*7))<.15);
      }, bronze ? 'oxidized-steel' : rim));
    }
  }
  const rise = bronze ? .16 : gold ? .254 : ruby ? .21 : .228;
  const crown = (z:number) => {
    const k = Math.min(1,Math.abs(z)/D);
    return cut+.042+rise*(gold ? Math.sqrt(1-k*k) : bronze ? 1-.72*k :
      ruby ? 1-Math.pow(k,1.65) : Math.min(1,(1-k)*1.8));
  };
  const lid: Shape[] = [
    custom([-W,cut+.006,-D],[W,cut+.05+rise,D],([x,y,z])=>
      Math.abs(x)+Math.abs(z)<W+D-.035 && y<=crown(z),panel),
    custom([-W+.04,cut,-D+.04],[W-.04,cut+.05+rise,D-.04],([,y,z])=>y<crown(z)-.035,null),
    cbox([-W,cut+.006,-D],[W,cut+.045,D],.024,rim),
    cbox([-W+.04,cut,-D+.04],[W-.04,cut+.047,D-.04],.022,null),
  ];
  const straps = ruby ? [-.385,-.16,.16,.385] : bronze ? [-.325,.325] : [-.365,-.20,.20,.365];
  for (const x of straps) {
    lid.push(custom([x-.025,cut+.03,-D],[x+.025,cut+.08+rise,D],([,y,z])=>
      y>=crown(z)-.027 && y<=crown(z)+.02,rim));
    for (const z of [-.17,0,.17]) lid.push(ell([x,crown(z)+.014,z],[.022,.016,.022],shadow));
  }
  // Alternating hinge knuckles meet at one pin. The hasp belongs to the moving lid.
  for (const x of [-W*.62,W*.62]) {
    body.push(box([x-.062,cut-.095,D-.025],[x+.062,cut-.02,D+.012],shadow),
      cyl(0,[x,cut,D],.032,.074,shadow));
    lid.push(cyl(0,[x,cut,D],.037,.035,rim),
      box([x-.031,cut+.018,D-.027],[x+.031,cut+.066,D+.01],rim));
  }
  lid.push(cbox([-.057,cut-.084,-D-.052],[.057,cut+.067,-D+.005],.014,rim),
    box([-.014,cut-.058,-D-.055],[.014,cut-.018,-D-.041],shadow));
  for (const sx of [-1,1]) {
    const x = sx*(W-.005);
    body.push(box([x-.023,.208,-.073],[x+.023,.252,.073],shadow),
      torus(0,[sx*(W+.013),.19,0],.063,.013,rim,a=>Math.cos(a)<.72));
  }
  if (kind === 'platinum' || ruby) {
    const gem = ruby ? 'gem-red' : 'amethyst';
    for (const x of [-.27,0,.27]) {
      const z = -D-.015, y = .235;
      body.push(relief([x-.073,y-.086,z-.012],[x+.073,y+.086,z+.029],[0,1],
        (a,b)=>Math.abs(a)/.073+Math.abs(b)/.086<=1,rim),
        relief([x-.046,y-.059,z-.027],[x+.046,y+.059,z],[0,1],
          (a,b)=>Math.abs(a)/.046+Math.abs(b)/.059<=1,gem));
    }
    const top = crown(0);
    lid.push(lathe(top-.018,top+.031,.094,y=>.09-(y-top)*.45,rim),
      spike([0,top+.013,0],[0,top+(ruby ? .134 : .073),0],.073,.013,gem));
    if (ruby) for (const sx of [-1,1]) for (const sz of [-1,1]) {
      const x = sx*.38, z = sz*.18, y = crown(z);
      lid.push(spike([x,y-.022,z],[x+sx*.022,y+.082,z+sz*.014],.038,.008,'gem-red'),
        spike([x-sx*.031,y-.014,z],[x-sx*.053,y+.048,z],.024,.006,'gem-red'));
    }
  }
  const id = 'maritime-'+kind, hinge: V3 = [0,cut,D];
  return {body:{id:id+'-body',unit:fine,pedestal:false,role:'interactive',shapes:body},
    lid:{id:id+'-lid',unit:fine,pedestal:false,role:'interactive',shapes:lid,pivot:hinge},
    hinge,axis:'x',light:{at:[0,cut,-D-.12],color:seam,intensity:.15,range:1.15}};
}

export const CHEST_CANDIDATES = {
  gold: maritimeChest('gold'), platinum: maritimeChest('platinum'), ruby: maritimeChest('ruby'),
};
export const candidateMeshKey = (kind: Heirloom, part: 'body' | 'lid') => `mesh/container-candidate/${kind}/${part}`;

/** 小货匣：浅色木板钉的小箱子，四角包铁，正面刷一个白色的叉，两侧绳把手，盖子上两道铁箍。不发光。 */
function smallCrate(): ContainerModel {
  const W = 0.3, D = 0.2, top = 0.3, lidTop = 0.36, u = fine;
  const shapes: Shape[] = [
    box([-W, 0, -D], [W, top, D], 'wood-light'),
    custom([-W, 0, -D], [W, top, D], ([x, y, z]) =>
      near((y % 0.075 + 0.075) % 0.075, 0, u * 1.2) && y > 0.02 && (Math.abs(x) > W - u * 1.5 || Math.abs(z) > D - u * 1.5), null),
    box([-W + u, .028, -D + u], [W - u, top, D - u], 'wood-mid'),
    box([-W + 2*u, .046, -D + 2*u], [W - 2*u, top+u, D - 2*u], null),
    ...[-.18,0,.18].map(x=>box([x-.014,.035,-D+.027],[x+.014,.061,D-.027],'teak')),
    relief([-0.085, 0.07, -D - 0.004], [0.085, 0.23, -D + 0.004], [0, 1], (a, b) => Math.abs(Math.abs(a) - Math.abs(b)) < 0.012, 'paint-white'),
  ];
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) shapes.push(box(
      [Math.min(sx * (W + 0.006), sx * (W - 0.035)), 0, Math.min(sz * (D + 0.006), sz * (D - 0.035))],
      [Math.max(sx * (W + 0.006), sx * (W - 0.035)), top, Math.max(sz * (D + 0.006), sz * (D - 0.035))], 'iron'));
    for (const z of [-.067,.067]) shapes.push(
      box([sx*W-.022,.18,z-.019],[sx*W+.022,.225,z+.019],'iron'),
      rod([sx*W,.21,z],[sx*(W+.038),.177,z],.014,'canvas'));
    shapes.push(torus(0,[sx*(W+.038),.177,0],.067,.013,'canvas',a=>Math.cos(a)<=.16));
  }
  shapes.push(
    box([-W - 0.012, top, -D - 0.012], [W + 0.012, lidTop, D + 0.012], 'wood-mid'),
    custom([-W, lidTop - u * 1.5, -D], [W, lidTop + u, D], ([x]) => near((x % 0.15 + 0.15) % 0.15, 0, u * 1.2), null),
    ...[-0.19, 0.19].map(x => box([x - 0.022, top, -D - 0.018], [x + 0.022, lidTop + 0.006, D + 0.018], 'iron')),
    box([-0.03, top - 0.05, -D - 0.022], [0.03, top + 0.035, -D - 0.006], 'brass'),
  );
  for (const x of [-.19,.19]) {
    shapes.push(box([x-.023,top-.023,-D+.023],[x+.023,top,D-.023],'teak'),
      cyl(0,[x,top,D],.024,.051,'iron'));
    for (const z of [-.15,.15]) shapes.push(ell([x,lidTop+.008,z],[.014,.012,.014],'brass'));
  }
  return splitChest({ id: 'crate', unit: u, pedestal: false, role: 'interactive', shapes }, top, D);
}

/** 柜子：一人高的钢制储物柜，门上三道通风口、一块号牌、一只铜把手；里面两层隔板。 */
function locker(): ContainerModel {
  const W = 0.4, D = 0.28, H = 1.9, u = coarse, front = -D + u;
  const body: Shape[] = [
    box([-W, 0, front], [W, H, D], 'steel'),
    box([-W + u, u, front - u], [W - u, H - u, D - u], 'iron'),
    box([-W + 2 * u, 2 * u, front - 2 * u], [W - 2 * u, H - 2 * u, D - 2 * u], null),
    ...[0.7, 1.3].map(y => box([-W + 2 * u, y, front + u], [W - 2 * u, y + u, D - 2 * u], 'steel')),
    box([-W - u / 2, H, front], [W + u / 2, H + u, D + u / 2], 'paint-grey'),
  ];
  const lid: Shape[] = [
    cbox([-W, u, -D], [W, H - u, front - 0.001], .022,'paint-navy'),
    ...[1.6, 1.68, 1.76].map(y => box([-0.24, y, -D - u], [0.24, y + u, front], null)),
    box([-0.12, 1.36, -D - u / 2], [0.12, 1.48, -D + u / 4], 'paper'),
    box([0.27, 0.92, -D - 2 * u], [0.31, 1.1, -D + u / 4], 'brass'),
    ...[0.3, 1.0, 1.7].map(y => box([-W, y - 0.05, -D - u / 2], [-W + 2 * u, y + 0.05, -D + u / 4], 'iron')),
  ];
  body.push(cbox([-W,0,-D],[W,.125,D],.03,'iron'),
    rod([-.32,1.72,.05],[.32,1.72,.05],.026,'steel-bright'));
  for (const y of [.7,1.3]) body.push(box([-.34,y-.047,front+.031],[.34,y,front+.086],'worn-steel'));
  for (const y of [1.6,1.68,1.76]) lid.push(
    rod([-.24,y+.041,-D-.016],[.24,y+.041,-D-.016],.024,'worn-steel'));
  lid.push(box([-.085,1.392,-D-.027],[.08,1.424,-D-.012],'paint-navy'),
    ...[.91,1.10].map(y=>box([.253,y,-D-.071],[.317,y+.034,-D],'brass')),
    box([-.30,.31,front],[.30,.47,front+.093],'paint-navy'),
    box([-.257,.35,front+.031],[.257,.5,front+.068],null));
  const hinge: V3 = [-W, 0, -D + u / 2];
  return {
    body: { id: 'locker-body', unit: u, pedestal: false, role: 'interactive', shapes: body },
    lid: { id: 'locker-lid', unit: u, pedestal: false, role: 'interactive', shapes: lid, pivot: hinge },
    hinge, axis: 'y',
  };
}

/** 保险箱：厚铁壳，门上一圈铆钉、黄铜密码盘、三辐手轮，右上角一盏红色指示灯。 */
function safe(): ContainerModel {
  const W = 0.4, D = 0.33, H = 0.95, u = coarse, front = -D + 2 * u;
  const body: Shape[] = [
    box([-W, 0.05, front], [W, H, D], 'iron'),
    box([-W + 2 * u, 0.05 + 2 * u, front - u], [W - 2 * u, H - 2 * u, D - 2 * u], 'velvet'),
    box([-W + 3 * u, 0.05 + 3 * u, front - 2 * u], [W - 3 * u, H - 3 * u, D - 3 * u], null),
    box([-W + 3 * u, 0.5, front + u], [W - 3 * u, 0.5 + u, D - 3 * u], 'steel-bright'),
    ...[-1, 1].flatMap(sx => [-1, 1].map(sz => box([Math.min(sx * W, sx * (W - 0.12)), 0, Math.min(sz * D, sz * (D - 0.12))],
      [Math.max(sx * W, sx * (W - 0.12)), 0.05, Math.max(sz * D, sz * (D - 0.12))], 'steel-bright'))),
    ...[0.05, H - 0.05].map(y => box([-W - u / 2, y, front], [W + u / 2, y + 0.05, D + u / 2], 'steel-bright')),
  ];
  const dz = -D - 0.5 * u, lamp: V3 = [.39,.872,-D-.018];
  const lid: Shape[] = [
    box([-W + u, 0.05 + u, -D], [W - u, H - u, front - 0.001], 'paint-grey'),
    box([-W + 3 * u, 0.05 + 3 * u, -D - u / 2], [W - 3 * u, H - 3 * u, -D + u / 4], 'iron'),
    cyl(2, [0, 0.62, dz], 0.1, u, 'brass'),
    cyl(2, [0, 0.62, dz - u], 0.04, u / 2, 'iron'),
    ...[0, 1, 2].map(i => rod([0, 0.33, dz - u], [Math.cos(i * 2.094 + 0.5) * 0.09, 0.33 + Math.sin(i * 2.094 + 0.5) * 0.09, dz - u], 0.012, 'steel-bright')),
    cyl(2,[0,.33,dz-.016],.04,.065,'iron'),
    torus(2,[0,.33,dz-u],.096,.021,'steel-bright'),
    box([-.24,.19,front],[.24,.26,front+.10],'steel-bright'),
    box([-.24,.25,front+.072],[.24,.345,front+.10],'paint-grey'),
  ];
  // 门框上一圈铆钉。
  for (let i = 0; i < 7; i++) {
    const y = 0.14 + i * 0.115;
    for (const x of [-W + 2 * u, W - 2 * u]) lid.push(box([x - u / 2, y - u / 2, -D - u], [x + u / 2, y + u / 2, -D + u / 4], 'steel-bright'));
  }
  body.push(box([.368,.812,-D-.023],[.417,.925,front+.025],'iron'),
    ell(lamp,[.025,.025,.032],'glow-red'),
    box([-.287,.505,front+.048],[.287,.55,D-.088],'velvet'));
  for (const y of [.22,.73]) lid.push(cyl(1,[-W+u,y,-D+u],.055,.084,'worn-steel'));
  for (let i=0;i<8;i++) {
    const a=i*Math.PI/4, x=Math.cos(a)*.09, y=.62+Math.sin(a)*.09;
    lid.push(box([x-.016,y-.016,dz-.045],[x+.016,y+.016,dz-.02],'iron'));
  }
  const hinge: V3 = [-W + u, 0, -D + u];
  return {
    body: { id: 'safe-body', unit: u, pedestal: false, role: 'interactive', shapes: body },
    lid: { id: 'safe-lid', unit: u, pedestal: false, role: 'interactive', shapes: lid, pivot: hinge },
    hinge, axis: 'y',
    light: { at: [lamp[0], lamp[1], lamp[2] - 0.25], color: 'glow-red', intensity: 0.15, range: 1.2 },
  };
}

/** 七种容器的模型。斑驳宝箱的箱缝透蓝光，金质透金光，华丽是白金框配紫水晶，红宝石宝箱透红光并长出红色晶簇。 */
export const CONTAINER_MODELS: Record<ContainerKind, ContainerModel> = {
  small: smallCrate(), locker: locker(),
  bronze: maritimeChest('bronze'),
  gold: ornate('chest-gold', GOLD_CHEST), platinum: ornate('chest-platinum', PLATINUM_CHEST),
  safe: safe(), ruby: ornate('chest-ruby', RUBY_CHEST),
};

// ---- 怪物 ----

/** 诱饵灯的颜色：和宝箱缝里透出的品质色一样（GDD §12.4）。 */
export const LURE_COLORS: Record<string, string> = { gold: 'glow-gold', purple: 'amethyst', red: 'glow-red' };
/** 鮟鱇的网格原点放在身体中心，和规则层的怪物位置重合。 */
const ANGLER_CENTER: V3 = [0, 0.5, 0.15];
export const anglerModel = (lure: Quality): VoxelModel =>
  ({ ...angler(LURE_COLORS[lure], `angler-${lure}`), pivot: ANGLER_CENTER });
/** 死掉的鮟鱇：诱饵灯灭了，灯泡变成和鳍一样的暗色（不照亮周围的东西不许画得亮，铁律 22）。 */
export const deadAnglerModel = (): VoxelModel => ({ ...angler('angler-fin', 'angler-dead'), pivot: ANGLER_CENTER, lights: undefined });
/** 诱饵灯的点光相对身体中心的位置。 */
export const ANGLER_LIGHT: ModelLight = (() => {
  const l = angler().lights![0];
  return { ...l, at: [l.at[0] - ANGLER_CENTER[0], l.at[1] - ANGLER_CENTER[1], l.at[2] - ANGLER_CENTER[2]] };
})();

// ---- 第一人称的手和工具 ----

/**
 * 右手：挂在相机下，根节点在手肘附近（挥击绕它转）。坐标是相机空间：+X 右，+Y 上，-Z 前。
 * grip 是握着的工具的根节点（拳心），相对手的根节点。
 */
export const HAND_VIEW = { pivot: [0.3, -0.42, -0.28] as V3, yaw: 0.2, pitch: 0.16, grip: [0, 0.07, -0.43] as V3 } as const;

/** 潜水服的前臂：橙色袖子、黄色警示环、钢袖口、黑手套握成拳，手背上一块黄铜表盘。 */
export function handModel(): VoxelModel {
  return { id: 'hand', unit: fine, pedestal: true, role: 'interactive', shapes: [
    rbox([-0.045, 0.015, -0.37], [0.045, 0.105, -0.02], 0.02, 'suit'),
    cyl(2, [0, 0.06, -0.15], 0.052, 0.012, 'hazard'),
    cyl(2, [0, 0.06, -0.365], 0.058, 0.016, 'steel-bright'),
    rbox([-0.054, 0.01, -0.495], [0.054, 0.128, -0.38], 0.025, 'glove'),
    rod([-0.052, 0.1, -0.47], [-0.03, 0.128, -0.41], 0.016, 'glove'),
    cyl(1, [0, 0.108, -0.26], 0.03, 0.006, 'brass'),
    cyl(1, [0, 0.114, -0.26], 0.02, 0.004, 'paper'),
  ] };
}

/** 手里的工具：tilt 是绕 X 轴的倾角（负值为顶端前倾），scale 是整体缩放。网格原点在握持处。 */
export interface ToolModel { model: VoxelModel; tilt: number; scale: number }

/** 撬棍：红漆六角钢棍，上端弯成羊角，下端磨成扁口；握把缠一段黑胶带。 */
function crowbar(): VoxelModel {
  return { id: 'crowbar', unit: fine, pedestal: true, role: 'interactive', shapes: [
    rod([0, -0.13, 0], [0, 0.42, 0], 0.012, 'red'),
    rod([0, 0.42, 0], [0, 0.485, -0.035], 0.012, 'red'),
    rod([0, 0.485, -0.035], [0, 0.49, -0.085], 0.011, 'red'),
    ...[-1, 1].map(s => rod([s * 0.008, 0.49, -0.085], [s * 0.014, 0.468, -0.12], 0.006, 'steel-bright')),
    spike([0, -0.13, 0], [0, -0.185, 0.02], 0.012, 0.004, 'steel-bright'),
    cyl(1, [0, 0.01, 0], 0.016, 0.075, 'glove'),
  ] };
}
/** 便携修复器：黄色的手持机，朝玩家的一面是屏幕，前端一个钢喷嘴，下面黑色握把。 */
function repairKit(): VoxelModel {
  return { id: 'repair-kit', unit: fine, pedestal: true, role: 'interactive', shapes: [
    rbox([-0.08, 0.02, -0.11], [0.08, 0.14, 0.02], 0.016, 'hazard'),
    box([-0.082, 0.07, -0.085], [0.082, 0.09, -0.065], 'glove'),
    box([-0.05, 0.05, 0.012], [0.05, 0.115, 0.028], 'screen'),
    cyl(2, [0, 0.08, -0.135], 0.018, 0.03, 'steel-bright'),
    cyl(2, [0, 0.08, -0.17], 0.01, 0.012, 'brass'),
    rbox([-0.02, -0.07, -0.06], [0.02, 0.03, -0.015], 0.008, 'glove'),
  ], lights: [{ at: [0, 0.09, 0.14], color: 'screen', intensity: 0.05, range: 0.6 }] };
}
/** 鱼叉枪用样张的造型：握把在模型的 (0, -0.03, 0.06)。枪里有叉子时才看得见叉子。 */
const harpoon = (loaded: boolean): VoxelModel =>
  ({ ...harpoonGun(loaded, loaded ? 'harpoon-loaded' : 'harpoon-empty'), pivot: [0, -0.03, 0.06] });

export function toolModel(tool: Tool, loaded: boolean): ToolModel {
  if (tool === 'crowbar') return { model: crowbar(), tilt: -0.5, scale: 1 };
  if (tool === 'harpoon') return { model: harpoon(loaded), tilt: 0, scale: 0.62 };
  return { model: repairKit(), tilt: 0, scale: 1 };
}
/** 网格的名字：鱼叉枪分上膛和空膛两个，其余每种工具一个。 */
export const toolMeshId = (tool: Tool, loaded: boolean): string => toolModel(tool, loaded).model.id;

/** 射出去的叉子：细钢杆、带倒刺的尖头，尾部一段发光标记（带一盏很弱的同色点光），黑暗里找得到（GDD §12.2）。 */
export function spearModel(): VoxelModel {
  return { id: 'spear', unit: fine, pedestal: true, role: 'interactive', shapes: [
    cyl(2, [0, 0, 0], 0.007, 0.45, 'steel-bright'),
    spike([0, 0, -0.45], [0, 0, -0.56], 0.015, 0.001, 'steel-bright'),
    ...[-1, 1].map(s => rod([0, 0, -0.47], [s * 0.024, 0, -0.43], 0.005, 'steel-bright')),
    rod([0, 0, -0.47], [0, 0.024, -0.43], 0.005, 'steel-bright'),
    cyl(2, [0, 0, 0.4], 0.011, 0.05, 'marker'),
  ], lights: [{ at: [0, 0.06, 0.4], color: 'marker', intensity: 0.08, range: 0.8 }] };
}

// ---- 小船 ----

/**
 * 水面上的潜水小船（样张的工作艇）。船头朝 -Z；吃水 0.35 米；右舷的登船梯对着 TUNING.ladder。
 * origin 是模型原点在世界里的位置，collider 是船身的碰撞盒（中心与尺寸）。
 */
export const DIVE_BOAT = {
  model: boat(),
  origin: [-0.885, -0.35, 1.2] as V3,
  collider: { pos: [-0.885, 0.05, 1.2] as V3, size: [1.7, 0.8, 4.4] as V3 },
  /** 航行灯：船尾灯杆顶上那盏，真的照亮船和水面附近。 */
  light: { at: [0, 1.95, 1.85] as V3, color: 'lamp', intensity: 2.5, range: 6 } as ModelLight,
} as const;

// ---- 网格清单 ----

export const containerMeshKey = (kind: ContainerKind, part: 'body' | 'lid'): string => `mesh/container/${kind}/${part}`;
export const itemMeshKey = (id: ItemId): string => `mesh/item/${ITEM_MODELS[id].id}`;
export const anglerMeshKey = (lure: Quality | 'dead'): string => `mesh/angler/${lure}`;
export const toolMeshKey = (tool: Tool, loaded: boolean): string => `mesh/tool/${toolMeshId(tool, loaded)}`;
export const HAND_MESH = 'mesh/hand', SPEAR_MESH = 'mesh/spear', BOAT_MESH = 'mesh/boat';

/** 游戏里全部小模型的网格：键是 Pack 里的名字（assets/models.pack.ts），显示插件按同一个键取。 */
export const GAME_MESHES: Record<string, VoxelModel> = (() => {
  const out: Record<string, VoxelModel> = {};
  for (const [kind, c] of Object.entries(CONTAINER_MODELS) as [ContainerKind, ContainerModel][]) {
    out[containerMeshKey(kind, 'body')] = c.body; out[containerMeshKey(kind, 'lid')] = c.lid;
  }
  for (const kind of ['gold','platinum','ruby'] as const) {
    for (const part of ['body','lid'] as const) out[candidateMeshKey(kind,part)] = CHEST_CANDIDATES[kind][part];
  }
  for (const id of Object.keys(ITEM_MODELS) as ItemId[]) out[itemMeshKey(id)] = ITEM_MODELS[id];
  for (const lure of Object.keys(LURE_COLORS) as Quality[]) out[anglerMeshKey(lure)] = anglerModel(lure);
  out[anglerMeshKey('dead')] = deadAnglerModel();
  for (const tool of ['crowbar', 'harpoon', 'repair'] as const) for (const loaded of [true, false])
    out[toolMeshKey(tool, loaded)] = toolModel(tool, loaded).model;
  out[HAND_MESH] = handModel(); out[SPEAR_MESH] = spearModel(); out[BOAT_MESH] = DIVE_BOAT.model;
  return out;
})();
