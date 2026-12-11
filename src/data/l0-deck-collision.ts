import { quatMul, turnY, type Quat } from '../logic/placement.ts';
import type { CargoSolid } from './l0-cargo.ts';
import type { RoomParts } from './room-models.ts';
import { VOXEL_UNIT, type V3 } from './voxel-shapes.ts';

function box([x,y,z]:V3, [a,b,c]:V3, quat:Quat):CargoSolid {
  return { min:[x-a,y-b,z-c], max:[x+a,y+b,z+c], quat };
}

// Each long strip is the steel that remains on this pontoon, sampled from the
// unchanged plate shapes. Match the fold planes in l0-cargo; omit the small ribs.
function hatchContour(parts:RoomParts):CargoSolid[] {
  const u=VOXEL_UNIT.standard, strips:{x0:number;x1:number;z0:number;z1:number}[]=[];
  const solids:CargoSolid[]=[];
  for(const shape of parts.model.shapes){
    if(shape.kind!=='box'||shape.material!=='door-leaf')continue;
    const [x0,,z0]=shape.min, x1=shape.max[0]+u, z1=shape.max[2]+u;
    const last=strips.at(-1);
    if(last?.x0===x0&&last.x1===x1&&last.z1===z0)last.z1=z1;
    else strips.push({x0,x1,z0,z1});
  }
  const halfThickness=(.78125-.5625)/2;
  const northSlope=.5, southSlope=.38, foldEdge=5.25;
  const foldRidge=foldEdge*(southSlope-northSlope)/(northSlope+southSlope);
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
  return solids;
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
  plate([-36,46,-36],[36,55,36]);
  plate([-17,55,21],[24,103,49]); // Cab
  plate([24,55,13],[42,58,44]); // Service step
  plate([-43,55,-18],[11,62,21]); // Machinery platform
  plate([-43,62,-17],[-22,82,18]); // Counterweight
  plate([-22,62,-13],[2,80,15]); // Drive housing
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
  for(let i=1;i<boom.length;i++){
    const a=boom[i-1],b=boom[i];
    const trim=i>=boom.length-3?4:i===1?3:2;
    beam(center(a),center(b),(a[3]+b[3])/4+2,Math.max(a[2],b[2])+3,trim);
  }
  const [tipX,tipY,tipWidth,tipHeight]=boom[boom.length-1], tip=center(boom[boom.length-1])[2];
  beam([tipX-3,tipY,tip-tipWidth],[tipX+7,tipY-19,tip-tipWidth-11],2.5,2.5,1);
  beam([tipX+3,tipY+tipHeight,tip+tipWidth],[tipX+22,tipY+tipHeight-9,tip+tipWidth+3],2.5,2.5,1);
  for(const z of [-13,13])beam([-25,86,z],[-8,121,z>0?8:-8],4,3);
  const [hookX,headY]=boom[boom.length-2], hookZ=center(boom[boom.length-2])[2];
  const tail=number===1?98:75;
  plate([hookX+4,tail+1,hookZ-2],[hookX+8,headY-8,hookZ+2]);
  plate([hookX+2,tail-22,hookZ-4],[hookX+20,tail+1,hookZ+4]);
  return solids;
}

export const l0DeckContours:Record<string,(parts:RoomParts)=>CargoSolid[]>={
  'l0-hatch-torn-2':hatchContour,
  'l0-hatch-torn-5':hatchContour,
  'l0-crane-1':()=>craneContour(1),
  'l0-crane-2':()=>craneContour(2),
};
