import type { ItemId, Quality } from './config.ts';
import { box, cbox, curve, custom, cyl, ell, lathe, rbox, relief, rod, spike, torus, VOXEL_UNIT, type Shape, type V3, type VoxelModel } from './voxel-shapes.ts';

export type Grade = Quality;
export interface ItemPart {
  model: VoxelModel;
  crystal?: boolean;
  /** Flat crystal back seated on an opaque bezel, in mesh-local metres. */
  backFaceZ?: number;
  // Rotors are authored about their own origin. Tilt the local Z axle before spinning it.
  // `flip` adds a second spin about an in-plane diameter (angle `axis` from local X) for gyroscope-style tumbling.
  rotor?: { height: number; tilt: number; bank: number; speed: number; phase?: number;
    flip?: { axis: number; speed: number; phase: number } };
}
export interface Collectible {
  id: ItemId; name: string; grade: Grade; inspectScale: number; height: number; parts: ItemPart[];
  /** Optional override for particle orbit base radius (m) when wide/hollow silhouette inflates bounding radius. */
  particleRadius?: number;
}
const u = VOXEL_UNIT.detail, tau = 2 * Math.PI;
const metres = ([x,y,z]: V3): V3 => [x*u,y*u,z*u];
const paint = (s: string) => 'item-' + s;
const block = (a: V3,b: V3,s: string) => box(metres(a),metres(b),paint(s));
const bevel = (a: V3,b: V3,r: number,s: string) => cbox(metres(a),metres(b),r*u,paint(s));
const round = (a: V3,b: V3,r: number,s: string) => rbox(metres(a),metres(b),r*u,paint(s));
const oval = (a: V3,r: V3,s: string) => ell(metres(a),metres(r),paint(s));
const wire = (a: V3,b: V3,r: number,s: string) => rod(metres(a),metres(b),r*u,paint(s));
const taper = (a: V3,b: V3,r: number,end: number,s: string) => spike(metres(a),metres(b),r*u,end*u,paint(s));
const solid = (a: V3,b: V3,test:(x:number,y:number,z:number)=>boolean,s:string) =>
  custom(metres(a),metres(b),([x,y,z])=>test(x/u,y/u,z/u),paint(s));
const loop = (n:number,fn:(a:number,i:number)=>Shape) => Array.from({length:n},(_,i)=>fn(tau*i/n,i));
const part = (id:string,shapes:Shape[],extra:Omit<ItemPart,'model'>={}):ItemPart => ({
  model:{id, shapes, unit:u, role:'interactive',pedestal:false, pivot:extra.rotor?[0,0,0]:[0,-u/2,0]}, ...extra
});

function astrolabe():ItemPart[] {
  const {field,piece}=jewel;
  const mount=(tilt:number,bank:number,speed:number,phase=0,flip?:{axis:number;speed:number;phase:number}) =>
    ({height:38*fine,tilt,bank,speed,phase,flip});
  const rotating=(id:string,shapes:Shape[],rotor:NonNullable<ItemPart['rotor']>,crystal=false):ItemPart=>{
    const p=piece(id,shapes,{rotor,crystal});
    p.model.pivot=[0,0,0];
    return p;
  };
  // Each nested band occupies its own spherical radial interval even during compound rotation.
  const rings=[29.2,21.8,14.8].map((r,i)=>{
    const thickness=i===2?1.12:1.55, n=32-i*8;
    return rotating('orbit-'+i,[field([-r-2,-r-2,-2],[r+2,r+2,2],(x,y,z)=>{
      const radial=Math.hypot(x,y), a=Math.atan2(y,x), d=radial-r;
      if(Math.hypot(d,z)>thickness)return;
      const tick=Math.abs(Math.sin(n*a/2))*r/n*2, knot=Math.abs(Math.sin(4*a))*r/4;
      if(knot<.8&&z!==0)return 'foil';
      if(tick<.55&&z!==0)return 'foil';
      if(Math.abs(d)>.85)return 'brass';
      return i===1?'silver':'gold';
    })],mount([.37,1.04,-.72][i],[.2,-.7,.85][i],[.95,-1.35,1.75][i],[0,2.1,4.2][i],
      {axis:[0,1.05,2.2][i],speed:[.62,-.88,1.15][i],phase:[0,1.9,3.7][i]}));
  });
  const core=mount(.18,.24,-.58);
  return [...rings,rotating('sidereal-core',[field([-9,-9,-9],[9,9,9],(x,y,z)=>{
    const r=Math.hypot(x,y/.96,z);
    if(r>8.8)return;
    const a=Math.atan2(z,x), spiral=Math.sin(3*a-.55*r+.3*y);
    if((x*x+z*z)%13===0&&Math.abs(y)<=2)return 'star';
    if(r>5&&spiral>.83&&Math.abs(y-1.6*Math.sin(2*a))<2)return 'foil';
    if(spiral>.34&&Math.abs(y)<4)return 'nebula';
    return 'abyss';
  })],core),rotating('sidereal-haze',[field([-13,-12,-13],[13,12,13],(x,y,z)=>{
    const r=Math.hypot(x,y*1.065,z);
    if(r<10.9||r>12.4||Math.hypot(Math.abs(x)+.5,Math.abs(y)+.5,Math.abs(z)+.5)>13.05)return;
    if(Math.max(Math.abs(x),Math.abs(y),Math.abs(z))>12)return 'nebula';
    return Math.sin(.5*x+.7*z)>0?'nebula':'haze-blue';
  })],core,true),rotating('sidereal-satellites',[field([-37,-37,-2],[37,37,2],(x,y,z)=>{
    const a=Math.atan2(y,x), d=Math.hypot(x,y)-35.2;
    if(Math.hypot(d,z)>1.16)return;
    const star=Math.abs(Math.sin(4.5*(a<0?a+tau:a)))*35.2/4.5<1.15;
    return star?'star':Math.cos(3*a)>.55?'nebula':'abyss';
  })],mount(.91,.54,-.52))];
}

