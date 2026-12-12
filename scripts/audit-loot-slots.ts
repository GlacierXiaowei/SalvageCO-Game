import { shipLayout, doorCenterOffset, add, rotate } from '../src/logic/freighter-layout.ts';
import { containerPoint, containerDrop, containerPose, quatMul, turnY, type Quat } from '../src/logic/placement.ts';
import { CONTAINER_MODELS, containerSolids } from '../src/data/game-models.ts';
import { meshVoxels } from '../src/logic/voxel-mesh.ts';
import { voxelizeModel } from '../src/logic/voxelize.ts';
import type { LootSlotSpec } from '../src/data/freighter-loot-slots.ts';
import type { ContainerKind } from '../src/data/config.ts';
import type { V3 } from '../src/data/voxel-shapes.ts';
import type { CargoSolid } from '../src/data/l0-cargo.ts';

type Box = { min:V3; max:V3; key:string; moving?:boolean; locker?:string; axes?:V3[]; center?:V3; half?:V3 };

const xyz = (f:(i:number)=>number):V3 => [f(0),f(1),f(2)];
const dot = (a:V3,b:V3) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
function spin(q:Quat,v:V3):V3 {
  const [x,y,z,w]=q;
  const [a,b,c]=quatMul(quatMul(q,[...v,0]),[-x,-y,-z,w]);
  return [a,b,c];
}
function bounds(points:V3[],key:string,pad=0):Box {
  return {key,min:xyz(i=>Math.min(...points.map(p=>p[i]))-pad),max:xyz(i=>Math.max(...points.map(p=>p[i]))+pad)};
}
function corners(min:V3,max:V3):V3[] {
  return Array.from({length:8},(_,n)=>xyz(i=>n&(1<<i)?max[i]:min[i]));
}

export function scene(seed:number) {
  const {pieces,ship}=shipLayout(seed);
  const boxes:Box[]=[];
  for(const p of pieces) {
    const key=p.key;
    const plate=(pos:V3,size:V3)=>boxes.push({key,min:xyz(i=>pos[i]-size[i]/2),max:xyz(i=>pos[i]+size[i]/2)});
    if(p.deckSize){plate(p.pos,p.deckSize);continue;}
    if(p.plates){for(const b of p.plates)plate(b.pos,b.size);continue;}
    const part=p.parts();
    const ranges=part.cabinLocker;
    const base=p.yaw??-p.turns*Math.PI/2;
    for(const [index,{min,max,quat}] of (part.solids as CargoSolid[]).entries()) {
      if(p.opened!==undefined) {
        const travel=p.openAngle??Math.PI/2;
        const half=p.key.endsWith('-b')?1:.8125;
        const points=corners(min,max);
        // A corner moves on a circle of radius <= 2.2 m. Expand by half an angular step.
        for(let i=p.fixedSwing?0:-96;i<=96;i++) {
          const angle=i*travel/96;
          const center=add(p.pos,rotate(doorCenterOffset(half,angle,p.hingeDepth??0,p.flipHinge),p.turns));
          const q=turnY(base+(p.flipHinge?-angle:angle));
          const pad=2.2*travel/192;
          const box=bounds(points.map(v=>add(center,spin(q,v))),'door:'+key,pad);
          box.axes=[0,1,2].map(j=>spin(q,xyz(i=>Number(i===j))));
          box.moving=Math.abs(i)!==96;
          box.center=add(center,spin(q,xyz(i=>(min[i]+max[i])/2)));
          box.half=xyz(i=>(max[i]-min[i])/2+pad);
          boxes.push(box);
        }
        continue;
      }
      const center=add(p.pos,spin(turnY(base),xyz(i=>(min[i]+max[i])/2)));
      const half=xyz(i=>(max[i]-min[i])/2);
      const q=quat?quatMul(turnY(base),quat):turnY(base);
      const box=bounds(corners(xyz(i=>-half[i]),half).map(v=>add(center,spin(q,v))),key);
      if(quat || p.yaw) {
        box.axes=[0,1,2].map(j=>spin(q,xyz(i=>Number(i===j))));
        box.half=half; box.center=center;
      }
      if(ranges && index>=ranges.solids[0] && index<ranges.solids[1])box.locker=key;
      boxes.push(box);
    }
  }
  return {boxes,ship,pieces};
}

// Project onto the hull's local axes as well as world axes (conservative for compound rotations).
export function overlaps(a:Box,b:Box) {
  for(let i=0;i<3;i++)if(a.min[i]>=b.max[i]-1e-7 || b.min[i]>=a.max[i]-1e-7)return false;
  if(!b.axes)return true;
  const delta=xyz(i=>(a.min[i]+a.max[i])/2-b.center![i]);
  const radius=xyz(i=>(a.max[i]-a.min[i])/2);
  return b.axes.every((v,i)=>Math.abs(dot(delta,v))<b.half![i]+dot(radius,xyz(j=>Math.abs(v[j])))-1e-7);
}

