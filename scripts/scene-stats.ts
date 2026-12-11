// 全场景的规模，对照 docs/performance.md 的预算：三角数 < 50 万、draw call < 300 / 帧、局部光源（引擎上限 256）。不开浏览器。
// 用法：node scripts/scene-stats.ts
// 这里算的是「全部都画」的上界：沉船和大厅相隔 400 米，永远不会同时入画；潜水时相机远裁剪面贴着雾的尽头
// （config.ts 的 CULLING），实际一帧画到的比这里少得多。draw call 按子网格数算，不是引擎实测。
import { CONTRACT_ORDER, type ContainerKind, type ContractId } from '../src/data/config.ts';
import { WRECK_DECALS } from '../src/data/decals.ts';
import { CONTAINER_MODELS, GAME_MESHES, anglerMeshKey, containerMeshKey, itemMeshKey, toolMeshKey, BOAT_MESH, HAND_MESH } from '../src/data/game-models.ts';
import { LOBBY_MOUNTS } from '../src/data/lobby-layout.ts';
import { sub, subDetail } from '../src/data/freighter-model.ts';
import { HUB_CHUNKS } from '../src/data/hub-model.ts';
import { ITEMS } from '../src/data/config.ts';
import { SHIP_CHUNKS, shipModel } from '../src/data/ship-model.ts';
import { createDive } from '../src/logic/dive.ts';
import { ITEM_AURA } from '../src/logic/placement.ts';
import { meshVoxels } from '../src/logic/voxel-mesh.ts';
import { voxelize, voxelizeModel } from '../src/logic/voxelize.ts';

interface Cost { tris: number; draws: number }
const measure = (mesh: ReturnType<typeof meshVoxels>): Cost => {
  const groups = Object.values(mesh.groups).filter(g => g.length);
  return { tris: groups.reduce((n, g) => n + g.length, 0) / 3, draws: groups.length };
};
const add = (a: Cost, b: Cost, times = 1): Cost => ({ tris: a.tris + b.tris * times, draws: a.draws + b.draws * times });
const zero: Cost = { tris: 0, draws: 0 };