function ruby():ItemPart[] {
  const {field,piece}=jewel;
  const light='necklace-silver-light', shadow='necklace-silver-shadow';
  const cells=new Map<string,string>();
  const key=([x,y,z]:V3)=>[x,y,z].join(',');
  const mark=(p:V3,color:string)=>cells.set(key(p),color);

  // Rasterise a smooth closed or open Catmull-Rom curve with face-connected steps.
  // Arc distance controls the pearl-like links independently of the local curve's slope.
  function trace(knots:V3[],closed=false){
    const count=knots.length, nodes:{p:V3;distance:number}[]=[];
    const at=(i:number)=>knots[closed?(i+count)%count:Math.min(count-1,Math.max(0,i))];
    let last=knots[0], distance=0;
    let cell:[number,number,number]=[...knots[0]];
    nodes.push({p:[...cell],distance});
    for(let i=0;i<(closed?count:count-1);i++){
      const a=at(i-1),b=at(i),c=at(i+1),d=at(i+2);
      for(let j=1;j<=24;j++){
        const t=j/24,t2=t*t,t3=t2*t;
        const p=[0,1,2].map(k=>.5*(2*b[k]+(c[k]-a[k])*t+
          (2*a[k]-5*b[k]+4*c[k]-d[k])*t2+(3*b[k]-a[k]-3*c[k]+d[k])*t3)) as unknown as V3;
        distance+=Math.hypot(p[0]-last[0],p[1]-last[1],p[2]-last[2]);
        last=p;
        const target=p.map(Math.round);
        // Simultaneous diagonal steps are joined by one-cell intermediate faces.
        for(const k of [0,1,2].sort((a,b)=>Math.abs(p[b]-cell[b])-Math.abs(p[a]-cell[a]))){
          while(cell[k]!==target[k]){
            cell[k]+=Math.sign(target[k]-cell[k]);
            nodes.push({p:[...cell],distance});
          }
        }
      }
    }
    return {nodes,length:distance};
  }
  const silverPath=(knots:V3[],closed=false,color=light)=>{
    for(const {p} of trace(knots,closed).nodes)mark(p,color);
  };

  // The oval ruby has a broad table, bevelled shoulders and a narrower pavilion.
  for(let z=-16;z<=-12;z++)for(let y=2;y<=14;y++)for(let x=-5;x<=5;x++){
    const ax=Math.abs(x)/5.05, ay=Math.abs(y-8)/6.45;
    const cut=Math.max(ax,ay,.72*(ax+ay));
    const radius=[.66,.88,1,.88,.65][z+16];
    if(cut>radius)continue;
    const highlight=z<=-15&&x<=-1&&x>=-3&&y>=10&&y<=12;
    mark([x,y,z],highlight?'ruby-light':cut>.82||z===-12?'ruby-deep':'ruby-red');
  }
  // Open silver basket, with a tapered point and a narrow scalloped gallery at the back.
  silverPath([[0,0,-14],[-3,2,-14],[-5,4,-13],[-6,8,-13],[-5,12,-13],[-3,15,-13],
    [0,16,-13],[3,15,-13],[5,12,-13],[6,8,-13],[5,4,-13],[3,2,-14]],true,shadow);
  for(const side of [-1,1]){
    const mirrored=(points:V3[])=>points.map(([x,y,z])=>[side*x,y,z] as V3);
    // The lower leaf and upper scrolls branch off the rim, leaving real open spaces.
    silverPath(mirrored([[0,0,-14],[2,1,-15],[4,3,-15],[5,5,-14],[5,7,-13]]));
    silverPath(mirrored([[1,16,-13],[3,17,-14],[5,15,-14],[4,13,-15],[3,14,-15]]));
    silverPath(mirrored([[3,2,-14],[2,3,-15],[1,3,-15]]),false,shadow);
    // Four narrow claws wrap each side of the solid gem.
    for(const y of [5,11]){
      silverPath(mirrored([[5,y,-13],[5,y,-15],[4,y,-16]]));
    }
  }
  // The lower leaf has a small flat contact on the underside at y=0.
  mark([-1,0,-14],shadow); mark([1,0,-14],shadow);
  // An upright, open pear-shaped bail links the pendant and the necklace.
  silverPath([[0,16,-13],[-1,18,-13],[-2,20,-13],[0,22,-13],
    [2,20,-13],[1,18,-13]],true);

  // The long chain first rises in a V, then folds backwards and undulates through
  // an asymmetric S at its upper end. The return side has a different arc and depth.
  const chainControls:V3[]=[
    [0,21,-13],[-8,28,-12],[-16,36,-8],[-19,44,-2],[-15,47,6],
    [-10,45,11],[-5,42,15],[1,43,16],[5,49,14],[10,52,10],
    [16,48,6],[19,40,0],[17,33,-6],[10,27,-10]
  ];
  const chain=trace(chainControls,true);
  const beadCount=Math.round(chain.length/3.55), spacing=chain.length/beadCount;
  const centres=new Map<number,{index:number;error:number}>();
  for(const [index,node] of chain.nodes.entries()){
    const cycle=node.distance/spacing, bead=Math.floor(cycle)%beadCount, phase=cycle-Math.floor(cycle);
    mark(node.p,phase<.68?light:shadow);
    const error=Math.abs(phase-.34);
    const previous=centres.get(bead);
    if(!previous||error<previous.error)centres.set(bead,{index,error});
  }
  // Small faceted silver grains alternate with one-cell necks. Each grain has a
  // second cell across its tangent, with alternating orientation like a linked chain.
  for(const [bead,{index}] of centres){
    const p=chain.nodes[index].p, before=chain.nodes[(index+chain.nodes.length-1)%chain.nodes.length].p,
      after=chain.nodes[(index+1)%chain.nodes.length].p;
    const axes=[0,1,2].sort((a,b)=>Math.abs(after[a]-before[a])-Math.abs(after[b]-before[b]));
    const axis=axes[bead%2], offset=bead%4<2?1:-1;
    const grain:[number,number,number]=[...p];
    grain[axis]+=offset;
    mark(grain,light);
    mark(p,light);
  }
  return [piece('ruby-setting',[field([-22,0,-18],[22,54,18],(x,y,z)=>cells.get(key([x,y,z])))])];
}

function clipper():ItemPart[] {
  const {field,wire,twig,piece}=jewel;
  const s:Shape[]=[];
  const breadth=(x:number,y:number)=>8.6*(1-(Math.abs(x)/36)**2)*(.52+.48*(y-9)/11);
  const deck=(x:number)=>20+3*(Math.abs(x)/35)**2;
  s.push(field([-33,0,-12],[33,5,12],(x,y,z)=>{
    if(Math.abs(x)+Math.abs(z)>43)return;
    if(y===0||y===4||y===5)return 'walnut';
    if(y===3&&(Math.abs(x)>30||Math.abs(z)>10))return 'oil';
    if(y===2&&Math.abs(x)<=11&&z===-12)return Math.abs(x)===11?'brass':'gold';
    return 'wood';
  }));
  for(const x of [-18,18])s.push(field([x-3,5,-4],[x+3,11,4],(xx,y,z)=>
    Math.abs(xx-x)+Math.abs(z)<=6?'brass':undefined));
  s.push(field([-35,9,-10],[35,24,10],(x,y,z)=>{
    const b=breadth(x,y), d=deck(x);
    if(Math.abs(z)>b||y>d)return;
    if(y>d-1.6)return 'foil';
    if(y> d-4&&Math.abs(z)>b-1.1)return x%5===0?'brass':'gold';
    if(y>=14&&y<=16&&Math.abs(z)>b-1.2&&Math.abs(x)%6<=1)return 'gold-shadow';
    if(y===12||y===18)return 'brass';
    return 'gold';
  }));
  // Sterncastle with pilasters, pierced galleries and gilded railings.
  s.push(field([-30,20,-6],[-20,29,6],(x,y,z)=>{
    if(y<=23||y===28||y===29)return y===29?'foil':'gold';
    if(Math.abs(z)>=5||x===-30||x===-20)return y===24||y===27||x%3===0?'brass':undefined;
    return;
  }));
  for(const [x,top] of [[-19,43],[0,51],[19,45]]){
    s.push(wire([x,19,0],[x,top+1,0],1.3,'brass'),twig([x,top,0],[x+7,top+2,0],1.45,.7,'foil'));
    const tiers=[[24,9,9],[35,7,8],[top-7,5,6]];
    for(const [base,wide,h] of tiers){
      s.push(field([x-wide,base,-7],[x+wide,base+h,1],(xx,y,z)=>{
        const t=(xx-x)/wide,v=(y-base)/h, belly=-4.7*(1-t*t)*Math.sin(Math.PI*v);
        if(Math.abs(t)>1-.13*v||v<.15*(1-t*t)||Math.abs(z-belly)>1.05)return;
        if(Math.abs(t)>.83||v>.84)return 'gold';
        return z<belly?'foil':'gold';
      }),wire([x-wide,base+h,0],[x+wide,base+h,0],1.1,'gold'));
      if(base===24)s.push(wire([x-wide,base,0],[x+wide,base,0],.9,'brass'));
    }
    for(const d of [-1,1]){
      s.push(wire([x,top-2,0],[x-9,21,d*5],1,'brass'),
        wire([x,top-9,0],[x+8,21,d*5],.95,'gold'));
    }
  }
  s.push(wire([-30,25,0],[-19,43,0],1,'gold'),
    twig([26,23,0],[37,31,0],1.4,.78,'foil'),wire([19,45,0],[36,30,0],1,'gold'));
  return [piece('gold-clipper',s)];
}

