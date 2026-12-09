// 游戏里用的体素模型（美术铁律 7、17、18、22）：容器、怪物、第一人称的手和工具、叉子、小船。
// 宝箱、鮟鱇、鱼叉枪、小船直接用美术定稿的样张造型（voxel-samples.ts），换配色派生出各档；其余是这里新做的。
// 尺寸、造型、配色均为实现暂定。纯 TS，不 import 引擎；assets/models.pack.ts 把它们变成网格。
import type { ContainerKind, ItemId, Quality, Tool } from './config.ts';
import { CONTAINER_SIZE } from './ship.ts';
import { ITEM_MODELS } from './item-models.ts';
import { MONSTER_MODELS, type MonsterModelId } from './monster-models.ts';
import { GOLD_CHEST, angler, boat, harpoonGun, ornateChest, diverGauntlet, salvageCrowbar,
  lanceBody, lanceTip, LANCE_TIP_AT, salvageDart, twinBody, twinPump, PUMP_AT, cutterBody,
  cutterBlade, BLADE_AT, pulseMine, injectorBody, injectorNeedle, injectorSerum, NEEDLE_AT,
  SERUM_AT, panoramaOptics } from './voxel-samples.ts';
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
// The tray and lining are fitted after the outer shell, including on the old gold casting.
function innerTray(W:number, D:number, cut:number, lining:string, rail:string, rim:string): Shape[] {
  return [
    cbox([-W+.044,.074,-D+.044],[W-.044,cut+.02,D-.044],.025,null),
    cbox([-W+.046,.076,-D+.046],[W-.046,.096,D-.046],.024,lining),
    box([.08,.228,-D+.044],[W-.037,.249,D-.044],rail),
    box([.094,.248,-D+.046],[W-.044,.265,D-.046],lining),
    box([.077,.238,-D+.044],[.102,.285,D-.044],rim),
  ];
}

function fittedGold():ContainerModel {
  const full=ornateChest('chest-gold',GOLD_CHEST);
  const cut=.5+fine-.002;
  full.shapes.push(...innerTray(.45,.29,cut,'canvas','gold-deep','brass'),
    cbox([-.385,cut,-.227],[.385,.662,.227],.029,null),
    cbox([-.37,.659,-.216],[.37,.676,.216],.018,'canvas'));
  for(const x of [-.28,.28]) for(const z of [-.16,.16])
    full.shapes.push(ell([x,.719,z],[.032,.018,.032],'glow-gold'));
  const model=splitChest(full,cut,.29);
  model.light={at:[0,.41,0],color:'glow-gold',intensity:.58,range:2.05};
  model.lid.lights=[-.28,.28].map(x=>({at:[x,.748,x>0 ? .16 : -.16],color:'glow-gold',intensity:.10,range:.85}));
  return model;
}