if(process.argv.includes('--room-lab=2.5f')){
  const {default:preview,finaleInspectionLayout}=await import('../assets/freighter-preview.pack.ts');
  const {freighterPack}=await import('../assets/room-lab.pack.ts');
  const {ROOM_MODULES}=await import('../src/data/room-modules.ts');
  const {watertightFrame}=await import('../src/data/room-models.ts');
  type Vec=readonly [number,number,number];
  type Bounds={min:Vec;max:Vec};
  const {rooms,pieces,views}=finaleInspectionLayout(4);
  function rotate([x,y,z]:Vec,turns:number):Vec{
    for(let i=0;i<(turns+4)%4;i++)[x,z]=[-z,x];
    return [x,y,z];
  }
  function valid(key:string,boxes:Bounds[]){
    for(const {min,max} of boxes)if(min.some((v,i)=>!Number.isFinite(max[i]-v)||max[i]<=v))
      throw new Error(key+' degenerate collider '+min+' .. '+max);
  }
  for(const piece of pieces)valid(piece.key,piece.parts().solids);
  for(let i=0;i<8;i++)valid('frame '+i,watertightFrame(i).solids);
  const hits=(b:Bounds,min:Vec,max:Vec)=>min.every((v,i)=>v<b.max[i]&&max[i]>b.min[i]);
  function width(boxes:Bounds[],axis:0|2,from:number,to:number,center:number,half:number,bottom:number,top:number){
    let narrowest=2*half;
    const cross=axis===0?2:0;
    for(let s=from+1/64;s<to;s+=1/32){
      let left=-half,right=half;
      for(const b of boxes){
        if(b.max[1]<=bottom||b.min[1]>=top||b.max[axis]<=s||b.min[axis]>=s)continue;
        if(b.max[cross]<=center)left=Math.max(left,b.max[cross]);
        else if(b.min[cross]>=center)right=Math.min(right,b.min[cross]);
        else return 0;
      }
      narrowest=Math.min(narrowest,right-left);
    }
    return narrowest;
  }
  const errors:string[]=[];
  const worldBoxes:Bounds[]=[];
  const bounds=(a:Vec,b:Vec):Bounds=>({min:[Math.min(a[0],b[0]),Math.min(a[1],b[1]),Math.min(a[2],b[2])],
    max:[Math.max(a[0],b[0]),Math.max(a[1],b[1]),Math.max(a[2],b[2])]});
  for(const room of rooms){
    const boxes:Bounds[]=[];
    let tris=0,glow=0,lights=0;
    for(const piece of room.pieces){
      const part=piece.parts(),mesh=meshVoxels(voxelizeModel(part.model));
      tris+=measure(mesh).tris;glow+=mesh.groups.glow.length/3;lights+=part.model.lights?.length??0;
      const world=(v:Vec):Vec=>{
        const [x,y,z]=rotate(v,piece.turns);
        return [x+piece.pos[0],y+piece.pos[1],z+piece.pos[2]];
      };
      const local=([x,y,z]:Vec)=>rotate([x-room.pos[0],y-room.pos[1],z-room.pos[2]],-room.turns);
      for(const b of part.solids){
        const a=world(b.min),c=world(b.max);
        worldBoxes.push(bounds(a,c));boxes.push(bounds(local(a),local(c)));
      }
    }
    const id=room.id;
    const def=ROOM_MODULES[id];
    const isShaft=id==='CON-04',hub=id==='CON-02';
    for(const {pos:[x,y,z]} of def.chests){
      // Connection modules reserve the small tool crate, including its two rope handles.
      const [rx,h,rz]=hub||isShaft?[.373,.366,.222]:[.48,.74,.32];
      if(boxes.some(b=>hits(b,[x-rx,y+.001,z-rz],[x+rx,y+h,z+rz])))errors.push(id+' obstructed chest '+[x,y,z]);
    }
    const span=hub?Math.min(width(boxes,0,-1.43,1.43,0,2,.125,2.15),width(boxes,2,-1.43,1.43,0,2,.125,2.15)):
      isShaft?Math.min(width(boxes,0,-.42,.42,0,2,-1/32,0),width(boxes,2,-.42,.42,0,2,-1/32,0)):
      width(boxes,0,-1.68,1.05,0,3,.125,2.15);
    if(span<(hub?2.55:isShaft?.95:id==='RM-S01'?1.85:1.8))errors.push(id+' insufficient width '+span);
    if(isShaft){
      const throat=width(boxes,2,-1.23,-1.095,0,2,-.125,1);
      if(throat<1)errors.push(id+' obstructed ladder opening '+throat);
      console.log(id,'ladder opening',throat.toFixed(3)+' m');
    }
    if(!hub&&!isShaft&&boxes.some(b=>hits(b,[-1.75,.125,-.80],[-.35,2.20,.80])))errors.push(id+' obstructed vestibule');
    if(glow||lights)errors.push(id+' static light');
    console.log(id,room.pos,tris+' tris',glow+' glow tris',lights+' lights',boxes.length+' colliders',isShaft?'bore':'aisle',span.toFixed(3)+' m');
  }
  for(const [i,{eye}] of views.entries())if(worldBoxes.some(b=>eye.every((v,j)=>v>b.min[j]&&v<b.max[j])))errors.push('camera '+(i+1)+' embedded');
  console.log('Seed 4:',pieces.filter(p=>p.opened!==undefined||p.key.includes('frame')||p.key.includes('lamp')).map(p=>p.key).join(' '),'| invalid colliders: 0');
  for(const [name,pack] of [['rooms-junctions',freighterPack('junctions')],['rooms-small',freighterPack('small')],['freighter-preview',preview]] as const){
    const start=performance.now(),result=await pack.build!({} as never);
    if(!result.ok)throw result.error;
    const ms=Math.round(performance.now()-start);
    console.log(name,ms+' ms');
    if(ms>=8000)errors.push(name+' exceeds 8 s');
  }
  if(errors.length)throw new Error(errors.join('\n'));
  process.exit(0);
}

