import { RoomParts, holdRandom } from './room-models.ts';
import { VOXEL_UNIT, type V3 } from './voxel-shapes.ts';
import type { VoxelMesh } from '../logic/voxel-mesh.ts';
import { quatMul, turnY, type Quat } from '../logic/placement.ts';

const U = VOXEL_UNIT.standard;
const snap = (v:number) => Math.round(v / U) * U;
const height = 83 * U; // 2.59 m ISO envelope on the 1/32 m grid.
export const L0_FREIGHT_HEIGHT = height;
const paints = {blue:'cargo-blue', coral:'retro-coral', green:'switchboard-jade', ochre:'safety-yellow'} as const;
type Color = keyof typeof paints;
type State = 'closed' | 'open' | 'inward-open' | 'ruptured';
const colors = Object.keys(paints) as Color[];
const states:State[] = ['closed','open','inward-open','ruptured'];
const dark = 'wall-skirt', iron = 'worn-steel', bright = 'marine-steel';
export const l0FreightKey = (color:Color,state:State) => `l0-freight-${color}-${state}`;

// A wave of torn corrugations. The central six bays share a full-height swim opening.
const sideTears:readonly [number,number][] = [
  [.875,1.41],[.625,1.94],[.39,2.19],[.32,2.26],[.28,2.31],
  [.28,2.31],[.32,2.34],[.36,2.28],[.43,2.17],[.78,1.91],[1.03,1.59],
];
const tornFlanges = [[-1.81,.87,.30],[-1.52,1.94,-.32],[1.32,1.03,.25],[1.21,1.91,-.21]];
// Occupied voxel bounds of the four visible flanges, in the same order.
const flangeBounds:readonly [V3,V3][] = [
  [[-1.875,.8125,1.09375],[-1.625,1.1875,1.375]],
  [[-1.59375,1.625,1.09375],[-1.3125,2,1.40625]],
  [[1.25,.96875,1.09375],[1.5,1.28125,1.40625]],
  [[1.15625,1.6875,1.09375],[1.40625,1.96875,1.375]],
];
export type CargoSolid = { min:V3; max:V3; quat?:Quat };
function orientedBox([x,y,z]:V3,[a,b,c]:V3,quat:Quat):CargoSolid{
  return {min:[x-a,y-b,z-c],max:[x+a,y+b,z+c],quat};
}
const hingeX=2.8125, leaf=1.09375;
const hingeHeights=[.35,.98,1.62,2.16];
const locks=[.27,.79];
const doorBase=(state:State)=>state==='inward-open'?.96875:1.109375;
const doorAngle=(sign:number,state:State)=>
  (state==='inward-open'?-86:state==='open'?(sign>0?111:102):0)*Math.PI/180;

function contour(state:State):CargoSolid[]{
  if(state==='closed')return [{min:[-3,0,-1.25],max:[3,height,1.25]}];
  const solids:CargoSolid[]=[];
  const box=(min:V3,max:V3)=>solids.push({min,max});
  const ruptured=state==='ruptured';
  const high=ruptured?snap(Math.max(...sideTears.map(t=>t[1]))):height-.1875;
  const sideEnd=ruptured?hingeX:3;
  const sideInner=ruptured?1.0625:1.09375;
  box([-3,0,-1.25],[3,.21875,1.25]);
  box([-3,high,-1.25],[3,height,1.25]);
  box([-3,.21875,-1.09375],[-2.84375,high,sideInner]);
  box([-3,.21875,-1.21875],[sideEnd,high,-1.09375]);
  const side=(x0:number,x1:number,y0:number,y1:number,atFlange=false)=>
    box([x0,y0,sideInner],[x1,y1,atFlange?1.09375:1.21875]);
  if(ruptured){
    const x=(bay:number)=>-hingeX+bay*.3125;
    side(-3,x(3),.21875,high);
    side(x(14),sideEnd,.21875,high);
    // Keep each shoulder step; the wide middle keeps a clear swim path.
    for(const [start,end] of [[3,4],[4,5],[5,12],[12,13],[13,14]]){
      const tears=sideTears.slice(start-3,end-3);
      const atFlange=start!==5;
      const top=snap(Math.max(...tears.map(t=>t[1])));
      side(x(start),x(end),.21875,snap(Math.min(...tears.map(t=>t[0]))),atFlange);
      if(top<high)side(x(start),x(end),top,high,atFlange);
    }
    for(const [min,max] of flangeBounds)box(min,max);
    box([hingeX,.21875,-1.25],[3,high,1.25]);
    return solids;
  }
  side(-3,3,.21875,high);
  for(const sign of [-1,1]){
    const base=doorBase(state), angle=doorAngle(sign,state);
    const c=Math.cos(angle), s=Math.sin(angle);
    box([hingeX-.0625,hingeHeights[0]-.095,Math.min(sign*(base-.0625),sign*1.21875)],
      [3,hingeHeights[3]+.095,Math.max(sign*(base-.0625),sign*1.21875)]);
    function leafBox(a:number,b:number,y0:number,y1:number,d0:number,d1:number){
      const along=(a+b)/2, out=(d0+d1)/2;
      solids.push(orientedBox([hingeX+s*along+c*out,(y0+y1)/2,sign*(base-c*along+s*out)],
        [(d1-d0)/2,(y1-y0)/2,(b-a)/2],turnY(-sign*angle)));
    }
    // One leaf includes the blue bars, white rods and their small brackets.
    leafBox(0,leaf,.1875,high,0,.171875);
    for(const t of locks) leafBox(t-.04,t+.22,.85,.99,.10,.188);
  }
  return solids;
}

