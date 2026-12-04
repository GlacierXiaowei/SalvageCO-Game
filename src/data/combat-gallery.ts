import { LAB_MODELS } from './game-models.ts';
import { FREIGHTER_PREVIEW_X } from './room-modules.ts';
import { RoomParts } from './room-models.ts';
import type { V3 } from './voxel-shapes.ts';
import type { Quat } from '../logic/placement.ts';

const floor = -25;
const add = (a: V3, b: V3): V3 => [a[0]+b[0], a[1]+b[1], a[2]+b[2]];
const worldAt = (p: V3): V3 => add(p, [FREIGHTER_PREVIEW_X,0,0]);

function bulkhead() {
  const p = new RoomParts('combat-bulkhead');
  p.block([-1.5,0,-.125],[1.5,3.25,.125],'wall-mid');
  p.block([-1.5,2.5,-.13],[1.5,3.18,.14],'wall-top',false);
  for (const x of [-1.375,1.375]) {
    p.cbox([x-.09,0,-.18],[x+.09,3.25,.18],.055,'door-frame',true);
    for (const y of [.25,1.5,2.875]) p.drum(2,[x,y,.18],.055,.035,'worn-steel');
  }
  p.block([-1.36,.56,.125],[1.36,.63,.16],'marine-brass',false);
  return p;
}

function bench() {
  const p = new RoomParts('combat-bench');
  p.cbox([-1.05,.86,-.75],[1.05,1,.75],.085,'door-frame',true);
  p.block([-.97,.99,-.69],[.97,1.045,.69],'canvas',true);
  for (const x of [-.84,.84]) for (const z of [-.56,.56])
    p.cbox([x-.10,.02,z-.10],[x+.10,.88,z+.10],.04,'wall-rib',true);
  p.block([-.9,.16,-.62],[.9,.23,.62],'paint-navy',true);
  p.relief([.99,.87,-.67],[1.06,.99,.67],[2,1],(u,v)=>Math.floor((u+v)*8)%2===0,'marine-brass');
  return p;
}

function lintel() {
  const p=new RoomParts('combat-lintel');
  p.block([-.75,2.38,-.125],[.75,3.25,.125],'wall-top');
  p.relief([-.75,2.38,.125],[.75,2.51,.19],[0,1],(x,y)=>Math.floor(6*(x+y))%2===0,'hazard');
  return p;
}

function dummy() {
  const p=new RoomParts('combat-dummy');
  p.cbox([-.35,-.90,-.35],[.35,-.76,.35],.10,'door-frame');
  p.lathe([0,-.78,0],.65,.14,y=>y<.12?.14:.10,'worn-steel');
  p.rbox([-.33,-.34,-.20],[.33,.55,.20],.13,'wood-walnut');
  for (const x of [-.20,0,.20]) p.rbox([x-.08,-.27,.18],[x+.08,.49,.24],.04,'teak');
  for (const y of [-.15,.33]) p.block([-.31,y,-.22],[.31,y+.07,.25],'paint-navy',false);
  p.lathe([0,.48,0],.42,.23,y=>y<.06?.12:y>.34?.16:.23,'wood-light');
  for (const [r,paint] of [[.225,'enamel-cream'],[.16,'enamel-red'],[.095,'enamel-cream']] as const)
    p.drum(2,[0,.08,.26+(.225-r)*.5],r,.032,paint);
  return p;
}

function dummyShield() {
  // 护盾靶专用实体体素铁甲护板（外包覆盖木桩躯干与靶面，无穿模；破盾时整体移除露出木桩）
  const p=new RoomParts('combat-armour');
  // 正面主重装甲（避开靶盘最大 z = 0.292，从 z = 0.30 起）
  p.cbox([-.40,-.36,.30],[.40,.54,.38],.04,'worn-steel');
  p.block([-.42,-.24,.36],[.42,-.14,.41],'platinum-deep',false);
  p.block([-.42,.32,.36],[.42,.42,.41],'platinum-deep',false);
  p.block([-.07,-.14,.36],[.07,.32,.40],'platinum-deep',false);
  // 两侧包翼侧护板
  for (const s of [-1,1]) {
    p.cbox([s*.36,-.32,-.14],[s*.44,.48,.35],.03,'oxidized-steel');
    p.block([s*.38,-.22,.02],[s*.45,.38,.18],'platinum-deep',false);
    for (const y of [-.19,.37]) p.drum(2,[s*.28,y,.41],.035,.02,'marine-brass');
  }
  // 背部横向固定钢箍
  p.block([-.40,.04,-.26],[.40,.18,-.21],'platinum-deep',false);
  return p;
}

