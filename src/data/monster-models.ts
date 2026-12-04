import { box, cbox, curve, custom, cyl, ell, lathe, relief, rbox, rod, spike, torus, VOXEL_UNIT, type ModelLight, type Shape, type V3, type VoxelModel } from './voxel-shapes.ts';

export type MonsterModelId = 'drowned' | 'eel' | 'spider' | 'crab' | 'juggernaut';
export interface MonsterPart {
  id: string;
  parent: string | null;
  model: VoxelModel & { pivot: V3 };
}

// Rest geometry, joint positions and ModelLights share one meter-space. All faces point +Z.
function part(kind: MonsterModelId, id: string, parent: string | null, pivot: V3, shapes: Shape[], lights?: ModelLight[]): MonsterPart {
  return { id, parent, model: { id: kind + '-' + id, unit: VOXEL_UNIT.standard, pedestal: false, role: 'interactive', pivot, shapes, lights } };
}
const cyst = 'mutant-cyst';
// Rest-space surface landmarks are shared by the model and its posed mist source.
export const MUTATION_SITES = {
  drowned: [-.190,1.265,.112], eel: [.219,.41,.82], spider: [.24,.655,-.30],
  crabShell: [.348,.945,.249], crabCore: [-.12,.85,.213], juggernaut: [-.19,1.59,.327],
  visor: [.069,2.17,.322],
} as const satisfies Record<string,V3>;

function cystCluster([x,y,z]: V3, r: number): Shape[] {
  return [ell([x,y,z],[r,r*1.13,r*1.06],cyst),
    ell([x+r*.84,y+r*.38,z+r*.18],[r*.67,r*.73,r*.62],cyst),
    ell([x-r*.42,y-r*.96,z],[r*.51,r*.68,r*.55],cyst)];
}
const sides = [[-1, 'l'], [1, 'r']] as const;

// A calcified cone with a dark recessed aperture, attached to an outward-facing surface.
function barnacle(base: V3, lip: V3, radius: number): Shape[] {
  return [spike(base, lip, radius, radius * .68, 'barnacle-shell'), ell(lip, [radius * .42, radius * .44, radius * .42], null)];
}