function jadeSeal():ItemPart[] {
  const {field,bead,wire,twig,piece}=jewel;
  const s:Shape[]=[field([-20,0,-17],[20,18,17],(x,y,z)=>{
    const edge=Math.max(Math.abs(x)-3,Math.abs(z));
    const size=y<=3?17:y>=16?15:16;
    if(edge>size||Math.abs(x)+Math.abs(z)>size+16)return;
    if(y===3||y===4||y===15||y===17||y===18)return 'nephrite';
    const wall=edge>=size-1;
    const along=Math.abs(x)>=Math.abs(z)+3?z:x;
    const k=(along+36)%8;
    if(wall&&y>=6&&y<=14&&(y===6||y===14||k===0||k<=4&&y===10||k===4&&y>=10))return 'vein';
    return Math.sin(.22*x+.35*z+.13*y)>.82?'jade-light':'jade';
  })];
  // Rising dragon coil with scalloped scale ridges following its back.
  for(let i=0;i<=48;i++){
    const a=i*.126,r=14-i*.16, y=19+i*.22;
    const p:V3=[r*Math.cos(a),y,r*.77*Math.sin(a)];
    s.push(bead(p,[3.9,3.6,3.6],i%4===0?'jade-light':'jade'));
    if(i%3===0)s.push(bead([p[0],y+3,p[2]],[1.5,1.7,1.5],'vein'));
  }
  s.push(bead([7,31,-3],[6.2,5.3,5.6],'jade'),bead([7,28,-9],[5.2,3.1,3.7],'nephrite'),
    bead([7,31,-9],[4.6,2.9,3.4],'jade-light'));
  for(const d of [-1,1]){
    const x=7+d*3.2;
    s.push(bead([x,32,-8],[1.5,1.3,1.1],'nephrite'),bead([x,32,-9],[.85,.85,.85],'foil'),
      twig([x,34,-1],[x+d*3,40,3],1.6,.85,'vein'),
      wire([x+d*3,39,3],[x+d*4,42,1],1,'vein'),
      twig([x,29,-10],[x+d*6,27,-13],1.05,.78,'jade-light'),
      wire([x+d*6,27,-13],[x+d*7,30,-12],1,'vein'));
  }
  for(const [x,z] of [[-10,5],[8,8],[-7,-8],[11,-5]]){
    s.push(wire([x,22,z],[x,18,z],2.2,'jade'));
    for(let j=-1;j<=1;j++)s.push(twig([x+j*1.5,19,z],[x+j*2,17,z-3],1.15,.8,'vein'));
  }
  s.push(wire([13,24,5],[21,22,1],1.4,'silk'),wire([21,22,1],[23,15,-2],1.5,'silk'),
    bead([23,15,-2],[2.2,2,2.2],'brass'),bead([23,12,-2],[2,2.7,2],'silk'));
  for(let i=0;i<7;i++)s.push(wire([23+(i-3)*.55,12,-2],[20+i,2+i%3,-3+i%3],.95,i%2?'silk':'foil'));
  return [piece('dragon-seal',s)];
}

function amber():ItemPart[] {
  const {field,bead,wire,piece}=jewel;
  const plate=field([-20,0,-12],[20,3,12],(x,y,z)=>{
    if(Math.abs(x)+Math.abs(z)>30)return;
    if(y===2&&(Math.abs(x)>=19||Math.abs(z)>=11))return 'brass';
    return 'ebony';
  });
  const base:Shape[]=[plate];
  for(const x of [-7,7])for(const z of [-6,6]){
    base.push(wire([x,3,z],[x,12,z],1.15,'brass'),bead([x,12,z],[2.2,1.6,2.2],'gold'));
  }
  const insect:Shape[]=[
    bead([0,17,0],[2.5,5.5,1.8],'insect'),bead([0,23,0],[3,2.8,2],'insect'),
    bead([0,27,0],[2,2,1.7],'insect'),
    field([-2,14,-2],[2,20,2],(x,y,z)=>Math.abs(x)+Math.abs(z)<=2.7&&y%2===0?'wing':undefined)
  ];
  for(const d of [-1,1]){
    insect.push(wire([d,27,0],[d*4,30,0],.9,'insect'),wire([d*4,30,0],[d*6,29,1],.9,'wing'));
    const side=d<0?[-10,-1]:[1,10];
    insect.push(field([side[0],15,-2],[side[1],27,1],(x,y,z)=>{
      const dx=Math.abs(x),v=y-22;
      if(dx<1||dx>10||Math.abs(v-0.18*dx)>5.3-.39*dx||Math.abs(z+.10*dx)>.78)return;
      if(dx>=8||Math.abs(v-0.18*dx)>4.3-.39*dx||Math.abs(v+.42*dx)<.7||Math.abs(v-.75*dx)<.65)return 'insect';
      return 'wing';
    }));
    for(let j=0;j<3;j++){
      const y=19+j*2;
      insect.push(wire([d*2,y,0],[d*5,y-2,-1],.95,'insect'),
        wire([d*5,y-2,-1],[d*(7+j),y-5,0],.9,'wing'));
    }
  }
  // Faceted resin volume. Only its skin is drawn so the inclusion shows through the stone.
  const envelope=(x:number,y:number,z:number)=>{
    const h=y-20;
    return y>=5&&y<=36&&Math.abs(x+.12*h)+.23*Math.abs(h)+.40*Math.abs(z)<=23.5&&
      Math.abs(z+.06*x-.04*h)<=15.5&&Math.abs(h-.12*x)+.32*Math.abs(z)<=21;
  };
  const shell=field([-24,5,-18],[24,36,18],(x,y,z)=>{
    if(!envelope(x,y,z))return;
    // Four individual neck openings in the underside; the wider pin heads lock into the resin above.
    if(y<=7&&Math.hypot(Math.abs(x)-7,Math.abs(z)-6)<=5.2)return;
    if(y>=8&&y<=33&&envelope(x+2,y,z)&&envelope(x-2,y,z)&&envelope(x,y+2,z)&&
      envelope(x,y-2,z)&&envelope(x,y,z+2)&&envelope(x,y,z-2))return;
    return 'amber';
  });
  return [piece('amber-inclusion',[...base,...insect]),piece('amber-stone',[shell],{crystal:true})];
}