export const COMBAT_SCENERY = [bench(),bulkhead(),lintel(),dummy(),dummyShield()];
const [table,wall,header] = COMBAT_SCENERY;
const blocks: {parts:RoomParts;pos:V3}[] = [];
const place = (parts:RoomParts,x:number,z:number) => blocks.push({parts,pos:[x,floor,z]});
// Two wing walls frame a 1.5 m opening behind the close targets. The right lane
// stays clear all the way to the distant backstop.
place(wall,-.75,-2.0);
place(header,1.5,-2.0);
place(wall,3.75,-2.0);
for (const x of [-5,-2,1,4,7]) place(wall,x,-17.5);
const stations=Array.from({length:8},(_,i)=>[ -4.7,floor,3.5-i*1.55 ] as V3);
for(const [x,,z] of stations) place(table,x,z);

// Grip offsets in half-voxels (1/128 m), measured against the assembled
// silhouettes including the exposed blade, dart and needle. The mat snaps to 33/32 m.
const exhibitGrips: readonly V3[]=[
  [10,8,-28],[52,20,0],[35,15,-5],[20,16,-8],
  [42,21,-16],[0,5,0],[23,11,-7],[6,7,0],
];

const platform = {pos:[0,floor-.125,-6] as V3, size:[17,.25,25] as V3};
const target = (id:string,x:number,z:number,shield=false,movable=true)=>({
  id, pos:worldAt([x,floor+.9,z]), size:[.72,1.8,.72] as V3, shield,movable
});
export const COMBAT_LAYOUT = {
  spawn:worldAt([0,floor+1.25,2]),
  solids:[
    {min:worldAt([-8.5,floor-.25,-18.5]),max:worldAt([8.5,floor,6.5])},
    ...blocks.flatMap(({parts,pos})=>parts.solids.map(({min,max})=>({
      min:worldAt(add(min,pos)), max:worldAt(add(max,pos))
    })))
  ],
  targets:[target('近靶 A',0,.35),target('近靶 B',0,-.60),target('近靶 C',-.83,-.14),
    target('近靶 D',.86,-.55),target('护盾靶',2.8,.15,true),target('9.8 m 靶',5.9,-7.8,false,false),
    target('12.6 m 靶',6.95,-10.6,false,false)]
};

export function combatGallery() {
  type Piece = {key:string; pos:V3; turns:number; outside:false; parts:()=>RoomParts; meshQuat?:Quat; deckSize?:V3};
  const pieces:Piece[] = blocks.map(({parts,pos})=>({key:parts.model.id,pos,turns:0,outside:false,parts:()=>parts}));
  pieces.push({key:'plate',pos:platform.pos,deckSize:platform.size,turns:0,outside:false,parts:()=>new RoomParts('plate')});
  LAB_MODELS.forEach((model,i)=>{
    const [x,y,z]=exhibitGrips[i];
    const base=add(stations[i],[x/128,33/32+y/128,z/128]);
    // Equipment lies on its side; the mine stands upright and the lenses face the aisle.
    const side=i!==5 && i!==7;
    const direction=i===7?-1:1;
    const meshQuat:Quat=side?[.5,.5,.5,.5]:[0,direction*Math.SQRT1_2,0,Math.SQRT1_2];
    const exhibit=(key:string,[dx,dy,dz]:V3)=>pieces.push({
      key,pos:add(base,side?[dz,dx,dy]:[direction*dz,dy,-direction*dx]),meshQuat,
      turns:0,outside:false,parts:()=>new RoomParts(key)});
    exhibit(model.key,[0,0,0]);
    for(const part of model.parts) exhibit(part.key,part.at);
  });
  return {pieces,views:[{eye:[0,floor+1.25,2] as V3,look:[0,floor+1.25,0] as V3}]};
}