if(process.argv.includes('--room-lab=2.5b')){
  const {default:preview,heavyInspectionLayout}=await import('../assets/freighter-preview.pack.ts');
  const {freighterPack}=await import('../assets/room-lab.pack.ts');
  const seed=4, {pieces}=heavyInspectionLayout(seed);
  console.log('seed',seed,pieces.filter(p=>p.key.startsWith('hold-')||p.key.startsWith('ceiling-lamp')).map(p=>p.key).join(' '));
  for(const id of ['rm-l01','rm-l03']){
    const roomX=id==='rm-l01'?-8:8;
    const mounted=pieces.filter(p=>p.key.startsWith(id+'/') ||
      ((p.key.startsWith('hold-')||p.key.startsWith('ceiling-lamp'))&&Math.sign(p.pos[0])===Math.sign(roomX)));
    const parts=mounted.map(p=>p.parts());
    let triangles=0,glow=0,lights=0;
    for(const room of parts){
      const mesh=meshVoxels(voxelizeModel(room.model));
      triangles+=measure(mesh).tris;
      glow+=mesh.groups.glow.length/3;
      lights+=room.model.lights?.length??0;
    }
    const boxes=parts.flatMap((part,i)=>part.solids.map(({min,max})=>{
      const {pos,turns}=mounted[i],x=pos[0]-roomX,y=pos[1]+25,z=pos[2];
      return {min:[x+(turns===2?-max[0]:min[0]),y+min[1],z+(turns===2?-max[2]:min[2])],
        max:[x+(turns===2?-min[0]:max[0]),y+max[1],z+(turns===2?-min[2]:max[2])]};
    })).filter(b=>b.max[1]>.125&&b.min[1]<2);
    // Sweep each arm of the cross, or all four legs of the engine loop, in local metres.
    function clearance(axis:0|2,from:number,to:number,center:number){
      const across=axis===0?2:0;
      let least=Infinity;
      for(let s=from+1/64;s<to;s+=1/32){
        let left=across===0?-8:-6,right=-left;
        for(const b of boxes){
          if(b.min[axis]>=s||b.max[axis]<=s)continue;
          if(b.max[across]<=center)left=Math.max(left,b.max[across]);
          else if(b.min[across]>=center)right=Math.min(right,b.min[across]);
          else return 0;
        }
        least=Math.min(least,right-left);
      }
      return least;
    }
    const widths=id==='rm-l01'?[clearance(0,-7.5,7.5,0),clearance(2,-5.5,5.5,0)]:
      [clearance(0,-5,3.1,-3.7),clearance(0,-5,3.1,3.7),clearance(2,-2,2,-6.35),clearance(2,-2,2,4.15)];
    console.log(`${id.toUpperCase()}\t${triangles} tris\t${glow} glow tris\t${lights} lights\t${Math.min(...widths)} m min (${widths.join(', ')})`);
  }
  for(const [name,pack] of [['rooms-freight',freighterPack('freight')],['rooms-engine',freighterPack('engine')],['freighter-preview',preview]] as const){
    const start=performance.now(),result=await pack.build!({} as never);
    if(!result.ok)throw result.error;
    console.log(`${name}\t${Math.round(performance.now()-start)} ms`);
  }
  process.exit(0);
}