function agarCasket():ItemPart[] {
  const s:Shape[]=[bevel([-14,0,-8],[14,9,8],1.4,'walnut'),box(metres([-12,3,-6]),metres([12,11,6]),null)];
  for(const x of [-8,0,8])s.push(bevel([x-3,3,-4],[x+3,8,4],1.2,'wood'),wire([x-2,8,-3],[x+1,8,3],.68,'oil'));
  for(const side of [-8,8])s.push(relief(metres([-12,2,side]),metres([12,7,side]),[0,1],
    (xx,yy)=>{const x=Math.abs(Math.round(xx/u))%6,y=Math.round(yy/u);return y===2||y===-2||x===0||(y===0&&x<=3)||(x===3&&y>=0);},paint('oil')));
  for(const x of [-13,13])for(const z of [-7,7])s.push(bevel([x-1,1,z-1],[x+1,3,z+1],.6,'brass'));
  // Hinge along the rear rim. Open the front enough to read the billets and pierced cloud lattice.
  s.push(solid([-14,9,-8],[14,16,8],(x,y,z)=>Math.abs(y-(10+(8-z)*.31))<=1 &&
    (Math.abs(x)>11||Math.abs(z)>5||Math.cos(x*.62+z*.58)>.04),'walnut'),
    wire([-13,15,-8],[13,15,-8],.74,'brass'),block([-2,6,-8],[2,8,-8],'brass'),oval([0,6,-9],[1,1,.6],'gold'));
  return [part('agar-casket',s)];
}

// Dimensions below are integer cell centres; the pivot puts the first layer's underside at y=0.
const fine = 1 / 128;
function workshop(unit:number) {
  const m=([x,y,z]:V3):V3=>[x*unit,y*unit,z*unit];
  return {
    field:(a:V3,b:V3,ink:(x:number,y:number,z:number)=>string|undefined):Shape=>({
      kind:'pattern', min:m(a),max:m(b),materialAt:([x,y,z])=>{
        const color=ink(x/unit,y/unit,z/unit);
        return color && paint(color);
      }}),
    bead:(c:V3,r:V3,color:string)=>ell(m(c),m(r),paint(color)),
    wire:(a:V3,b:V3,r:number,color:string)=>rod(m(a),m(b),r*unit,paint(color)),
    twig:(a:V3,b:V3,r:number,end:number,color:string)=>spike(m(a),m(b),r*unit,end*unit,paint(color)),
    turned:(knots:[number,number][],color:string)=>{
      const radius=curve(knots);
      return lathe(knots[0][0]*unit,knots[knots.length-1][0]*unit,Math.max(...knots.map(k=>k[1]))*unit,
        y=>radius(y/unit)*unit,paint(color));
    },
    piece:(id:string,shapes:Shape[],extra:Omit<ItemPart,'model'>={}):ItemPart=>({
      model:{id,unit,shapes,pedestal:false,role:'interactive',pivot:[0,-unit/2,0]},...extra}),
  };
}
const jewel=workshop(fine), detail=workshop(u);

function royalCrown():ItemPart[] {
  const {field,bead,wire,piece}=jewel;
  const shapes:Shape[]=[];
  // Eight stuffed gores narrow into seams on the dome; the fine nap follows their folds.
  shapes.push(field([-20,0,-20],[20,26,20],(x,y,z)=>{
    const r=Math.hypot(x,z), a=Math.atan2(z,x), fold=Math.cos(8*a);
    const h=8+16*Math.sqrt(Math.max(0,1-(r/(18.2+.9*fold))**2));
    if(r>18.2+.9*fold||y>h+.55*Math.sin(r*.8+fold))return;
    const nap=fold+.27*Math.sin(.98*r+.55*y+2*fold);
    return nap<-.74?'wine':nap<-.1?'velvet':nap<.94?'carmine':'nap';
  }),field([-23,0,-23],[23,22,23],(x,y,z)=>{
    const r=Math.hypot(x,z), a=Math.atan2(z,x);
    const crest=12+4*Math.cos(8*a);
    if(r<18.2||r>21.2+.095*y)return;
    if(y===0||y===8||Math.abs(y-crest)<1)return 'lunar-platinum';
    if(y<8){
      // Four-point stars repeat in arc length along the enamel between the rolled edges.
      const along=Math.abs(Math.sin(8*a))*21/8, across=Math.abs(y-4);
      if(along<.53&&across<=2.6||along<1.85&&across===0)return 'lunar-platinum';
      return 'midnight-enamel';
    }
    if(Math.abs(y-10-2.5*Math.cos(16*a))<1.15||Math.abs(Math.sin(4*a))<.12&&y<=crest)return 'silver';
  }));
  for(let i=0;i<32;i++){
    const a=tau*(i+.5)/32;
    shapes.push(bead([21*Math.cos(a),1.8,21*Math.sin(a)],[1.05,1.05,1.05],'ivory'));
  }
  // Each moonstone sits off-centre in the crescent's hollow, against its lower horn.
  for(const side of [-1,1]){
    shapes.push(wire([side*20,11,0],[side*21,21,0],1.35,'silver'),
      field([side*20-6,18,-3],[side*20+6,31,2],(x,y,z)=>{
        const dx=side*x-20,dy=y-24;
        const moon=Math.hypot(dx,dy)<5.6&&Math.hypot(dx+2.6,dy-1.5)>4.4;
        if(moon&&Math.abs(z)<=1.5)return z<0?'lunar-platinum':'silver';
        if(Math.abs(dx-2)+Math.abs(y-30)<=2&&z===0)return 'lunar-platinum';
        const cut=Math.abs(dx+1)+.72*Math.abs(dy)-.20*z;
        if(cut<=3.2&&Math.abs(z+1)<=2)return z===-3?'moonstone-flash':dx+dy>0?'moonstone':'sapphire';
      }));
  }
  // Opaque settings and faceted stones share a voxel grid, so their buried contact faces disappear.
  for(const [cx,cy,back,r] of [[0,16,-22,3.5],[-13,8,-18,2.6],[13,8,-18,2.6]]){
    const sun=cx===0;
    shapes.push(field([cx-r-5,cy-r-5,back-3],[cx+r+5,cy+r+5,back+4],(x,y,z)=>{
      const dx=x-cx,dy=y-cy,d=Math.hypot(dx,dy),a=Math.atan2(dy,dx);
      const ray=sun&&d<=r+5&&Math.abs(Math.sin(a-Math.round(a/(tau/12))*(tau/12)))*d<=1.05;
      if(z>=back){
        if(d<=r+1.4||ray)return sun?(z===back?'foil':'gold'):'lunar-platinum';
        return;
      }
      const cut=r-(back-z-1)*.66;
      if(Math.max(Math.abs(dx),Math.abs(dy)*.88,(Math.abs(dx)+Math.abs(dy)*.88)*.71)>cut)return;
      const table=z===back-3, bright=dx-dy<0;
      if(sun)return table&&dx===0&&dy===0?'ember':table?'sunstone-flash':bright?'ruby':'garnet';
      return table?'sapphire-flash':bright?'sapphire':'abyss';
    }));
  }
  return [piece('royal-crown',shapes)];
}

