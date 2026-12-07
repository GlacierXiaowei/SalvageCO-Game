import { box, cbox, custom, cyl, ell, lathe, rbox, relief, rod, spike, torus, VOXEL_UNIT, type Shape, type V3, type VoxelModel } from './voxel-shapes.ts';

export type Grade = 'white' | 'blue' | 'purple' | 'gold' | 'red';
export interface ItemPart {
  model: VoxelModel;
  crystal?: boolean;
  // Rotors are authored about their own origin. Tilt the local Z axle before spinning it.
  // `flip` adds a second spin about an in-plane diameter (angle `axis` from local X) for gyroscope-style tumbling.
  rotor?: { height: number; tilt: number; bank: number; speed: number; phase?: number;
    flip?: { axis: number; speed: number; phase: number } };
}
export interface Collectible {
  id: string; name: string; grade: Grade; inspectScale: number; height: number; parts: ItemPart[];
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
  const rot = (tilt:number,bank:number,speed:number,phase=0,flip?:{axis:number;speed:number;phase:number}) =>
    ({height:16.5*u, tilt,bank,speed,phase,flip});
  // Nested armillary rings: radii keep >=0.4 voxel clearance from each other and from the core while tumbling.
  const rings = [14.6,10.9,7.4].map((r,i)=>part('orbit-'+i,[
    torus(2,[0,0,0],r*u,1.03*u,paint(i===1?'silver':'gold')),
    ...loop(32-i*8,(a,k)=>{
      const x=Math.cos(a), y=Math.sin(a), h=k%4===0?1.1:.45;
      return wire([x*(r-h),y*(r-h),0],[x*r,y*r,1],.76,k%4===0?'foil':'brass');
    }),
    ...loop(4,(a)=>oval([Math.cos(a)*r,Math.sin(a)*r,1],[1.1,1.1,.9],'star')),
  ],{rotor:rot([.37,1.04,-.72][i],[.2,-.7,.85][i],[.95,-1.35,1.75][i],[0,2.1,4.2][i],
    {axis:[0,1.05,2.2][i],speed:[.62,-.88,1.15][i],phase:[0,1.9,3.7][i]})}));
  const core = rot(.18,.24,-.58);
  return [...rings,part('sidereal-core',[
    oval([0,0,0],[4.4,4.3,4.4],'abyss'),
    ...loop(19,(a,i)=>oval([4*Math.cos(a),1.8*Math.sin(a*2),4*Math.sin(a)],[.86,.78,.82],i%3?'star':'foil')),
  ],{rotor:core}),part('sidereal-haze',[oval([0,0,0],[6.4,6,6.4],'nebula')],{crystal:true,rotor:core}),
  part('sidereal-satellites',[
    torus(2,[0,0,0],17.6*u,.56*u,paint('nebula'),a=>Math.cos(3*a)>.55),
    ...loop(9,(a,i)=>oval([Math.cos(a)*17.6,Math.sin(a)*17.6,i%3-1],[.85,.85,.85],'star')),
  ],{rotor:rot(.91,.54,-.52)})];
}

function ruby():ItemPart[] {
  const oct=(x:number,z:number)=>Math.max(Math.abs(x),Math.abs(z),(.7071)*(Math.abs(x)+Math.abs(z)));
  return [part('ruby-setting',[
    round([-9,0,-7],[9,3,7],2,'velvet'),bevel([-8,2,-6],[8,3,6],1,'wax'),
    lathe(3*u,6*u,6*u,y=>(4+Math.abs(y/u-4))*u,paint('gold')),
    ...loop(6,a=>taper([4*Math.cos(a),4,4*Math.sin(a)],[7*Math.cos(a),10,7*Math.sin(a)],1.2,.86,'foil')),
    solid([-4,6,-4],[4,13,4],(x,y,z)=>oct(x,z)<=4-Math.abs(y-10)*.6,'ember')
  ]),part('ruby-crown',[solid([-8,5,-8],[8,15,8],(x,y,z)=>oct(x,z)<=8-(y<10?(10-y)*1.24:(y-10)*.70),'ruby')],{crystal:true})];
}

function clipper():ItemPart[] {
  const s:Shape[]=[bevel([-14,0,-5],[14,2,5],1.2,'walnut'),block([-5,1,-5],[5,2,-5],'gold')];
  for(const x of [-8,8]) s.push(bevel([x-1,3,-2],[x+1,5,2],.6,'brass'));
  const breadth=(x:number,y:number)=>4.3*(1-(Math.abs(x)/18)**2)*(.47+.53*(y-5)/5);
  s.push(solid([-17,5,-5],[17,11,5],(x,y,z)=>Math.abs(z)<=breadth(x,y)&&y<=9.7+2*(Math.abs(x)/17)**2,'gold'),
    solid([-16,9,-4],[16,11,4],(x,y,z)=>Math.abs(z)<=breadth(x,9)-.7&&Math.abs(y-9.7-1.4*(x/17)**2)<.7,'brass'),
    taper([12,10,0],[18,14,0],1,.75,'foil'));
  for(const [x,top] of [[-9,20],[0,24],[9,21]]){
    s.push(wire([x,9,0],[x,top+1,0],.8,'brass'),taper([x,top+1,0],[x+4,top+1.4,0],1.2,.48,'foil'));
    for(const [base,wide] of [[12,4.4],[top-5,3.4]]){
      // Bellied square sails with scalloped feet, seen in broadside three-quarter view.
      s.push(solid([x-wide,base,-3],[x+wide,base+4,1],(xx,y,z)=>{
        const t=(xx-x)/wide, v=(y-base)/4;
        return Math.abs(t)<=1-.12*v && v>=.19*(1-t*t) && Math.abs(z+2.3*(1-t*t)*Math.sin(Math.PI*v)+.5)<.8;
      },'foil'),wire([x-wide,base+4,0],[x+wide,base+4,0],.67,'gold'));
    }
    for(const side of [-1,1]) s.push(wire([x,top,0],[x-5,10,3*side],.62,'brass'));
  }
  s.push(wire([-15,10,0],[-9,20,0],.66,'gold'),wire([9,21,0],[18,14,0],.66,'gold'));
  return [part('gold-clipper',s)];
}

