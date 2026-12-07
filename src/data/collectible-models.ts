import { box, cbox, curve, custom, cyl, ell, lathe, rbox, relief, rod, spike, torus, VOXEL_UNIT, type Shape, type V3, type VoxelModel } from './voxel-shapes.ts';

export type Grade = 'white' | 'blue' | 'purple' | 'gold' | 'red';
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
  const body=jewel.field([-24,0,-6],[24,11,6],(x,y,z)=>{
    // Broadside display: the guard and the braided lanyard rest on the bench.
    const h=y-4.4-.075*x, depth=z-h*.27;
    if(x>=-19 && x<=-7){
      const waist=2.55+.45*Math.cos((x+18)*.62);
      if((h/waist)**2+(depth/2.5)**2<=1.2)
        return x===-18?'titanium-shadow':(x+Math.round(h))%4===0?'ebony':'rubber';
    }
    if(x>=-7 && x<=-5 && Math.abs(h)<=4.8 && Math.abs(depth)<=2.5)
      return Math.abs(h)>3?'plate-silver':'titanium';
    if(x> -5 && x<=24){
      const spine=x<12?3.6:3.6-(x-12)*.29;
      const edge=x<11?-3.2:-3.2+(x-11)*.24;
      const tooth=x<9 && (x+6)%3===0?1.35:0;
      const hook=x>=-2 && x<=1 && Math.hypot(x+.6,h+3.4)<2.2;
      if(h<edge || h>spine-tooth || hook)return;
      const fuller=x>=2 && x<=15 && Math.abs(h-.65)<.9;
      const bevel=h<edge+1.4 || x>18;
      if(Math.abs(depth)>(bevel?.85:fuller?1.05:1.7))return;
      if(bevel)return 'lunar-platinum';
      return fuller || h>spine-.65?'titanium-shadow':'titanium';
    }
    if(x<=-18){
      const loop=Math.hypot((x+21)/2.4,(y-1.7)/1.6);
      if(Math.abs(z)<=1 && (Math.abs(loop-1)<.53 || (x>=-20 && y>=1 && y<=3)))
        return (x+y)%4===0?'silk':'rescue-orange';
    }
    return;
  });
  return benchPiece('titanium-knife',body,fine,-.5,0);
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
  const c=Math.cos(25*Math.PI/180), s=Math.sin(25*Math.PI/180);
  const board=jewel.field([-17,0,-9],[17,27,9],(x,y,z)=>{
    // Work in board space: v runs from the lower edge toward the top, d to the rear.
    const v=y*c+(z+5)*s, d=(z+5)*c-y*s;
    const ax=Math.abs(x), h=v-12, ah=Math.abs(h);
    if(ax>=10 && ax<=11 && y<=13 && z>=1 && z<=7 &&
      (Math.abs(z-(7-y*.46))<=1.1 || (y===0 && z>=3)))return 'titanium';
    if(v<0 || v>24 || ax>16 || ax+ah>26.8)return;
    if(Math.hypot(ax-13,ah-8.5)<1.05)return; // plated mounting holes
    if(d>=-.85 && d<=1.5){
      if(d>.4)return 'pcb-edge';
      if(Math.hypot(ax-13,ah-8.5)<2)return x<0 && h>0?'verdigris':'gold';
      // Parallel traces fan out in pairs with 45-degree elbows.
      if(ax>6 && ax<15 && Math.abs((ah+Math.min(3,ax-7))%3-1.5)<.43)return 'brass';
      return 'pcb-mask';
    }
    if(d>=-.85 || d< -4.15)return;
    if(ax<=6 && ah<=5.5){
      if(d>=-2.5)return 'ebony';
      if(ax>4 || ah>3.7 || ax+ah>6.8)return;
      if(Math.abs(ah-Math.abs(x-1)*.8)<.55 && ax<3)return 'titanium-shadow';
      return 'plate-silver';
    }
    if(d>=-2.3 && ((ax<=8 && ah<5 && Math.round(h)%2===0 && ax>6) ||
        (ah>5 && ah<=7 && ax<=5 && x%2===0)))return 'foil';
    // Project each SMD package straight onto its solder pad through the tilted board.
    if(ax>=10 && ax<=13 && Math.abs(y/c-12)<=6 && Math.round(y/c)%3===0 && d>=-2.7)
      return ax===10 || ax===13?'plate-silver':x>0?'shell-biscuit':'ebony';
    if(v>=21 && ax<=11 && x%2===0 && d>=-3)return 'gold';
    if(v<=3 && ax<=8 && d>=-2.2)return x%3===0?'pcb-edge':'gold';
    return;
  });
  return benchPiece('control-module',board,fine,0,.5);
}

function standardHelm():ItemPart[]{
  const grip=curve([[0,1.6],[5,1.9],[6,1.25],[8,1.8],[9.5,1.3],[11,1.7],
    [13.4,1.3],[14.6,1.05],[16.3,1.8],[17.7,1.65],[18.3,1.05]]);
  const helm=detail.field([-18,0,-7],[18,35,7],(x,y,z)=>{
    const up=y-17, d=z-.075*up, r=Math.hypot(x,up);
    const a=Math.atan2(up,x), pitch=tau/8;
    const spoke=a-(Math.round(a/pitch-.5)+.5)*pitch;
    const along=r*Math.cos(spoke), across=r*Math.sin(spoke);
    if(r<=4.65 && Math.abs(d)<=2.65){
      if(d< -1.5 && r>2.7 && Math.abs(Math.sin(3*a))<.52)return 'foil';
      return r>3.7?'brass':'gold';
    }
    const hex=Math.max(Math.abs(x),Math.abs(.5*x+.866*up),Math.abs(.5*x-.866*up));
    if(hex<=2.35 && Math.abs(d)<=3.85)return d< -3?'foil':'brass';
    if(r>=10.3 && r<=13.8 && Math.abs(d)<=2.1){
      if(r<11.35)return 'gold';
      if(Math.abs(d)<.55)return 'brass';
      return r>13 || Math.abs(spoke)<.045?'wood':'walnut';
    }
    if(along<=18.3 && Math.hypot(across,d*.85)<=grip(along)){
      if((along>=13.7 && along<14.6) || (along>5 && along<6))return 'brass';
      return across>.65 || along>17.5?'wood':'walnut';
    }
    return;
  });
  return benchPiece('standard-helm',helm,u,0,0);
}

export const COLLECTIBLES:Collectible[]=[
  {id:'heart',name:'海洋之心',grade:'red',inspectScale:1.1,height:33*u,parts:astrolabe()},
  {id:'ruby',name:'璀璨红宝石',grade:'red',inspectScale:1.7,height:16*u,parts:ruby()},
  {id:'clipper',name:'24K金船模摆件',grade:'gold',inspectScale:1,height:26*u,parts:clipper()},
  {id:'seal',name:'瑞龙玉玺',grade:'gold',inspectScale:1.4,height:21*u,parts:jadeSeal()},
  {id:'amber',name:'虫珀原石标本',grade:'purple',inspectScale:1.7,height:18*u,parts:amber()},
  {id:'casket',name:'顶级香木料 · 雕花匣',grade:'purple',inspectScale:1.2,height:17*u,parts:agarCasket()},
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
  {id:'helm',name:'标准舵轮',grade:'blue',inspectScale:1.24,height:35*u,parts:standardHelm()},
];
