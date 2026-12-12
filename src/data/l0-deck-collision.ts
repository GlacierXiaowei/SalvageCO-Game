import { quatMul, turnY, type Quat } from '../logic/placement.ts';
import type { CargoSolid } from './l0-cargo.ts';
import type { RoomParts } from './room-models.ts';
import { VOXEL_UNIT, type V3 } from './voxel-shapes.ts';

function box([x,y,z]:V3, [a,b,c]:V3, quat:Quat):CargoSolid {
  return { min:[x-a,y-b,z-c], max:[x+a,y+b,z+c], quat };
}

const northSlope=.5, southSlope=.38, foldEdge=5.25;
const foldRidge=foldEdge*(southSlope-northSlope)/(northSlope+southSlope);
const skinY=.78125, plateBottom=.5625;
const northDrop=(z:number)=>northSlope*(z+foldEdge);
const southDrop=(z:number)=>southSlope*(foldEdge-z);

function foldedRibs(parts:RoomParts, west:boolean):CargoSolid[] {
  const u=VOXEL_UNIT.standard;
  const faces=parts.model.shapes.filter(s=>s.kind==='box');
  const ribs:CargoSolid[]=[];
  // The underside web identifies each continuous run. Its flange and the
  // raised flange above the plate share a narrow collision envelope.
  for(const web of faces){
    if(web.min[1]!==plateBottom-6*u || web.max[1]!==plateBottom-u)continue;
    const x=web.min[0]+u, lo=web.min[2], hi=web.max[2]+u;
    const depth=west?x+2.25:7.25-x;
    const crease=[-foldEdge,-foldEdge+depth/northSlope,foldEdge-depth/southSlope,foldEdge];
    const cuts=[lo,...crease.filter(z=>z>lo&&z<hi),hi];
    const caps=faces.filter(face=>face.min[0]===x-3*u&&face.max[0]===x+2*u&&face.max[1]+u>skinY);
    for(let i=1;i<cuts.length;i++){
      const a=cuts[i-1],b=cuts[i], z=(a+b)/2;
      const top=Math.max(skinY,...caps.filter(cap=>cap.min[2]<b&&cap.max[2]+u>a).map(cap=>cap.max[1]+u));
      const bottom=plateBottom-8*u;
      const drop=(q:number)=>Math.max(0,Math.min(depth,northDrop(q),southDrop(q)));
      const slope=(drop(a)-drop(b))/(b-a), angle=-Math.atan(slope)/2;
      const thickness=(top-bottom)/2;
      // Keep the ends inside the existing rib run even where it meets the tear.
      const span=((b-a)/2-thickness*Math.abs(Math.sin(2*angle)))/Math.cos(2*angle);
      if(span>0)ribs.push(box([x,(top+bottom)/2-drop(z),z],[3*u,thickness,span],
        [Math.sin(angle),0,0,Math.cos(angle)]));
    }
  }
  return ribs;
}

// Each strip follows steel remaining on the pontoon. Small offsets at the
// torn edge share the narrower footprint so the opening never gets smaller.
function hatchContour(parts:RoomParts):CargoSolid[] {
  const u=VOXEL_UNIT.standard, strips:{x0:number;x1:number;z0:number;z1:number}[]=[];
  const solids:CargoSolid[]=[];
  for(const shape of parts.model.shapes){
    if(shape.kind!=='box'||shape.material!=='door-leaf')continue;
    const [x0,,z0]=shape.min, x1=shape.max[0]+u, z1=shape.max[2]+u;
    const last=strips.at(-1);
    if(last && last.z1===z0 && Math.abs(last.x0-x0)<=.25 && Math.abs(last.x1-x1)<=.25){
      last.x0=Math.max(last.x0,x0);
      last.x1=Math.min(last.x1,x1);
      last.z1=z1;
    }
    else strips.push({x0,x1,z0,z1});
  }
  const halfThickness=(skinY-plateBottom)/2;
  const west=strips[0].x1<=0;
  const flatEdge=west?-2.25:7.25;
  const left=west?strips[0].x0:flatEdge, right=west?flatEdge:strips[0].x1;
  solids.push({min:[left,.5625,strips[0].z0],max:[right,.78125,strips[strips.length-1].z1]});
  for(const strip of strips){
    const {z0,z1}=strip;
    const x0=west?flatEdge:strip.x0, x1=west?strip.x1:flatEdge;
    const rows=[z0,...[-foldEdge,foldRidge,foldEdge].filter(z=>z>z0&&z<z1),z1];
    for(let i=1;i<rows.length;i++){
      const lo=rows[i-1],hi=rows[i], z=(lo+hi)/2;
      const north=z<foldRidge, dz=north?northSlope:-southSlope;
      const zDrop=dz*(z+(north?foldEdge:-foldEdge));
      const flat=zDrop<=0;
      const crease=west?zDrop-2.25:7.25-zDrop;
      const cols=!flat&&crease>x0&&crease<x1?[x0,crease,x1]:[x0,x1];
      for(let j=1;j<cols.length;j++){
        const a=cols[j-1],b=cols[j],x=(a+b)/2;
        const xDrop=west?x+2.25:7.25-x;
        const onX=!flat&&xDrop<=zDrop;
        const drop=flat?0:onX?Math.max(0,xDrop):zDrop;
        const slope=drop===0?0:onX?(west?-1:1):-dz;
        const angle=Math.atan(slope)/2, t=Math.sin(angle), c=Math.cos(angle);
        const [width,length]=[(b-a)/2,(hi-lo)/2];
        // Trim by the thickness projected onto the deck so adjacent pieces
        // touch in plan without the tilted boxes crossing into the opening.
        const sin=Math.abs(Math.sin(angle*2)), cos=Math.cos(angle*2);
        const depth=Math.min(halfThickness, .5*(onX?width:length)/(sin||1));
        const span=((onX?width:length)-depth*sin)/cos;
        solids.push(box([x,.5625+halfThickness-drop,z],onX?[span,depth,length]:[width,depth,span],
          onX?[0,0,t,c]:[-t,0,0,c]));
      }
    }
  }
  return [...solids,...foldedRibs(parts,west)];
}