function southSeaPearl():ItemPart[]{
  const {field,wire,bead,piece}=jewel;
  const shell:Shape[]=[];
  const angle=62*Math.PI/180, hingeY=5, hingeZ=14;
  for(const upper of [false,true]){
    const cos=upper?Math.cos(angle):1, sin=upper?Math.sin(angle):0;
    shell.push(field([-24,0,-22],[24,38,18],(x,y,z)=>{
      // Both valves point towards -Z from one hinge. Rotate the upper valve in its own plane.
      const forward=hingeZ-z, rise=y-hingeY;
      const along=forward*cos+rise*sin, normal=rise*cos-forward*sin;
      if(along<0)return;
      const lateral=x+.5; // An even, 48-cell spread across the hinge.
      const theta=Math.atan2(lateral,along+2), rib=(1+Math.cos(32*theta))/2;
      const fan=Math.hypot(lateral/23.9,(along-17)/17);
      const lip=.956+.074*rib;
      if(fan>lip||Math.abs(lateral)>2.7+1.57*along)return;
      const bowl=3.2*Math.max(0,1-fan*fan);
      const relief=Math.min(1,along/10)*rib**1.6;
      const outward=(upper?normal:-normal)-bowl;
      if(outward<-.85+.55*relief||outward>1.3+1.4*relief)return;
      if(fan>lip-.052)return rib>.5?'ivory':'shell-biscuit';
      if(outward>.18+.6*relief)return rib>.54?'shell-cream':'shell-biscuit';
      const band=Math.sin(.43*along+.21*x+1.7*relief);
      return band>.56?'nacre-rose':band<-.60?'nacre-sea':'ivory';
    }));
  }
  // Paired hinge ears widen behind the fan; a ribbed ligament ties both valves to their axis.
  shell.push(field([-13,3,10],[13,7,18],(x,y,z)=>{
    const width=13-.8*(18-z);
    if(Math.abs(x)>width||Math.abs(y-5)>(z<15?1:1.6))return;
    return z>=16?'shell-biscuit':'shell-cream';
  }),wire([-7,5,14],[7,5,14],1.6,'shell-biscuit'));
  for(const x of [-5,-2,1,4])shell.push(bead([x,5,14],[1,2,2],'ivory'));
  // Low swept gold prongs rise from the bottom valve to the pearl's lower hemisphere.
  for(let i=0;i<4;i++){
    const a=tau*i/4+.65, dx=Math.cos(a), dz=Math.sin(a);
    shell.push(wire([dx*5,2,-4+dz*5],[dx*3,4,-4+dz*3],.96,'gold'),
      wire([dx*3,4,-4+dz*3],[dx*4.6,7,-4+dz*4.6],.96,'foil'));
  }
  const radius=6.25;
  shell.push(field([-7,5,-11],[7,18,3],(x,y,z)=>{
    const dy=y-11,dz=z+4;
    if(x*x+dy*dy+dz*dz>radius*radius)return;
    const lustre=(x*.42+dy*.64-dz*.54)/radius;
    if(lustre>.87)return 'pearl-sheen';
    if(lustre>.48)return 'pearl-teal';
    return Math.sin(.22*x+.27*dy-.16*dz)>.45?'pearl-plum':'pearl-ink';
  }));
  return [piece('pearl-in-shell',shell)];
}

function lotusPorcelain():ItemPart[]{
  const {field,turned,piece}=jewel;
  const profile:[number,number][]=[[6,8],[8,9],[10,8],[16,10],[24,14],[33,17],[38,16],[42,10],[44,5],[48,4.7],[49,6.5],[51,6.5]];
  const radius=curve(profile);
  const shapes:Shape[]=[field([-13,0,-13],[13,5,13],(x,y,z)=>{
    const r=Math.hypot(x,z), a=Math.atan2(z,x);
    if(r>12-(y===2?1:0))return;
    if(y===5)return r>8?'rosewood':'walnut';
    if(y===4||((r>8||r<5)&&Math.cos(6*a+y*.5)>(y<2?.3:-.2)))return y===4?'rosewood':'walnut';
  }),turned(profile,'porcelain'),
  field([-17,6,-17],[17,51,17],(x,y,z)=>{
    const r=Math.hypot(x,z),a=Math.atan2(z,x);
    if(r>radius(y)||r<radius(y)-1.6)return;
    if([9,14,36,42,49].includes(y))return 'cobalt';
    if(y<14)return Math.abs(y-11.5-1.3*Math.sin(a*12))<.85?'cobalt-wash':undefined;
    if(y>36&&y<42){
      const scallop=40.6-3.2*Math.cos(a*5)**4;
      if(Math.abs(y-scallop)<.85)return 'cobalt';
      if(Math.abs(y-scallop-1.4)<.7)return 'cobalt-wash';
    }
    // Curling stem carries five lotus sprays. Each has a central petal, two wings and a calyx.
    const phase=a*5, petalX=Math.atan2(Math.sin(phase),Math.cos(phase))*2.85;
    const ax=Math.abs(petalX),dy=y-27;
    if(Math.abs(y-22-3.3*Math.sin(phase))<1)return 'cobalt';
    if((ax/1.65)**2+((dy-2.8)/3.6)**2<=1||
       ((ax-2.3-.32*dy)/1.7)**2+((dy-1.5)/2.8)**2<=1)return dy>4?'cobalt-wash':'cobalt';
    if(Math.abs(dy+1.2+ax*.22)<.9&&ax<4.6||Math.abs(petalX)<.85&&y>=22&&y<=26)return 'cobalt';
    if(((ax-6)/2.1)**2+((y-20-.65*(ax-6))/1.5)**2<1)return 'cobalt-wash';
  }),cyl(1,[0,49*fine,0],3.2*fine,3*fine,null)];
  return [piece('lotus-porcelain',shapes)];
}