function sideWall(p:RoomParts, sign:number, paint:string, ruptured:boolean, legacy:boolean) {
  const depth = (outer:number,inner:number):[number,number] => sign>0 ? [inner,outer] : [-outer,-inner];
  for(let i=0;i<18;i++){
    const x=-2.8125+i*.3125;
    const opening=ruptured && i>=3 && i<14 ? sideTears[i-3] : undefined;
    const spans=opening?[[.1875,opening[0]],[opening[1],height-.1875]]:[[.1875,height-.1875]];
    for(const [bottom,top] of spans){
      const [z0,z1]=depth(1.15625,1.09375);
      p.block([x,bottom,z0],[x+.3125,top,z1],paint,legacy);
      const [r0,r1]=depth(1.21875,1.15625);
      p.cbox([x+.0625,bottom,r0],[x+.21875,top,r1],U,paint,legacy);
      if(opening){
        const y=bottom===.1875?top-U:bottom;
        p.block([x,y,z0],[x+.3125,y+U,z1],'oxidized-steel',false);
      }
    }
  }
  if(ruptured){
    // Torn flanges attach to the surviving ribs on each shoulder; neither spans the passage.
    for(const [x,y,dy] of tornFlanges){
      p.spike([x,y,sign*1.16],[x+.18,y+dy,sign*1.38],.082,.023,iron,legacy);
    }
  }
  for(const y of [.09375,height-.1875]){
    const [z0,z1]=depth(1.25,1.0625);
    p.cbox([-2.875,y,z0],[2.875,y+.15625,z1],U,paint,legacy);
  }
  const [a,b]=depth(1.25,1.1875);
  p.block([-2.68,1.89,a],[-2.03,2.24,b],dark,legacy);
  p.relief([-2.63,1.94,a],[-2.08,2.19,b],[0,1],
    (x,y)=>x<-.14 || Math.abs(y)<U || (x>-.07 && (Math.abs(x) < U || x>.13)), 'enamel-cream');
}

function door(p:RoomParts, sign:number, state:State, paint:string, legacy:boolean){
  const inward=state==='inward-open', open=inward || state==='open';
  const angle=doorAngle(sign,state), sin=Math.sin(angle), cos=Math.cos(angle);
  // The locking rods remain on the outside face when the leaves swing past 90°.
  const point=(along:number,y:number,out=0):V3=>[hingeX+sin*along+out*cos,y,sign*(doorBase(state)-cos*along+out*sin)];
  if(inward)for(const y of hingeHeights){
    const z=sign*.96875;
    p.block([hingeX-.0625,y-.0625,Math.min(z,sign*1.125)],
      [hingeX+.0625,y+.0625,Math.max(z,sign*1.125)],iron,legacy);
  }
  const count=open?14:1;
  for(let i=0;i<count;i++){
    const corners=[point(i*leaf/count,0),point((i+1)*leaf/count,0),
      point(i*leaf/count,0,.09375),point((i+1)*leaf/count,0,.09375)];
    const xs=corners.map(q=>q[0]), zs=corners.map(q=>q[2]);
    p.block([Math.min(...xs),.1875,Math.min(...zs)],[Math.max(...xs),height-.1875,Math.max(...zs)],paint,legacy);
  }
  for(const y of hingeHeights){
    p.bar(point(.05,y,.09375),point(leaf-.06,y,.09375),.035,paint,legacy);
    p.bar(point(0,y-.095),point(0,y+.095),.056,iron,legacy);
  }
  for(const t of locks){
    p.bar(point(t,.26,.13),point(t,height-.25,.13),.038,bright,legacy);
    for(const y of [.38,1.45,2.19]) p.bar(point(t-.065,y,.12),point(t+.065,y,.12),.051,dark,legacy);
    p.bar(point(t,.95,.14),point(t+.18,.89,.145),.039,'marine-brass',legacy);
  }
}