const smallLab=process.argv.includes('--room-lab=2.5e');
if(smallLab||process.argv.includes('--room-lab=2.5d')){
  const {default:preview,mediumInspectionLayout,smallInspectionLayout,smallLabCenters}=await import('../assets/freighter-preview.pack.ts');
  const {freighterPack}=await import('../assets/room-lab.pack.ts');
  const {ROOM_MODULES}=await import('../src/data/room-modules.ts');
  const seed=4, {pieces,views}=smallLab?smallInspectionLayout(seed):mediumInspectionLayout(seed);
  if(smallLab)for(const piece of pieces)for(const [i,{min,max}] of piece.parts().solids.entries()){
    if(min.some((n,axis)=>!Number.isFinite(max[axis]-n)||max[axis]<=n))
      throw new Error(`${piece.key} collider ${i} has invalid bounds: ${min} .. ${max}`);
  }
  console.log('seed',seed,pieces.filter(p=>p.key.startsWith('ceiling-lamp')||p.key.includes('-frames-')||p.key.startsWith('inspection-door')).map(p=>p.key).join(' '));
  const rot=(v:readonly [number,number,number],t:number):[number,number,number]=>{
    let [x,y,z]=v;
    for(let i=0;i<t;i++) [x,z]=[-z,x];
    return [x,y,z];
  };
  const rooms=smallLab?(['rm-s03','rm-s04','rm-s05'] as const).map((id,i)=>({
    id,origin:[smallLabCenters[i],-25,0] as const,turns:0,halfX:i===0?4:2,halfZ:i===2?2:3,
    lampMatch:(p:{pos:readonly [number,number,number]})=>Math.abs(p.pos[0]-smallLabCenters[i])<(i===0?4:2),
    checks:[[0,i===0?-3.68:-1.68,i===0?3.68:i===2?.30:1.68,0]] as const,
  })):[
    {id:'rm-m02',origin:[-8,-25,0] as const,turns:2,halfX:4,halfZ:3,lampMatch:(p:{pos:readonly [number,number,number]})=>p.pos[0]<-4,
      checks:[[0,-3.2,3.2,.45],[2,-2.2,2.2,2.75],[2,-1.8,1.5,-2.95]] as const},
    {id:'rm-m03',origin:[0,-25,0] as const,turns:0,halfX:4,halfZ:3,lampMatch:(p:{pos:readonly [number,number,number]})=>p.pos[0]>-4&&p.pos[2]>-3,
      checks:[[0,-3.4,3.4,0],[2,-2.65,.30,0],[2,-2.2,2.2,2.75]] as const},
    {id:'rm-m04',origin:[0,-25,-7] as const,turns:3,halfX:4,halfZ:3,lampMatch:(p:{pos:readonly [number,number,number]})=>p.pos[2]<-3,
      checks:[[0,-3.3,-1.0,0],[0,-1.3,3.20,-1.13],[2,-1.2,2.10,-.60]] as const},
  ] as const;
  for(const room of rooms){
    const mounted=pieces.filter(p=>p.key.startsWith(room.id+'/')||(p.key.startsWith('ceiling-lamp')&&room.lampMatch(p)));
    const parts=mounted.map(p=>p.parts());
    let triangles=0,glow=0,lights=0;
    for(const part of parts){
      const mesh=meshVoxels(voxelizeModel(part.model));
      triangles+=measure(mesh).tris;
      glow+=mesh.groups.glow.length/3;
      lights+=part.model.lights?.length??0;
    }
    const worldBoxes=parts.flatMap((part,i)=>part.solids.map(({min,max})=>{
      const {pos,turns}=mounted[i];
      const a=rot(min,turns),b=rot(max,turns);
      return {
        min:[pos[0]+Math.min(a[0],b[0]),pos[1]+min[1],pos[2]+Math.min(a[2],b[2])],
        max:[pos[0]+Math.max(a[0],b[0]),pos[1]+max[1],pos[2]+Math.max(a[2],b[2])],
      };
    }));
    // Transform world-rotated solids back into room-local space using inverse turns (-turns mod 4) to verify turns rotation.
    const inv=(4-room.turns)%4;
    const boxes=worldBoxes.map(b=>{
      const a=rot([b.min[0]-room.origin[0],b.min[1]-room.origin[1],b.min[2]-room.origin[2]],inv);
      const c=rot([b.max[0]-room.origin[0],b.max[1]-room.origin[1],b.max[2]-room.origin[2]],inv);
      return {min:[Math.min(a[0],c[0]),a[1],Math.min(a[2],c[2])],max:[Math.max(a[0],c[0]),c[1],Math.max(a[2],c[2])]};
    });
    function clearance(axis:0|2,from:number,to:number,center:number,yMax=2){
      const across=axis===0?2:0;
      let least=Infinity;
      for(let s=from+1/64;s<to;s+=1/32){
        let left=across===0?-room.halfX:-room.halfZ,right=-left;
        for(const b of boxes){
          if(b.max[1]<=.125||b.min[1]>=yMax||b.min[axis]>=s||b.max[axis]<=s)continue;
          if(b.max[across]<=center)left=Math.max(left,b.max[across]);
          else if(b.min[across]>=center)right=Math.min(right,b.min[across]);
          else return 0;
        }
        least=Math.min(least,right-left);
      }
      return least;
    }
    const widths=room.checks.map(([axis,from,to,center])=>clearance(axis,from,to,center));
    if(smallLab){
      const error=(why:string)=>{throw new Error(room.id+' '+why);};
      if(glow||lights)error('static glow/light');
      const def=ROOM_MODULES[room.id.toUpperCase() as 'RM-S03'|'RM-S04'|'RM-S05'];
      const intersects=(lo:number[],hi:number[])=>boxes.some(b=>lo.every((v,i)=>v<b.max[i]&&hi[i]>b.min[i]));
      for(const {pos:[x,,z]} of def.chests)
        if(intersects([x-.54,0,z-.321],[x+.54,.752,z+.306]))error('chest slot obstructed');
      for(const {normal:[sign]} of def.sockets){
        const depth=room.id==='rm-s05'?1.6:room.id==='rm-s03'?1.30:1.25, half=room.id==='rm-s05'?.9:.875;
        const a=sign*(room.halfX-.25),b=a-sign*depth;
        if(intersects([Math.min(a,b),.125,-half],[Math.max(a,b),2.20,half]))error('door vestibule obstructed');
      }
      if(room.id==='rm-s03'){
        // The bed now projects through the opening. Measure the physical jambs separately
        // from the two routes people actually take around the bed.
        const mouth=clearance(2,-1.215,-1.04,-2.31,.12);
        for(const [lo,hi] of [[-3.46875,-2.71875],[-1.9375,-1.1875]])
          if(intersects([lo,.02,-2.75],[hi,2.05,0]))error('bedside access obstructed');
        if(intersects([-3.5,.02,-.90625],[-1.15625,2.05,.375]))error('bed foot obstructed');
        console.log('Surgery bay opening:',mouth.toFixed(3),'m');
        if(mouth<1.80)error('surgery bay opening too narrow');
      }
      if(Math.min(...widths)<(room.id==='rm-s05'?1.75:1.719))error('aisle below specification: '+widths);
      for(const {eye} of views.filter(v=>Math.abs(v.eye[0]-room.origin[0])<room.halfX)){
        if(worldBoxes.some(b=>eye.every((n,i)=>n>b.min[i]&&n<b.max[i])))error('camera intersects solid');
      }
    }
    if(room.id==='rm-m03'){
      const bays=[-1.20,.55].map(x=>clearance(2,.45,2.70,x));
      console.log('Workshop operator gaps (grinder/vise, vise/lathe):',bays.map(w=>w.toFixed(3)+' m').join(', '));
    }
    console.log(`${room.id.toUpperCase()}\t${triangles} tris\t${glow} glow tris\t${lights} lights\t${Math.min(...widths).toFixed(3)} m min (${widths.map(w=>w.toFixed(3)).join(', ')})`);
  }
  const group=smallLab?'small':'medium';
  for(const [name,pack] of [[`rooms-${group}`,freighterPack(group)],['freighter-preview',preview]] as const){
    const start=performance.now(),result=await pack.build!({} as never);
    if(!result.ok)throw result.error;
    console.log(`${name}\t${Math.round(performance.now()-start)} ms`);
  }
  process.exit(0);
}
if(process.argv.includes('--room-lab=2.5c')){
  const {default:preview,breachInspectionLayout}=await import('../assets/freighter-preview.pack.ts');
  const {freighterPack}=await import('../assets/room-lab.pack.ts');
  const seed=4, {pieces}=breachInspectionLayout(seed);
  console.log('seed',seed,pieces.filter(p=>p.key.startsWith('ceiling-lamp')||p.key.includes('-frames-')).map(p=>p.key).join(' '));
  for(const [id,origin,halfX,halfZ] of [['rm-l02',[-8,-25,-4],8,6],['con-03',[4,-25,0],4,3]] as const){
    const mounted=pieces.filter(p=>p.key.startsWith(id+'/') ||
      (p.key.startsWith('ceiling-lamp')&&Math.sign(p.pos[0])===Math.sign(origin[0])));
    const parts=mounted.map(p=>p.parts());
    let triangles=0,glow=0,lights=0;
    for(const room of parts){
      const mesh=meshVoxels(voxelizeModel(room.model));
      triangles+=measure(mesh).tris;
      glow+=mesh.groups.glow.length/3;
      lights+=room.model.lights?.length??0;
    }
    const boxes=parts.flatMap((part,i)=>part.solids.map(({min,max})=>{
      const {pos}=mounted[i],x=pos[0]-origin[0],y=pos[1]-origin[1],z=pos[2]-origin[2];
      return {min:[x+min[0],y+min[1],z+min[2]],max:[x+max[0],y+max[1],z+max[2]]};
    })).filter(b=>b.max[1]>.125&&b.min[1]<2);
    function clearance(axis:0|2,from:number,to:number,center:number,yMax=2){
      const across=axis===0?2:0;
      let least=Infinity;
      for(let s=from+1/64;s<to;s+=1/32){
        let left=across===0?-halfX:-halfZ,right=-left;
        for(const b of boxes){
          if(b.min[1]>=yMax||b.min[axis]>=s||b.max[axis]<=s)continue;
          if(b.max[across]<=center)left=Math.max(left,b.max[across]);
          else if(b.min[across]>=center)right=Math.min(right,b.min[across]);
          else return 0;
        }
        least=Math.min(least,right-left);
      }
      return least;
    }
    const widths=id==='rm-l02'
      ?[clearance(0,-7.2,7.2,3.1),clearance(0,-5.5,4.2,-2.85),clearance(2,-4.5,4.5,-4.2)]
      :[clearance(0,-3.2,3.2,-1.75),clearance(2,-2.2,2.2,-2.95),clearance(0,-2,1.5,0,1.45)];
    console.log(`${id.toUpperCase()}\t${triangles} tris\t${glow} glow tris\t${lights} lights\t${Math.min(...widths).toFixed(3)} m min (${widths.map(w=>w.toFixed(3)).join(', ')})`);
  }
  for(const [name,pack] of [['rooms-breach',freighterPack('breach')],['rooms-junctions',freighterPack('junctions')],['freighter-preview',preview]] as const){
    const start=performance.now(),result=await pack.build!({} as never);
    if(!result.ok)throw result.error;
    console.log(`${name}\t${Math.round(performance.now()-start)} ms`);
  }
  process.exit(0);
}