function jadeSeal():ItemPart[] {
  const s:Shape[]=[bevel([-9,0,-8],[9,2,8],1,'nephrite'),bevel([-9,2,-8],[9,8,8],1.2,'jade'),
    bevel([-8,8,-7],[8,9,7],1,'vein'),
    relief(metres([-8,3,-8]),metres([8,6,-8]),[0,1],(x,y)=>Math.round(Math.abs(x/u))%4===(Math.round(y/u)+3)%4,paint('vein'))];
  // Rising coil, swept tail, muzzle, brow ridges and paired antlers.
  for(let i=0;i<26;i++){
    const a=i*.24, r=7-i*.10;
    s.push(oval([Math.cos(a)*r,9+i*.22,Math.sin(a)*r*.74],[2.2,1.9,2],'jade'));
    if(i%3===0)s.push(oval([Math.cos(a)*r,11+i*.22,Math.sin(a)*r*.74],[.95,1,.9],'vein'));
  }
  s.push(oval([4,16,-2],[3.4,2.8,3],'jade'),bevel([1,14,-7],[6,16,-3],1,'nephrite'));
  for(const x of [2,6])s.push(wire([x,17,-1],[x+(x-4)*.55,20,2],.9,'vein'),
    wire([x,18,0],[x,20,-1],.7,'vein'),oval([x,16.5,-4],[.8,.7,.8],'foil'));
  s.push(wire([6,13,3],[11,11,1],.78,'silk'),wire([11,11,1],[12,7,-1],.8,'silk'),oval([12,7,-1],[1.2,1,1],'brass'));
  for(let i=0;i<5;i++)s.push(wire([12,6,-1],[10+i,1+i%2,-2+i%3],.72,'silk'));
  return [part('dragon-seal',s)];
}

function amber():ItemPart[] {
  // Ebony plate tops out at y=1, one voxel below the stone floor (y=2), so no faces are coplanar with the translucent shell.
  // Four brass pegs run from the plate up into the stone interior (end y=3) and carry it without touching its floor plane.
  const s:Shape[]=[bevel([-9,0,-5],[9,1,5],.4,'ebony')];
  for(const px of [-5,5])for(const pz of [-2,2])s.push(wire([px,1,pz],[px,3,pz],.9,'brass'));
  s.push(
    oval([0,9,0],[1.4,3,.9],'insect'),oval([0,12,0],[1.4,1.4,1],'insect'));
  for(const d of [-1,1]){
    s.push(wire([d,12,0],[d*3,14,0],.65,'insect'));
    for(const [span,tip] of [[5,12.6],[3.8,7.4]]) {
      s.push(wire([d,10,0],[span*d,tip,0],.67,'wing'),wire([span*d,tip,0],[3.2*d,tip-1.8,0],.68,'insect'),
        wire([3.2*d,tip-1.8,0],[d,10,0],.6,'wing'));
    }
    for(let i=0;i<3;i++)s.push(wire([d,8+i,0],[d*(2.6+.8*i),5.4+i,-1],.67,'insect'));
  }
  // Gem outline. The foot is flared outward (x 2 / z 3 cells on the first three rows, x 1 / z 2 on the next two,
  // never past the ebony plate) so all four brass pegs sit inside the amber with >=2 cells of margin on every side.
  const gem=(x:number,y:number,z:number)=>{
    const h=y-9; return Math.abs(x+.19*h)+.39*Math.abs(h)+.58*Math.abs(z)<10.5 &&
      Math.abs(h-.18*x)+.55*Math.abs(z)<8.8 && Math.abs(z+.16*x-.12*h)<5;
  };
  const flare=(x:number,y:number,z:number)=>{
    if(gem(x,y,z))return true;
    const dx=y<5?2:y<7?1:0, dz=y<5?3:y<7?2:0;
    if(!dx||Math.abs(x)>8.5||Math.abs(z)>5)return false;
    for(let i=-2;i<=2;i++)for(let j=-2;j<=2;j++)if(gem(x+i*dx/2,y,z+j*dz/2))return true;
    return false;
  };
  return [part('amber-inclusion',s),part('amber-stone',[solid([-10,2,-6],[10,17,6],flare,'amber')],{crystal:true})];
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

export const COLLECTIBLES:Collectible[]=[
  {id:'heart',name:'海洋之心',grade:'red',inspectScale:1.1,height:33*u,parts:astrolabe()},
  {id:'ruby',name:'璀璨红宝石',grade:'red',inspectScale:1.7,height:16*u,parts:ruby()},
  {id:'clipper',name:'24K金船模摆件',grade:'gold',inspectScale:1,height:26*u,parts:clipper()},
  {id:'seal',name:'瑞龙玉玺',grade:'gold',inspectScale:1.4,height:21*u,parts:jadeSeal()},
  {id:'amber',name:'虫珀原石标本',grade:'purple',inspectScale:1.7,height:18*u,parts:amber()},
  {id:'casket',name:'顶级香木料 · 雕花匣',grade:'purple',inspectScale:1.2,height:17*u,parts:agarCasket()},
];