function freight(color:Color,state:State,legacy=false){
  const p=new RoomParts(l0FreightKey(color,state)), paint=paints[color];
  const edge=2.8125;
  for(const x of [-2.75,0,2.75]) p.cbox([x-.12,0,-1.125],[x+.12,.09375,1.125],U,dark,legacy);
  p.block([-edge,.0625,-1.125],[edge,.1875,1.125],dark,legacy);
  for(let i=0;i<9;i++) {
    const z=-1.09375+i*.25;
    p.block([-edge,.1875,z],[edge,.21875,z+.21875],i%4?'table-oak':'wood-walnut',legacy);
  }
  p.block([-edge,height-.15625,-1.125],[edge,height-.09375,1.125],paint,legacy);
  for(let i=0;i<16;i++) {
    const x=-2.68+i*.34375;
    p.cbox([x,height-.09375,-1.06],[x+.1875,height-.03125,1.06],U,paint,legacy);
  }
  for(const sign of [-1,1]) sideWall(p,sign,paint,state==='ruptured' && sign===1,legacy);
  for(const sign of [-1,1]){
    const x=sign*2.90625;
    for(const y of [.0625,height-.1875]) p.block([x-.09375,y,-1.1875],[x+.09375,y+.15625,1.1875],paint,legacy);
    for(const z of [-1.14,1.14]){
      p.cbox([x-.09375,.16,z-.09375],[x+.09375,height-.16,z+.09375],U,paint,legacy);
      for(const y of [0,height-.1875]){
        p.rbox([x-.09375,y,z-.11],[x+.09375,y+.1875,z+.11],U,iron,legacy);
        p.carve([x-.033,y+.075,z-.13],[x+.033,y+.13,z+.13]);
      }
    }
  }
  p.block([-2.9375,.1875,-1.10],[-2.84375,height-.1875,1.10],paint,legacy);
  for(const z of [-.86,-.52,-.18,.16,.50,.84]) p.cbox([-2.984,.25,z],[-2.9375,2.335,z+.16],U,paint,legacy);
  for(const side of [-1,1]) door(p,side,state,paint,legacy);
  if(!legacy) p.solids=contour(state);
  else if(state==='closed'){
    // Closed cargo is solid to a diver. Three independent bays reserve its concealed interior.
    for(let i=0;i<3;i++) p.solids.push({min:[-2.84375+i*1.875,.21875,-1.09375],max:[-.96875+i*1.875,height-.15625,1.09375]});
  }
  return p;
}

type Placement = {key:string; at:V3};
const skinY=.78125, plateBottom=.5625, ribTop=1;
function coaming(side:'north'|'south'|'west'|'east'){
  const p=new RoomParts(`l0-coaming-${side}`);
  const long=side==='north'||side==='south', sign=side==='north'||side==='west'?-1:1;
  const outer=long?6:8, half=long?8:5.5;
  const xyz=(along:number,y:number,fromEdge:number):V3=>long?[along,y,sign*(outer-fromEdge)]:[sign*(outer-fromEdge),y,along];
  const piece=(a:number,b:number,y0:number,y1:number,d0:number,d1:number,paint:string)=>{
    const l=xyz(a,y0,d0),h=xyz(b,y1,d1);
    p.block([Math.min(l[0],h[0]),y0,Math.min(l[2],h[2])],[Math.max(l[0],h[0]),y1,Math.max(l[2],h[2])],paint);
  };
  piece(-half,half,0,.125,0,.5,dark);
  piece(-half,half,.125,.6875,.09375,.40625,'wall-mid');
  piece(-half,half,.6875,.8125,0,.5,'door-frame');
  piece(-half,half,.4375,.53125,.40625,.65625,'door-frame');
  piece(-half,half,.53125,plateBottom,.4375,.65625,'rubber-carbon');
  const dogs=long?[-6.75,-4.5,-2.25,0,2.25,4.5,6.75]:[-4.4,-2.2,0,2.2,4.4];
  for(const a of dogs){
    piece(a-.21,a+.21,.125,.6875,0,.125,'door-frame');
    piece(a-.16,a+.16,.8125,.875,.10,.40,iron);
    p.lathe(xyz(a,.875,.24),.125,.09,h=>h<.035?.09:.057,'marine-brass',true);
    p.bar(xyz(a-.15,.94375,.24),xyz(a+.15,.94375,.24),.036,bright,true);
  }
  return p;
}