if (process.argv.includes('--room-lab=2.5')) {
  const { INSPECTION_SECTIONS, inspectionRoom, freighterPack, default: roomLab } = await import('../assets/room-lab.pack.ts');
  const { default: preview } = await import('../assets/freighter-preview.pack.ts');
  for (const section of INSPECTION_SECTIONS) {
    const room = inspectionRoom(section);
    const mesh = meshVoxels(voxelizeModel(room.model));
    console.log(`${section.key}\t${measure(mesh).tris} tris\t${mesh.groups.glow.length / 3} glow tris\t${room.model.lights?.length ?? 0} lights`);
    if (section.id !== 'RM-M01') continue;
    // Sweep the length of the table at voxel resolution. Project collision boxes
    // across swimming height so a protruding cabinet counts even above the deck.
    for (const side of [-1, 1]) {
      let narrowest = Infinity;
      for (let x = -1.8 + 1/64; x < 1.8; x += 1/32) {
        const spans = room.solids.filter(({min,max}) =>
          min[0] < x && x < max[0] && min[1] < 2 && max[1] > .125)
          .map(({min,max}) => side > 0 ? [min[2],max[2]] : [-max[2],-min[2]]);
        const inner = Math.max(...spans.filter(([lo,hi]) => lo < 1 && hi >= 0).map(([,hi]) => hi));
        const outer = Math.min(...spans.filter(([lo]) => lo >= 1).map(([lo]) => lo));
        narrowest = Math.min(narrowest, outer-inner);
      }
      console.log(`  ${side < 0 ? 'north' : 'south'} collision aisle\t${narrowest} m`);
    }
  }
  for (const [name, pack] of [['junctions', freighterPack('junctions')], ['medium', freighterPack('medium')],
    ['room-lab', roomLab], ['freighter-preview', preview]] as const) {
    const start = performance.now();
    const result = await pack.build!({} as never);
    if (!result.ok) throw result.error;
    console.log(`${name}\t${Math.round(performance.now()-start)} ms`);
  }
  process.exit(0);
}