function giltCandelabrum():ItemPart[]{
  const {field,turned,wire,bead,piece}=jewel;
  const s:Shape[]=[turned([[0,11],[1,12],[2,12],[3,9],[4,10],[6,7],[8,5],[9,5],[11,2.8],
    [16,2],[19,4],[21,4.8],[23,2.4],[29,1.7],[33,3.4],[35,2.6]],'gold'),
    field([-11,2,-11],[11,7,11],(x,y,z)=>{
      const a=Math.atan2(z,x),r=Math.hypot(x,z);
      if(Math.abs(r-(12.5-y+.65*Math.cos(12*a)))<1)return y%3?'brass':'foil';
    })];
  for(const d of [-1,1]){
    const sweep:V3[]=[[d,22,0],[4*d,23,0],[7*d,21,0],[10*d,19,0],
      [14*d,19,0],[17*d,21,0],[18*d,25,0],[17*d,29,0],[17*d,32,0]];
    for(let i=1;i<sweep.length;i++)s.push(wire(sweep[i-1],sweep[i],i<4?1.5:1.25,'gold'));
    s.push(wire([7*d,21,0],[9*d,24,0],1,'brass'),bead([9*d,24,0],[1.3,1.7,1.2],'foil'));
  }
  for(const [cx,base,wick] of [[-17,31,46],[0,35,52],[17,31,43]]){
    s.push(field([cx-6,base-1,-6],[cx+6,base+5,6],(x,y,z)=>{
      const dx=x-cx,h=y-base,r=Math.hypot(dx,z),a=Math.atan2(z,dx);
      if(h<=3&&r<=2.1+(h+1)*.85)return h===0?'brass':'gold';
      if(r<=5.7&&r>=2.8&&Math.abs(h-(2+(r-3)*.8+Math.cos(6*a)))<1.1)return 'foil';
    }),field([cx-3,base+3,-3],[cx+3,wick,3],(x,y,z)=>{
      const dx=x-cx,r=Math.hypot(dx,z),a=Math.atan2(z,dx);
      if(y>=wick-3&&dx===0&&z===0)return 'insect';
      const lip=wick-3+.8*Math.sin(2*a+.5)+.55*Math.cos(3*a);
      if(r<=2.35&&y<=lip)return 'candle';
      const flow=Math.max(0,Math.cos(3*a+cx))**5;
      if(r<=3.1&&y>=lip-1-flow*5&&y<=Math.min(lip,wick-3))return 'tallow';
    }));
  }
  return [piece('gilt-candelabrum',s)];
}