function drowned(): MonsterPart[] {
  const skin = 'drowned-skin', jacket = 'paint-navy', bone = 'barnacle-shell';
  const torso: Shape[] = [
    ell([0,.942,-.07],[.18,.075,.118],jacket),
    spike([0,.9,-.065],[0,1.34,.025],.156,.24,jacket),
    ell([0,1.33,.01],[.265,.143,.156],jacket),
    // The torn center of the pea coat exposes deep shadow behind a real rib cage.
    ell([0,1.215,.165],[.209,.248,.208],null),
    ell([0,1.21,.008],[.181,.207,.093],skin),
    ell([-.092,1.225,.053],[.072,.166,.059],cyst),
    ell([.088,1.208,.050],[.075,.151,.059],cyst),
    rod([0,1.065,.121],[0,1.365,.148],.019,bone),
    rod([-.14,1.38,.12],[-.025,1.30,.175],.032,jacket),
    rod([.16,1.38,.11],[.036,1.30,.17],.032,jacket),
    rod([0,1.39,.015],[.025,1.515,.103],.076,skin),
    ell([.018,1.61,.115],[.146,.164,.142],skin),
    rbox([-.090,1.47,.13],[.126,1.606,.249],.038,skin),
    ell([.018,1.52,.246],[.085,.057,.07],null),
    rod([-.072,1.534,.195],[-.049,1.468,.218],.027,bone),
    rod([-.049,1.468,.218],[.082,1.478,.218],.033,bone),
    rod([.082,1.478,.218],[.111,1.545,.197],.028,bone),
    spike([.018,1.626,.232],[.017,1.58,.27],.033,.019,bone),
    // The cap has a wide crown, navy band and a short forward visor.
    ell([-.007,1.733,.093],[.169,.070,.148],jacket),
    cyl(1,[-.007,1.70,.092],.14,.024,'paint-navy'),
    ell([-.007,1.697,.188],[.144,.025,.116],jacket),
    box([-.032,1.705,.226],[.014,1.747,.242],bone),
    cbox([-.17,.90,-.195],[.16,.973,.094],.034,jacket),
    cbox([-.036,.913,.09],[.048,.966,.122],.012,bone),
  ];
  for (const [s] of sides) {
    const x = .018 + s*.076;
    torso.push(ell([x,1.626,.233],[.051,.047,.065],null),ell([x,1.622,.178],[.038,.030,.026],jacket),
      rod([x-s*.036,1.657,.224],[x+s*.032,1.672,.205],.024,bone));
    for (let j=0;j<4;j++) {
      const y=(34+3*j)/32, reach=(j===0 ? 4 : 5)/32;
      const start: V3=[s*(s<0 && j===1 ? .094 : .018),y,.145];
      const bend: V3=[s*reach,y+.03125,.125];
      torso.push(rod(start,bend,.018,bone),
        rod(bend,[s*(reach+.028),y+.0625,.045],.019,bone));
    }
    torso.push(rod([s*.21,1.36,.10],[s*.14,1.22,.143],.035,'paint-navy'),
      spike([s*.165,1.08,.09],[s*.15,.915,.067],.033,.012,jacket));
  }
  for (const [x,y,z,r] of [[-.125,1.60,.13,.065],[-.115,1.542,.13,.046],[-.20,1.375,.095,.066],[-.139,1.39,.123,.046],[.13,1.012,.082,.05]]) {
    torso.push(...barnacle([x,y,z],[x-.018,y+.025,z+.067],r));
  }
  torso.push(...cystCluster(MUTATION_SITES.drowned,.079));
  // The coat hem ends above both hip pivots. A full-width waistband covers the pins from behind.
  torso.push(cbox([-.174,.90,-.191],[.174,.952,.08],.019,jacket),
    box([-.24,.78,-.25],[.24,.899,.18],null));
  for (const [side] of sides)
    torso.push(cyl(1,[side*.107,.906,-.059],.065,.041,null));
  const parts=[part('drowned','torso',null,[0,.92,-.065],torso)];
  for (const [s,side] of sides) {
    const reach=s<0?.11:.025;
    const shoulder:V3=[s*.225,1.34,0], elbow:V3=[s*.32,1.045,.005+reach], wrist:V3=[s*.33,.875,.17+reach];
    const arm:Shape[]=[ell(shoulder,[.105,.12,.108],jacket),spike(shoulder,elbow,.105,.075,jacket),
      ell(elbow,[.076,.078,.077],'paint-navy'),spike(elbow,wrist,.075,.047,skin),
      spike(elbow,[s*.323,.986,.065+reach],.085,.071,jacket),
      rod([s*.32,1.015,.042+reach],[s*.321,.99,.066+reach],.078,jacket),
      ell(wrist,[.068,.055,.06],skin)];
    for(let j=0;j<3;j++){
      const x=s*(.289+j*.043), tip:V3=[x+s*.013,.785+.017*j,.247+reach];
      arm.push(rod([x,.866,.179+reach],tip,.022,skin),spike(tip,[x,.783+.017*j,.276+reach],.021,.009,bone));
    }
    arm.push(spike([s*.285,.87,.16+reach],[s*.24,.827,.201+reach],.035,.019,skin));
    if(s<0) arm.push(...barnacle([-.3,1.22,.097],[-.34,1.23,.145],.052));
    const hip:V3=[s*.107,.903,-.059], knee:V3=[s*.14,.502,.01], ankle:V3=[s*.15,.145,-.072];
    const thigh:V3=[s*.12,.815,-.042];
    const leg:Shape[]=[rod([hip[0],hip[1]+1/32,hip[2]],thigh,.048,'paint-navy'),spike(thigh,knee,.098,.081,'paint-navy'),ell(knee,[.088,.105,.083],'paint-navy'),
      spike(knee,ankle,.08,.057,'paint-navy'),spike([s*.14,.394,-.012],ankle,.079,.055,skin),
      rod([s*.14,.338,.035],[s*.15,.16,-.025],.027,bone),
      ell([s*.15,.075,-.025],[.086,.075,.145],jacket),
      cbox([s*.15-.084,.015,-.138],[s*.15+.084,.067,.126],.026,jacket)];
    parts.push(part('drowned','arm-'+side,'torso',shoulder,arm),part('drowned','leg-'+side,'torso',hip,leg));
  }
  return parts;
}