const cache=new Map<ContainerKind,Box[]>();
function envelope(kind:ContainerKind) {
  if(cache.has(kind))return cache.get(kind)!;
  const model=CONTAINER_MODELS[kind];
  const boxes:Box[]=[];
  for(const part of ['body','lid'] as const) {
    const {positions}=meshVoxels(voxelizeModel(model[part]));
    const points=containerSolids(kind,part).flatMap(b=>corners(b.min,b.max));
    for(let i=0;i<positions.length;i+=3)points.push(xyz(j=>positions[i+j]+(part==='lid'?model.hinge[j]:0)));
    const {min,max}=bounds(points,part);
    if(part==='body'){
      boxes.push({min,max,key:part});
      continue;
    }
    const axis=model.axis==='x'?1:0;
    const segments=new Map<number,V3[]>();
    for(const v of points) {
      const j=Math.floor(v[axis]*16);
      if(!segments.has(j))segments.set(j,[]);
      segments.get(j)!.push(v);
    }
    const local=[...segments.values()].flatMap(group=>{
      const b=bounds(group,part);
      return corners(b.min,b.max).map(v=>xyz(i=>v[i]-model.hinge[i]));
    });
    // Sub-millimetre sagitta between consecutive samples; the hinge axis never moves.
    for(let i=0;i<=64;i++) {
      const lid=containerPose([0,0,0],model,i/64,'north').lid;
      const b=bounds(local.map(v=>add(model.hinge,spin(lid.quat,v))),part);
      const axis=model.axis==='x'?0:1;
      boxes.push({key:part,min:xyz(j=>b.min[j]-(axis===j?0:.00025)),max:xyz(j=>b.max[j]+(axis===j?0:.00025))});
    }
  }
  cache.set(kind,boxes);
  return boxes;
}

export function world(slot:LootSlotSpec,kind:ContainerKind) {
  const origin=containerPose(slot.pos,CONTAINER_MODELS[kind],0,slot.facing).body.pos;
  const point=(v:V3)=>containerPoint(origin,v,slot.facing);
  return envelope(kind).map(b=>bounds([point(b.min),point(b.max)],b.key));
}

export function check(slot:LootSlotSpec,kind:ContainerKind,near:Box[]) {
  const {pos,facing}=slot;
  const [body,...motion]=world(slot,kind);
  const supported=(v:V3)=>near.some(b=>!b.axes && Math.abs(b.max[1]-v[1])<=.01 &&
    b.min[0]<=v[0]+1e-7 && b.max[0]>=v[0]-1e-7 && b.min[2]<=v[2]+1e-7 && b.max[2]>=v[2]-1e-7);
  for(const x of [body.min[0],pos[0],body.max[0]])for(const z of [body.min[2],pos[2],body.max[2]])
    if(!supported([x,body.min[1],z]))return 'floor';
  for(const b of [body,...motion]){
    const hit=near.find(o=>overlaps(b,o));
    if(hit)return b.key+':'+hit.key;
  }
  const clear = near.filter(b=>!b.moving);
  const reaches = [[0,.77,.9],[0,.51,.86],[.65,.95,.64],[-.65,.95,.64],[0,1.12,.72]].some(([side,y,d])=>{
    const station=containerPoint(pos,[side,y,-d],facing);
    const player={min:xyz(i=>station[i]-.36),max:xyz(i=>station[i]+.36),key:'player'};
    return ![...clear,body,motion[0]].some(o=>overlaps(player,o) &&
      Math.hypot(...xyz(i=>Math.max(o.min[i]-station[i],station[i]-o.max[i],0)))<.36);
  });
  if(!reaches)return 'player';
  const count=kind==='small'?1:2;
  for(let i=0;i<count;i++){
    const {from,desired}=containerDrop(pos,kind,0,i,count,facing);
    if(!supported(desired))return 'drop-floor';
    const at=(t:number)=>xyz(j=>j===1 ? desired[j]+(from[j]-desired[j])*(1-t)*(1+2*t)
      : from[j]+(desired[j]-from[j])*t);
    for(let step=0;step<64;step++){
      const path=bounds([at(step/64),at((step+1)/64)],'flight');
      const flight={...path,min:xyz(j=>path.min[j]-(j===1?0:.13)),max:xyz(j=>path.max[j]+(j===1?.6:.13))};
      const obstacle=clear.find(o=>overlaps(flight,o));
      if(obstacle)return 'flight:'+obstacle.key;
    }
  }
}