// Each interval is the missing steel between two jagged edges in a measured Z strip.
// With no missing interval the bearing sheet is continuous across that strip.
const breakRows:readonly (readonly [number,number,number,number])[]=[
  [-3.9375,-3.6875,3.125,4.375],[-3.6875,-3.375,2.1875,4.8125],
  [-3.375,-3.09375,1.25,5.0625],[-3.09375,-2.8125,.375,5.1875],
  [-2.8125,-2.1875,-.625,5.40625],[-2.1875,-1.6875,-1,6.3125],
  [-1.6875,-.875,-1.4375,6.6875],[-.875,.25,-1.125,6.4375],
  [.25,1.125,-1.5,6.8125],[1.125,2,-.9375,6.625],
  [2,2.875,-.625,6.875],[2.875,3.75,-.25,6.5625],
  [3.75,4,.3125,6.3125],[4,4.25,1.125,5.875],
  [4.25,4.5625,2.1875,5.4375],[4.5625,4.8125,3.375,4.6875],
];

// Keep the rolled T-section up to the impact. Across the shoulder of the dent its
// web buckles and the flange settles into the plate under the container's belly.
function hatchRib(p:RoomParts,x:number,start:number,end:number,broken:boolean){
  const fullHeight=ribTop-skinY, flange=2*U, halfWidth=3*U;
  function section(z0:number,z1:number,height:number,tip:boolean){
    const top=skinY+height;
    if(height>flange)
      p.block([x-U,skinY,z0],[x+U,top-flange,z1],tip?'oxidized-steel':'door-frame');
    p.block([x-halfWidth,Math.max(skinY-U,top-flange),z0],[x+halfWidth,top,z1],
      tip?'oxidized-steel':iron,height>0);
  }
  if(!broken){section(start,end,fullHeight,false);return;}

  let run=start, previousHeight=-1, previousTip=false;
  for(let z=start;z<end;z+=U){
    // Measure in the cargo's bearing plane, including the width of the flange.
    const across=x-tiltedAt[0], along=(z+U/2-tiltedAt[2])/cp;
    const distance=Math.max(Math.abs(across*cy+along*sy)-3,
      Math.abs(-across*sy+along*cy)-1.25)-halfWidth-4*U;
    const t=Math.max(0,Math.min(1,distance/.75));
    const height=snap(fullHeight*t*t*(3-2*t));
    const tip=(start> -5.4375 && z<start+2*U) || (end<5.4375 && z>=end-2*U);
    if(height!==previousHeight || tip!==previousTip){
      if(z>run) section(run,z,previousHeight,previousTip);
      run=z;previousHeight=height;previousTip=tip;
    }
  }
  section(run,end,previousHeight,previousTip);
}

