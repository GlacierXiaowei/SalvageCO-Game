import {beforeAll,beforeEach,describe,expect,it} from 'vitest';
import {shipLayout} from '../../../assets/freighter-preview.pack.ts';
import {shipGallery,len3,type ShipGallery} from '../../data/arena-ship-gallery.ts';
import type {Point} from '../../data/ship.ts';
import {MONSTER_SCALE,MONSTER_STATS} from '../../data/arena-gallery.ts';
import {ShipAI,brainAt,perceives,hearsFight} from '../monster-ai.ts';
import {bodies,shaftMode,fitsDoor} from '../ship-nav3d.ts';
import {createShipArena,arenaHud,stepMonsterArena} from '../monster-arena.ts';

let g:ShipGallery, ai:ShipAI;
const far:Point=[850,-34.5,-20],dt=.05;
const input={yaw:0,pitch:0,forward:0,right:0,up:0,sprint:false,held:false,pressed:false,released:false,dash:false,reload:false,reset:false,hurt:false};
beforeAll(()=>{g=shipGallery(shipLayout(1));ai=new ShipAI(g,()=>.61)});
beforeEach(()=>ai.resetDoors());
const actor=(p:Point,yaw=0,face=-1)=>({pos:p,yaw,face});
describe('实船 B2 四门 + B1 楼梯厅',()=>{
  it('切片与原船门表一致，外部出口有封边',()=>{
    expect(g.doors.filter(d=>d.hinged).map(d=>d.pos[1]).sort()).toEqual([-31.875,-35.875,-35.875,-35.875,-35.875].sort());
    expect(g.squad).toHaveLength(8);
    expect(ai.nav.clear([817,-34.5,0],[817,-34.5,2],[0,0,0])).toBe(false);
  });
  it('正面视野、背后听觉、门板/墙遮挡及垂直感知厚度',()=>{
    const a=actor([808,-34.5,-1],Math.PI/2);
    expect(perceives(ai.nav,'drowned',a,[813,-34.5,-1])).toBe(true);
    expect(perceives(ai.nav,'drowned',a,[806,-34.5,-1])).toBe(false);
    expect(perceives(ai.nav,'drowned',a,[807,-34.5,-1])).toBe(true);
    expect(perceives(ai.nav,'eel',actor([806,-34.5,.5]),[806,-34.5,1.5])).toBe(false);
    expect(perceives(ai.nav,'eel',actor([807,-34.5,.6]),[807,-34.5,1.5])).toBe(false);
    expect(perceives(ai.nav,'drowned',a,[809,-32.65,-1])).toBe(false);
  });
  it('开门战斗只拉本室和直连走廊，不串隔壁、对面或楼上',()=>{
    const source:Point=[806,-34.6,1.8],hall:Point=[806,-34.6,-1];
    expect(hearsFight(ai.nav,source,hall)).toBe(false);
    for(const d of g.doors){d.opened=true;d.progress=1;}
    expect(hearsFight(ai.nav,source,hall)).toBe(true);
    expect(hearsFight(ai.nav,source,[806,-34.6,2.1])).toBe(true);
    for(const p of [[812,-34.6,3],[805,-34.6,-5],[811,-34.6,-5],[824,-30.6,-4.5]] as Point[])expect(hearsFight(ai.nav,source,p)).toBe(false);
  });
  it('溺尸以 0.75 倍速主动改变水深',()=>{
    const b=ai.spawn('drowned',[808,-34.5,-1],'westCorridor',0),a=actor(b.patrolAnchor);
    const start=a.pos;ai.tick(b,a,far,dt,false,1.8,false,[]);
    expect(len3(a.pos,start)).toBeCloseTo(1.8*.75*dt,4);
    const ys=[a.pos[1]];for(let i=0;i<90;i++){ai.tick(b,a,far,dt,false,1.8,false,[]);ys.push(a.pos[1]);}
    expect(Math.max(...ys)-Math.min(...ys)).toBeGreaterThan(.25);
    expect(len3(a.pos,b.patrolAnchor)).toBeLessThanOrEqual(4.51);
  });
  it('寄居蟹在原巡区和迁移后的巡区都能推门、让开门扇并穿过',()=>{
    const door=g.doors.find(d=>d.rooms.includes('RM-S04'))!;
    const b=ai.spawn('crab',[812,-35,3],'RM-S04',0),a=actor(b.patrolAnchor);
    for(const [room,goal] of [['westCorridor',[812,-35,-1]],['RM-S04',[812,-35,3]]] as const){
      ai.resetDoors();b.phase='patrol';b.path=ai.nav.path('crab',a.pos,goal,d=>len3(d.pos,b.patrolAnchor)<5.5).steps;
      for(let i=0;i<250&&ai.nav.region(a.pos)?.id!==room;i++){
        ai.updateDoors(dt,[{pos:a.pos,half:ai.nav.extent('crab')}]);
        ai.tick(b,a,far,dt,false,1.4,false,[]);
      }
      expect(ai.nav.region(a.pos)?.id).toBe(room);expect(door.opened).toBe(true);
      for(let i=0;i<100&&b.path.length;i++){ai.tick(b,a,far,dt,false,1.4,false,[]);if(len3(goal,a.pos)<.65)break;}
      b.phase='investigate';b.path=[];b.countdown=0;b.relocating=false;
      for(let i=0;i<80&&b.phase==='investigate';i++)ai.tick(b,a,far,dt,false,1.4,false,[]);
      expect(b.home).toBe(room);expect(door.opened).toBe(true);
    }
    expect(fitsDoor('crab',{...door,locked:true})).toBe(false);
  });
  it('V4 游过实际折返和层间洞口，贴地两怪无法越层；V6 只允许游动或贴壁',()=>{
    for(const k of ['drowned','eel','crab','juggernaut'] as const){
      const route=ai.nav.path(k,[821,-34.5,-.5],[824,-30.6,-4.5]);
      expect(route.reached).toBe(k==='drowned'||k==='eel');
      if(route.reached){
        expect(route.steps.some(n=>n.p[0]>=826)).toBe(true);
        expect(route.steps.some(n=>n.r.id==='B1-V4')).toBe(true);
      }
    }
    expect((['drowned','eel','spider','crab','juggernaut'] as const).map(k=>shaftMode(k,'V6'))).toEqual(['swim3d','swim3d','wall',null,null]);
    expect(shaftMode('spider','V4')).toBe('wall');
  });
  it('排查在抵达后等满三秒，就地换锚点并避开门洞',()=>{
    const n=ai.nav.nearest('crab',[812,-35,1],n=>!!n.door&&n.door.rooms.includes('RM-S04'))!;
    const b=brainAt('crab',n,0),a=actor(n.p);
    b.phase='investigate';b.patrolAnchor=[812,-35,4];b.lastKnownPos=n.p;
    for(const d of g.doors){d.progress=1;d.opened=true;}
    for(let i=0;i<59;i++)ai.tick(b,a,far,dt,false,1.4,false,[]);
    expect(b.phase).toBe('investigate');expect(b.countdown).toBeCloseTo(.05);
    for(let i=0;i<120&&b.phase==='investigate';i++)ai.tick(b,a,far,dt,false,1.4,false,[]);
    expect(b.phase).toBe('patrol');expect(len3(b.patrolAnchor,n.p)).toBeGreaterThan(1);
  });
  it('重傀在标准门前停止，巨蛛有从实墙潜伏位转入走廊的合法路径',()=>{
    expect(bodies.juggernaut.width).toBe(1.78*MONSTER_SCALE.juggernaut);expect(MONSTER_STATS.juggernaut.size[0]).toBe(1.15*MONSTER_SCALE.juggernaut);
    const j=ai.spawn('juggernaut',[806,-34.6,3.5],'RM-M03',0);
    const r=ai.nav.path('juggernaut',j.patrolAnchor,[806,-34.6,-1]);
    expect(r.reached).toBe(false);expect(r.steps.every(n=>n.r.id==='RM-M03')).toBe(true);
    for(const s of g.squad.filter(s=>s.kind==='spider')){
      const b=ai.spawn('spider',s.pos,s.region,0);
      expect(b.face).toBeGreaterThanOrEqual(0);
      expect(ai.nav.path('spider',b.patrolAnchor,[811,-35.4,-1]).reached).toBe(true);
    }
  });
  it('逐帧沿 V4 折返穿过上口并主动推开 B1 门',()=>{
    for(const k of ['drowned','eel'] as const){
      ai.resetDoors();
      const n=ai.nav.nearest(k,[821,-34.5,-.5],n=>n.r.id==='B2-V4')!;
      const end:Point=[824,-30.6,-4.5],b=brainAt(k,n,0),a=actor(n.p);
      b.phase='chase';b.lastKnownPos=end;b.target=end;b.path=ai.nav.path(k,a.pos,end).steps;
      // The swimmer follows the diver around the corner, always a short distance ahead.
      const guide=[...b.path];let index=0;
      for(let i=0;i<580&&ai.nav.region(a.pos)?.id!=='b1StairLobby';i++){
        while(index<guide.length-1&&len3(a.pos,guide[index].p)<1.7)index++;
        const player=guide[index].p;
        ai.updateDoors(dt,[{pos:a.pos,half:ai.nav.extent(k,a.face)}]);
        ai.tick(b,a,player,dt,false,MONSTER_STATS[k].speed,false,[]);
      }
      expect(ai.nav.region(a.pos)?.id).toBe('b1StairLobby');
      expect(g.doors.find(d=>d.rooms.includes('b1StairLobby'))!.opened).toBe(true);
    }
  });
  it('追出限额后冻结最后位置，脱战安全点迁至当前楼层',()=>{
    const n=ai.nav.nearest('drowned',[815,-34.41,-1],n=>n.r.id==='westCorridor')!;
    const b=brainAt('drowned',n,0),a=actor(n.p,Math.PI/2);
    b.phase='chase';b.travelled=17.75;b.patrolAnchor=[805,-34.4,-1];
    for(let i=0;i<15&&b.phase==='chase';i++)ai.tick(b,a,[819,-34.41,-1],dt,false,1.8,false,[]);
    expect(b.phase).toBe('investigate');expect(b.travelled).toBeLessThanOrEqual(18.001);
    const last=b.lastKnownPos;
    for(let i=0;i<100;i++){
      ai.tick(b,a,far,dt,false,1.8,false,[]);
      if(b.patrolAnchor!==n.p&&b.travelled===0)break;
    }
    expect(b.lastKnownPos).toEqual(last);expect(b.phase).toBe('patrol');expect(len3(b.patrolAnchor,n.p)).toBeLessThan(1);
  });
  it('排查结束后巨蛛重新爬上当前房间的高墙',()=>{
    const n=ai.nav.nearest('spider',[806,-35.4,2.5],n=>n.r.id==='RM-M03'&&n.face<0)!;
    const b=brainAt('spider',n,0),a=actor(n.p);b.phase='investigate';b.countdown=3;
    for(let i=0;i<230&&b.phase==='investigate';i++)ai.tick(b,a,far,dt,false,4.3,false,[]);
    expect(b.phase).toBe('patrol');expect(b.home).toBe('RM-M03');expect(b.face).toBeGreaterThanOrEqual(0);
    expect(a.pos[1]+36).toBeGreaterThan(2);
  });
  it('V6 上下两层仅游泳或连续墙面相连',()=>{
    const regions=[0,4].map(y=>({id:'V6/'+y,name:'直梯',min:[0,y,0] as Point,max:[4,y+4,4] as Point,shaft:'V6' as const,corridor:false}));
    const surfaces=regions.map(r=>({axis:0 as const,sign:1 as const,at:0,span:[0,4] as const,top:r.max[1],bottom:r.min[1],region:r.id,neighbours:[]}));
    const nav=new ShipAI({...g,regions,surfaces,doors:[],solids:[]}).nav;
    for(const k of ['drowned','eel','spider','crab','juggernaut'] as const){
      const p:Point=k==='spider'?[.42,1.25,1.3]:[2,1,2],end:Point=[p[0],5.25,p[2]];
      const route=nav.path(k,p,end);
      expect(route.reached).toBe(!!shaftMode(k,'V6'));
      if(k==='spider')expect(route.steps.every(n=>n.face>=0)).toBe(true);
    }
  });
  it('沙盒入口、HUD、K 与 F6 同时恢复编队和五扇门',()=>{
    const s=createShipArena(g);expect(s.targets).toHaveLength(8);expect(arenaHud(s).status).toContain('锚点');
    stepMonsterArena(s,{...input,toggleMode:true},dt);expect(s.arena.mode).toBe('passive');
    s.targets[0].hp=0;g.doors[3].opened=true;g.doors[3].progress=1;
    stepMonsterArena(s,{...input,spawn:6},dt);
    expect(s.targets).toHaveLength(8);expect(s.targets.every(t=>t.hp===t.maxHp)).toBe(true);
    expect(g.doors.filter(d=>d.hinged).every(d=>!d.opened&&d.progress===0)).toBe(true);
  });
});
