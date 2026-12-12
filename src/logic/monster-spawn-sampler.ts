import { MONSTER_STATS } from '../data/arena-gallery.ts';
import { inside, offset, type Box } from '../data/arena-ship-gallery.ts';
import type { FreighterNavGraph } from '../data/freighter-nav-graph.ts';
import { MONSTER_RESPAWN_RULES, type MonsterKind } from '../data/monster-spawns.ts';
import type { Point } from '../data/ship.ts';
import type { SampleRoomPosition } from './monster-director.ts';
import { bodies, ShipNav } from './ship-nav3d.ts';

type Spot={p:Point; e:Point; face:number};
const overlaps=(p:Point,e:Point,b:Box)=>p.every((v,i)=>v+e[i]>b.min[i]+1e-6&&v-e[i]<b.max[i]-1e-6);

export function spawnExtent(kind:MonsterKind,axis?:0|2):Point {
  const model=MONSTER_RESPAWN_RULES[kind].model,body=bodies[model],size=MONSTER_STATS[model].size;
  const w=Math.max(body.width,size[0],size[2])/2,h=Math.max(body.height,size[1])/2;
  return axis===0?[h,w,w]:axis===2?[w,w,h]:[w,h,w];
}

// Sweep x slabs across the sole. A center/corner probe alone misses thin gaps between plates.
export function supported(p:Point,e:Point,floors:Box[]){
  const x=p[0]-e[0],X=p[0]+e[0],z=p[2]-e[2],Z=p[2]+e[2];
  const tiles=floors.filter(b=>Math.abs(b.max[1]-p[1]+e[1])<1e-6&&b.max[0]>x&&b.min[0]<X&&b.max[2]>z&&b.min[2]<Z);
  tiles.sort((a,b)=>a.min[2]-b.min[2]);
  const cuts=[x,X,...tiles.flatMap(b=>[b.min[0],b.max[0]]).filter(t=>t>x&&t<X)].sort((a,b)=>a-b);
  for(let i=1;i<cuts.length;i++){
    if(cuts[i]===cuts[i-1])continue;
    let end=z;
    for(const b of tiles){
      if(b.min[0]<=cuts[i-1]&&b.max[0]>=cuts[i]&&b.min[2]<=end)end=Math.max(end,b.max[2]);
    }
    if(end<Z)return false;
  }
  return true;
}

export function createMonsterSpawnSampler(graph:FreighterNavGraph, nav=new ShipNav(graph), faces?:WeakMap<Point,number>):SampleRoomPosition {
  const cache=new Map<string,Spot[]>();
  const floors=graph.solids.filter(b=>!graph.seals.includes(b)&&b.max[1]-b.min[1]<=.5);
  const banned=graph.regions.filter(r=>r.shaft||r.id==='RM-S05'||r.id==='RM-M04');

  function candidates(id:string,kind:MonsterKind){
    const spots:Spot[]=[],model=MONSTER_RESPAWN_RULES[kind].model;
    const swim=bodies[model].mode==='swim3d',container=id==='openDeckContainer';
    for(const zone of graph.spawnZones.get(id)!){
      const [x,y,z]=zone.min,[X,Y,Z]=zone.max;
      const r=nav.region([(x+X)/2,y+.5,(z+Z)/2])!;
      const floor=container?y+.21875:y;
      const tiles=floors.filter(b=>b.max[1]===floor&&b.min[0]<X&&b.max[0]>x&&b.min[2]<Z&&b.max[2]>z);
      function accept(p:Point,e:Point,face:number){
        if(nav.region(p)!==r||!inside(p,zone)||!nav.clear(p,p,e)||!nav.isValid(model,p,face))return;
        if(banned.some(b=>overlaps(p,e,b))||graph.doorSweeps.some(b=>overlaps(p,e,b)))return;
        if(!container&&graph.containers.some(b=>overlaps(p,e,b)))return;
        if(face<0&&!swim&&!supported(p,e,tiles))return;
        // Require a body-wide escape, not just enough empty volume for a stationary body.
        if(![0,2].some(axis=>[-1,1].some(sign=>{
          const q=offset(p,axis===0?[sign,0,0]:[0,0,sign],.35);
          return inside(q,r)&&nav.clear(p,q,e)&&(face>=0||swim||supported(q,e,tiles));
        })))return;
        spots.push({p,e,face});
      }
      if(kind==='D')graph.surfaces.forEach((f,i)=>{
        if(f.region!==r.id)return;
        const e=spawnExtent(kind,f.axis),lat=2-f.axis;
        for(let t=f.span[0]+e[lat];t<=f.span[1]-e[lat];t+=.25){
          for(const margin of [.03,.16,.29]){
            const p:[number,number,number]=[0,Math.min(f.top-e[1],y+2.4),0];
            p[lat]=t;p[f.axis]=f.at+f.sign*(e[f.axis]+margin);
            accept(p,e,i);
          }
        }
      });
      const e=spawnExtent(kind);
      const step=kind==='B'&&X-x<20?.2:.5;
      const start=id==='foreCorridor'?(x+X)/2:x+e[0];
      for(let a=start;a<=X-e[0];a+=step)for(let c=z+e[2];c<=Z-e[2];c+=step){
        if(swim){
          for(let h=floor+e[1]+.2;h<=Y-e[1];h+=.75)accept([a,h,c],e,-1);
        }else accept([a,floor+e[1],c],e,-1);
      }
    }
    return spots;
  }

  return (id,kind,rng,records)=>{
    if(!graph.availableRoomIds.has(id))return undefined;
    const key=id+':'+kind;
    let spots=cache.get(key);
    if(!spots){spots=candidates(id,kind);cache.set(key,spots);}
    const occupied:Box[]=[];
    for(const m of records.values())if(m.alive){
      const e=spawnExtent(m.kind);
      const extent:Point=m.kind==='D'?[e[0],e[0],e[0]]:e;
      occupied.push({min:offset(m.pos,extent,-1),max:offset(m.pos,extent)});
    }
    const free=spots.filter(s=>!occupied.some(b=>overlaps(s.p,s.e,b)));
    const walls=kind==='D'?free.filter(s=>s.face>=0):[];
    const pool=walls.length?walls:free;
    const chosen=pool[Math.floor(rng()*pool.length)];
    if(chosen)faces?.set(chosen.p,chosen.face);
    return chosen?.p;
  };
}