function hatchPlate(bay:number,broken:boolean){
  const p=new RoomParts(broken?`l0-hatch-torn-${bay}`:'l0-hatch-panel');
  const x0=broken?-7.5+bay*2.5:-1.25, x1=x0+2.5;
  const ribCenters=[.55,1.81].map(along=>snap(x0+along));
  const spans=(z:number):readonly (readonly [number,number])[]=>{
    const gap=broken?breakRows.find(row=>z>=row[0]&&z<row[1]):undefined;
    return gap?[[x0,Math.min(x1,gap[2])],[Math.max(x0,gap[3]),x1]]:[[x0,x1]];
  };
  const cuts=broken?Array.from(new Set([-5.5,...breakRows.map(row=>row[0]),breakRows[breakRows.length-1][1],
    5.5])).sort((a,b)=>a-b):[-5.5,5.5];
  for(let i=0;i<cuts.length-1;i++){
    const z0=cuts[i],z1=cuts[i+1];
    for(const [a,b] of spans((z0+z1)/2)){
      if(b<=a) continue;
      p.block([a,plateBottom,z0],[b,broken?skinY:skinY-U,z1],broken?'door-leaf':'door-frame');
      const finish=Math.min(b,x1-U);
      if(finish>a) p.block([a,skinY-U,z0],[finish,skinY,z1],'wall-rib',!broken);
      if(broken){
        // Leave the dark steel core visible below the oxidized lip.
        for(const [edge,neighbor] of [[z0,z0-U/2],[z1,z1+U/2]]){
          const gap=breakRows.find(r=>neighbor>=r[0] && neighbor<r[1]);
          if(!gap) continue;
          const left=Math.max(a,gap[2]), right=Math.min(b,gap[3]);
          if(right>left) p.block([left,skinY-2*U,Math.max(edge-U,z0)],
            [right,skinY,Math.min(edge+U,z1)],'oxidized-steel',false);
        }
      }
      if(b<x1) p.block([Math.max(a,b-2*U),skinY-2*U,z0],[b,skinY,z1],'oxidized-steel',false);
      if(a>x0) p.block([a,skinY-2*U,z0],[Math.min(b,a+2*U),skinY,z1],'oxidized-steel',false);
    }
  }
  // Pairs of closely spaced web + cap flanges traverse each separate pontoon.
  for(const wx of ribCenters){
    let start:number|undefined;
    for(let i=0;i<cuts.length;i++){
      const z=(cuts[i]+cuts[i+1])/2;
      const solid=i<cuts.length-1&&spans(z).some(([a,b])=>wx-.09375>=a && wx+.09375<=b);
      if(solid&&start===undefined) start=cuts[i];
      if(!solid && start!==undefined) {
        const z0=Math.max(-5.4375,start),z1=Math.min(5.4375,cuts[i]);
        if(broken){
          p.block([wx-U,plateBottom-.1875,z0],[wx+U,plateBottom,z1],'door-frame');
          p.block([wx-.09375,plateBottom-.25,z0],[wx+.09375,plateBottom-.1875,z1],iron);
        }
        hatchRib(p,wx,z0,z1,broken);
        start=undefined;
      }
    }
  }
  // Recessed lifting sockets sit at the ends of each separately removable pontoon.
  for(const z of [-5.03,5.03]){
    const x=snap(x0+1.16);
    if((broken&&z<0)||!spans(z).some(([a,b])=>a<x-.25 && b>x+.25)) continue;
    p.cbox([x-.22,skinY,z-.14],[x+.22,skinY+2*U,z+.14],U,'door-frame',true);
    p.carve([x-.15,skinY+U,z-.085],[x+.15,skinY+3*U,z+.085]);
    p.bar([x,skinY+2*U,z-.10],[x,skinY+2*U,z+.10],U,iron,true);
  }
  if(broken) foldColliders(p);
  return p;
}

function hatchMark(n:1|2){
  const p=new RoomParts(`l0-hatch-mark-${n}`);
  p.cbox([-.48,skinY,-.78],[.48,skinY+2*U,.78],U,dark,true);
  const glyph=n===1?['010','110','010','010','111']:['111','001','111','100','111'];
  p.relief([-.3,skinY+2*U,-.5],[.3,skinY+3*U,.5],[0,2],
    (u,v)=>glyph[Math.floor((v+.5)/.2)][Math.floor((u+.3)/.2)]==='1','enamel-cream');
  return p;
}

// At every point the least drop from the four fixed edges wins. Adjacent faces meet
// on a crease, so the painted skin, torn ends and underside flanges stay connected.
const slope=.5;
const folds:readonly V3[]=[
  [0,slope,5.25*slope], [0,-.38,5.25*.38], [1,0,2.25], [-1,0,7.25],
];
const depth=([a,b,c]:V3,x:number,z:number)=>a*x+b*z+c;
const drop=(x:number,z:number)=>Math.max(0,Math.min(...folds.map(f=>depth(f,x,z))));

// Clip a face in its original coordinates, preserving winding and the exact crease.
function clip(face:V3[],distance:(v:V3)=>number){
  const result:V3[]=[];
  for(let i=0;i<face.length;i++){
    const a=face[i], b=face[(i+1)%face.length], da=distance(a), db=distance(b);
    if(da>=0) result.push(a);
    if(da*db<0){
      const t=da/(da-db);
      result.push([a[0]+t*(b[0]-a[0]),a[1]+t*(b[1]-a[1]),a[2]+t*(b[2]-a[2])]);
    }
  }
  return result;
}