function platedDumbbell():ItemPart[]{
  const inside=(x:number,y:number,z:number)=>{
    const ax=Math.abs(x),dy=Math.abs(y-6),dz=Math.abs(z);
    const radius=ax===16||ax===8?5.4:6.4;
    return ax>=8&&ax<=16&&dy<=radius&&dy*.5+dz*.866<=radius;
  };
  // A plate exists only on the six-neighbour boundary of the silver casting.
  const dirs:V3[]=[[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
  const weights=detail.field([-16,0,-8],[16,12,8],(x,y,z)=>{
    if(!inside(x,y,z))return;
    if(!dirs.some(([i,j,k])=>!inside(x+i,y+j,z+k)))return 'plate-silver';
    const end=Math.abs(x)===16,side=Math.sign(x),dy=y-6;
    const flake=end&&(Math.abs(dy+.62*z-1.7*side)<1.9||z*side>2&&dy<2);
    const scrape=(z<-2||y>9)&&Math.abs(dy-.75*(Math.abs(x)-10)+1.3*side)<2.2;
    const nick=Math.abs(x)>12&&dy+side*z>6;
    return flake||scrape||nick?'plate-silver':Math.abs(x)===9?'brass':'gold';
  });
  const handle=detail.field([-7,3,-3],[7,9,3],(x,y,z)=>{
    const r=Math.hypot(y-6,z);
    if(Math.abs(x)>=6&&r<=2.5)return 'brass';
    if(r<=1.85)return 'ebony';
    if(r<=2.35&&Math.cos(2.2*x+Math.atan2(z,y-6))>-.45)return 'rubber';
  });
  return [detail.piece('plated-dumbbell',[weights,handle])];
}

function preciousCoral():ItemPart[]{
  const {wire,twig,bead,field,piece}=detail;
  const s:Shape[]=[];
  const bough=(points:V3[],radii:number[])=>{
    for(let i=1;i<points.length;i++){
      const pigment=radii[i-1]>=2.4?'coral-oxblood':radii[i-1]>=1.7?'coral-brick':'coral';
      s.push(twig(points[i-1],points[i],radii[i-1],radii[i],pigment),
        bead(points[i],[radii[i],radii[i],radii[i]],i===points.length-1?'coral-tip':pigment));
    }
  };
  bough([[0,0,0],[-1,5,0],[1,10,0],[0,15,1],[3,20,2],[2,25,3]],[2.9,2.5,2,1.7,1.35,1]);
  bough([[-1,6,0],[-5,9,-1],[-8,12,-1],[-9,17,-2],[-12,20,-2]],[2.1,1.8,1.5,1.2,1]);
  bough([[-8,12,-1],[-11,13,1],[-12,16,2]],[1.4,1.2,1]);
  bough([[-9,17,-2],[-8,21,-3],[-9,23,-3]],[1.3,1.1,1]);
  bough([[0,10,0],[4,12,-2],[8,13,-3],[10,17,-3],[12,19,-4]],[1.9,1.7,1.45,1.2,1]);
  bough([[8,13,-3],[11,13,-1],[12,15,0]],[1.4,1.1,1]);
  bough([[1,16,1],[-2,18,3],[-4,22,3],[-4,24,4]],[1.5,1.3,1.1,1]);
  bough([[3,20,2],[6,22,4],[7,25,4]],[1.3,1.2,1]);
  for(const [x,y,z] of [[-5,9,-1],[10,17,-3],[-1,5,0],[0,16,1],[-9,19,-2],[3,23,3]]){
    s.push(wire([x,y,z],[x+1,y+1,z-1],1,'coral'),bead([x+1,y+1,z-1],[1,1.25,1],'coral-tip'));
  }
  s.push(field([-3,0,-3],[3,2,3],(x,y,z)=>{
    if((x+.25*y)**2+z*z>8.6-y)return;
    if(y===0||y===1&&x-z>0)return 'coral-cut';
  }),box([-4*u,-4*u,-4*u],[4*u,-u,4*u],null));
  return [piece('precious-coral',s)];
}

// The last five are fixed assemblies. Sampling material and silhouette together leaves one
// owner per cell, including where relief, fittings and the underlying shell meet.
function benchPiece(id:string,shape:Shape,unit:number,cx:number,cz:number):ItemPart[]{
  return [{model:{id,unit,shapes:[shape],pedestal:false,role:'interactive',pivot:[cx*unit,-unit/2,cz*unit]}}];
}
function captainGlass():ItemPart[] {
  const barrel=jewel.field([-27,0,-18],[27,21,18],(x,y,z)=>{
    const axial=-.9063*x-.4226*z, side=-.4226*x+.9063*z;
    const up=y-8-.15*axial, r=Math.hypot(up,side);
    if(Math.abs(axial)>25.5)return;
    const collar=Math.abs(axial+13)<1.4 || Math.abs(axial+2)<1.3 || Math.abs(axial-13)<1.4;
    const grip=axial>=-2 && axial<=13;
    let radius=axial< -13?2.5:axial< -2?3.3:axial<=13?4.6:5.2;
    if(collar)radius+=.9;
    const objective=axial>22, eyepiece=axial< -22;
    if(objective)radius=6.2;
    if(eyepiece)radius=3.5;
    if(r<=radius){
      if((axial>24 || axial< -24) && r<=radius-1){
        if(up>0 && Math.abs(side+.65*up+1)<.9)return 'moonstone-flash';
        return side+up>1.4?'sapphire':'abyss';
      }
      if(grip && !collar){
        if(up<0 && side< -2 && Math.abs(up-side*.48)<.8)
          return Math.round(axial)%4===0?'foil':'rope';
        return 'saddle-leather';
      }
      if(collar || objective || eyepiece)return Math.round(axial)%3===0?'brass':'gold';
      return up>radius*.6?'foil':'gold';
    }
    // Two brass saddle rings, each soldered to its own narrow flared foot.
    if(Math.min(Math.abs(axial+11),Math.abs(axial-10))<=1.2){
      if(up<.6 && r<=(axial<0?4.8:6.1))return 'brass';
      if(up<0 && Math.abs(side)<=(y<=1?3.5:1.2))return y===0?'brass':'gold';
    }
    return;
  });
  return benchPiece('captain-glass',barrel,fine,-.5,-1.5);
}

function divingKnife():ItemPart[] {
  const tip=30, bellyStart=10, spine=7;
  const gripRadius=curve([[-17,2.65],[-14,3.55],[-8,3.15],[-4,2.65]]);
  const body=jewel.field([-21,0,-3],[tip,8,3],(x,y,z)=>{
    if(x>=-2){
      // The belly rises into the straight spine. The final column contains only the tip.
      const edge=Math.round(spine*(Math.max(0,x-bellyStart)/(tip-bellyStart))**2);
      const bevel=y-edge;
      if(bevel<0 || y>spine)return;
      if(bevel===0)return z===0?'honed-steel':undefined;
      if(bevel===1)return z===0 || z===1?'lunar-platinum':undefined;
      return Math.abs(z)<=1?'plate-silver':undefined;
    }
    if(x===-3){
      if(Math.abs(y-4)<=4 && Math.abs(z)<=2 && Math.abs(y-4)+Math.abs(z)<=5)
        return 'plate-silver';
      return;
    }
    if(x>=-18){
      const h=y-3.5;
      if((h/gripRadius(x))**2+(z/3.3)**2>1)return;
      if(x<=-17)return 'titanium';
      return (x+Math.floor(y/3))%4===0?'ebony':'rubber';
    }
    if(z===0 && Math.abs(Math.hypot((x+20)/1.5,(y-2.5)/1.9)-1)<.55)
      return 'rescue-orange';
    return;
  });
  return benchPiece('titanium-knife',body,fine,4.5,0);
}

// Distance to a short engraved line, in the two coordinates of its work plane.
function lineDistance(x:number,y:number,ax:number,ay:number,bx:number,by:number){
  const dx=bx-ax, dy=by-ay;
  const t=Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/(dx*dx+dy*dy)));
  return Math.hypot(x-ax-t*dx,y-ay-t*dy);
}
function crewWatch():ItemPart[] {
  const angle=70*Math.PI/180, c=Math.cos(angle), s=Math.sin(angle);
  const links=[[-2,-12,0],[-5,-14,.75],[-8,-16,.15],[-11,-17,.28],[-14,-16,-.55]] as const;
  const watch=jewel.field([-17,0,-20],[14,25,16],(x,y,z)=>{
    const faceZ=z-4, r=Math.hypot(x,faceZ);
    // Three knuckles flank a continuous hinge pin. The lid has its own raised inner lip.
    if(Math.hypot(x-10,y-3)<1.8 && Math.abs(faceZ)<=4)
      return faceZ%3===0?'brass':'gold';
    const along=(10-x)*c+(y-3)*s, normal=(x-10)*s+(y-3)*c;
    const lidR=Math.hypot(along-9.5,faceZ);
    const emboss=Math.abs(lidR-6.8)<.65 || Math.abs(lidR-3.7)<.55;
    if(lidR<=10 && normal>=(lidR>8.7 || emboss?-1.55:-1) && normal<=(lidR>8.7?1.55:1)){
      if(normal<0 && emboss)return 'foil';
      return lidR>8.7?'gold':'brass';
    }
    if(r<=10.6 && y<=(r>9?3:2) && (y>0 || r<9.5)){
      if(y<2 || r>9)return y===1?'brass':'gold';
      const tick=Math.abs(Math.sin(6*Math.atan2(x,faceZ)))*r;
      if(r>7.2 && tick<3.2)return 'ebony';
      const seconds=Math.hypot(x,faceZ-4.6);
      if(Math.abs(seconds-2.1)<.5)return 'brass';
      if(seconds<2 && x===0)return 'ebony';
      return 'ivory';
    }
    if(y===3 && r<=8){
      if(r<1)return 'gold';
      if(lineDistance(x,faceZ,0,0,-5.8,-3)<.65 || lineDistance(x,faceZ,0,0,4,-4)<.72)return 'midnight-enamel';
    }
    if(Math.abs(x)<=1.5 && z>=-9 && z<=-6 && Math.abs(y-2)<=1)
      return z===-8?'foil':'brass';
    if(Math.abs(y-1)<=1 && Math.abs(Math.hypot(x/2.7,(z+10)/2.2)-1)<.38)return 'gold';
    for(const [cx,cz,a] of links){
      const dx=x-cx,dz=z-cz, along=dx*Math.cos(a)+dz*Math.sin(a), across=dz*Math.cos(a)-dx*Math.sin(a);
      if(y<=1 && Math.abs(Math.hypot(along/2.1,across/1.35)-1)<.51)
        return y===0?'brass':'gold';
    }
    return;
  });
  return benchPiece('crew-pocket-watch',watch,fine,-2.5,-2.5);
}