// Maritime chests share joinery and a removable tray. The lid profile, hardware
// and engraving change with the commission, while every surface stays on the 1/64 grid.
function maritimeChest(kind: 'bronze' | 'platinum' | 'ruby'): ContainerModel {
  const bronze = kind === 'bronze', ruby = kind === 'ruby';
  const [rubyWidth,,rubyDepth] = CONTAINER_SIZE.ruby;
  const W = ruby ? rubyWidth/2-.015 : bronze ? .40 : .455;
  const D = ruby ? rubyDepth/2-.015 : bronze ? .255 : .292;
  const cut = ruby ? .516 : bronze ? .375 : .438;
  const rim = bronze ? 'copper' : kind === 'platinum' ? 'platinum' : 'gold-bright';
  const shadow = bronze ? 'copper-dark' : kind === 'platinum' ? 'platinum-deep' : 'gold-deep';
  const panel = bronze ? 'copper-plate' : ruby ? 'enamel-red' : 'enamel-purple';
  const seam = bronze ? 'glow-blue' : ruby ? 'glow-red' : 'amethyst';
  const lining = bronze ? 'copper-dark' : 'velvet';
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
  body.push(...innerTray(W,D,cut,lining,shadow,rim));
  for (const sz of [-1,1]) {
    const face = sz*(D-.01);
    for (const sx of [-1,1]) {
      const x = sx*W*.53;
      body.push(box([x-.105,cut-.025,face-.012],[x+.105,cut-.012,face+.012],seam));
      // Bronze wave, gold compass, platinum lozenge lattice and ruby scallop fans.
      body.push(relief([x-.13,.10,face-.013],[x+.13,cut-.078,face+.013],[0,1],(a,b)=>{
        if (bronze) return Math.abs(b - .03*Math.sin(a*35)) < .012;
        if (!ruby) return Math.abs((Math.abs(a)+Math.abs(b))% .085-.043)<.012;
        return Math.abs(Math.hypot(a,b+.115)% .055-.026)<.009 ||
          (Math.abs(a)<.09 && Math.abs(Math.sin(Math.atan2(b+.115,a)*7))<.15);
      }, bronze ? 'copper-patina' : rim));
    }
  }
  const rise = bronze ? .16 : ruby ? .25 : .228;
  const crown = (z:number) => {
    const k = Math.min(1,Math.abs(z)/D);
    return cut+.042+rise*(bronze ? 1-.72*k :
      ruby ? 1-Math.pow(k,1.65) : Math.min(1,(1-k)*1.8));
  };
  const lid: Shape[] = [
    custom([-W,cut+.006,-D],[W,cut+.05+rise,D],([x,y,z])=>
      Math.abs(x)+Math.abs(z)<W+D-.035 && y<=crown(z),panel),
    custom([-W+.04,cut,-D+.04],[W-.04,cut+.05+rise,D-.04],([,y,z])=>y<crown(z)-.035,null),
    cbox([-W,cut+.006,-D],[W,cut+.045,D],.024,rim),
    cbox([-W+.04,cut,-D+.04],[W-.04,cut+.047,D-.04],.022,null),
  ];
  if(bronze) for(const sign of [-1,1]) {
    const face=sign*D;
    for(const x of [-.315,-.105,.105,.315]) {
      body.push(box([x-.012,.083,face-.014],[x+.012,cut-.067,face+.014],'copper-dark'));
      for(const y of [.12,.26]) body.push(ell([x,y,face],[.019,.019,.018],'copper'));
    }
    for(const x of [-.30,.30]) {
      body.push(ell([x,.23,face],[.041,.041,.026],'copper-dark'),
        ell([x,.23,face+sign*.017],[.023,.023,.018],'glow-blue'));
    }
  }
  const straps = ruby ? [-W+.058,W-.058] : bronze ? [-.325,.325] : [-.365,-.20,.20,.365];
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
      spike([0,top+.013,0],[0,top+.073,0],.073,.013,gem));
    if (ruby) {
      // A small crown of rubies leaves the arched enamel and the pierced setting visible.
      for(const side of [-1,1]){
        lid.push(spike([side*.048,top+.012,0],[side*.088,top+.109,0],.046,.010,'ruby-facet'),
          rod([side*.087,top+.01,.031],[side*.068,top+.052,.038],.013,'gold-bright'));
      }
      lid.push(spike([0,top+.022,0],[0,top+.137,0],.060,.011,'gem-red'),
        spike([0,top+.101,0],[0,top+.137,0],.023,.009,'ruby-heart'));
      // Cast shell fans on both end panels and paired scrolls around the gems on the long sides.
      for(const side of [-1,1]){
        const sideFace=side*(W+.006), front=side*(D+.012);
        body.push(ell([sideFace,.32,0],[.027,.114,.157],'gold-deep'));
        for(let ray=-3;ray<=3;ray++){
          const angle=ray*.29;
          body.push(rod([sideFace,.239,0],[side*(W+.039),.252+.153*Math.cos(angle),.183*Math.sin(angle)],.015,'gold-bright'));
        }
        body.push(ell([side*(W+.042),.255,0],[.029,.048,.038],'gem-red'));
        for(const flank of [-1,1]){
          const points:V3[]=[[flank*.075,.318,front],[flank*.17,.404,front+side*.012],
            [flank*.31,.401,front+side*.019],[flank*.407,.31,front+side*.022],
            [flank*.425,.227,front+side*.022],[flank*.377,.201,front+side*.018],
            [flank*.353,.246,front+side*.011]];
          for(let k=1;k<points.length;k++)body.push(rod(points[k-1],points[k],.017,'gold-bright'));
          body.push(spike([flank*.174,.389,front],[flank*.227,.448,front+side*.012],.03,.008,'brass'));
        }
      }
      for(const sign of [-1,1]) for(const x of [-.27,0,.27])
        body.push(ell([x,.235,sign*(D+.032)],[.047,.061,.024],'gem-red'),
          ell([x-.012,.248,sign*(D+.05)],[.019,.033,.012],'ruby-heart'));
    }
    if (ruby) for (const sx of [-1,1]) for (const sz of [-1,1]) {
      const x = sx*(W-.12), z = sz*(D-.11), y = crown(z);
      lid.push(spike([x,y-.022,z],[x+sx*.022,y+.082,z+sz*.014],.038,.008,'gem-red'),
        spike([x-sx*.031,y-.014,z],[x-sx*.053,y+.048,z],.024,.006,'gem-red'));
    }
  }
  const jewels:ModelLight[] = [-1,1].map(sign=>({
    at:[sign*W*.67,crown(.12)+.047,sign*.12],color:seam,intensity:.095,range:.82
  }));
  for(const sign of [-1,1]) {
    const x=sign*W*.67,z=sign*.12,y=crown(z);
    lid.push(ell([x,y,z],[.045,.028,.04],rim),
      ell([x,y+.023,z],[.03,.024,.028],ruby ? 'ruby-heart' : seam));
  }
  const id = 'maritime-'+kind, hinge: V3 = [0,cut,D];
  return {body:{id:id+'-body',unit:fine,pedestal:false,role:'interactive',shapes:body},
    lid:{id:id+'-lid',unit:fine,pedestal:false,role:'interactive',shapes:lid,pivot:hinge,lights:jewels},
    hinge,axis:'x',light:{at:[0,cut,0],color:kind==='platinum'?'silver-aura':seam,intensity:ruby ? .77 : .50,range:ruby?2.45:1.95}};
}