function foldedMesh(mesh:VoxelMesh):VoxelMesh{
  const positions:number[]=[],normals:number[]=[],colors:number[]=[];
  for(const surface of Object.keys(mesh.groups) as (keyof VoxelMesh['groups'])[]){
    const indices:number[]=[],source=mesh.groups[surface];
    const emit=(face:V3[],vertex:number,gradient:V3)=>{
      if(face.length<3) return;
      const [a,b]=gradient, [nx,ny,nz]=mesh.normals.subarray(3*vertex,3*vertex+3);
      const normal=[nx+a*ny,ny,nz+b*ny], length=Math.hypot(...normal);
      const color=mesh.colors.subarray(4*vertex,4*vertex+4), base=positions.length/3;
      for(const [x,y,z] of face){
        positions.push(x,y-drop(x,z),z);
        normals.push(normal[0]/length,normal[1]/length,normal[2]/length);
        colors.push(...color);
      }
      for(let j=1;j+1<face.length;j++) indices.push(base,base+j,base+j+1);
    };
    // The voxel mesher supplies each painted quad as two adjacent triangles.
    for(let i=0;i<source.length;i+=6){
      const first=source[i],quad=[first,source[i+1],source[i+2],source[i+5]].map(v=>
        [mesh.positions[3*v],mesh.positions[3*v+1],mesh.positions[3*v+2]] as V3);
      for(const facet of folds){
        let piece=quad;
        const d=([x,,z]:V3)=>depth(facet,x,z);
        for(const other of folds) if(other!==facet && piece.length)
          piece=clip(piece,v=>depth(other,v[0],v[2])-d(v));
        if(!piece.length) continue;
        if(piece.some(v=>d(v)>0)) emit(clip(piece,d),first,facet);
        if(piece.some(v=>d(v)<0) || piece.every(v=>d(v)===0))
          emit(clip(piece,v=>-d(v)),first,[0,0,0]);
      }
    }
    mesh.groups[surface]=Uint32Array.from(indices);
  }
  return {...mesh,positions:Float32Array.from(positions),normals:Float32Array.from(normals),
    colors:Float32Array.from(colors),quads:Object.values(mesh.groups).reduce((sum,g)=>sum+g.length,0)/6};
}

function foldColliders(p:RoomParts){
  const flat=p.solids;
  p.solids=[];
  for(const {min,max} of flat){
    // Split only along a changing slope. Collision steps stay within one voxel of the face.
    function strip(x0:number,x1:number,z0:number,z1:number){
      const corners=[[x0,z0],[x0,z1],[x1,z0],[x1,z1]];
      const values=folds.map(f=>corners.map(([x,z])=>depth(f,x,z)));
      const highestDrop=Math.max(0,Math.min(...values.map(v=>Math.max(...v))));
      const lowestDrop=Math.max(0,Math.min(...values.flat()));
      if(highestDrop-lowestDrop>U+1e-8){
        const candidates=folds.filter((_,i)=>Math.min(...values[i])<=highestDrop);
        const dx=Math.max(...candidates.map(f=>Math.abs(f[0])))*(x1-x0);
        const dz=Math.max(...candidates.map(f=>Math.abs(f[1])))*(z1-z0);
        if(dx>dz){const mid=(x0+x1)/2;strip(x0,mid,z0,z1);strip(mid,x1,z0,z1);}
        else {const mid=(z0+z1)/2;strip(x0,x1,z0,mid);strip(x0,x1,mid,z1);}
        return;
      }
      const dy=highestDrop;
      p.solids.push({min:[x0,min[1]-dy,z0],max:[x1,max[1]-dy,z1]});
    }
    strip(min[0],max[0],min[2],max[2]);
  }
}

