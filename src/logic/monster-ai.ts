import { surfaceNormal } from '../data/arena-gallery.ts';
import { len3,offset,type Box,type ShipGallery } from '../data/arena-ship-gallery.ts';
import type { MonsterModelId as Kind } from '../data/monster-models.ts';
import type { Point } from '../data/ship.ts';
import { ShipNav,leafBoxes,type Node } from './ship-nav3d.ts';

export const PATROL_RADIUS:Record<Kind,number>={drowned:4.5,eel:8,crab:5.5,juggernaut:6.5,spider:0};
const leash=18;
export interface Brain {
  kind:Kind; phase:'patrol'|'chase'|'investigate'; patrolAnchor:Point; home:string; lastKnownPos:Point;
  path:Node[]; target:Point; face:number; unseen:number; wait:number; travelled:number; countdown:number;
  repath:number; refresh:number; stuck:number; sample:Point; bias:number; aimFace?:number; relocating:boolean;
}
export interface Actor {pos:Point;yaw:number;face:number}
const horizontal=(a:Point,b:Point)=>Math.hypot(a[0]-b[0],a[2]-b[2]);
export function perceives(nav:ShipNav,k:Kind,actor:Actor,player:Point){
  const p=actor.pos;if(Math.abs(p[1]-player[1])>1.8||!nav.sight(p,player))return false;
  if(len3(p,player)<=1.25)return true;
  const h=horizontal(p,player),reach=k==='eel'?10:k==='spider'&&actor.face>=0?5.5:9;
  return h<=reach&&((player[0]-p[0])*Math.sin(actor.yaw)+(player[2]-p[2])*Math.cos(actor.yaw)>=h*Math.cos(65*Math.PI/180));
}
export function hearsFight(nav:ShipNav,source:Point,at:Point){
  const a=nav.region(source),b=nav.region(at);
  if(!a||!b||Math.abs(source[1]-at[1])>1.8||!nav.sight(source,at))return false;
  if(a===b)return true;
  return b.corridor&&len3(source,at)<=12&&nav.gallery.doors.some(d=>d.rooms.includes(a.id)&&d.rooms.includes(b.id));
}
export function brainAt(k:Kind,n:Node,ordinal:number):Brain{
  return {kind:k,phase:'patrol',patrolAnchor:n.p,home:n.r.id,lastKnownPos:n.p,path:[],target:n.p,face:n.face,
    unseen:0,wait:0,travelled:0,countdown:3,repath:0,refresh:.25+(ordinal%8)/80,stuck:0,sample:n.p,bias:ordinal,
    relocating:false};
}
export class ShipAI {
  lastNoise=0;
  readonly nav:ShipNav;
  readonly solids:Box[];
  readonly brains=new Map<string,Brain>();
  constructor(readonly gallery:ShipGallery,readonly random= Math.random){
    this.nav=new ShipNav(gallery);this.solids=[...gallery.solids];this.updateDoors(0);
  }
  updateDoors(dt:number,occupants:readonly {pos:Point;half:Point}[]=[]){
    this.solids.length=this.gallery.solids.length;
    for(const d of this.gallery.doors.filter(d=>d.hinged)){
      const old=d.progress;
      d.progress+=Math.sign(Number(d.opened)-old)*Math.min(Math.abs(Number(d.opened)-old),dt/.25);
      let boxes=leafBoxes(d);
      if(old!==d.progress&&occupants.some(o=>boxes.some(b=>o.pos.every((x,i)=>x+o.half[i]>b.min[i]&&x-o.half[i]<b.max[i])))){
        d.progress=old;boxes=leafBoxes(d);
      }
      this.solids.push(...boxes);
    }
  }
  resetDoors(){for(const d of this.gallery.doors)if(d.hinged){d.opened=false;d.progress=0;}this.updateDoors(0);}
  spawn(k:Kind,pos:Point,region:string,ordinal:number){
    const n=this.nav.nearest(k,pos,n=>n.r.id===region&&this.nav.safe(n)&&(k!=='spider'||n.face>=0))!;
    return brainAt(k,n,ordinal);
  }
  private plan(b:Brain,p:Point,to:Point,patrol=false){
    const route=this.nav.path(b.kind,p,to,d=>!patrol||d.opened||horizontal(d.pos,b.patrolAnchor)<=PATROL_RADIUS[b.kind],b.bias,b.aimFace);
    b.path=route.steps;
    while(b.path.length&&len3(p,b.path[0].p)<.04&&b.face===b.path[0].face)b.path.shift();
    if(b.path.length>1&&!b.path[0].door&&b.path[0].face===b.face&&b.path[1].face===b.face&&this.nav.clear(p,b.path[1].p,this.nav.extent(b.kind,b.face)))b.path.shift();
    b.target=to;return route.reached;
  }
  private patrol(b:Brain,a:Actor,dt:number){
    if(b.path.length||b.kind==='spider')return;
    if(b.wait>0){b.wait-=dt;return;}
    const radius=PATROL_RADIUS[b.kind];
    const choices=this.nav.nodes(b.kind).filter(n=>!n.door&&!n.r.shaft&&n.face<0&&len3(n.p,b.patrolAnchor)<=radius&&len3(n.p,a.pos)>.8);
    if(choices.length){
      const depths=(b.kind==='eel'||b.kind==='drowned')?choices.filter(n=>Math.abs(n.p[1]-a.pos[1])>=.45):choices;
      const pool=depths.length?depths:choices;
      const n=pool[Math.floor(this.random()*pool.length)];
      this.plan(b,a.pos,n.p,true);
    }
    b.wait=1+1.2*this.random();
  }
  private investigate(b:Brain,a:Actor){
    b.phase='investigate';b.countdown=3;b.relocating=false;b.aimFace=undefined;
    if(!b.path.length&&len3(a.pos,b.lastKnownPos)>.1)this.plan(b,a.pos,b.lastKnownPos);
  }
  private newHome(b:Brain,a:Actor){
    if(!b.relocating){
      const n=this.nav.refuge(b.kind,a.pos,b.kind==='spider');
      if(!n)return;
      b.aimFace=n.face;
      this.plan(b,a.pos,n.p);b.relocating=true;
    }
    if(!b.path.length){
      const r=this.nav.region(a.pos);
      if(!r)return;
      if(r.shaft&&!(b.kind==='spider'&&a.face>=0)||this.gallery.doors.some(d=>len3(offset(d.pos,[0,1,0]),a.pos)<1.25))return;
      b.patrolAnchor=a.pos;b.home=r.id;b.phase='patrol';b.wait=0;b.aimFace=undefined;b.travelled=0;b.relocating=false;
    }
  }
  tick(b:Brain,a:Actor,player:Point,dt:number,alert:boolean,speed:number,canAttack:boolean,others:readonly Point[],hit=false){
    const seen=perceives(this.nav,b.kind,a,player),live=len3(player,a.pos)<=14;
    if(b.phase!=='chase'&&(hit||alert||seen)&&
      (hit||b.phase==='patrol'||live&&b.travelled+len3(a.pos,player)<leash&&this.nav.path(b.kind,a.pos,player).reached)){
      if(b.phase==='patrol'){
        const home=this.nav.path(b.kind,b.patrolAnchor,a.pos).steps;
        b.travelled=home.reduce((d,n,i)=>d+(i?len3(home[i-1].p,n.p):0),0);
      }
      b.phase='chase';b.relocating=false;b.unseen=0;b.repath=0;b.lastKnownPos=a.pos;b.path=[];b.aimFace=undefined;
    }
    if(b.phase==='chase'){
      const visible=this.nav.sight(a.pos,player);
      b.unseen=visible?0:b.unseen+dt;
      if(!live||b.unseen>=3||b.travelled>=leash-.02){
        if(b.travelled>=leash-.02){b.lastKnownPos=a.pos;b.path=[];}
        this.investigate(b,a);
      }
      else if((b.repath-=dt)<=0&&(!b.path.length||visible&&len3(player,b.target)>.35)){
        b.repath=b.refresh;
        const observed=visible||alert||hit;
        const target=observed?player:b.lastKnownPos;
        // Route towards the observation, then clip the polyline at the remaining path budget.
        const reached=this.plan(b,a.pos,target);
        let prev=a.pos,left=leash-b.travelled,count=0;
        for(const n of b.path){
          const d=len3(prev,n.p);
          if(d>left){b.path[count]={...n,p:offset(prev,offset(n.p,prev,-1),left/d)};count++;break;}
          left-=d;prev=n.p;count++;
        }
        b.path.length=count;
        if(observed)b.lastKnownPos=b.path.at(-1)?.p??a.pos;
        if(!reached||(!b.path.length&&!visible)){b.phase='investigate';b.countdown=3;b.relocating=false;}
      }
    }
    if(b.phase==='investigate'&&!b.path.length){
      b.countdown=Math.max(0,b.countdown-dt);
      if(b.countdown===0)this.newHome(b,a);
    }
    if(b.phase==='patrol')this.patrol(b,a,dt);
    if(canAttack&&b.phase==='chase'&&this.nav.sight(a.pos,player))return true;
    const step=b.path[0];if(!step||speed===0)return false;
    const door=step.door;
    if(door?.hinged&&!door.locked){
      if(len3(offset(door.pos,[0,door.height/2,0]),a.pos)<=1.6)door.opened=true;
      if(door.opened&&door.progress<1){
        const extent=this.nav.extent(b.kind,a.face);
        const swept=Array.from({length:21},(_,i)=>i/20).flatMap(progress=>leafBoxes({...door,progress}));
        const blocks=(p:Point)=>swept.some(box=>p.every((x,i)=>x+extent[i]+.03>box.min[i]&&x-extent[i]-.03<box.max[i]));
        if(blocks(a.pos)){
          const room=this.nav.region(a.pos);
          const stand=this.nav.nearest(b.kind,a.pos,n=>n.r===room&&!n.door&&!blocks(n.p)&&this.nav.canMove(b.kind,a.pos,n.p,a.face));
          if(stand){const d=len3(stand.p,a.pos);a.pos=offset(a.pos,offset(stand.p,a.pos,-1),Math.min(1,speed*dt/d));}
          return false;
        }
        if(door.progress<.65)return false;
      }
    }
    const delta=offset(step.p,a.pos,-1),distance=len3(step.p,a.pos);
    let stride=Math.min(distance,speed*(b.phase==='patrol'?.75:1)*dt);
    if(b.phase==='chase')stride=Math.min(stride,Math.max(0,leash-b.travelled));
    const before=a.pos;
    if(distance>.001){
      let next=offset(a.pos,delta,stride/distance);
      if(!step.door&&!step.r.shaft&&step.face<0){
        for(const other of others){
          const gap=len3(a.pos,other);
          if(gap>.001&&gap<.9)next=offset(next,offset(a.pos,other,-1),(.9-gap)*dt/gap);
        }
      }
      const face=step.face===a.face?step.face:distance>.55?a.face:step.face;
      if(this.nav.canMove(b.kind,a.pos,next,face))a.pos=next;
      else for(const axis of [0,2,1]){
        const q=[...a.pos] as [number,number,number];q[axis]=next[axis];
        if(this.nav.canMove(b.kind,a.pos,q,face))a.pos=q;
      }
      a.face=face;
      if(horizontal(before,a.pos)>.0001)a.yaw=Math.atan2(a.pos[0]-before[0],a.pos[2]-before[2]);
    }
    if(len3(a.pos,step.p)<.045){a.face=step.face;b.path.shift();}
    b.face=a.face;
    if(b.phase==='chase')b.travelled+=len3(a.pos,before);
    b.stuck+=dt;
    if(b.stuck>=.6){
      if(len3(a.pos,b.sample)<.12&&b.path.length){b.bias++;this.plan(b,a.pos,b.target,b.phase==='patrol');}
      b.sample=a.pos;b.stuck=0;
    }
    return false;
  }
  normal(face:number):Point{return face===-3?[-1,0,0]:face>=0?surfaceNormal(this.gallery.surfaces[face]):[0,1,0];}
}