/** 小货匣：浅色木板钉的小箱子，四角包铁，正面刷一个白色的叉，两侧绳把手，盖子上两道铁箍。 */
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
  const model=splitChest({ id: 'crate', unit: u, pedestal: false, role: 'interactive', shapes }, top, D);
  model.light={at:[0,.20,0],color:'interact-white',intensity:.37,range:1.65};
  return model;
}

/** 柜子：一人高的钢制储物柜，门上三道通风口、一块号牌、一只铜把手；里面两层隔板。 */
function locker(): ContainerModel {
  // Integer voxel centers. Door ends at z=-10u, frame starts at -8u.
  const u=coarse;
  const plate=(x0:number,y0:number,z0:number,x1:number,y1:number,z1:number,paint:string|null)=>
    box([x0*u,y0*u,z0*u],[x1*u,y1*u,z1*u],paint);
  const body:Shape[]=[
    plate(-12,0,-8,12,3,8,'iron'), plate(-12,60,-8,12,61,8,'worn-steel'),
    plate(-12,4,-8,-12,59,8,'paint-navy'),plate(12,4,-8,12,59,8,'paint-navy'),
    plate(-11,4,8,11,59,8,'paint-navy'),
    rod([-.36,1.68,.06],[.36,1.68,.06],.026,'steel-bright'),
  ];
  for(const level of [22,42]) body.push(plate(-11,level,-6,11,level,7,'worn-steel'),
    plate(-11,level-1,-6,11,level,-6,'steel-bright'));
  const hinge:V3=[-13*u,0,-10*u];
  const lid:Shape[]=[
    plate(-12,4,-10,12,59,-10,'paint-navy'),
    plate(-3,44,-11,3,47,-10,'brass'),plate(-2,43,-11,2,43,-10,'interact-white'),plate(-2,45,-11,2,46,-11,'enamel-cream'),
    plate(8,28,-12,9,29,-10,'brass'),plate(8,34,-12,9,35,-10,'brass'),
    plate(8,29,-13,9,34,-12,'brass'),
    plate(-9,12,-9,8,13,-8,'steel'),plate(-9,13,-8,8,16,-8,'worn-steel'),
  ];
  for(const level of [49,52,55]) lid.push(plate(-7,level,-10,7,level,-10,null),
    plate(-7,level+1,-11,7,level+1,-10,'worn-steel'));
  for(const level of [9,30,52]){
    for(const end of [level-2,level+2]) {
      body.push(plate(-13,end,-10,-13,end,-8,'steel'),
        plate(-12,end,-8,-12,end,-8,'steel'));
    }
    lid.push(plate(-13,level-1,-10,-11,level+1,-10,'iron'));
  }
  return {body:{id:'locker-body',unit:u,pedestal:false,role:'interactive',shapes:body},
    lid:{id:'locker-lid',unit:u,pedestal:false,role:'interactive',shapes:lid,pivot:hinge,
      lights:[{at:[.11,1.33,-.52],color:'interact-white',intensity:.26,range:1.22}]},
    axis:'y',hinge,light:{at:[0,.90,0],color:'interact-white',intensity:.65,range:2.15}};
}