// Yaw within the bearing face first, then roll the entire ISO shell down the north sheet.
const yaw=8*Math.PI/180, cy=Math.cos(yaw),sy=Math.sin(yaw);
const cp=1/Math.hypot(1,slope),sp=slope*cp;
const centerZ=-3.75;
const tiltedAt:V3=[2.75,skinY-depth(folds[0],2.75,centerZ),centerZ];
function tilt(x:number,y:number,z:number):V3 {
  const run=x*sy+z*cy;
  return [x*cy-z*sy,y*cp-run*sp,run*cp+y*sp];
}
export function transformL0CargoMesh(key:string,mesh:VoxelMesh):VoxelMesh{
  if(key.startsWith('l0-hatch-torn-')) return foldedMesh(mesh);
  if(key!=='l0-hanging-freight') return mesh;
  for(const attributes of [mesh.positions,mesh.normals]) for(let i=0;i<attributes.length;i+=3){
    const v=tilt(attributes[i],attributes[i+1],attributes[i+2]);
    attributes.set(v,i);
  }
  return mesh;
}
function tiltedBox(legacy=false){
  const p=freight('coral','closed',legacy);
  p.model.id='l0-hanging-freight';
  if(!legacy){
    const pitch=Math.atan(slope)/2;
    const tiltQuat=quatMul([Math.sin(pitch),0,0,Math.cos(pitch)],turnY(-yaw));
    p.solids=(p.solids as CargoSolid[]).map(({min,max,quat})=>{
      const center=tilt((min[0]+max[0])/2,(min[1]+max[1])/2,(min[2]+max[2])/2);
      return orientedBox(center,[(max[0]-min[0])/2,(max[1]-min[1])/2,(max[2]-min[2])/2],
        quat?quatMul(tiltQuat,quat):tiltQuat);
    });
    return p;
  }
  p.solids=[];
  const points:V3[]=[];
  for(const x of [-3,3])for(const y of [0,height])for(const z of [-1.25,1.25])points.push(tilt(x,y,z));
  const faces=[[0,1,3,2],[4,5,7,6],[0,1,5,4],[2,3,7,6],[0,2,6,4],[1,3,7,5]]
    .map(indices=>indices.map(i=>points[i]));
  const step=4*U;
  const first=(axis:number)=>step*Math.floor(Math.min(...points.map(q=>q[axis]))/step);
  const last=(axis:number)=>Math.max(...points.map(q=>q[axis]));
  for(let x=first(0);x<last(0);x+=step){
    const slice=faces.map(face=>clip(clip(face,q=>q[0]-x),q=>x+step-q[0]));
    for(let z=first(2);z<last(2);z+=step){
      const section=slice.flatMap(face=>clip(clip(face,q=>q[2]-z),q=>z+step-q[2]));
      if(!section.length) continue;
      const top=Math.max(...section.map(q=>q[1]));
      // The highest point of the bearing plane in this cell is at its north edge.
      const bottom=Math.max(-z*slope,Math.min(...section.map(q=>q[1])));
      if(top>bottom) p.solids.push({min:[x,bottom,z],max:[x+step,top,z+step]});
    }
  }
  return p;
}

const sides=['north','south','west','east'] as const;
export const cargoModels:Record<string,()=>RoomParts>={};
export const l0FreightModels:Record<string,(legacy?:boolean)=>RoomParts>={};
// Longitudinal sole rails distribute the four corner reactions across transverse hatch flanges.
// At the torn eastern lip the pair cantilevers from the last intact flanges on the west leaf.
export const L0_HATCH_BEARING = ribTop + 4*U;
cargoModels['l0-hatch-bearers']=()=>{
  const p=new RoomParts('l0-hatch-bearers');
  for(const side of [-1,1]){
    const z=side*36*U;
    p.block([-3,0,z-3*U],[3,U,z+3*U],iron);
    p.block([-3,U,z-U],[3,3*U,z+U],'door-frame');
    p.block([-3,3*U,z-3*U],[3,4*U,z+3*U],iron);
  }
  return p;
};
for(const color of colors)for(const state of states) l0FreightModels[l0FreightKey(color,state)]=legacy=>freight(color,state,legacy);
l0FreightModels['l0-hanging-freight']=tiltedBox;
Object.assign(cargoModels,l0FreightModels);
for(const side of sides) cargoModels[`l0-coaming-${side}`]=()=>coaming(side);
cargoModels['l0-hatch-panel']=()=>hatchPlate(0,false);
for(let bay=2;bay<6;bay++) cargoModels[`l0-hatch-torn-${bay}`]=()=>hatchPlate(bay,true);
for(const n of [1,2] as const) cargoModels[`l0-hatch-mark-${n}`]=()=>hatchMark(n);