function controlModule():ItemPart[] {
  const board=jewel.field([-16,0,-4],[16,22,2],(x,y,z)=>{
    const ax=Math.abs(x), ay=Math.abs(y-12);
    const mountingHole=ax===14 && (y===4 || y===19);
    const finger=ax<=10 && x%2===0 && y<=3;
    if(z>=-1 && z<=1){
      if(mountingHole)return;
      if(finger && (z===-1 || y===0))return 'gold';
      if(z===1 && y===18 && x>=-6 && x<=4)return 'porcelain';
      if(z===-1){
        const mountingPad=Math.abs(ax-14)+Math.min(Math.abs(y-4),Math.abs(y-19))===1;
        const sideTrace=ax>=9 && ax<=14 && ay<=4 && y%2===0;
        const endTrace=ax<=4 && x%2===0 && ((y>=4 && y<=5) || (y>=20 && y<=21));
        const elbow=(ax===14 && ay<=5) || (ax>=12 && ax<=14 && ay===5);
        if(mountingPad || sideTrace || endTrace || elbow)return 'gold';
      }
      return z===0 || y===0?'pcb-edge':'pcb-mask';
    }
    if(z===2){
      if((ax===8 || ax===11) && (y===8 || y===12 || y===16))return 'plate-silver';
      return;
    }
    if(z===-4){
      if(ax>5 || ay>4)return;
      if(x>=-4 && x<=-2 && (y===10 || y===14 || x===-3))return 'titanium';
      return 'plate-silver';
    }
    if(ax<=6 && ay<=5)return 'ebony';
    if(z===-2){
      const sidePin=ax>=7 && ax<=8 && ay<=4 && y%2===0;
      const endPin=ax<=4 && x%2===0 && ay>=6 && ay<=7;
      if(sidePin || endPin)return 'foil';
      if(ax>=10 && ax<=13 && (ay===5 || ay===7))
        return ax===10 || ax===13?'plate-silver':'shell-biscuit';
    }
    return;
  });
  return benchPiece('control-module',board,fine,0,-1);
}

function cameraDrone():ItemPart[]{
  const shell='drone-shell', joint='drone-slate', blue='drone-blue', dark='ebony';
  const frame=detail.field([-27,0,-23],[27,16,23],(x,y,z)=>{
    const ax=Math.abs(x), az=Math.abs(z);
    // Forward gimbal: a raised bezel leaves the glass one cell behind the rim.
    const lens=Math.hypot(x,y-5);
    if(z===-14 && lens<=3.5 && lens>=2.35)return shell;
    if(z===-13 && lens<=3.6)return x===-1 && y===6?shell:'drone-lens';
    if(z>=-12 && z<=-7 && lens<=(z===-7?3.3:4.1))return dark;
    if(z>=-10 && z<=-8 && ax<=5 && y>=5 && y<=10 && (ax>=4 || y>=9))return joint;

    const w=6-Math.max(0,az-6)*.55-(y===9 || y===15?1:0);
    if(y>=9 && y<=15 && az<=10 && ax<=w){
      if(y===15 && ((ax===3 && z>=-3 && z<=5) || (ax<=3 && (z===-3 || z===5))))return joint;
      if(y===15 && z===6 && ax<=1)return dark;
      if(z<=-8 && y>=12 && y<=13 && ax<=3 && x%2===0)return dark;
      if(ax>=w-1 && az<=6 && y===12)return blue;
      return y<=10?joint:shell;
    }

    // Mirror the motor mounts; park each propeller across its shaft.
    const dx=ax-17, dz=az-13, motor=Math.hypot(dx,dz);
    if(motor<=1.55 && y>=13 && y<=16)return dark;
    const along=z<0?.80*dx+.60*dz:.60*dx-.80*dz;
    const cross=z<0?-.60*dx+.80*dz:.80*dx+.60*dz;
    const span=Math.abs(along);
    if(y===15 && span<=10 && Math.abs(cross-.12*along)<=(span>8?1:1.55))
      return span>8?joint:dark;
    if(motor<=(y===10?1.9:2.55) && y>=10 && y<=13)return y===12?joint:dark;
    const offset=az-(4+(ax-4)*9/13);
    if(ax>=4 && ax<=17 && Math.abs(offset)<=1.8 && y>=10 && y<=12){
      if(y===12 && z<0 && ax===14 && az===11)return x<0?'drone-port':'drone-starboard';
      if(y===12 && x<0 && z>0 && ax>=11 && ax<=13 && Math.abs(offset)<.7)return 'tallow';
      return ax<=7?joint:ax===9?blue:y===10?joint:shell;
    }
    const footX=8-Math.floor(y/4);
    if(y<=10 && Math.abs(ax-footX)<=1 && Math.abs(az-5)<=(y<=1?2:1))
      return y<=1?dark:joint;
    return;
  });
  return benchPiece('camera-drone',frame,u,0,0);
}

export const COLLECTIBLES:Collectible[]=[
  {id:'heart',name:'海洋之心',grade:'red',inspectScale:1.1,height:76*fine,parts:astrolabe()},
  {id:'ruby',name:'红宝石项链',grade:'red',inspectScale:1.2,height:53*fine,parts:ruby()},
  {id:'clipper',name:'24K金船模摆件',grade:'gold',inspectScale:1,height:53*fine,parts:clipper()},
  {id:'seal',name:'瑞龙玉玺',grade:'gold',inspectScale:1.4,height:44*fine,parts:jadeSeal()},
  {id:'amber',name:'虫珀原石标本',grade:'purple',inspectScale:1.7,height:37*fine,parts:amber()},
  {id:'casket',name:'顶级香木料',grade:'purple',inspectScale:1.2,height:17*u,parts:agarCasket()},
  {id:'crown',name:'日月星辉王冠',grade:'red',inspectScale:1.55,height:32*fine,parts:royalCrown()},
  {id:'pearl',name:'南洋黑珍珠',grade:'gold',inspectScale:1.8,height:27*fine,parts:southSeaPearl()},
  {id:'porcelain',name:'馆藏青花瓷',grade:'purple',inspectScale:1.38,height:52*fine,parts:lotusPorcelain()},
  {id:'candelabrum',name:'鎏金烛台',grade:'purple',inspectScale:1.34,height:53*fine,parts:giltCandelabrum()},
  {id:'dumbbell',name:'船长镀金哑铃',grade:'gold',inspectScale:1.16,height:13*u,parts:platedDumbbell()},
  {id:'coral',name:'红珊瑚枝',grade:'blue',inspectScale:1.37,height:27*u,parts:preciousCoral()},
  {id:'telescope',name:'船长望远镜',grade:'blue',inspectScale:1.75,height:19*fine,parts:captainGlass()},
  {id:'knife',name:'钛合金潜水刀',grade:'white',inspectScale:1.85,height:9*fine,parts:divingKnife()},
  {id:'watch',name:'船员旧怀表',grade:'white',inspectScale:2.25,height:22*fine,parts:crewWatch()},
  {id:'chip',name:'中控芯片',grade:'white',inspectScale:2.3,height:23*fine,parts:controlModule()},
  {id:'drone',name:'专业航拍无人机',grade:'blue',inspectScale:.94,height:17*u,particleRadius:.23,parts:cameraDrone()},
];

export const COLLECTIBLE_BY_ID = Object.fromEntries(
  COLLECTIBLES.map(item => [item.id, item]),
) as Record<ItemId, Collectible>;