function safe():ContainerModel {
  const u=fine, hinge:V3=[-27*u,0,-24*u];
  const body:Shape[]=[
    cbox([-.40,0,-.32],[.40,.95,.33],.035,'worn-steel'),
    cbox([-.368,.044,-.335],[.368,.91,.3],.025,'iron'),
    cbox([-.33,.087,-.35],[.33,.869,.265],.015,'velvet'),
    box([-.31,.107,-.36],[.31,.847,.245],null),
    // Recess the jamb by the full thickness of the slab and retracted locking bolts.
    box([-.38,.047,-.36],[.354,.928,-.226],null),
    box([-.31,.47,-.19],[.31,.50,.25],'steel-bright'),
    box([-.30,.50,-.18],[.30,.517,.245],'velvet'),
    box([.33,.81,-.342],[.398,.90,-.30],'iron'),
    ell([.365,.859,-.346],[.022,.022,.018],'glow-red'),
  ];
  const lid:Shape[]=[
    cbox([-.358,.069,-.335],[.323,.908,-.258],.028,'steel-bright'),
    rbox([-.34,.087,-.353],[.303,.886,-.326],.018,'paint-navy'),
    cbox([-.277,.163,-.367],[.246,.805,-.345],.043,'iron'),
    cyl(2,[0,.654,-.376],.107,.017,'brass'),cyl(2,[0,.654,-.395],.082,.016,'iron'),
    cyl(2,[0,.654,-.411],.047,.019,'worn-steel'),
    cyl(2,[0,.35,-.375],.092,.026,'iron'),
    cyl(2,[0,.35,-.413],.048,.04,'brass'),
    torus(2,[0,.35,-.45],.133,.022,'steel-bright'),
    cyl(2,[0,.35,-.452],.04,.029,'worn-steel'),
    rbox([-.255,.18,-.27],[.254,.76,-.215],.023,'paint-grey'),
    box([-.24,.20,-.228],[.23,.234,-.15],'steel-bright'),
    box([-.24,.231,-.168],[.23,.283,-.15],'worn-steel'),
  ];
  for(let i=0;i<24;i++){
    const a=i*Math.PI/12, r=i%3===0 ? .078 : .085;
    lid.push(rod([Math.sin(a)*r,.654+Math.cos(a)*r,-.405],
      [Math.sin(a)*.096,.654+Math.cos(a)*.096,-.405],.008,'enamel-cream'));
  }
  for(let i=0;i<3;i++){
    const a=i*2*Math.PI/3+Math.PI/2;
    lid.push(rod([0,.35,-.45],[Math.cos(a)*.133,.35+Math.sin(a)*.133,-.45],.021,'steel-bright'));
  }
  for(const y of [.19,.48,.76]){
    for(const x of [-.307,.27]) lid.push(cyl(2,[x,y,-.357],.022,.014,'brass'));
    lid.push(cyl(0,[.295,y,-.266],.030,.033,'steel-bright'));
    body.push(box([hinge[0]-.018,y-.090,hinge[2]-.015],[-.382,y-.055,-.295],'worn-steel'));
    lid.push(cyl(1,[hinge[0],y,hinge[2]],.031,.034,'steel-bright'),
      box([hinge[0],y-.02,hinge[2]-.008],[-.329,y+.02,-.333],'steel-bright'));
  }
  // Port side: the maker's compass casting. Starboard: a strapped repair over a fractured plate.
  body.push(cyl(0,[-.405,.585,.018],.139,.016,'iron'),
    torus(0,[-.42,.585,.018],.115,.014,'brass'));
  for(let i=0;i<8;i++){
    const angle=i*Math.PI/4, reach=i%2===0 ? .102 : .068;
    body.push(spike([-.426,.585,.018],[-.433,.585+reach*Math.cos(angle),.018+reach*Math.sin(angle)],.027,.006,'brass'));
  }
  body.push(ell([-.438,.585,.018],[.014,.029,.029],'copper'),
    cbox([.394,.24,-.14],[.419,.59,.18],.012,'oxidized-steel'),
    relief([.415,.25,-.127],[.432,.58,.17],[2,1],(z,y)=>Math.abs(z-.041*Math.sin(y*33))<.012,'iron'));
  for(const y of [.303,.482]){
    body.push(box([.419,y,-.092],[.444,y+.036,.131],'worn-steel'));
    for(const z of [-.065,.103])body.push(cyl(0,[.446,y+.018,z],.018,.012,'copper'));
  }
  // Riveted stern plate: a small ship under sail, in cast brass.
  body.push(cbox([-.174,.49,.324],[.174,.69,.35],.012,'iron'),
    relief([-.14,.51,.344],[.14,.67,.37],[0,1],(x,y)=>
      (y<-.025 && y>-.057 && Math.abs(x)<.13+(y+.026)*.88) ||
      (Math.abs(x)<.009 && y<.073) || (y>.002 && y<.064-Math.abs(x)*.87),'brass'));
  return {body:{id:'safe-body',unit:u,pedestal:false,role:'interactive',shapes:body},
    lid:{id:'safe-lid',unit:u,pedestal:false,role:'interactive',shapes:lid,pivot:hinge},
    axis:'y',hinge,light:{at:[0,.48,0],color:'glow-red',intensity:.34,range:1.7}};
}