function eel(): MonsterPart[] {
  const pivot: V3=[0,.38,.68];
  const u=VOXEL_UNIT.standard;
  const cell=(x:number,y:number,z:number):V3=>[x*u,y*u,z*u];
  const hide='eel-hide', flesh='eel-maw', ivory='tooth';
  // The throat ends several cells behind its lip. Its folds and split jaws share the red lining.
  const head:Shape[]=[
    ell(cell(0,13,25.6),cell(6.7,5.8,6),hide),
    box(cell(-10,4,18),cell(10,24,21.95),null),
    box(cell(-9,4,30),cell(9,24,34),null),
    ell(cell(0,13,29),cell(6.2,6.2,6.1),flesh),
    ell(cell(0,13,31),cell(4.8,4.8,6.6),null),
    box(cell(-9,4,30),cell(9,24,40),null),
    torus(2,cell(0,13,28.2),4.25*u,.78*u,flesh),
    cyl(2,cell(0,13,25.0),2.15*u,2.1*u,null),
  ];
  for(const [s] of sides) {
    // Eyes sit in the diagonal gap between the dorsal and lateral lobes, above the sacs.
    const eye=(x:number,y:number,z:number)=>cell(s*(x+1.35),y+1.4,z);
    head.push(ell(eye(5.6,17.9,27.3),cell(3.2,3.5,3.3),hide),
      ell(eye(6.55,18.8,29.7),cell(2.55,1.9,1.8),ivory),
      ell(eye(6.75,18.7,31.1),cell(.81,1.22,.87),hide),
      rod(eye(4.5,19.75,30.95),eye(8.3,21.1,30),.75*u,hide));
    // A flat cheek seat gives either charge sac sole ownership of the outward voxel layer.
    head.push(box(cell(s<0?-10:5,9,24),cell(s<0?-5:10,16,28),null));
  }
  const parts=[part('eel','head',null,pivot,head)];
  // Each lip has a separate hinge. Radius and width describe the torn flap from root to tip.
  for(const [name,dx,dy,reach] of [
    ['lip-upper',0,1,1.04],['jaw',0,-1,1.16],['lip-l',-1,0,.94],['lip-r',1,0,1],
  ] as const) {
    const at=(r:number,w:number,z:number)=>cell(dx*r-dy*w,13+dy*r+dx*w,z);
    const rAt=curve([[30,5.4],[32,6.1],[35,7.7],[38,9.6],[41,11.4],[43,12.3]]);
    const wAt=curve([[30,3.4],[33,4.4],[36,5.35],[38,5.2],[41,3.9],[43,1.4]]);
    const lip:Shape[]=[{kind:'pattern',min:cell(-16,-3,30),max:cell(16,29,43),materialAt:([x,y,z])=>{
      const depth=z/u, r=(dx*x+dy*(y-13*u))/u, w=(-dy*x+dx*(y-13*u))/u;
      const radius=rAt(depth)*reach, width=wAt(depth);
      if(Math.abs(w)>width || (w>1 && depth>41) || (w< -1.7 && depth>39.5 && depth<41)) return undefined;
      const offset=r-radius+.044*w*w;
      if(offset< -1.35 || offset>1.3) return undefined;
      return offset>.68 ? hide : flesh;
    }}];
    // Two staggered rows leave water between adjacent hooks; the outer pair is the longest.
    for(const [depth,w,length] of [[32.4,-2,1.9],[34.3,2.5,2.2],[36.1,-3.4,2.8],
      [38.1,3.5,2.7],[39.8,-2.7,3.2],[42.0,.3,3.8]]) {
      const r=rAt(depth)*reach-.72;
      const root=at(r,w,depth), bend=at(r-length*.46,w,depth+1.05);
      lip.push(rod(root,bend,.84*u,ivory),
        spike(bend,at(r-length,w*.86,depth+1.65),.89*u,.30*u,ivory));
    }
    // Bevel the hinge-side edges so neighboring flaps clear one another as they fold inward.
    lip.push(custom(cell(-16,-3,30),cell(16,29,39),([x,y,z])=>{
      const r=(dx*x+dy*(y-13*u))/u, w=(-dy*x+dx*(y-13*u))/u;
      return r-Math.abs(w) < 1.05+(z/u-30)*.23;
    },null));
    parts.push(part('eel',name,'head',at(5.4*reach,0,29.5),lip));
  }
  function organs(swell:number): Shape[] {
    const sacs:Shape[]=[];
    for(const [s] of sides){
      sacs.push(ell(cell(s*(6.1+swell),13,26),cell(2.6+swell,2.6,1.85),cyst),
        ell(cell(s*(5.7+swell),11.8,27.3),cell(1.8+swell,1.65,.9),cyst));
    }
    sacs.push(box(cell(-4.5,6,18),cell(4.5,18,30),null),
      box(cell(-5.5,6,18),cell(5.5,18,25.5),null));
    return sacs;
  }
  // A continuous tapered trunk built from the same cross-section at each vertebra.
  const knots:V3[]=[[0,.38,.68],[.015,.37,.185],[-.026,.34,-.295],[-.054,.32,-.755],[-.075,.315,-1.225]];
  const widths=[.15,.154,.121,.082,.018], heights=[.131,.151,.126,.085,.022];
  const names=['seg-1','seg-2','seg-3','tail'];
  for(let i=0;i<4;i++){
    const a=knots[i], b=knots[i+1], dz=a[2]-b[2];
    const surface=(z:number)=>{
      const t=Math.max(0,Math.min(1,(a[2]-z)/dz)), mix=(m:number,n:number)=>m+(n-m)*t;
      return {x:mix(a[0],b[0]),y:mix(a[1],b[1]),w:mix(widths[i],widths[i+1]),h:mix(heights[i],heights[i+1])};
    };
    const min:V3=[-.25,.15,b[2]], max:V3=[.22,.56,a[2]];
    const shapes:Shape[]=[{kind:'pattern',min,max,materialAt:([x,y,z])=>{
      const c=surface(z), across=(x-c.x)/c.w, up=(y-c.y)/c.h;
      if(across*across+up*up>1) return undefined;
      if(up<-.38) return ivory;
      return 'eel-hide';
    }}];
    // Fin ray height falls toward the tail, with a shallow scallop behind each ray.
    shapes.push(custom([-.11,.31,b[2]], [.07,.74,a[2]], ([x,y,z])=>{
      const c=surface(z), phase=(a[2]-z)/.123, fraction=phase-Math.floor(phase);
      return Math.abs(x-c.x)<.027 && y>=c.y && y<c.y+c.h+(.032+.069*(1-fraction))*(1-i*.12);
    },'eel-hide'));
    for(let j=0;j<4;j++){
      const z=a[2]-.05-j*.12, c=surface(z);
      shapes.push(spike([c.x,c.y+c.h-.03,z],[c.x,c.y+c.h+.156*(1-i*.13),z-.077],.039,.011,'eel-hide'));
      if (i<2 && (j===0 || j===1)) for (const [side] of sides)
        shapes.push(ell([c.x+side*(c.w+.008),c.y+.035,z],[.049,.056,.052],cyst));
    }
    if(i===3) shapes.push(ell([b[0],b[1]+.02,b[2]+.045],[.035,.074,.102],'eel-hide'));
    // A narrow internal vertebra bridges the bend. The outer skin stops at the joint plane.
    shapes.push(ell(a,[widths[i]*.61,heights[i]*.62,widths[i]*.79],'eel-hide'));
    parts.push(part('eel',names[i],i===0?'head':names[i-1],a,shapes));
  }
  parts.push(part('eel','organ-dim','head',pivot,organs(0)),
    part('eel','organ-lit','head',pivot,organs(.6),[{at:[0,.435,.975],color:cyst,intensity:.48,range:.68}]));
  return parts;
}

