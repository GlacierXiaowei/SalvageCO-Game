import { ROOM_MODULES, SOCKET_SIZES, type RoomModuleId, type Side, type Socket } from './room-modules.ts';
import { DECAL_LIFT, type WorldDecal } from './decals.ts';
import { RoomCarving, beam, fittedFrame, heavyCeiling, heavyDeck, heavyWall, precisionCeiling, precisionDeck, precisionWall, finishedPrecisionWall, type AuditedCeilingPipe, type DeckGrid } from './room-kit.ts';
import { VOXEL_UNIT, box, custom, cyl, hash, rod, torus, type ModelLight, type V3, type VoxelModel } from './voxel-shapes.ts';

export type SampleRoom = 'CON-01' | 'CON-03' | 'RM-S01' | 'RM-M01' | 'RM-L02';
export type DoorState = 'open' | 'sealed';
type Doors = Readonly<Partial<Record<string, DoorState>>>;
export type RoomSolid = { min: V3; max: V3; quat?:[number,number,number,number] };
export const indoorLegacySolids = new WeakMap<RoomParts, RoomSolid[]>();
const U = VOXEL_UNIT.standard;
const snap = (n: number) => Math.round(n / U) * U;
const vector = (p: V3, fn: (n: number) => number): V3 => [fn(p[0]), fn(p[1]), fn(p[2])];
const cellCenter = (p: V3) => vector(p, n => n - U / 2);
const steel = 'door-frame', dark = 'wall-skirt', rim = 'marine-steel', pale = 'wall-top';
export const CARGO_CASE = { x: 2.96875, top: .65625, z: .3125 } as const;

export type UvScatterKey = 'uv-scatter-wall' | 'uv-scatter-ceiling';
export interface UvScatter { key: UvScatterKey; pos: V3; yaw?: number }

export function withoutCabinLocker(parts: RoomParts) {
  const { shapes: [a,b], solids: [c,d] } = parts.cabinLocker!;
  parts.model.shapes.splice(a,b-a);
  parts.solids.splice(c,d-c);
  delete parts.cabinLocker;
  return parts;
}

export class RoomParts extends RoomCarving {
  // Half-open ranges belong to this cabin instance, before packing.
  declare cabinLocker?: { shapes: [number, number]; solids: [number, number] };
  declare auditMark?: (kind:string,name:string)=>void;
  declare auditReplaceSolid?: (before:RoomSolid,after:RoomSolid[])=>void;
  declare auditPipe?: (pipe:AuditedCeilingPipe)=>void;
  precisionPatina(side:Side,face:number,half:number,doors:Opening[]) {
    const id=this.model.id as RoomModuleId;
    precisionPatina(this,id,side,face,half,doors,WALL_IMPACTS[id],WALL_STAINS[id]);
  }
  model: VoxelModel;
  solids: RoomSolid[] = [];
  decals: WorldDecal[] = [];
  scatters: UvScatter[] = [];
  constructor(id: string) {
    super();
    // Cell k covers [k*u,(k+1)*u]. Thus meshed edges and collision bounds coincide.
    this.model = { id, unit: U, pedestal: false, role: 'scenery', pivot: [-U/2,-U/2,-U/2], shapes: [] };
  }
  block(lo: V3, hi: V3, paint: string, solid = true) {
    const min = vector(lo, snap), max = vector(hi, snap);
    this.model.shapes.push(box(min, vector(max, n => n - U), paint));
    if (solid) this.solids.push({ min, max });
  }
  bar(a: V3, b: V3, radius: number, paint: string, solid = false) {
    this.model.shapes.push(rod(cellCenter(a), cellCenter(b), radius, paint));
    if (!solid) return;
    // Split diagonal rods where a single bounding box would fill the space beside them.
    const spans = a.map((n,i) => Math.abs(b[i]-n)).sort((x,y)=>y-x);
    const count = Math.max(1,Math.ceil(spans[1]/radius));
    const at = (i: number, t: number) => a[i]+(b[i]-a[i])*t;
    const edge = (i: number, step: number, upper: boolean) => {
      const start = at(i,step/count), end = at(i,(step+1)/count);
      return upper ? Math.max(start,end)+radius : Math.min(start,end)-radius;
    };
    for (let step=0;step<count;step++) this.solids.push({
      min:[edge(0,step,false),edge(1,step,false),edge(2,step,false)],
      max:[edge(0,step,true),edge(1,step,true),edge(2,step,true)],
    });
  }
  drum(axis: 0|1|2, center: V3, radius: number, half: number, paint: string, solid = false) {
    this.model.shapes.push(cyl(axis, cellCenter(center), radius, half, paint));
    if (!solid) return;
    const ext: V3 = [axis===0?half:radius, axis===1?half:radius, axis===2?half:radius];
    this.solids.push({
      min: [snap(center[0]-ext[0]), snap(center[1]-ext[1]), snap(center[2]-ext[2])],
      max: [snap(center[0]+ext[0]), snap(center[1]+ext[1]), snap(center[2]+ext[2])],
    });
  }
  translated(offset: V3, draw: (parts:RoomParts)=>void) {
    const source=new RoomParts(this.model.id);
    draw(source);
    const move=([x,y,z]:V3):V3=>[x+offset[0],y+offset[1],z+offset[2]];
    const local=([x,y,z]:V3):V3=>[x-offset[0],y-offset[1],z-offset[2]];
    for(const s of source.model.shapes){
      switch(s.kind){
        case 'ellipsoid': case 'cylinder': this.model.shapes.push({...s,center:move(s.center)}); break;
        case 'box': this.model.shapes.push({...s,min:move(s.min),max:move(s.max)}); break;
        case 'custom': this.model.shapes.push({...s,min:move(s.min),max:move(s.max),inside:q=>s.inside(local(q))}); break;
        case 'pattern': this.model.shapes.push({...s,min:move(s.min),max:move(s.max),materialAt:q=>s.materialAt(local(q))}); break;
      }
    }
    for(const s of source.solids)this.solids.push({min:move(s.min),max:move(s.max)});
    for(const decal of source.decals)this.decals.push({...decal,pos:move(decal.pos)});
    for(const light of source.model.lights??[])(this.model.lights??=[]).push({...light,at:move(light.at)});
    for(const scatter of source.scatters)this.scatters.push({...scatter,pos:move(scatter.pos)});
  }
}

function ceilingTube(p: RoomParts, x: number, ceiling: number, z: number) {
  p.block([x-.625,ceiling-.09375,z-.125],[x+.625,ceiling,z+.125],'rust-dark',false);
  p.drum(0,[x-.34,ceiling-.125,z],.05,.18,'tube-seafoam');
  p.drum(0,[x+.44,ceiling-.125,z],.05,.08,'tube-seafoam');
  for(const end of [x-.54,x+.54])
    p.block([end-.0625,ceiling-.1875,z-.09],[end+.0625,ceiling-.0625,z+.09],steel,false);
  p.bar([x+.25,ceiling-.0625,z],[x+.16,ceiling-.25,z+.04],U,'rust');
  p.bar([x+.16,ceiling-.25,z+.04],[x+.02,ceiling-.31,z+.06],U,dark);
}

function fallenSheet(p: RoomParts, x: number, z: number, width: number, reach: number, lift: number, solid = false) {
  const right = snap(x+width)-U, back = snap(z+reach)-U;
  p.model.shapes.push(custom([snap(x),0,snap(z)],[right,snap(lift)+U,back],
    ([a,y,b]) => {
      const t = (b-z)/reach;
      const top = snap(lift*t);
      return a < right - snap(t*.25) && y >= top-U && y <= top;
    },'rust-dark'));
  for (const edge of [x+3*U,x+width*.55])
    p.bar([edge,U,z],[edge,lift*.87,z+reach*.87],U,'wall-rib',solid);
  if (solid) {
    const mid = snap(z + reach * .5);
    p.solids.push(
      { min: [snap(x), 0, snap(z)], max: [snap(x+width), snap(lift*.55)+U, mid] },
      { min: [snap(x), 0, mid], max: [snap(x+width-.15), snap(lift)+U, snap(z+reach)] },
    );
  }
}

function silt(p: RoomParts, x: number, z: number, width: number, depth: number) {
  p.model.shapes.push(custom([snap(x-width),0,snap(z-depth)],[snap(x+width),2*U,snap(z+depth)],
    ([a,y,b]) => {
      const edge = ((a-x)/width)**2 + ((b-z)/depth)**2;
      return edge < 1-y*10+.17*Math.sin(29*a+19*b);
    },'grime'));
}

// Fastened to the deck beside a leak. Each blade grows from the same holdfast.
function kelp(p: RoomParts, x: number, z: number, height: number, base = 0, solid = false) {
  p.drum(1,[x,base+U,z],.13,U,'algae');
  for(const [dx,dz,h] of [[-.16,.04,.72],[.03,-.07,1],[.18,.08,.62],[-.07,.15,.49]]) {
    for(let k=0;k<8;k++) {
      const t=k/8, cx=x+dx*t+.06*Math.sin(5*t), cz=z+dz*t;
      const half=k===7 ? U : 2*U;
      p.block([cx-half,base+t*h*height,cz-U],[cx+half,base+(k+1)/8*h*height+U,cz+U],k<3?'kelp-green':'kelp-olive',false);
    }
  }
  if (solid) p.solids.push({
    min: [snap(x-.16), snap(base), snap(z-.16)],
    max: [snap(x+.16), snap(base+height), snap(z+.16)],
  });
}

type Opening = { mid: number; width: number; sill: number; top: number; open: boolean; frameStyle?:number; raw?:boolean };
type Impact = readonly [
  side: Side, along: number, y: number, halfWidth: number, halfHeight: number,
  shape: 'dent' | 'chip' | 'scrape',
];
const IMPACTS: Record<SampleRoom, readonly Impact[]> = {
  'CON-01': [['starboard',.91,1.28,.61,.45,'chip'], ['port',-1.07,.53,.51,.29,'scrape']],
  'CON-03': [],
  'RM-S01': [['stern',-.94,1.91,.76,.53,'chip'], ['starboard',-.92,2.28,.47,.38,'dent']],
  'RM-M01': [['port',2.16,1.98,.52,.54,'dent'], ['starboard',-1.36,1.45,1.26,.62,'scrape']],
  'RM-L02': [['port',-5.75,4.35,.78,.56,'chip'], ['starboard',3.45,4.42,.85,.54,'dent'],
    ['stern',-.95,4.25,.88,.58,'dent'], ['bow',1.15,4.18,.82,.52,'scrape'],
    ['starboard',-1.85,1.55,.76,.54,'chip'], ['stern',.06,1.48,.72,.56,'chip']],
};

type LargeRoom = 'RM-L01'|'RM-L03';
type SmallDetailRoom = 'RM-S03'|'RM-S04'|'RM-S05';
const SMALL_IMPACTS:Record<SmallDetailRoom,readonly Impact[]>={
  'RM-S03':[['bow',-1.55,1.7,.42,.30,'chip'],['starboard',.64,2.1,.50,.27,'scrape']],
  'RM-S04':[['stern',1.8,1.45,.50,.36,'dent'],['port',-.84,2.18,.43,.24,'scrape']],
  'RM-S05':[['bow',1.38,1.85,.36,.44,'scrape'],['port',.74,1.48,.42,.30,'chip']],
};
const SMALL_STAINS:Record<SmallDetailRoom,readonly Stain[]>={
  'RM-S03':[['bow',1.46,.94,.30,.45,'gray'],['starboard',-.8,1.8,.4,.62,'gray']],
  'RM-S04':[['port',.64,1.66,.42,.50,'brown'],['stern',-1.43,.81,.33,.44,'gray']],
  'RM-S05':[['port',-.63,2.06,.38,.48,'gray'],['stern',.81,.48,.4,.38,'brown']],
};
type MediumDetailRoom = 'RM-M02'|'RM-M03'|'RM-M04';
const MEDIUM_IMPACTS: Record<MediumDetailRoom, readonly Impact[]> = {
  'RM-M02': [['port',-1.85,1.88,.68,.52,'chip'], ['starboard',1.65,1.72,.74,.50,'dent'],
    ['bow',1.85,1.82,.56,.48,'scrape']],
  'RM-M03': [['starboard',-2.15,1.82,.70,.52,'chip'], ['bow',-1.85,1.75,.58,.50,'dent'],
    ['port',-2.05,1.95,.64,.48,'scrape']],
  'RM-M04': [['starboard',1.75,1.86,.72,.52,'dent'], ['bow',-1.78,1.82,.58,.48,'chip'],
    ['stern',-1.95,1.94,.54,.46,'scrape']],
};
const MEDIUM_STAINS: Record<MediumDetailRoom, readonly Stain[]> = {
  'RM-M02': [['port',.45,2.05,.56,.68,'gray'], ['starboard',-1.95,1.85,.54,.70,'brown'],
    ['stern',-.95,1.92,.48,.66,'gray']],
  'RM-M03': [['starboard',2.25,1.78,.54,.68,'brown'], ['bow',1.90,1.92,.46,.64,'gray'],
    ['stern',2.05,1.88,.52,.70,'brown']],
  'RM-M04': [['starboard',-.15,2.02,.54,.66,'gray'], ['bow',1.75,1.90,.48,.62,'brown'],
    ['stern',1.88,1.96,.50,.64,'gray']],
};
const upperImpacts:Record<LargeRoom,readonly Impact[]>={
  'RM-L01':[['port',-6.1,4.48,.72,.56,'chip'],['starboard',2.05,4.09,.8,.48,'dent'],
    ['stern',3.12,4.57,.74,.45,'dent'],['bow',-1.34,3.84,.92,.42,'scrape']],
  'RM-L03':[['port',-2.06,4.65,.73,.52,'chip'],['starboard',6.09,4.17,.81,.56,'dent'],
    ['stern',-1.18,4.48,.88,.54,'chip'],['bow',3.14,4.24,.65,.49,'scrape']],
};

type Stain = readonly [
  side: Side, along: number, y: number, halfWidth: number, halfHeight: number, tone: 'brown' | 'gray',
];
const STAINS: Record<SampleRoom|LargeRoom, readonly Stain[]> = {
  'RM-L01':[['port',1.45,4.28,.78,.76,'brown'],['starboard',-3.12,4.53,1.12,.81,'gray'],
    ['stern',-.54,4.04,.58,.86,'brown'],['bow',2.33,4.56,.87,.59,'gray']],
  'RM-L03':[['port',3.72,4.10,.78,.88,'brown'],['starboard',-1.56,4.43,.86,.77,'gray'],
    ['stern',2.81,4.17,.88,.91,'brown'],['bow',-.84,4.61,.75,.72,'gray']],
  'CON-01': [['port',1.39,1.76,.53,.65,'gray']],
  'CON-03': [],
  'RM-S01': [['port',1.19,1.94,.42,.72,'brown'], ['stern',1.29,2.24,.39,.32,'gray']],
  'RM-M01': [['starboard',2.82,2.05,.51,.75,'gray'], ['bow',1.44,1.8,.32,.57,'brown']],
  'RM-L02': [['port',5.85,4.15,.76,.82,'brown'], ['starboard',-4.15,4.55,.92,.78,'gray'],
    ['stern',1.45,4.72,.68,.84,'gray'], ['bow',-1.65,4.65,.74,.76,'brown']],
};

function impactDepth(shape: Impact[5], u: number, v: number) {
  switch (shape) {
    case 'dent': {
      const crater = 1-Math.hypot((u+.12)*1.23, (v+.12-u*.24)*1.28);
      const nick = .69-Math.hypot((u-.46)*1.65, (v-.24)*2);
      return Math.max(crater, nick) + .055*Math.sin(11*u+6*v);
    }
    case 'chip': {
      const edge = Math.max((u+.13)*1.35, (-u-.13)*1.62, (v+.06)*1.52,
        (-v-.06+u*.42)*1.54, (u-v)*1.15);
      return 1-edge + .07*Math.sin(15*u-9*v);
    }
    case 'scrape': {
      const track = u<-.24 ? -.12+u*.46 : -.24+u*.25;
      return 1-Math.max(Math.abs(v-track)*4.4, Math.abs(u+.1)*1.15) + .035*Math.sin(u*22);
    }
  }
}

function finishSample(id: RoomModuleId): SampleRoom {
  if (id in IMPACTS) return id as SampleRoom;
  if (id.startsWith('RM-L')) return 'RM-L02';
  if (id.startsWith('RM-M')) return 'RM-M01';
  return id.startsWith('CON') ? 'CON-03' : 'RM-S01';
}

const PRECISION_IMPACT_EDGE = .10;
const WALL_IMPACTS:Record<RoomModuleId,readonly Impact[]>={
  ...IMPACTS,...SMALL_IMPACTS,...MEDIUM_IMPACTS,...upperImpacts,
  'CON-02':[['port',1.04,2.12,.40,.34,'chip'],['bow',-1.08,1.66,.31,.51,'scrape']],
  'CON-04':[],
  'RM-S02':[['stern',-.45,1.63,.53,.34,'chip'],['port',.98,1.86,.44,.30,'scrape']],
};
const WALL_STAINS:Record<RoomModuleId,readonly Stain[]>={
  ...STAINS,...SMALL_STAINS,...MEDIUM_STAINS,
  'CON-02':[['starboard',.45,1.82,.34,.59,'gray'],['stern',-1.22,.68,.23,.33,'brown']],
  'CON-04':[],
  'RM-S02':[['bow',1.66,1.97,.36,.49,'gray'],['starboard',-.56,1.49,.42,.60,'brown']],
};
const nearOpenDoor = (doors:Opening[],along:number,y:number) =>
  doors.some(d=>d.open&&Math.abs(along-d.mid)<d.width/2+.13&&y<d.top+.15);

function precisionPatina(p:RoomParts,id:RoomModuleId,side:Side,face:number,half:number,doors:Opening[],
  impacts:readonly Impact[],stains:readonly Stain[]=WALL_STAINS[id]) {
  p.auditMark?.('base',`${side} wall plate`);
  const end=side==='stern'||side==='bow', sign=face>0?-1:1;
  const plate=id==='RM-M01'&&!end&&Math.abs(face)<=3?U:4*U;
  const at=(a:number,y:number,depth:number):V3=>end?[face+depth,y,a]:[a,y,face+depth];
  const stamps=(a:number,y:number,w:number,h:number,paint:(u:number,v:number,layer:number,worldY:number)=>string|null|undefined)=>{
    const front=sign>0?plate-U:-plate;
    p.model.shapes.push({kind:'pattern',min:at(Math.max(-half,a-w),y-h,Math.min(0,front)),
      max:at(Math.min(half-U,a+w),y+h,Math.max(sign<0?-U:0,front)),materialAt(q){
        const n=q[end?2:0],v=q[1];
        if(nearOpenDoor(doors,n,v))return;
        const layer=Math.floor(((q[end?0:2]+U/2)-face)*sign/U);
        return paint((n-a)/w,(v-y)/h,layer,v);
      }});
  };
  for(const [s,a,y,w,h,tone] of stains){
    if(s!==side)continue;
    stamps(a,y,w,h,(u,v,layer,worldY)=>{
      if(layer!==plate/U-1)return;
      const plume=Math.max(0,1-Math.hypot((u+.11*Math.sin(5*v+a))/.77,(v-.12*u)/.78));
      const run=Math.max(0,1-Math.hypot((u-.27+.1*v)/.24,(v+.25)/.69));
      const strength=Math.min(4,Math.floor((plume*.8+run*.46)*(1-u*u)*(1-v*v)*5+.62));
      if(strength>0)return `wall-${worldY>=1.25?'top':'mid'}-${tone}-${strength}`;
    });
  }
  for(const [s,a,y,w,h,shape] of impacts){
    if(s!==side)continue;
    stamps(a,y,w,h,(u,v,layer,worldY)=>{
      const depth=impactDepth(shape,u,v);
      if(depth<PRECISION_IMPACT_EDGE)return;
      const bank=Math.max(0,plate/U-1-(depth>.72?3:depth>.4?2:1));
      if(layer>bank)return null;
      if(layer===bank)return depth>.70?'oxidized-steel':`wall-${worldY>=1.25?'top':'mid'}-gray-${depth>.38?4:2}`;
    });
  }
}

function wall(p: RoomParts, side: Side, face: number, half: number, height: number, doors: Opening[], id: RoomModuleId) {
  const end = side === 'stern' || side === 'bow', positive = side === 'stern' || side === 'starboard';
  const at = (along: number, y: number, depth: number): V3 =>
    end ? [face+depth,y,along] : [along,y,face+depth];
  const panel = (a: number, b: number, low: number, high: number, inside: number, outside: number, paint: string, solid = true) => {
    if (snap(b) <= snap(a) || snap(high) <= snap(low)) return;
    const near = positive ? face-inside : face+outside, far = positive ? face-outside : face+inside;
    p.block(at(a,low,near-face),at(b,high,far-face),paint,solid);
  };
  // Partition walls into solid rectangles rather than covering a visual hole with a collider.
  const spans = doors.filter(d => d.open);
  if (id==='RM-L02' && side==='port') {
    const profile = [2.25,2.75,3,3.1875,3,3.125,2.875,2.375];
    profile.forEach((top,i) => spans.push({ mid:i-3.5,width:1,sill:i===0 || i===7 ? 0.375 : 0,top,open:true }));
  }
  const inOpening = (along: number, y: number, margin: number) => spans.some(d =>
    Math.abs(along-d.mid)<d.width/2+margin && y>=d.sill && y<d.top+margin);
  const stops = [...new Set([-half,half,...spans.flatMap(d => [snap(d.mid-d.width/2),snap(d.mid+d.width/2)])])].sort((a,b)=>a-b);
  for (let i=1; i<stops.length; i++) {
    const a=stops[i-1], b=stops[i], middle=(a+b)/2;
    const hole = spans.find(d => Math.abs(middle-d.mid)<d.width/2);
    const skin = (low: number, high: number) => {
      panel(a,b,low,high,.125,0,pale);
      panel(a,b,low,Math.min(high,1.3125),.125,0,'wall-mid',false);
      panel(a,b,low,Math.min(high,.21875),.125,0,dark,false);
      for(let rib=2*Math.floor(a/2); rib<b; rib+=2) {
        panel(Math.max(a,rib),Math.min(b,rib+.1875),low,high,.125,.09375,'wall-rib',false);
      }
    };
    if (hole) { skin(0,hole.sill); skin(hole.top,height); }
    else skin(0,height);
  }
  const sign = positive ? -1 : 1;
  const insideFace = positive ? -4*U : 3*U;
  for (const [stainSide,center,y,span,rise,tone] of STAINS[finishSample(id)]) {
    if (stainSide!==side) continue;
    p.model.shapes.push({
      kind:'pattern',
      min:at(center-span,y-rise,insideFace),
      max:at(center+span,y+rise,insideFace),
      materialAt(point) {
        if (inOpening(point[end?2:0],point[1],0) || Math.abs(point[end?2:0])>=half) return;
        const u = (point[end?2:0]-center)/span, v = (point[1]-y)/rise;
        const plume = Math.max(0,1-Math.hypot((u+.11*Math.sin(5*v+center))/.77,(v-.12*u)/.78));
        const run = Math.max(0,1-Math.hypot((u-.27+.1*v)/.24,(v+.25)/.69));
        const fade = (1-u*u)*(1-v*v);
        const density = (plume*.8+run*.46)*fade*(1+.16*Math.sin(u*15+v*8+center));
        const strength = Math.min(4,Math.floor(density*5+.62));
        if (strength>0) return `wall-${point[1]>=1.3125?'top':'mid'}-${tone}-${strength}`;
      },
    });
  }
  for (const [impactSide,along,y,span,rise,shape] of IMPACTS[finishSample(id)]) {
    if (Math.abs(along)-span>=half) continue;
    if (impactSide!==side) continue;
    const minDepth = positive ? -4*U : 0, maxDepth = positive ? -U : 3*U;
    p.model.shapes.push({
      kind:'pattern',
      min:at(Math.max(-half,along-span),Math.max(U,y-rise),minDepth),
      max:at(Math.min(half-U,along+span),Math.min(height-U,y+rise),maxDepth),
      materialAt(point) {
        const position = point[end?2:0];
        if (inOpening(position,point[1],2*U)) return;
        const rib = position-2*Math.floor(position/2);
        if (rib<.1875) return;
        const u = (position-along)/span;
        const depth = impactDepth(shape,u,(point[1]-y)/rise);
        if (depth<.12) return;
        const layer = Math.floor((point[end?0:2]+U/2-face)*sign/U);
        if(layer===0)return;
        const bank = depth>.74 && shape!=='scrape' ? 0 : depth>.41 ? 1 : 2;
        if (layer>bank) return null;
        if (layer===bank) {
          if (shape==='chip' && bank===0 && u<-.28) return 'oxidized-steel';
          const band = point[1]>=1.3125 ? 'top' : 'mid';
          return `wall-${band}-gray-${bank===2?2:4}`;
        }
      },
    });
  }
  for (const d of doors) {
    const a=snap(d.mid-d.width/2), b=snap(d.mid+d.width/2);
    const broken = (id==='CON-03' && side==='bow' && d.open) ||
      (id==='RM-L02' && side==='stern' && d.mid<0 && !d.open);
    panel(a-.125,a,.125,d.top+.125,.15625,.125,steel);
    panel(b,b+.125,.125,broken?.59:d.top+.125,.15625,.125,broken?'oxidized-steel':steel);
    panel(a,broken?d.mid+.25:b,d.top,d.top+.125,.15625,.125,steel);
    if (broken) {
      const inside = positive ? -1 : 1;
      const hinge = at(d.mid+.22,d.top+.06,inside*.17);
      const tip = d.open ? at(b+.11,d.top+.075,inside*.22) : at(d.mid+.57,d.top-.34,inside*.22);
      const end = d.open ? at(b+.36,d.top-.33,inside*.24) : at(d.mid+.92,d.top-.43,inside*.24);
      p.bar(hinge,tip,.0875,'worn-steel');
      p.bar(tip,end,.075,'oxidized-steel');
      const foot = at(b+.27,.09,inside*.79);
      const rest = at(b+.67,.42,inside*.19);
      p.bar(foot,rest,.09375,steel);
      p.bar(at(b+.36,.06,inside*.79),at(b+.76,.39,inside*.19),.0625,'oxidized-steel');
      p.solids.push({
        min:at(b+.18,0,Math.min(inside*.87,inside*.21)),
        max:at(b+.62,.28,Math.max(inside*.87,inside*.21)),
      });
    }
    panel(a,b,0,d.sill,.15625,.125,steel);
    if (!d.open) {
      panel(a,b,d.sill,d.top,.15625,.125,steel);
      panel(a+.125,b-.125,d.sill+.125,d.top-.125,.1875,.15625,'door-leaf');
      panel(d.mid-.21875,d.mid+.21875,1.05,1.125,.25,.1875,'marine-brass');
      const depth=face+(positive ? -.234375 : .234375);
      const center: V3=end ? [depth,1.09375,d.mid] : [d.mid,1.09375,depth];
      p.model.shapes.push(torus(end?0:2,cellCenter(center),.1875,U,'marine-brass'));
      panel(d.mid-U,d.mid+U,.90625,1.28125,.25,.21875,'marine-brass',false);
    }
  }
}

function corridorHydrant(p:RoomParts) {
    const x=-.45;
    p.rbox([x-.45,.96,-1.20],[x+.45,1.95,-.98],2*U,'paint-red');
    p.carve([x-.37,1.05,-1.125],[x+.37,1.86,-.96]);
    p.block([x-.37,1.05,-1.156],[x+.37,1.86,-1.125],'rust-dark',false);
    for(const r of [.095,.17,.245])p.ring(2,[x-.055,1.51,-1.06],r,.034,'canvas');
    p.drum(2,[x-.055,1.51,-1.06],.056,.044,'marine-brass');
    p.bar([x+.17,1.48,-1.05],[x+.24,1.24,-1.04],.038,'canvas');
    p.spike([x+.24,1.25,-1.04],[x+.17,1.10,-1.025],.055,.029,'marine-brass');
    p.ring(2,[x-.21,1.17,-1.045],.08,.023,'retro-coral');
    p.bar([x-.28,1.17,-1.045],[x-.14,1.17,-1.045],.021,'retro-coral');
    // The folded door is hinged to the jamb, with mitred ribs and a brass latch.
    const hinge=x-.44;
    p.model.shapes.push(custom([hinge-.23,1,-1.03],[hinge+.015,1.91,-.79],
      ([a,,z])=>Math.abs(z+1.01+(a-hinge)*.87)<.034,'paint-red'));
    for(const y of [1.13,1.73])p.drum(1,[hinge,y,-1.005],.045,.07,'worn-steel');
    p.block([hinge-.23,1.40,-.87],[hinge-.17,1.55,-.79],'marine-brass',false);
    p.solids.push({min:[x-.45,.96,-1.20],max:[x+.45,1.95,-.98]});
    for(let i=0;i<4;i++){
      const dx=i*.055;
      p.solids.push({min:[hinge-dx-.055,1,-1.04+dx*.87],max:[hinge-dx,1.91,-.96+dx*.87]});
    }
}

const galleryHeight=90*U;
function corridorCeiling(p:RoomParts,hx:number,hz:number,ship:boolean){
  const h=galleryHeight, top=ship?4:h+4*U;
  if(ship) galleryChannel(p,-hx+4*U,hx-4*U,-hz);
  // Split the ceiling around the recessed grille so its collision matches the pocket.
  for(let station=-hx;station<hx;station+=4){
    const end=Math.min(station+4,hx), x=(station+end)/2-.86;
    for(const [a,b,z,c,base] of [[station,x-.5,-hz,hz,h],[x+.5,end,-hz,hz,h],
      [x-.5,x+.5,-hz,-.15625,h],[x-.5,x+.5,.15625,hz,h],[x-.5,x+.5,-.15625,.15625,h+3*U]]){
      p.block([a,base,z],[b,top,c],steel);
    }
    for(let i=0;i<8;i++){
      const gx=x-.46875+i*.125;
      p.block([gx,h+U,-.15625],[gx+U,h+2*U,.15625],'worn-steel');
    }
    if(!ship) p.translated([(station+end)/2+.625,h,0],lamp=>{
      const fixture=buildCeilingLamp(false);
      lamp.model.shapes.push(...fixture.model.shapes);lamp.solids.push(...fixture.solids);
    });
  }
  if (!ship) p.drum(0,[0,h-.25,-hz+.4375],2*U,hx-.125,'copper-pipe',true);
}

// The channel bears directly against the 4U wall plate. Each bay owns its full run.
export function galleryChannel(p:RoomParts, start:number, end:number, wallZ:number) {
  const z=wallZ+4*U, y=galleryHeight-18*U;
  p.block([start,y,z],[end,y+4*U,z+U],'copper-pipe');
  for (const height of [y,y+3*U])
    p.block([start,height,z+U],[end,height+U,z+3*U],'copper-pipe');
}

export function corridorEnd(p:RoomParts,side:'bow'|'stern',through:boolean,portal:boolean){
  const hz=1.625,h=galleryHeight;
  if(through)galleryChannel(p,side==='bow'?-2:2-4*U,side==='bow'?-2+4*U:2,-hz);
  if (!portal) return;
  const x=(side==='bow'?-1:1)*(2-3*U);
  beam(p,x,h,hz,0,4*U,0,undefined,true);
  for (const s of [-1,1]) {
    const edge=s*(hz-4*U);
    const top=s<0?h-18*U:h-14*U;
    // Adjust the back of the post to the skirting and waist belt in each height band.
    for(const [a,b,back] of [[0,7*U,2*U],[7*U,39*U,0],[39*U,42*U,2*U],[42*U,top,0]]) {
      const z0=edge-s*back,z1=edge-s*4*U;
      p.block([x-2*U,a,Math.min(z0,z1)],[x+2*U,b,Math.max(z0,z1)],'wall-rib');
    }
  }
}

export type ShipVariant = 'ship' | 'bottom' | 'middle' | 'top';

function stairs(p: RoomParts, ceiling: number, variant?: ShipVariant, openWest=false, collision?: RoomSolid[]) {
  // Shifted east by ~1.0 m with 0.32 m treads so the west door opens onto a full solid lobby.
  const xStart = -.96, steps = 10, dx = .32, xEnd = xStart + steps * dx; // [-0.96, 2.24]
  const lowZ = .9, flightW = 1.56, highZ = lowZ + flightW;
  const landingLift = variant ? .75 : 0;
  for (let flight = 0; flight < 2; flight++) {
    const z = flight === 0 ? lowZ : -.76;
    const level = (t: number) => flight * 1.625 + t * (1.625 + flight * landingLift);
    for (let i = 0; i < steps; i++) {
      const x = flight === 0 ? xStart + i * dx : xEnd - (i + 1) * dx;
      const y = level((i + 1) / steps);
      const under = snap(y) - 5 * U;
      p.block([x, y - .09375, z], [x + dx, y, z + flightW], 'deck-plate-a', false);
      p.block([x, under, z], [x + dx, y - .09375, z + flightW], steel, false);
      const tread:RoomSolid = { min: [snap(x), under, snap(z)], max: [snap(x + dx), snap(y), snap(z + flightW)] };
      p.solids.push(tread);
      collision?.push(tread);
      const nose = flight === 0 ? x : x + dx - 2 * U;
      p.block([nose, y - 2 * U, z], [nose + 2 * U, y, z + flightW], 'safety-yellow', false);
      const midX = flight === 0 ? x + 3 * U : x + 2 * U;
      for (let tz = z + .18; tz < z + flightW - .15; tz += .32)
        p.block([midX, y - U, tz], [midX + 5 * U, y, tz + 3 * U], 'deck-tread', false);
    }
    const start = flight === 0 ? xStart : xEnd, finish = flight === 0 ? xEnd : xStart;
    for (const edge of [z, z + flightW - .15625]) {
      p.model.shapes.push(custom([snap(xStart), 0, snap(edge)], [snap(xEnd) - U, level(1), snap(edge) + 4 * U],
        ([x, y]) => {
          const top = level((x + U / 2 - start) / (finish - start));
          return y + U / 2 <= top + U && y + U / 2 >= top - .28;
        }, dark));
      const outer = edge === z ? edge - U / 2 : edge + 4.5 * U;
      for (let k = 1; k < 8; k++) {
        const t = k / 8, rx = start + (finish - start) * t, ry = level(t) - .12;
        p.drum(2, [rx, ry, outer], U, U / 2, rim, false);
      }
      p.bar([start, flight * 1.625 - .06, edge + 2 * U], [finish, level(1) - .06, edge + 2 * U], .085, dark, true);
    }
    for (const railZ of [z + .0625, z + flightW - .0625]) {
      const railCap = variant ? 5 : Math.max(ceiling, 3.5) - 2 * U;
      const railY = (t: number, off: number) => Math.min(railCap, level(t) + off);
      if(collision)for(const height of [.42,.84]){
        const y0=railY(0,height),y1=railY(1,height),dx=finish-start,dy=y1-y0;
        const angle=Math.atan(dy/dx),half=Math.hypot(dx,dy)/2;
        const x=(start+finish)/2,y=(y0+y1)/2,thickness=.05;
        collision.push({min:[x-half,y-thickness,railZ-thickness],max:[x+half,y+thickness,railZ+thickness],
          quat:[0,0,Math.sin(angle/2),Math.cos(angle/2)]});
      }
      // Keep the two posts at the inside turn; their faces define the landing clearance.
      if(collision&&railZ>.65&&railZ<1)
        collision.push({min:[xEnd-.045,1.625,railZ-.045],max:[xEnd+.045,2.465,railZ+.045]});
      for (let k = 0; k <= 5; k++) {
        const t = k / 5, x = start + (finish - start) * t;
        p.bar([x, level(t), railZ], [x, railY(t, .84), railZ], .045, steel, true);
      }
      for (let k = 0; k < 5; k++) {
        const t = k / 5, next = (k + 1) / 5;
        const x = start + (finish - start) * t, nx = start + (finish - start) * next;
        const dir = Math.sign(nx - x);
        if (flight === 0 && railZ > 2 && k === 3) {
          // T2.5B railing break between stanchions: left end bends gently along the rail,
          // right end steps down 1-2U with oxidized-steel taper.
          for (const [off, upper] of [[.42, false], [.84, true]] as const) {
            const paint = upper ? 'marine-brass' : steel;
            const gapMid = (x + nx) / 2;
            const leftX = gapMid - (upper ? .12 : .09), rightX = gapMid + (upper ? .10 : .13);
            const leftT = (leftX - start) / (finish - start), rightT = (rightX - start) / (finish - start);
            const drop = upper ? U : U / 2;
            p.bar([x, railY(t, off), railZ], [leftX, railY(leftT, off), railZ], .045, paint, true);
            p.bar([leftX, railY(leftT, off), railZ], [leftX + dir * 2 * U, railY(leftT, off) - drop, railZ], U, 'oxidized-steel', true);
            p.bar([leftX + dir * 2 * U, railY(leftT, off) - drop, railZ], [leftX + dir * 3 * U, railY(leftT, off) - drop, railZ], .65 * U, 'oxidized-steel', true);
            p.bar([rightX, railY(rightT, off), railZ], [nx, railY(next, off), railZ], .045, paint, true);
            p.bar([rightX - dir * U, railY(rightT, off), railZ], [rightX, railY(rightT, off), railZ], U, 'oxidized-steel', true);
            if (!upper) p.bar([rightX - dir * 2 * U, railY(rightT, off), railZ], [rightX - dir * U, railY(rightT, off), railZ], .65 * U, 'oxidized-steel', true);
          }
          continue;
        }
        p.bar([x, railY(t, .42), railZ], [nx, railY(next, .42), railZ], .04, steel, true);
        p.bar([x, railY(t, .84), railZ], [nx, railY(next, .84), railZ], .045, 'marine-brass', true);
      }
    }
  }
  // Mid-landing: chamfered steel deck, anti-slip edge, under-ribs, gusseted H-columns, and outer guardrails.
  const midX1 = 3.78125; // Flush with the east bulkhead's collision face.
  collision?.push(
    {min:[snap(xEnd),1.375,snap(-.76)],max:[midX1,1.625,snap(highZ)]},
    {min:[midX1-.25,0,-.78125],max:[midX1,1.375,2.5]},
    {min:[midX1-.105,1.625,-.745],max:[midX1-.015,2.51,highZ-.015]},
    ...[-.70,highZ-.06].map(z=>({min:[snap(xEnd),1.99,z-.045] as V3,max:[midX1,2.51,z+.045] as V3})),
    {min:[snap(-2.16),3.09375+landingLift,snap(-.76)],max:[snap(xStart),3.25+landingLift,snap(.80)]},
    {min:[snap(-2.16),snap(2.98)+landingLift,-1.25],max:[snap(-1.96),3.125+landingLift,1.25]},
  );
  if(collision&&!openWest)for(const z of [-1.18,1.18])
    collision.push({min:[-3.875,3.04+landingLift,z-.06],max:[-1.96,3.16+landingLift,z+.06]});
  p.cbox([xEnd, 1.46875, -.76], [midX1, 1.625, highZ], U, steel, true);
  p.block([xEnd + .0625, 1.5625, -.70], [midX1 - .0625, 1.625, highZ - .0625], 'deck-plate-a', false);
  p.block([xEnd, 1.5625, -.76], [xEnd + 2 * U, 1.625, highZ], 'safety-yellow', false);
  for (const lz of [-.42, .85, 2.08])
    p.block([xEnd + .06, 1.375, lz], [midX1 - .06, 1.46875, lz + .125], dark, true);
  for (const z of [-.76, highZ - .21875]) {
    p.cbox([midX1 - .21875, 0, z], [midX1, 1.46875, z + .21875], U / 2, dark, true);
    p.block([midX1 - .25, 0, z - U], [midX1, 3 * U, z + .25], 'worn-steel', true);
    p.bar([midX1 - .20, 1.06, z + .11], [xEnd + .38, 1.44, z + .11], .055, steel, true);
  }
  for (const lz of [-.70, .33, 1.37, highZ - .06])
    p.bar([midX1 - .06, 1.625, lz], [midX1 - .06, 2.46, lz], .045, steel, true);
  for (const [off, paint] of [[.42, steel], [.84, 'marine-brass']] as const) {
    p.bar([midX1 - .06, 1.625 + off, -.70], [midX1 - .06, 1.625 + off, highZ - .06], .045, paint, true);
    for (const lz of [-.70, highZ - .06]) p.bar([xEnd, 1.625 + off, lz], [midX1 - .06, 1.625 + off, lz], .045, paint, true);
  }
  // Top landing carried by splayed wall girders & knee braces anchored OUTSIDE the west doorframe (z = ±1.18).
  p.translated([0,landingLift,0],p=>{
  p.cbox([-2.16, 3.09375, -.76], [xStart, 3.25, .80], U, steel, true);
  p.block([-2.10, 3.1875, -.70], [xStart - .0625, 3.25, .74], 'deck-plate-a', false);
  p.block([xStart - 2 * U, 3.1875, -.76], [xStart, 3.25, .80], 'safety-yellow', false);
  p.block([-2.16, 2.98, -1.24], [-1.96, 3.125, 1.24], dark, true);
  if(!openWest) for (const gz of [-1.18, 1.18]) {
    p.block([-3.875, 3.04, gz - .06], [-1.96, 3.16, gz + .06], dark, true);
    p.block([-3.875, 2.18, gz - .11], [-3.8125, 3.18, gz + .11], 'worn-steel', true);
    p.bar([-3.84, 2.26, gz], [-2.78, 3.06, gz], .06, steel, true);
    p.block([-3.875, 2.74, gz - U], [-3.48, 3.04, gz + U], dark, true);
  }
  });
  p.decals.push(
    { decal: 'lab-stripes', pos: [1.5, 1.25, -2.875 + DECAL_LIFT], yaw: Math.PI },
    { decal: 'algae-base', pos: [1.94, .22, 2.875 - DECAL_LIFT], yaw: 0 });

  // Five-layer under-stair emergency steel cabinet & copper valve manifold (tucked cleanly under mid-landing, clear of [3, 0, -2]).
  if(variant!=='middle'){
  collision?.push({min:[snap(2.01),0,snap(2.21)],max:[snap(3.07),snap(1.24),snap(2.80)]});
  p.cbox([2.04, 0, 2.24], [3.04, .12, 2.78], U, dark, true);
  p.cbox([2.04, .12, 2.24], [3.04, 1.18, 2.78], 2 * U, 'machine-olive', true);
  p.block([2.01, 1.16, 2.21], [3.07, 1.24, 2.80], 'worn-steel', true);
  for (const [x0, x1] of [[2.12, 2.50], [2.56, 2.94]] as const) {
    p.carve([x0, .20, 2.22], [x1, 1.08, 2.30]);
    p.block([x0 + U, .22, 2.26], [x1 - U, 1.06, 2.31], 'door-leaf', false);
    for (const ly of [.30, .40, .88, .98])
      p.block([x0 + 2 * U, ly, 2.24], [x1 - 2 * U, ly + U, 2.27], dark, false);
    const hx = x0 < 2.5 ? x1 - 3 * U : x0 + 3 * U;
    p.bar([hx, .56, 2.21], [hx, .74, 2.21], .022, rim, true);
    const hingeX = x0 < 2.5 ? x0 : x1;
    for (const hy of [.34, .94]) p.drum(1, [hingeX, hy, 2.24], .024, .04, 'marine-brass', false);
  }
  p.block([2.18, .76, 2.23], [2.44, .82, 2.26], 'fire-pipe', false);
  p.drum(1, [1.90, .62, 2.56], .045, .62, 'copper-pipe', true);
  p.drum(2, [1.90, .74, 2.48], .08, .06, 'marine-brass', true);
  p.ring(2, [1.90, .74, 2.38], .13, .028, 'fire-pipe', true);
  p.barnacles(2.06, 0, 2.20);
  p.barnacles(3.00, 0, 2.20);
  }

  // Wet-zone ecology: warped steel sheet, silt, barnacles, and decorative kelp tufts along wall bases.
  fallenSheet(p, .25, 2.28, 1.25, .42, .34, true);
  silt(p, .92, 2.55, .82, .24);
  silt(p, -2.95, 2.52, .65, .24);
  for (const [x, z, h] of [[.42, 2.66, .39], [1.10, 2.70, .62], [-3.32, 2.58, .48], [-3.45, -2.55, .44]])
    kelp(p, x, z, h, 0, false);
  for (const [bx, bz] of [[-3.55, -2.62], [3.50, 2.58], [-1.25, 2.68]]) p.barnacles(bx, 0, bz);
}

// Dimensions for these two fitted-out cabins are in standard 1/32 m shipyard cells.
function cabinTools(p:RoomParts, turnBunk=false) {
  const pt=(x:number,y:number,z:number):V3=>turnBunk?[(z-32)*U,y*U,(35-x)*U]:[x*U,y*U,z*U];
  const bounds=(x:number,y:number,z:number,X:number,Y:number,Z:number):[V3,V3]=>turnBunk?
    [pt(X,y,z),pt(x,Y,Z)]:[pt(x,y,z),pt(X,Y,Z)];
  const axle=(axis:0|1|2):0|1|2=>turnBunk?(axis===0?2:axis===2?0:1):axis;
  const slab=(x:number,y:number,z:number,X:number,Y:number,Z:number,c:string,solid=true)=>p.block(...bounds(x,y,z,X,Y,Z),c,solid);
  const edge=(x:number,y:number,z:number,X:number,Y:number,Z:number,c:string)=>p.cbox(...bounds(x,y,z,X,Y,Z),U,c,true);
  const pad=(x:number,y:number,z:number,X:number,Y:number,Z:number,c:string)=>p.rbox(...bounds(x,y,z,X,Y,Z),2*U,c,true);
  const bar=(a:V3,b:V3,r:number,c:string)=>p.bar(pt(...a),pt(...b),r*U,c,true);
  const disc=(axis:0|1|2,x:number,y:number,z:number,r:number,half:number,c:string)=>p.drum(axle(axis),pt(x,y,z),r*U,half*U,c,true);
  const ring=(axis:0|1|2,x:number,y:number,z:number,r:number,t:number,c:string)=>p.ring(axle(axis),pt(x,y,z),r*U,t*U,c,true);
  const taper=(a:V3,b:V3,r:number,s:number,c:string)=>p.spike(pt(...a),pt(...b),r*U,s*U,c,true);
  return {pt,slab,edge,pad,bar,disc,ring,taper};
}

function quarters(p: RoomParts,height:number,ship:boolean) {
  const {pt,slab,edge,pad,bar,disc,ring,taper}=cabinTools(p);
  const navy='paint-navy', wool='enamel-cream',wood='wood-walnut', brass='marine-brass', chrome='marine-steel';
  p.auditMark?.('facility','entry-divider');
  // The divider stays on the entry side of the bay, clear of the bed ladder.
  slab(-57,0,59,-54,34,87,steel);
  for(const z of [59,84])slab(-57,33,z,-54,72,z+3,wood);
  for(let y=35;y<72;y+=5)edge(-57,y,62,-54,y+3,84,wood);
  for(const z of [61,85])for(const y of [5,27])disc(0,-54,y,z,1,1,chrome);
  slab(-57,71,59,-54,73,87,wood);
  bar([-54,57,73],[-53,57,73],1,brass);
  taper([-53,56,73],[-53,40,73],2.5,5,'machine-ochre');
  pad(-54,26,68,-51,42,78,'machine-ochre');
  for(const z of [68,78])taper([-53,51,z],[-53,39,z],2,1.5,'safety-yellow');

  p.auditMark?.('facility','washbasin');
  // East wall between the two frames at z = ±48 cells. The mirror and pipe flanges
  // seat against the flat skin at x = 60, above and below the horizontal belt.
  const inBasin=(x:number,z:number)=>((x-53)/6)**2+((z-11)/12)**2<1;
  p.cbox(pt(45,27,-3),pt(60,31,25),U,chrome);
  p.carve(pt(47,29,-1),pt(59,32,23),([x,,z])=>inBasin(x/U,z/U));
  p.solids.push({min:pt(45,27,-3),max:pt(60,29,25)});
  for(let z=-3;z<25;z++){
    const opening=Array.from({length:12},(_,i)=>47+i).filter(x=>inBasin(x+.5,z+.5));
    const spans=opening.length?[[45,opening[0]],[opening[opening.length-1]+1,60]]:[[45,60]];
    for(const [a,b] of spans)p.solids.push({min:pt(a,29,z),max:pt(b,31,z+1)});
  }
  disc(1,53,29,11,2,.65,dark);
  for(const z of [5,17]){
    bar([57,31,z],[57,36,z],1,brass);bar([57,36,z-2],[57,36,z+2],1,brass);
    bar([55,36,z],[59,36,z],1,brass);
  }
  bar([57,31,11],[57,36,11],1,chrome);bar([57,36,11],[53,36,11],1,chrome);
  bar([53,27,11],[53,18,11],1.2,chrome);bar([53,18,11],[56,17,11],1.2,chrome);
  bar([56,17,11],[57,22,11],1.2,chrome);bar([57,22,11],[60,22,11],1.2,chrome);
  disc(0,59,22,11,2.5,1,chrome);
  p.auditMark?.('facility','mirror-cabinet');
  edge(58,44,-2,60,65,24,chrome);
  slab(56,46,10,57,62,11,chrome);
  bar([56,50,13],[56,54,13],.7,brass);
  slab(57,46,0,58,63,22,'med-glass');
  p.carve(pt(56,58,18),pt(59,64,23),([,y,z])=>y/U+z/U>80);
  slab(52,42,-3,60,44,25,chrome);disc(2,57,68,11,1.5,11,'med-white');
  for(const z of [-2,23])slab(56,66,z,60,70,z+2,dark);
  disc(1,55,46,3,2,2,'cargo-blue');disc(1,55,46,10,1.8,2,wool);
  bar([55,47,10],[54,52,11],.7,navy);pad(53,44,15,57,46,22,'med-mint');
  p.auditMark?.('facility','towel-rail');
  for(const z of [29,41])bar([60,35,z],[55,35,z],1,chrome);
  bar([55,35,29],[55,35,41],1,chrome);
  slab(54,22,31,56,36,39,'med-white');
  for(const y of [24,27,32])slab(53,y,31,54,y+1,39,'cargo-blue');
  p.auditMark?.('facility','waste-bin');
  p.lathe(pt(51,0,19),10*U,5*U,h=>(4+h/(10*U))*U,'galvanized-pipe',true);
  ring(0,51,10,19,4,1,chrome);disc(1,51,10,19,3.5,.55,dark);

  p.auditMark?.('facility','bunk');
  // The bunk follows the side bulkhead into the far corner. The ladder faces the aisle.
  {
    const {slab,edge,pad,bar,disc,taper}=cabinTools(p,true);
    for(const x of [-55,-19])for(const z of [27,88])slab(x,0,z,x+2,63,z+2,navy);
    for(const [level,cover] of [[11,navy],[46,'oxide-red-primer']] as const){
      edge(-55,level,27,-17,level+2,90,navy);
      pad(-54,level+2,28,-19,level+6,90,wool);
      pad(-53,level+6,29,-20,level+8,73,cover);
      for(let z=33;z<73;z+=9)slab(-52,level+8,z,-21,level+9,z+2,level===11?'med-navy':'retro-coral');
      for(const x of [-45,-29])slab(x,level+8,30,x+1,level+9,72,level===11?'cargo-blue':'machine-oxblood');
      pad(-48,level+6,74,-24,level+9,85,'med-white');pad(-46,level+9,75,-25,level+10,84,wool);
    }
    for(const z of [45,66]){
      for(const n of [z+2,z+16])slab(-50,0,n,-22,1,n+2,navy);
      edge(-52,1,z,-20,8,z+18,'table-oak');
      slab(-20,2,z+1,-18,8,z+17,wood);
      bar([-18,5,z+6],[-18,5,z+12],.9,brass);
    }
    for(const z of [45,66,88])slab(-19,48,z,-17,63,z+2,chrome);
    for(const y of [57,62])bar([-18,y,46],[-18,y,89],1,chrome);
    for(const z of [31,39])slab(-17,0,z,-15,55,z+2,chrome);
    for(let y=6;y<55;y+=7)slab(-17,y,33,-15,y+2,39,chrome);
    pad(-32,55,30,-19,58,42,'med-white');slab(-20,52,31,-18,56,40,'med-white');
    for(const y of [52,54])slab(-18,y,31,-17,y+1,40,navy);
    p.auditMark?.('facility','bunk-niches');
    // Fit the two reading niches to the end wall, beyond the pillows.
    for(const y of [24,59]){
      slab(-45,y,86,-27,y+1,92,wood);slab(-45,y+1,91,-27,y+10,92,wood);
      for(const x of [-45,-28])slab(x,y+1,86,x+1,y+10,92,wood);
      slab(-45,y+10,86,-27,y+11,92,wood);
      edge(-43,y+1,87,-38,y+3,91,'stash-emerald');disc(2,-31,y+4,90,2.4,1,brass);
      disc(2,-31,y+4,89,1.6,.55,wool);bar([-37,y+9,90],[-37,y+7,87],1,brass);
      taper([-37,y+7,87],[-37,y+5,87],1,2,brass);
    }
  }

  p.auditMark?.('facility','locker');
  const lockerStart = [p.model.shapes.length, p.solids.length];
  // East wall locker faces west. Narrow leaves pivot on their hinges, including the handle.
  const front=43,back=58;
  slab(front,0,-47,back,3,-13,steel);slab(back-2,3,-47,back,62,-13,steel);
  for(const z of [-47,-31,-15])slab(front,3,z,back,62,z+2,steel);
  edge(front,60,-47,back,63,-13,steel);
  for(const [z0,opened] of [[-46,false],[-30,true]] as const){
    const face=(z:number)=>front-(opened?Math.round((z-z0)*Math.tan(Math.PI/9)):0);
    for(let z=z0;z<z0+15;z++){
      const x=face(z);slab(x-1,3,z,x+1,60,z+1,steel);
      for(const y of [48,51,54])if(z>z0+2&&z<z0+12)slab(x-2,y,z,x-1,y+1,z+1,dark,false);
    }
    const x=face(z0+8);slab(x-3,40,z0+4,x-1,44,z0+12,chrome);
    slab(x-4,41,z0+5,x-3,43,z0+11,'med-white');ring(0,face(z0+13)-2,29,z0+13,1.5,.8,brass);
  }
  bar([53,53,-30],[53,53,-15],1,chrome);
  for(const [z,c] of [[-27,'retro-coral'],[-19,navy]] as const){
    taper([52,50,z],[50,32,z],2,4,c);slab(48,40,z-3,50,42,z+3,c==='retro-coral'?wool:steel);
  }
  for(const z of [-26,-20]){pad(45,3,z-2,54,7,z+2,'wood-dark');edge(50,7,z-2,54,12,z+2,'wood-dark');}
  pad(44,63,-46,58,72,-27,'stash-emerald');
  for(const z of [-42,-32])slab(45,72,z,57,73,z+2,'rubber-carbon');
  bar([50,73,-40],[50,74,-33],1,dark);
  disc(1,51,64,-20,6,1,'med-white');p.lathe(pt(51,65,-20),5*U,5*U,h=>Math.sqrt(Math.max(0,25-(h/U)**2))*U,'med-white',true);
  if (ship) p.cabinLocker = {
    shapes: [lockerStart[0], p.model.shapes.length], solids: [lockerStart[1], p.solids.length],
  };

  if(!ship) {
    p.auditMark?.('facility','cabin-lamp');
    p.translated([0,height,0],target=>{
      const lamp=buildCeilingLamp(false);
      target.model.shapes.push(...lamp.model.shapes);
      target.solids.push(...lamp.solids);
    });
  }

  p.auditMark?.('facility','desk');
  // The south desk ends before the eastern map-case anchor.
  for(let z=-91;z<-73;z+=5)slab(-40,22,z,11,25,Math.min(z+5,-72),z===-86?'stash-pine':'table-oak');
  for(const x of [-39,8])for(const z of [-90,-75])slab(x,0,z,x+2,22,z+2,steel);
  edge(-38,1,-90,-21,22,-74,steel);
  for(const y of [2,9,16]){edge(-37,y,-75,-22,y+6,-73,'galvanized-pipe');bar([-32,y+4,-72],[-27,y+4,-72],.8,chrome);}
  for(const x of [-40,10])bar([x,27,-91],[x,27,-73],1,chrome);
  for(const x of [-39,9])for(const z of [-89,-74])bar([x,25,z],[x,27,z],.8,chrome);
  bar([-40,27,-90],[10,27,-90],1,chrome);
  disc(1,-34,26,-84,4,1,brass);bar([-34,27,-84],[-34,39,-84],1,brass);
  pad(-40,38,-87,-27,43,-80,'stash-emerald');
  for(const [x,h] of [[-24,26],[-17,27]]){slab(x,25,-83,x+7,h+1,-74,wood);slab(x,h+1,-82,x+6,h+2,-75,wool);}
  disc(1,-8,28,-86,2,3,dark);for(const dx of [-1,1])bar([-8+dx,30,-86],[-8+dx,34,-85],.6,'stash-pine');
  disc(1,-4,28,-77,2,2.5,wool);ring(1,-4,30,-77,2,.6,'paint-red');ring(2,-1.5,28,-77,1.4,.7,'paint-red');
  edge(0,25,-87,9,33,-81,wood);slab(1,28,-81,8,31,-80,'enamel-cream');
  disc(2,3,27,-80,1,1,dark);bar([7,33,-85],[9,40,-85],.55,chrome);
  p.auditMark?.('facility','desk-chair');
  disc(1,-13,1,-64,5,1,steel);disc(1,-13,8,-64,2,6,chrome);
  pad(-20,13,-71,-6,17,-59,navy);bar([-19,15,-60],[-19,25,-59],1,chrome);bar([-7,15,-60],[-7,25,-59],1,chrome);
  pad(-20,22,-60,-6,28,-57,navy);
  p.auditMark?.('facility','bookshelf');
  for(const y of [44,59]){
    slab(-39,y,-91,-1,y+2,-83,wood);bar([-39,y+5,-83],[-1,y+5,-83],.9,brass);
    for(let x=-37,i=0;x<-10;x+=4,i++)slab(x,y+2,-90,x+3,y+8+i%4,-84,[navy,'stash-emerald','oxide-red-primer',wool][i%4]);
    for(const x of [-8,-4])disc(1,x,y+6,-87,1.5,4,wool);
  }
  slab(-39,44,-91,-37,71,-88,wood);slab(-3,44,-91,-1,71,-88,wood);
  slab(2,44,-91,12,57,-90,wool,false);slab(2,54,-90,12,57,-89,'retro-coral',false);
  p.relief(pt(3,45,-90),pt(11,53,-89),[0,1],(u,v)=>Math.round(u/U)%2===0 && Math.round(v/U)%3===0,steel);
  p.auditMark?.('facility','porthole');
  disc(2,28,54,-90,9,1,dark);disc(2,28,54,-89,7.5,.7,'marine-glass');ring(2,28,54,-88,8,1.5,brass);
  for(const x of [19,37])disc(2,x,54,-87,1.4,1,chrome);
}

function messMug(p: RoomParts, x: number, base: number, z: number) {
  p.lathe([x,base,z],5*U,3*U,h=>h<2*U?2*U:3*U,'enamel-cream');
  p.drum(1,[x,base+5*U,z],2*U,U/2,'wood-walnut');
  p.model.shapes.push(torus(2,cellCenter([x+3*U,base+3*U,z]),2*U,.023,'enamel-cream'));
}

// Furniture can slide along its rail, wall or tabletop. Face contact is a valid resting pose.
export function reserveMessObject(occupied:RoomSolid[], box:RoomSolid, anchor:V3, span:readonly [number,number]):V3 {
  const roomWidth=span[1]-span[0];
  for(let n=0;n<=Math.ceil(roomWidth/U);n++) for(const sign of n===0?[1]:[-1,1]){
    const offset:V3=[anchor[0]+sign*n*U,anchor[1],anchor[2]];
    const shift=(v:V3):V3=>[v[0]+offset[0],v[1]+offset[1],v[2]+offset[2]];
    const min=shift(box.min),max=shift(box.max);
    if(min[0]<span[0] || max[0]>span[1])continue;
    if(occupied.some(other=>min.every((v,i)=>v<other.max[i] && max[i]>other.min[i])))continue;
    occupied.push({min,max});
    return offset;
  }
  throw Error(`Mess furnishing at ${box.min} has no free space on support ${span}`);
}

function diningTable(p: RoomParts, side: number, expanded=false) {
  const z=side*.375, edge=expanded?.5:11*U, left=expanded?-3:-1.78125, right=expanded?3:1.8125, top=27*U;
  const feet=expanded?[-2.25,0,2.25]:[-1.09,1.09];
  for (const x of feet) {
    p.cbox([x-.22,0,z-.24],[x+.22,3*U,z+.24],U,'oxidized-steel');
    p.block([x-.10,2*U,z-.09],[x+.1,.73,z+.09],steel);
    p.solids.push({min:[x-.22,0,z-.24],max:[x+.22,3*U,z+.24]});
    for (const dx of [-.15,.15]) {
      p.drum(1,[x+dx,3*U,z-.15],U,U,'worn-steel');
      p.spike([x+dx,.10,z],[x+dx*.25,.36,z],.075,.044,steel);
    }
    p.barnacles(x+.09,3*U,z+side*.15);
  }
  const rail=expanded?2.375:1.19;
  for(const y of [.24,.36,.69]) p.block([-rail,y,z-.08],[rail,y+.05,z+.08],steel,false);
  p.block([expanded?-2.3125:-1.125,.28,z-U],[expanded?2.3125:1.125,.37,z+U],'oxidized-steel',false);
  p.cbox([left,.72,z-edge],[right,top,z+edge],U,rim);
  p.carve([left+2*U,top-U,z-edge+U],[right-2*U,top,z+edge-U]);
  p.block([left+2*U,.75,z-edge+U],[right-2*U,top-U,z+edge-U],'wood-walnut',false);
  // A cell of exposed dark backing divides each staggered length of timber.
  for(let row=0;row<(expanded?6:4);row++) {
    const lo=z-edge+(1+5*row)*U;
    const joint=side*(row%2?-.65:.44)+row*2*U;
    p.block([left+2*U,top-U,lo],[joint,top,lo+4*U],row===1?'wood-walnut':'table-oak',false);
    p.block([joint+U,top-U,lo],[right-2*U,top,lo+4*U],row===2?'wood-walnut':'table-oak',false);
  }
  for(const sz of [-1,1]) {
    const edgeZ=z+sz*edge;
    for(const x of [-1.27+sz*.19,.61+sz*.22])
      p.chip([x,.72,sz<0?edgeZ:edgeZ-3*U],[x+9*U,top,sz<0?edgeZ+3*U:edgeZ],0,2,sz>0);
    for(const x of [left+2*U,right-2*U])
      p.drum(1,[x,top-U/2,edgeZ-sz*U],U,U/2,'worn-steel');
  }
  p.relief([-.86,top-U,z-.13],[-.31,top,z+.13],[0,2],
    (x,v)=>Math.abs(x)/.27+Math.abs(v)/.13<1 && v>.035*Math.sin(16*x),'wood-walnut');
  for(const seatSide of expanded?[-1,1]:[side])for(const [i,x] of (expanded?[-2.5,-1.5,-.5,.5,1.5,2.5]:[-1.35,-.48,.41,1.32]).entries()) {
    const swivel=z+seatSide*.14, seatZ=expanded?z+seatSide*.78125:side*.6875;
    p.bar([x-.14,.72,swivel],[x-.14,.35,swivel],.046,steel);
    p.drum(1,[x-.14,.34,swivel],.078,.0625,'marine-brass');
    const fabric=i%2?'paint-navy':'cushion-burgundy';
    if(i===2 && side>0 && seatSide>0) {
      p.bar([x-.14,.34,swivel],[x-.08,.31,swivel+side*.06],.038,'oxidized-steel');
      p.drum(2,[x,.1875,seatZ],.1875,.046875,fabric);
      p.drum(2,[x,.1875,seatZ-.0625],.15625,U,'worn-steel');
      p.bar([x,.1875,seatZ-.07],[x,.15,seatZ-.23],.041,'oxidized-steel');
      p.bar([x,.15,seatZ-.23],[x+.19,U,seatZ-.33],.045,steel);
      p.solids.push({min:[x-.1875,0,seatZ-.095],max:[x+.1875,.375,seatZ+.047]});
    } else {
      p.bar([x-.14,.34,swivel],[x,.34,seatZ],.045,steel);
      p.drum(1,[x,.39,seatZ],.06,.06,'worn-steel');
      p.drum(1,[x,.43,seatZ],.09375,U,'worn-steel');
      p.drum(1,[x,.486,seatZ],.1875,.053,fabric);
      p.solids.push({min:[x-.1875,.32,seatZ-.1875],max:[x+.1875,.54,seatZ+.1875]});
    }
  }
  p.solids.push({min:[left,.72,z-edge],max:[right,top,z+edge]});
}

function messTray(p: RoomParts, side: number) {
  const z=side*.375, top=27*U;
  const trayX=side*.99;
  p.block([trayX-.25,top,z-.16],[trayX+.25,top+2*U,z+.16],rim,false);
  for(const [x0,x1,z0,z1] of [[-.21,0,-.12,.12],[.04,.21,-.12,-.015],[.04,.21,.025,.12]]) {
    p.carve([trayX+x0,top+U,z+z0],[trayX+x1,top+2*U,z+z1]);
  }
}

function soupUrn(p: RoomParts) {
  // The insulated urn rests on its bottom rim and rolled lip, with its mouth facing west.
  const x=-.39,y=1.045,z=.33;
  p.drum(0,[x,y,z],.18,.235,'enamel-cream');
  for(const dx of [-.24,.19]) p.drum(0,[x+dx,y,z],.20,U,rim);
  p.drum(0,[x-.27,y,z],.15,U,'wood-walnut');
  for(const dz of [-.15,.15])
    p.bar([x+.04,y+.075,z+dz],[x-.07,y+.19,z+dz],.036,steel);
}

function soupLadle(p:RoomParts) {
  p.drum(1,[.18,.875,.33],.08,U,'worn-steel');
  p.bar([.21,.89,.34],[.52,.91,.45],.026,rim);
}

function condimentBasket(p:RoomParts) {
  p.block([.10,.844,-.59],[.45,.91,-.34],'wood-walnut',false);
  for(const zEdge of [-.575,-.36]) p.bar([.12,.98,zEdge],[.43,.98,zEdge],.022,'marine-brass');
  for(const xEdge of [.12,.43]) p.bar([xEdge,.87,-.46],[xEdge,1.03,-.46],.027,'marine-brass');
  for(const [xBottle,cap] of [[.19,'retro-coral'],[.34,'safety-yellow']] as const) {
    p.lathe([xBottle,.90,-.46],.19,.056,h=>h>.13?.033:.056,'enamel-cream');
    p.drum(1,[xBottle,1.105,-.46],.045,.027,cap);
  }
}

function sodaCan(p: RoomParts, x:number, y:number, z:number, paint:string, tipped=false) {
  const axis=tipped?0:1;
  p.drum(axis,[x,y,z],.054,.074,paint);
  p.drum(axis,[x+(tipped?.079:0),y+(tipped?0:.079),z],.051,.014,rim);
  p.block([x-U,y-U,z+U],[x+U,y,z+2*U],'enamel-cream',false);
}

function messVending(p: RoomParts) {
  const front=-2.0625;
  p.cbox([2.47,0,-2.84],[3.78,.25,front],U,dark);
  for(const x of [2.65,3.36]) p.carve([x,.045,front-.22],[x+.21,.15,front]);
  p.barnacles(2.58,.03,front+.02);
  silt(p,3.61,front+.02,.20,.10);
  kelp(p,3.70,front+.05,.27);
  p.rbox([2.50,.22,-2.82],[3.75,2,front],.09,'enamel-cream');
  p.cbox([2.50,.27,front-.125],[3.75,.77,front+U],U,'retro-coral');
  p.cbox([2.50,1.70,front-.125],[3.75,1.97,front+U],U,'retro-coral');
  p.block([2.50,.74,front-.10],[2.59,1.74,front],'cargo-blue',false);
  p.carve([2.62,.76,front-4*U],[3.43,1.72,front+U]);
  p.block([2.62,.76,front-5*U],[3.43,1.72,front-4*U],dark,false);
  const drinks=['retro-coral','safety-yellow','machine-olive','cargo-blue'];
  for(let row=0;row<3;row++) {
    const y=.79+row*.30;
    p.block([2.62,y,front-4*U],[3.43,y+U,front],steel,false);
    for(let col=0;col<4;col++) {
      const x=2.725+col*.1875;
      const tipped=row===0&&col===3;
      sodaCan(p,x,y+(tipped?.086:.12),front-.074,drinks[(col+row)%4],tipped);
      const coilY=y+.085;
      p.model.shapes.push(custom([x-.085,coilY-.085,front-.13],[x+.085,coilY+.085,front],
        ([a,b,c])=>{
          const phase=(c-front)*Math.PI*15, dx=a+U/2-x, dy=b+U/2-coilY;
          return Math.hypot(dx-.069*Math.cos(phase),dy-.069*Math.sin(phase))<=.025;
        },rim));
    }
  }
  p.relief([2.625,.78,front],[3.438,1.72,front+U],[0,1],
    (x,y)=>x<-.36+.11*y || (y>.23 && x>.42-(y-.22)*.85),'marine-glass');
  p.cbox([3.46,.67,front-.05],[3.69,1.71,front+2*U],U,dark);
  p.block([3.49,1.48,front+U],[3.66,1.57,front+3*U],rim,false);
  p.carve([3.52,1.515,front+2*U],[3.63,1.55,front+3*U]);
  for(let row=0;row<3;row++) for(let col=0;col<2;col++) {
    const x=3.49+col*3*U, y=1.17-row*3*U;
    p.block([x,y,front+2*U],[x+2*U,y+2*U,front+3*U],col?'safety-yellow':'retro-coral',false);
  }
  p.carve([3.50,.75,front-U],[3.65,.88,front+2*U]);
  p.carve([2.66,.37,front-.16],[3.35,.62,front+U]);
  p.block([2.66,.37,front-.19],[3.35,.62,front-.16],dark,false);
  for(let i=0;i<3;i++) p.block([2.69,.58-i*U,front-.08-i*U],[3.31,.61-i*U,front-.05-i*U],steel,false);
  sodaCan(p,2.91,.435,front+.02,'retro-coral',true);
  p.block([2.73,1.94,-2.70],[3.54,1.969,-2.35],dark,false);
  for(let i=0;i<5;i++) {
    const z=-2.68+2*i*U;
    p.block([2.76,1.969,z],[3.51,2,z+U],steel,false);
    p.block([2.76,1.94,z+U],[3.51,1.969,z+2*U],'worn-steel',false);
  }
  p.decals.push({decal:'mess-soda',pos:[2.99,1.84,front+U+DECAL_LIFT],yaw:Math.PI});
  p.solids.push({min:[2.47,0,-2.84],max:[3.78,2,front+3*U]});
}

function servingCounter(p: RoomParts) {
  const left=-3.75, right=-1.90625, face=-2.34;
  p.block([left+.06,0,-2.81],[right-.06,.16,face-.09],dark,false);
  p.cbox([left,.14,-2.84],[right,.94,face],U,'worn-steel');
  for(const [i,x] of [-3.68,-3.11,-2.54].entries()) {
    p.carve([x,.21,face-.20],[x+.48,.84,face+U]);
    p.block([x,.21,face-.23],[x+.48,.84,face-.20],dark,false);
    if (i===0) {
      p.drum(1,[x+.25,.35,face-.12],.14,.11,rim);
      p.drum(1,[x+.25,.48,face-.12],.15,.026,'worn-steel');
      for(let s=0;s<5;s++)
        p.block([x+s*.065,.23,face+s*U],[x+(s+1)*.065,.81,face+(s+1)*U],steel,false);
    } else {
      p.block([x,.21,face-.09],[x+.48,.84,face-U],steel,false);
      p.block([x+.06,.27,face-.09],[x+.42,.78,face-U],'wall-rib',false);
      p.carve([x+.08,.32,face-2*U],[x+.40,.71,face-U]);
    }
    const handleZ=face+(i===0?.15:.025);
    for(const dx of [.12,.32]) p.bar([x+dx,.73,handleZ-2*U],[x+dx,.73,handleZ],.028,rim);
    p.bar([x+.12,.73,handleZ],[x+.32,.73,handleZ],.028,rim);
  }
  p.cbox([left-.03,.90,-2.84],[right,1.06,face+.09],U,rim);
  for(const x of [-3.60,-3.08,-2.56]) {
    p.carve([x,.969,-2.73],[x+.42,1.07,-2.38]);
    p.block([x,.938,-2.73],[x+.42,.969,-2.38],'worn-steel',false);
  }
  for(const x of [left+.13,right-.12])
    p.bar([x,.85,face],[x,1.00,face+.31],.035,steel);
  for(const dz of [.19,.31])
    p.bar([left+.09,1.015,face+dz],[right-.07,1.015,face+dz],.038,rim);
  p.block([left,1.08,-2.846],[right,2.35,-2.74],dark,false);
  p.block([left+.08,1.15,-2.74],[right-.08,2.27,-2.70],'machine-olive',false);
  for(const x of [left,right-.075])
    p.block([x,1.05,-2.75],[x+.075,2.36,-2.59],'galvanized-pipe',false);
  p.drum(0,[(left+right)/2,2.32,-2.65],.082,(right-left)/2,steel);
  for(const x of [left+.18,left+.62,right-.52,right-.16])
    p.block([x,1.72,-2.69],[x+U,2.31,-2.64],steel,false);
  for(let y=1.72;y<2.30;y+=3*U)
    p.block([left+.06,y,-2.64],[right-.06,y+U,-2.58],'wall-rib',false);
  p.relief([left+.09,1.14,-2.66],[right-.09,1.69,-2.63],[0,1],
    (x,y)=>x<-.54-y*.55 || (x>.60 && y<-.07),'marine-glass');
  p.solids.push({min:[left,0,-2.84],max:[right,1.06,face+.35]});
  p.solids.push({min:[left,1.06,-2.846],max:[right,2.41,-2.55]});
}

function menuBoard(p:RoomParts) {
  p.block([-1.54,1.47,-2.94],[-.49,2.18,-2.84],'wood-walnut',false);
  p.block([-1.48,1.53,-2.84],[-.55,2.12,-2.81],dark,false);
  p.decals.push({decal:'mess-menu',pos:[-1.016,1.824,snap(-2.81)+DECAL_LIFT],yaw:Math.PI});
}

function messClock(p:RoomParts) {
  const clockX=.15, clockY=1.91;
  p.drum(2,[clockX,clockY,-2.84],.255,.065,'marine-brass');
  p.drum(2,[clockX,clockY,-2.76],.208,U,'enamel-cream');
  for(const [dx,dy] of [[0,.16],[.16,0],[0,-.16],[-.16,0]])
    p.drum(2,[clockX+dx,clockY+dy,-2.726],U,.022,dark);
  p.bar([clockX-.085,clockY+.055,-2.715],[clockX,clockY,-2.715],.023,dark);
  p.bar([clockX,clockY,-2.715],[clockX+.055,clockY+.14,-2.715],.022,dark);
}

function coffeeStation(p: RoomParts) {
  const x=2.81,z=2.57;
  p.block([2.28,.85,2.30],[3.42,.94,2.82],rim,false);
  for (const dx of [-.38,.4]) p.bar([x+dx,.61,2.82],[x+dx,.88,2.34],.048,steel);
  p.block([2.4,.95,2.50],[3.25,1.93,2.83],dark,false);
  p.rbox([2.48,1.22,2.40],[3.13,1.92,2.80],.06,'wall-rib');
  p.block([2.48,1.68,2.37],[3.13,1.82,2.41],'machine-olive',false);
  p.drum(2,[2.78,1.56,2.40],.094,.037,rim);
  p.drum(2,[2.78,1.56,2.36],.064,.019,'enamel-cream');
  for(const dx of [-.17,.16]) {
    p.bar([x+dx,1.32,z],[x+dx,1.32,2.31],.044,'copper-pipe');
    p.bar([x+dx,1.32,2.31],[x+dx,1.21,2.31],.039,rim);
  }
  messMug(p,2.66,.94,2.34);
  p.solids.push({min:[2.28,.82,2.28],max:[3.42,1.93,2.84]});
}

function crewBoard(p:RoomParts) {
  p.block([-.55,1.48,2.83],[.94,2.18,2.94],'wood-walnut',false);
  p.block([-.49,1.54,2.80],[.88,2.12,2.84],'table-oak',false);
  p.decals.push({decal:'mess-roster',pos:[.195,1.83,snap(2.80)-DECAL_LIFT],yaw:0});
}

function trayReturn(p:RoomParts) {
  for(const xEdge of [-3.42,-2.19]) for(const zEdge of [2.32,2.76])
    p.block([xEdge,0,zEdge],[xEdge+.06,1.37,zEdge+.06],steel,false);
  for(const [i,y] of [.16,.59,1.04].entries()) {
    p.block([-3.42,y,2.32],[-2.13,y+.055,2.82],'worn-steel',false);
    for(let j=0;j<3-i;j++)
      p.block([-3.34,y+.0625+j*2*U,2.39],[-2.51,y+.094+j*2*U,2.76],rim,false);
    p.bar([-3.42,y+.16,2.79],[-2.13,y+.16,2.79],.034,steel);
  }
  p.solids.push({min:[-3.42,0,2.32],max:[-2.13,1.37,2.82]});
}

function mess(p:RoomParts,hx:number,hz:number) {
  const dx=hx-4,dz=hz-3;
  const expanded=hx===6&&hz===4;
  const furniture:RoomSolid[]=[], tabletop:RoomSolid[]=[];
  const along:readonly [number,number]=[-hx+.125,hx-.125], tableSpan:readonly [number,number]=[-1.78125,1.8125];
  const place=(occupied:RoomSolid[],span:readonly [number,number],min:V3,max:V3,anchor:V3,draw:(part:RoomParts)=>void,addCollider=false)=>{
    const offset=reserveMessObject(occupied,{min,max},anchor,span);
    p.translated(offset,part=>{
      draw(part);
      if(addCollider)part.solids.push({min,max});
    });
  };
  const top=27*U;
  for(const side of [-1,1]){
    const row:V3=[0,0,expanded?side*1.125:0];
    place(furniture,along,[expanded?-3:-1.78125,0,side<0?-.875:U],[expanded?3:1.8125,top,side<0?-U:.875],row,part=>diningTable(part,side,expanded));
    const z=side*.375,x=side*.99,mugX=-side*1.38;
    place(tabletop,tableSpan,[x-.25,top,z-.16],[x+.25,top+2*U,z+.16],row,part=>messTray(part,side),true);
    place(tabletop,tableSpan,[mugX-.094,top,z-.094],[mugX+.18,top+6*U,z+.094],row,part=>messMug(part,mugX,top,z),true);
  }
  const south:V3=[0,0,expanded?1.125:0],north:V3=[0,0,-south[2]];
  place(tabletop,tableSpan,[-.70,top,.12],[-.15,1.26,.54],south,soupUrn,true);
  place(tabletop,tableSpan,[.10,top,.25],[.55,.94,.49],south,soupLadle,true);
  place(tabletop,tableSpan,[.09,top,-.60],[.46,1.14,-.33],north,condimentBasket,true);
  place(furniture,along,[2.47,0,-2.84],[3.80,2,-1.94],[dx,0,-dz],messVending);
  place(furniture,along,[-3.79,0,-2.846],[-1.90,2.41,-1.98],[-dx,0,-dz],servingCounter);
  place(furniture,along,[2.28,.61,2.28],[3.42,1.93,2.84],[dx,0,dz],coffeeStation);
  place(furniture,along,[-3.42,0,2.32],[-2.13,1.37,2.82],[-dx,0,dz],trayReturn);
  // The backboards mount on the finished rib face. The compact hull carries them above head height.
  const lift=hz===3?.5625:0;
  place(furniture,along,[-1.54,1.47,-2.94],[-.49,2.18,-2.81],[expanded?-1.25:0,lift,-dz+2*U],menuBoard,true);
  place(furniture,along,[-.11,1.65,-2.90625],[.41,2.17,-2.68],[expanded?2:0,lift,-dz+U],messClock,true);
  place(furniture,along,[-.55,1.48,2.80],[.94,2.18,2.94],[0,lift,dz-2*U],crewBoard,true);
}

function inspectionCargoGallery(p: RoomParts, shaftX?:number) {
  // Upper cantilever steel grate catwalk (3U wall setback clears 4m hull ribs; shaftX opening stays clear).
  const outerX = 7.875 - 3 * U, outerZ = 5.875 - 3 * U, innerX = 5.6875, innerZ = 3.6875;
  const grate = (left: number, right: number, front: number, back: number, alongX: boolean) => {
    if (shaftX !== undefined && left < shaftX + 1.1 && right > shaftX - 1.1 && front < .1 && back > -2.1) {
      const a = Math.max(left, shaftX - 1.1), b = Math.min(right, shaftX + 1.1);
      if (left < a) grate(left, a, front, back, alongX);
      if (b < right) grate(b, right, front, back, alongX);
      if (front < -2.1) grate(a, b, front, -2.1, alongX);
      if (back > .1) grate(a, b, .1, back, alongX);
      return;
    }
    if (snap(right) <= snap(left) || snap(back) <= snap(front)) return;
    p.solids.push({ min: [snap(left), 3.375, snap(front)], max: [snap(right), 3.5, snap(back)] });
    for (const t of [.02, .5, .98]) {
      const x = left + (right - left) * t, z = front + (back - front) * t;
      p.block([alongX ? left : x - .03, 3.29, alongX ? z - .03 : front],
        [alongX ? right : x + .03, 3.42, alongX ? z + .03 : back], dark, true);
    }
    const start = alongX ? left : front, end = alongX ? right : back;
    // Lock all grating slats to one global 0.25 m pitch so splits around shaftX / ladder hatches align seamlessly.
    const first = Math.floor(start / .25) * .25;
    for (let n = first; n < end; n += .25) {
      const lo = Math.max(n, start), edge = Math.min(n + .09375, end);
      if (edge <= lo) continue;
      p.block([alongX ? lo : left, 3.40625, alongX ? front : lo],
        [alongX ? edge : right, 3.5, alongX ? back : edge], steel, false);
    }
  };
  // Clean steel coaming around the vertical shaft hatch when shaftX passes through the west/east catwalk.
  if (shaftX !== undefined) {
    const sx0 = Math.max(-outerX, shaftX - 1.1), sx1 = Math.min(outerX, shaftX + 1.1);
    const onWest = shaftX < 0;
    const cLeft = onWest ? Math.max(-outerX, sx0) : Math.max(innerX, sx0);
    const cRight = onWest ? Math.min(-innerX, sx1) : Math.min(outerX, sx1);
    if (cRight > cLeft) {
      p.block([cLeft, 3.29, -2.1625], [cRight, 3.50, -2.1], dark, true);
      p.block([cLeft, 3.29, .1], [cRight, 3.50, .1625], dark, true);
      if (onWest && sx0 > -outerX + .06) p.block([sx0 - .0625, 3.29, -2.1625], [sx0, 3.50, .1625], dark, true);
      if (!onWest && sx1 < outerX - .06) p.block([sx1, 3.29, -2.1625], [sx1 + .0625, 3.50, .1625], dark, true);
    }
  }
  // West (bow) strip with SW ladder hatch [-7.25..-6.16 x 4.45..outerZ] cut cleanly all the way to the wall.

  grate(-outerX, -innerX, -outerZ, 4.45, false);
  grate(-outerX, -7.25, 4.45, outerZ, false);
  grate(-6.16, -innerX, 4.45, outerZ, false);
  // Steel coaming framing the 3 open catwalk sides of the SW ladder hatch (wall side fully open).
  p.block([-7.25, 3.29, 4.45], [-6.16, 3.50, 4.5125], dark, true);
  p.block([-7.25, 3.29, 4.45], [-7.1875, 3.50, outerZ], dark, true);
  p.block([-6.2225, 3.29, 4.45], [-6.16, 3.50, outerZ], dark, true);
  // East (stern) strip with ragged torn grating, jagged oxidized tips, and snapped under-beams across [-2.0..0.75].
  grate(innerX, outerX, -outerZ, -2.0, false);
  grate(innerX, outerX, .75, outerZ, false);
  p.block([outerX - .06, 3.29, -2.0], [outerX, 3.42, .75], dark, true);
  const jaggedSlats: readonly (readonly [z: number, startX: number])[] = [
    [-2.00, 6.08], [-1.75, 6.46], [-1.50, 6.96], [-1.25, 7.28], [-1.00, 7.42],
    [-.75, 7.12], [-.50, 7.48], [-.25, 7.20], [.00, 7.02], [.25, 7.36], [.50, 6.64],
  ];
  for (const [sz, sx] of jaggedSlats) {
    const tip = Math.min(outerX, sx + 3 * U);
    p.block([sx, 3.40625, sz], [tip, 3.5, sz + .09375], 'oxidized-steel', false);
    if (tip < outerX) p.block([tip, 3.40625, sz], [outerX, 3.5, sz + .09375], steel, false);
    p.solids.push({ min: [snap(sx), 3.375, snap(sz)], max: [snap(outerX), 3.5, snap(sz + .09375)] });
  }
  // Snapped inner & center longitudinal beam stubs drooping into the collapsed gap.
  p.block([innerX, 3.29, -2.0], [innerX + .06, 3.42, -1.78], 'oxidized-steel', true);
  p.block([innerX, 3.29, .54], [innerX + .06, 3.42, .75], 'oxidized-steel', true);
  p.block([6.70, 3.29, -2.0], [6.76, 3.42, -1.56], 'oxidized-steel', true);
  p.block([6.70, 3.29, .44], [6.76, 3.42, .75], 'oxidized-steel', true);
  p.bar([innerX + .03, 3.42, -1.82], [innerX + .54, 2.52, -1.30], .065, 'oxidized-steel', true);
  p.bar([6.73, 3.36, -1.56], [6.88, 2.94, -1.24], .055, 'oxidized-steel', true);
  p.bar([innerX + .03, 3.42, .56], [innerX + .48, 2.86, .16], .06, 'oxidized-steel', true);
  p.bar([6.73, 3.36, .44], [6.92, 3.04, .18], .05, 'oxidized-steel', true);
  // North (port) and South (starboard) strips.
  grate(-innerX, innerX, -outerZ, -innerZ, true);
  grate(-innerX, innerX, innerZ, outerZ, true);

  // T2.5B guardrails along all inner catwalk edges (all posts & rails solid).
  if (shaftX !== undefined && shaftX < 0) {
    guard(p, [-innerX, 3.5, -innerZ], [-innerX, 3.5, -2.1]);
    guard(p, [-innerX, 3.5, .1], [-innerX, 3.5, innerZ]);
  } else {
    guard(p, [-innerX, 3.5, -innerZ], [-innerX, 3.5, innerZ]);
  }
  guard(p, [innerX, 3.5, -innerZ], [innerX, 3.5, shaftX !== undefined && shaftX > 0 ? -2.1 : -2.0]);
  guard(p, [innerX, 3.5, .75], [innerX, 3.5, innerZ]);
  guard(p, [-innerX, 3.5, -innerZ], [innerX, 3.5, -innerZ]);
  guard(p, [-innerX, 3.5, innerZ], [innerX, 3.5, innerZ]);

  // Cantilever brackets and diagonal braces (including severed east z = 0 stub so the break reads physically).
  for (const s of [-1, 1]) {
    for (const x of [-5, -2.5, 0, 2.5, 5]) {
      p.block([x - .08, 3.26, Math.min(s * outerZ, s * innerZ)], [x + .08, 3.42, Math.max(s * outerZ, s * innerZ)], dark, true);
      const anchorY = s < 0 && Math.abs(x) < 4 ? 3.28 : 2.55;
      p.bar([x, anchorY, s * outerZ], [x, 3.32, s * (innerZ + .16)], .07, steel, true);
    }
    const zBrackets = s < 0 ? (shaftX !== undefined && shaftX < 0 ? [-3, 3] : [-3, 0, 3]) : [-3, 3];
    for (const z of zBrackets) {
      p.bar([s * outerX, 2.57, z], [s * innerX, 3.34, z], .07, steel, true);
      p.bar([s * outerX, 3.37, z], [s * innerX, 3.37, z], .07, dark, true);
    }
  }
  // Severed east cantilever bracket stub at z = 0 with oxidized fracture ends.
  p.block([outerX - 2 * U, 2.48, -.12], [outerX, 3.44, .12], dark, true);
  p.bar([outerX, 3.37, 0], [6.96, 3.37, 0], .07, dark, true);
  p.bar([6.96, 3.37, 0], [6.72, 3.20, -.05], .055, 'oxidized-steel', true);
  p.bar([outerX, 2.57, 0], [7.08, 3.03, 0], .07, steel, true);
  p.bar([7.08, 3.03, 0], [6.88, 2.94, .04], .055, 'oxidized-steel', true);

}

function cargo(p: RoomParts, shaftX?:number, ship=false) {
  if(!ship)inspectionCargoGallery(p,shaftX);
  // Five-layer side-resting yellow forklift (central trench landmark; all sub-assemblies solid, >=2 m aisles clear).
  // 1) Chamfered chassis, underbelly axle frame, and cast-iron counterweight with carved ventilation louvers & tow pin.
  p.cbox([-1.35, .06, -.70], [.86, 1.48, .34], 2 * U, 'safety-yellow', true);
  p.block([-1.40, .14, .24], [.80, 1.40, .44], dark, true);
  p.drum(1, [-1.22, .77, .44], .08, .66, steel, true);
  p.drum(1, [.50, .77, .44], .08, .66, steel, true);
  p.rbox([-1.94, .12, -.64], [-1.26, 1.42, .40], 3 * U, dark, true);
  p.cbox([-1.97, .24, -.44], [-1.88, 1.30, .20], U, 'worn-steel', true);
  p.carve([-1.84, .34, -.66], [-1.40, 1.20, -.56]);
  for (let ly = .40; ly <= 1.12; ly += .16)
    p.block([-1.82, ly, -.62], [-1.42, ly + 2 * U, -.57], steel, false);
  p.carve([-1.96, .65, -.22], [-1.80, .89, .02]);
  p.drum(1, [-1.88, .77, -.10], .035, .13, rim, false);
  p.block([-1.20, .06, -.72], [.68, .18, -.68], dark, false);
  // 2) Four-post ROPS overhead roll-cage and roof guard grill slats.
  for (const y of [.22, 1.32]) {
    p.bar([-1.14, y, -.66], [-.94, y, -1.70], .05, dark, true);
    p.bar([.52, y, -.66], [.48, y, -1.70], .05, dark, true);
  }
  p.cbox([-.98, .18, -1.76], [.54, .28, -1.64], U, 'safety-yellow', true);
  p.cbox([-.98, 1.26, -1.76], [.54, 1.36, -1.64], U, 'safety-yellow', true);
  p.cbox([-.98, .18, -1.76], [-.86, 1.36, -1.64], U, 'safety-yellow', true);
  p.cbox([.42, .18, -1.76], [.54, 1.36, -1.64], U, 'safety-yellow', true);
  for (const gx of [-.72, -.46, -.20, .06, .30])
    p.block([gx - U, .26, -1.73], [gx + U, 1.28, -1.67], 'worn-steel', false);
  p.solids.push({ min: [-.98, .18, -1.76], max: [.54, 1.36, -1.64] });
  // 3) Operator seat, recessed footwell, dashboard console, hydraulic levers & tilted steering wheel.
  p.carve([-.15, .28, -.72], [.46, 1.26, -.58]);
  p.cbox([-.86, .44, -.82], [-.46, 1.10, -.66], U, dark, true);
  p.rbox([-.74, .42, -1.04], [-.26, 1.12, -.80], 2 * U, 'glove', true);
  p.cbox([-.92, .44, -1.44], [-.72, 1.10, -.86], 2 * U, 'glove', true);
  p.cbox([.14, .34, -1.12], [.50, 1.20, -.66], 2 * U, dark, true);
  p.carve([.12, .46, -1.06], [.22, 1.08, -.76]);
  p.block([.16, .50, -1.02], [.21, 1.04, -.80], 'enamel-cream', false);
  for (const [ly, tip] of [[.44, 'fire-pipe'], [.56, 'safety-yellow']] as const) {
    p.bar([.22, ly, -.96], [.02, ly, -1.24], .024, rim, true);
    p.drum(0, [0, ly, -1.26], .038, .035, tip, false);
  }
  p.bar([.20, .77, -.84], [-.06, .77, -1.26], .045, steel, true);
  p.ring(0, [-.08, .77, -1.28], .17, .032, 'glove', true);
  p.drum(0, [-.08, .77, -1.28], .055, .03, rim, false);
  p.bar([-.08, .62, -1.28], [-.08, .92, -1.28], .022, steel, false);
  // 4) Twin-rail hydraulic mast, lift cylinders, load backrest & dual marine-steel forks.
  for (const y of [.24, 1.22]) {
    p.cbox([.82, y, -1.72], [1.06, y + .14, .26], U, dark, true);
    p.carve([.88, y + U, -1.66], [1.00, y + .14 - U, .20]);
  }
  for (const mz of [-1.68, -.78, .14])
    p.block([.84, .34, mz], [1.02, 1.24, mz + .10], steel, true);
  for (const cy of [.46, 1.08])
    p.drum(2, [.92, cy, -.74], .05, .82, rim, true);
  p.bar([.52, .77, -.60], [.86, .77, -.92], .045, rim, true);
  p.block([1.06, .24, -1.52], [1.18, 1.34, -.96], steel, true);
  for (const gz of [-1.46, -1.28, -1.10])
    p.block([1.08, .28, gz], [1.16, 1.30, gz + .06], dark, false);
  for (const fy of [.34, 1.12]) {
    p.cbox([1.14, fy, -1.46], [1.26, fy + .14, -1.04], U / 2, rim, true);
    p.cbox([1.16, fy, -1.46], [2.46, fy + .14, -1.34], U / 2, rim, true);
    p.block([2.46, fy + U / 2, -1.44], [2.68, fy + .14 - U / 2, -1.36], rim, true);
  }
  // 5) Four 3D tires with steel rims & yellow hubs + floor contact barnacles & silt.
  for (const [tx, ty, r, hw] of [[-1.26, .22, .35, .13], [-1.26, 1.32, .35, .13],
    [.50, .16, .42, .15], [.50, 1.38, .42, .15]] as const) {
    const face = ty > .7 ? 1 : -1;
    p.drum(1, [tx, ty, .46], r, hw, 'glove', true);
    p.ring(1, [tx, ty + face * (hw - U), .46], r - .05, .04, dark, false);
    p.drum(1, [tx, ty + face * hw * .65, .46], r * .56, .055, rim, false);
    p.drum(1, [tx, ty + face * hw * .90, .46], r * .24, .04, 'safety-yellow', false);
  }
  p.barnacles(-1.55, 0, -.35);
  p.barnacles(.35, 0, -.58);
  p.barnacles(.55, 0, .25);
  silt(p, -.45, -.35, 1.25, .65);

  // Collapsed steel pallet rack beside cargo case (all bars solid, keeps south aisle wide open).
  for (const x of [2.35, 4.45]) for (const z of [1.10, 1.92])
    p.bar([x, 0, z], [x - .36, .92, z], .06, 'oxidized-steel', true);
  for (const z of [1.10, 1.92])
    p.bar([1.99, .92, z], [4.09, .92, z], .07, steel, true);
  p.bar([1.99, .92, 1.10], [4.09, .92, 1.92], .045, dark, true);

  // Five-layer industrial cargo crate anchored at CARGO_CASE (exact top height & footprint preserved).
  const c = CARGO_CASE;
  for (const sz of [c.z - .46, c.z, c.z + .46])
    p.block([c.x - .52, 0, sz - .06], [c.x + .52, 3 * U, sz + .06], 'wood-walnut', true);
  p.cbox([c.x - .53, 3 * U, c.z - .54], [c.x + .53, c.top, c.z + .54], U, 'cargo-blue', true);
  p.carve([c.x - .43, 5 * U, c.z - .56], [c.x + .43, c.top - 2 * U, c.z - .48]);
  p.carve([c.x - .43, 5 * U, c.z + .48], [c.x + .43, c.top - 2 * U, c.z + .56]);
  p.carve([c.x - .55, 5 * U, c.z - .44], [c.x - .47, c.top - 2 * U, c.z + .44]);
  p.carve([c.x + .47, 5 * U, c.z - .44], [c.x + .55, c.top - 2 * U, c.z + .44]);
  for (let rx = c.x - .36; rx <= c.x + .37; rx += .1875) {
    p.block([rx, 5 * U, c.z - .52], [rx + U, c.top - 2 * U, c.z - .48], 'door-leaf', false);
    p.block([rx, 5 * U, c.z + .48], [rx + U, c.top - 2 * U, c.z + .52], 'door-leaf', false);
  }
  for (let rz = c.z - .36; rz <= c.z + .37; rz += .1875) {
    p.block([c.x - .52, 5 * U, rz], [c.x - .48, c.top - 2 * U, rz + U], 'door-leaf', false);
    p.block([c.x + .48, 5 * U, rz], [c.x + .52, c.top - 2 * U, rz + U], 'door-leaf', false);
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (const [y0, y1] of [[3 * U, 7 * U], [c.top - 4 * U, c.top]] as const) {
    p.block([c.x + sx * .44 - (sx < 0 ? .09 : 0), y0, c.z + sz * .45 - (sz < 0 ? .09 : 0)],
      [c.x + sx * .44 + (sx > 0 ? .09 : 0), y1, c.z + sz * .45 + (sz > 0 ? .09 : 0)], 'marine-brass', false);
  }
  p.block([c.x - .08, c.top - 6 * U, c.z - .55], [c.x + .08, c.top - 2 * U, c.z - .50], rim, false);
  p.barnacles(c.x - .48, 0, c.z + .48);
  p.barnacles(c.x + .46, 0, c.z - .48);

  // SW wall-mounted vertical ladder aligned with 2.5B reusable safety-yellow standard + clean wall brackets.
  if(!ship){
  const ladderX = -6.705, ladderZ = 5.68;
  for (const x of [ladderX - .35, ladderX + .35]) {
    p.bar([x, .08, ladderZ], [x, 4.35, ladderZ], .05, 'safety-yellow', true);
    for (const y of [.55, 1.85, 3.05, 4.15]) {
      p.bar([x, y, ladderZ], [x, y, 5.875], .038, 'safety-yellow', true);
      p.block([x - .06, y - .06, 5.84], [x + .06, y + .06, 5.875], dark, false);
    }
  }
  for (let y = .28; y < 3.6; y += .31)
    p.bar([ladderX - .35, y, ladderZ], [ladderX + .35, y, ladderZ], .045, 'safety-yellow', true);

  }
  // Breach ecology, corner silt, barnacles, fallen steel plate & pit wreckage (chest slots & spawn clear).
  p.decals.push({ decal: 'algae-base', pos: [5.72, .22, -5.875 + DECAL_LIFT], yaw: Math.PI });
  for (const [x, z, h] of [[-4.2, -5.38, .91], [-3.82, -5.63, .59], [3.85, -5.58, .78], [4.35, -5.28, .54],
    [-5.1, -4.72, .36], [5.15, -4.65, .88], [7.25, -2.25, 1.05], [6.95, 1.48, .72],
    [-6.6, -3.17, .97], [-6.93, -2.85, .76], [-5.98, -2.56, .47], [-.02, -2.18, .48]])
    kelp(p, x, z, h, 0, false);
  for (const [x, z, w, d] of [[-4.36, -5.42, .67, .39], [4.68, -5.27, 1.15, .52],
    [6.95, -3.45, .58, .55], [-6.4, -2.91, 1.12, .52], [.14, -2.18, .75, .42]])
    silt(p, x, z, w, d);
  for (const [bx, bz] of [[-4.15, -5.25], [4.25, -5.15], [-6.85, -5.45], [6.85, 5.45]]) p.barnacles(bx, 0, bz);
  fallenSheet(p, -5.45, -4.65, 1.15, .58, .36, true);
  p.bar([3.95, -.021, -3.82], [4.42, -.20, -3.69], .047, 'oxidized-steel', true);
  p.bar([6.15, -.02, -3.42], [5.62, -.16, -3.47], .063, steel, true);
  p.bar([4.87, -.21, -3.94], [5.22, -.16, -4.45], .052, 'oxidized-steel', true);
  kelp(p, 4.72, -3.66, .49, -7 * U, false);
  kelp(p, 5.65, -3.24, .34, -5 * U, false);

  // Collapsed east catwalk remnant leaning against east wall: exact same 0.25m steel grating rhythm,
  // 3 dark I-beam stringers, jagged oxidized fracture edges, and attached twisted guardrail.
  // In the installed hold the east wall now carries its only ground-level exit.
  if(ship)p.translated([0,0,3.25],collapsedCatwalk);
  else collapsedCatwalk(p);
}
function collapsedCatwalk(p:RoomParts){
  const outerX=7.875-3*U;
  const fallX0 = 5.44, fallY = (x: number) => .09 + (x - fallX0) * .34;
  p.model.shapes.push({
    kind: 'pattern', min: [snap(fallX0), 0, -1.9375], max: [snap(outerX) - U, snap(fallY(outerX)) + U, .625],
    materialAt([x, y, z]) {
      const top = fallY(x);
      if (y < .03 || y < top - 3 * U || y > top) return;
      const idx = Math.floor((z + 1.9375) / .25);
      const localZ = (z + 1.9375) - idx * .25;
      const northCut = -1.90 + ((idx * 3 + Math.round((x - fallX0) * 4)) % 3) * .06;
      const southCut = .56 - ((idx * 5 + Math.round((x - fallX0) * 3)) % 3) * .06;
      if (z < northCut || z > southCut) return;
      const isStringer = Math.abs(x - fallX0) < .07 || Math.abs(x - 6.58) < .05 || Math.abs(x - (outerX - .06)) < .07;
      const nearEdge = z < northCut + .12 || z > southCut - .12 || x > outerX - .18;
      if (isStringer) return nearEdge ? 'oxidized-steel' : dark;
      if (localZ < .094 && y >= top - 2 * U) return nearEdge ? 'oxidized-steel' : ((idx + Math.floor(x * 2)) % 5 === 0 ? 'rust' : steel);
      return;
    },
  });
  p.solids.push(
    { min: [fallX0, .03, -1.90], max: [6.02, .30, .56] },
    { min: [6.02, .12, -1.90], max: [6.60, .50, .56] },
    { min: [6.60, .32, -1.90], max: [7.18, .70, .56] },
    { min: [7.18, .52, -1.90], max: [outerX, .91, .56] },
  );
  // 3 tilted I-beam stringers & 2 torn cross-channels (all solid).
  for (const [bx, z0, z1] of [[fallX0 + .03, -1.84, .50], [6.58, -1.78, .44], [outerX - .06, -1.66, .34]] as const)
    p.bar([bx, fallY(bx) - .05, z0], [bx, fallY(bx) - .05, z1], .055, dark, true);
  for (const [tz, paint] of [[-1.72, steel], [.38, 'oxidized-steel']] as const)
    p.bar([fallX0 + .04, fallY(fallX0 + .04) - .03, tz], [outerX - .06, fallY(outerX - .06) - .03, tz], .055, paint, true);
  // Attached twisted guardrail remnant along the lower-west edge (stanchions + steel mid-rail + brass top-rail).
  const posts: readonly (readonly [z: number, leanX: number, leanZ: number, h: number])[] = [
    [-1.62, -.22, -.08, .82], [-.58, -.32, .04, .78], [.34, -.18, .12, .74],
  ];
  for (const [pz, lx, lz, ph] of posts) {
    p.bar([fallX0 + .04, fallY(fallX0 + .04), pz], [fallX0 + .04 + lx, fallY(fallX0 + .04) + ph, pz + lz], .045, steel, true);
  }
  p.bar([fallX0 + .04 - .11, fallY(fallX0 + .04) + .41, -1.66], [fallX0 + .04 - .16, fallY(fallX0 + .04) + .39, -.56], .04, steel, true);
  p.bar([fallX0 + .04 - .16, fallY(fallX0 + .04) + .39, -.56], [fallX0 + .04 - .09, fallY(fallX0 + .04) + .37, .40], .04, 'oxidized-steel', true);
  p.bar([fallX0 + .04 - .22, fallY(fallX0 + .04) + .82, -1.70], [fallX0 + .04 - .32, fallY(fallX0 + .04) + .78, -.54], .045, rim, true);
  p.bar([fallX0 + .04 - .32, fallY(fallX0 + .04) + .78, -.54], [fallX0 + .04 - .24, fallY(fallX0 + .04) + .64, -.12], .038, 'oxidized-steel', true);
}

// The port impact continues through the bottom of the hull opening, into the deck.
// Adjacent strips share cut lines for the mesh and colliders. Eleven cells remove the plate entirely.
export const CARGO_DECK_BREAKS: readonly (readonly [left:number,right:number,front:number,back:number,drop:number])[] = [
  [-3.4375,-2.375,-6,-5.75,5], [-2.375,2.125,-6,-5.75,11], [2.125,3.375,-6,-5.75,7],
  [-3.25,-2.125,-5.75,-5.375,6], [-2.125,1.8125,-5.75,-5.375,11], [1.8125,3.125,-5.75,-5.375,4],
  [-2.8125,-1.8125,-5.375,-5,4], [-1.8125,1.1875,-5.375,-5,11], [1.1875,2.9375,-5.375,-5,6],
  [-2.6875,-1.3125,-5,-4.625,5], [-1.3125,.8125,-5,-4.625,11], [.8125,2.5,-5,-4.625,4],
  [-2.25,-.9375,-4.625,-4.125,3], [-.9375,.4375,-4.625,-4.125,8], [.4375,1.9375,-4.625,-4.125,5],
  [-1.6875,1.4375,-4.125,-3.875,6],
  [-.875,.90625,-3.875,-3.5625,3],
  [4.375,5.5,-4.625,-4.125,2],
  [3.9375,5.875,-4.125,-3.875,4],
  [3.8125,6.1875,-3.875,-3.4375,7],
  [4.125,6.0625,-3.4375,-3.125,5],
  [4.5625,5.25,-3.125,-2.875,2],
  [6.125,7.25,-2.5625,-2.25,3],
  [6.46875,7.0625,-2.25,-1.9375,5],
];
const TREAD_PLATES: Record<Exclude<SampleRoom,'RM-L02'>, readonly number[]> = {
  'CON-01':[1],
  'CON-03':[3,7,12,34,44],
  'RM-S01':[2,12,20],
  'RM-M01':[1,13,27,38,42],
};

function deck(p: RoomParts, id: RoomModuleId, hx: number, hz: number, linked:boolean) {
  const breaks = id==='RM-L02' ? CARGO_DECK_BREAKS : id==='CON-04' ? [[-1.09375,1.09375,-1.09375,1.09375,4] as const]
    : id==='CON-03'&&linked ? [[-3.35,1.25,-.91,.91,4] as const] : [];
  const bottom = (id==='RM-L02' ? -11 : -4)*U;
  const rows = [...new Set([-hz,hz,...breaks.flatMap(([, ,front,back])=>[front,back])])].sort((a,b)=>a-b);
  for (let row=1;row<rows.length;row++) {
    const front = rows[row-1], back = rows[row];
    let edge = -hx;
    const cuts = breaks.filter(([, ,z,end])=>z<=front && end>=back).sort(([a],[b])=>a-b);
    for (const [left,right,,,drop] of cuts) {
      if (edge<left) p.block([edge,bottom,front],[left,0,back],'deck-seam');
      if (-drop*U>bottom)
        p.block([left,bottom,front],[right,-drop*U,back],drop>=5?'oxidized-steel':'door-leaf');
      edge = right;
    }
    p.block([edge,bottom,front],[hx,0,back],'deck-seam');
  }
  const plateDepth = id==='CON-01' ? hz : 1;
  const treadAt = (tileX: number, tileZ: number) => !(id in TREAD_PLATES)
    ? hash(tileX+32*tileZ)<.12
    : TREAD_PLATES[id as keyof typeof TREAD_PLATES].includes(tileX+2*hx*tileZ);
  p.model.shapes.push({
    kind: 'pattern', min: [-hx,-U,-hz], max: [hx-U,-U,hz-U],
    materialAt([x,,z]) {
      if (breaks.some(([left,right,a,b])=>x>=left && x<right && z>=a && z<b)) return;
      const col = Math.floor((x+hx)/U), row = Math.floor((z+hz)/U);
      const tileX = Math.floor(col/32), tileZ = Math.floor(row*U/plateDepth);
      const u = col%32, v = Math.round((row*U-tileZ*plateDepth)/U);
      const base = (tileX+tileZ)%2 ? 'deck-plate-a' : 'deck-plate-b';
      if (u===0 || v===0) return;
      // Short, interrupted tread marks remain on selected plates.
      const tread = (u+3*Math.floor(v/6))%9;
      if (v>=3 && v<=27 && u>=3 && u<=28 && v%6<2 && tread<4 && treadAt(tileX,tileZ) &&
        (Math.floor(v/6)+tileX+tileZ)%2===0)
        return 'deck-tread';
      return base;
    },
  });
}

// A fitting's local coordinates are across the mounting face, height, and depth into the room.
// The same fixtures can be welded to a square bulkhead or a 45-degree column flange.
function fitting(p:RoomParts,x:number,z:number,nx:number,nz:number) {
  const at=(a:number,y:number,d:number):V3=>[x+nz*a+nx*d,y,z-nx*a+nz*d];
  const bounds=(a:number,b:number,y:number,h:number,d:number,e:number):[V3,V3]=>{
    const corners=[at(a,y,d),at(a,y,e),at(b,h,d),at(b,h,e)];
    return [[Math.min(...corners.map(q=>q[0])),y,Math.min(...corners.map(q=>q[2]))],
      [Math.max(...corners.map(q=>q[0])),h,Math.max(...corners.map(q=>q[2]))]];
  };
  const plate=(a:number,b:number,y:number,h:number,d:number,e:number,paint:string,solid=false)=>{
    const [lo,hi]=bounds(a,b,y,h,d,e);
    if(nx===0||nz===0)p.block(lo,hi,paint,solid);
    else {
      p.model.shapes.push(custom(vector(lo,snap),vector(hi,snap),q=>{
        const dx=q[0]+U/2-x,dz=q[2]+U/2-z;
        const u=dx*nz-dz*nx,v=dx*nx+dz*nz;
        return u>=a&&u<b&&v>=d&&v<e&&q[1]+U/2>=y&&q[1]+U/2<h;
      },paint));
      if(solid)for(let ix=Math.floor(lo[0]/U);ix<Math.ceil(hi[0]/U);ix++){
        for(let iz=Math.floor(lo[2]/U);iz<Math.ceil(hi[2]/U);iz++){
          const dx=(ix+.5)*U-x,dz=(iz+.5)*U-z;
          const along=dx*nz-dz*nx,depth=dx*nx+dz*nz;
          if(along>=a&&along<b&&depth>=d&&depth<e)
            p.solids.push({min:[ix*U,snap(y),iz*U],max:[(ix+1)*U,snap(h),(iz+1)*U]});
        }
      }
    }
  };
  const disc=(a:number,y:number,d:number,r:number,t:number,paint:string,solid=false)=>{
    const diagonal=nx!==0&&nz!==0;
    p.spike(at(a,y,d),at(a,y,d+t),r,r,paint,solid&&!diagonal);
    if(!solid||!diagonal)return;
    const [lo,hi]=bounds(a-r,a+r,y-r,y+r,d,d+t);
    for(let ix=Math.floor(lo[0]/U);ix<Math.ceil(hi[0]/U);ix++)
      for(let iz=Math.floor(lo[2]/U);iz<Math.ceil(hi[2]/U);iz++){
        const dx=(ix+.5)*U-x,dz=(iz+.5)*U-z;
        const along=dx*nz-dz*nx-a,depth=dx*nx+dz*nz;
        if(depth<d||depth>=d+t||Math.abs(along)>=r)continue;
        const span=Math.sqrt(r*r-along*along);
        const bottom=Math.ceil((y-span)/U-.5),top=Math.ceil((y+span)/U-.5);
        if(top>bottom)p.solids.push({min:[ix*U,bottom*U,iz*U],max:[(ix+1)*U,top*U,(iz+1)*U]});
      }
  };
  const line=(a:number,y:number,d:number,b:number,h:number,e:number,r:number,paint:string,solid=false)=>
    p.bar(at(a,y,d),at(b,h,e),r,paint,solid);
  const dial=(a:number,y:number,d:number,r:number,dual=false)=>{
    disc(a,y,d,r,2*U,'marine-brass',true);
    disc(a,y,d+2*U,r-U,U,'enamel-cream',true);
    for(let i=0;i<7;i++){
      const t=(i*40-30)*Math.PI/180;
      disc(a+(r-1.5*U)*Math.cos(t),y+(r-1.5*U)*Math.sin(t),d+3*U,.55*U,U,dark);
    }
    line(a,y,d+3*U,a+r*.55,y+r*.35,d+3*U,.65*U,'rubber-carbon');
    if(dual)line(a,y,d+3*U,a-r*.50,y+r*.44,d+3*U,.65*U,'paint-red');
  };
  return {at,bounds,plate,disc,line,dial};
}

const junctionChamferCourses=(sx:number,sz:number)=>sx>0&&sz>0?12:18;

function junctionRibStations(end:boolean,positive:boolean){
  const sign=positive?1:-1;
  return [-1,1].map(along=>{
    const courses=junctionChamferCourses(end?sign:along,end?along:sign);
    // Keep a full rib outside the widest step of the pillar shoe.
    return along*(1.875-(courses+5)*U);
  });
}

function junction(p:RoomParts) {
  const h=90*U;
  for(const sx of [-1,1])for(const sz of [-1,1]){
    p.auditMark?.('pillar',`pillar-${sx}-${sz}`);
    // Exact stair-step collision follows the chamfer; the innermost step stops at 1.3125 m.
    const courses=junctionChamferCourses(sx,sz);
    for(let i=0;i<courses;i++){
      const a=sx*(1.875-i*U),b=sz*(1.875-(courses-i)*U);
      const x0=Math.min(a,a-sx*U),x1=Math.max(a,a-sx*U);
      p.block([x0,7*U,Math.min(b,sz*1.875)],[x1,h,Math.max(b,sz*1.875)],steel);
      // The continuous shoe bridges the drain and bears on the upper deck surface.
      const toe=b-sz*2*U;
      p.block([x0,0,Math.min(toe,sz*1.875)],[x1,7*U,Math.max(toe,sz*1.875)],dark);
    }
    const station=1.875-courses*U/2;
    const straps=fitting(p,sx*station,sz*station,-sx*Math.SQRT1_2,-sz*Math.SQRT1_2);
    const strapHalf=Math.min(.365,(courses*.5-1)*U*Math.SQRT2);
    for(const y of [.95,2.52]){
      straps.plate(-strapHalf,strapHalf,y,y+.09,-U,U,'door-leaf',true);
      for(const a of [2*U-strapHalf,strapHalf-2*U])straps.disc(a,y+.045,U,U,U,rim);
    }
    // Pack the stair-stepped chamfer to the back of the mounted instrument panel.
    const seat=station-1.5*U;
    const pads=sz<0?(sx<0?[[1.26,1.52],[1.58,1.93]]:[[1.18,1.74],[1.88,2.24]]):
      sx<0?[[1.19,1.50],[1.66,2.02]]:[[7*U,.72]];
    for(let i=0;i<courses;i++)for(let j=0;j<courses;j++){
      const dx=(i+.5)*U,dz=(j+.5)*U;
      if(Math.abs(dx-dz)>.35*Math.SQRT2||dx+dz<courses*U||dx+dz>(courses+2)*U)continue;
      const x=sx*(1.875-(i+.5)*U),z=sz*(1.875-(j+.5)*U);
      for(const [y,top] of pads)p.block([x-U/2,y,z-U/2],[x+U/2,top,z+U/2],'worn-steel');
    }
    p.auditMark?.('facility',`pillar-equipment-${sx}-${sz}`);
    const f=fitting(p,sx*seat,sz*seat,-sx*Math.SQRT1_2,-sz*Math.SQRT1_2);
    if(sz<0&&sx<0){
      f.dial(-.13,1.76,0,.17);f.dial(.17,1.71,0,.13,true);
      f.plate(-.24,.24,1.26,1.52,0,.06,'paint-navy',true);
      // Raised brass stencil "02".
      for(const [a,b,y,e] of [[-.18,-.15,1.31,1.47],[-.08,-.05,1.31,1.47],[-.15,-.08,1.44,1.47],[-.15,-.08,1.31,1.34],
        [.02,.16,1.44,1.47],[.13,.16,1.39,1.45],[.02,.16,1.37,1.4],[.02,.05,1.32,1.38],[.02,.16,1.31,1.34]])
        f.plate(a,b,y,e,.06,.10,'marine-brass');
    }else if(sz<0){
      f.plate(-.18,.16,1.18,1.74,0,.13,'stash-emerald',true);
      f.disc(-.01,1.49,.13,.105,.035,'marine-brass',true);f.disc(-.01,1.49,.165,.067,.035,dark,true);
      f.line(.16,1.40,.08,.23,1.40,.08,U,rim,true);f.line(.23,1.40,.08,.23,1.28,.09,U,rim,true);
      f.line(.23,1.28,.09,.23,1.28,.17,U,'wood-walnut',true);
      f.line(-.17,1.53,.08,-.28,1.53,.13,U,'marine-brass',true);
      f.line(-.27,1.33,.13,-.27,1.63,.13,.043,'rubber-carbon',true);
      for(const y of [1.33,1.63])f.disc(-.27,y,.10,.071,.09,'rubber-carbon',true);
      for(let i=0;i<12;i++)f.line(-.27+i*.012,1.31-.25*Math.sin(i*Math.PI/12),.12+(i%2)*.04,
        -.27+(i+1)*.012,1.31-.25*Math.sin((i+1)*Math.PI/12),.12+((i+1)%2)*.04,.021,'rubber-carbon',true);
      f.disc(.02,2.06,0,.18,.06,dark,true);f.disc(.02,2.06,.06,.15,.075,'paint-red',true);
      f.disc(.02,2.06,.135,.08,.035,'retro-coral',true);f.line(.17,1.94,.08,.21,2.03,.11,U,rim,true);
    }else if(sx<0){
      f.plate(-.28,.25,1.19,1.50,0,.12,'machine-graphite',true);
      for(const a of [-.18,-.015,.15]){
        f.disc(a,1.34,.12,.052,U,'marine-brass',true);f.line(a,1.34,.14,a+.03,1.41,.20,.029,rim,true);
      }
      const feed=f.at(.21,1.49,.04);
      p.drum(1,[feed[0],(1.49+h)/2,feed[2]],U,(h-1.49)/2,'galvanized-pipe',true);
      p.drum(1,[feed[0],h-U,feed[2]],2*U,U,steel,true);
      f.plate(-.28,.12,1.66,2.02,0,.055,'marine-brass',true);f.plate(-.245,.085,1.69,1.99,.055,.085,'enamel-cream');
      for(const [a,y,b,e] of [[-.22,1.84,-.155,1.84],[.065,1.84,.085,1.84],
        [-.155,1.775,-.155,1.905],[.065,1.775,.065,1.905],
        [-.155,1.775,.065,1.905],[-.155,1.905,.065,1.775]])
        f.line(a,y,.094,b,e,.094,.018,'paint-navy');
    }else{
      for(let i=-3;i<3;i++)f.plate(i*.0625,(i+1)*.0625,7*U,.72,0,.05,'safety-yellow',true);
      for(const a of [-.155,-.04,.075])f.line(a,.26,.072,a+.06,.67,.072,.031,'rubber-carbon',true);
      silt(p,1.41,1.625,.073,.075);p.barnacles(1.41,0,1.625);
    }
    const x=sx*1.07,z=sz*1.07;
    p.auditMark?.('shell-cut','ceiling-vent-recess');
    cutJunctionPocket(p,[x-.31,h,z-.25],[x+.31,h+3*U,z+.25]);
    p.auditMark?.('facility',`vent-${sx}-${sz}`);
    p.block([x-.31,h+3*U,z-.25],[x+.31,h+4*U,z+.25],dark,false);
    for(let i=-3;i<=3;i++)p.block([x+i*.08-U/2,h+U,z-.24],[x+i*.08+U/2,h+3*U,z+.24],'galvanized-pipe');
  }
  for(const s of [-1,1])for(const axis of [0,2] as const){
    p.auditMark?.('beam',`hub-beam-${axis}-${s}`);
    const f=fitting(p,axis===0?2*s:0,axis===2?2*s:0,axis===0?-s:0,axis===2?-s:0);
    f.plate(-.055,.055,h-.15,h,0,1.53,steel,true);
    f.plate(-.14,.14,h-.19,h-.15,0,1.53,'wall-rib',true);
  }
  const plate=(r:number,y:number,e:number,paint:string)=>{
    const hasCell=(x:number,z:number)=>Math.abs(x+U/2)+Math.abs(z+U/2)<r*1.42;
    p.model.shapes.push(custom([-r,y,-r],[r,e-U,r],([x,,z])=>hasCell(x,z),paint));
    const first=Math.ceil(-r/U)*U, bottom=Math.ceil(y/U)*U, top=Math.floor(e/U)*U;
    let previous:RoomSolid|undefined;
    for(let x=first;x<=r;x+=U){
      let z=first;
      while(z<=r&&!hasCell(x,z))z+=U;
      if(z>r)continue;
      let end=z+U;
      while(end<=r&&hasCell(x,end))end+=U;
      if(previous&&previous.max[0]===x&&previous.min[2]===z&&previous.max[2]===end){
        previous.max=[x+U,top,end];
      }else{
        previous={min:[x,bottom,z],max:[x+U,top,end]};
        p.solids.push(previous);
      }
    }
  };
  p.auditMark?.('facility','distributor');
  const flangeStep=snap(h-.17),flangeBase=snap(h-.21);
  plate(.45,flangeStep,h,steel);plate(.37,flangeBase,flangeStep,'wall-rib');
  const pipeY=h-10*U;
  p.cbox([-5*U,pipeY-4*U,-5*U],[5*U,flangeBase,5*U],U,'stash-emerald',true);
  for(const axis of [0,2] as const)for(const sign of [-1,1]){
    const face=(along:number,y:number,cross:number):V3=>axis===0?[sign*along,y,cross]:[cross,y,sign*along];
    p.drum(axis,face(6.5*U,pipeY,0),3.75*U,1.5*U,'galvanized-pipe',true);
    for(const y of [-2,2])for(const cross of [-2,2])
      p.drum(axis,face(8.5*U,pipeY+y*U,cross*U),.9*U,.5*U,'marine-brass',true);
  }
  // The pack mounts its seed-selected buildCeilingLamp directly beneath the distributor.
}

function cutJunctionPocket(p:RoomParts,lo:V3,hi:V3){
  p.carve(lo,hi);
  const cutMin=vector(lo,snap),cutMax=vector(hi,snap);
  for(let i=p.solids.length-1;i>=0;i--){
    const {min,max}=p.solids[i];
    const insideMin=min.map((v,j)=>Math.max(v,cutMin[j]));
    const insideMax=max.map((v,j)=>Math.min(v,cutMax[j]));
    if(insideMin.some((v,j)=>v>=insideMax[j]))continue;
    const strips:RoomSolid[]=[];
    const a:[number,number,number]=[...min],b:[number,number,number]=[...max];
    for(const j of [0,1,2] as const){
      if(a[j]<insideMin[j]){
        const edge:[number,number,number]=[...b];edge[j]=insideMin[j];
        strips.push({min:[...a],max:edge});
      }
      if(b[j]>insideMax[j]){
        const edge:[number,number,number]=[...a];edge[j]=insideMax[j];
        strips.push({min:edge,max:[...b]});
      }
      a[j]=insideMin[j];b[j]=insideMax[j];
    }
    p.auditReplaceSolid?.(p.solids[i],strips);
    p.solids.splice(i,1,...strips);
  }
}

function junctionWall(p:RoomParts,side:Side,open:boolean,withHose:boolean){
  const end=side==='bow'||side==='stern',s=side==='bow'||side==='port'?-1:1;
  const f=fitting(p,end?2*s:0,end?0:2*s,end?-s:0,end?0:-s),axis=end?0:2;
  // Finish the skirting and the projecting belt at each chamfer. The unbroken
  // 4U wall itself remains behind the pillar, including at both roof corners.
  p.auditMark?.('shell-cut',`pillar-return-${side}`);
  for(const along of [-1,1]){
    const courses=junctionChamferCourses(end?s:along,end?along:s);
    const localSign=end?s*along:-s*along;
    for(const [y,top,span] of [[0,7*U,courses+(end?2:0)],[7*U,90*U,courses]]){
      const near=1.875-span*U,far=1.875;
      const [a,b]=localSign<0?[-far,-near]:[near,far];
      cutJunctionPocket(p,...f.bounds(a,b,y,top,4*U,7*U));
    }
  }
  // Each of the four cast branches belongs to its side, so open/closed kit pieces share the hub exactly.
  const stop=open?.125:.3125,pipeY=80*U;
  const connection=2-8*U;
  p.auditMark?.('facility',`branch-${side}`);
  const pipeCenter=f.at(0,pipeY,(stop+connection)/2);
  p.drum(axis,pipeCenter,.060,(connection-stop)/2,'copper-pipe',true);
  f.disc(0,pipeY,stop,.103,.06,'galvanized-pipe',true);
  if(open)return;
  // Blind branches turn up into a gland at the underside of the suspended ceiling.
  const branch=f.at(-.25,pipeY,stop);
  f.line(0,pipeY,stop,-.25,pipeY,stop,.06,'copper-pipe',true);
  p.drum(1,[branch[0],(pipeY+90*U)/2,branch[2]],.060,(90*U-pipeY)/2,'copper-pipe',true);
  p.drum(1,[branch[0],89*U,branch[2]],.105,U,steel,true);
  const housing=(a:number,b:number,y:number,h:number,d:number,e:number,paint:string)=>
    p.cbox(...f.bounds(a,b,y,h,d,e),U,paint,true);
  const ring=(a:number,y:number,d:number,r:number,tube:number,paint:string)=>{
    p.ring(axis,f.at(a,y,d),r,tube,paint);
    // Each arc uses its own bounds so the center of the ring stays open.
    for(let i=0;i<16;i++){
      const start=i*Math.PI/8,end=(i+1)*Math.PI/8;
      const x0=a+r*Math.cos(start),x1=a+r*Math.cos(end);
      const y0=y+r*Math.sin(start),y1=y+r*Math.sin(end);
      const [min,max]=f.bounds(Math.min(x0,x1)-tube,Math.max(x0,x1)+tube,
        Math.min(y0,y1)-tube,Math.max(y0,y1)+tube,d-tube,d+tube);
      p.solids.push({min,max});
    }
  };
  // Leave an unbroken outer hull behind each pocket; only the inner skin, waist band and stiffeners are cut.
  p.auditMark?.('shell-cut',`blind-recess-${side}`);
  const pockets=[[-.58,.56,1.53,2.34]];
  if(withHose)pockets.push([-.91,.12,.42,1.44]);
  for(const [a,b,y,h] of pockets)
    cutJunctionPocket(p,...f.bounds(a,b,y,h,2*U,.25));
  p.auditMark?.('facility',`upper-niche-${side}`);
  if(end){
    f.disc(0,1.93,2*U,.34,.04,'marine-glass',true);
    ring(0,1.93,.17,.32,.071,'marine-brass');
    for(let i=0;i<8;i++){
      const a=i*Math.PI/4;f.disc(.32*Math.cos(a),1.93+.32*Math.sin(a),.216,U,.04,rim);
    }
    for(const [a,y,b,h] of [[-.18,2.15,-.04,1.97],[-.04,1.97,.03,1.82],[-.04,1.97,.12,1.99]])
      f.line(a,y,.12,b,h,.12,.022,'rubber-carbon');
  }else{
    for(const a of [-.28,.28]){
      housing(a-.26,a+.26,1.63,2.25,.07,.14,'door-frame');
      f.plate(a-.21,a+.21,1.67,2.21,.14,.17,dark);
      for(let i=0;i<5;i++)f.plate(a-.20,a+.20,1.69+i*.10,1.74+i*.10,.17,.23,'galvanized-pipe',true);
    }
  }
  if(withHose){
    p.auditMark?.('facility',`hose-reel-${side}`);
    housing(-.88,.09,.48,1.38,.07,.15,'paint-red');
    f.plate(-.82,.03,.53,1.33,.15,.18,dark);
    for(const a of [-.85,.05])f.plate(a-U,a+U,.51,1.35,.14,.28,'oxide-red-primer',true);
    for(const y of [.51,1.32])f.plate(-.85,.05,y,y+.045,.14,.28,'oxide-red-primer',true);
    for(const r of [.10,.17,.235])ring(-.39,.94,.205,r,.033,'med-white');
    f.disc(-.39,.94,.19,.068,.07,'marine-brass',true);
    f.line(-.55,.77,.22,-.61,.64,.24,.041,'med-white',true);
    p.spike(f.at(-.61,.64,.24),f.at(-.46,.63,.24),.062,.031,'marine-brass',true);
    f.disc(-.08,.76,.19,.075,.08,'paint-red',true);
    f.line(-.08,.76,.28,-.08,.86,.28,.031,'paint-red',true);
    // Half-open narrow red access leaf swinging away from the hose.
    for(let i=0;i<7;i++)f.plate(-.86+i*.031,-.82+i*.031,.55,1.30,.25+i*.018,.30+i*.018,'paint-red',true);
  }
  for(const [a,vy] of [[.40,.91],[.80,1.16]]){
    p.auditMark?.('facility',`riser-${side}-${a}`);
    const center=f.at(a,0,.32);
    p.lathe(center,.16,.145,y=>y<.055?.145:y<.10?.12:.098,'door-frame',true);
    for(const da of [-.086,.086])for(const dd of [-.082,.082])
      p.drum(1,f.at(a+da,.067,.32+dd),.027,.021,rim);
    p.drum(1,f.at(a,45*U,.32),.069,45*U,'galvanized-pipe',true);
    p.drum(1,f.at(a,89*U,.32),.125,U,'door-frame',true);
    for(const da of [-.075,.075])for(const dd of [-.075,.075])
      p.drum(1,f.at(a+da,87.5*U,.32+dd),.025,U/2,rim);
    p.lathe(f.at(a,vy-.15,.32),.31,.118,y=>y<.04||y>.26?.117:.086,'stash-emerald',true);
    f.disc(a,vy,.35,.075,.12,'machine-graphite',true);
    ring(a,vy,.49,.095,.027,'marine-brass');
    f.line(a-.07,vy,.49,a+.07,vy,.49,.020,'marine-brass',true);
    f.line(a,vy+.14,.32,a+.10,vy+.25,.36,U,'copper-pipe',true);f.dial(a+.10,vy+.29,.36,.083);
    for(const y of [.35,2.03]){f.plate(a-.13,a+.13,y,y+.065,.12,.35,steel,true);p.ring(1,f.at(a,y+.04,.32),.074,.023,rim,true);}
  }
}

// The through-hold standalone ladder faces east. The shaft kit mounts the same hardware on its north wall.
function shaftLadder(p:RoomParts,height:number,north:boolean,onWall=false) {
  const f=north?fitting(p,0,onWall?-1.875:-1.125,0,1):fitting(p,-1.125,0,1,0);
  // Leave the full boarding notch clear below one metre.
  const mounts=north?[1.5,2.3125,height-.375]:[];
  if(!north)for(let y=.18;y<height-.11;y+=1.2)mounts.push(y);
  for(const a of [-.34375,.34375]){
    const q=f.at(a,height/2,.28125);
    p.drum(1,q,.052,height/2,'safety-yellow',true);
    for(const y of mounts){
      f.plate(a-.11,a+.11,y-.12,y+.12,-.035,.035,steel,true);
      for(const da of [-.065,.065])for(const dy of [-.074,.074])f.disc(a+da,y+dy,.034,.024,U,rim);
      f.line(a,y,.034,a,y,.282,.045,'galvanized-pipe',true);
      if(north&&!onWall){
        // Folded standoff bracket welds the girder web all the way back to the load-bearing bulkhead.
        const wallDepth=-.75, wallPlate=-.6875;
        f.plate(a-.0625,a+.0625,y-.0625,y+.0625,wallPlate,-.03125,steel,true);
        f.plate(a-.095,a+.095,y-.125,y+.125,wallDepth,wallPlate,'wall-rib',true);
        for(const d of [-.075,.075])f.disc(a+d,y,wallPlate,U,U,rim);
      }
    }
    if(north&&!onWall){
      // Seat the carrier on the bulkhead between mounting pads.
      for(const [i,y] of mounts.entries()){
        const bottom=i===0?0:mounts[i-1]+.125;
        f.plate(a-.09,a+.09,bottom,y-.125,-.75,-.6875,'door-leaf',true);
      }
      f.plate(a-.09,a+.09,mounts[mounts.length-1]+.125,height,-.75,-.6875,'door-leaf',true);
    }
  }
  for(let y=.125;y<height;y+=.25){
    f.line(-.344,y,.28125,.344,y,.28125,.041,onWall?'safety-yellow':rim,true);
    for(let k=-2;k<=2;k++)
      f.line(k*.10,y+.022,.286,k*.10+.045,y+.022,.286,.024,'galvanized-pipe');
  }
}
export function ladderWell(p:RoomParts,height=4) {shaftLadder(p,height,false);}

// The crate's rope handles almost touch the 4U shell. Recess the corner skirting to the
// structural plate and split only its extra 3U of collision, keeping the hull watertight.
function shaftWallLanding(p:RoomParts,side:Side){
  const end=side==='bow'||side==='stern',sign=side==='bow'||side==='port'?-1:1;
  const f=fitting(p,end?2*sign:0,end?0:2*sign,end?-sign:0,end?0:-sign);
  p.auditMark?.('shell-cut',`landing-notch-${side}`);
  for(const signAlong of [-1,1]){
    const [lo,hi]=f.bounds(signAlong<0?-1.875:1.09375,signAlong<0?-1.09375:1.875,0,.4375,.125,.25);
    p.carve(lo,hi);
    p.solids=p.solids.flatMap(b=>{
      const low=b.min.map((v,i)=>Math.max(v,lo[i]));
      const high=b.max.map((v,i)=>Math.min(v,hi[i]));
      if(low.some((v,i)=>v>=high[i]))return [b];
      const pieces:RoomSolid[]=[];
      const a=[...b.min] as [number,number,number],c=[...b.max] as [number,number,number];
      for(const i of [0,1,2]){
        if(a[i]<low[i]){const max=[...c] as [number,number,number];max[i]=low[i];pieces.push({min:[...a],max});a[i]=low[i];}
        if(c[i]>high[i]){const min=[...a] as [number,number,number];min[i]=high[i];pieces.push({min,max:[...c]});c[i]=high[i];}
      }
      p.auditReplaceSolid?.(b,pieces);
      return pieces;
    });
  }
}

// The north ladder's outside rail is 13U off centre. Leave one voxel to the landing.
export const LADDER_LANDING = { halfGap:14*U, front:-.75, wellEdge:1.09375 } as const;
function shaftInterior(p:RoomParts,rise:number,ship=false){
  const edge=LADDER_LANDING.wellEdge,limit=1.875,accessHalf=ship?LADDER_LANDING.halfGap:16*U;
  const front=ship?LADDER_LANDING.front:-edge;
  const returnOffset=rise-4;
  const ringCollision=(center:V3,radius:number,tube:number)=>{
    for(let i=0;i<12;i++){
      const point=(j:number)=>[center[0]+radius*Math.cos(j*Math.PI/6),center[1]+radius*Math.sin(j*Math.PI/6)];
      const [x0,y0]=point(i),[x1,y1]=point(i+1),z=center[2];
      p.solids.push({min:[Math.min(x0,x1)-tube,Math.min(y0,y1)-tube,z-tube],
        max:[Math.max(x0,x1)+tube,Math.max(y0,y1)+tube,z+tube]});
    }
  };
  const grate=(x0:number,x1:number,z0:number,z1:number)=>{
    p.solids.push({min:[x0,-.125,z0],max:[x1,0,z1]});
    p.model.shapes.push({kind:'pattern',min:[x0,-.125,z0],max:[x1-U,-U,z1-U],materialAt([x,y,z]){
      const ix=((Math.round(x/U)%8)+8)%8,iz=((Math.round(z/U)%8)+8)%8;
      if(ix<2)return 'door-frame';
      if(y>=-2*U&&iz===0)return 'galvanized-pipe';
    }});
  };
  p.auditMark?.('base','landing-grate');
  // Stop the grate at the skin and leave a sleeve through its rim for the scale.
  grate(-limit,-accessHalf,-limit,front);grate(accessHalf,limit,-limit,front);
  // Band the cut grating in its original footprint, including the thin cross bars
  // at the ladder notch. Its existing deck collider already covers these edges.
  for(const [x0,x1] of [[-limit,-accessHalf],[accessHalf,limit]]){
    const lip=x1<0?x1-U:x0;
    p.block([lip,-.125,-limit],[lip+U,0,front],'marine-steel',false);
    for(const z of [-limit,front-U])
      p.block([x0,-.125,z],[x1,0,z+U],'marine-steel',false);
  }
  // South landing service sleeves continue through the upper deck. The grating and
  // its collision use the same strips around the flanges, cable tray and depth scale.
  const sleeves=[[-1.75,-1.5,1.375,1.625],[-1.4375,-1.09375,1.5,1.84375],
    [.75,1.125,1.5,1.8125],[1.59375,1.78125,1.71875,1.8125]];
  const cuts=[-limit,...sleeves.flatMap(([x0,x1])=>[x0,x1]),limit];
  for(let i=0;i<cuts.length-1;i++){
    const x0=cuts[i],x1=cuts[i+1],slot=sleeves.find(h=>h[0]===x0);
    if(slot){grate(x0,x1,edge,slot[2]);grate(x0,x1,slot[3],limit);}
    else grate(x0,x1,edge,limit);
  }
  grate(-limit,-edge,front,edge);grate(edge,limit,front,edge);
  for(const s of [-1,1])for(const side of [0,2] as const){
    p.auditMark?.('beam',`landing-channel-${side}-${s}`);
    const ladderSide=side===2&&s===-1;
    const f=fitting(p,side===0?s*edge:0,side===2?s*edge:0,side===0?s:0,side===2?s:0);
    const half=side===0?edge:edge+.125;
    const spans=ladderSide?[[-half,-accessHalf],[accessHalf,half]]:[[-half,half]];
    for(const [lo,hi] of spans){
      f.plate(lo,hi,-.1875,-.0625,0,.0625,'door-leaf',true);
      for(const y of [-.25,-.0625])f.plate(lo,hi,y,y+.0625,0,.125,steel,true);
      for(let a=-.92;a<1;a+=.375)if(a-.032>=lo&&a+.032<=hi)f.disc(a,-.16,0,.032,.04,'worn-steel');
    }
    // Use the same stepped strips for the punched web and its collision.
    const along=s*.63;
    for(let i=0;i<25;i++){
      const d=i*U,top=-.125,bottom=top-(i+1)*U*.83;
      const diff=d-.54,cut=.112**2-diff**2,centerY=-.37;
      if(cut<=0)f.plate(along-.047,along+.047,bottom,top,d,d+U,steel,true);
      else {
        const span=Math.sqrt(cut);
        if(snap(centerY-span)>snap(bottom))f.plate(along-.047,along+.047,bottom,centerY-span,d,d+U,steel,true);
        if(snap(top)>snap(centerY+span))f.plate(along-.047,along+.047,centerY+span,top,d,d+U,steel,true);
      }
    }
    f.line(along,-.17,0,along,-.79,limit-edge,.046,'wall-rib',true);
    f.plate(along-.12,along+.12,-.80,-.13,limit-edge-.06,limit-edge,'door-leaf',true);
    for(const y of [-.68,-.22])for(const offset of [-.08,.08])f.disc(along+offset,y,limit-edge-.075,.03,.045,rim);
  }
  // East/west door leaves sweep through the middle of their landings. Short return rails flank that path.
  const rails=(x0:number,z0:number,x1:number,z1:number)=>{
    p.auditMark?.('facility',`rail-${x0}-${z0}-${x1}-${z1}`);
    const xlo=Math.min(x0,x1),xhi=Math.max(x0,x1),zlo=Math.min(z0,z1),zhi=Math.max(z0,z1);
    p.block([xlo-U,0,zlo-U],[xhi+U,.0625,zhi+U],steel,true);
    for(const [x,z] of [[x0,z0],[x1,z1]]){
      p.block([x-.0625,.0625,z-.0625],[x+.0625,.125,z+.0625],'door-leaf',true);
      p.drum(1,[x,.5875,z],.038,.4625,'galvanized-pipe',true);
    }
    for(const y of [.52,1.015625])p.bar([x0,y,z0],[x1,y,z1],.037,'galvanized-pipe',true);
  };
  // The 16U post centers leave slightly over 0.95 m between the inside rail faces.
  for(const s of [-1,1]){
    rails(s*.53125,edge+.0625,s*(edge+.06),edge+.0625);
    if(!ship)rails(s*(accessHalf+2*U),-edge-.0625,s*(edge+.06),-edge-.0625);
    for(const end of [-1,1])rails(s*(edge+.06),end*.8125,s*(edge+.06),end*(edge-.09375));
  }
  p.auditMark?.('facility','ladder');
  shaftLadder(p,rise,true,ship);

  const wall=fitting(p,0,2,0,-1),pipe=1.265625,hydraulic=1.625;
  for(const [a,r,paint] of [[pipe,.118,'galvanized-pipe'],[hydraulic,.048,'copper-pipe']] as const){
    p.auditMark?.('facility',a===pipe?'riser-main':'riser-hydraulic');
    const shoe=a,depth=a===pipe?.328125:.5;
    p.drum(1,wall.at(shoe,.219,depth),r,.219,paint,true);
    wall.line(shoe,.438,depth,a,.86,depth,r,paint,true);
    // Return to the same penetration coordinates used by the foot of the floor above.
    p.drum(1,wall.at(a,1.95+returnOffset/2,depth),r,1.09+returnOffset/2,paint,true);
    wall.line(a,3.04+returnOffset,depth,shoe,3.46875+returnOffset,depth,r,paint,true);
    p.drum(1,wall.at(shoe,rise-.265625,depth),r,.265625,paint,true);
    const flange=r+U;
    p.drum(1,wall.at(shoe,rise-U,depth),flange,U,'door-frame',true);
    for(const da of [-.61*flange,.61*flange])for(const dd of [-.61*flange,.61*flange])
      p.drum(1,wall.at(shoe+da,rise-2.5*U,depth+dd),.023,U/2,rim);
    for(const y of [.94,2.34,3.04+returnOffset]){
      wall.plate(a-r-.075,a+r+.075,y-.065,y+.065,.125,depth,steel,true);
      p.ring(1,wall.at(a,y,depth),r,.032,rim,true);
      for(const da of [-r-.045,r+.045])wall.disc(a+da,y,depth+.02,.028,.048,rim);
    }
  }
  p.auditMark?.('facility','riser-main');
  p.lathe(wall.at(pipe,1.05,.36),.51,.17,y=>y<.055||y>.45?.17:.122+Math.sin(y*6)*.035,'stash-emerald',true);
  wall.disc(pipe,1.33,.34,.12,.13,'machine-graphite',true);
  wall.disc(pipe,1.33,.47,.045,.09,'marine-brass',true);
  const wheel=wall.at(pipe,1.33,.55);
  p.ring(2,wheel,.19,.033,'marine-brass');
  ringCollision(wheel,.19,.033);
  for(let i=0;i<3;i++){
    const a=i*Math.PI/3;wall.line(pipe-.17*Math.cos(a),1.33-.17*Math.sin(a),.55,
      pipe+.17*Math.cos(a),1.33+.17*Math.sin(a),.55,.022,'marine-brass',true);
  }
  wall.line(pipe,1.59,.27,pipe-.12,1.59,.28,.033,'copper-pipe',true);
  wall.line(pipe-.12,1.59,.28,pipe-.12,1.80,.29,.03,'copper-pipe',true);
  wall.dial(pipe-.12,1.85,.28,.10);
  p.auditMark?.('facility','cable-tray');
  // Perforated galvanized cable tray with distinct black cable bundles and penetration seals.
  const trayWall=fitting(p,0,2-.125,0,-1);
  const trayX=-1.48, trayEnd=3+returnOffset, trayReturn=3.47+returnOffset;
  for(const y of [1,2.5])wall.plate(trayX-.109375,trayX+.109375,y,y+.0625,.125,.28125,steel,true);
  const foot=-.9375;
  trayWall.plate(foot-.15,foot+.15,0,.44,.14,.19,'galvanized-pipe',true);
  trayWall.plate(trayX-.15,trayX+.15,.91,trayEnd,.14,.19,'galvanized-pipe',true);
  trayWall.plate(foot-.15,foot+.15,trayReturn,rise,.14,.19,'galvanized-pipe',true);
  for(const a of [trayX-.125,trayX+.125]){
    const low=foot+a-trayX;
    trayWall.plate(low-.025,low+.025,0,.47,.18,.31,'galvanized-pipe',true);
    trayWall.line(low,.46,.235,a,.93,.235,.055,'galvanized-pipe',true);
    trayWall.plate(a-.025,a+.025,.90,trayEnd,.18,.31,'galvanized-pipe');
    trayWall.line(a,trayEnd-U/2,.235,low,trayReturn,.235,.055,'galvanized-pipe',true);
    trayWall.plate(low-.025,low+.025,trayReturn,rise,.18,.31,'galvanized-pipe',true);
    // The punched slots leave a continuous lip on each side of the tray's web.
    const brace=(y:number,h:number,d:number,e:number)=>{
      const [min,max]=trayWall.bounds(a-.025,a+.025,y,h,d,e);
      p.solids.push({min:vector(min,snap),max:vector(max,snap)});
    };
    brace(.90,trayEnd,.18,.22);
    brace(.90,trayEnd,.285,.31);
    let webBottom=.90;
    for(let i=5;i*.18+.115<trayEnd;i++){
      const lo=i*.18+.055,hi=i*.18+.115;
      p.carve(...trayWall.bounds(a-.04,a+.04,lo,hi,.22,.285));
      brace(webBottom,lo,.22,.285);
      webBottom=hi;
    }
    if(snap(webBottom)<snap(trayEnd))brace(webBottom,trayEnd,.22,.285);
  }
  for(const a of [-.068,.0,.068]){
    trayWall.line(foot+a,0,.215,foot+a,.44,.215,.035,'rubber-carbon',true);
    trayWall.line(foot+a,.44,.215,trayX+a,.91,.215,.035,'rubber-carbon',true);
    trayWall.line(trayX+a,.91,.215,trayX+a,trayEnd,.215,.035,'rubber-carbon',true);
    trayWall.line(trayX+a,trayEnd,.215,foot+a,trayReturn,.215,.035,'rubber-carbon',true);
    trayWall.line(foot+a,trayReturn,.215,foot+a,rise-U,.215,.035,'rubber-carbon',true);
  }
  trayWall.plate(foot-.15,foot+.15,.03,.18,.13,.33,'oxide-red-primer',true);
  trayWall.plate(foot-.15,foot+.15,rise-6*U,rise,.13,.33,'oxide-red-primer',true);
  for(let i=2;i*.55<trayEnd;i++)trayWall.plate(trayX-.13,trayX+.13,i*.55,i*.55+.032,.23,.27,steel,true);
  p.auditMark?.('facility','depth-scale');
  // Outboard of the cable tray and the upper landing's gusset, readable down the full face.
  const gauge=-1.6875;
  for(const y of [.625,2.25,rise-.3125])wall.plate(gauge-.0625,gauge+.0625,y,y+.0625,.125,.21875,steel,true);
  trayWall.plate(gauge-3*U,gauge+3*U,0,rise,.0625,.125,'paint-navy',true);
  for(let i=0;(4*i+3)*U<rise;i++){
    const y=(4*i+2)*U;
    trayWall.plate(gauge-2*U,gauge+(i%4===0?2*U:0),y,y+U,.125,.15625,'med-white');
  }
  p.auditMark?.('facility','lifering');
  // The float's four canvas straps wrap its toroidal body; the opening remains clear.
  const f=fitting(p,0,-2,0,1),a=1.15,y=2.50;
  f.plate(a-.18,a+.18,y-.31,y-.23,.13,.29,'door-leaf',true);
  for(const d of [-.15,.15])f.line(a+d,y-.28,.26,a+d,y-.17,.40,U,rim,true);
  p.ring(2,f.at(a,y,.32),.235,.075,'retro-coral');
  for(let i=0;i<4;i++){
    const angle=Math.PI/4+i*Math.PI/2,q=f.at(a,y,.32);
    p.model.shapes.push(custom([q[0]-.33,y-.33,q[2]-.10],[q[0]+.33,y+.33,q[2]+.10],v=>{
      const xx=v[0]+U/2-q[0],yy=v[1]+U/2-y,dd=v[2]+U/2-q[2];
      const l=Math.hypot(xx,yy);return (l-.235)**2+dd**2<=.077**2&&
        xx*Math.cos(angle)+yy*Math.sin(angle)>0&&Math.abs(-xx*Math.sin(angle)+yy*Math.cos(angle))<.052;
    },'med-white'));
  }
  ringCollision(f.at(a,y,.32),.235,.077);
}

function worktop(p: RoomParts,x:number,z:number,length:number,width:number,height:number,paint:string) {
  const left=x-length/2, right=x+length/2, front=z-width/2, back=z+width/2;
  p.block([left,height-.11,front],[right,height,back],paint);
  for(const a of [left+.09,right-.19]) for(const b of [front+.06,back-.16])
    p.block([a,0,b],[a+.1,height-.10,b+.1],steel);
}

function rack(p: RoomParts, x:number,z:number,length:number,width:number,height:number) {
  const left=x-length/2,front=z-width/2;
  for(const a of [left,left+length-.09]) for(const b of [front,front+width-.09])
    p.block([a,0,b],[a+.09,height,b+.09],steel);
  for(const y of [.15,height*.43,height*.81])
    p.block([left,y-.09,front],[left+length,y,front+width],'door-leaf');
}

function rigging(p: RoomParts) {
  const {pt,slab,edge,bar,disc,ring,taper}=cabinTools(p);
  const solid=(a:V3,b:V3)=>p.solids.push({min:pt(...a),max:pt(...b)});
  // Slice the large round parts into voxel-aligned bands to keep their corners clear.
  const roundSolid=(axis:0|1,at:V3,r:number,from:number,to:number)=>{
    const across=at[1-axis], last=Math.floor(across-.5+r)+1;
    for(let lo=Math.ceil(across-.5-r);lo<last;){
      const hi=Math.min(lo+3,last);
      const near=Math.max(0,lo+.5-across,across-hi+.5);
      const depth=Math.sqrt(r*r-near*near);
      const z0=Math.ceil(at[2]-.5-depth),z1=Math.floor(at[2]-.5+depth)+1;
      if(z0<z1)solid(axis===0?[from,lo,z0]:[lo,from,z0],axis===0?[to,hi,z1]:[hi,to,z1]);
      lo=hi;
    }
  };
  const bronze='marine-brass', iron='machine-graphite', green='stash-emerald', rope='stash-pine', zinc='galvanized-pipe';
  p.auditMark?.('facility','watch-station');
  // Watch station on the west bulkhead, clear of the door's swing.
  slab(-60,49,35,-56,52,49,'wood-walnut');
  p.lathe(pt(-53,40,42),9*U,5*U,h=>(2.2+2.8*(1-h/(9*U))**2)*U,bronze);
  for(const [y,Y,r] of [[40,43,4.7],[43,46,3.25],[46,49,2.45]])roundSolid(1,[-53,y,42],r,y,Y);
  bar([-57,51,42],[-53,50,42],1.2,bronze);disc(1,-53,39,42,1.3,1.2,bronze);
  bar([-53,38,42],[-54,35,42],.7,'enamel-cream');
  slab(-60,32,55,-58,39,72,steel);
  edge(-58,32,55,-56,41,72,bronze);
  p.relief(pt(-56,34,57),pt(-55,40,70),[2,1],(u,v)=>Math.round(v/U)%2===0&&Math.round(u/U)%5!==0,iron);
  slab(-60,32,75,-58,39,84,steel);edge(-58,32,75,-54,34,84,dark);
  for(const z of [75,82])slab(-58,34,z,-55,40,z+2,steel);

  // A full coil turns on a through axle; the tail passes the two fairlead cheeks.
  for(const [x,c] of [[-37,rope],[-8,'cargo-blue']] as const){
    p.auditMark?.('facility',`rope-drum-${x}`);
    const axleZ=75;
    for(const end of [x-12,x+12]){
      slab(end-1,0,axleZ-13,end+2,4,axleZ+12,iron);
      bar([end,4,axleZ-12],[end,20,axleZ],1.5,iron);bar([end,20,axleZ],[end,4,axleZ+11],1.5,iron);
      disc(0,end,19,axleZ,3.5,1.8,zinc);
      for(const z of [axleZ-11,axleZ+9])disc(1,end,4,z,1,1,zinc);
    }
    disc(0,x,19,axleZ,2.2,15,zinc);
    for(const end of [x-10,x+10]){
      p.drum(0,pt(end,19,axleZ),11.5*U,U,iron);
      roundSolid(0,[end,19,axleZ],11.5,end-1,end+1);
      for(let i=0;i<6;i++){const a=i*Math.PI/3;bar([end+(end<x?-1:1),19,axleZ],[end+(end<x?-1:1),19+9*Math.sin(a),axleZ+9*Math.cos(a)],.8,zinc);}
    }
    p.drum(0,pt(x,19,axleZ),9*U,9*U,c);
    for(let d=-8;d<=8;d+=2.3)p.ring(0,pt(x+d,19,axleZ),9.4*U,1.35*U,c);
    roundSolid(0,[x,19,axleZ],10.75,x-9,x+7);
    roundSolid(0,[x,19,axleZ],9,x+7,x+9);
    for(const a of [x-5,x+5])edge(a-1,0,60,a+1,9,65,green);
    disc(0,x,7,62,2.6,5,zinc);bar([x+5,13,67],[x+2,9,63],1.2,c);bar([x+2,9,63],[x,5,56],1.2,c);
  }
  p.auditMark?.('facility','winch');
  edge(-58,0,47,-44,5,61,green);p.lathe(pt(-51,5,54),13*U,6*U,h=>(h<2*U||h>10*U?6:4)*U,green);
  for(const [y,Y,r] of [[5,7,6],[7,15,4],[15,18,6]])roundSolid(1,[-51,y,54],r,y,Y);
  disc(1,-51,18,54,5,1.5,iron);
  for(let i=0;i<9;i++){const a=i*Math.PI*2/9,x=-51+5*Math.cos(a),z=54+5*Math.sin(a);slab(x-1,18,z-1,x+1,20,z+1,bronze);}
  bar([-51,20,54],[-44,21,54],1,zinc);bar([-44,21,54],[-44,25,54],1.2,'wood-walnut');
  p.auditMark?.('facility','floor-coil');
  for(const r of [4,6.4,8.8])p.ring(1,pt(-30,1.6,48),r*U,1.15*U,rope);
  roundSolid(1,[-30,1.6,48],9.95,0,3);
  bar([-30,2,39],[-19,2,41],1,rope);

  // North-east cage. The short west return stops well before its open access.
  const fence=(x:number,z:number,dx:number,dz:number,n:number)=>{
    const pos=(i:number,y:number):V3=>[x+dx*i,y,z+dz*i];
    slab(x-1,0,z-1,x+dx*n+2,24,z+dz*n+2,steel);
    for(const i of [0,n])slab(x+dx*i-1,24,z+dz*i-1,x+dx*i+2,69,z+dz*i+2,iron);
    for(const y of [23,67])bar(pos(0,y),pos(n,y),1.3,iron);
    for(const sign of [-1,1])for(let start=-48;start<=n+48;start+=7){
      const a=Math.max(0,sign>0?-start:start-n),b=Math.min(43,sign>0?n-start:start);
      if(b>a)p.bar(pt(...pos(start+sign*a,24+a)),pt(...pos(start+sign*b,24+b)),.65*U,zinc);
    }
    // A diver cannot fit through a 0.15 m mesh opening; one thin plane covers the panel.
    solid([x-1,24,z-1],[x+dx*n+1,67,z+dz*n+1]);
  };
  p.auditMark?.('facility','tool-fence');
  fence(19,47,1,0,36);fence(19,79,0,1,9);
  // Short feet bridge the gap to the skin, clear of the waist strip.
  for(const y of [19,65])slab(55,y,46,60,y+2,49,iron);
  p.auditMark?.('facility','long-tool-rack');
  // Bolted foot rack and a slotted retaining comb behind the four long tools.
  slab(42,0,55,58,4,86,'wood-walnut');slab(55,36,54,59,39,82,green);
  for(const [i,z] of [56,64,72,80].entries()){
    bar([49,4,z],[56,52+i*2,z],1,i<2?'wood-walnut':zinc);
    if(i===0){edge(51,52,z-4,59,55,z+4,'table-oak');for(let j=-3;j<=3;j+=2)slab(52,55,z+j,58,58,z+j+1,'rubber-carbon');}
    if(i===1){taper([56,53,z],[57,61,z],1.3,.7,zinc);bar([56,55,z],[56,58,z-3],1,zinc);bar([56,58,z-3],[56,60,z-3],.8,zinc);}
    if(i===2)bar([56,55,z],[53,59,z],1.3,iron);
    if(i===3)taper([56,57,z],[56,63,z],1.2,3.3,'worn-steel');
  }
  p.auditMark?.('facility','tool-drawers');
  edge(23,1,74,41,28,90,green);
  for(const y of [4,10,16,22]){slab(24,y,72,40,y+4,74,'switchboard-jade');bar([29,y+2,71],[36,y+2,71],.8,bronze);}
  disc(2,38,25,72,1.4,.7,bronze);

  p.auditMark?.('facility','stores-rack');
  // Keep the case entirely on the middle deck, inside the rack's steel apron.
  p.translated(pt(4,0,6),rack=>{
    const {slab,edge,pad,bar,disc,ring,taper}=cabinTools(rack);
    for(const x of [-36,-8,47])for(const z of [-91,-68]){
      slab(x,0,z,x+2,69,z+3,steel);slab(x,0,z,x+4,69,z+1,steel);
      for(let y=5;y<68;y+=7)slab(x+1,y,z+3,x+2,y+2,z+4,dark);
    }
    for(const y of [6,24,53]){
      for(const z of [-91,-83,-75])slab(-36,y-3,z,51,y,Math.min(z+8,-66),z===-83?'table-oak':rope);
      slab(-36,y-3,-67,51,y,-65,steel);
    }
    // Bottom: rimmed steel drums, battened parts case, crossed chain links and bollard.
    for(const x of [-26,-11]){
      disc(1,x,13,-81,6.2,7,'oxide-red-primer');
      for(const y of [7,12,18,20])ring(1,x,y,-81,5.8,.85,'machine-oxblood');
      disc(1,x+2,20,-82,1.2,.65,zinc);
    }
    edge(-1,6,-89,17,18,-72,'stash-pine');
    for(const x of [1,13]){slab(x,6,-72,x+2,19,-71,'wood-walnut');disc(2,x+1,9,-71,.9,.7,iron);}
    for(let i=0;i<6;i++)ring(i%2?1:2,20+i*2.6,9,-75,2.4,.9,iron);
    edge(36,6,-88,47,8,-73,green);for(const z of [-84,-76]){disc(1,41,12,z,2.3,4,iron);disc(1,41,16,z,3.4,1,iron);}
    // Two cheeked blocks with brass sheaves, shackles and screw adjusters occupy the western bays.
    for(const x of [-30,-19]){
      for(const z of [-83,-77]){disc(2,x,31,z,4.5,1,green);disc(2,x,31,z+1,2.3,1,bronze);}
      for(const z of [-81,-79])disc(2,x,31,z,3.7,1,bronze);
      ring(2,x,37,-80,2,1,zinc);
    }
    for(const x of [-12,-7,33]){
      ring(2,x,29,-81,2.4,.85,iron);bar([x-2,27,-81],[x+2,27,-81],.8,zinc);
      bar([x-1,25,-72],[x+2,26,-75],.65,zinc);
    }
    for(const r of [2.5,4.7])ring(1,33,7,-81,r,.9,zinc);
    slab(38,24,-88,47,25,-75,'wood-walnut');
    for(const z of [-88,-77])slab(38,25,z,47,30,z+2,'wood-walnut');
    for(const x of [38,45])slab(x,25,-87,x+2,30,-76,'wood-walnut');
    disc(1,42,27,-82,1.5,1,zinc);
    // Top: strapped tarps, two cork fenders with eyes, and the canvas flag bag.
    for(const [y,z] of [[58,-85],[58,-75],[65,-80]]){disc(0,-23,y,z,4.1,10,'paint-navy');for(const x of [-29,-18])ring(0,x,y,z,4,.8,'enamel-cream');}
    for(const x of [0,12]){taper([x,54,-82],[x,58,-82],2,4,'table-oak');disc(1,x,61,-82,4,3,'table-oak');taper([x,64,-82],[x,68,-82],4,1.5,'table-oak');ring(2,x,69,-82,1.5,.75,rope);}
    pad(24,53,-87,45,62,-73,'machine-olive');for(const x of [29,39])slab(x,62,-86,x+2,63,-74,'wood-walnut');
    slab(32,62,-82,36,63,-74,'enamel-cream');slab(32,63,-80,36,64,-76,'paint-red');

  });

  p.auditMark?.('facility','vise-bench');
  // East workbench turned across the shelving, with a continuous return for wall tools.
  for(const x of [41,55])for(const z of [-58,-23])slab(x,0,z,x+3,28,z+3,steel);
  for(const x of [41,47,53])slab(x,25,-58,x+6,29,-20,'stash-pine');
  edge(43,29,-54,53,33,-44,steel);disc(0,45,34,-49,3.5,3,'cargo-blue');
  for(const z of [-53,-48])edge(40,32,z,49,38,z+3,steel);
  bar([40,36,-51],[54,40,-45],1,zinc);bar([39,32,-48],[39,38,-48],.8,'marine-steel');
  taper([46,29,-42],[50,30,-36],1.3,.6,zinc);bar([48,30,-35],[52,30,-29],.9,'wood-walnut');
  disc(0,48,31,-35,2,3,'table-oak');bar([43,30,-31],[49,30,-27],.7,bronze);
  for(const x of [43,46])bar([x,30,-31],[x,30,-28],.65,bronze);
  disc(1,52,32,-24,2.5,3,'oxide-red-primer');taper([51,34,-24],[45,38,-22],1.2,.6,zinc);
  slab(45,2,-48,55,3,-31,steel);for(const x of [45,53])slab(x,3,-48,x+2,10,-31,steel);
  for(const z of [-48,-33])slab(45,3,z,55,10,z+2,steel);bar([50,10,-47],[50,13,-32],1,iron);
  p.auditMark?.('facility','tool-board');
  edge(58,42,-61,60,72,-18,iron);slab(57,44,-59,58,70,-20,'worn-steel');
  p.relief(pt(56,44,-59),pt(57,70,-20),[2,1],(u,v)=>Math.round(u/U)%4!==0||Math.round(v/U)%4!==0,steel);
  for(const [i,z] of [-55,-46,-37,-27].entries()){
    bar([54,46,z],[54,60,z+1],1.15,i===0?'oxide-red-primer':'wood-walnut');
    if(i===0){edge(52,59,z-2,55,65,z+3,'worn-steel');slab(52,62,z-4,55,64,z,iron);}
    if(i===1){bar([54,60,z-3],[54,62,z+4],1.4,zinc);bar([54,62,z+4],[54,59,z+5],.9,zinc);}
    if(i===2){bar([54,46,z+5],[54,59,z],1.1,'oxide-red-primer');taper([54,59,z],[54,64,z+3],1.3,.65,iron);}
    if(i===3){for(let j=0;j<9;j++)slab(53,52+j,z-2,55,53+j,z+2+Math.floor(j/2),zinc);edge(53,61,z-2,56,65,z+4,'wood-walnut');}
  }
  for(const z of [-56,-24]){
    bar([57,69,z],[47,70,z],.8,rope);ring(2,47,67,z,1.5,.7,rope);
    p.lathe(pt(47,55,z),11*U,5*U,h=>Math.sqrt(Math.max(0,1-((h/U-5.5)/5.5)**2))*5*U,'retro-coral');
    for(const [y,Y,r] of [[55,58,4.2],[58,63,5],[63,66,4.2]])roundSolid(1,[47,y,z],r,y,Y);
    disc(1,47,66,z,1.5,1,'oxide-red-primer');
  }
}

function sickbay(p: RoomParts, height:number) {
  const roof=height/U;
  const white='med-white', mint='med-mint', glass='med-glass', navy='med-navy';
  const green='med-green', coral='med-coral', amber='med-amber', blue='med-cobalt';
  // Shop dimensions below are 1/32 m cells. +Z faces the pharmacy and X joins the doors.
  let stationX=0, stationZ=0;
  const at=(x:number,y:number,z:number):V3=>[(x+stationX)*U,y*U,(z+stationZ)*U];
  const slab=(x:number,y:number,z:number,X:number,Y:number,Z:number,paint:string)=>
    p.block(at(x,y,z),at(X,Y,Z),paint);
  const chamfer=(x:number,y:number,z:number,X:number,Y:number,Z:number,paint:string)=>
    p.cbox(at(x,y,z),at(X,Y,Z),U,paint,true);
  const tube=(a:V3,b:V3,r:number,paint:string)=>p.bar(at(...a),at(...b),r*U,paint,true);
  const disc=(axis:0|1|2,x:number,y:number,z:number,r:number,half:number,paint:string)=>
    p.drum(axis,at(x,y,z),r*U,half*U,paint,true);
  const pane=(x:number,y:number,z:number,X:number,Y:number,Z:number,paint:string)=>
    p.rbox(at(x,y,z),at(X,Y,Z),U,paint,true);
  const bottle=(x:number,y:number,z:number,r:number,h:number,paint:string)=>{
    p.lathe(at(x,y,z),h*U,r*U,v=>v<h*.65*U?r*U:Math.max(U,r*U-(v-h*.65*U)),paint,true);
    disc(1,x,y+h,z,Math.max(1,r-.6),1,white);
  };
  // Tiled observation sill. The two surviving glass sections have independent jagged edges.
  stationX=48;
  slab(-76,0,-92,-70,3,-33,steel);
  slab(-76,3,-92,-70,29,-33,'deck-tread');
  for(let row=0;row<3;row++) for(let z=-92;z<-33;z+=15)
    slab(-76,3+9*row,z,-70,11+9*row,Math.min(z+14,-33),mint);
  slab(-76,29,-92,-70,32,-33,rim);
  for(const z of [-92,-63,-35])slab(-75,32,z,-72,65,z+2,steel);
  slab(-75,63,-92,-72,65,-33,rim);
  for(let z=-90;z<-35;z+=3){
    const yTop=z<-64?62:Math.min(62,39+Math.floor(Math.abs(z+51)*.98)+(z%2===0?3:0));
    slab(-74,32,z,-73,yTop,Math.min(z+3,-35),glass);
  }
  stationX=0;
  // The eastern return separates monitored care from the ward. The two front jambs frame
  // a 2.625 m opening. Both bedside lanes continue through it to the foot of the table.
  for(const [left,right] of [[-124,-116],[-32,-22]]){
    slab(left,0,-39,right,3,-33,steel);
    slab(left,3,-39,right,30,-33,mint);
    slab(left,30,-39,right,32,-33,rim);
    for(const x of [left,right-2])slab(x,32,-38,x+2,65,-35,steel);
    slab(left,63,-38,right,65,-35,rim);
    for(let x=left+2;x<right-2;x+=3){
      const top=Math.min(63,47+Math.abs(right-x-7)*2);
      slab(x,32,-37,Math.min(x+3,right-2),top,-36,glass);
    }
  }
  // Emergency kit and consumables face the bed, on the west bulkhead inside the partition.
  stationZ=34;
  chamfer(-123,37,-87,-117,54,-68,white);
  slab(-117,38,-86,-116,53,-69,mint);
  slab(-116,41,-80,-115,50,-76,green);
  slab(-116,44,-83,-115,47,-73,green);
  for(const z of [-84,-71])slab(-116,39,z,-115,42,z+1,coral);
  chamfer(-123,29,-85,-112,31,-70,rim);
  for(const [z,paint] of [[-82,blue],[-75,'med-bottle-amber']] as const)bottle(-117,31,z,2,4,paint);
  stationZ=0;
  // Raised head segments face the north bulkhead. The uninterrupted south foot faces the aisle.
  chamfer(-83,0,-79,-66,4,-40,steel);
  p.barnacles(...at(-82,1,-72));
  for(const x of [-80,-69])for(const z of [-75,-44])disc(1,x,4,z,1.4,1,rim);
  p.lathe(at(-75,4,-60),15*U,7*U,y=>(y<3*U?7:y<9*U?5:3)*U,rim,true);
  for(const z of [-77,-44])p.spike(at(-75,13,-60),at(-75,19,z),2*U,U,rim,true);
  chamfer(-81,16,-81,-69,20,-37,mint);
  chamfer(-87,20,-90,-62,23,-29,rim);
  for(const [a,b,h] of [[-89,-81,30],[-81,-73,29],[-73,-66,28],[-65,-44,27],[-43,-30,27]])
    pane(-86,23,a,-63,h,b,navy);
  for(const x of [-86,-63]){
    for(const z of [-63,-47])tube([x,22,z],[x,31,z+2],1,rim);
    tube([x,31,-61],[x,31,-45],1,rim);
    disc(0,x,23,-63,1.6,.7,coral);
  }
  // Tripod IV stand with double hooks, a vented bag, liquid line and drip chamber.
  stationX=-65; stationZ=17;
  const ivX=-54, ivZ=-76;
  for(const [dx,dz] of [[-3,-2],[4,-2],[0,4]])tube([ivX,4,ivZ],[ivX+dx,1,ivZ+dz],1,rim);
  tube([ivX,2,ivZ],[ivX,66,ivZ],1,rim);
  for(const sign of [-1,1]){
    tube([ivX,65,ivZ],[ivX+sign*4,67,ivZ],1,rim);
    tube([ivX+sign*4,67,ivZ],[ivX+sign*4,64,ivZ],.8,rim);
  }
  pane(-52,52,-78,-47,63,-75,glass);
  pane(-52,52,-78,-47,57,-75,mint);
  tube([-49,52,-76],[-49,49,-76],.9,white);
  tube([-49,49,-76],[-48,37,-77],.65,green);
  // The west trolley carries the monitor. The east trolley has a separate tray and instruments.
  function trolley(x:number,z:number,wide:number,deep:number){
    for(const dx of [-wide+1,wide-1])for(const dz of [-deep+1,deep-1]){
      disc(0,x+dx,2,z+dz,2,1,navy);
      tube([x+dx,3,z+dz],[x+dx,26,z+dz],1,rim);
    }
    for(const y of [8,24])chamfer(x-wide,y,z-deep,x+wide,y+2,z+deep,rim);
  }
  stationX=-75; stationZ=-12;
  trolley(-42,-69,5,7);
  chamfer(-47,11,-76,-37,20,-63,mint);
  slab(-45,17,-63,-39,18,-62,rim);
  chamfer(-46,26,-72,-39,29,-67,white);
  // The stepped bezel turns the screen slightly towards the southwest working position.
  for(let i=0;i<3;i++){
    const x=-48+i*4,z=-67-i;
    slab(x,29,z-4,x+4,41,z+1,white);
    slab(x+(i===0?1:0),32,z+1,x+4-(i===2?1:0),40,z+2,navy);
    const trace=[[35,35,36,38,33],[35,35,36,36,35],[35,36,35,35,35]][i]!;
    for(let j=0;j<4;j++){
      const last=j===0?35:trace[j-1]!, next=trace[j]!;
      slab(x+j,Math.min(last,next),z+2,x+j+1,Math.max(last,next)+1,z+3,'deck-tread');
    }
    disc(2,x+2,30,z+1,1,1,i===0?coral:mint);
  }
  for(const y of [16,19])p.ring(2,at(-42,y,-62),3*U,U,navy,true);
  stationX=-83; stationZ=-4;
  trolley(50,-78,5,7);
  pane(45,10,-82,54,17,-75,amber);
  slab(45,17,-82,54,18,-75,coral);
  slab(47,17,-80,52,18,-78,navy);
  pane(45,26,-82,52,28,-76,white);
  p.carve(at(45,27,-81),at(51,28,-77));
  slab(45,27,-78,48,28,-76,rim);
  for(const z of [-74,-72]){
    p.ring(1,at(47,27,z),1.2*U,.65*U,rim,true);
    tube([48,27,z],[52,27,-73],.65,rim);
  }
  bottle(53,26,-81,1.5,5,blue);
  // Articulated light and a tilted retaining ring. The missing lens reveals the dark socket.
  stationX=-53; stationZ=-17;
  disc(1,-45,roof-2,-41,5,2,white);
  tube([-45,roof-3,-41],[-45,77,-41],2,rim);
  tube([-45,77,-41],[-30,74,-34],1.6,rim);
  tube([-30,74,-34],[-22,66,-46],1.6,rim);
  for(const [x,y,z] of [[-45,77,-41],[-30,74,-34],[-22,66,-46]])disc(2,x,y,z,3,2,mint);
  const head=at(-22,64,-46);
  const tilted=(r:number,bottom:number,top:number,paint:string)=>{
    p.model.shapes.push(custom(at(-35,56,-59),at(-9,72,-33),q=>{
      const x=(q[0]+U/2-head[0])/U,z=(q[2]+U/2-head[2])/U;
      const y=(q[1]+U/2-head[1])/U-x*.22;
      return x*x+z*z<=r*r && y>=bottom && y<top;
    },paint));
  };
  tilted(10,-1,2,white);
  tilted(9,-2,-1,rim);
  tilted(8,-3,-2,navy);
  for(const [dx,dz] of [[-5,0],[-2,-4],[3,-4],[5,1],[0,4]])
    disc(1,-22+dx,61+dx*.22,-46+dz,2.2,.8,glass);
  for(const [left,right,span] of [[-10,-6,7],[-6,0,10],[0,6,10],[6,10,7]])
    p.solids.push({min:at(-22+left,60+left*.22,-46-span),max:at(-22+right,66+right*.22,-46+span)});
  tube([-22,61,-46],[-22,57,-46],1,mint);
  stationX=0; stationZ=0;

  // Recovery berths face the aisle. Their painted headboards, white linen and folded blankets
  // distinguish them from the hydraulic operating table in the middle of the room.
  for(const [center,blanket] of [[-8,mint],[56,'frost-ice'],[105,mint]] as const){
    for(const x of [center-10,center+10])for(const z of [-84,-34]){
      disc(0,x,2,z,2,1,navy);
      tube([x,4,z],[x,16,z],1.3,rim);
    }
    for(const x of [center-10,center+10])tube([x,12,-84],[x,12,-34],1,rim);
    chamfer(center-13,14,-88,center+13,17,-30,steel);
    pane(center-12,17,-87,center+12,21,-31,white);
    pane(center-10,21,-84,center+10,24,-73,white);
    pane(center-12,21,-57,center+12,23,-32,blanket);
    slab(center-12,22,-55,center+12,24,-52,navy);
    for(const z of [-88,-31]){
      const high=z===-88?34:26;
      for(const x of [center-12,center+12])tube([x,13,z],[x,high,z],1,rim);
      tube([center-12,high,z],[center+12,high,z],1,rim);
      chamfer(center-11,20,z-1,center+11,high-1,z+1,mint);
    }
    for(const x of [center-13,center+13]){
      for(const z of [-75,-63])tube([x,16,z],[x,26,z],1,rim);
      tube([x,26,-75],[x,26,-63],1,rim);
    }
    // Each foot remains free. Lockers sit beside the pillow at the bulkhead, with drawers
    // and a water cup accessible from the bed. The first locker is on its right.
    const locker=center+(center<0?22:-22);
    chamfer(locker-6,0,-90,locker+6,3,-78,steel);
    chamfer(locker-7,3,-91,locker+7,20,-77,mint);
    for(const y of [5,12]){
      slab(locker-6,y,-77,locker+6,y+6,-76,white);
      slab(locker-2,y+3,-76,locker+2,y+4,-75,rim);
    }
    chamfer(locker-7,20,-91,locker+7,22,-76,rim);
    disc(1,locker,24,-81,2,2,white);
  }

  // Physician's desk, with a knee well, chart folio and a height-adjustable upholstered stool.
  for(const x of [-117,-72])for(const z of [65,86]){
    chamfer(x-1,1,z-1,x+2,25,z+2,rim);
    slab(x-1,0,z-1,x+2,2,z+2,navy);
  }
  chamfer(-119,24,63,-69,27,89,white);
  chamfer(-119,9,66,-102,24,87,mint);
  for(const y of [10,17]){
    slab(-118,y,65,-103,y+6,66,mint);
    slab(-114,y+3,64,-107,y+4,65,rim);
  }
  pane(-98,27,69,-84,28,82,navy);
  slab(-97,28,70,-85,29,81,white);
  slab(-94,29,79,-88,30,81,'marine-brass');
  for(const x of [-79,-76,-73])slab(x,27,81,x+2,33,86,x===-73?coral:blue);
  const stoolX=-88, stoolZ=49;
  for(const [dx,dz] of [[-6,3],[6,3],[0,-6]]){
    tube([stoolX,4,stoolZ],[stoolX+dx,1,stoolZ+dz],1,rim);
    disc(1,stoolX+dx,1,stoolZ+dz,1.5,1,navy);
  }
  p.lathe(at(stoolX,3,stoolZ),10*U,2.5*U,y=>(y<4*U?2.5:1.3)*U,rim,true);
  disc(1,stoolX,13,stoolZ,6,1,steel);
  disc(1,stoolX,15,stoolZ,6.5,1.5,navy);

  // Both people enter from the north aisle and turn onto opposite sides of this table.
  // The narrow apron leaves room for knees; each backrest faces away from the tabletop.
  chamfer(71,23,42,93,26,69,white);
  for(const x of [73,90])for(const z of [44,66])tube([x,1,z],[x,24,z],1,rim);
  slab(77,26,52,87,27,64,navy);
  slab(78,27,53,86,28,62,white);
  tube([88,27,51],[88,27,59],.65,blue);
  for(const [cx,direction,paint] of [[57,1,mint],[106,-1,navy]] as const){
    for(const dx of [-5,5])for(const dz of [-5,5]){
      tube([cx+dx,1,51+dz],[cx+dx,14,51+dz],1,rim);
      slab(cx+dx-1,0,50+dz,cx+dx+1,2,52+dz,navy);
    }
    pane(cx-7,13,44,cx+7,16,58,paint);
    const back=cx-direction*6;
    for(const z of [45,57])tube([back,14,z],[back,29,z],1,rim);
    pane(back-1,22,44,back+2,29,58,paint);
  }
  // Dressing cabinet opposite the beds: sterile packs, gauze rolls, forceps and screw-top jars.
  chamfer(70,0,76,99,4,90,steel);
  slab(70,4,88,99,56,90,mint);
  for(const x of [70,97])slab(x,4,76,x+2,56,90,white);
  for(const y of [5,20,37,54])chamfer(70,y,75,99,y+2,90,white);
  for(const x of [76,83,91])bottle(x,39,84,2,6,x===83?'med-bottle-amber':blue);
  for(const x of [77,85,91])disc(2,x,25,83,2.6,4,white);
  pane(73,7,78,85,11,87,mint);
  slab(77,11,80,80,12,85,green);
  for(const z of [80,84]){
    p.ring(1,at(88,8,z),1.5*U,.7*U,rim,true);
    tube([89,8,z],[94,8,82],.7,rim);
  }

  // Wash station: open lower cabinet, two pressed bowls, two traps and swan-neck taps.
  slab(-55,2,88,-11,26,90,mint);
  for(const x of [-55,-12])slab(x,1,73,x+2,26,90,mint);
  chamfer(-55,2,73,-10,5,90,steel);
  // The upper lip is open above both bowls. Its collision follows the rims and bowl walls.
  p.cbox(at(-56,26,72),at(-10,29,91),U,rim);
  for(const x of [-49,-37]){
    p.carve(at(x-4,26,75),at(x+5,29,85));
    slab(x-5,20,74,x+6,21,86,rim);
    for(const edge of [x-5,x+5])slab(edge,21,74,edge+1,29,86,rim);
    for(const edge of [74,85])slab(x-4,21,edge,x+5,29,edge+1,rim);
    disc(1,x,21,80,1.4,.6,navy);
    tube([x,20,80],[x,14,80],1.4,rim);
    tube([x,14,80],[x,12,84],1.4,rim);
    tube([x,12,84],[x,16,88],1.4,rim);
    tube([x,29,87],[x,39,87],1,rim);
    tube([x,39,87],[x,40,83],1,rim);
    tube([x,40,83],[x,37,81],1,rim);
  }
  for(const [x0,x1] of [[-56,-53],[-44,-41],[-32,-10]])
    p.solids.push({min:at(x0,26,72),max:at(x1,29,91)});
  for(const [z0,z1] of [[72,75],[85,91]])p.solids.push({min:at(-53,26,z0),max:at(-32,29,z1)});
  // Bench sterilizer points its dogged lid and radial locking wheel into the aisle.
  chamfer(-29,29,74,-11,32,89,mint);
  p.relief(at(-28,30,73),at(-12,32,74),[0,1],u=>Math.round(u/U)%3===0,steel);
  disc(2,-20,39,82,8,7,white);
  disc(2,-20,39,75,7,1.5,rim);
  p.ring(2,at(-20,39,73),4*U,U,coral,true);
  for(let i=0;i<5;i++){
    const a=i*Math.PI*2/5;
    tube([-20,39,73],[-20+4*Math.cos(a),39+4*Math.sin(a),73],.7,coral);
  }
  tube([-20,46,81],[-20,49,81],1,rim);
  disc(2,-20,50,81,2.5,1,white);
  tube([-20,50,80],[-19,51,80],.6,navy);
  chamfer(-54,49,85,-34,66,91,white);
  slab(-54,50,84,-35,65,85,mint);
  slab(-47,52,83,-43,63,84,green);
  slab(-50,56,83,-40,60,84,green);
  slab(-37,56,83,-35,60,84,coral);
  p.decals.push({decal:'lab-first-aid',pos:[-.63,2.05,2.875-DECAL_LIFT],yaw:0});
  tube([-28,39,89],[-28,43,83],1.3,green);
  for(const dx of [-1,1]){
    tube([-28,43,83],[-28+4*dx,46,81],1,green);
    disc(1,-28+4*dx,46,81,1.6,1,white);
  }
  // Pair of medicine cupboards. Frame and glazing occupy individual cells; bottles stay visible
  // between the narrow surviving pieces of wired glass in this opaque voxel renderer.
  for(const [index,start] of [-10,3].entries()){
    const end=start+13;
    chamfer(start,0,75,end,3,91,steel);
    chamfer(start,3,75,end,23,91,mint);
    for(const dx of [1,7]){
      slab(start+dx,5,74,start+dx+5,21,75,white);
      slab(start+dx+1,6,73,start+dx+4,20,74,mint);
      slab(start+dx+3,13,72,start+dx+4,17,73,rim);
    }
    // Cut an actual recess from the casing and keep its jambs, back and lintel collidable.
    p.cbox(at(start,23,74),at(end,66,91),U,white);
    p.carve(at(start+1,24,74),at(end-1,64,89));
    for(const lo of [start,end-1])slab(lo,23,74,lo+1,65,91,white);
    slab(start,64,74,end,66,91,white);
    slab(start+1,23,89,end-1,64,91,mint);
    for(let tier=0;tier<3;tier++){
      const y=24+tier*13;
      slab(start+1,y,76,end-1,y+1,89,rim);
      bottle(start+3,y+1,83,1.6,5+tier%2,[blue,'med-bottle-amber',white][(tier+index)%3]!);
      if(tier===1)chamfer(start+6,y+1,80,end-2,y+5,86,white);
      else bottle(start+9,y+1,85,1.8,7-tier,[white,blue][index]!);
    }
    for(let leaf=0;leaf<2;leaf++){
      const hinge=start+(leaf===0?0:13), sign=leaf===0?1:-1;
      for(let step=0;step<7;step++){
        const x=hinge+sign*step-(leaf===1?1:0);
        const z=74-(index===0&&leaf===0?Math.round(step*Math.tan(Math.PI/9)):0);
        for(const y of [25,63])slab(x,y,z-1,x+1,y+2,z,rim);
        if(step===0||step===6)slab(x,25,z-1,x+1,63,z,rim);
        else {
          slab(x,25,z-1,x+1,27+(step%3),z,glass);
          slab(x,60-step%3,z-1,x+1,63,z,glass);
        }
        if(step===5)slab(x,40,z-2,x+1,45,z-1,navy);
      }
    }
  }
  // The hull drain occupies Z=85..92. Both feet land on deck and the cantilevered
  // rear overhang leaves the grate open beneath the sill; steel returns meet each wall.
  for(const [x,z] of [[108,80],[115,73]]){
    chamfer(x-4,0,z-4,x+4,3,z+4,'wall-skirt');
    chamfer(x-3,3,z-3,x+3,8,z+3,steel);
  }
  for(let x=102;x<121;x++){
    const faceZ=191-x;
    slab(x,8,Math.min(faceZ-7,86),x+1,11,89,steel);
    slab(x,11,Math.min(faceZ-7,86),x+1,12,89,rim);
    if(faceZ<89)slab(x,12,faceZ,x+1,roof,89,mint);
  }
  slab(102,8,89,121,roof,90,steel);
  slab(121,8,69,122,roof,90,steel);
  // Keep the return faces forward of the hull's 6U bumper; close their outer ends onto bare steel.
  for(const [low,high] of [[8,39],[42,roof]]){
    slab(102,low,90,104,high,92,steel);
    slab(122,low,69,124,high,71,steel);
  }
  for(const [x,z] of [[108,80],[115,73]]){
    disc(1,x,13,z,3.5,1,steel);
    disc(1,x,15,z,2.4,1,'marine-brass');
    for(const dx of [-2,2])for(const dz of [-2,2])disc(1,x+dx,14.5,z+dz,.8,.5,rim);
    tube([x,15,z],[x,roof-2,z],1.5,'copper-pipe');
    chamfer(x-3,roof-4,z-3,x+3,roof,z+3,rim);
    for(const y of [24,53,74]){
      slab(x-1,y-1,z+1,x+1,y+1,z+5,steel);
      disc(1,x,y,z,2.3,1,rim);
    }
    tube([x,37,z],[x-2,37,z-3],1.3,'marine-brass');
    p.ring(2,at(x-2,37,z-4),2.5*U,U,coral,true);
    disc(2,x-2,44,z-3,2.5,1,rim);
    disc(2,x-2,44,z-4,2,1,white);
    tube([x-2,44,z-5],[x-1,45,z-5],.7,navy);
  }
  p.lathe(at(-18,1,62),16*U,4*U,y=>y<2*U?3*U:4*U,rim,true);
  p.ring(1,at(-18,16,62),4*U,.75*U,steel,true);
  disc(1,-18,18,62,4.5,1.5,amber);
  tube([-18,3,59],[-18,15,58],.7,rim);
  chamfer(-20,1,56,-16,3,60,navy);
}

function electrical(room: RoomParts, height:number, ship:boolean) {
  let p=ship?new RoomParts('switchboards'):room;
  const jade='switchboard-jade', blue='battery-cobalt', rubber='rubber-carbon', copper='busbar-copper';
  const zinc='galvanized-pipe', brass='marine-brass', yellow='safety-yellow', red='red';
  // North switchboards have a recessed lower plinth beside the original chest position.
  for(let i=0;i<3;i++){
    const x=-1.64+i*.70, front=i===2?-2.20:-2.47;
    p.cbox([x,0,-2.85],[x+.68,.16,front],U,steel,true);
    p.cbox([x,.16,-2.84],[x+.68,1.00,front],U,jade,true);
    p.relief([x+.09,.28,front],[x+.60,.55,front+U],[0,1],(_u,v)=>Math.floor(v/(2*U))%2===0,steel);
    p.solids.push({min:[x+.09,.28,front],max:[x+.60,.55,front+U]});
    const upperFront=-2.20;
    p.cbox([x,1,-2.84],[x+.68,2.08,upperFront],U,jade);
    p.carve([x+.07,1.08,-2.66],[x+.62,2.02,upperFront+U]);
    p.block([x,1,-2.84],[x+.68,2.08,-2.66],zinc);
    for(const edge of [x,x+.62])p.block([edge,1,-2.66],[edge+.06,2.08,upperFront],jade);
    p.block([x+.06,1,-2.66],[x+.62,1.08,upperFront],jade);
    p.block([x+.06,2.02,-2.66],[x+.62,2.08,upperFront],jade);
    p.cbox([x-.01,2.08,-2.83],[x+.69,2.16,-2.18],U,'machine-olive',true);
    // Instruments and handles follow the leaf, including the 25-degree open third leaf.
    const angle=i===2?25*Math.PI/180:0;
    const point=(s:number,y:number,d:number):V3=>[x+.035+s*Math.cos(angle)-d*Math.sin(angle),y,upperFront+s*Math.sin(angle)+d*Math.cos(angle)];
    const panel=(from:number,to:number,low:number,high:number,d:number,paint:string)=>{
      const a=point(from,low,d), b=point(to,high,d);
      p.cbox([a[0],low,Math.min(a[2],b[2])-U],[b[0],high,Math.max(a[2],b[2])+U],U/2,paint,true);
    };
    if(i===2){
      for(let n=0;n<3;n++){
        const bx=x+.16+n*.17;
        p.block([bx,1.18,-2.64],[bx+.07,1.97,-2.57],['paint-red',yellow,blue][n]);
        for(const h of [1.28,1.66])p.cbox([bx-.03,h,-2.58],[bx+.10,h+.09,-2.50],U,copper,true);
        p.bar([bx+.035,1.40,-2.56],[bx+.035,1.61,-2.43],U,copper,true);
      }
    }
    for(let strip=0;strip<5;strip++)panel(strip*.125,(strip+1)*.125,1.03,2.04,0,jade);
    const dial=point(.31,1.805,.065), radius=7*U, cs=Math.cos(angle), sn=Math.sin(angle);
    const dialDepth=radius*sn+.065*cs;
    const dialMin:V3=[dial[0]-radius,dial[1]-radius,dial[2]-dialDepth];
    const dialMax:V3=[dial[0]+radius,dial[1]+radius,dial[2]+dialDepth];
    p.model.shapes.push({kind:'pattern',min:vector(dialMin,n=>snap(n)-U),max:vector(dialMax,snap),materialAt(q){
      const dx=q[0]+U/2-dial[0], dy=q[1]+U/2-dial[1], dz=q[2]+U/2-dial[2];
      const across=dx*cs+dz*sn, depth=-dx*sn+dz*cs, r=Math.hypot(across,dy);
      if(r>radius||Math.abs(depth)>.065)return;
      if(r>radius-U||depth<.02)return zinc;
      const tickAngle=Math.atan2(across,dy);
      if(r>radius-2.5*U&&Math.abs(tickAngle)<1.8&&Math.abs(Math.sin(tickAngle*6))<.42)return 'paint-white';
      const needle=(-.54+i*.64), radial=across*Math.sin(needle)+dy*Math.cos(needle);
      if(r<1.0*U)return brass;
      if(radial>0&&radial<.15&&Math.abs(across*Math.cos(needle)-dy*Math.sin(needle))<.020)return 'paint-white';
      return 'glass';
    }});
    for(const shift of [-.15,0,.15]){
      const center=point(.31+shift,1.805,.065);
      const halfWidth=.075*cs+.065*sn, halfDepth=.075*sn+.065*cs;
      p.solids.push({min:[center[0]-halfWidth,dialMin[1],center[2]-halfDepth],max:[center[0]+halfWidth,dialMax[1],center[2]+halfDepth]});
    }
    for(const s of [.19,.30,.41]){
      p.block(point(s-.025,1.36,.03),point(s+.035,1.42,.10),rubber);
      p.bar(point(s,1.40,.09),point(s,1.53,.15),.024,copper,true);
    }
    p.bar(point(.16,1.54,.15),point(.44,1.54,.15),.043,red,true);
    for(const [s,paint] of [[.16,red],[.31,jade]] as const)p.drum(2,point(s,1.22,.055),.047,.035,paint,true);
    panel(.41,.59,1.17,1.25,.055,'paint-white');
  }
  // The grounded rubber mat starts beyond the north-west chest footprint.
  p.rbox([-.43,0,-2.14],[.42,U,-1.47],U,rubber,true);
  p.relief([-.40,U,-2.10],[.39,2*U,-1.50],[0,2],(u)=>Math.floor(u/(2*U))%3===0,rubber);
  p.solids.push({min:[-.40,U,-2.10],max:[.39,2*U,-1.50]});
  // Fire barrier with a stepped bevel to its free end, inset louvers and painted warning bands.
  p.cbox([.51,0,-2.88],[.67,2.19,-1.55],U,steel,true);
  p.cbox([.50,.15,-2.75],[.69,2.09,-1.63],U,'wall-mid',true);
  p.block([.48,1.09,-2.39],[.51,1.72,-1.80],rubber);
  for(let row=0;row<6;row++)p.cbox([.44,1.12+row*.10,-2.34],[.50,1.18+row*.10,-1.85],U/2,zinc,true);
  p.block([.50,.28,-1.55],[.68,1.86,-1.51],yellow);
  p.relief([.50,.28,-1.51],[.68,1.86,-1.48],[0,1],(u,v)=>Math.floor((u+v)/(.125))%2===0,rubber);
  p.solids.push({min:[.5,.28,-1.51],max:[.68,1.86,-1.48]});
  // Transformer skid, vertical cooling fins, three ribbed porcelain bushings and overhead bus bars.
  p.cbox([.79,0,-2.72],[1.71,.17,-1.78],U,steel,true);
  p.cbox([.89,.17,-2.63],[1.62,1.02,-1.84],2*U,'machine-olive',true);
  for(let i=0;i<8;i++){
    const x=.91+i*.095;
    p.cbox([x,.26,-1.87],[x+.05,.94,-1.72],U/2,steel,true);
  }
  for(let i=0;i<6;i++){
    const z=-2.55+i*.11;
    p.block([.79,.25,z],[.91,.91,z+.055],steel);
  }
  p.cbox([.86,1.01,-2.68],[1.65,1.12,-1.79],U,jade,true);
  for(let i=0;i<3;i++){
    const x=.98+i*.25, z=-2.51+i*.13, y=2.30+i*.11;
    p.lathe([x,1.12,z],.38,.106,h=>h<.04||Math.floor(h/.058)%2===0?.103:.056,'porcelain',true);
    p.drum(1,[x,1.52,z],.062,.04,brass,true);
    p.block([x-U,1.55,z-U],[x+U,y,z+U],copper);
    p.block([-.02,y-U,z-U],[x+U,y+U,z+U],copper);
    p.block([-.02,2.14,z-U],[.05,y,z+U],copper);
  }
  p.block([1.54,.12,-2.60],[1.75,.18,-2.53],brass);
  p.block([1.70,.14,-2.60],[1.77,.50,-2.53],brass);
  p.cbox([1.32,height-.1875,-2.62],[1.67,height,-2.29],U,zinc,true);
  p.bar([1.50,1.11,-2.51],[1.50,height-.16,-2.51],.052,rubber,true);
  p.block([1.29,.61,-1.72],[1.58,.91,-1.68],yellow);
  p.relief([1.29,.61,-1.68],[1.58,.91,-1.65],[0,1],(u,v)=>Math.abs(u-v*.55+(v>0?.035:-.035))<.031,rubber);
  p.solids.push({min:[1.29,.61,-1.68],max:[1.58,.91,-1.65]});

  if(ship){
    // Rotate the intact panel bank onto the east wall, opening the north doorway.
    const bank=p;
    p=room;
    const cell=([x,y,z]:V3):V3=>[-z-1-U,y,x-.75];
    const local=([x,y,z]:V3):V3=>[z+.75,y,-x-1-U];
    for(const shape of bank.model.shapes){
      if(shape.kind==='cylinder'){
        p.model.shapes.push({...shape,axis:shape.axis===1?1:shape.axis===0?2:0,center:cell(shape.center)});
      }else if(shape.kind==='ellipsoid'){
        p.model.shapes.push({...shape,center:cell(shape.center),radius:[shape.radius[2],shape.radius[1],shape.radius[0]]});
      }else{
        const lo=cell(shape.min),hi=cell(shape.max),min:V3=[hi[0],lo[1],lo[2]],max:V3=[lo[0],hi[1],hi[2]];
        if(shape.kind==='pattern')p.model.shapes.push({...shape,min,max,materialAt:q=>shape.materialAt(local(q))});
        else if(shape.kind==='custom')p.model.shapes.push({...shape,min,max,inside:q=>shape.inside(local(q))});
        else p.model.shapes.push({...shape,min,max});
      }
    }
    for(const {min,max} of bank.solids)p.solids.push({
      min:[-max[2]-1,min[1],min[0]-.75],max:[-min[2]-1,max[1],max[0]-.75]});
  }
  // Re-entrant edge leaves a full-height landing pocket in the deck for the south-east loot slot.
  for(const [a,b,edge] of [[-1.83,.31,1.39],[.31,1.68,2.44],[1.68,1.84,1.39]]){
    p.block([a,0,edge],[b,.125,2.86],'wall-mid');
    p.cbox([a,.125,edge],[b,.188,edge+.09],U,yellow,true);
  }
  for(const x of [.22,1.68])p.block([x,.125,1.48],[x+.09,.188,2.44],yellow);
  // All four rack feet stand behind the curb. The lower shelf and its feet stay aft of the loot bay.
  for(const x of [-.44,1.61])for(const z of [2.56,2.76]){
    p.block([x,.125,z],[x+.08,1.74,z+.04],zinc);
    p.block([x,.125,z+.04],[x+.04,1.74,z+.08],zinc);
  }
  for(const y of [.28,1.03]){
    const front=y>1?2.16:2.55;
    p.cbox([-.47,y,front],[1.70,y+.09,2.86],U,zinc,true);
    if(y>1)for(const x of [-.41,1.65])p.bar([x,.85,2.57],[x,y,front+.04],.035,zinc,true);
    p.bar([-.39,y+.10,2.84],[1.63,y+.67,2.84],.023,zinc,true);
    for(let i=0;i<4;i++){
      const x=-.29+i*.47, z=front+.03, terminal=z+.10;
      p.rbox([x,y+.09,z],[x+.40,y+.48,2.78],U,i%2===0?blue:'cargo-blue',true);
      p.cbox([x-.01,y+.47,z-.01],[x+.41,y+.54,2.79],U,rubber,true);
      p.block([x+.10,y+.26,z-U],[x+.32,y+.35,z],'paint-white');
      for(const dx of [.09,.32]){
        p.drum(1,[x+dx,y+.56,terminal],.051,.055,brass,true);
        p.drum(1,[x+dx,y+.59,terminal],.039,.032,dx<.2?red:'paint-navy',true);
      }
      if(i<3){
        p.bar([x+.32,y+.59,terminal],[x+.40,y+.64,terminal-.05],.029,'paint-navy',true);
        p.bar([x+.40,y+.64,terminal-.05],[x+.50,y+.64,terminal-.05],.029,red,true);
        p.bar([x+.50,y+.64,terminal-.05],[x+.56,y+.59,terminal],.029,red,true);
      }
    }
  }
  // Bench with an open underframe, portable charger and analog multimeter on a rubber top.
  for(const x of [-1.71,-.73])for(const z of [2.19,2.66])
    p.cbox([x,.125,z],[x+.08,.91,z+.08],U/2,zinc,true);
  p.block([-1.75,.31,2.15],[-.61,.38,2.78],jade);
  p.cbox([-1.68,.38,2.23],[-1.02,.71,2.70],U,blue,true);
  p.relief([-1.63,.44,2.20],[-1.28,.64,2.23],[0,1],u=>Math.floor(u/(2*U))%2===0,zinc);
  p.solids.push({min:[-1.63,.44,2.20],max:[-1.28,.64,2.23]});
  p.bar([-1.52,.75,2.45],[-1.21,.75,2.45],.036,rubber,true);
  p.cbox([-1.75,.90,2.15],[-.61,.99,2.77],U,jade,true);
  p.block([-1.71,.99,2.18],[-.65,1.03,2.72],rubber);
  p.rbox([-1.61,1.03,2.27],[-1.33,1.28,2.50],U,yellow,true);
  p.block([-1.58,1.15,2.24],[-1.36,1.25,2.28],'glass');
  p.bar([-1.47,1.16,2.23],[-1.52,1.22,2.23],.02,'paint-white',true);
  p.drum(2,[-1.47,1.09,2.25],.04,.04,rubber,true);
  p.cbox([-1.24,1.03,2.47],[-1.00,1.10,2.69],U,zinc,true);
  for(let n=0;n<3;n++)p.ring(0,[-1.21+n*.065,1.19,2.56],.068,.024,rim,true);
  for(const sign of [-1,1]){
    p.bar([-.98,1.06,2.30+sign*.06],[-.84,1.06,2.30],.025,red,true);
    p.spike([-.84,1.07,2.30],[-.74,1.07,2.30+sign*.042],.032,.018,zinc,true);
  }
  // Wooden reel flanges retain a separate copper winding and a visible axial bore.
  const reel:V3=[-1.37,.55,1.73];
  for(const x of [-1.62,-1.12]){
    p.drum(0,[x,reel[1],reel[2]],.36,.045,'table-oak',true);
    p.ring(0,[x-.025,reel[1],reel[2]],.25,.022,'wood-walnut');
    p.drum(0,[x,reel[1],reel[2]],.095,.055,zinc);
    p.drum(0,[x,reel[1],reel[2]],.044,.065,rubber);
  }
  p.drum(0,reel,.235,.23,copper,true);
  for(let i=0;i<7;i++)p.ring(0,[-1.55+i*.064,.55,1.73],.238,.027,copper);
  p.bar([-1.51,.28,1.59],[-1.71,.19,1.55],.036,copper,true);
  // Park the spare cell flat, with its short axis turned towards the aisle.
  const spareX=-.55, spareZ=1.72, spareAngle=-16*Math.PI/180;
  const spareCos=Math.cos(spareAngle), spareSin=Math.sin(spareAngle);
  p.model.shapes.push({kind:'pattern',min:[-.84,.125,1.47],max:[-.25,.55,2.00],materialAt(q){
    const dx=q[0]+U/2-spareX, dz=q[2]+U/2-spareZ, y=q[1]+U/2;
    const sx=dx*spareCos+dz*spareSin, sz=-dx*spareSin+dz*spareCos;
    if(Math.abs(sx)>.203||Math.abs(sz)>.14||y>=.53)return;
    if(y>.46||y<.17)return rubber;
    if(sz<-.11&&Math.abs(sx)<.08&&y>.26&&y<.35)return 'paint-white';
    return blue;
  }});
  p.solids.push({min:[-.786,.125,1.53],max:[-.315,.53,1.91]});
  for(const s of [-.12,.12])p.drum(1,[spareX+s*spareCos,.55,spareZ+s*spareSin],.042,.04,brass,true);
  // CO₂ bottle bracket, taper, trigger and separate discharge horn.
  p.translated([0,.50,0],bottle=>{
    bottle.cbox([-1.76,1.04,2.71],[-1.45,1.59,2.84],U,zinc,true);
    bottle.lathe([-1.62,1.04,2.63],.64,.13,h=>h<.07?.10:h<.49?.13:Math.max(.045,.13-(h-.49)*.62),red,true);
    bottle.ring(1,[-1.62,1.29,2.63],.13,.020,zinc,true);
    bottle.bar([-1.62,1.71,2.63],[-1.48,1.73,2.60],.030,brass,true);
    bottle.bar([-1.61,1.66,2.61],[-1.43,1.53,2.56],.027,rubber,true);
    bottle.spike([-1.43,1.53,2.56],[-1.38,1.32,2.52],.032,.076,rubber,true);
  });
}

function stashWineRack(p: RoomParts) {
  const wood='stash-teak', front=-1.27, back=-1.79;
  p.cbox([-1.68,0,back], [.02,.16,front],U,'wood-dark',true);
  p.block([-1.67,.14,back],[-1.59,1.89,front],wood);
  p.block([-.78,.14,back],[-.70,1.89,front],wood);
  // The starboard half has racked sideways. Both posts and the broken shelf follow that lean.
  for (let band=0; band<5; band++) {
    const shift=band*U;
    p.block([-.06+shift,.14+band*.34,back],[.02+shift,.48+band*.34,front],wood);
  }
  p.block([-1.64,.16,back],[.03,1.84,back+2*U],'wood-dark');
  for (const y of [.23,.62,1.01,1.40,1.81]) {
    p.cbox([-1.65,y,back],[y===1.01?-.42:.02+(y-.2)*.07,y+.07,front],U,wood,true);
    if(y===1.01) p.bar([-.39,y+.02,front-.05],[.08,y-.09,front-.05],U,wood,true);
  }
  for (const x of [-1.36,-1.09,-.44,-.18]) {
    for(let tier=0;tier<4;tier++){
      const y=.3+.39*tier;
      if(x<-.6 || tier<2)p.block([x,y,back+U],[x+U,y+.31,front-U],wood);
      if(x>-.6 && tier===2)continue;
      const cx=x+.12, glass=(tier+Math.round(-x*8))%3?'stash-bottle-green':'stash-bottle-claret';
      p.drum(2,[cx,y+.095,-1.58],.079,.14,glass,true);
      p.spike([cx,y+.095,-1.46],[cx,y+.105,-1.38],.078,.037,glass,true);
      p.drum(2,[cx,y+.105,-1.35],.037,.055,glass,true);
      p.drum(2,[cx,y+.105,-1.30],.039,U/2,'stash-pine',true);
      p.drum(2,[cx,y+.095,-1.49],.081,U,'enamel-cream');
    }
  }
  p.block([-.67,.12,front-U],[.04,.24,front+U],'stash-teak');
  for (const [cx,y] of [[-.50,.23],[-.26,.24],[-.35,.33]]) {
    p.drum(0,[cx,y,-1.38],.055,.12,'stash-bottle-green',true);
    p.drum(0,[cx+.14,y,-1.38],U,.05,'stash-bottle-green',true);
  }
  p.barnacles(-1.54,.02,-1.32);
  p.solids.push({min:[-1.64,0,-1.43],max:[-1.41,.16,-1.20]});
}

function stashNiche(p: RoomParts) {
  const front=1.34, back=1.84, z0=-1.75, z1=-.27, sill=1.04, top=2.35;
  // The deep cupboard starts above a recessed steel plinth so the floor chest can sit below the sill.
  p.block([1.71,0,z0],[back,sill,z1],'stash-teak');
  p.cbox([front,sill,z0],[back,top,z1],U,'stash-teak');
  p.carve([front-U,sill+.11,z0+.14],[back-.04,top-.15,z1-.14]);
  p.block([back-.07,sill+.11,z0+.14],[back-.03,top-.15,z1-.14],'wall-mid');
  p.block([front,sill,z0],[back,sill+.11,z1],'stash-teak');
  p.block([front,top-.15,z0],[back,top,z1],'stash-teak');
  for(const z of [z0,z1-.14])p.block([front,sill+.11,z],[back,top-.15,z+.14],'stash-teak');
  p.block([front+U,1.62,z0+.14],[back-.05,1.69,z1-.14],'wood-walnut');
  // A loose louvered shutter hangs from its upper north hinge, slumped toward the center.
  for (let i=0;i<7;i++) {
    const y=1.24+i*.13, x=1.23+i*.018, z=-1.65+i*.013;
    p.cbox([x,y,z],[x+.075,y+.08,z+.43],U,'stash-teak',true);
    for(const dz of [0,.37])p.block([x,y,z+dz],[x+.08,y+.14,z+dz+.06],'wood-walnut');
  }
  p.block([1.26,2.14,-1.68],[1.42,2.22,-1.43],'marine-brass');
  // The sextant arc joins its index arm and sighting tube; separate telescoping brass tubes sit beside it.
  const pivot:V3=[1.46,1.99,-.86];
  for(const dir of [-1,1])p.bar(pivot,[1.46,1.76,-.86+dir*.17],U,'marine-brass',true);
  p.bar([1.46,1.76,-1.03],[1.46,1.72,-.86],U,'marine-brass',true);
  p.bar([1.46,1.72,-.86],[1.46,1.76,-.69],U,'marine-brass',true);
  p.bar(pivot,[1.46,1.72,-.89],U,'marine-brass',true);
  p.drum(2,[1.45,1.90,-.78],.04,.10,'marine-brass',true);
  for(const [z,r,length] of [[-.66,.075,.11],[-.54,.055,.06],[-.46,.035,.04]])
    p.drum(2,[1.61,1.77,z],r,length,'marine-brass',true);
  p.cbox([1.40,1.15,-1.17],[1.74,1.22,-.49],U,'table-oak',true);
  for (const [x,y,z] of [[1.43,1.22,-1.11],[1.43,1.22,-.86],[1.49,1.32,-1.00]])
    p.cbox([x,y,z],[x+.21,y+.095,z+.23],U,'gold-deep',true);
}

function stashCrate(p:RoomParts,x:number,y:number,z:number,w:number,h:number,d:number,opened:boolean) {
  p.cbox([x,y,z],[x+w,y+h,z+d],U,'wood-walnut',!opened);
  if(opened){
    p.carve([x+.08,y+.09,z+.08],[x+w-.08,y+h+U,z+d-.08]);
    p.block([x,y,z],[x+w,y+.09,z+d],'wood-walnut');
    for(const px of [x,x+w-.08])p.block([px,y,z],[px+.08,y+h,z+d],'stash-pine');
    for(const pz of [z,z+d-.08])p.block([x,y,pz],[x+w,y+h,pz+.08],'stash-pine');
    p.rbox([x+.08,y+.09,z+.08],[x+w-.08,y+.18,z+d-.08],U,'velvet',true);
    for(const px of [x+.08,x+w-.13]) p.block([px,y+.13,z+.09],[px+.05,y+h-U,z+d-.09],'velvet');
    for(const pz of [z+.08,z+d-.13]) p.block([x+.09,y+.13,pz],[x+w-.09,y+h-U,pz+.05],'velvet');
    p.lathe([x+.24,y+.18,z+.25],.31,.13,t=>t<.07?.085:t<.14?.055:.06+(t-.14)*.38,'marine-brass',true);
    p.ring(0,[x+w-.20,y+.26,z+.31],.16,U,'silver',true);
    for(let i=0;i<5;i++) {
      const dz=.08*i, dy=.07*i;
      p.block([x+.04,y+h+dy,z+d-.42+dz],[x+w-.04,y+h+.07+dy,z+d-.33+dz],'stash-pine');
    }
    for(const px of [x+.15,x+w-.18])p.bar([px,y+h+.06,z+d-.41],[px,y+h+.34,z+d-.03],U,'wall-skirt',true);
  } else {
    for(let i=0;i<5;i++)p.block([x+i*w/5+U/2,y+h-U,z+U],[x+(i+1)*w/5-U/2,y+h+U,z+d-U],'stash-pine');
  }
  for(let row=0;row<3;row++) {
    const py=y+row*h/3+U;
    p.block([x+U,py,z-U],[x+w-U,py+h/3-U,z+U],row===1?'table-oak':'stash-pine');
    p.block([x-U,py,z+U],[x+U,py+h/3-U,z+d-U],'stash-pine');
  }
  for(const px of [x+U,x+w-3*U]){
    p.block([px,y+U,z-U],[px+2*U,y+h,z+U],'wall-skirt');
    for(const py of [y+.09,y+h-.08])p.drum(2,[px+U,py,z-U],U,.018,'marine-steel',true);
  }
  // White "this side up" shipping stencil painted into the facing slats.
  p.relief([x+w*.35,y+h*.30,z-U],[x+w*.35+.26,y+h*.30+.19,z],[0,1],
    (u,v)=>v===0 || ((u===2||u===6)&&v<5) || (v===4&&(u===1||u===3||u===5||u===7)),'paint-white');
}

function stashSafe(p:RoomParts) {
  const z=-.25;
  p.cbox([1.17,0,z],[1.83,.14,z+.72],U,'wall-skirt',true);
  p.rbox([1.20,.14,z],[1.81,.97,z+.72],.065,'stash-emerald');
  p.carve([1.17,.25,z+.09],[1.57,.85,z+.63]);
  p.block([1.56,.24,z+.09],[1.62,.86,z+.63],'wall-skirt');
  for(const dz of [0,.63])p.block([1.20,.17,z+dz],[1.80,.94,z+dz+.09],'stash-emerald');
  for(const y of [.14,.85])p.cbox([1.20,y,z],[1.81,y+.12,z+.72],U,'stash-emerald',true);
  p.block([1.60,.23,z],[1.80,.85,z+.72],'stash-emerald');
  // Discrete slices fit the fifteen-degree door and preserve the dark gap at its free edge.
  for(let i=0;i<6;i++){
    const x=1.15-i*U, pz=z+.06+i*.10;
    p.block([x,.23,pz],[x+.10,.87,pz+.11],'stash-emerald');
    p.block([x-U,.29,pz],[x,.32,pz+.10],'wall-skirt');
  }
  for(const y of [.31,.72])p.drum(1,[1.16,y,z+.05],.057,.092,'marine-steel',true);
  p.drum(0,[1.05,.69,z+.32],.12,.07,'marine-brass',true);
  p.drum(0,[.98,.69,z+.32],.085,U,'wall-skirt',true);
  for(let i=0;i<8;i++){
    const a=i*Math.PI/4;
    p.block([.94,.68+Math.sin(a)*.083,z+.31+Math.cos(a)*.083],[.98,.71+Math.sin(a)*.083,z+.34+Math.cos(a)*.083],'marine-brass');
  }
  const hub:V3=[.97,.48,z+.48];
  p.drum(0,hub,.06,.06,'marine-brass',true);
  for(let i=0;i<3;i++){
    const a=i*2*Math.PI/3;
    p.bar(hub,[.94,hub[1]+Math.cos(a)*.12,hub[2]+Math.sin(a)*.12],.033,'marine-brass',true);
  }
  p.drum(2,[1.46,1.06,z+.48],.09,.17,'wood-walnut',true);
  for(const dz of [.33,.62])p.drum(2,[1.46,1.06,z+dz],.094,U,'marine-brass',true);
  p.drum(1,[1.46,1.16,z+.49],.052,U,'paint-red',true);
  p.lathe([1.53,.97,z+.17],.32,.12,t=>t<.06?.12:t<.23?.04:.057,'marine-brass',true);
  p.lathe([1.53,1.29,z+.17],.15,.15,t=>.15-t*.64,'copper-pipe',true);
}

function stash(p: RoomParts) {
  // The lining rests on the 7U rib faces. End-wall boards run through the corners;
  // the side boards butt against them. Gaps between broken planks expose the steel.
  const panelBack=2-7*U, panelFace=panelBack-U;
  for(const side of [-1,1]){
    for(let i=0;i<15;i++){
      if((i+side)%7===3)continue;
      const x=-1.84+i*.245, start=Math.max(x,-panelFace), end=Math.min(x+.225,panelFace);
      const z=side<0?-panelBack:panelFace;
      const behindWine=side<0 && end>-1.69 && start<.17;
      const behindCases=side>0 && end>-1.69 && start<.32;
      const base=behindWine?1.94:behindCases?.66:.23, top=1.63+((i*3+side+5)%5)*.13;
      if(snap(top)>snap(base))p.block([start,base,z],[end,top,z+U],'stash-teak');
    }
  }
  for(const side of [-1,1])for(let i=0;i<14;i++){
    const z=-1.81+i*.26;
    if((side<0 && z<1.0 && z+.24>-.99) || (side>0 && z<-.27))continue;
    const x=side<0?-panelBack:panelFace, base=side>0 && z<.48 && z+.24>-.25?1:.25;
    p.block([x,base,Math.max(z,-panelBack)],[x+U,1.87+(i%3)*.12,Math.min(z+.24,panelBack)],'stash-teak');
  }
  for(const side of [-1,1]){
    const z=side*1.04;
    p.cbox([-1.84,1.59,z-.08],[-1.71,1.76,z+.08],U,'wall-skirt',true);
    p.bar([-1.75,1.67,z],[-1.63,1.64,z+side*.08],.042,'marine-steel',true);
    p.bar([-1.63,1.64,z+side*.08],[-1.60,1.56,z+side*.10],.038,'galvanized-pipe',true);
    for(let i=0;i<(side<0?5:3);i++)
      p.ring(i%2?2:0,[-1.68,1.53-i*.12,z+side*.08],.075,.027,'galvanized-pipe',true);
  }
  p.ring(0,[-1.77,.18,1.16],.084,U,'marine-steel',true);
  p.cbox([-1.82,.04,1.07],[-1.69,.17,1.26],U,'marine-brass',true);
  stashWineRack(p);
  stashNiche(p);
  stashCrate(p,-1.67,0,1.11,1.12,.51,.70,false);
  stashCrate(p,-.53,0,.99,.84,.62,.82,false);
  stashCrate(p,-.50,.65,1.02,.75,.43,.71,true);
  stashSafe(p);
}

function wainscot(p: RoomParts, side: Side, face: number, a0: number, a1: number, y0: number, y1: number,
  panelPaint: string, trimPaint: string, ribs: readonly number[], doors: readonly number[] = []) {
  const end = side === 'bow' || side === 'stern', sign = face > 0 ? -1 : 1;
  const at = (a: number, y: number, d: number): V3 => end ? [face + sign * d, y, a] : [a, y, face + sign * d];
  const segs: [number, number][] = [[a0, a1]];
  for (const cut of [...ribs.map(r => [r - 2.5 * U, r + 2.5 * U] as const), ...doors.map(d => [d - .96, d + .96] as const)]) {
    for (let i = segs.length - 1; i >= 0; i--) {
      const [s0, s1] = segs[i];
      if (cut[1] <= s0 || cut[0] >= s1) continue;
      segs.splice(i, 1, ...(s0 < cut[0] ? [[s0, cut[0]] as [number, number]] : []), ...(cut[1] < s1 ? [[cut[1], s1] as [number, number]] : []));
    }
  }
  for (const [s0, s1] of segs) {
    if (snap(s1) <= snap(s0) + U) continue;
    const lo = at(s0, y0, sign > 0 ? 4 * U : 5 * U), hi = at(s1, y1, sign > 0 ? 5 * U : 4 * U);
    p.block([Math.min(lo[0], hi[0]), y0, Math.min(lo[2], hi[2])], [Math.max(lo[0], hi[0]), y1, Math.max(lo[2], hi[2])], panelPaint, false);
    const tLo = at(s0, y0, sign > 0 ? 4 * U : 5.5 * U), tHi = at(s1, y0 + 2 * U, sign > 0 ? 5.5 * U : 4 * U);
    p.block([Math.min(tLo[0], tHi[0]), y0, Math.min(tLo[2], tHi[2])], [Math.max(tLo[0], tHi[0]), y0 + 2 * U, Math.max(tLo[2], tHi[2])], trimPaint, false);
  }
}

function frozenCrate(p: RoomParts, cx: number, cz: number, paint: string, tipped: boolean) {
  if (!tipped) {
    p.cbox([cx - .27, 0, cz - .19], [cx + .27, .34, cz + .19], U, paint, true);
    p.carve([cx - .21, .06, cz - .13], [cx + .21, .35, cz + .13]);
    p.carve([cx - .28, .17, cz - .08], [cx + .28, .25, cz + .08]);
    p.block([cx - .27, .30, cz - .19], [cx + .27, .34, cz - .14], paint, false);
    p.block([cx - .27, .30, cz + .14], [cx + .27, .34, cz + .19], paint, false);
    p.rbox([cx - .16, .06, cz - .09], [cx + .16, .24, cz + .09], U, 'enamel-cream', false);
    p.block([cx - .06, .18, cz - .10], [cx + .06, .25, cz + .10], 'frost-ice', false);
  } else {
    p.cbox([cx - .27, 0, cz - .18], [cx + .27, .38, cz + .18], U, paint, true);
    p.carve([cx - .21, .06, cz - .19], [cx + .21, .32, cz + .11]);
    p.carve([cx - .28, .14, cz - .04], [cx + .28, .24, cz + .06]);
    p.rbox([cx - .14, 0, cz - .36], [cx + .14, .18, cz - .12], U, 'canvas', true);
    p.block([cx - .09, 0, cz - .38], [cx + .07, .07, cz - .24], 'frost-ice', true);
  }
}

function frozenMeatCut(p: RoomParts, x: number, railY: number, z: number, tilt: number) {
  p.cbox([x - .07, railY - .05, z - .09], [x + .07, railY + .11, z + .09], U, rim, true);
  p.drum(2, [x, railY + .06, z], .055, .07, 'wall-skirt', false);
  const drop = .28;
  p.bar([x, railY - .04, z], [x + tilt, railY - drop, z], .028, rim, true);
  p.ring(2, [x + tilt, railY - drop - .05, z], .065, .024, rim, true);
  // Stout bone-in primal meat cut (wide chunky slab, layered red muscle + cream fat rind + marrow bone).
  const cx = x + tilt, top = railY - drop - .06, bot = top - .46;
  const hw = .20, hd = .12;
  p.rbox([cx - hw, bot, z - hd], [cx + hw, top, z + hd], 2 * U, 'cushion-burgundy', true);
  p.block([cx - hw, bot + .03, z - hd + U], [cx + hw, top - .03, z + hd - U], 'retro-coral', false);
  p.block([cx - hw + U, top - 2 * U, z - hd + U], [cx + hw - U, top, z + hd - U], 'enamel-cream', false);
  p.block([cx - hw, bot + .06, z - hd], [cx - hw + 2 * U, top - .04, z + hd], 'enamel-cream', false);
  p.block([cx - hw + .07, bot + .12, z - hd - .005], [cx + hw - .05, bot + .24, z + hd + .005], 'cushion-burgundy', false);
  // Protruding white bone cross-section with darker marrow center on one side.
  p.drum(0, [cx + hw + .01, bot + .24, z], .055, .045, 'paint-white', true);
  p.drum(0, [cx + hw + .04, bot + .24, z], .024, .02, 'barnacle-shell', false);
  p.drum(2, [cx + .04, bot + .14, z], .045, hd + .01, 'enamel-cream', false);
}

function frozenFish(p: RoomParts, x: number, railY: number, z: number, length: number, facing: -1 | 1) {
  p.cbox([x - .07, railY - .05, z - .09], [x + .07, railY + .11, z + .09], U, rim, true);
  p.drum(2, [x, railY + .06, z], .055, .07, 'wall-skirt', false);
  p.bar([x, railY - .04, z], [x, railY - .24, z], .026, rim, true);
  p.ring(2, [x, railY - .29, z], .055, .022, rim, true);
  // Tail-up blue-silver ocean fish: forked caudal tail at top, spindle torso, dorsal/pectoral fins, head & eye at bottom.
  const top = railY - .30, bot = top - length;
  const maxX = .24, maxZ = .11;
  p.model.shapes.push({
    kind: 'pattern',
    min: [x - maxX, bot, z - maxZ],
    max: [x + maxX, top, z + maxZ],
    materialAt([qx, qy, qz]) {
      const t = (qy - bot) / length;
      if (t < 0 || t > 1) return;
      const dx = (qx - x) * facing, dz = Math.abs(qz - z);
      // Forked caudal tail fin at top (t in 0.80..1.00).
      if (t >= .80) {
        const u = (t - .80) / .20;
        const outer = .035 + u * .155;
        const notch = Math.max(0, (u - .22) * .12);
        const thick = .032 * (1 - u * .45);
        if (Math.abs(dx) <= outer && Math.abs(dx) >= notch && dz <= thick)
          return Math.abs(dx) > outer - .035 ? 'paint-navy' : 'cargo-blue';
        return;
      }
      // Spindle torso profile (peak girth at t ~ 0.36).
      const s = t / .80;
      const girth = Math.sin(Math.pow(s, .76) * Math.PI);
      const rx = .028 + girth * .125;
      const rz = .022 + girth * .072;
      // Triangular dorsal fin protruding along the back (dx > 0).
      if (t >= .34 && t <= .64 && dx > 0) {
        const finU = (t - .34) / .30;
        const finReach = rx + Math.sin(finU * Math.PI) * .085;
        if (dx <= finReach && dx >= rx - .02 && dz <= .022) return 'paint-navy';
      }
      // Small anal fin on the lower-tail belly side (dx < 0).
      if (t >= .58 && t <= .74 && dx < 0) {
        const finU = (t - .58) / .16;
        const finReach = rx + Math.sin(finU * Math.PI) * .055;
        if (-dx <= finReach && -dx >= rx - .02 && dz <= .020) return 'galvanized-pipe';
      }
      if ((dx / rx) ** 2 + (dz / rz) ** 2 > 1) return;
      // Glossy dark eye on both head flanks near t ~ 0.12.
      if (Math.hypot(t - .12, (dx - .015) / .65) < .042 && dz > rz * .52)
        return Math.hypot(t - .12, (dx - .015) / .65) < .024 ? 'eye' : 'enamel-cream';
      // Gill slit arc at t ~ 0.21.
      if (Math.abs(t - .21 - dx * .16) < .018 && dz > rz * .68) return 'wall-skirt';
      // Oceanic blue back transitioning to silver belly.
      if (dx > rx * .35) return 'paint-navy';
      if (dx > -rx * .08) return 'cargo-blue';
      return dx < -rx * .55 ? 'wall-top' : 'marine-steel';
    },
  });
  // Flared pectoral fins near the gill on both flanks.
  const pecY = bot + length * .26;
  for (const sz of [-1, 1])
    p.bar([x - facing * .03, pecY, z + sz * .07], [x - facing * .08, pecY + .11, z + sz * .13], .02, 'galvanized-pipe', false);
  p.solids.push({ min: [snap(x - .18), snap(bot), snap(z - .11)], max: [snap(x + .18), snap(top), snap(z + .11)] });
}

function freezer(p: RoomParts,height:number) {
  for (const side of ['port', 'starboard'] as const) {
    const zFace = side === 'port' ? -3 : 3;
    wainscot(p, side, zFace, -3.875, 3.875, .22, 1.18, 'enamel-cream', rim, [-2, 2]);
  }
  wainscot(p, 'bow', -4, -2.875, 2.875, .22, 1.18, 'enamel-cream', rim, [0], [0]);
  wainscot(p, 'stern', 4, -2.875, 2.875, .22, 1.18, 'enamel-cream', rim, [0]);

  // Shifted North-side galvanized gantry rack (x in [-1.82, 1.56], z in [-2.28, -1.12]) leaving >= 1.75m clearance on all aisles.
  const gx0 = -1.82, gx1 = 1.56, gz0 = -2.28, gz1 = -1.12;
  for (const z of [gz0, gz1]) {
    for (const x of [gx0, gx1]) {
      p.cbox([x - .065, 0, z - .065], [x + .065, 2.38, z + .065], U, 'galvanized-pipe', true);
      p.cbox([x - .13, 0, z - .13], [x + .13, 2 * U, z + .13], U / 2, rim, true);
      for (const gs of [-1, 1]) {
        const dir = x < 0 ? 1 : -1;
        p.spike([x + dir * .06, .06, z + gs * .02], [x + dir * .16, .20, z + gs * .02], .04, .02, steel, true);
      }
      if (x === gx0 && z === gz1) {
        p.barnacles(x - .10, .03, z + .08);
        silt(p, x - .08, z - .14, .22, .14);
      }
    }
    p.block([gx0 - .12, 2.26, z - .05], [gx1 + .12, 2.40, z + .05], steel, true);
    p.block([gx0 - .12, 2.34, z - .09], [gx1 + .12, 2.42, z + .09], 'galvanized-pipe', true);
    p.block([gx0 - .12, 2.24, z - .09], [gx1 + .12, 2.28, z + .09], 'galvanized-pipe', true);
  }
  for (const x of [gx0, (gx0 + gx1) / 2, gx1])
    p.cbox([x - .055, 2.26, gz0], [x + .055, 2.40, gz1], U, 'galvanized-pipe', true);
  for (const x of [gx0, gx1]) {
    const sx = x === gx0 ? 1 : -1;
    for (const z of [gz0, gz1]) {
      const sz = z === gz0 ? 1 : -1;
      p.bar([x, 1.86, z], [x + sx * .42, 2.26, z], .032, 'galvanized-pipe', true);
      p.bar([x, 1.86, z], [x, 2.26, z + sz * .38], .032, 'galvanized-pipe', true);
    }
  }

  // Mixed frozen ocean fish & stout bone-in meat cuts staggered across the two rails (zero body-bag silhouettes).
  frozenFish(p, -1.32, 2.34, gz0, .92, 1);
  frozenMeatCut(p, -.48, 2.34, gz0, 0);
  frozenMeatCut(p, .34, 2.34, gz0, .04);
  frozenFish(p, 1.08, 2.34, gz0, .86, -1);

  frozenMeatCut(p, -1.18, 2.34, gz1, 0);
  frozenFish(p, -.30, 2.34, gz1, .94, -1);
  frozenMeatCut(p, .56, 2.34, gz1, 0);
  frozenMeatCut(p, 1.22, 2.34, gz1, -.04);

  // A third butcher's rail hangs from the crossmembers, behind the front row.
  const meatRailZ = (gz0 + gz1) / 2;
  for (const x of [gx0, (gx0 + gx1) / 2, gx1])
    p.block([x-.045,2.10,meatRailZ-.045],[x+.045,2.28,meatRailZ+.045],rim,true);
  p.cbox([gx0-.07,2.08,meatRailZ-.05],[gx1+.07,2.17,meatRailZ+.05],U,'galvanized-pipe',true);
  for (const [x,lean] of [[-1.46,.03],[-.85,-.04],[-.18,.04],[.48,-.03],[1.15,.02]] as const)
    frozenMeatCut(p,x,2.13,meatRailZ,lean);

  // A loading dolly projects partway out from the rail. Its raised handle faces the aisle.
  for (const x of [-1.31, -.39]) for (const z of [-1.59, -.83]) {
    p.drum(0, [x, .115, z], .115, .10, 'wall-skirt', true);
    p.block([x - .09, .105, z - .04], [x - .045, .25, z + .04], rim, true);
  }
  p.cbox([-1.46, .23, -1.75], [-.24, .32, -.68], U, 'cargo-blue', true);
  for (const x of [-1.35, -.36])
    p.bar([x, .30, -.74], [x, .96, -.58], .035, 'galvanized-pipe', true);
  p.bar([-1.35, .96, -.58], [-.36, .96, -.58], .04, 'galvanized-pipe', true);
  for (const [x, y, z, paint] of [[-1.14,.32,-1.36,'enamel-cream'],[-.59,.32,-1.43,'cargo-blue'],[-1.14,.61,-1.36,'enamel-cream']] as const) {
    p.rbox([x-.24,y,z-.26],[x+.24,y+.26,z+.26],U,paint,true);
    p.cbox([x-.25,y+.24,z-.27],[x+.25,y+.29,z+.27],U,'wall-top',true);
    for(const dx of [-.15,.15])
      p.block([x+dx-U,y+.17,z+.25],[x+dx+U,y+.28,z+.29],'wall-skirt',true);
  }
  frozenCrate(p, .68, -1.70, 'retro-coral', true);

  // Incoming stock is weighed in the pocket between the door and the first rail upright.
  p.cbox([-3.50,0,-2.70],[-2.37,.16,-1.92],2*U,'wall-skirt',true);
  p.lathe([-2.94,.16,-2.30],.13,.26,()=>.26,'worn-steel',true);
  p.cbox([-3.53,.29,-2.72],[-2.34,.36,-1.89],U,'galvanized-pipe',true);
  p.cbox([-3.42,.36,-2.58],[-3.32,1.15,-2.47],U,'cargo-blue',true);
  p.drum(2,[-3.37,1.24,-2.52],.20,.14,'wall-skirt',true);
  p.drum(2,[-3.37,1.24,-2.44],.16,.04,'enamel-cream',true);
  p.bar([-3.37,1.24,-2.41],[-3.45,1.32,-2.41],.018,'fire-pipe',true);
  p.rbox([-3.16,.36,-2.57],[-2.44,.64,-2.05],U,'canvas',true);
  for(const x of [-3.04,-2.58]) {
    p.block([x,.36,-2.06],[x+.04,.65,-2.03],'paint-navy',true);
    p.block([x,.63,-2.56],[x+.04,.66,-2.03],'paint-navy',true);
  }

  // Two matching reach-ins by the door. Both pairs of doors swing out into the aisle.
  for (const cx of [-2.98,-1.37]) {
    p.cbox([cx-.72,0,2.00],[cx+.72,.14,2.74],U,'wall-skirt',true);
    p.rbox([cx-.75,.14,1.96],[cx+.75,1.82,2.76],U,rim,true);
    p.cbox([cx-.72,1.82,1.98],[cx+.72,1.94,2.74],U,'worn-steel',true);
    p.carve([cx-.64,.20,1.94],[cx+.64,.44,2.02]);
    for (const y of [.23,.30,.37])
      p.block([cx-.62,y,1.96],[cx+.62,y+U,2.01],'wall-skirt',true);
    for (const side of [-1,1]) {
      const door=cx+side*.36, handle=cx+side*.11;
      p.cbox([door-.34,.50,1.91],[door+.34,1.74,1.98],U,'wall-top',true);
      p.block([door-.29,.56,1.90],[door+.29,1.68,1.93],'wall-top',true);
      for (const y of [.92,1.36])
        p.block([handle-U,y,1.83],[handle+U,y+U,1.92],'marine-brass',true);
      p.bar([handle,.94,1.84],[handle,1.37,1.84],.025,'marine-brass',true);
    }
    p.drum(2,[cx,1.60,1.93],.065,.02,'enamel-cream',true);
    p.ring(2,[cx,1.60,1.91],.07,.014,'marine-brass',true);
  }

  // The chest sits beyond the shelves. Its hinges run along the back, handles face the aisle.
  p.cbox([1.00,0,2.11],[2.01,.14,2.68],U,'wall-skirt',true);
  p.rbox([.96,.14,2.06],[2.05,.91,2.72],2*U,'enamel-cream',true);
  p.cbox([.95,.90,2.05],[2.06,.96,2.73],U,'wall-skirt',true);
  for (const [left,right] of [[.96,1.48],[1.53,2.05]] as const) {
    const mid=(left+right)/2;
    p.cbox([left,.96,2.06],[right,1.03,2.72],U,'wall-top',true);
    for (const x of [mid-.09,mid+.09])
      p.block([x-U,1.02,2.13],[x+U,1.09,2.19],'door-frame',true);
    p.bar([mid-.09,1.09,2.16],[mid+.09,1.09,2.16],.025,'galvanized-pipe',true);
    p.drum(0,[mid,1.01,2.70],.05,.11,'worn-steel',true);
  }
  p.carve([1.65,.25,2.05],[1.97,.50,2.13]);
  for (const y of [.28,.36,.44])
    p.block([1.65,y,2.06],[1.97,y+U,2.12],'door-frame',true);

  // South-wall cold-chain shelving.
  for (const sx of [-.47, .80]) for (const sz of [2.06, 2.72])
    p.block([sx - .03, 0, sz - .03], [sx + .03, 2.24, sz + .03], 'galvanized-pipe', true);
  for (const sy of [.18, .82, 1.46, 2.08]) {
    p.cbox([-.50, sy, 2.04], [.83, sy + .06, 2.76], U / 2, rim, true);
    p.bar([-.47, sy + .14, 2.73], [.80, sy + .14, 2.73], .02, steel, true);
  }
  // Reserve trays stack by their rolled rims. Each tray leaves the mouth and handholds open.
  const cx=.14;
  for(let i=0;i<3;i++){
    const y=2.14+i*.13, cz=2.39+i*U;
    p.cbox([cx-.36,y,cz-.22],[cx+.36,y+.04,cz+.22],U/2,'worn-steel',true);
    for(const side of [-1,1]){
      const end=cx+side*.34, lip=cz+side*.21;
      p.block([end-.02,y+.04,cz-.21],[end+.02,y+.13,cz+.21],rim,true);
      for(const offset of [-.20,.20])
        p.block([cx+offset-.14,y+.04,lip-.02],[cx+offset+.14,y+.13,lip+.02],'cargo-blue',true);
      p.bar([cx-.35,y+.12,lip],[cx+.35,y+.12,lip],.022,rim,true);
    }
  }
  // Insulated thermal boxes & turnover baskets on shelves (all solid).
  for (const [bx, by, paint] of [
    [-.17, .24, 'enamel-cream'], [.47, .24, 'cargo-blue'],
    [-.14, .88, 'cargo-blue'], [.49, .88, 'enamel-cream'],
    [-.15, 1.52, 'retro-coral'], [.48, 1.52, 'cargo-blue'],
  ] as const) {
    p.cbox([bx - .24, by, 2.14], [bx + .24, by + .34, 2.66], U, paint, true);
    if (paint === 'enamel-cream') {
      p.block([bx - .25, by + .26, 2.13], [bx + .25, by + .35, 2.67], 'wall-top', false);
      for (const lx of [-.14, .14]) p.block([bx + lx - .02, by + .22, 2.11], [bx + lx + .02, by + .30, 2.14], 'marine-brass', false);
    } else {
      p.carve([bx - .18, by + .06, 2.20], [bx + .18, by + .35, 2.60]);
      p.carve([bx - .08, by + .18, 2.13], [bx + .08, by + .26, 2.20]);
    }
  }

  // NE high-mounted dead dual-fan evaporator cooler (hangers forward of ceiling copper-pipe at z = -2.53).
  for (const x of [2.31, 3.49]) for (const z of [-2.36, -2.14])
    p.block([x - .03, 2.62, z - .03], [x + .03, height, z + .03], steel, true);
  p.rbox([2.25, 2.10, -2.75], [3.55, 2.62, -2.06], U, rim, true);
  p.cbox([2.23, 2.04, -2.76], [3.57, 2.12, -2.04], U / 2, 'worn-steel', true);
  for (const fx of [2.60, 3.20]) {
    p.carve([fx - .21, 2.15, -2.18], [fx + .21, 2.57, -2.05],
      ([x, y]) => Math.hypot(x - fx, y - 2.36) <= .20);
    p.drum(2, [fx, 2.36, -2.13], .06, .04, 'wall-skirt', true);
    for (const [bx, by] of [[.11, .09], [-.11, -.09], [-.09, .11], [.09, -.11]])
      p.bar([fx, 2.36, -2.10], [fx + bx, 2.36 + by, -2.08], U, 'steel-bright', false);
    for (const ly of [-.12, 0, .12])
      p.block([fx - .20, 2.35 + ly, -2.06], [fx + .20, 2.38 + ly, -2.02], rim, true);
  }
  p.relief([2.23, 2.14, -2.70], [2.25, 2.58, -2.12], [2, 1],
    (u) => Math.floor(u / (2 * U)) % 2 === 0, 'galvanized-pipe');
  p.bar([2.24, 2.48, -2.30], [2.14, 2.48, -2.30], .03, 'copper-pipe', true);
  p.bar([2.14, 2.48, -2.30], [2.14, 2.22, -2.72], .03, 'copper-pipe', true);
  p.bar([2.24, 2.10, -2.68], [2.14, 1.72, -2.76], .028, 'copper-pipe', true);
  p.block([2.12, 2.04, -2.74], [2.25, 2.16, -2.56], 'frost-ice', true);

  // West door interior temperature control dark box + defrost valve + emergency latch.
  p.cbox([-3.875, 1.08, -1.46], [-3.72, 1.56, -1.04], U, 'wall-skirt', true);
  p.drum(0, [-3.71, 1.38, -1.25], .11, .025, 'enamel-cream', true);
  p.ring(0, [-3.70, 1.38, -1.25], .115, U / 2, 'marine-brass', true);
  p.ring(0, [-3.69, 1.18, -1.32], .075, .02, 'fire-pipe', true);
  p.cbox([-3.875, .94, -1.02], [-3.70, 1.06, -.86], U / 2, 'safety-yellow', true);
}

function workshop(p: RoomParts) {
  // Long-bed lathe with the tailstock and front pedestal carried forward.
  p.translated([4.50,0,0], p => {
    for (const [front,back] of [[.51,.89],[2.20,2.64]]) {
      p.cbox([-3.45,0,front],[-2.68,.09,back],U,'worn-steel',true);
      p.rbox([-3.40,.09,front],[-2.73,.77,back],2*U,'machine-graphite',true);
      p.block([-2.74,.21,front+.05],[-2.70,.66,back-.05],'wall-skirt',true);
      p.relief([-2.71,.27,front+.08],[-2.68,.60,back-.08],[2,1],
        (_u,v)=>Math.floor(v/(2*U))%2===0,'worn-steel');
    }
    p.cbox([-3.48,.77,.42],[-2.64,.84,2.72],U,'worn-steel',true);
    for (const x of [-3.48,-2.70]) p.block([x,.84,.42],[x+.06,.92,2.72],rim,true);
    for (const z of [.42,2.66]) p.block([-3.42,.84,z],[-2.70,.92,z+.06],rim,true);
    for (const x of [-3.26,-2.98]) {
      p.block([x,.84,.52],[x+.12,.96,2.62],'machine-graphite',true);
      p.block([x+.025,.96,.52],[x+.095,1.00,2.62],rim,true);
    }
    p.rbox([-3.36,.87,2.22],[-2.75,1.44,2.63],2*U,'machine-dove',true);
    p.drum(0,[-2.73,1.25,2.43],.092,.03,'enamel-cream',true);
    p.bar([-2.69,1.25,2.43],[-2.69,1.30,2.39],.02,'iron',true);
    p.bar([-2.78,1.02,2.54],[-2.68,1.14,2.58],.023,rim,true);
    p.drum(0,[-2.67,1.15,2.58],.04,.03,'retro-coral',true);
    p.drum(2,[-3.07,1.24,2.15],.18,.08,'worn-steel',true);
    for (const [dx,dy] of [[0,.11],[-.10,-.07],[.10,-.07]])
      p.cbox([-3.11+dx,1.20+dy,2.00],[-3.03+dx,1.28+dy,2.10],U/2,'iron',true);
    p.drum(2,[-3.07,1.24,1.53],.06,.53,'steel-bright',true);
    p.drum(2,[-3.07,1.24,1.90],.09,.075,rim,true);
    p.cbox([-3.22,1.00,.66],[-2.94,1.35,.95],U,'machine-dove',true);
    p.drum(2,[-3.07,1.24,.98],.065,.06,rim,true);
    p.drum(2,[-3.07,1.24,.62],.04,.06,rim,true);
    p.ring(2,[-3.07,1.24,.55],.10,.025,'worn-steel',true);
    p.bar([-3.16,1.24,.55],[-2.98,1.24,.55],.022,'worn-steel',true);
    p.cbox([-3.30,1.00,1.63],[-2.82,1.09,1.92],U,steel,true);
    p.cbox([-2.87,.91,1.62],[-2.77,1.10,1.93],U,'machine-dove',true);
    p.bar([-2.86,.93,.60],[-2.86,.93,2.25],.026,'worn-steel',true);
    p.drum(0,[-2.74,.98,1.79],.046,.05,rim,true);
    p.ring(0,[-2.67,.98,1.79],.10,.025,'worn-steel',true);
    p.bar([-2.67,.88,1.79],[-2.67,1.08,1.79],.022,'worn-steel',true);
    p.cbox([-3.00,1.09,1.65],[-2.86,1.22,1.85],U/2,'iron',true);
    p.bar([-2.92,1.18,1.77],[-3.02,1.22,1.77],.025,rim,true);
    p.bar([-3.28,1.08,1.71],[-3.25,1.46,1.72],.026,'copper-pipe',true);
    p.bar([-3.25,1.46,1.72],[-3.10,1.35,1.80],.026,'copper-pipe',true);
  });

  // Fitting bench with a clear landing area for long parts.
  p.translated([1.15625,0,0], p => {
    for (const x of [-1.92,-1.19]) for (const z of [.55,2.58])
      p.block([x,0,z],[x+.09,.85,z+.09],steel,true);
    p.cbox([-1.94,.85,.50],[-1.08,.96,2.72],U,'bench-ash',true);
    p.block([-1.19,.79,.54],[-1.10,.85,2.68],'bench-ash',true);
    p.cbox([-1.84,.35,1.92],[-1.19,.85,2.64],U,'wall-skirt',true);
    for (const y of [.38,.53,.68]) {
      p.cbox([-1.21,y,1.95],[-1.16,y+.13,2.61],U/2,'machine-oxblood',true);
      p.cbox([-1.17,y+.05,2.16],[-1.12,y+.09,2.37],U/2,'worn-steel',true);
    }
    p.drum(1,[-1.34,.99,1.49],.15,.035,'worn-steel',true);
    p.cbox([-1.49,1.02,1.38],[-1.12,1.17,1.60],U,'machine-oxblood',true);
    for (const x of [-1.36,-1.18]) {
      p.rbox([x,1.10,1.32],[x+.07,1.26,1.66],U,'machine-oxblood',true);
      p.block([x,1.26,1.34],[x+.07,1.30,1.64],'worn-steel',true);
    }
    p.drum(0,[-1.11,1.13,1.49],.038,.062,'marine-brass',true);
    p.bar([-1.045,1.01,1.40],[-1.045,1.25,1.58],.024,rim,true);
    p.bar([-1.64,.99,2.11],[-1.41,.99,2.34],.033,'bench-ash',true);
    p.cbox([-1.49,.96,2.30],[-1.32,1.05,2.41],U/2,'iron',true);
  });

  // The grinder runs along the southwest wall so its working face opens into the room.
  for (const x of [-3.73,-1.75]) for (const z of [1.99,2.64])
    p.block([x,0,z],[x+.08,.78,z+.08],steel,true);
  p.cbox([-3.77,.21,1.96],[-1.69,.28,2.74],U,'worn-steel',true);
  p.cbox([-3.60,.28,2.05],[-2.98,.51,2.64],U,'machine-graphite',true);
  p.cbox([-3.81,.78,1.95],[-1.65,.89,2.75],U,'worn-steel',true);
  p.translated([-2.50,0,.75], p => {
    p.cbox([-.32,.89,1.29],[.22,1.01,1.77],U,'wall-skirt',true);
    p.cbox([-.20,1.01,1.40],[.10,1.17,1.68],U,'machine-graphite',true);
    p.drum(0,[-.05,1.20,1.54],.15,.17,'machine-graphite',true);
    p.drum(0,[-.05,1.20,1.54],.052,.31,'worn-steel',true);
    for (const x of [-.30,.20]) {
      p.drum(0,[x,1.20,1.54],.19,.055,'machine-ochre',true);
      p.carve([x-.07,1.07,1.32],[x+.07,1.28,1.51]);
      p.drum(0,[x,1.20,1.54],.145,.035,'worn-steel',true);
      p.block([x-.07,1.04,1.31],[x+.07,1.09,1.49],rim,true);
      p.bar([x,1.35,1.59],[x,1.46,1.49],.023,rim,true);
      p.block([x-.07,1.43,1.41],[x+.07,1.49,1.51],'wall-rib',true);
    }
  });
  p.block([-3.62,.89,2.10],[-3.22,.94,2.60],'galvanized-pipe',true);
  for (const z of [2.10,2.34,2.56])
    p.block([-3.62,.94,z],[-3.22,1.05,z+.04],'galvanized-pipe',true);
  for (const x of [-3.62,-3.26])
    p.block([x,.94,2.14],[x+.04,1.05,2.56],'galvanized-pipe',true);
  p.drum(1,[-3.36,.97,2.47],.05,.03,'marine-brass',true);

  // Shaft inspection bench on the opposite wall near the tool board.
  p.translated([.25,0,-4.09375], p => {
    for (const x of [1.17,1.69]) for (const z of [1.35,2.59])
      p.block([x,0,z],[x+.08,.71,z+.08],steel,true);
    p.cbox([1.14,.20,1.34],[1.80,.26,2.67],U,'worn-steel',true);
    for (const z of [1.56,2.22]) {
      p.cbox([1.24,.26,z],[1.66,.46,z+.32],U,'door-frame',true);
      p.block([1.37,.32,z-.03],[1.54,.39,z],'enamel-cream',true);
    }
    p.cbox([1.14,.71,1.31],[1.80,.81,2.72],U,'worn-steel',true);
    p.block([1.15,.81,2.63],[1.79,.94,2.70],'worn-steel',true);
    for (const z of [1.65,2.07]) {
      p.cbox([1.25,.81,z-.08],[1.68,.87,z+.08],U/2,'bench-ash',true);
      for (const x of [1.29,1.56]) p.bar([x,.87,z],[x+.07,.97,z],.035,'bench-ash',true);
    }
    p.drum(2,[1.47,.982,1.89],.10,.36,'worn-steel',true);
    p.drum(2,[1.47,.982,1.50],.15,.05,'galvanized-pipe',true);
    p.drum(2,[1.47,.982,2.18],.13,.06,'oxidized-steel',true);
  });

  // Stock cradle: wall plates and gusseted arms carry three lengths of bar above the benches.
  for (const x of [-.92,.62]) {
    p.cbox([x-.09,2.12,2.78],[x+.09,2.78,2.89],U,'machine-graphite',true);
    for (const y of [2.30,2.62]) {
      p.block([x-.05,y,2.47],[x+.05,y+.06,2.79],'worn-steel',true);
      p.bar([x,y-.15,2.82],[x,y+.01,2.51],.027,'galvanized-pipe',true);
      p.block([x-.05,y+.04,2.47],[x+.05,y+.13,2.52],'machine-ochre',true);
    }
  }
  for (const [y,z,half,paint] of [[2.41,2.58,1.12,'galvanized-pipe'],[2.41,2.70,1.01,'worn-steel'],
    [2.73,2.62,1.22,'machine-graphite']] as const)
    p.drum(0,[-.12,y,z],.055,half,paint,true);

  // Gas store in the northwest alcove. Front rails sit on three uprights and two return braces.
  p.cbox([-3.56,0,-2.72],[-1.40,.10,-2.14],U,steel,true);
  for (const x of [-3.53,-1.49]) {
    p.cbox([x,.10,-2.70],[x+.08,1.55,-2.62],U,steel,true);
    p.cbox([x,.10,-2.24],[x+.08,1.13,-2.16],U,steel,true);
    for (const y of [.58,.98]) p.block([x,y,-2.65],[x+.08,y+.06,-2.18],steel,true);
  }
  p.block([-2.50,.10,-2.24],[-2.42,1.13,-2.16],steel,true);
  p.block([-3.53,1.00,-2.70],[-1.41,1.08,-2.62],steel,true);
  for (const [cx,h,paint] of [[-3.23,1.32,'cargo-blue'],[-2.74,1.32,'cargo-blue'],[-2.20,1.17,'safety-yellow'],[-1.72,1.17,'safety-yellow']] as const) {
    p.lathe([cx,.10,-2.44],h,.18,y=>y<h-.24?.18:.18*Math.sqrt(Math.max(.08,1-((y-h+.24)/.24)**2)),paint,true);
    p.drum(1,[cx,h+.15,-2.44],.052,.055,'marine-brass',true);
    p.drum(2,[cx,h+.18,-2.37],.072,.046,'marine-brass',true);
    p.drum(2,[cx,h+.18,-2.32],.053,.016,'enamel-cream',true);
  }
  p.bar([-3.23,1.47,-2.44],[-2.74,1.47,-2.44],.022,'copper-pipe',true);
  p.bar([-2.20,1.32,-2.44],[-1.72,1.32,-2.44],.022,'copper-pipe',true);
  p.block([-3.53,.97,-2.23],[-1.41,1.05,-2.16],'wall-skirt',true);
  p.bar([-3.49,.61,-2.20],[-1.45,.61,-2.20],.027,rim,true);

  // East wall perforated tool board with 3D harpoon, prybar, saw blade & parts bins.
  p.cbox([3.68, 1.05, -1.15], [3.875, 2.25, 1.15], U, 'wall-skirt', true);
  p.relief([3.66, 1.12, -1.08], [3.69, 2.18, 1.08], [2, 1],
    (u, v) => Math.floor(u / (2 * U)) % 2 === 0 && Math.floor(v / (2 * U)) % 2 === 0, 'worn-steel');
  for (const [y,z] of [[1.53,-.66],[1.95,-.37],[1.58,.24],[1.97,.27],[1.84,.72]])
    p.drum(0,[3.65,y,z],.035,.055,'worn-steel',true);
  p.bar([3.62, 1.36, -.78], [3.62, 2.08, -.28], .028, 'wood-walnut', true);
  p.spike([3.62, 2.08, -.28], [3.62, 2.22, -.18], .055, .012, rim, true);
  p.bar([3.62, 1.38, .22], [3.62, 2.10, .28], .026, 'retro-coral', true);
  p.drum(0, [3.63, 1.84, .72], .18, .02, 'steel-bright', true);
  for (const [i, bz] of [-.75, -.15, .45].entries()) {
    p.cbox([3.58, 1.08, bz], [3.70, 1.26, bz + .34], U / 2, i % 2 ? 'safety-yellow' : 'cargo-blue', true);
    p.carve([3.58, 1.14, bz + .04], [3.64, 1.27, bz + .30]);
  }
}

function captainChair(p: RoomParts, cx: number, cz: number) {
  // The high back is east of the seat so the captain sees the west door across the chart.
  for (const [dx, dz] of [[-.25, -.20], [.22, -.22], [-.25, .20], [.22, .22]]) {
    p.drum(1, [cx + dx, U, cz + dz], .047, U, 'wall-skirt', true);
    p.bar([cx, .16, cz], [cx + dx, .06, cz + dz], .042, 'wood-walnut', true);
  }
  p.lathe([cx, .10, cz], .36, .10, y => y < .08 ? .10 : y < .27 ? .06 : .09, 'wood-walnut', true);
  p.drum(1, [cx, .30, cz], .075, U, 'safety-yellow', true);
  p.cbox([cx-.29,.44,cz-.29],[cx+.29,.54,cz+.29],U,'wood-walnut',true);
  p.rbox([cx-.27,.53,cz-.26],[cx+.26,.61,cz+.26],U,'cushion-burgundy',true);
  for (const s of [-1,1]) {
    const z = cz + s * .255;
    p.bar([cx+.20,.53,z],[cx+.28,1.19,z],.04,'wood-walnut',true);
    p.bar([cx-.17,.54,z],[cx-.17,.76,z],.034,'wood-walnut',true);
    p.rbox([cx-.23,.74,z-.04],[cx+.23,.81,z+.04],U,'table-oak',true);
  }
  p.rbox([cx+.19,.65,cz-.24],[cx+.28,1.15,cz+.24],U,'cushion-burgundy',true);
  p.cbox([cx+.20,1.14,cz-.29],[cx+.32,1.23,cz+.29],U,'wood-walnut',true);
}

function upholsteredSofa(p:RoomParts,left:number,width:number,front:number,depth:number,seats:number) {
  const right=left+width;
  const z=(offset:number)=>front+offset*depth/.825;
  const bounds=(x:number,y:number,a:number,end:number,top:number,b:number):[V3,V3]=>
    [[x,y,Math.min(z(a),z(b))],[end,top,Math.max(z(a),z(b))]];
  for(const x of [left+.12,right-.12])for(const offset of [.095,.705]){
    p.cbox(...bounds(x-.055,0,offset-.055,x+.055,.22,offset+.055),U/2,'wood-dark',true);
    p.block(...bounds(x-.055,.06,offset-.055,x+.055,.10,offset+.055),'safety-yellow',true);
  }
  p.cbox(...bounds(left,.19,.005,right,.38,.815),2*U,'wood-walnut',true);
  p.block(...bounds(left+.07,.25,0,right-.06,.31,U),'table-oak',true);
  const cushionWidth=(width-.30-.03*(seats-1))/seats;
  for(let i=0;i<seats;i++){
    const x=left+.15+i*(cushionWidth+.03),end=x+cushionWidth;
    p.rbox(...bounds(x,.375,.015,end,.53,.605),2*U,'paint-navy',true);
    p.rbox(...bounds(x,.47,.505,end,.94,.755),2*U,'paint-navy',true);
    p.relief(...bounds(x+.10,.57,.505,end-.10,.86,.545),[0,1],
      (u,v)=>Math.abs(Math.abs(u)-.14)<.02&&Math.abs(v)<.025,'vending-cyan');
  }
  p.cbox(...bounds(left+.02,.35,.735,right-.02,.98,.825),U,'wood-walnut',true);
  for(const x of [left+.01,right-.13]){
    for(const offset of [.115,.625])
      p.block(...bounds(x+.031,.36,offset,x+.094,.62,offset+.09),'wood-walnut',true);
    p.rbox(...bounds(x,.60,.005,x+.13,.72,.745),U,'table-oak',true);
  }
}

export function buildCrewLoungeFurniture(p:RoomParts) {
  // Insets leave the north ribs and the east wall's skirting clear.
  for(const x of [-3.5,0])upholsteredSofa(p,x,3,-.25,-.75,3);
  loungeWaterDispenser(p);
}

/** Long side-deck bench, measured from its forward, inboard corner. */
export function officerBench(p:RoomParts){
  const length=4.375, wood='chart-walnut', pad='seat-charcoal';
  for(const x of [.25,length/2,length-.25]){
    p.cbox([x-.125,0,.0625],[x+.125,.0625,.5],U,'instrument-steel',true);
    p.block([x-.09375,.0625,.125],[x+.09375,.25,.4375],'console-ink');
  }
  p.cbox([0,.25,0],[length,.34375,.5625],U,wood,true);
  for(let i=0;i<4;i++){
    const x=.0625+i*1.0625;
    p.rbox([x,.34375,0],[x+1.03125,.453125,.5],2*U,pad,true);
    p.rbox([x,.453125,.5],[x+1.03125,1.03125,.59375],2*U,pad,true);
  }
  for(const x of [0,2.125,length-.09375]){
    p.block([x,.34375,.25],[x+.09375,.65625,.375],'instrument-steel');
    p.cbox([x,.65625,.0625],[x+.09375,.75,.53125],U,wood,true);
  }
}

/** Shallow open emergency locker. Vests face east into the muster area. */
export function lifejacketLocker(p:RoomParts){
  p.cbox([0,0,0],[.25,.125,1.5],U,'wall-skirt',true);
  p.block([0,.125,0],[U,1.90625,1.5],'marine-steel');
  for(const z of [0,1.4375])p.block([U,.125,z],[.25,1.90625,z+.0625],'door-frame');
  p.cbox([0,1.90625,0],[.28125,2.03125,1.5],U,'enamel-cream',true);
  p.block([U,.40625,.0625],[.25,.46875,1.4375],'marine-steel');
  for(const z of [.3125,.75,1.1875]){
    p.bar([.0625,1.78125,z],[.15625,1.78125,z],U,'marine-brass',true);
    for(const side of [-1,1]){
      const edge=z+side*.09375;
      p.rbox([.09375,.9375,edge-.0625],[.21875,1.625,edge+.0625],U,'retro-coral',true);
      p.bar([.15625,1.5625,edge],[.125,1.75,z],U,'retro-coral',true);
      p.block([.21875,1.4375,edge-.0625],[.25,1.5,edge+.0625],'enamel-cream');
    }
    p.block([.1875,1.0625,z-.15625],[.25,1.125,z+.15625],'wall-skirt');
    p.block([.25,1.0625,z-U],[.28125,1.125,z+U],'marine-brass');
  }
}

function loungeWaterDispenser(p:RoomParts){
  // The cream enamel and coral fascia follow the mess's drinks cabinet.
  // Four panels leave the west-facing cup recess open in both mesh and collision.
  const front=3.15625,back=3.78125,z0=.34375,z1=.96875;
  p.cbox([front,0,z0],[back,.125,z1],U,dark,true);
  p.rbox([front,.125,z0],[back,.8125,z1],2*U,'enamel-cream',true);
  p.rbox([front,1.21875,z0],[back,1.46875,z1],2*U,'enamel-cream',true);
  for(const z of [z0,z1-.09375])
    p.block([front,.8125,z],[back,1.21875,z+.09375],'enamel-cream',true);
  p.block([front+.21875,.8125,z0+.09375],[back,1.21875,z1-.09375],dark,true);
  p.cbox([front-U,1.21875,z0+U],[front+U,1.40625,z1-U],U,'retro-coral',true);
  p.cbox([front,.8125,z0+.09375],[front+.21875,.875,z1-.09375],U,'worn-steel',true);
  for(let z=z0+.15625;z<z1-.125;z+=2*U)
    p.block([front+U,.875,z],[front+.1875,.90625,z+U],'wall-skirt',false);
  for(const [z,paint] of [[.53125,'cargo-blue'],[.78125,'retro-coral']] as const){
    p.block([front-U,1.28125,z-U],[front,1.34375,z+U],paint,true);
    p.drum(1,[front+.125,1.15625,z],U,.0625,'safety-yellow',true);
  }
  p.lathe([front+.34375,1.46875,.65625],.50,.1875,y=>
    y<.06?.125:y<.14?.125+(y-.06)*.78125:y<.4375?.1875:.15625,'tube-seafoam',true);
  p.drum(1,[front+.34375,1.96875,.65625],.125,U,'enamel-cream',true);
}

/** Coordinates relative to the lounge centre (44, -4). */
export function buildL0TeaLounge(p:RoomParts){
  for(const left of [-5,2]){
    upholsteredSofa(p,left,3,-3,-.75,3);
    const cx=left+1.5;
    p.cbox([cx-1,.47,-2],[cx+1,.56,-1],2*U,'wood-walnut',true);
    for(let row=0;row<4;row++)
      p.block([cx-.9375,.56,-1.96875+row*.25],[cx+.9375,.59375,-1.75+row*.25],
        row%2?'table-oak':'wood-walnut',true);
    for(const x of [cx-.78,cx+.78])for(const z of [-1.81,-1.19]){
      p.cbox([x-.0625,0,z-.0625],[x+.0625,.47,z+.0625],U,'door-frame',true);
      p.drum(1,[x,U,z],.09375,U,'marine-brass',true);
    }
  }
  p.translated([2,0,1.34375],loungeWaterDispenser);
  // West-facing cabinet: separate door surround, recessed shelves and coin return.
  const front=5.125,back=5.78,z0=2.5625,z1=3.4375;
  p.cbox([front,0,z0],[back,.1875,z1],U,dark,true);
  p.rbox([front+.125,.1875,z0],[back,2.03,z1],2*U,'enamel-cream',true);
  for(const [y,h] of [[.1875,.65],[1.65,2.0]])
    p.cbox([front,y,z0],[front+.125,h,z1],U,'retro-coral',true);
  for(const z of [z0,z1-.09375])
    p.block([front,.65,z],[front+.125,1.65,z+.09375],'worn-steel',true);
  p.block([front+.094,.65,z0+.094],[front+.125,1.65,z1-.094],dark,true);
  for(let i=0;i<3;i++){
    const y=.69+i*.3125;
    p.block([front,y,z0+.094],[front+.094,y+U,z1-.094],steel,true);
    for(let j=0;j<3;j++)
      p.drum(1,[front+.0625,y+.14,z0+.22+j*.1875],.0625,.09375,
        ['retro-coral','cargo-blue','machine-olive'][(i+j)%3],true);
  }
  p.block([front-U,.32,z0+.14],[front,.49,z1-.25],dark,true);
  for(const y of [1.03,1.16,1.29])
    p.block([front-U,y,z1-.094],[front,y+.063,z1-U],'safety-yellow',true);
  p.decals.push({decal:'mess-soda',pos:[front-DECAL_LIFT,1.84,3],yaw:Math.PI/2});
  p.cbox([5.72,1.40,-.5],[5.84,2.18,.5],U,'wood-walnut',true);
  p.block([5.69,1.47,-.44],[5.72,2.12,.44],'table-oak',true);
  p.decals.push({decal:'crew-notices',pos:[5.6875-DECAL_LIFT,1.79,0],yaw:Math.PI/2});
}

function chartRoom(p: RoomParts) {
  for (const side of ['port', 'starboard'] as const) {
    const zFace = side === 'port' ? -3 : 3;
    wainscot(p, side, zFace, -3.875, 3.875, .22, 1.22, 'wood-walnut', 'wood-dark', [-2, 2]);
  }
  wainscot(p, 'bow', -4, -2.875, 2.875, .22, 1.22, 'wood-walnut', 'wood-dark', [0], [0]);
  wainscot(p, 'stern', 4, -2.875, 2.875, .22, 1.22, 'wood-walnut', 'wood-dark', [0]);

  // A standing visitor sees the chart across the desk. The seated captain has knee space on the east.
  for (const z of [-.23, 1.46]) {
    p.cbox([.75,0,z],[1.78,.09,z+.36],U,'wood-dark',true);
    for (const x of [.80,1.62]) {
      p.cbox([x,.09,z+.06],[x+.11,.77,z+.29],U,'wood-walnut',true);
      p.block([x,.16,z+.06],[x+.11,.22,z+.29],'table-oak',true);
    }
    p.cbox([.78,.72,z+.04],[1.76,.81,z+.32],U,'wood-walnut',true);
  }
  p.block([.78,.60,-.14],[.87,.79,2.57],'wood-walnut',true);
  p.cbox([.69,.78,-.31],[1.84,.91,2.72],U,'wood-walnut',true);
  p.block([.75,.875,-.25],[1.78,.91,2.66],'table-oak',true);
  p.relief([.75,.875,-.25],[1.78,.91,2.66],[0,2],(u,v)=>
    Math.abs(u-.30)<.016 || (Math.abs(u+.31)<.016 && v<.68),'wood-light');

  // South-wall plan chest: stepped plinth, drawer carcass, brass label frames and bow pulls.
  p.cbox([.78,0,2.32],[2.66,.12,2.68],U,'wood-dark',true);
  p.cbox([.75,.12,2.30],[2.69,.78,2.69],U,'wood-walnut',true);
  p.cbox([1.84,.78,2.27],[2.72,.91,2.72],U,'wood-walnut',true);
  p.block([1.84,.875,2.33],[2.66,.91,2.66],'table-oak',true);
  for (const y of [.15,.30,.45,.60]) {
    p.cbox([1.86,y,2.25],[2.64,y+.125,2.31],U/2,'table-oak',true);
    p.block([2.13,y+.031,2.21875],[2.34,y+.094,2.25],'safety-yellow',true);
    p.block([2.17,y+.031,2.21875],[2.30,y+.063,2.25],'paper',true);
    for (const x of [1.98,2.50]) {
      p.block([x-.031,y+.031,2.19],[x+.031,y+.094,2.25],'wood-walnut',true);
      p.block([x-.063,y+.031,2.16],[x+.063,y+.063,2.19],'safety-yellow',true);
    }
  }

  // A single open soundings chart: coastline, shoal contours, compass rose and linked parallel rulers.
  p.block([.80,.91,.19],[1.72,.9375,1.50],'enamel-cream',true);
  p.relief([.84,.91,.23],[1.68,.9375,1.46],[0,2],(u,v)=>{
    const coast = u + .17 + .11*Math.sin(v*8) + .045*Math.cos(v*19);
    return coast<0 || Math.abs(coast-.085)<.016;
  },'vending-cyan');
  p.relief([1.40,.91,.33],[1.65,.9375,.58],[0,2],(u,v)=>
    Math.abs(u)+Math.abs(v)<.10 && (Math.abs(u)<.021 || Math.abs(v)<.021),'wood-walnut');
  for (const dz of [0,.125])
    p.bar([1.03,.959,.85+dz],[1.55,.959,.99+dz],.023,'wood-walnut',true);
  for (const dx of [0,.28])
    p.bar([1.13+dx,.978,.88+dx*.27],[1.19+dx,.978,1.02+dx*.27],.019,'safety-yellow',true);
  p.drum(1,[.90,.97,1.40],.060,U,'worn-steel',true);
  p.drum(0,[1.25,.975,1.67],.064,.36,'paper',true);
  p.drum(0,[1.22,.975,1.67],.069,.035,'wood-walnut',true);

  // Dead jointed reading lamp at the far corner and a bound log within reach of the captain's right hand.
  p.lathe([.94,.91,-.09],.12,.13,y=>y<.045?.13:.078,'safety-yellow',true);
  p.bar([.94,1.00,-.09],[.94,1.39,-.06],.034,'wood-walnut',true);
  p.drum(2,[.94,1.39,-.06],.065,.047,'safety-yellow',true);
  p.bar([.94,1.39,-.06],[1.17,1.51,.04],.032,'safety-yellow',true);
  p.lathe([1.17,1.37,.04],.15,.14,y=>.14-y*.66,'machine-olive',true);
  p.drum(1,[1.17,1.37,.04],.095,.016,'enamel-cream',true);
  p.cbox([1.34,.91,-.20],[1.73,.97,.10],U/2,'cushion-burgundy',true);
  p.block([1.37,.94,-.17],[1.71,.97,.08],'paper',true);
  p.block([1.34,.97,-.20],[1.73,1.0,.10],'cushion-burgundy',true);
  p.block([1.38,.97,-.20],[1.42,1.0,.10],'wood-walnut',true);
  p.block([1.52,.97,-.12],[1.65,1.0,-.06],'safety-yellow',true);

  // Turned terrestrial globe with a printed graticule, brass yoke and two polar bearings.
  const gx=2.18, gz=2.46, gy=1.36;
  p.lathe([gx,.91,gz],.22,.14,y=>y<.06?.14:y<.16?.06:.09,'wood-walnut',true);
  p.ring(2,[gx,gy,gz],.24,.025,'safety-yellow',true);
  p.drum(2,[gx,gy-.21,gz],.041,.044,'safety-yellow',true);
  p.drum(2,[gx,gy+.21,gz],.041,.044,'safety-yellow',true);
  const globeRadius=.20;
  p.model.shapes.push({kind:'pattern',min:[gx-globeRadius,gy-globeRadius,gz-globeRadius],
    max:[gx+globeRadius,gy+globeRadius,gz+globeRadius],materialAt([x,y,z]){
      const dx=x-gx, dy=y-gy, dz=z-gz;
      if (Math.hypot(dx,dy,dz)>globeRadius) return;
      if (Math.sin(dx*17+dz*10)+Math.cos(dy*21-dx*5)>.58) return 'machine-olive';
      return Math.abs(dy)<.014?'wall-top':'vending-cyan';
    }});
  for (const [y0,y1,r] of [[-.20,-.125,.157],[-.125,.125,.20],[.125,.20,.157]])
    p.solids.push({min:[gx-r,gy+y0,gz-r],max:[gx+r,gy+y1,gz+r]});
  captainChair(p,2.29,.59);

  // Two separately upholstered seats face the library across the entry. The western cabinet is within arm's reach.
  upholsteredSofa(p,-3.11,1.81,1.875,.825,2);

  p.cbox([-3.72,0,2.10],[-3.24,.12,2.66],U,'wood-dark',true);
  // Three-sided cabinet with an open cubby above the drawer; the empty shelf has no collision volume.
  for (const x of [-3.73,-3.29])
    p.block([x,.12,2.08],[x+.06,.78,2.67],'wood-walnut',true);
  p.block([-3.67,.12,2.60],[-3.29,.78,2.67],'wood-dark',true);
  p.cbox([-3.67,.12,2.08],[-3.29,.42,2.60],U/2,'table-oak',true);
  p.block([-3.56,.25,2.04],[-3.40,.31,2.08],'safety-yellow',true);
  for (const [i,paint] of ['cushion-burgundy','canvas','paint-navy'].entries())
    p.block([-3.65+i*.094,.42,2.19],[-3.58+i*.094,.64+i*.031,2.55],paint,true);
  p.cbox([-3.76,.76,2.05],[-3.20,.84,2.70],U,'wood-walnut',true);
  p.block([-3.70,.84,2.13],[-3.26,.875,2.43],'cushion-burgundy',true);
  for (const x of [-3.68,-3.46])
    p.block([x,.875,2.14],[x+.1875,.90625,2.41],'paper',true);

  // NW slim vertical rolled-chart rack against bow wall north of the door (x in [-3.76, -3.38], z in [-2.35, -1.25]).
  p.cbox([-3.76, 0, -2.35], [-3.38, .66, -1.25], U, 'wood-walnut', true);
  p.carve([-3.70, .14, -2.27], [-3.44, .67, -1.33]);
  for (const [rz, rh, rp] of [[-2.14, .94, 'enamel-cream'], [-1.96, .88, 'paper'], [-1.76, .98, 'enamel-cream'],
    [-1.56, .84, 'table-oak'], [-1.42, .92, 'paper']] as const)
    p.drum(1, [-3.57, .14 + rh / 2, rz], .048, rh / 2, rp, true);

  // North wall 5-layer floor-to-ceiling nautical bookcase neatly framed between x = +-2 wall ribs (x in [-1.92, 1.92]).
  p.cbox([-1.90, 0, -2.78], [1.90, 2.26, -2.20], U, 'wood-walnut', true);
  p.block([-1.92, 0, -2.78], [1.92, .14, -2.18], 'wood-dark', true);
  p.cbox([-1.92, 2.20, -2.78], [1.92, 2.32, -2.16], U, 'wood-dark', true);
  for (let b = 0; b < 4; b++) {
    const bx0 = -1.82 + b * .92, bx1 = bx0 + .84;
    p.block([bx0 + .04, .18, -2.25], [bx0 + .40, .74, -2.19], 'table-oak', false);
    p.block([bx0 + .44, .18, -2.25], [bx1 - .04, .74, -2.19], 'table-oak', false);
    p.drum(2, [bx0 + .36, .48, -2.18], .022, .016, 'marine-brass', false);
    p.drum(2, [bx0 + .48, .48, -2.18], .022, .016, 'marine-brass', false);
    for (const sy of [.82, 1.28, 1.74]) {
      p.carve([bx0, sy, -2.68], [bx1, sy + .38, -2.19]);
      p.block([bx0, sy - .04, -2.68], [bx1, sy, -2.20], 'table-oak', false);
      const spines = ['cushion-burgundy', 'paint-navy', 'machine-olive', 'enamel-cream', 'cargo-blue'];
      for (let k = 0; k < 7; k++) {
        if ((b + k) % 5 === 3) continue;
        const bkX = bx0 + .04 + k * .108;
        const bkH = .24 + ((b * 3 + k) % 4) * .03;
        p.block([bkX, sy, -2.62], [bkX + .075, sy + bkH, -2.28], spines[(b + k) % spines.length], false);
      }
      if (b === 1 && sy === 1.28)
        p.bar([bx0 + .54, sy, -2.44], [bx0 + .72, sy + .26, -2.34], .032, 'cushion-burgundy', false);
      if (b === 2 && sy === .82)
        p.drum(2, [bx0 + .52, sy + .05, -2.40], .04, .16, 'enamel-cream', false);
    }
  }

  // SE wall brass barometer & ship's chronometer plaque (clear of [0, 1.125, 2] spawn & [3, 0, 1.5] chest).
  p.cbox([1.02, 1.46, 2.75], [1.86, 2.02, 2.86], U / 2, 'wood-walnut', true);
  for (const bx of [1.26, 1.62]) {
    p.drum(2, [bx, 1.74, 2.73], .12, .025, 'enamel-cream', true);
    p.ring(2, [bx, 1.74, 2.72], .13, .018, 'marine-brass', true);
  }

  // East wall center recessed heavy steel safe pedestal (preserved intact, clear of [3, 0, +-1.5] chests).
  p.cbox([3.54, 0, -.58], [3.875, .28, .58], U, 'wall-skirt', true);
  p.cbox([3.54, .28, -.56], [3.875, 1.36, .56], U, steel, true);
  p.carve([3.53, .38, -.44], [3.60, 1.26, .44]);
  p.block([3.59, .38, -.44], [3.68, 1.26, .44], 'door-leaf', true);
  for (const rz of [-.48, .48]) for (const ry of [.34, 1.30])
    p.block([3.52, ry, rz - .02], [3.55, ry + .04, rz + .02], rim, false);
  p.drum(0, [3.57, .98, -.18], .085, .025, 'marine-brass', true);
  p.ring(0, [3.54, .80, .14], .14, .024, 'marine-brass', true);
  for (const [dy, dz] of [[.12, 0], [-.07, .11], [-.07, -.11]])
    p.bar([3.54, .80, .14], [3.54, .80 + dy, .14 + dz], .018, 'marine-brass', false);
}

function walkway(p: RoomParts,left:number,right:number,front:number,back:number,alongX:boolean) {
  p.solids.push({min:[left,3.375,front],max:[right,3.5,back]});
  for(const t of [.02,.5,.98]){
    const x=left+(right-left)*t,z=front+(back-front)*t;
    p.block([alongX?left:x-.03,3.29,alongX?z-.03:front],
      [alongX?right:x+.03,3.42,alongX?z+.03:back],'wall-skirt',true);
  }
  const start=alongX?left:front, end=alongX?right:back;
  for(let n=start;n<end;n+=.25) {
    const edge=Math.min(n+.1,end);
    p.block([alongX?n:left,3.375,alongX?front:n],[alongX?edge:right,3.5,alongX?back:edge],steel,false);
  }
}
function guard(p:RoomParts,a:V3,b:V3) {
  const length=Math.hypot(b[0]-a[0],b[2]-a[2]);
  const n=Math.ceil(length/1.5);
  const gap=(Math.floor(n*.65)+.5)*length/n;
  for(let i=0;i<=n;i++) {
    const x=a[0]+(b[0]-a[0])*i/n,z=a[2]+(b[2]-a[2])*i/n;
    p.bar([x,a[1],z],[x,a[1]+.9,z],.05,steel,true);
  }
  for(const h of [.43,.89]){
    const at=(distance:number,drop=0):V3=>[
      a[0]+distance/length*(b[0]-a[0]),a[1]+h-drop,a[2]+distance/length*(b[2]-a[2])];
    const upper=h>.5, paint=upper?rim:steel;
    const left=gap-(upper ? .23 : .18),right=gap+(upper ? .18 : .23);
    const bend=upper ? U : U/2;
    p.bar(at(0),at(left),.05,paint,true);
    p.bar(at(left),at(left+2*U,bend),U,'oxidized-steel',true);
    p.bar(at(left+2*U,bend),at(left+3*U,bend),.65*U,'oxidized-steel',true);
    p.bar(at(right),at(length),.05,paint,true);
    p.bar(at(right-U),at(right),U,'oxidized-steel',true);
    if(!upper)p.bar(at(right-2*U),at(right-U),.65*U,'oxidized-steel',true);
  }
}
export const holdColors=['cargo-blue','retro-coral','machine-olive','safety-yellow'] as const;
export function buildFreightContainer(paint:typeof holdColors[number],opening:boolean) {
  const p=new RoomParts(`hold-${paint}-${opening?'open':'closed'}`);
  const x=-2.4,z=-.975,width=1.95,bottom=.15625,top=2.45,end=2.4,inward=-1;
  const index=holdColors.indexOf(paint);
  // Sills and the landing cones separate the box from the wet deck.
  for(const dx of [.32,2.4,4.48])
    p.cbox([x+dx-.12,0,z+.09],[x+dx+.12,bottom,z+width-.09],U,'wood-walnut',true);
  for(const dx of [.14,4.66])for(const dz of [.14,width-.14]){
    const cx=x+dx,cz=z+dz;
    p.lathe([cx,0,cz],bottom,.13,h=>h<.065?.13:.13-(h-.065)*.65,'marine-brass');
    p.barnacles(cx+.10,0,cz);
    p.spike([cx+.06,.02,cz+.06],[cx+.16,.17,cz+.09],.042,.016,'kelp-olive',false);
    p.cbox([cx-.10,bottom,cz-.10],[cx+.10,top,cz+.10],2*U,paint,true);
    for(const y of [bottom,top-.18]){
      p.rbox([cx-.11,y,cz-.11],[cx+.11,y+.18,cz+.11],U,'worn-steel');
      p.carve([cx-.055,y+.06,cz-.12],[cx+.055,y+.12,cz+.12]);
    }
  }
  p.block([x,bottom,z],[x+4.8,bottom+.12,z+width],dark,true);
  const roof=top-.12;
  p.block([x,roof,z],[x+4.8,roof+.0625,z+width],paint,false);
  p.solids.push({min:[x,snap(roof),z],max:[-x,snap(top),-z]});
  for(let dx=.25;dx<4.6;dx+=.375)
    p.cbox([x+dx,roof+.0625,z+.13],[x+dx+.16,top,z+width-.13],U,paint);
  for(const side of [0,1]){
    const edge=side===0?z:z+width,dir=side===0?1:-1;
    const depth=(a:number,b:number):[number,number]=>side===0?[edge+a,edge+b]:[edge-b,edge-a];
    const [a,b]=depth(.09375,.15625);
    p.block([x+.13,bottom+.12,a],[x+4.67,roof,b],paint,true);
    const [innerA,innerB]=depth(.03125,.09375);
    p.solids.push({min:[x+.13,bottom+.12,innerA],max:[x+4.67,roof,innerB]});
    const [a1,b1]=depth(.03125,.125);
    for(let dx=.25;dx<4.55;dx+=.3125)
      p.cbox([x+dx,bottom+.21,a1],[x+dx+.14,roof-.08,b1],U,paint);
    const [a2,b2]=depth(0,.1875);
    for(const y of [bottom,top-.1875]){
      p.cbox([x+.10,y,a2],[x+4.70,y+.1875,b2],U,paint);
      for(const dx of [.81,2.14,3.88])
        p.chip([x+dx,y,a2],[x+dx+.25,y+.16,b2],0,2,side===1);
    }
    // Turnbuckles cross the end bays against the skin, inside the corner castings.
    for(const dx of [.2,3.8])for(const [low,high] of [[dx,dx+.78],[dx+.78,dx]]){
      const za=edge+dir*.03125, lo:V3=[x+low,bottom+.19,za],hi:V3=[x+high,top-.19,za];
      p.bar(lo,hi,.027,'worn-steel');
      const middle=(t:number):V3=>[lo[0]+(hi[0]-lo[0])*t,lo[1]+(hi[1]-lo[1])*t,za];
      p.spike(middle(.41),middle(.48),.039,.066,'marine-brass');
      p.bar(middle(.48),middle(.57),.056,'worn-steel');
    }
    const [a3,b3]=depth(0,.09375);
    p.cbox([x+1.31,1.72,a3],[x+2.20,2.17,b3],U,'wall-skirt');
    // Four raised identity plates are legible from either aisle face.
    const digits=['0110100100100111','0010011000100111','1110001010001111','1110001011100011'];
    p.relief([x+1.38,1.81,edge+(side===0?U:-2*U)],[x+2.13,2.12,edge+(side===0?2*U:-U)],
      [0,1],(u,v)=>{const col=Math.floor(u/2),row=3-Math.floor(v/2);
        return col<8&&row>=0&&row<4&&digits[col<4?0:index][row*4+col%4]==='1';},'enamel-cream');
  }
  const back=x;
  p.cbox([back,bottom+.12,z+.12],[back+.125,roof,z+width-.12],U,paint,true);
  for(const dz of [.38,.78,1.18,1.58])
    p.block([back,bottom+.18,z+dz],[back+.15625,roof-.1,z+dz+.12],paint,false);
  const doorX=end+inward*.125;
  if(opening){
    p.block([end-.16,bottom,z],[end,top,z+width],paint,false);
    p.carve([end-.17,bottom+.125,z+.15625],[end+.03125,roof,z+width-.15625]);
    for(let n=0;n<8;n++){
      const left=z+.15625+n*.203125;
      p.block([x+.13,bottom+.12,left],[x+4.70,bottom+.15625,left+.1875],n%3?'table-oak':'wood-walnut',false);
    }
    p.cbox([x+.48,.32,z+.24],[x+1.26,.92,z+.93],U,'wood-walnut',true);
    for(const dx of [.55,1.08])
      p.cbox([x+dx,.31,z+.22],[x+dx+.10,.95,z+.95],U,'wall-skirt');
  }
  for(const side of [0,1]){
    const hinge=z+(side===0?.14:width-.14),dir=side===0?1:-1;
    const angle=opening?(side===0?83:47)*Math.PI/180:0;
    const point=(t:number,y:number,offset=0):V3=>[
      doorX+inward*(t*Math.sin(angle)-offset*Math.cos(angle)),y,
      hinge+dir*(t*Math.cos(angle)+offset*Math.sin(angle))];
    // Narrow vertical slices follow the real door angle in both mesh and collision.
    const leaf=width/2-.16, steps=opening?14:1;
    for(let i=0;i<steps;i++){
      const a=point(leaf*i/steps,bottom+.16),b=point(leaf*(i+1)/steps,roof-.04);
      p.block([Math.min(a[0],b[0])-U,a[1],Math.min(a[2],b[2])-U],
        [Math.max(a[0],b[0])+U,b[1],Math.max(a[2],b[2])+U],paint,true);
    }
    p.bar(point(leaf,bottom+.19),point(leaf,roof-.08),.043,dark);
    for(const t of [.20,.59]){
      for(const y of [.41,1.01,1.84,2.18])
        p.bar(point(t-.09,y,.045),point(t+.09,y,.045),.052,'worn-steel');
      p.bar(point(t,bottom+.17,.085),point(t,top-.18,.085),.043,rim);
      for(const y of [.38,top-.21])
        p.bar(point(t-.055,y,.09),point(t+.09,y+.05,.09),.057,'marine-brass');
      p.bar(point(t,1.05,.10),point(t+.17,.95,.12),.038,rim);
    }
  }
  const rollX=x+2.91,rollZ=z+width*.5;
  p.drum(0,[rollX,top+.14,rollZ],.16,.61,index%2?'kelp-olive':'canvas');
  p.solids.push({min:[rollX-.61,top,rollZ-.16],max:[rollX+.61,top+.3,rollZ+.16]});
  for(const dx of [-.37,.37])p.ring(0,[rollX+dx,top+.14,rollZ],.15,.03,dark);
  p.cbox([rollX-.54,top,rollZ],[rollX+.55,top+.06,rollZ+.33],U,'canvas');
  for(const box of p.solids){
    box.min=[Math.max(x,box.min[0]),box.min[1],Math.max(z,box.min[2])];
    box.max=[Math.min(-x,box.max[0]),box.max[1],Math.min(-z,box.max[2])];
  }
  return p;
}

export function holdRandom(seed:number){
  let state=seed>>>0;
  return ()=>{
    state=(state+0x6d2b79f5)>>>0;
    let n=Math.imul(state^(state>>>15),state|1);
    n^=n+Math.imul(n^(n>>>7),n|61);
    return ((n^(n>>>14))>>>0)/0x100000000;
  };
}

export function rollHoldContainers(seed:number){
  const rng=holdRandom(seed),count=Math.floor(rng()*5),slots=[0,1,2,3];
  for(let i=3;i>0;i--){
    const j=Math.floor(rng()*(i+1));
    [slots[i],slots[j]]=[slots[j],slots[i]];
  }
  return slots.slice(0,count).map(i=>({
    color:holdColors[i],open:rng()<.5,x:i%2?3.6:-3.6,z:i<2?-2.025:2.025,turns:i%2?2:0,
  }));
}

export function buildCeilingLamp(broken:boolean){
  const p=new RoomParts(broken?'ceiling-lamp-broken':'ceiling-lamp-intact');
  if(broken){
    ceilingTube(p,0,0,0);
    p.solids.push({min:[-.625,-.20,-.125],max:[.625,0,.125]},{min:[0,-.31,-.03],max:[.28,-.06,.09]});
  } else {
    p.cbox([-.625,-.09,-.16],[.625,0,.16],U,'worn-steel',true);
    for(const x of [-.54,.54])p.block([x-.06,-.20,-.15],[x+.06,-.08,.15],steel,false);
    for(const z of [-.075,.075])p.drum(0,[0,-.14,z],.046,.49,'tube-seafoam');
    p.solids.push({min:[-.60,-.20,-.15],max:[.60,-.08,.15]});
  }
  return p;
}

export const STAIR_UV_LAMP = 'stair-uv-lamp';
export const CEILING_UV_LAMP = 'ceiling-lamp-uv';
const UV_PAINT = 'uv-purple';
export function stairUvLight(at:V3, direction:V3 = [0, -1, 0]):ModelLight {
  return {at,color:UV_PAINT,intensity:2.2,range:4.8,kind:'spot',direction,innerConeDeg:18,outerConeDeg:74};
}

/** Explosion-proof industrial strip UV lamp. Backplate sits at x=0; tube faces +X along Z. */
export function buildStairUvLamp(solid=false){
  const p=new RoomParts(STAIR_UV_LAMP);
  // Compact strip fixture entirely above doorway clear height.
  p.cbox([0,-3*U,-12*U],[1.5*U,3*U,12*U],U,steel,false);
  for(const z of [-10*U,10*U]){
    p.block([0,-3.5*U,z-U],[1.5*U,3.5*U,z+U],'worn-steel',false);
    for(const y of [-2.5*U,2.5*U])p.drum(0,[1.6*U,y,z],.6*U,.5*U,'galvanized-pipe',false);
  }
  for(const s of [-1,1]){
    const z0=s<0?-12*U:9*U, z1=s<0?-9*U:12*U;
    p.cbox([1.5*U,-3*U,z0],[5.2*U,3*U,z1],.5*U,'machine-graphite',false);
    p.drum(2,[3.2*U,0,s*12.5*U],1.1*U,.6*U,'galvanized-pipe',false);
  }
  // Upper deflector hood channels UV scatter downward.
  p.cbox([1.5*U,2*U,-9.5*U],[5.5*U,3.2*U,9.5*U],.5*U,'worn-steel',false);
  p.drum(2,[3.2*U,-.2*U,0],1.5*U,9*U,UV_PAINT,false);
  // Explosion-proof protective cage hoops and front guard rail.
  for(const z of [-6*U,-2*U,2*U,6*U]){
    p.block([1.5*U,-2.6*U,z-.5*U],[5.3*U,-1.8*U,z+.5*U],rim,false);
    p.block([4.6*U,-2.6*U,z-.5*U],[5.4*U,2.2*U,z+.5*U],rim,false);
  }
  p.bar([5.2*U,-1.5*U,-9*U],[5.2*U,-1.5*U,9*U],.45*U,rim,false);
  p.model.lights=[stairUvLight([4.5*U,-2*U,0],[0.24,-0.97,0])];
  p.scatters.push({key:'uv-scatter-wall',pos:[4.2*U,-1.5*U,0]});
  if(solid)p.solids.push({min:[0,-4*U,-13*U],max:[6*U,4*U,13*U]});
  return p;
}

/** Intact twin-tube explosion-proof UV ceiling fixture for V6 safe-room shafts & L0 companionway. */
export function buildCeilingUvLamp(){
  const p=new RoomParts(CEILING_UV_LAMP);
  p.cbox([-.625,-.09,-.16],[.625,0,.16],U,'worn-steel',true);
  for(const x of [-.54,.54]){
    p.block([x-.07,-.20,-.15],[x+.07,-.08,.15],'machine-graphite',false);
    p.drum(0,[x+(x<0?-.09:.09),-.13,0],.032,.025,'galvanized-pipe',false);
  }
  for(const z of [-.075,.075])p.drum(0,[0,-.14,z],.046,.47,UV_PAINT,false);
  for(const x of [-.36,-.12,.12,.36]){
    p.block([x-.016,-.205,-.15],[x+.016,-.185,.15],rim,false);
    for(const z of [-.145,.145])p.block([x-.016,-.205,z-.016],[x+.016,-.08,z+.016],rim,false);
  }
  for(const z of [-.14,.14])p.bar([-.47,-.19,z],[.47,-.19,z],.014,rim,false);
  p.solids.push({min:[-.60,-.20,-.15],max:[.60,-.08,.15]});
  p.model.lights=[stairUvLight([0,-.18,0],[0,-1,0])];
  p.scatters.push({key:'uv-scatter-ceiling',pos:[0,-.18,0]});
  return p;
}

function freight(p: RoomParts) {
  const outerX=7.875-3*U,outerZ=5.875-3*U,innerZ=3.6875;
  for(const s of [-1,1]) {
    if(s<0){
      walkway(p,-outerX,-2.91,-outerZ,-innerZ,true);
      walkway(p,-1.66,outerX,-outerZ,-innerZ,true);
      walkway(p,-2.91,-1.66,-4.80,-innerZ,true);
      walkway(p,-outerX,-5.6875,-innerZ,innerZ,false);
    }else{
      walkway(p,-outerX,outerX,innerZ,outerZ,true);
      walkway(p,5.6875,outerX,-innerZ,innerZ,false);
    }
    if(s<0){
      guard(p,[-5.6875,3.5,s*3.6875],[-2.91,3.5,s*3.6875]);
      guard(p,[-1.66,3.5,s*3.6875],[5.6875,3.5,s*3.6875]);
      for(const [y,paint] of [[3.93,steel],[4.39,rim]] as const)
        p.bar([-2.91,y,-innerZ],[-1.66,y,-innerZ],.05,paint,true);
    } else guard(p,[-5.6875,3.5,s*3.6875],[5.6875,3.5,s*3.6875]);
    guard(p,[s*5.6875,3.5,-3.6875],[s*5.6875,3.5,3.6875]);
    for(const n of [-5,s<0?-3.15:-2.5,0,2.5,5]) p.bar([n,2.65,s*5.87],[n,3.37,s*3.69],.08,steel,true);
  }
  const ladderX=-2.28, ladderZ=-5.80;
  for(const x of [ladderX-.35,ladderX+.35])p.bar([x,.08,ladderZ],[x,4.35,ladderZ],.05,'safety-yellow',true);
  for(let y=.28;y<3.6;y+=.31)p.bar([ladderX-.35,y,ladderZ],[ladderX+.35,y,ladderZ],.045,'safety-yellow',true);
}
export const ENGINE_SERVICE_NORTH = {left:-4.375,right:3.15625,edge:-2.9375} as const;

function engineServiceLadder(p: RoomParts) {
  const {left:end,edge}=ENGINE_SERVICE_NORTH;
  const ladderX = -4.6875, centerZ = -2.21875;
  const stileZ = [centerZ-.4375,centerZ+.4375];
  for(const z of stileZ) {
    p.cbox([ladderX-2*U,0,z-2*U],[ladderX+2*U,4.28125,z+2*U],U,'safety-yellow',true);
    p.cbox([ladderX,3.375,z-2*U],[end+2*U,3.5,z+2*U],U,'door-frame',true);
    p.cbox([ladderX-3*U,0,z-3*U],[ladderX+3*U,2*U,z+3*U],U,'worn-steel',true);
  }
  for(let y=.3125;y<3.5;y+=.3125)
    p.bar([ladderX,y,stileZ[0]],[ladderX,y,stileZ[1]],.049,'safety-yellow',true);

  const railX=end+.0625;
  for(const [lo,hi] of [[edge+.0625,stileZ[0]],[stileZ[1],-1.5625]]) {
    for(const z of [lo,hi])p.block([railX-U,3.5,z-U],[railX+U,4.3125,z+U],'door-frame');
    p.bar([railX,3.90625,lo],[railX,3.90625,hi],U,steel,true);
    p.bar([railX,4.28125,lo],[railX,4.28125,hi],U,rim,true);
  }
}

function engineRoom(p: RoomParts, withAirWalk=false) {
  const olive='machine-olive', brass='marine-brass', copper='copper-pipe', jacket='galvanized-pipe';
  const cylinders=Array.from({length:8},(_,i)=>-3.875+i*.90625);
  p.carve([-4.6,-.09375,-1.96],[3.1,0,1.96]);
  p.cbox([-4.62,-.094,-1.97],[3.09,-.0625,1.97],U,'grime');
  p.cbox([-4.44,-.063,-1.68],[3.06,.29,1.68],.12,dark,true);
  p.cbox([-4.36,.23,-1.48],[3.06,.56,1.48],.14,'worn-steel',true);
  p.cbox([-4.35,.49,-1.37],[3.06,3.46,1.37],.22,olive,true);
  p.cbox([-4.38,3.24,-1.46],[3.07,3.55,1.46],.09,'door-leaf',true);

  for(const [i,x] of cylinders.entries()){
    p.cbox([x-.42,3.51,-.98],[x+.42,3.91,.98],.11,'worn-steel',true);
    p.cbox([x-.42,3.82,-1.03],[x+.42,4.27,1.03],.10,olive,true);
    p.rbox([x-.34,4.22,-.6],[x+.34,4.57,.6],.15,jacket);
    for(const s of [-1,1]){
      const side=(depth:number)=>s*depth;
      const limits=(a:number,b:number)=>s>0?[a,b]:[-b,-a];
      const [base0,base1]=limits(1.39,1.99);
      p.cbox([x-.23,-.0625,base0],[x+.23,.19,base1],.05,dark,true);
      p.lathe([x,.18,side(1.8)],.13,.09,y=>y<.045?.09:.065,brass);
      p.spike([x,.27,side(1.38)],[x,.11,side(1.79)],.145,.065,steel);
      if((i+(s>0?1:0))%3===0){
        p.barnacles(x+.18,0,side(1.83));
        p.spike([x-.16,0,side(1.87)],[x-.08,.23,side(1.9)],.046,.016,'kelp-olive',false);
      }
      const [rib0,rib1]=limits(1.23,1.51);
      p.cbox([x-.45,.51,rib0],[x-.32,3.25,rib1],.045,olive);
      const [hole0,hole1]=limits(.91,1.47);
      p.carve([x-.32,1.05,hole0],[x+.30,2.15,hole1]);
      const [back0,back1]=limits(.89,.96);
      p.block([x-.32,1.05,back0],[x+.3,2.15,back1],dark,false);
      const open=i===(s<0?2:5);
      if(open){
        p.bar([x-.20,1.21,side(1.03)],[x+.16,1.96,side(1.06)],.108,'worn-steel');
        p.drum(2,[x-.16,1.31,side(1.09)],.185,.07,rim);
        p.drum(2,[x-.16,1.31,side(1.16)],.085,.028,dark);
      }else{
        const [plate0,plate1]=limits(1.28,1.42),[lid0,lid1]=limits(1.40,1.49);
        p.cbox([x-.32,1.07,plate0],[x+.30,2.13,plate1],.12,'worn-steel');
        p.rbox([x-.25,1.18,lid0],[x+.23,2.02,lid1],.0625,olive);
        for(const dx of [-.235,.22])for(const y of [1.23,1.99])
          p.drum(2,[x+dx,y,side(1.43)],.042,.035,brass);
      }
      p.bar([x-.18,2.48,side(1.46)],[x-.18,3.42,side(1.46)],.053,copper);
      p.bar([x-.18,3.42,side(1.46)],[x+.12,3.67,side(1.08)],.053,copper);
      p.bar([x+.12,3.67,side(1.08)],[x+.12,4.27,side(.86)],.048,copper);
      p.lathe([x+.12,4.26,side(.86)],.20,.082,y=>y>.135?.08:.054,brass);
      p.bar([x,4.16,side(.96)],[x,4.83,side(1.15)],.13,jacket);
      if(i%2===0){
        p.drum(2,[x+.18,3.06,side(1.48)],.137,.058,brass);
        p.drum(2,[x+.18,3.06,side(1.545)],.095,.022,'enamel-cream');
        p.bar([x+.18,3.06,side(1.57)],[x+.23,3.13,side(1.57)],.018,dark);
      }
    }
  }
  // Flywheel and reduction hub sit low at the west end; the turbo is cantilevered above the east aisle.
  p.drum(0,[-4.49,1.61,0],.32,.43,steel);
  p.ring(0,[-4.76,1.61,0],1.08,.14,brass);
  for(let i=0;i<8;i++){
    const a=i*Math.PI/4;
    p.bar([-4.76,1.61,0],[-4.76,1.61+Math.cos(a)*1.06,Math.sin(a)*1.06],.073,'worn-steel');
  }
  p.drum(0,[-4.78,1.08,-1.23],.27,.13,'worn-steel');
  for(let i=0;i<12;i++){
    const a=i*Math.PI/6,dy=Math.cos(a),dz=Math.sin(a);
    p.bar([-4.81,1.08+.24*dy,-1.23+.24*dz],[-4.81,1.08+.32*dy,-1.23+.32*dz],.052,brass);
  }
  p.model.shapes.push(custom([-4.94,.69,-1.65],[-4.59,1.47,-.84],([,y,z])=>{
    const r=Math.hypot(y-1.08,z+1.23);
    return z<-1.15 && y>1.00 && r>=.32 && r<=.40;
  },'safety-yellow'));
  p.solids.push({min:[-4.94,.39,-1.63],max:[-4.43,2.83,1.22]});
  const solidDrum=(axis:0|1,at:V3,radius:number,half:number,paint:string)=>{
    p.drum(axis,at,radius,half,paint);
    const [x,y,z]=at, dx=axis===0?half:radius, dy=axis===1?half:radius;
    p.solids.push({min:vector([x-dx,y-dy,z-radius],snap),max:vector([x+dx,y+dy,z+radius],snap)});
  };
  p.rbox([2.7,3.35,-.78],[4.78,3.74,.78],.12,olive,true);
  const turboX=4.45,turboY=4.18,turboZ=.05,turboRadius=.61,turboTube=.20;
  p.ring(0,[turboX,turboY,turboZ],turboRadius,turboTube,jacket);
  const casingRadius=turboRadius+turboTube, slice=casingRadius/2;
  const outerWidth=Math.sqrt(casingRadius**2-slice**2);
  for(const [bottom,top,halfWidth] of [
    [-casingRadius,-slice,outerWidth],[-slice,slice,casingRadius],[slice,casingRadius,outerWidth],
  ]){
    p.solids.push({
      min:vector([turboX-turboTube,turboY+bottom,turboZ-halfWidth],snap),
      max:vector([turboX+turboTube,turboY+top,turboZ+halfWidth],snap),
    });
  }
  solidDrum(0,[4.55,4.18,.05],.47,.30,'worn-steel');
  solidDrum(0,[4.87,4.18,.05],.37,.12,steel);
  p.ring(0,[4.97,4.18,.05],.29,.044,rim);
  p.bar([4.42,4.69,.37],[4.40,4.88,1.16],.195,jacket,true);
  p.cbox([-3.62,2.66,-1.49],[-3.03,2.95,-1.375],U,'retro-coral');
  p.relief([-3.58,2.72,-1.52],[-3.08,2.89,-1.48],[0,1],
    (u,v)=>v===0||v===3||u%4===0,'enamel-cream');
  for(const s of [-1,1]){
    const z=s*1.16;
    p.cbox([-3.96,4.56,s<0?-.61:.28],[2.76,4.78,s<0?-.28:.61],.08,olive,true);
    for(const x of [-3.44,-1.63,.18,2]){
      const near=s<0?-.64:.26,far=s<0?-.26:.64;
      p.cbox([x,4.54,near],[x+.095,4.8,far],.045,'worn-steel',true);
      p.bar([x,4.62,s*.45],[x-.14,4.47,s*.81],.085,olive,true);
    }
    solidDrum(0,[0,4.93,z],.224,4.42,jacket);
    for(const x of [-4,-2.22,-.45,1.36,3.18]){
      solidDrum(0,[x,4.93,z],.295,.055,rim);
      for(const d of [.14,.23,.32])solidDrum(0,[x+d,4.93,z],.25,.022,'worn-steel');
    }
    const stackX=s*.78,stackZ=s*.86,base=5.23,height=2.77;
    const endRadius=.34,shaftRadius=.258,lowerCollar=.18,upperCollar=2.62;
    p.bar([stackX,4.93,z],[stackX,5.31,stackZ],.25,jacket,true);
    p.lathe([stackX,base,stackZ],height,endRadius,
      y=>y<lowerCollar||y>upperCollar ? endRadius : shaftRadius,jacket);
    for(const [low,high,radius] of [[0,lowerCollar,endRadius],[lowerCollar,upperCollar,shaftRadius],[upperCollar,height,endRadius]]){
      p.solids.push({min:vector([stackX-radius,base+low,stackZ-radius],snap),
        max:vector([stackX+radius,base+high,stackZ+radius],snap)});
    }
    p.carve([stackX-.2,7.56,stackZ-.2],[stackX+.2,8,stackZ+.2],
      q=>Math.hypot(q[0]-stackX,q[2]-stackZ)<.195);
    for(const y of [5.50,6.36,7.36])solidDrum(1,[stackX,y,stackZ],.32,.055,rim);
    p.drum(0,[-.53,2.42,s*1.55],.086,3.64,copper);
    const vx=s<0?-.80:1.58;
    p.bar([vx,2.42,s*1.55],[vx,2.42,s*1.85],.074,'fire-pipe');
    p.ring(2,[vx,2.42,s*1.87],.206,.04,brass);
    for(const sign of [-1,1])p.bar([vx-.14,2.42-sign*.14,s*1.87],[vx+.14,2.42+sign*.14,s*1.87],.027,brass);

    const joined=withAirWalk&&s<0,inner=s*1.51;
    const {left,right,edge:outer}=joined?ENGINE_SERVICE_NORTH:{left:-4.38,right:3.15,edge:s*2.94};
    walkway(p,left,right,Math.min(inner,outer),Math.max(inner,outer),true);
    if(!joined){
      guard(p,[left,3.5,outer],[-2.94,3.5,outer]);
      guard(p,[-2.07,3.5,outer],[right,3.5,outer]);
    }
    for(const x of [-4,-2.25,-.5,1.25,2.88])p.bar([x,2.63,s*1.40],[x,3.38,s*2.85],.09,steel,true);
    if(joined)engineServiceLadder(p);
    else {
      for(const dx of [-.33,.33])p.bar([-2.5+dx,.15,outer],[-2.5+dx,4.23,outer],.049,'safety-yellow',true);
      for(let y=.3;y<3.62;y+=.30)p.bar([-2.83,y,outer],[-2.17,y,outer],.049,'safety-yellow',true);
    }
  }
  p.drum(0,[-3.46,.30,-2.03],.28,.43,'fire-pipe');
  for(const x of [-3.79,-3.13])p.drum(0,[x,.30,-2.03],.30,.035,steel);
  p.cbox([1.86,3.51,1.66],[2.73,3.97,2.27],.047,'wood-walnut',true);
  for(const x of [1.98,2.61])p.block([x,3.53,1.63],[x+.09,3.99,2.30],'table-oak',false);
  p.bar([-.72,3.56,-2.65],[.09,3.56,-2.37],.058,'oxidized-steel');
  p.cbox([.01,3.52,-2.45],[.27,3.65,-2.20],U,'worn-steel');
  p.carve([.15,3.51,-2.28],[.3,3.67,-2.17]);

  for(const s of [-1,1]){
    const lo=s<0?-5.875:1.0625,hi=s<0?-1.0625:5.875;
    p.cbox([5.22,0,lo],[5.44,1.04,hi],.06,dark,true);
    p.cbox([5.20,.93,lo],[5.47,1.12,hi],.04,'worn-steel',true);
    if(s<0)p.chip([5.20,.93,-3.25],[5.36,1.12,-2.94],2,0,false);
    p.cbox([5.22,2.75,lo],[5.44,2.94,hi],.04,steel,true);
    for(let i=0;i<4;i++){
      const a=lo+(hi-lo)*i/4,b=lo+(hi-lo)*(i+1)/4;
      p.block([5.24,1.1,a],[5.43,2.76,a+.09],steel);
      p.block([5.31,1.1,a+.09],[5.37,2.75,b],'marine-glass');
      const cracks=s<0&&i===2?[[a+.12,2.7,.43,.66],[b-.13,1.48,.29,.37]]:
        s>0&&i===1?[[b-.12,2.54,.28,.39]]:[];
      for(const [z,y,w,h] of cracks)glassChip(p,5.31,5.37,z,y,w,h);
    }
    p.block([5.24,1.10,hi-.10],[5.43,2.78,hi],steel);
  }
  p.cbox([5.22,2.74,-1.13],[5.44,2.94,1.13],.045,steel,true);
  for(const z of [-1.32,0,1.32]){
    p.cbox([6.99,0,z-.62],[7.80,.17,z+.62],.055,dark,true);
    p.cbox([6.90,.14,z-.64],[7.76,.96,z+.64],.095,olive,true);
    p.carve([6.88,.31,z-.46],[7.01,.75,z+.46]);
    for(let k=0;k<4;k++)p.block([6.95,.34+k*.09,z-.41],[7.01,.38+k*.09,z+.41],'worn-steel',false);
    for(let k=0;k<5;k++)p.block([6.82+k*.18,.89,z-.64],[7.01+k*.18,1.01+k*.105,z+.64],steel);
    p.carve([7.16,1.08,z-.54],[7.52,1.48,z+.54]);
    p.block([7.17,1.05,z-.52],[7.51,1.12,z+.52],dark,false);
    for(const d of [-.30,0,.30]){
      p.drum(1,[7.34,1.14,z+d],.126,.043,brass);
      p.drum(1,[7.34,1.19,z+d],.093,.018,'door-leaf');
      p.bar([7.34,1.21,z+d],[7.29,1.21,z+d+.05],.017,'enamel-cream');
    }
    p.bar([6.98,1.02,z+.24],[6.84,1.19,z+.24],.034,rim);
    p.drum(2,[6.84,1.20,z+.24],.06,.09,'retro-coral');
  }
  p.lathe([6.96,0,-2.50],1.08,.23,y=>y<.13?.23:y>.91?.15:.088,brass);
  p.solids.push({min:[6.82,0,-2.65],max:[7.10,1.68,-2.35]});
  p.drum(0,[6.96,1.35,-2.50],.32,.105,brass);
  p.drum(0,[6.84,1.35,-2.50],.258,.027,'enamel-cream');
  for(const s of [-1,1]){
    p.bar([6.83,1.35,-2.5],[6.79,1.62,-2.5+s*.19],.036,'worn-steel');
    p.drum(0,[6.79,1.62,-2.5+s*.19],.061,.063,'wood-walnut');
  }
  p.cbox([6.20,0,2.12],[6.89,.36,2.51],.045,'cargo-blue',true);
  p.cbox([6.18,.33,2.10],[6.91,.42,2.53],U,'worn-steel',true);
  for(const x of [6.42,6.66])p.bar([x,.41,2.32],[x,.54,2.32],U,steel,true);
  p.bar([6.42,.54,2.32],[6.66,.54,2.32],U,steel,true);
  for(const x of [6.31,6.78])p.block([x,.27,2.08],[x+.075,.39,2.13],'marine-brass',false);
}

function glassChip(p:RoomParts,x0:number,x1:number,z:number,y:number,w:number,h:number){
  p.carve([x0,y-h,z-w],[x1,y+h,z+w],([,row,col])=>{
    const v=(row-y)/h,u=(col-z)/w;
    return Math.abs(u+.22*v)<1-Math.abs(v)*.84+[.06,-.12,.10][Math.round(row/U)%3];
  });
}

// A pane fractured back to the rebate. Each column ends at the actual broken
// contour, so its thin collision leaves exactly the same hole as its mesh.
export type Fracture = readonly (readonly [fraction:number,depth:number])[];
export function remainingPane(p:RoomParts,axis:'x'|'z',face:number,left:number,right:number,
  rail:number,hangs:boolean,profile:Fracture,collision?:RoomSolid[],depthTolerance=Infinity) {
  const span=right-left,columns=Math.ceil(span/(2*U));
  const first=p.solids.length;
  let segment=0;
  for(let i=0;i<columns;i++){
    const t=(i+.5)/columns;
    while(t>profile[segment+1][0])segment++;
    const [t0,h0]=profile[segment],[t1,h1]=profile[segment+1];
    const depth=snap(h0+(h1-h0)*(t-t0)/(t1-t0));
    if(depth<=0)continue;
    const a=snap(left+span*i/columns),b=snap(left+span*(i+1)/columns);
    const low=hangs?rail-depth:rail,high=hangs?rail:rail+depth;
    const part=(y:number,top:number,material:string,solid:boolean)=>{
      const min:V3=axis==='x'?[face,y,a]:[a,y,face];
      const max:V3=axis==='x'?[face+2*U,top,b]:[b,top,face+2*U];
      p.block(min,max,material,solid);
    };
    part(low,high,'frost-ice',true);
    // Fresh, milky facets trace only the free fracture edge on both faces.
    part(hangs?low:high-U,hangs?low+U:high,'med-white',false);
  }
  if(collision){
    const along=axis==='x'?2:0;
    const shards=p.solids.slice(first);
    for(let i=0;i<shards.length;){
      const start=shards[i++];
      const min:[number,number,number]=[...start.min],max:[number,number,number]=[...start.max];
      let lo=min[1],hi=max[1];
      while(i<shards.length&&shards[i].min[along]-min[along]<.5&&shards[i].min[along]===max[along]){
        const next=shards[i];
        const bottom=Math.min(lo,next.min[1]),top=Math.max(hi,next.max[1]);
        if(Math.max(min[1],next.min[1])-bottom+top-Math.min(max[1],next.max[1])>depthTolerance)break;
        i++;lo=bottom;hi=top;
        max[along]=next.max[along];
        // Keep the shared depth: extending a fracture would narrow the swim opening.
        min[1]=Math.max(min[1],next.min[1]);max[1]=Math.min(max[1],next.max[1]);
      }
      if(max[1]-min[1]>(depthTolerance===Infinity?3*U:0))collision.push({min,max});
    }
  }
}

// Both bulkheads share one cut. Only the stair side supplies the frame and shards.
const STAIR_WINDOW = { mid:0,width:3.5,sill:.4375,top:3.625,open:true,raw:true };
function stairWindow(p:RoomParts,face:number,collision?:RoomSolid[]) {
  const {sill,top,width}=STAIR_WINDOW, half=width/2, bar=4*U;
  const x=face-6*U;
  for(const y of [sill,top-bar])
    p.block([x,y,-half],[face,y+bar,half],'door-frame',true);
  for(const z of [-half,-.625,.5,half-bar])
    p.block([x,sill+bar,z],[face,top-bar,z+bar],'marine-steel',true);
  collision?.push(...p.solids);
  const lower:Fracture[]=[
    [[0,1.7],[.18,1.42],[.3,.78],[.42,1.02],[.64,.39],[.86,.12],[1,0]],
    [[0,.22],[.18,.34],[.32,.74],[.46,.52],[.68,1.06],[.76,.81],[1,1.58]],
    [[0,1.36],[.17,1.12],[.25,1.22],[.47,.48],[.66,.34],[.8,0],[1,0]],
  ];
  for(const [pane,left] of [-half+bar,-.5,.625].entries()){
    const right=left+1;
    remainingPane(p,'x',face-4*U,left,right,sill+bar,false,lower[pane],collision);
    const topLip:Fracture=[[0,.72],[.10,.46],[.15,.14],[.36,.18],[.62,0],[.85,.08],[.92,.12],[1,.46]];
    const lip=pane===1?topLip.map(([t,h])=>[1-t,h] as const).reverse():topLip;
    remainingPane(p,'x',face-4*U,left,right,top-bar,true,lip,collision);
  }
}

// Wall stations are local metres along each wall. The two cabin side ribs meet
// their overhead beam. End-wall stations leave full bays for fixtures and doors.
const finaleStations={
  'CON-02':{bow:[-1.25,1.25],stern:[-1.25,1.25],port:[-1.25,1.25],starboard:[-1.25,1.25]},
  'CON-04':{bow:[-1.375,1.375],stern:[-1.375,1.375],port:[-.8125,.8125],starboard:[-.8125,.8125]},
  'RM-S01':{bow:[-1.8125],stern:[-2],port:[-1.625],starboard:[-1.625]},
  'RM-S02':{bow:[-1.375],stern:[.75],port:[-1.5],starboard:[-1.5]},
} as const;

export function watertightFrame(style:number){
  const p=new RoomParts('watertight-frame-'+style);
  fittedFrame(p,style,SOCKET_SIZES.A[0],.125,.125+SOCKET_SIZES.A[1],
    (a,b,y,h,back,front)=>[[back-.125,y,a],[front-.125,h,b]]);
  return p;
}

export function buildRoom(id: RoomModuleId, states: Doors, sockets: readonly Socket[] = ROOM_MODULES[id].sockets,
  part: 'full'|'interior'|Side = 'full', shaftX?:number, shellSize?:V3,wear=id==='RM-M01'?1:0,
  doorStyles?:readonly [number,number], shaftRise=4, shipVariant?:ShipVariant, hydrant=false, grid?:DeckGrid,
  openWest=false, collision?: RoomSolid[]) {
  const p = new RoomParts(id), def=ROOM_MODULES[id];
  const [length,nominalHeight,width]=shellSize??(id==='RM-M01'&&!shipVariant?[8,3,6]:def.size);
  const hx=length/2, hz=id==='CON-01'&&!shellSize?(shipVariant?1.625:1.21875):width/2;
  const smallDetail=id==='RM-S03'||id==='RM-S04'||id==='RM-S05';
  const cabin=id==='RM-S01'||id==='RM-S02',hub=id==='CON-02',shaft=id==='CON-04';
  const finale=cabin||hub||shaft;
  const height=grid&&!shaft?(id.startsWith('RM-L')?7.75:3.75):shaft?4:smallDetail||cabin||hub?90*U:part!=='full'&&id==='CON-03'?nominalHeight-.25:nominalHeight;
  const precision=id==='CON-01'||id==='RM-M01';
  const medDetail=id==='RM-M02'||id==='RM-M03'||id==='RM-M04';
  const large=id==='RM-L01'||id==='RM-L03';
  const breachHold=id==='RM-L02', stairsHall=id==='CON-03';
  if(part==='full'||part==='interior'){
  p.auditMark?.('base','floor');
  if(large)heavyDeck(p,hx,hz,undefined,grid);
  else if(breachHold)heavyDeck(p,hx,hz,CARGO_DECK_BREAKS,grid);
  else if(stairsHall)precisionDeck(p,hx,hz,false,undefined,part==='interior'&&shipVariant!=='bottom'?[-2.16,2.24,-.88,.88]:undefined,grid);
  else if(smallDetail||cabin||hub)precisionDeck(p,hx,hz,false,[[-.65,.20,.56,.37],[.58,-.36,.49,.32]],undefined,grid);
  else if(id==='CON-01'){
    const pits=wear===4?[[.75,.28,.70,.44] as const]:wear===5?[[-.67,-.20,.64,.49] as const]:[];
    precisionDeck(p,hx,hz,true,pits);
    for(const sign of [-1,1]){
      const z=sign<0?-hz+4*U:hz-11*U;
      for(const x of [-hx,hx-4*U])p.carve([x,-2*U,z],[x+4*U,0,z+7*U]);
    }
  }else if(precision||medDetail) precisionDeck(p,hx,hz,false,undefined,undefined,grid);
  else if(shaft&&grid)precisionDeck(p,hx,hz,true,[],undefined,grid);
  else if(!shaft)deck(p,id,hx,hz,part==='interior');
  collision?.push(...p.solids);
  if(id==='RM-L02') for(const z of [-2.5,2.5])
    p.block([-4.5,-U,z],[4.5,0,z+3*U],'safety-yellow',false);
  p.auditMark?.('base','ceiling');
  if(large)heavyCeiling(p,hx,hz,grid?height:id==='RM-L01'?6:6.5,id==='RM-L03');
  else if(breachHold)heavyCeiling(p,hx,hz,grid?height:6,false,part==='interior'?shaftX:undefined);
  else if(stairsHall)precisionCeiling(p,hx,hz,grid?height:shipVariant?3.5:height,ceilingTube,wear,{
    topY:4,hole:part==='interior'&&shipVariant!=='top'?[-2.16,2.50,-.88,.88]:undefined,noLamp:true,inset:4*U,bevelEast:true,
    grilleOnly:openWest,collisionWithoutFittings:collision,
  });
  else if(hub)p.block([-hx+4*U,height,-hz+4*U],[hx-4*U,4,hz-4*U],'door-frame');
  else if(medDetail||smallDetail||cabin) precisionCeiling(p,hx,hz,height,ceilingTube,wear,{
    topY:4,noLamp:true,inset:4*U,beamStations:cabin?finaleStations[id].port:undefined});
  else if(id==='CON-01')corridorCeiling(p,hx,hz,!!shipVariant);
  else if(precision) precisionCeiling(p,hx,hz,height,ceilingTube,wear,shipVariant?{topY:4,noLamp:true,inset:4*U}:undefined);
  else if(!shaft)p.block([-hx,height,-hz],[hx,height+.125,hz],'wall-rib');
  }
  for(const side of ['bow','stern','port','starboard'] as const) {
    if(part!=='full' && part!==side) continue;
    const end=side==='bow'||side==='stern', positive=side==='stern'||side==='starboard';
    const sideIndex={bow:0,stern:1,port:2,starboard:3}[side];
    const doors:Opening[]=sockets.filter(s=>s.side===side).map(s=>{
      const mid=s.pos[end?2:0], [w,h]=SOCKET_SIZES[s.type];
      const fallbackStyle=[2,0,3,1][(wear+sideIndex+Math.abs(Math.round(mid/U)))%4];
      const frameStyle=finale?(doorStyles?.[0]??(wear+sideIndex)%8):large&&s.type==='B'?doorStyles?.[mid<0?0:1]
        :breachHold&&s.type==='B'?(doorStyles?.[mid<0?0:1]??fallbackStyle)
        :stairsHall||medDetail||smallDetail?(doorStyles?.[0]??fallbackStyle)
        :undefined;
      if(shipVariant)return {mid,width:s.width??(2*snap(w/2)+10*U),sill:0,top:snap(s.pos[1]+h)+5*U,
        open:states[`${side}:${mid}`]==='open',raw:true};
      return {mid,width:w,sill:s.pos[1],top:s.pos[1]+h,open:states[`${side}:${mid}`]==='open',frameStyle};
    }).filter(d=>part==='full'||d.open);
    if(part!=='full' && id==='RM-L02' && side==='starboard')
      doors.push({mid:0,width:1.6,sill:4.125,top:shipVariant?6.34375:height,open:true,raw:true});
    if(stairsHall && shipVariant==='middle' && side==='stern'){
      doors.push(STAIR_WINDOW);
      stairWindow(p,hx,collision);
    }
    const wallStart=p.solids.length;
    if(id==='RM-L03' && side==='bow' && shipVariant){
      doors.push({...STAIR_WINDOW,sill:4+STAIR_WINDOW.sill,top:4+STAIR_WINDOW.top});
    }else if(id==='RM-L03' && side==='bow'){
      doors.push({mid:0,width:3.5,sill:3.7,top:5.65,open:true});
      p.block([-hx,3.7,-1.75],[-hx+.125,5.65,1.75],'marine-glass',false);
      glassChip(p,-hx,-hx+.125,-1.48,5.45,.26,.48);
      glassChip(p,-hx,-hx+.125,.17,4.11,.42,.31);
      glassChip(p,-hx,-hx+.125,1.43,5.58,.24,.33);
      for(const z of [-1.75,-.65,.65,1.68])p.block([-hx,3.7,z],[-hx+.19,5.65,z+.07],steel);
      p.solids.push({min:[-hx,3.7,-1.75],max:[-hx+.125,5.65,1.75]});
    }
    const face=(positive?1:-1)*(end?hx:hz);
    if(finale){
      const junctionBlind=hub&&!doors.some(d=>d.open);
      const impacts=WALL_IMPACTS[id].filter(([s])=>s===side);
      const damage=(a:number,y:number)=>!nearOpenDoor(doors,a,y)&&impacts.some(([,x,b,w,h,shape])=>
        Math.abs(a-x)<w&&Math.abs(y-b)<h&&impactDepth(shape,(a-x)/w,(y-b)/h)>=PRECISION_IMPACT_EDGE);
      finishedPrecisionWall(p,side,face,end?hz:hx,4,doors,false,wear,damage,
        ()=>shaft?shaftRise-.125:junctionBlind||end?height:height-14*U,
        hub?junctionRibStations(end,positive):finaleStations[id][side]);
      if(hub)junctionWall(p,side,doors.some(d=>d.open),!shipVariant||hydrant);
      if(shaft)shaftWallLanding(p,side);
      const wetFoot:readonly [number,number]|undefined=
        hub&&side==='starboard'&&junctionBlind?[.38,1.59]:
        shaft&&side==='starboard'?[-.48,1.62]:
        id==='RM-S01'&&side==='port'?[.79,-2.61]:
        id==='RM-S02'&&side==='bow'?[-1.58,-2.25]:undefined;
      if(wetFoot){
        const [x,z]=wetFoot;
        p.auditMark?.('facility',`${side} bilge growth`);
        silt(p,x,z,.15,.13);
        p.barnacles(x+.10,0,z-.03);
        kelp(p,x,z,shaft?.31:.39,0,false);
      }
    }else if(id==='CON-01'){
      const half=end?hz:hx;
      precisionWall(p,side,face,half,galleryHeight,doors,false,wear,undefined,undefined,[]);
      if(!end){
        const impacts:Impact[]=wear===3?[['port',-.8,1.6,.42,.33,'scrape']]:
          wear===5?[['starboard',.58,.86,.5,.38,'chip']]:[];
        const stains:Stain[]=wear===1?[['port',1.12,.71,.32,.42,'gray']]:
          wear===2?[['starboard',-1.06,1.47,.27,.55,'brown']]:[];
        precisionPatina(p,id,side,face,half,doors,impacts,stains);
        if(hydrant&&side==='port')p.translated([0,0,-(hz-1.21875)],corridorHydrant);
        if(wear===5&&side==='starboard')kelp(p,-1.10,hz-.34,.31,0,false);
      }
    }else if(precision){
      const impacts=IMPACTS[id].filter(([wallSide])=>wallSide===side);
      finishedPrecisionWall(p,side,face,end?hz:hx,height,doors,true,wear,impacts.length?(along,y)=>
        !nearOpenDoor(doors,along,y) && impacts.some(([,a,b,w,h,shape])=>
          Math.abs(along-a)<=w && Math.abs(y-b)<=h &&
          impactDepth(shape,(along-a)/w,(y-b)/h)>=PRECISION_IMPACT_EDGE):undefined);
      if(id==='RM-M01'&&!end){
        const x=positive?2.75:-2.11,z=face+(positive?-1:1)*.23;
        silt(p,x,z,.52,.19);
        kelp(p,x+.24,z,.37);
        p.barnacles(x,.03,z);
      }
    }else if(medDetail||smallDetail){
      const hits=smallDetail?SMALL_IMPACTS[id]:MEDIUM_IMPACTS[id];
      const impacts=hits.filter(([wallSide])=>wallSide===side);
      const damage=impacts.length?(along:number,y:number)=>!nearOpenDoor(doors,along,y)&&impacts.some(([,a,b,w,h,shape])=>
        Math.abs(along-a)<=w&&Math.abs(y-b)<=h&&impactDepth(shape,(along-a)/w,(y-b)/h)>=PRECISION_IMPACT_EDGE):undefined;
      // Side ribs and roof beams share the same span-derived stations (including the 8 m sickbay).
      finishedPrecisionWall(p,side,face,end?hz:hx,4,doors,false,wear,damage,
        ()=>end?height:height-14*U);
      if(smallDetail && side==='bow'){
        const z=hz-.46,x=-hx+.25;
        silt(p,x,z,.23,.14); kelp(p,x+.05,z-.20,.31,0,false); p.barnacles(x,0,z);
      }
      if(!end){
        const z=face+(positive?-1:1)*.24;
        if(id==='RM-M02'&&!positive){
          silt(p,-2.95,z,.38,.16);
          kelp(p,-2.75,z,.34,0,false);
          p.barnacles(-3.12,.03,z);
        }else if(id==='RM-M03'&&positive){
          silt(p,1.72,z,.36,.15);
          kelp(p,1.88,z,.32,0,false);
          p.barnacles(1.60,.03,z);
        }else if(id==='RM-M04'&&positive){
          silt(p,2.18,z,.34,.15);
          kelp(p,2.35,z,.35,0,false);
          p.barnacles(2.18,.03,z);
        }
      }
    }else if(stairsHall){
      const impacts=IMPACTS['CON-03'].filter(([wallSide])=>wallSide===side);
      const damage=impacts.length?(along:number,y:number)=>!nearOpenDoor(doors,along,y)&&impacts.some(([,a,b,w,h,shape])=>
        Math.abs(along-a)<=w&&Math.abs(y-b)<=h&&impactDepth(shape,(along-a)/w,(y-b)/h)>=PRECISION_IMPACT_EDGE):undefined;
      finishedPrecisionWall(p,side,face,end?hz:hx,4,doors,false,wear,damage,r=>{
        if(!end && side==='starboard' && Math.abs(r-2)<5*U)return height+8*U;
        return !end&&Math.abs(Math.abs(r)-2)<5*U?height-.44:height;
      });
    }else if(large){
      const low:Impact=id==='RM-L01'?['port',-2,1.28,.8,.54,'chip']:['starboard',2,1.28,.8,.54,'chip'];
      const impacts=[low,...upperImpacts[id]].filter(([s])=>s===side);
      const damage=(a:number,y:number)=>!nearOpenDoor(doors,a,y)&&impacts.some(([,x,b,w,h,shape])=>
        Math.abs(a-x)<w&&Math.abs(y-b)<h&&impactDepth(shape,(a-x)/w,(y-b)/h)>PRECISION_IMPACT_EDGE);
      heavyWall(p,side,face,end?hz:hx,doors,damage,grid?height:undefined);
      precisionPatina(p,id,side,face,end?hz:hx,doors,impacts);
    }else if(breachHold){
      const impacts=IMPACTS['RM-L02'].filter(([s])=>s===side);
      const damage=(a:number,y:number)=>!nearOpenDoor(doors,a,y)&&impacts.some(([,x,b,w,h,shape])=>
        Math.abs(a-x)<w&&Math.abs(y-b)<h&&impactDepth(shape,(a-x)/w,(y-b)/h)>PRECISION_IMPACT_EDGE);
      heavyWall(p,side,face,end?hz:hx,doors,damage,grid?height:undefined);
      precisionPatina(p,'RM-L02',side,face,end?hz:hx,doors,impacts);
    }
    else wall(p,side,face,end?hz:hx,height,doors,id);
    if(id==='CON-01' && !end && doors.some(d=>d.open)) {
      // Short side throat joins the 2.2 m clear corridor to its 4 m grid socket.
      const lo=positive?hz:-2,hi=positive?2:-hz;
      p.block([-.8125,-.125,lo],[.8125,.125,hi],steel);
      p.block([-.8125,2.3125,lo],[.8125,2.4375,hi],steel);
      for(const x of [-.9375,.8125]) p.block([x,0,lo],[x+.125,2.4375,hi],steel);
    }
    collision?.push(...p.solids.slice(wallStart));
  }
  if(part!=='interior' && part!=='full') return p;
  if (id==='CON-01')return p;
  else if(id==='RM-M01')mess(p,hx,hz);
  else if(id==='RM-L02'){
    cargo(p,shaftX,!!shipVariant);

  }
  else if(id==='CON-03'){
    if(shipVariant!=='top')stairs(p,height,shipVariant,openWest,collision);
    if(shipVariant==='middle'||shipVariant==='top'){
      stairOpeningRail(p,shipVariant==='middle',collision);
    }
  }
  else if(shaft&&grid)shaftLadder(p,shaftRise,true,true);
  else if(shaft)shaftInterior(p,shaftRise,!!shipVariant);
  else if(id==='RM-L01' && shipVariant)return p; // Its B1 grating is installed with the deck.
  else if(id==='RM-S04')electrical(p,height,!!grid);
  else if(id==='RM-S01')quarters(p,height,!!grid);
  else if(id==='RM-S03')sickbay(p,height);
  else if(id==='RM-M02')freezer(p,height);
  else if(id==='RM-L03')engineRoom(p,shipVariant==='ship');
  else ({'CON-02':junction,'RM-S02':rigging,
    'RM-S05':stash,'RM-M03':workshop,
    'RM-M04':chartRoom,'RM-L01':freight})[id](p);
  return p;
}

export const LAB_ORIGIN: V3 = [400,-28,0];
// First-person inspection stops in lab coordinates. Angles are derived from the sight line.
export const LAB_VIEWS: readonly {eye:V3; look:V3}[] = [
  {eye:[-1.35,1.35,-.46],look:[2.4,1.62,.22]},
  {eye:[8.9,1.28,-2.14],look:[5.8,1.67,.76]},
  {eye:[13.24,1.36,1.38],look:[11.55,1.24,-2.30]},
  {eye:[-9,1.47,1.83],look:[-5.7,1.08,-.67]},
  {eye:[-12.2,2.45,-.85],look:[-18.3,1.7,-5.35]},
];
export const LAB_ROOMS: readonly {id:SampleRoom; offset:V3; doors:Doors}[] = [
  {id:'CON-01',offset:[0,0,0],doors:{'bow:0':'open','stern:0':'open'}},
  {id:'CON-03',offset:[6,0,0],doors:{'bow:0':'open','stern:0':'open'}},
  {id:'RM-S01',offset:[12,0,0],doors:{'bow:0':'open'}},
  {id:'RM-M01',offset:[-6,0,0],doors:{'bow:0':'open','stern:0':'open'}},
  {id:'RM-L02',offset:[-18,0,-4],doors:{'stern:4':'open'}},
];

function stairOpeningRail(p:RoomParts,middle:boolean,collision?:RoomSolid[]){
  const x0=snap(-2.16),x1=snap(2.24),z0=snap(-.88),z1=snap(.88);
  const westGapEnd=snap(-.96);
  collision?.push(
    {min:[x0-2*U,-4*U,z0],max:[x0,0,z1]},
    {min:[x1,-4*U,z0],max:[x1+2*U,1.0625,z1]},
  );
  // The west end is the exit from the flight below. Keep its channel flush.
  p.block([x0-2*U,-4*U,z0],[x0,0,z1],steel);
  for(const z of [z0-2*U,z1]){
    const short=middle && z===z1, end=short?westGapEnd:x1+2*U;
    collision?.push({min:[x0,-4*U,z],max:[short?end:westGapEnd,.125,z+2*U]});
    if(!short)collision?.push({min:[westGapEnd,-4*U,z],max:[end,1.0625,z+2*U]});
    p.block([x0,-4*U,z],[end,0,z+2*U],steel);
    p.block([x0,0,z],[end,.125,z+U],'safety-yellow');
    if(!short){
      for(const x of [westGapEnd,x0+1.5,x1-1.5,x1])p.block([x,0,z],[x+2*U,1.0625,z+2*U],steel);
      for(const h of [.5,1])p.block([westGapEnd,h,z],[end,h+2*U,z+2*U],rim);
    }
    if(middle)for(let x=x0+.125;x+.125<end;x+=.375)
      p.block([x,0,z],[x+.125,.125,z+U],'console-ink',false);
  }
  p.block([x1,-4*U,z0],[x1+2*U,0,z1],steel);
  p.block([x1,0,z0],[x1+U,.125,z1],'safety-yellow');
  if(middle){
    p.block([x1,0,z1-2*U],[x1+2*U,1.0625,z1],steel);
    for(let z=z0+.125;z+.125<z1;z+=.375)
      p.block([x1,0,z],[x1+U,.125,z+.125],'console-ink',false);
  }
  for(const h of [.5,1])p.block([x1,h,z0],[x1+2*U,h+2*U,z1],rim);
}

export function labReducer(ship=false) {
  const p=new RoomParts(ship?'ship-reducer':'reducer'), a=snap(SOCKET_SIZES.A[0]/2), b=snap(SOCKET_SIZES.B[0]/2);
  const topA=snap(.125+SOCKET_SIZES.A[1]), topB=.125+SOCKET_SIZES.B[1];
  if(ship){
    // The A frame owns the inner 5U jamb and lintel. On the wide side
    // fill only the annulus beyond that frame, up to the wide socket cut.
    const inner=a+5*U, outer=b+5*U, lintel=topA+5*U, head=snap(topB)+5*U;
    for(const z of [-outer,inner])p.block([-.125,0,z],[0,lintel,z+outer-inner],steel);
    p.block([-.125,lintel,-outer],[0,head,outer],steel);
    for(const z of [-(inner+outer)/2,(inner+outer)/2]){
      for(const y of [.1875,.625,1.125,1.625,2.125])for(const x of [-.125+U/2,-U/2])
        p.drum(0,[x,y,z],U,U/2,'worn-steel',false);
    }
    for(const z of [-.75,-.25,.25,.75])for(const x of [-.125+U/2,-U/2])
      p.drum(0,[x,head-2*U,z],U,U/2,'worn-steel',false);
    return p;
  }
  const face=0;
  for(const z of [-b,a]) p.block([-.125,.125,z],[face,topA,z+b-a],steel);
  p.block([-.125,topA,-b],[face,topB,b],steel);
  return p;
}