/** 七种容器的模型。斑驳宝箱的箱缝透蓝光，金质透金光，华丽是白金框配紫水晶，红宝石宝箱透红光并长出红色晶簇。 */
export const CONTAINER_MODELS: Record<ContainerKind, ContainerModel> = {
  small: smallCrate(), locker: locker(),
  bronze: maritimeChest('bronze'),
  gold: fittedGold(), platinum: maritimeChest('platinum'),
  safe: safe(), ruby: maritimeChest('ruby'),
};

export type ContainerPart = 'body' | 'lid';
export interface ContainerSolid { min:V3; max:V3 }

// Bounds in closed model space. Meshes, lights and colliders all subtract the same hinge
// when attached to the moving part. Empty openings are deliberately left accessible.
export function containerSolids(kind:ContainerKind, part:ContainerPart):ContainerSolid[] {
  const model=CONTAINER_MODELS[kind];
  const [width,height,depth]=CONTAINER_SIZE[kind], w=width/2, d=depth/2;
  const box=(x:number,y:number,z:number,X:number,Y:number,Z:number)=>({min:[x,y,z] as V3,max:[X,Y,Z] as V3});
  if(model.axis==='y'){
    const locker=kind==='locker';
    const front=locker ? -.2656 : -.32, inner=locker ? .358 : .310;
    const floor=locker ? .1094 : .10, ceiling=locker ? 1.859 : .85;
    if(part==='lid') return locker ? [box(-.398,.1094,-.328,.391,1.859,-.2969)] :
      [box(-.36,.068,-.357,.33,.91,-.257),box(-.148,.195,-.475,.148,.51,-.352)];
    if(!locker){
      // Recessed jamb: the full-thickness walls begin behind the closed door.
      return [box(-w,0,front,w,.044,d),box(-w,.931,front,w,height,d),
        box(-w,.044,front,-.382,.931,d),box(.358,.044,front,w,.931,d),
        box(-.382,.044,-.22,.358,floor,d),box(-.382,ceiling,-.22,.358,.931,d),
        box(-.382,floor,-.22,-inner,ceiling,d),box(inner,floor,-.22,.358,ceiling,d),
        box(-inner,floor,.249,inner,ceiling,d),box(-inner,.47,-.19,inner,.517,.249)];
    }
    const shell=[box(-w,0,front,w,floor,d),box(-w,ceiling,front,w,height,d),
      box(-w,floor,front,-inner,ceiling,d),box(inner,floor,front,w,ceiling,d),
      box(-inner,floor,d-.043,inner,ceiling,d)];
    for(const y of [.6875,1.3125])
      shell.push(box(-inner,y-.018,-.20,inner,y+.021,d-.033));
    return shell;
  }
  const cut=model.hinge[1], wall=kind==='small' ? .032 : .044;
  if(part==='body') return [box(-w,0,-d,w,.07,d),
    box(-w,.07,-d,-w+wall,cut,d),box(w-wall,.07,-d,w,cut,d),
    box(-w+wall,.07,-d,w-wall,cut,-d+wall),box(-w+wall,.07,d-wall,w-wall,cut,d)];
  if(kind==='small'||kind==='gold')return [box(-w,cut,-d,w,height,d)];
  const edgeTop=kind==='ruby' ? cut+.13 : kind==='bronze' ? .48 : .57;
  const solids=[box(-w,cut,-d,w,edgeTop,d),box(-w,edgeTop,-d*.74,w,kind==='ruby' ? cut+.29 : kind==='bronze' ? .565 : .70,d*.74)];
  if(kind==='ruby') solids.push(box(-.102,cut+.29,-.072,.102,height,.072));
  return solids;
}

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
export const HAND_VIEW = {
  knuckles: [.405,-.267,-.645] as V3,
  pivot: [.27,-.28,-.25] as V3, yaw:-.20, pitch:.13, grip:[0,.065,-.421875] as V3 } as const;