export function l0HatchPlacement(n:1|2, intact=n===1):Placement[] {
  const parts:Placement[]=sides.map(side=>({key:`l0-coaming-${side}`,at:[0,0,0]}));
  for(let bay=0;bay<6;bay++){
    const torn=!intact&&bay>=2;
    parts.push(torn?{key:`l0-hatch-torn-${bay}`,at:[0,0,0]}:
      {key:'l0-hatch-panel',at:[-6.25+bay*2.5,0,0]});
  }
  parts.push({key:`l0-hatch-mark-${n}`,at:[-6.32,0,2.75]});
  if(!intact)parts.push({key:'l0-hanging-freight',at:tiltedAt});
  return parts;
}

type Entry = 'west' | 'east' | 'out-west' | 'out-east' | 'tear-north' | 'blocked';
type Slot = {id:string; x:number; z:number; layers:number; hatch:0|1|2; entry:Entry};
const slot=(id:string,x:number,z:number,layers:number,hatch:0|1|2,entry:Entry):Slot=>
  ({id,x,z,layers,hatch,entry});

// Minimum X/Z corners. The entry faces the clear aisle at the foot of each stack.
export const l0FreightSlots: readonly Slot[] = [
  slot('A2',-29,-5.5,3,1,'west'), slot('A3',-29,-3,3,1,'west'), slot('A4',-29,-.5,3,1,'west'),
  slot('A6',-29,2,3,1,'west'), slot('A5',-29,7.5,2,0,'west'),
  slot('B2',-23,-5.5,3,1,'tear-north'), slot('B3',-23,-3,3,1,'east'), slot('B4',-23,-.5,3,1,'east'),
  slot('B6',-23,2,3,1,'east'), slot('B5',-23,7.5,2,0,'east'),
  slot('C1',-13.5,-10,2,0,'out-west'), slot('C6',-13,-6,3,2,'west'), slot('C2',-13,-3.5,3,2,'west'),
  slot('C3',-13,-1,3,2,'west'), slot('C4',-13,1.5,3,2,'west'), slot('C5',-14,7.5,2,0,'west'),
  slot('D1',-7.5,-10,2,0,'out-east'), slot('D5',-8,7.5,2,0,'tear-north'),
  slot('E1',2,-10,2,0,'west'), slot('E2',2,-7.5,3,0,'blocked'), slot('E6',2,7.5,2,0,'west'),
  slot('F1',8,-8.5,2,0,'east'), slot('F2',8,-6,2,0,'east'), slot('F5',8,-3.5,1,0,'east'),
  slot('F3',8,-1,2,0,'east'), slot('F4',8,1.5,2,0,'east'), slot('F6',8,7.5,2,0,'east'),
];

export const deckFreightSlots = [
  ...l0FreightSlots,
  ...l0FreightSlots.filter(s=>s.hatch===2).map(s=>slot('D'+s.id.slice(1),s.x+6,s.z,s.layers,2,'east')),
];

// Sample without replacement: each eligible slot has the same chance, and every dive meets the quota.
export function inwardFreightSlots(seed:number, slots=l0FreightSlots){
  const pool=slots.filter(site=>site.entry==='east'||site.entry==='west');
  const rng=holdRandom(seed ^ 0x30c5);
  const count=Math.round(pool.length*.70);
  for(let i=0;i<count;i++){
    const j=i+Math.floor(rng()*(pool.length-i));
    [pool[i],pool[j]]=[pool[j],pool[i]];
  }
  return new Set(pool.slice(0,count).map(site=>site.id));
}

export function mountedFreight(seed:number, site:Slot, index:number, inward:ReadonlySet<string>){
  const rng=holdRandom(seed ^ Math.imul(index+1,0x9e3779b1));
  const groundColor=colors[Math.floor(rng()*colors.length)];
  let ground:State='closed';
  if(inward.has(site.id))ground='inward-open';
  else if(rng()<2/3){
    if(site.entry==='tear-north')ground='ruptured';
    if(site.entry==='out-west'||site.entry==='out-east')ground='open';
  }
  const reverse=site.entry==='west'||site.entry==='out-west'||site.entry==='tear-north';
  return Array.from({length:site.layers},(_,tier)=>({
    key:tier===0?l0FreightKey(groundColor,ground):l0FreightKey(colors[(index+3*tier+Math.floor(index/5))%colors.length],'closed'),
    turns:tier===0 && reverse ? 2 : 0,
  }));
}