function spider():MonsterPart[] {
  const shell='spider-shell', ridge='spider-ridge';
  const body:Shape[]=[
    ell([0,.495,-.247],[.271,.206,.331],shell),
    ell([0,.49,.085],[.209,.153,.249],shell),
    rbox([-.151,.419,.175],[.151,.562,.345],.055,shell),
    ell([0,.435,-.033],[.169,.101,.204],shell),
    ...cystCluster(MUTATION_SITES.spider,.111),
    rod([0,.665,-.386],[0,.687,-.127],.036,ridge),
    rod([0,.617,.019],[0,.628,.186],.041,ridge),
  ];
  for(const [s] of sides){
    for(let i=0;i<4;i++){
      const z=-.464+i*.106, y=.588+Math.sin((i+.4)*.72)*.052;
      body.push(rod([s*.051,y+.035,z-.044],[s*(.155+i*.008),y,z],.027,ridge),
        spike([s*.095,y+.015,z-.013],[s*.119,y+.086,z-.085],.043,.016,shell));
    }
    const eyes:V3[]=[[s*.057,.549,.315],[s*.121,.537,.302],[s*.164,.522,.254],[s*.171,.566,.187]];
    for(const [j,p] of eyes.entries()){
      const r=j===0?.046:.033;
      body.push(ell(p,[r+.012,r+.009,r],ridge),
        ell([p[0],p[1]+.006,p[2]+.018],[r,r,r],shell));
    }
  }
  const parts=[part('spider','body',null,[0,.49,0],body)];
  for(const [s,side] of sides){
    // Four different hip / knee / toe rays leave negative space between all eight feet.
    const hips=[.197,.095,-.044,-.191], kneeZ=[.463,.206,-.204,-.496], toes=[.70,.294,-.316,-.717];
    for (let i=0;i<4;i++){
      const root:V3=[s*(.147+i*.009),.468,hips[i]],
        elbow:V3=[s*(.366+i*.017),.563,kneeZ[i]*.76],
        knee:V3=[s*[.596,.689,.687,.575][i],.677-(i%2)*.06,kneeZ[i]],
        heel:V3=[s*[.855,.976,.978,.843][i],.192,toes[i]*.94],
        toe:V3=[s*[.899,1.023,1.024,.892][i],.024,toes[i]];
      const shapes=[ell(root,[.077,.074,.076],ridge),spike(root,elbow,.067,.06,shell),
        rod(elbow,knee,.055,shell),ell(knee,[.073,.07,.075],ridge),
        spike(knee,heel,.059,.029,shell),ell(heel,[.033,.045,.034],ridge),
        spike(heel,toe,.037,.016,shell),
        spike([knee[0],knee[1]+.02,knee[2]],[knee[0]+s*.061,knee[1]+.1,knee[2]-.035],.034,.013,'tooth')];
      parts.push(part('spider','leg-'+side+'-'+(i+1),'body',root,shapes));
    }
    // The rounded root seats in a recessed cheek. Only its narrow spindle enters the face.
    const root:V3=[s*.125,.438,.315], knuckle:V3=[s*.156,.390,.418], tip:V3=[s*.085,.308,.495];
    body.push(ell(root,[.076,.078,.088],null));
    parts.push(part('spider','fang-'+side,'body',root,[
      spike([s*.125,.448,.236],root,.026,.035,shell),
      ell(root,[.052,.054,.059],shell),
      spike(root,knuckle,.050,.044,ridge),spike(knuckle,tip,.047,.013,'tooth'),
      spike([s*.127,.378,.437],[s*.085,.383,.437],.024,.01,'tooth')]));
  }
  return parts;
}