export const HELD_TOOL_SCALE = 0.85;
export const handModel = diverGauntlet;
export const spearModel = salvageDart;

export interface ToolModel { model: VoxelModel; tilt: number; scale: number }

const crowbar=salvageCrowbar(), harpoonLoaded=harpoonGun(true,'harpoon-loaded'),
  harpoonEmpty=harpoonGun(false,'harpoon-empty'), injector=injectorBody();
const needle=injectorNeedle(), serum=injectorSerum();
const completeInjector={...injector,id:'repair-kit',shapes:[
  ...injector.shapes,...injectorNeedle(NEEDLE_AT[1]/fine,NEEDLE_AT[2]/fine).shapes,
  ...injectorSerum(SERUM_AT[1]/fine,SERUM_AT[2]/fine).shapes,
]};
export function toolModel(tool: Tool, loaded: boolean): ToolModel {
  if (tool==='crowbar') return {model:crowbar,tilt:-.68,scale:HELD_TOOL_SCALE};
  if (tool==='harpoon') return {model:loaded?harpoonLoaded:harpoonEmpty,tilt:.05,scale:.85*HELD_TOOL_SCALE};
  return {model:completeInjector,tilt:.07,scale:HELD_TOOL_SCALE};
}
export const toolMeshId=(tool:Tool,loaded:boolean):string=>toolModel(tool,loaded).model.id;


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
export const monsterMeshKey = (kind: MonsterModelId, part: string) => `mesh/monster/${kind}/${part}`;
export const MONSTER_MESHES = Object.fromEntries(
  (Object.keys(MONSTER_MODELS) as MonsterModelId[]).flatMap(kind =>
    MONSTER_MODELS[kind].map(({id,model}) => [monsterMeshKey(kind,id), model] as const))
);
export const toolMeshKey = (tool: Tool, loaded: boolean): string => `mesh/tool/${toolMeshId(tool, loaded)}`;
export const HAND_MESH = 'mesh/hand', SPEAR_MESH = 'mesh/spear', BOAT_MESH = 'mesh/boat';


export interface LabToolPart {
  key: string;
  role: 'pump'|'blade'|'tip'|'needle'|'serum';
  at: V3;
}
export interface LabToolModel {
  key: string;
  emptyKey?: string;
  /** 第一人称右下角持握基准位姿（相机空间位置 + 偏航/俯仰/横滚角）。 */
  pos: V3;
  yaw: number;
  pitch: number;
  roll: number;
  inspectScale: number;
  /** 检视阶段相机空间附加偏移，仅在检视展开姿态生效。 */
  inspectOffset?: V3;
  /** 检视旋转枢轴（模型局部坐标），用于把长条/偏心武器的转动中心移近机身中部。 */
  inspectPivot?: V3;
  parts: readonly LabToolPart[];
}