if(process.argv.includes('--room-lab')){
  const {freighterModels,freighterPack,default:roomLab}=await import('../assets/room-lab.pack.ts');
  const {ROOM_GROUPS}=await import('../src/data/freighter-parts.ts');
  const {shipLayout,default:preview}=await import('../assets/freighter-preview.pack.ts');
  const groups=[...Object.keys(ROOM_GROUPS),'bow','mid','stern','topsides'] as Parameters<typeof freighterPack>[0][];
  console.log('pack\tbuild_ms\tmeshes\tcatalog_tris\tsubmeshes\tglow_tris\tpoint_lights');
  for(const group of groups){
    const start=performance.now();
    const result=freighterPack(group).build!({} as never);
    const output=await result;
    if(!output.ok) throw output.error;
    const elapsed=Math.round(performance.now()-start);
    let tris=0,draws=0,lights=0,glow=0,count=0;
    for(const [,model] of freighterModels(group)){
      const mesh=meshVoxels(voxelizeModel(model)), c=measure(mesh);
      glow+=mesh.groups.glow.length/3;
      tris+=c.tris;draws+=c.draws;lights+=model.lights?.length??0;count++;
    }
    console.log([group,elapsed,count,tris,draws,glow,lights].join('\t'));
    if(glow||lights||elapsed>=15000)throw new Error('Static mesh or time budget exceeded: '+group);
  }
  for(const [name,pack] of [['room-lab',roomLab],['freighter-preview',preview]] as const){
    const start=performance.now(),output=await pack.build!({} as never);
    if(!output.ok)throw output.error;
    const elapsed=Math.round(performance.now()-start);
    console.log(name+'\t'+elapsed);
    if(elapsed>=15000)throw new Error('Pack time budget exceeded: '+name);
  }
  for(const seed of [4,7,42]){
    let solids=0;
    for(const piece of shipLayout(seed).pieces){
      for(const {min,max} of piece.parts().solids){
        if(min.some((v,axis)=>!Number.isFinite(max[axis]-v)||max[axis]<=v))
          throw new Error('Invalid solid in '+piece.key+' / seed '+seed+' '+JSON.stringify({min,max}));
        solids++;
      }
      for(const {size} of piece.plates??[]){
        if(size.some(v=>!Number.isFinite(v)||v<=0))throw new Error('Invalid deck plate '+JSON.stringify(size));
        solids++;
      }
    }
    console.log('seed '+seed+': '+solids+' colliders, 0 degenerate');
  }
  process.exit(0);
}