// 船钟和断钟共用座圈，七层偏心肉褶始终保留在本体上。
function crab(): MonsterPart[] {
  const armor = 'copper-dark';
  const seat: V3 = [0, .53125, 0];
  const body: Shape[] = [
    ell([0,.39,.055],[.375,.225,.395],armor),
    ell([0,.435,.295],[.347,.185,.255],armor),
    ell([0,.39,.37],[.275,.135,.2],armor),
    ell([0,.49,-.255],[.245,.12,.244],armor),
    ell([0,.41,.534],[.137,.063,.035],cyst),
  ];
  const folds = [[0,.52,-.036,.332,.302],[-.012,.63,-.037,.324,.301],
    [-.039,.739,-.052,.301,.28],[-.061,.843,-.064,.262,.243],[-.059,.941,-.056,.215,.209],
    [-.036,1.033,-.033,.161,.167],[.008,1.111,-.012,.113,.115]];
  for (const [x,y,z,rx,rz] of folds) {
    body.push(ell([x,y-.027,z],[rx,.112,rz],'crab-flesh'),
      ell([x,y+.013,z],[rx+.012,.101,rz+.012],'crab-flesh'));
  }
  // A branching bruise crosses the exposed folds just inside the bell's front opening.
  for (const [a,b] of [
    [[-.10,.72,.23],[-.12,.80,.20]], [[-.12,.80,.20],[-.085,.87,.19]],
    [[-.085,.87,.19],[-.095,.95,.155]], [[-.12,.80,.20],[-.18,.82,.177]]
  ] as const) body.push(rod(a,b,.026,cyst));
  body.push(...cystCluster(MUTATION_SITES.crabCore,.10),
    ...cystCluster([-.063,1.045,.114],.048));
  const legs: Shape[] = [];
  const claws: MonsterPart[] = [];
  for (const side of [-1,1]) {
    const p = (x:number,y:number,z:number): V3 => [side*x,y,z];
    body.push(spike(p(.15,.474,.447),p(.205,.625,.606),.079,.043,armor),
      ell(p(.207,.632,.619),[.066,.061,.065],'copper-plate'),
      ell(p(.213,.643,.652),[.054,.051,.053],armor),
      rod(p(.11,.467,.506),p(.255,.523,.655),.028,armor),
      spike(p(.255,.523,.655),p(.371,.573,.804),.035,.017,'copper-plate'),
      spike(p(.095,.40,.527),p(.038,.352,.608),.045,.018,'crab-flesh'));
    for (const [rootZ,kneeZ,toeZ,reach] of [[.19,.26,.39,.69],[0,-.09,-.13,.72],[-.18,-.35,-.51,.64]]) {
      const hip=p(.235,.345,rootZ), knee=p(reach-.128,.428,kneeZ);
      const ankle=p(reach-.055,.149,toeZ-.025), toe=p(reach+.034,.018,toeZ+.068);
      legs.push(ell(hip,[.112,.108,.101],armor),
        spike(hip,knee,.107,.079,armor),ell(knee,[.095,.091,.089],armor),
        spike(knee,p(reach-.046,.526,kneeZ-.036),.061,.012,armor),
        spike(knee,ankle,.089,.055,armor),ell(ankle,[.05,.058,.05],armor),
        spike(ankle,toe,.058,.012,'copper-plate'));
    }
    const heavy=side<0, scale=heavy ? 1.17 : .78, tip=heavy ? 1.245 : 1.137;
    const pivot=p(.28125,.4375,.3125), wrist=p(.507,.448,.458), palm=p(.495,.417,.65);
    const upper=p(.49,.42+.173*scale,.892), lower=p(.49,.42-.16*scale,.90);
    const shapes: Shape[]=[
      ell(pivot,[.084,.08,.093],armor),spike(pivot,wrist,.1*scale,.071*scale,armor),
      ell(wrist,[.102*scale,.101*scale,.097],armor),spike(wrist,palm,.086*scale,.135*scale,armor),
      ell(palm,[.176*scale,.173*scale,.207*scale],armor),
      ell(p(.51,.444,.657),[.159*scale,.137*scale,.185*scale],armor),
      spike(p(.486,.47,.707),upper,.103*scale,.061*scale,armor),
      spike(upper,p(.451,.481,tip),.080*scale,.014,'copper-plate'),
      spike(p(.491,.363,.698),lower,.102*scale,.066*scale,armor),
      spike(lower,p(.457,.364,tip-.026),.081*scale,.014,'copper-plate'),
    ];
    for (const t of [.14,.42,.70]) {
      const z=.892+(tip-.892)*t, x=.49-.039*t;
      const top=upper[1]*(1-t)+.481*t, bottom=lower[1]*(1-t)+.364*t;
      shapes.push(spike(p(x,top-.012,z),p(x,top-.098*scale,z+.048),.044*scale,.012,'crab-flesh'),
        spike(p(x,bottom+.012,z+.026),p(x,bottom+.080*scale,z+.062),.039*scale,.012,'crab-flesh'));
    }
    claws.push(part('crab',heavy ? 'claw-l' : 'claw-r','body',pivot,shapes));
  }

  const throat=curve([[.531,.535],[.603,.546],[.685,.488],[.83,.404],
    [1.066,.334],[1.19,.285],[1.257,.19],[1.292,.11]]);
  const brokenEdge=(a:number)=>.72+.14*Math.cos(a+.9)+.102*Math.abs(Math.sin(6*a+.35));
  function bell(broken:boolean): Shape[] {
    const keep=(a:number,y:number)=>!broken || ((a<.72 || a>2.26) && y<=brokenEdge(a));
    // lathe 从 +X 起算方位角，Y 轴 torus 从 +Z 起算。
    const rim=(a:number,y:number)=>keep(Math.atan2(Math.cos(a),Math.sin(a)),y);
    const metal:Shape[]=[
      lathe(.531,1.292,.553,throat,'copper-plate',keep,.075),
      torus(1,[0,.565,0],.535,.049,armor,a=>rim(a,.565)),
      torus(1,[0,.623,0],.53,.026,'copper-plate',a=>rim(a,.623)),
      lathe(.776,.861,.505,y=>throat(y)+.023,armor,keep,.055),
    ];
    for(let i=0;i<10;i++) {
      const a=2*Math.PI*i/10;
      if(keep(a,.815)) metal.push(ell([.429*Math.cos(a),.815,.429*Math.sin(a)],[.043,.043,.043],'copper-plate'));
    }
    if(broken) {
      metal.push(lathe(.533,1.009,.553,throat,'copper-plate',
        (a,y)=>keep(a,y) && brokenEdge(a)-y<.046,.074));
    } else {
      metal.push(...cystCluster(MUTATION_SITES.crabShell,.10),lathe(1.13,1.18,.33,y=>throat(y)+.012,'copper-plate',()=>true,.04),
        cyl(1,[0,1.276,0],.164,.051,armor),cbox([-.112,1.284,-.075],[.112,1.382,.075],.029,armor),
        torus(2,[0,1.426,0],.11,.039,'copper-plate'),
        cyl(2,[0,.932,.36],.093,.104,armor),torus(2,[0,.932,.459],.151,.035,armor));
      for(let i=0;i<4;i++) {
        const a=i*Math.PI/2+Math.PI/4;
        metal.push(rod([0,.932,.459],[.137*Math.cos(a),.932+.137*Math.sin(a),.459],.026,armor));
      }
      metal.push(cyl(2,[0,.932,.466],.046,.044,'copper-plate'));
    }
    // Scallops in the lip leave room above the eye stalks and both moving claw shoulders.
    for(const side of [-1,1]) {
      metal.push(ell([side*.25,.519,.476],[.146,.163,.20],null),
        ell([side*.433,.487,.362],[.192,.178,.211],null));
    }
    return metal;
  }
  return [part('crab','body',null,[0,.40625,0],body),part('crab','legs','body',[0,.34375,0],legs),
    ...claws,part('crab','shell','body',seat,bell(false)),part('crab','shell-broken','body',seat,bell(true))];
}