const labAssets: Record<string,VoxelModel>={};
const register = (model:VoxelModel) => {
  const key='mesh/lab/'+model.id;
  labAssets[key]=model;
  return key;
};
const part = (role:LabToolPart['role'],model:VoxelModel,at:V3):LabToolPart => ({role,key:register(model),at});
export const LAB_MODELS: readonly LabToolModel[]=[
  {key:toolMeshKey('crowbar',true),pos:[.46,-.48,-.46],yaw:-.08,pitch:-1.04,roll:.16,inspectScale:0.85,inspectOffset:[0,-.26,-.18],parts:[]},
  {key:register(lanceBody()),pos:[.32,-.36,-.64],yaw:-.28,pitch:.06,roll:-.24,inspectScale:0.62,inspectOffset:[0,-.02,-.02],inspectPivot:[0,0,-.188],parts:[part('tip',lanceTip(),LANCE_TIP_AT)]},
  {key:toolMeshKey('harpoon',true),emptyKey:toolMeshKey('harpoon',false),pos:[.31,-.33,-.52],yaw:-.16,pitch:.03,roll:-.10,inspectScale:0.82,inspectOffset:[0,-.02,-.01],inspectPivot:[-.023,.047,-.266],parts:[]},
  {key:register(twinBody()),pos:[.32,-.34,-.50],yaw:-.18,pitch:.04,roll:-.12,inspectScale:0.82,inspectOffset:[0,-.02,.03],inspectPivot:[0,.07,-.156],parts:[part('pump',twinPump(),PUMP_AT)]},
  {key:register(cutterBody()),pos:[.28,-.50,-.52],yaw:-.26,pitch:-.20,roll:-.16,inspectScale:0.85,parts:[part('blade',cutterBlade(),BLADE_AT)]},
  {key:register(pulseMine()),pos:[.30,-.32,-.50],yaw:-.20,pitch:.12,roll:-.12,inspectScale:1.05,inspectOffset:[0,-.02,.07],inspectPivot:[0,.117,0],parts:[]},
  {key:register(injector),pos:[.31,-.33,-.48],yaw:-.30,pitch:.14,roll:.24,inspectScale:1.15,inspectOffset:[0,-.02,.03],inspectPivot:[0,.055,-.102],parts:[part('needle',needle,NEEDLE_AT),part('serum',serum,SERUM_AT)]},
  {key:register(panoramaOptics()),pos:[.30,-.32,-.50],yaw:-.18,pitch:.04,roll:0,inspectScale:1.0,parts:[]},
];
// 非战斗道具以封装收纳袋持握，霰弹组在袋口露出弹筒。
const pouch: VoxelModel = { id: 'utility-pouch', unit: fine, pedestal: false, role: 'interactive', shapes: [
  cbox([-.09,-.075,-.05],[.09,.05,.05],.012,'canvas'),
  cbox([-.095,.016,-.054],[.095,.055,.054],.009,'paint-navy'),
  box([-.016,-.02,-.061],[.016,.03,-.054],'brass'),
] };
export const UTILITY_POUCH_MESH = register(pouch);
export const SHELL_PACK_MESH = register({ ...pouch, id: 'shell-pack', shapes: [...pouch.shapes,
  ...[-.056,0,.056].map(x => rod([x,.05,0],[x,.075,0],.018,'brass')),
] });
export const LAB_MESH_KEYS: readonly string[]=[
  HAND_MESH,SPEAR_MESH,toolMeshKey('crowbar',true),toolMeshKey('harpoon',true),toolMeshKey('harpoon',false),...Object.keys(labAssets)
];

/** 游戏里全部小模型的网格：键是 Pack 里的名字（assets/models.pack.ts），显示插件按同一个键取。 */
export const GAME_MESHES: Record<string, VoxelModel> = (() => {
  const out: Record<string, VoxelModel> = {};
  for (const [kind, c] of Object.entries(CONTAINER_MODELS) as [ContainerKind, ContainerModel][]) {
    out[containerMeshKey(kind, 'body')] = c.body; out[containerMeshKey(kind, 'lid')] = c.lid;
  }
  for (const id of Object.keys(ITEM_MODELS) as ItemId[]) out[itemMeshKey(id)] = ITEM_MODELS[id];
  for (const lure of Object.keys(LURE_COLORS) as Quality[]) out[anglerMeshKey(lure)] = anglerModel(lure);
  out[anglerMeshKey('dead')] = deadAnglerModel();
  for (const tool of ['crowbar', 'harpoon', 'repair'] as const) for (const loaded of [true, false])
    out[toolMeshKey(tool, loaded)] = toolModel(tool, loaded).model;
  Object.assign(out,labAssets);
  Object.assign(out,MONSTER_MESHES);
  out[HAND_MESH] = handModel(); out[SPEAR_MESH] = spearModel(); out[BOAT_MESH] = DIVE_BOAT.model;
  return out;
})();