const small = new Map<string, Cost>();
for (const [key, model] of Object.entries(GAME_MESHES)) small.set(key, measure(meshVoxels(voxelizeModel(model))));
const cost = (key: string) => small.get(key)!;

const chunks = (model: ReturnType<typeof shipModel>, list: readonly { lo: readonly [number, number, number]; hi: readonly [number, number, number] }[]) =>
  list.reduce((sum, chunk) => add(sum, measure(meshVoxels(voxelize(model, model.unit, chunk)))), zero);
const wreck = chunks(shipModel(), SHIP_CHUNKS), hub = [...HUB_CHUNKS.map(chunk=>chunk.build().model),sub().model,subDetail()].reduce(
  (sum,m)=>add(sum,measure(meshVoxels(voxelizeModel(m)))),zero);
const mounted=LOBBY_MOUNTS.flatMap(m=>m.parts).reduce((sum,p)=>add(sum,cost(p.key)),zero);
const decals: Cost = { tris: WRECK_DECALS.length * 2, draws: WRECK_DECALS.length };
const boat = cost(BOAT_MESH);

console.log(['part', 'tris', 'draw calls'].join('\t'));
const row = (name: string, c: Cost) => console.log([name, Math.round(c.tris), c.draws].join('\t'));
row('wreck (30 chunks)', wreck);
row('wreck decals', decals);
row('dive boat', boat);
row('survey vessel + submarine + equipment', add(hub, mounted));

/** 一局里的动态内容：全部容器、全部开出来的物品（最坏情况：全开且都没捡）、怪物、手和工具、六支叉子。 */
function dive(contract: ContractId) {
  let worst = zero, lights = 0, containers = 0, items = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const d = createDive(seed, { contract });
    let c = zero, l = 0;
    for (const box of d.containers) {
      c = add(add(c, cost(containerMeshKey(box.kind, 'body'))), cost(containerMeshKey(box.kind, 'lid')));
      if (CONTAINER_MODELS[box.kind as ContainerKind].light) l++;
    }
    const loot = [...d.ground, ...d.containers.flatMap(box => box.contents)];
    for (const item of loot) { c = add(c, cost(itemMeshKey(item.id))); if (ITEM_AURA[ITEMS[item.id].quality]) l++; }
    for (const m of d.combat.monsters) { c = add(c, cost(anglerMeshKey(m.lure))); l++; }
    c = add(add(c, cost(HAND_MESH)), cost(toolMeshKey('harpoon', true)));
    l += 1 + 6;
    c = add(c, cost('mesh/spear'), 6);
    if (c.tris > worst.tris) { worst = c; lights = l; containers = d.containers.length; items = loot.length; }
  }
  return { worst, lights, containers, items };
}
console.log('');
console.log(['contract', 'containers', 'items', 'tris', 'draw calls', 'point lights'].join('\t'));
let top = zero, topLights = 0;
for (const id of CONTRACT_ORDER) {
  const d = dive(id);
  console.log([id, d.containers, d.items, Math.round(d.worst.tris), d.worst.draws, d.lights].join('\t'));
  if (d.worst.tris > top.tris) { top = d.worst; topLights = d.lights; }
}
const diveTotal = add(add(add(wreck, decals), boat), top);
// 再加海床一个方盒；水面附近的小船航行灯和头灯各一盏。
const diveScene = add(diveTotal, { tris: 12, draws: 1 });
console.log('');
row('dive scene, everything drawn (upper bound)', diveScene);
console.log(`point lights in a dive (upper bound)\t${topLights + 1} + headlamp spot`);
row('hub scene', add(hub, mounted));
console.log('point lights in the hub\t'+HUB_CHUNKS.reduce((n,c)=>n+(c.build().model.lights?.length??0),0));
console.log('');
console.log(`budget\ttris < 500000\tdraw calls < 300\tlocal lights <= 256`);
console.log(`dive\t${diveScene.tris < 500000 ? 'ok' : 'OVER'}\t${diveScene.draws < 300 ? 'ok' : 'OVER'}\t${topLights + 2 <= 256 ? 'ok' : 'OVER'}`);