function craneContour(number:1|2):CargoSolid[] {
  const u=VOXEL_UNIT.standard, sign=number===1?1:-1, solids:CargoSolid[]=[];
  const plate=(a:V3,b:V3)=>{
    const [x,y,z]=a, [xx,yy,zz]=b;
    solids.push({min:[Math.min(x*sign,xx*sign)*u,y*u,z*u],max:[Math.max(x*sign,xx*sign)*u,yy*u,zz*u]});
  };
  // Match the round foundation with three chords and keep the deck-level corners clear.
  for(const [bottom,top,wide,outer,chord] of [[0,9,60,37,62],[9,46,43,27,43]]){
    const split=outer*.57;
    plate([-chord,bottom,-split],[chord,top,split]);
    plate([-outer,bottom,-wide],[outer,top,-split]);
    plate([-outer,bottom,split],[outer,top,wide]);
  }
  // Fill the inside corners of the stepped footprint without extending
  // its square corners beyond the circular foundation.
  for(const [bottom,top,span] of [[0,9,45],[9,46,31]])
    plate([-span,bottom,-span],[span,top,span]);
  plate([-36,46,-36],[36,55,36]);
  plate([-17,55,21],[24,103,49]); // Cab
  plate([24,55,13],[42,58,44]); // Service step
  plate([38.5,58,13.5],[41.5,82.5,43.5]); // Guardrail; leave the access end open.
  plate([-43,55,-18],[11,62,21]); // Machinery platform
  plate([-43,62,-17],[2,82,18]); // Counterweight and drive housing
  plate([2,62,-20],[21,80,20]); // Winch and bearings
  for(const z of [-16,9])plate([21,58,z],[41,82,z+7]); // Boom pivot legs

  const boom = number===1
    ? [[30,83,11,12],[64,105,12,21],[99,130,12,22],[135,157,11,21],[168,179,10,18],[196,176,8,14],[219,167,7,10]]
    : [[30,83,11,12],[62,102,12,21],[98,124,12,22],[132,147,10,20],[159,155,9,16],[181,143,7,10]];
  const center=([x,y,,height]:number[]):V3=>[x,y+height/2,Math.round(-(x-30)*.53)];
  function beam(a:V3,b:V3,halfHeight:number,halfWidth:number,trim=0){
    const dx=(b[0]-a[0])*sign, dy=b[1]-a[1], dz=b[2]-a[2];
    const yaw=turnY(Math.atan2(-dz,dx));
    const pitch=Math.atan2(dy,Math.hypot(dx,dz))/2;
    solids.push(box([(a[0]+b[0])*sign*u/2,(a[1]+b[1])*u/2,(a[2]+b[2])*u/2],
      [(Math.hypot(dx,dy,dz)/2-trim)*u,halfHeight*u,halfWidth*u],
      quatMul(yaw,[0,0,Math.sin(pitch),Math.cos(pitch)])));
  }
  const kink=boom.length-3;
  const bands=[0,kink,kink+1,kink+2];
  for(let j=1;j<bands.length;j++){
    const start=bands[j-1],end=bands[j], sections=boom.slice(start,end+1);
    beam(center(sections[0]),center(sections[sections.length-1]),
      Math.max(...sections.map(s=>s[3]))/2+2,Math.max(...sections.map(s=>s[2]))+3,start===0?3:4);
  }
  const [tipX,tipY,tipWidth,tipHeight]=boom[boom.length-1], tip=center(boom[boom.length-1])[2];
  beam([tipX-3,tipY,tip-tipWidth],[tipX+7,tipY-19,tip-tipWidth-11],2.5,2.5,1);
  beam([tipX+3,tipY+tipHeight,tip+tipWidth],[tipX+22,tipY+tipHeight-9,tip+tipWidth+3],2.5,2.5,1);
  for(const side of [-1,1]){
    const peak:V3=[-8,121,side*8];
    beam([-32,72,side*13],peak,3,3);
    beam([17,63,side*13],peak,3,3);
  }
  const [stayX,stayY,,stayHeight]=boom[kink];
  const stayZ=center(boom[kink])[2];
  const saddle:V3=[Math.round((stayX-8)/2),Math.round((121+stayY+stayHeight)/2)-8,Math.round(stayZ/2)];
  // Both stays fit in a thin band along the two legs of the cable's sag.
  beam([-8,121,0],saddle,1.75,12);
  beam(saddle,[stayX,stayY+stayHeight,stayZ],1.75,14);
  const [hookX,headY]=boom[boom.length-2], hookZ=center(boom[boom.length-2])[2];
  const tail=number===1?98:75;
  plate([hookX+4,tail+1,hookZ-2],[hookX+8,headY,hookZ+2]);
  plate([hookX+2,tail-22,hookZ-4],[hookX+20,tail+1,hookZ+4]);
  return solids;
}

export const l0DeckContours:Record<string,(parts:RoomParts)=>CargoSolid[]>={
  'l0-hatch-torn-2':hatchContour,
  'l0-hatch-torn-5':hatchContour,
  'l0-crane-1':()=>craneContour(1),
  'l0-crane-2':()=>craneContour(2),
};