function juggernaut(): MonsterPart[] {
  // Geometry below uses 1/32-metre cells, with Z positive towards the faceplate.
  const v = (x:number,y:number,z:number): V3 => [x/32,y/32,z/32];
  const panel = (x:number,y:number,z:number,w:number,h:number,d:number,bevel:number,paint:string) =>
    cbox(v(x-w/2,y-h/2,z-d/2),v(x+w/2,y+h/2,z+d/2),bevel/32,paint);
  const neckToCrown = curve([[57,6],[59,10],[61,10],[62,7.4],[65,9.3],[69,9.1],[72,7.8],[74,5.1],[75,2.5]]);
  const torso: Shape[] = [
    ell(v(0,46,-1),v(14,13,9),'rubber-carbon'),
    ell(v(0,34,-1),v(10.6,8.6,7.4),'rubber-carbon'),
    panel(0,31,0,20,5,14,1.5,'rubber-carbon'), panel(0,32,7,5,3,2,0.55,'copper-plate'),
    // Salvaged hull plating wraps the chest; the raised panel has a torn diagonal edge.
    custom(v(-14,42,4),v(13,57,10),([x,y,z])=>{
      const X=x*32,Y=y*32;
      return X>-14+(57-Y)*0.23 && X<13-(57-Y)*0.12 && Y>43+Math.abs(X+1)*0.22 && z*32<9.9-Math.abs(X)*0.2;
    },'oxidized-steel'),
    custom(v(-13,44,6),v(3,56,11),([x,y,z])=>{
      const X=x*32,Y=y*32;
      return X<(55-Y)*0.48-1+Math.floor(Y/2)%2*1.2 && Y>44+Math.abs(X+3)*0.38 && z*32<10.8-Math.abs(X)*0.19;
    },'oxidized-steel'),
    relief(v(-11,46,8.6),v(-4,55,10.1),[0,1],(x,y)=>Math.abs(y-0.8*x)<0.026,'oxidized-steel'),
    panel(0,39.1,6.4,17,3,4,1,'oxidized-steel'),panel(0,35.9,6.6,15.5,2.3,3,0.8,'rubber-carbon'),
    panel(0,47,-8.4,19,18,9,2.7,'oxidized-steel'),panel(0,48,-12.3,16.5,4,2.2,0.8,'oxidized-steel'),
    lathe(57/32,75/32,10/32,y=>neckToCrown(y*32)/32,'copper-plate'),
    torus(1,v(0,59.7,0),9/32,1.3/32,'copper-plate'),torus(1,v(0,62,0),7.8/32,0.85/32,'rubber-carbon'),
    cyl(2,v(0,67.8,7.6),5.65/32,2.1/32,'rubber-carbon'),cyl(2,v(0,67.8,9.1),4.65/32,1.5/32,null),
    cyl(2,v(0,67.8,7.5),4.6/32,0.6/32,'rubber-carbon'),
    panel(0,68.2,8.1,6.4,2,1.1,0.25,cyst),
    torus(2,v(0,67.8,9.1),5.15/32,1.05/32,'copper-plate'),
    rod(v(-4.6,67,9.4),v(4.6,67,9.4),0.68/32,'oxidized-steel'),
    cyl(0,v(-8.3,67,-1),2.5/32,1.6/32,'rubber-carbon'),torus(0,v(-9.6,67,-1),2.4/32,0.7/32,'copper-plate'),
  ];
  torso.push(...cystCluster(MUTATION_SITES.juggernaut,.101),
    ...cystCluster(MUTATION_SITES.visor,.074));
  for(const x of [-2.6,0,2.6]){
    const h=Math.sqrt(4.8**2-x*x);
    torso.push(rod(v(x,67.8-h,9.7),v(x,x===2.6?68.6:67.8+h,9.7),0.68/32,'oxidized-steel'));
  }
  for(const s of [-1,1]) torso.push(
    ell(v(s*8.4,54,0),v(7,6,6.8),'rubber-carbon'),
    spike(v(s*11,52,1),v(s*6.2,58,0),4.7/32,4.4/32,'rubber-carbon'),
    rod(v(s*5.5,56.1,5.7),v(s*11.5,52.8,6.9),0.95/32,'oxidized-steel'),
    rod(v(s*8,48,-12.4),v(s*8,54,-9),1.55/32,'rubber-carbon'),
    rod(v(s*8,54,-9),v(s*6.5,61,-4.5),1.15/32,'rubber-carbon'),
    cyl(2,v(s*10,51.7,8),1/32,1.05/32,'copper-plate'),cyl(2,v(s*5.5,44.4,9),0.9/32,0.75/32,'oxidized-steel'),
  );
  // Leave the outer shoulder to the moving pauldron and a recessed spindle behind it.
  torso.push(custom(v(-17,40,-10),v(17,60,11),([x,y])=>
    Math.abs(x)*32 >= 12,null),
    box(v(-14,22,-10),v(14,28,11),null));
  torso.push(torus(2,v(8.5,38,-8.2),2.1/32,0.87/32,'oxidized-steel'),torus(0,v(8.5,34.9,-8.3),2/32,0.85/32,'oxidized-steel'),
    torus(2,v(8.5,31.7,-8.2),2.1/32,0.86/32,'rubber-carbon',a=>a<0.12||a>1.36));
  const parts=[part('juggernaut','torso',null,v(0,32,0),torso,[{at:v(0,68,10.5),color:cyst,intensity:0.16,range:0.65}])];
  for(const side of [-1,1]){
    const suffix=side===-1?'l':'r';
    const p=(x:number,y:number,z:number)=>v(side*x,y,z);
    const arm: Shape[]=[
      cyl(0,p(13.8,53,0),2.8/32,2.8/32,'rubber-carbon'),
      spike(p(16,52.7,0),p(19.7,41,-0.5),4.55/32,3.45/32,'rubber-carbon'),
      panel(side*18.7,54.4,-0.5,10,7.4,15,1.7,'oxidized-steel'),
      panel(side*18.3,51,0,12.4,3.9,13.1,1.2,'oxidized-steel'),panel(side*19.7,47.4,0,7,5.3,8.1,1.2,'oxidized-steel'),
      cyl(0,p(20.4,41.2,0.2),3.6/32,4.1/32,'oxidized-steel'),cyl(0,p(23.8,41.2,0.2),2.35/32,1/32,'oxidized-steel'),
      spike(p(20.8,41,0),p(22.6,31,3.4),4.3/32,5.7/32,'oxidized-steel'),
      panel(side*22.6,33,3.5,11.9,6.6,12.6,1.8,'oxidized-steel'),panel(side*22.6,30.2,3.7,12,2.6,12.8,1.3,'rubber-carbon'),
    ];
    if(side<0) arm.push(...cystCluster(p(18.8,51.8,6.4),.060));
    for(const x of [15.4,20.4]) arm.push(cyl(2,p(x,54.4,6.8),1.05/32,1.2/32,'copper-plate'));
    if(side===1){
      // The shank and two upturned flukes are cast into the right fist.
      arm.push(panel(22.6,25.8,4.5,10,8.4,11.2,2,'oxidized-steel'),rod(v(22.6,29.5,6),v(22.6,19.6,7),2.55/32,'oxidized-steel'),
        torus(2,v(22.6,26,9),2.55/32,0.97/32,'oxidized-steel'));
      for(const t of [-1,1]) arm.push(spike(v(22.6,19.8,7),v(22.6+t*5.6,21.1,7),2.5/32,1.6/32,'oxidized-steel'),
        spike(v(22.6+t*5.4,20.6,7),v(22.6+t*7.4,25.1,7.3),2.05/32,0.44/32,'oxidized-steel'));
    }else{
      arm.push(panel(-22.7,26,4.3,10.8,7.7,10.2,2,'oxidized-steel'));
      for(const x of [19.2,22.4,25.5]) arm.push(spike(v(-x,26,9.1),v(-x,23.1,8.3),1.5/32,1.2/32,'oxidized-steel'));
      arm.push(torus(2,v(-22,21.8,5.3),2.4/32,0.9/32,'oxidized-steel'),torus(0,v(-22,18.1,5.5),2.1/32,0.88/32,'oxidized-steel'),
        torus(2,v(-22,14.4,5.6),2.55/32,1/32,'oxidized-steel',a=>a<0.22||a>1.54));
    }
    parts.push(part('juggernaut','arm-'+suffix,'torso',p(15.3,53,0),arm));
    const leg: Shape[]=[
      // A recessed metal pin exits the belt below its lip; the thigh armour starts below the pin.
      cyl(1,p(6.5,28.7,0),2.25/32,3/32,'rubber-carbon'),
      spike(p(7.2,26.1,0),p(9,18,0),3.6/32,3.7/32,'rubber-carbon'),
      panel(side*8.3,23,2,8.7,6.25,8.6,1.4,'oxidized-steel'),cyl(0,p(9,17.6,1),3.2/32,4.4/32,'oxidized-steel'),
      ell(p(9,17.7,4),v(4.25,3.35,2.4),'rubber-carbon'),spike(p(9,16.5,0),p(10,7.3,-0.5),3.9/32,3.4/32,'rubber-carbon'),
      panel(side*9.9,11.4,2.3,7.9,8.4,6.4,1.35,'oxidized-steel'),panel(side*10,7.4,0.5,9.1,2.8,9.3,0.85,'oxidized-steel'),
      rbox(v(side*10-5.2,0,-4.8),v(side*10+5.2,6.9,11.4),1.8/32,'oxidized-steel'),
      panel(side*10,1.5,3.1,11.3,2.8,17.2,0.8,'oxidized-steel'),panel(side*10,4.1,7.4,10.4,3.5,8,1,'oxidized-steel'),
    ];
    parts.push(part('juggernaut','leg-'+suffix,'torso',p(6.5,30.7,0),leg));
  }
  return parts;
}

export const MONSTER_MODELS: Record<MonsterModelId, MonsterPart[]> = {
  drowned: drowned(), eel: eel(), spider: spider(), crab: crab(), juggernaut: juggernaut(),
};