// ---- 按视距剔除后的最坏情况 ----
// 潜水时相机远裁剪面 = 雾的尽头 + CULLING.farMargin（src/logic/atmosphere.ts 的 airAt）。这里沿船身每 2 米取一个眼睛位置，
// 三层各取一遍，再加甲板上方两个高度；只按「离眼睛的距离」剔除，不算视锥（视锥还会再砍掉身后的一半），所以仍然是上界。
import { airAt } from '../src/logic/atmosphere.ts';
import { SHIP } from '../src/data/ship.ts';
import { containerCenter } from '../src/logic/dive.ts';
{
  const model = shipModel(), U = model.unit;
  const boxes = SHIP_CHUNKS.map(chunk => ({
    cost: measure(meshVoxels(voxelize(model, U, chunk))),
    lo: chunk.lo.map((v, i) => Math.max((v - 0.5) * U, [-SHIP.length / 2, SHIP.seabed, -SHIP.width / 2][i])),
    hi: chunk.hi.map((v, i) => Math.min((v - 0.5) * U, [SHIP.length / 2, SHIP.deck + 3.6, SHIP.width / 2][i])),
  }));
  const gap = (eye: number[], lo: number[], hi: number[]) => Math.hypot(...eye.map((v, i) => Math.max(lo[i] - v, 0, v - hi[i])));
  const dist = (eye: number[], p: readonly number[]) => Math.hypot(...eye.map((v, i) => v - p[i]));
  let worst = { draws: 0, tris: 0, eye: [0, 0, 0], far: 0, contract: '' };
  for (const contract of ['A', 'SSS'] as const) for (let seed = 1; seed <= 12; seed++) {
    const d = createDive(seed, { contract });
    for (const y of [...SHIP.laneY, -18, -10]) for (let x = -SHIP.length / 2 + 1; x < SHIP.length / 2; x += 2) for (const z of [0, -4.5, 4.5]) {
      const eye = [x, y, z], far = airAt('dive', y).far;
      let c: Cost = { tris: 12, draws: 1 };
      for (const b of boxes) if (gap(eye, b.lo, b.hi) < far) c = add(c, b.cost);
      for (const decal of WRECK_DECALS) if (dist(eye, decal.pos) < far) c = add(c, { tris: 2, draws: 1 });
      for (const box of d.containers) if (dist(eye, containerCenter(box)) < far) {
        c = add(add(c, cost(containerMeshKey(box.kind, 'body'))), cost(containerMeshKey(box.kind, 'lid')));
        // 最坏情况：这个容器已经打开，东西都还在地上。
        for (const item of box.contents) c = add(c, cost(itemMeshKey(item.id)));
      }
      for (const item of d.ground) if (dist(eye, item.pos) < far) c = add(c, cost(itemMeshKey(item.id)));
      for (const m of d.combat.monsters) if (dist(eye, m.pos) < far) c = add(c, cost(anglerMeshKey(m.lure)));
      c = add(add(add(c, cost(HAND_MESH)), cost(toolMeshKey('harpoon', true))), cost('mesh/spear'), 6);
      if (dist(eye, [0, 0, 1.2]) < far) c = add(c, boat);
      if (c.draws > worst.draws) worst = { ...c, eye, far, contract: `${contract} seed ${seed}` };
    }
  }
  console.log('');
  console.log(`worst frame after distance culling\t${Math.round(worst.tris)} tris\t${worst.draws} draw calls`);
  console.log(`  at eye ${worst.eye.join(', ')} (far plane ${worst.far.toFixed(1)} m), ${worst.contract}`);
  console.log(`  budget\t${worst.tris < 500000 ? 'ok' : 'OVER'}\t${worst.draws < 300 ? 'ok' : 'OVER'}`);
}
