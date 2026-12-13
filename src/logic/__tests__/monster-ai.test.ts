import {beforeAll,beforeEach,describe,expect,it,vi} from 'vitest';
import {shipLayout} from '../../../assets/freighter-preview.pack.ts';
import {shipGallery,len3,type ShipGallery} from '../../data/arena-ship-gallery.ts';
import type {Point} from '../../data/ship.ts';
import {ARENA_FLOOR,ARENA_LAYOUT,ARENA_TUNING,MONSTER_SCALE,MONSTER_STATS,SAFE_ZONE} from '../../data/arena-gallery.ts';
import {ShipAI,brainAt,perceives,hearsFight,INVESTIGATE_TIME,CHASE_LEASH,PATROL_RADIUS,WATCH_TIME} from '../monster-ai.ts';
import {bodies,fitsDoor,doorClosed,SWIM_HEADROOM,SAFE_ENTER,SAFE_EXIT} from '../ship-nav3d.ts';
import {createArena,createShipArena,arenaHud,stepMonsterArena,AIR,FLOOR,SPIDER_LEAP_SLOTS,SPIDER_LEAP_TELEGRAPH} from '../monster-arena.ts';
import {animateMonster} from '../../view/monster-animator.ts';

let g:ShipGallery, ai:ShipAI;
const far:Point=[850,-34.5,-20],dt=.05;
const input={yaw:0,pitch:0,forward:0,right:0,up:0,sprint:false,held:false,pressed:false,released:false,dash:false,reload:false,reset:false,hurt:false};
beforeAll(()=>{g=shipGallery(shipLayout(1));ai=new ShipAI(g,()=>.61)});
beforeEach(()=>ai.resetDoors());
const actor=(p:Point,yaw=0,face=-1)=>({pos:p,yaw,face});
describe('实船 B2 五门(含 RM-L02) + B1 楼梯厅',()=>{
  it('切片与原船门表一致，外部出口有封边',()=>{
    expect(g.doors.filter(d=>d.hinged).map(d=>d.pos[1]).sort()).toEqual([-31.875,-35.875,-35.875,-35.875,-35.875,-35.875].sort());
    expect(g.regions.some(r=>r.id==='RM-L02')).toBe(true);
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
    // No 1.8 m height cut any more: same cabin box means perceivable whatever the height (GDD §12.4 final ruling).
    expect(perceives(ai.nav,'drowned',a,[809,-32.65,-1])).toBe(true);
  });
  it('区域声波只拉本室和直连走廊，不串隔壁、对面或楼上',()=>{
    const source:Point=[806,-34.6,1.8],hall:Point=[806,-34.6,-1];
    // 房内战斗可隔门传到直连走廊 12m 内，且同房间绕柱也能听到
    expect(hearsFight(ai.nav,source,hall)).toBe(true);
    expect(hearsFight(ai.nav,source,[806,-34.6,2.1])).toBe(true);
    // 绝不拉隔壁房 RM-S04、对面房 n1/n2 或楼上 b1StairLobby
    for(const p of [[812,-34.6,3],[805,-34.6,-5],[811,-34.6,-5],[824,-30.6,-4.5]] as Point[])expect(hearsFight(ai.nav,source,p)).toBe(false);
    // 走廊战斗在关门时不穿墙拉侧室，开门且视线连通时才吸引
    expect(hearsFight(ai.nav,hall,source)).toBe(false);
    for(const d of g.doors){d.opened=true;d.progress=1;}
    expect(hearsFight(ai.nav,hall,source)).toBe(true);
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
  it('排查在抵达后徘徊满五秒，就地换锚点并避开门洞',()=>{
    const n=ai.nav.nearest('crab',[812,-35,1],n=>!!n.door&&n.door.rooms.includes('RM-S04'))!;
    const b=brainAt('crab',n,0),a=actor(n.p);
    b.phase='investigate';b.countdown=INVESTIGATE_TIME;b.patrolAnchor=[812,-35,4];b.lastKnownPos=n.p;
    for(const d of g.doors){d.progress=1;d.opened=true;}
    for(let i=0;i<99;i++)ai.tick(b,a,far,dt,false,1.4,false,[]);
    expect(b.phase).toBe('investigate');expect(b.countdown).toBeCloseTo(.05,2);
    for(let i=0;i<140&&b.phase==='investigate';i++)ai.tick(b,a,far,dt,false,1.4,false,[]);
    expect(b.phase).toBe('patrol');expect(len3(b.patrolAnchor,n.p)).toBeGreaterThan(1);
  });
  it('重傀在 RM-L02 标准门前停止，巨蛛有从实墙潜伏位转入走廊的合法路径',()=>{
    expect(bodies.juggernaut.width).toBe(1.78*MONSTER_SCALE.juggernaut);expect(MONSTER_STATS.juggernaut.size[0]).toBe(1.15*MONSTER_SCALE.juggernaut);
    const j=ai.spawn('juggernaut',[799,-34.8,-2.5],'RM-L02',0);
    const r=ai.nav.path('juggernaut',j.patrolAnchor,[806,-34.6,-1]);
    expect(r.reached).toBe(false);expect(r.steps.every(n=>n.r.id==='RM-L02')).toBe(true);
    for(const s of g.squad.filter(s=>s.kind==='spider')){
      const b=ai.spawn('spider',s.pos,s.region,0);
      expect(b.face).toBeGreaterThanOrEqual(0);
      expect(ai.nav.path('spider',b.patrolAnchor,[811,-35.4,-1]).reached).toBe(true);
    }
  });
  it('追出空间限额后前探并徘徊 5s，脱战安全点迁至当前楼层',()=>{
    for(const d of g.doors){d.opened=true;d.progress=1;}
    const anchor=ai.nav.nearest('drowned',[800,-34.5,-1],n=>n.r.id==='RM-L02')!.p;
    const n=ai.nav.nearest('drowned',[817.8,-34.5,-1],n=>n.r.id==='westCorridor')!;
    const b=brainAt('drowned',n,0),a=actor(n.p,Math.PI/2);
    b.phase='chase';b.patrolAnchor=anchor;b.travelled=ai.nav.anchorDistance('drowned',anchor,n.p);
    for(let i=0;i<30&&b.phase==='chase';i++)ai.tick(b,a,[819.9,-34.5,-2.6],dt,false,1.8,false,[]);
    expect(b.phase).toBe('investigate');expect(b.travelled).toBeLessThanOrEqual(CHASE_LEASH+.25);
    for(let i=0;i<200&&(b.phase as string)==='investigate';i++)ai.tick(b,a,far,dt,false,1.8,false,[]);
    expect(b.phase).toBe('patrol');expect(b.travelled).toBe(0);
    expect(ai.nav.region(b.patrolAnchor)?.min[1]).toBe(n.r.min[1]);
  });
  it('排查结束后巨蛛重新爬上当前房间的高墙',()=>{
    const n=ai.nav.nearest('spider',[806,-35.4,2.5],n=>n.r.id==='RM-M03'&&n.face<0)!;
    const b=brainAt('spider',n,0),a=actor(n.p);b.phase='investigate';b.countdown=3;
    for(let i=0;i<230&&b.phase==='investigate';i++)ai.tick(b,a,far,dt,false,4.3,false,[]);
    expect(b.phase).toBe('patrol');expect(b.home).toBe('RM-M03');expect(b.face).toBeGreaterThanOrEqual(0);
    expect(a.pos[1]+36).toBeGreaterThan(2);
  });
  it('沙盒入口、HUD、K 与 F6 同时恢复编队和六扇门',()=>{
    const s=createShipArena(g);expect(s.targets).toHaveLength(8);expect(arenaHud(s).status).toContain('锚点');
    stepMonsterArena(s,{...input,toggleMode:true},dt);expect(s.arena.mode).toBe('passive');
    s.targets[0].hp=0;g.doors[3].opened=true;g.doors[3].progress=1;
    stepMonsterArena(s,{...input,spawn:6},dt);
    expect(s.targets).toHaveLength(8);expect(s.targets.every(t=>t.hp===t.maxHp)).toBe(true);
    expect(g.doors.filter(d=>d.hinged).every(d=>!d.opened&&d.progress===0)).toBe(true);
  });
});

describe('60fps 实机交互轨迹压测（ASSETS-3B2-P2 八大场景）',()=>{
  const dt60=1/60;
  const freshArena=()=>createShipArena(shipGallery(shipLayout(1)));

  it('① 按 E 冲刺击退靠墙电鳗零报错不越界且保留顶梁净空',()=>{
    const s=freshArena(),ship=s.arena.ship!;
    const eel=s.targets.find(t=>t.monster!.kind==='eel')!;
    // 把电鳗放在靠近走廊北墙处，玩家贴近并朝北墙方向多次 E 冲刺 + 喷子击退
    const wallSpot=ship.nav.nearest('eel',[815,-34.2,-2.35],n=>n.r.id==='westCorridor')!;
    eel.pos=wallSpot.p;
    s.position=[wallSpot.p[0],wallSpot.p[1],wallSpot.p[2]+1.35];
    for(let round=0;round<3;round++){
      s.charges=3;s.shotgunLoaded=4;
      // 玩家面朝 -Z（yaw=0）冲刺撞击电鳗
      stepMonsterArena(s,{...input,yaw:0,pitch:0,dash:true},dt60);
      for(let f=0;f<45;f++){
        stepMonsterArena(s,{...input,yaw:0,pitch:0},dt60);
        const r=ship.nav.region(eel.pos);
        expect(r).toBeDefined();
        expect(ship.nav.isValid('eel',eel.pos,-1)).toBe(true);
        if(r&&!r.shaft)expect(eel.pos[1]).toBeLessThanOrEqual(ship.nav.maxSwimY('eel',eel.pos,r)+.02);
      }
      // 再补一发喷子强击退
      eel.hp=eel.maxHp;
      s.position=[eel.pos[0],eel.pos[1],Math.min(eel.pos[2]+1.8,0.4)];
      stepMonsterArena(s,{...input,slot:4,yaw:0,pitch:0,pressed:true},dt60);
      for(let f=0;f<45;f++){
        stepMonsterArena(s,{...input,yaw:0,pitch:0},dt60);
        expect(ship.nav.region(eel.pos)).toBeDefined();
        expect(ship.nav.isValid('eel',eel.pos,-1)).toBe(true);
      }
    }
  });

  it('② 寄居蟹过门期间被破盾击退不卡死、顺利进出',()=>{
    const s=freshArena(),ship=s.arena.ship!;
    const crab=s.targets.find(t=>t.monster!.kind==='crab')!;
    const door=ship.gallery.doors.find(d=>d.rooms.includes('RM-S04'))!;
    door.opened=true;door.progress=1;ship.updateDoors(0);
    // 让寄居蟹走到 RM-S04 门口中段
    const midDoor=ship.nav.nearest('crab',[812,-35.2,1.0],n=>!!n.door&&n.door.rooms.includes('RM-S04'))!;
    crab.pos=midDoor.p;
    const b=ship.brains.get(crab.id)!;b.phase='chase';b.path=[];b.repath=0;
    // 在门口用近距喷子破盾并施加横向/斜向强击退（含破壳狂暴额外击退）
    s.position=[812.35,-35.15,-0.25];
    for(let shot=0;shot<3&&crab.shield;shot++){
      s.cooldown=0;s.shotgunLoaded=4;
      const yawToCrab=Math.atan2(crab.pos[0]-s.position[0],-(crab.pos[2]-s.position[2]));
      const dy=crab.pos[1]-s.position[1],flat=Math.hypot(crab.pos[0]-s.position[0],crab.pos[2]-s.position[2])||1;
      stepMonsterArena(s,{...input,slot:4,yaw:yawToCrab,pitch:Math.atan2(dy,flat),pressed:true},dt60);
      for(let f=0;f<14;f++){
        stepMonsterArena(s,{...input,yaw:yawToCrab},dt60);
        expect(ship.nav.region(crab.pos)).toBeDefined();
        expect(ship.nav.isValid('crab',crab.pos,-1)).toBe(true);
      }
    }
    expect(crab.shield).toBe(false);
    expect(crab.monster!.rage).toBe(true);
    // 玩家退到走廊中段，确认破盾寄居蟹不会卡死在门框，能顺利走出 RM-S04 进入 westCorridor
    s.position=[812,-34.8,-1.32];
    let enteredCorridor=false;
    for(let f=0;f<360;f++){
      stepMonsterArena(s,{...input},dt60);
      expect(ship.nav.region(crab.pos)).toBeDefined();
      if(ship.nav.region(crab.pos)?.id==='westCorridor'&&crab.pos[2]<.2){enteredCorridor=true;break;}
    }
    expect(enteredCorridor).toBe(true);
  });

  it('③ 储藏室巨蛛飞扑绝不卡箱顶死锁，能正常落地续追与 5s 排查后回高墙',()=>{
    const s=freshArena(),ship=s.arena.ship!;
    const spider=s.targets.find(t=>t.monster!.kind==='spider'&&ship.brains.get(t.id)!.home==='n2')!;
    const m=spider.monster!,b=ship.brains.get(spider.id)!;
    // 模拟巨蛛在 n2 储藏室货箱上方正坠落（典型 1.06m 货箱顶）
    const n2=ship.gallery.regions.find(r=>r.id==='n2')!;
    const crateBox=ship.gallery.solids.find(box=>
      box.min[0]>n2.min[0]+.2&&box.max[0]<n2.max[0]-.2&&
      box.min[2]>n2.min[2]+.2&&box.max[2]<n2.max[2]-.2&&
      box.max[1]-n2.min[1]>=.8&&box.max[1]-n2.min[1]<=1.5)!;
    expect(crateBox).toBeDefined();
    spider.pos=[(crateBox.min[0]+crateBox.max[0])/2,crateBox.max[1]+.6,(crateBox.min[2]+crateBox.max[2])/2];
    m.surface=AIR;m.phase='fall';m.phaseTime=0;m.velocity=[0,-1.5,0];
    b.phase='chase';
    s.position=[811,-34.8,-4.5];
    // 跑 60fps 直到脱离空中状态
    for(let f=0;f<150&&m.surface===AIR;f++)stepMonsterArena(s,{...input},dt60);
    expect(m.surface).not.toBe(AIR);
    // 落地后必须位于合法可达导航图上，且不在孤立箱顶卡死
    expect(ship.nav.isValid('spider',spider.pos,m.surface)).toBe(true);
    if(m.surface===FLOOR)expect(spider.pos[1]-n2.min[1]).toBeLessThan(.75);
    // 玩家离开后，巨蛛必须能走完 5s 排查并爬回 n2 高墙，绝不卡在「排查 0.0s」
    s.position=far;
    b.phase='investigate';b.countdown=INVESTIGATE_TIME;b.probing=false;b.path=[];
    for(let f=0;f<900&&b.phase==='investigate';f++)stepMonsterArena(s,{...input},dt60);
    expect(b.phase).toBe('patrol');
    expect(b.face).toBeGreaterThanOrEqual(0);
    expect(spider.pos[1]-n2.min[1]).toBeGreaterThan(2.0);
  });

  it('④ 溺尸绕柱追击不半路急刹、失联前探并徘徊 5.0s 后换锚，全程保留顶部净空',()=>{
    const s=freshArena(),ship=s.arena.ship!;
    const drowned=s.targets.find(t=>t.monster!.kind==='drowned'&&ship.brains.get(t.id)!.home==='westCorridor')!;
    const b=ship.brains.get(drowned.id)!;
    // 让玩家在走廊内来回溜溺尸超过 22m 累计路程（但净离锚点 < 10m），绝不半路急刹脱战
    const anchor=b.patrolAnchor;
    let totalMoved=0,prev=drowned.pos;
    for(let f=0;f<1250;f++){
      const tSec=f*dt60;
      s.position=[anchor[0]+Math.sin(tSec*1.1)*4.2,anchor[1],anchor[2]+Math.cos(tSec*1.7)*.6];
      stepMonsterArena(s,{...input},dt60);
      totalMoved+=len3(prev,drowned.pos);prev=drowned.pos;
      const r=ship.nav.region(drowned.pos)!;
      expect(r).toBeDefined();
      if(!r.shaft){
        const ceil=ship.nav.ceilingAt('drowned',drowned.pos,r);
        const headClear=ceil-(drowned.pos[1]+Math.max(bodies.drowned.height/2,MONSTER_STATS.drowned.size[1]/2));
        expect(headClear).toBeGreaterThanOrEqual(SWIM_HEADROOM-.04);
      }
    }
    expect(totalMoved).toBeGreaterThan(19);
    expect(b.phase).toBe('chase');
    // 校验高挑大舱 RM-L02 顶部自适应净空明显高于 4m 走廊
    const hold=ship.gallery.regions.find(r=>r.id==='RM-L02')!;
    const corr=ship.gallery.regions.find(r=>r.id==='westCorridor')!;
    expect(ship.nav.maxSwimY('drowned',[798,-34.5,-2.5],hold)).toBeGreaterThan(ship.nav.maxSwimY('drowned',[810,-34.5,-1],corr)+2.5);
    // 玩家逃入无怪隔间脱视：溺尸继续前探，再进入 5.0s 徘徊（位置和朝向都有明显活动），最终安全换锚
    const doorS04=ship.gallery.doors.find(d=>d.rooms.includes('RM-S04'))!;
    doorS04.opened=false;doorS04.progress=0;ship.updateDoors(0);
    // The old far-away spot is open sea now (a safe zone); escape to the farthest cabin instead.
    const mid=(r:ShipGallery['regions'][number]):Point=>[(r.min[0]+r.max[0])/2,r.min[1]+1,(r.min[2]+r.max[2])/2];
    s.position=mid(ship.gallery.regions.filter(r=>!r.shaft).sort((x,y)=>len3(mid(y),drowned.pos)-len3(mid(x),drowned.pos))[0]);
    let sawInvestigate=false,wanderDist=0;
    const yaws=new Set<number>();
    let invPrev:Point|null=null;
    for(let f=0;f<900;f++){
      stepMonsterArena(s,{...input},dt60);
      if(b.phase==='investigate'){
        if(!sawInvestigate){sawInvestigate=true;expect(b.countdown).toBeGreaterThan(4.5);}
        if(!b.probing&&b.countdown>0){
          if(invPrev)wanderDist+=len3(invPrev,drowned.pos);
          invPrev=drowned.pos;
          yaws.add(Math.round(drowned.monster!.yaw*10));
        }
      }
      if(sawInvestigate&&b.phase==='patrol')break;
    }
    expect(sawInvestigate).toBe(true);
    expect(wanderDist).toBeGreaterThan(.5);
    expect(yaws.size).toBeGreaterThan(3);
    expect(b.phase).toBe('patrol');
  });

  it('⑤ 电鳗保持 5.5–8.5m 中远程游弋，被突脸急退沿走廊滑行绝不撞墙卡死',()=>{
    const s=freshArena(),ship=s.arena.ship!;
    const eel=s.targets.find(t=>t.monster!.kind==='eel')!;
    const m=eel.monster!,b=ship.brains.get(eel.id)!;
    // 把玩家放在距电鳗 7.5m 的走廊内，电鳗开战后（含 2.5s 后摇）应保持中距离游弋而非贴脸
    eel.pos=ship.nav.nearest('eel',[815,-34.2,-1],n=>n.r.id==='westCorridor')!.p;
    b.phase='chase';b.patrolAnchor=eel.pos;
    s.position=[807.5,-34.2,-1];
    let minDist=Infinity;
    for(let f=0;f<240;f++){
      stepMonsterArena(s,{...input},dt60);
      const d=len3(eel.pos,s.position);
      if(d<minDist)minDist=d;
      expect(ship.nav.isValid('eel',eel.pos,-1)).toBe(true);
    }
    expect(minDist).toBeGreaterThan(4.8);
    // 玩家突然贴脸逼近靠墙的电鳗（< 4m）：触发智能急退，沿走廊拉开距离且绝不卡墙
    const cornerSpot=ship.nav.nearest('eel',[815,-34.2,-2.25],n=>n.r.id==='westCorridor')!.p;
    eel.pos=cornerSpot;m.phase='chase';m.fleeCooldown=0;m.cooldown=2;
    s.position=[cornerSpot[0],cornerSpot[1],cornerSpot[2]+2.0];
    const startDist=len3(eel.pos,s.position);
    let fled=false;
    for(let f=0;f<45;f++){
      stepMonsterArena(s,{...input},dt60);
      if((m.phase as string)==='flee')fled=true;
      expect(ship.nav.isValid('eel',eel.pos,-1)).toBe(true);
    }
    expect(fled).toBe(true);
    expect(len3(eel.pos,s.position)).toBeGreaterThan(startDist+1.0);
  });

  it('⑥ 房内与走廊开火真实吸引区域内各怪（不限巨蛛），绝不串隔壁房或楼上',({onTestFinished})=>{
    const random=vi.spyOn(Math,'random').mockReturnValue(.61);
    onTestFinished(()=>{random.mockRestore();});
    // 场景 A：玩家在 RM-M03 工坊开火，吸引本室巨蛛和直连走廊 12m 内溺尸（即使门关着），不拉 RM-S04 寄居蟹、n1/n2 与楼上 B1 溺尸
    const s1=freshArena(),ship1=s1.arena.ship!;
    s1.position=[806,-34.6,2.8];
    const sleeper=s1.targets.find(t=>ship1.brains.get(t.id)!.home==='n1')!;
    sleeper.pos=[803.5,-34.6,-6];
    stepMonsterArena(s1,{...input,slot:4,yaw:0,pressed:true},dt60);
    for(let f=0;f<10;f++)stepMonsterArena(s1,{...input},dt60);
    const hallDrowned=s1.targets.find(t=>t.monster!.kind==='drowned'&&ship1.brains.get(t.id)!.home==='westCorridor')!;
    const crab=s1.targets.find(t=>t.monster!.kind==='crab')!;
    const n1Drowned=s1.targets.find(t=>t.monster!.kind==='drowned'&&ship1.brains.get(t.id)!.home==='n1')!;
    const b1Drowned=s1.targets.find(t=>t.monster!.kind==='drowned'&&ship1.brains.get(t.id)!.home==='b1StairLobby')!;
    expect(ship1.brains.get(hallDrowned.id)!.phase).toBe('chase');
    expect(ship1.brains.get(crab.id)!.phase).toBe('patrol');
    expect(ship1.brains.get(n1Drowned.id)!.phase).toBe('patrol');
    expect(ship1.brains.get(b1Drowned.id)!.phase).toBe('patrol');
    // 场景 B：玩家在走廊开火，同走廊 12m 内的溺尸和电鳗都被吸引（不限巨蛛），关门侧室和楼上保持巡逻
    const s2=freshArena(),ship2=s2.arena.ship!;
    s2.position=[812,-34.6,-1];
    stepMonsterArena(s2,{...input,slot:4,yaw:Math.PI/2,pressed:true},dt60);
    for(let f=0;f<10;f++)stepMonsterArena(s2,{...input},dt60);
    const d2=s2.targets.find(t=>t.monster!.kind==='drowned'&&ship2.brains.get(t.id)!.home==='westCorridor')!;
    const e2=s2.targets.find(t=>t.monster!.kind==='eel')!;
    const crab2=s2.targets.find(t=>t.monster!.kind==='crab')!;
    const b12=s2.targets.find(t=>t.monster!.kind==='drowned'&&ship2.brains.get(t.id)!.home==='b1StairLobby')!;
    expect(ship2.brains.get(d2.id)!.phase).toBe('chase');
    expect(ship2.brains.get(e2.id)!.phase).toBe('chase');
    expect(ship2.brains.get(crab2.id)!.phase).toBe('patrol');
    expect(ship2.brains.get(b12.id)!.phase).toBe('patrol');
  });

  it('⑦ 门扇打开过程零碰撞、不冻门、不卡怪、平稳直穿门洞',()=>{
    const s=freshArena(),ship=s.arena.ship!;
    const door=ship.gallery.doors.find(d=>d.rooms.includes('RM-S04'))!;
    const baseSolids=ship.gallery.solids.length;
    expect(doorClosed(door)).toBe(true);
    expect(ship.solids.length).toBeGreaterThan(baseSolids);
    // 打开瞬间即使 progress 还在摆动，该门立即移除碰撞体并放行视线和通行
    const beforeCount=ship.solids.length;
    door.opened=true;
    for(const p of [.01,.2,.5,.8,1]){
      door.progress=p;
      ship.updateDoors(0,[{pos:[812,-35,1],half:[.6,.7,.6]}]);
      expect(doorClosed(door)).toBe(false);
      expect(ship.solids.length).toBe(beforeCount-1);
      expect(ship.nav.sight([812,-34.8,2],[812,-34.8,0])).toBe(true);
      expect(ship.nav.canMove('crab',[812,-35.2,1.6],[812,-35.2,.4],-1)).toBe(true);
    }
    // 验证怪物和玩家同站门弧内时，门依然在 0.25s 内顺利开满 1.0，不回退冻结
    door.opened=true;door.progress=0;
    for(let f=0;f<20;f++)ship.updateDoors(dt60,[{pos:[812,-35,1],half:[.7,.7,.7]}]);
    expect(door.progress).toBeCloseTo(1,3);
  });

  it('⑧ RM-L02 潜航傀遭门口贴脸挑衅会砸地，遭远距隔门黑枪会主动侧移找掩体规避',()=>{
    const s=freshArena(),ship=s.arena.ship!;
    const jug=s.targets.find(t=>t.monster!.kind==='juggernaut')!;
    const b=ship.brains.get(jug.id)!;
    expect(b.home).toBe('RM-L02');
    const door=ship.gallery.doors.find(d=>d.rooms.includes('RM-L02'))!;
    door.opened=true;door.progress=1;ship.updateDoors(0);
    // 场景 A：玩家站在门外 <= 2.6m 贴脸挑衅，潜航傀冲到门框并发动重锤砸地冲击波
    const nearDoor=ship.nav.nearest('juggernaut',[800.8,-34.8,-1],n=>n.r.id==='RM-L02'&&!n.door)!;
    jug.pos=nearDoor.p;b.phase='chase';
    s.position=[803.6,-35.2,-1];
    let slammed=false;
    for(let f=0;f<180;f++){
      stepMonsterArena(s,{...input},dt60);
      if(s.events.some(e=>e.kind==='monsterStrike'&&e.monster==='juggernaut')){slammed=true;break;}
    }
    expect(slammed).toBe(true);
    // 场景 B：玩家退到门外 6m 远距隔门开黑枪，潜航傀立刻进入规避并侧移到脱离玩家直线视线（LOS）的掩体后
    const s2=freshArena(),ship2=s2.arena.ship!;
    const jug2=s2.targets.find(t=>t.monster!.kind==='juggernaut')!;
    const b2=ship2.brains.get(jug2.id)!;
    const door2=ship2.gallery.doors.find(d=>d.rooms.includes('RM-L02'))!;
    door2.opened=true;door2.progress=1;ship2.updateDoors(0);
    const exposed=ship2.nav.nearest('juggernaut',[800.5,-34.8,-1],n=>n.r.id==='RM-L02'&&!n.door)!;
    jug2.pos=exposed.p;
    s2.position=[808.0,-34.8,-1];
    expect(ship2.nav.sight(jug2.pos,s2.position)).toBe(true);
    // 玩家朝 -X（yaw = -Math.PI/2）向潜航傀开枪
    stepMonsterArena(s2,{...input,slot:3,yaw:-Math.PI/2,pitch:0,pressed:true},dt60);
    let evaded=false,brokeLos=false;
    for(let f=0;f<240;f++){
      stepMonsterArena(s2,{...input},dt60);
      if(b2.evading)evaded=true;
      if(evaded&&!ship2.nav.sight(jug2.pos,s2.position)){brokeLos=true;break;}
    }
    expect(evaded).toBe(true);
    expect(brokeLos).toBe(true);
    expect(ship2.nav.region(jug2.pos)?.id).toBe('RM-L02');
  });
  it('重砸冲击波从潜航傀脚底量高度，脚底抬高时仍能眩晕紧贴地面的范围内目标',()=>{
    const s=freshArena(),ship=s.arena.ship!;
    const jug=s.targets.find(t=>t.monster!.kind==='juggernaut')!,m=jug.monster!;
    s.targets=[jug];
    const stand=ship.nav.nearest('juggernaut',[800.5,-34.8,-1],n=>n.r.id==='RM-L02'&&!n.door)!;
    const [x,,z]=stand.p,floor=stand.r.min[1],center=MONSTER_STATS.juggernaut.center;
    jug.pos=[x,floor+center+.5,z];
    s.position=[x+.8,floor+1.6,z];
    Object.assign(m,{yaw:-Math.PI/2,phase:'windup',phaseTime:0,phaseLength:dt60});
    stepMonsterArena(s,input,dt60);
    expect(s.hp).toBe(100);
    expect(s.stun).toBe(ARENA_TUNING.slamWaveStun);
  });
});

describe('3B2-P4 寄居蟹：攻击盒竖直容差与破壳后电锯不再越锯越远',()=>{
  const DT=1/60;
  const arenaCrab=(ahead:number,active:boolean)=>{
    const s=createArena(ARENA_LAYOUT,[]);
    stepMonsterArena(s,{...input,spawn:4,toggleMode:active},DT);
    const t=s.targets[0],m=t.monster!;
    t.pos=[s.position[0],t.pos[1],s.position[2]-ahead];m.yaw=0;m.fwd=[0,0,1];
    return {s,t,m};
  };
  it('玩家球心离地 1.9 m 时寄居蟹打不中，离地 1.25 m 时打中',()=>{
    expect(ARENA_TUNING.meleeVerticalSlack.crab).toBe(.55*MONSTER_SCALE.crab);
    for(const [height,hit] of [[1.9,false],[1.25,true]] as const){
      const {s,m}=arenaCrab(1.3,true);
      let attacked=false;
      for(let f=0;f<240&&!(attacked&&m.phase==='recover');f++){
        s.position=[s.position[0],ARENA_FLOOR+height,s.position[2]];
        stepMonsterArena(s,{...input},DT);
        if(m.phase==='windup')attacked=true;
      }
      expect(attacked).toBe(true);
      expect(s.hp<100).toBe(hit);
    }
  });
  it('被动站定持续电锯 3 s，破壳寄居蟹与玩家距离增量 ≤ 0.3 m',()=>{
    const {s,t,m}=arenaCrab(1.4,false);
    stepMonsterArena(s,{...input,slot:5},DT);
    t.shield=false;stepMonsterArena(s,{...input},DT);
    expect(m.rage).toBe(true);
    const flat=()=>Math.hypot(t.pos[0]-s.position[0],t.pos[2]-s.position[2]),d0=flat(),hp0=t.hp;
    for(let f=0;f<180;f++)stepMonsterArena(s,{...input,held:true},DT);
    expect(t.hp).toBeLessThan(hp0);
    expect(flat()-d0).toBeLessThanOrEqual(.3);
  });
});

describe('3B2-P6 实船怪物 AI 体验收口',()=>{
  const DT=1/60;
  const fresh=()=>createShipArena(shipGallery(shipLayout(1)));
  it('寄居蟹面对头顶悬停玩家照常挥空出招，超出竖直容差不掉血',()=>{
    const s=fresh(),ship=s.arena.ship!;
    const crab=s.targets.find(t=>t.monster!.kind==='crab')!,b=ship.brains.get(crab.id)!;
    s.targets=[crab];b.phase='chase';
    let swung=false;
    for(let f=0;f<240;f++){
      s.position=[crab.pos[0]+.5,-33.1,crab.pos[2]-.3];
      stepMonsterArena(s,{...input},DT);
      if(crab.monster!.phase==='windup')swung=true;
    }
    expect(swung).toBe(true);
    expect(s.hp).toBe(100);
  });
  it('排查（眺望）或放弃冷却期间受击 / 贴脸，下一拍立即重锁追击并保持',()=>{
    const look=ai.spawn('drowned',[808,-34.5,-1],'westCorridor',0),a=actor(look.patrolAnchor,Math.PI/2);
    look.phase='investigate';look.countdown=INVESTIGATE_TIME;
    const behind:Point=[a.pos[0]-1.6,a.pos[1],a.pos[2]];
    expect(perceives(ai.nav,'drowned',a,behind)).toBe(false);
    ai.tick(look,a,behind,dt,false,1.8,false,[]);
    expect(look.phase).toBe('chase');
    const hurt=ai.spawn('drowned',[808,-34.5,-1],'westCorridor',1),h=actor(hurt.patrolAnchor,Math.PI/2);
    hurt.phase='investigate';
    const hidden:Point=[805,-34.6,-5];
    ai.tick(hurt,h,hidden,dt,false,1.8,false,[],true);
    expect(hurt.phase).toBe('chase');
    for(let i=0;i<20;i++)ai.tick(hurt,h,hidden,dt,false,1.8,false,[]);
    expect(hurt.phase).toBe('chase');
    const calm=ai.spawn('drowned',[808,-34.5,-1],'westCorridor',2),c=actor(calm.patrolAnchor,Math.PI/2);
    calm.grace=3;calm.graceProbe=.4;
    ai.tick(calm,c,[c.pos[0]+1.5,c.pos[1],c.pos[2]],dt,false,1.8,false,[]);
    expect(calm.phase).toBe('chase');
    expect(calm.grace).toBe(0);
  });
  it('直线可达时溺尸直游',()=>{
    const b=ai.spawn('drowned',[808,-34.5,-1],'westCorridor',3),a=actor(b.patrolAnchor,Math.PI/2);
    b.phase='chase';
    const player:Point=[a.pos[0]+4,a.pos[1]+.3,a.pos[2]];
    ai.tick(b,a,player,dt,false,1.8,false,[]);
    expect(b.path).toHaveLength(1);
    expect(len3(b.path[0].p,player)).toBeLessThan(.4);
  });
  it('同房一只怪直视追击时同步唤醒同房巡逻怪，隔壁房与楼上不受影响',({onTestFinished})=>{
    const random=vi.spyOn(Math,'random').mockReturnValue(.61);
    onTestFinished(()=>{random.mockRestore();});
    const s=fresh(),ship=s.arena.ship!;
    const hall=s.targets.find(t=>t.monster!.kind==='drowned'&&ship.brains.get(t.id)!.home==='westCorridor')!;
    const eel=s.targets.find(t=>t.monster!.kind==='eel')!;
    const others=s.targets.filter(t=>t!==hall&&t!==eel);
    // 观察期内侧室怪原地等待，避免巡逻到门口后自行看见玩家。
    for (const other of others) ship.brains.get(other.id)!.wait = 1;
    ship.brains.get(hall.id)!.phase='chase';
    s.position=[hall.pos[0]+2,hall.pos[1],hall.pos[2]];
    expect(ship.nav.sight(hall.pos,s.position)).toBe(true);
    // 侧室巡逻怪自己看不见玩家：只验证同房共享，不混入正当目视。
    for(const o of others)expect(ship.nav.sight(o.pos,s.position)).toBe(false);
    const ids=ship.shareTargets(.5,s.targets,s.position);
    expect(ids.has(eel.id)).toBe(true);
    for(const o of others)expect(ids.has(o.id)).toBe(false);
    for(let f=0;f<40;f++)stepMonsterArena(s,{...input},DT);
    expect(ship.brains.get(eel.id)!.phase).toBe('chase');
    for(const o of others)expect(ship.brains.get(o.id)!.phase).toBe('patrol');
  });
});

describe('3B2-P7 楼梯井安全区、同层活动与巨蛛本房走墙',()=>{
  const DT=1/60;
  const fresh=()=>createShipArena(shipGallery(shipLayout(1)));
  const inShaft:Point=[822,-34.5,.5],exit:Point=[819,-34.5,-.5];
  it('任何怪的寻路图都不含楼梯井节点，也不经楼梯井跨层；怪的身体判定不进楼梯井',()=>{
    for(const k of ['drowned','eel','spider','crab','juggernaut'] as const){
      expect(ai.nav.nodes(k).some(n=>!!n.r.shaft||!!n.door?.rooms.some(id=>id.endsWith('-V4')))).toBe(false);
      expect(ai.nav.isValid(k,inShaft)).toBe(false);
    }
    expect(ai.nav.path('drowned',[816,-34.5,-1],[824,-30.6,-4.5]).reached).toBe(false);
    expect(ai.nav.path('eel',[816,-34.5,-1],[824,-30.6,-4.5]).reached).toBe(false);
    expect(ai.nav.canMove('drowned',[819.5,-34.5,0],[820.5,-34.5,0],-1)).toBe(false);
  });
  it('追到楼梯井门口的怪不进入，就地停望 1 s 后回原巡逻锚点巡逻，全程不再追击',()=>{
    for(const d of g.doors){d.opened=true;d.progress=1;}
    const home=ai.nav.nearest('drowned',[808,-34.5,-1],n=>n.r.id==='westCorridor')!;
    const n=ai.nav.nearest('drowned',[815,-34.5,-1],n=>n.r.id==='westCorridor')!;
    const b=brainAt('drowned',n,0),a=actor(n.p,Math.PI/2);
    b.patrolAnchor=home.p;b.phase='chase';
    const door=g.doors.find(d=>d.rooms.includes('B2-V4'))!;
    let watched=0,nearDoor=Infinity,back=false;
    for(let i=0;i<600;i++){
      ai.tick(b,a,inShaft,dt,i<10,1.8,true,[],i<10);
      expect(ai.nav.region(a.pos)?.shaft).toBeFalsy();
      expect(b.phase).not.toBe('chase');
      if((b.phase as string)==='watch'){watched+=dt;nearDoor=Math.min(nearDoor,Math.hypot(a.pos[0]-door.pos[0],a.pos[2]-door.pos[2]));}
      if((b.phase as string)==='patrol'&&watched>0&&len3(a.pos,home.p)<=PATROL_RADIUS.drowned+.5){back=true;break;}
    }
    expect(watched).toBeGreaterThan(WATCH_TIME-.1);expect(watched).toBeLessThan(WATCH_TIME+.1);
    expect(nearDoor).toBeLessThan(Infinity);
    expect(back).toBe(true);expect(len3(b.patrolAnchor,home.p)).toBe(0);
  });
  it('安全区内武器不出手、准心隐藏；出门即恢复',()=>{
    const s=fresh();
    s.position=inShaft;
    for(const slot of [1,6]){
      stepMonsterArena(s,{...input,slot},DT);
      const events=s.serial,mines=s.mines;
      for(let f=0;f<30;f++)stepMonsterArena(s,{...input,pressed:f===0,held:true,released:f===29},DT);
      expect(s.serial).toBe(events);expect(s.mines).toBe(mines);expect(s.pendingStrike).toBeNull();
    }
    expect(s.safe).toBe(true);expect(arenaHud(s).safe).toBe(true);
    s.position=exit;stepMonsterArena(s,{...input},DT);
    expect(s.safe).toBe(false);expect(arenaHud(s).safe).toBe(false);
  });
  it('玩家出门瞬间，同层水平 10 m 内的怪前往出门点排查；10 m 外与楼上怪不受影响',()=>{
    const s=fresh(),ship=s.arena.ship!;
    const near=s.targets.find(t=>t.monster!.kind==='eel')!;
    const far=s.targets.find(t=>t.monster!.kind==='drowned'&&ship.brains.get(t.id)!.home==='westCorridor')!;
    const up=s.targets.find(t=>ship.brains.get(t.id)!.home==='b1StairLobby')!;
    expect(Math.hypot(near.pos[0]-exit[0],near.pos[2]-exit[2])).toBeLessThan(SAFE_ZONE.startle);
    expect(Math.hypot(far.pos[0]-exit[0],far.pos[2]-exit[2])).toBeGreaterThan(SAFE_ZONE.startle);
    expect(Math.hypot(up.pos[0]-exit[0],up.pos[2]-exit[2])).toBeLessThan(SAFE_ZONE.startle);
    expect(ship.updateSafeZone(s.targets,inShaft).size).toBe(0);
    const ids=ship.updateSafeZone(s.targets,exit);
    const expected=s.targets.filter(t=>Math.hypot(t.pos[0]-exit[0],t.pos[2]-exit[2])<=SAFE_ZONE.startle&&ship.nav.sameDeck(t.pos,exit)).map(t=>t.id);
    expect(expected).toContain(near.id);
    expect([...ids].sort()).toEqual(expected.sort());
    expect(ids.has(far.id)).toBe(false);expect(ids.has(up.id)).toBe(false);
    const b=ship.brains.get(near.id)!;
    expect(b.phase).toBe('investigate');expect(b.probing).toBe(true);
    expect(len3(b.lastKnownPos,exit)).toBeLessThan(1.2);
    expect(ship.brains.get(far.id)!.phase).toBe('patrol');expect(ship.brains.get(up.id)!.phase).toBe('patrol');
    expect(ship.updateSafeZone(s.targets,exit).size).toBe(0);
  });
  it('玩家悬停在房内高处时，地面巨蛛比较地面与墙面路径后爬墙接近、在墙上咬到玩家，始终不离开本区域',()=>{
    const s=fresh(),ship=s.arena.ship!;
    const spider=s.targets.find(t=>t.monster!.kind==='spider'&&ship.brains.get(t.id)!.home==='RM-M03')!,b=ship.brains.get(spider.id)!;
    s.targets=[spider];
    const start=ship.nav.nearest('spider',[795,-35.6,1],n=>n.r.id==='RM-L02'&&n.face<0&&!n.door&&ship.nav.isReachableNode('spider',n))!;
    spider.pos=start.p;spider.monster!.surface=FLOOR;b.face=-1;b.patrolAnchor=start.p;b.home='RM-L02';b.path=[];b.phase='chase';
    const hover:Point=[787.4,-31.5,-2];
    let climbed=false,bit=false;
    for(let f=0;f<900&&!bit;f++){
      s.position=hover;
      spider.monster!.leapCooldown=99;
      stepMonsterArena(s,{...input},DT);
      expect(ship.nav.region(spider.pos)?.id).toBe('RM-L02');
      if(spider.monster!.surface>=0)climbed=true;
      if(s.hp<100&&spider.monster!.surface>=0)bit=true;
    }
    expect(climbed).toBe(true);expect(bit).toBe(true);
  });
  it('墙上巨蛛需回地面且飞扑冷却完毕时用飞扑下墙；冷却中则沿下墙边爬下',()=>{
    for(const cooldown of [0,99]){
      const s=fresh(),ship=s.arena.ship!;
      const spider=s.targets.find(t=>t.monster!.kind==='spider'&&ship.brains.get(t.id)!.home==='RM-M03')!,b=ship.brains.get(spider.id)!;
      s.targets=[spider];
      expect(spider.monster!.surface).toBeGreaterThanOrEqual(0);
      const goal:Point=[806,-34.6,-1.5];
      s.position=[817,-34.6,-2];
      b.phase='chase';b.lastKnownPos=goal;b.target=goal;b.path=[];b.repath=0;
      let leapt=false,floor=false;
      for(let f=0;f<240&&!floor;f++){
        spider.monster!.travelLeapCooldown=Math.min(spider.monster!.travelLeapCooldown,cooldown);
        if(cooldown)spider.monster!.travelLeapCooldown=cooldown;
        stepMonsterArena(s,{...input},DT);
        if(spider.monster!.phase==='leap')leapt=true;
        if(spider.monster!.surface===FLOOR)floor=true;
      }
      expect(floor).toBe(true);expect(leapt).toBe(cooldown===0);
    }
  });
});

describe('3B2-S7 安全区封口与 AI 底座止血',()=>{
  const DT=1/60;
  let shaft:ShipGallery['regions'][number],cz:number,sea:Point;
  beforeAll(()=>{
    shaft=g.regions.find(r=>r.shaft)!;cz=(shaft.min[2]+shaft.max[2])/2;
    sea=[Math.min(...g.regions.map(r=>r.min[0]))-5,-34.5,0];
  });
  /** A point whose horizontal inset from the shaft's -x boundary is exactly `inset`. */
  const at=(inset:number):Point=>[shaft.min[0]+inset,shaft.min[1]+1,cz];
  it('梯井安全区 0.28 m 进入 / 0.16 m 退出迟滞，门框处不抖动',()=>{
    expect(ai.nav.isInSafeZone(at(SAFE_ENTER-.02),false)).toBe(false);
    expect(ai.nav.isInSafeZone(at(SAFE_ENTER+.01),false)).toBe(true);
    expect(ai.nav.isInSafeZone(at(.2),true)).toBe(true);
    expect(ai.nav.isInSafeZone(at(.2),false)).toBe(false);
    expect(ai.nav.isInSafeZone(at(SAFE_EXIT-.01),true)).toBe(false);
  });
  it('船外海域整片是安全区，回到舱内恢复；破口外怪物无法移动出去，被挤出也会被拉回舱内',()=>{
    const s=createShipArena(g);
    s.position=sea;stepMonsterArena(s,{...input},DT);expect(s.safe).toBe(true);
    s.position=g.spawn;stepMonsterArena(s,{...input},DT);expect(s.safe).toBe(false);
    const n=ai.nav.nearest('drowned',[sea[0]+5,-34.5,0],n=>n.r.id==='RM-L02')!;
    expect(ai.nav.canMove('drowned',n.p,[sea[0],n.p[1],n.p[2]],-1)).toBe(false);
    const b=brainAt('drowned',n,0),a=actor([sea[0],n.p[1],n.p[2]]);
    ai.tick(b,a,g.spawn,DT,false,1.8,false,[]);
    expect(ai.nav.region(a.pos)).toBeTruthy();
  });
  it('玩家进安全区后追击怪就地停望 1 s（纯计时器，不挪位、不依赖路点），满时回锚点',()=>{
    const home=ai.nav.nearest('drowned',[808,-34.5,-1],n=>n.r.id==='westCorridor')!;
    const n=ai.nav.nearest('drowned',[815,-34.5,-1],n=>n.r.id==='westCorridor')!;
    const b=brainAt('drowned',n,0),a=actor(n.p,Math.PI/2);
    b.patrolAnchor=home.p;b.phase='chase';b.reached=false;b.path=[{p:home.p,r:home.r,id:-1,face:-1}];
    const safePlayer:Point=sea;
    ai.tick(b,a,safePlayer,DT,false,1.8,true,[]);
    expect(b.phase).toBe('watch');expect(b.path).toHaveLength(0);
    const at0=a.pos;let t=DT;
    while((b.phase as string)==='watch'&&t<3){ai.tick(b,a,safePlayer,DT,false,1.8,true,[]);t+=DT;if((b.phase as string)==='watch')expect(a.pos).toEqual(at0);}
    expect(t).toBeGreaterThan(WATCH_TIME-.05);expect(t).toBeLessThan(WATCH_TIME+.1);
    expect(b.phase).toBe('patrol');
  });
  it('够不着的目标（只能挥空）持续 5 s 必放弃，不被 reached 锁死；回到可攻距离立即打破冷静期',()=>{
    const n=ai.nav.nearest('crab',[815,-34.5,-1],n=>n.r.id==='westCorridor'&&n.face<0)!;
    const player:Point=[n.p[0]+1.2,n.p[1],n.p[2]];
    const b=brainAt('crab',n,0),a=actor(n.p,Math.PI/2);
    b.phase='chase';
    let t=0;
    for(;t<9&&b.phase==='chase';t+=DT)ai.tick(b,a,player,DT,false,1.4,true,[],false,null,false);
    expect(b.phase).toBe('patrol');expect(t).toBeLessThan(7);expect(b.grace).toBeGreaterThan(0);
    ai.tick(b,a,player,DT,false,1.4,true,[],false,null,true);
    expect(b.grace).toBe(0);
  });
  it('不同层不串楼：不再用 1.8 m 硬截断，同箱 / 竖向相交的挑高舱按真实包围盒判定',()=>{
    const [lo,hi]=[g.regions.reduce((m,r)=>r.min[1]<m.min[1]?r:m),g.regions.reduce((m,r)=>r.min[1]>m.min[1]?r:m)];
    const mid=(r:typeof lo):Point=>[(r.min[0]+r.max[0])/2,r.min[1]+1,(r.min[2]+r.max[2])/2];
    expect(ai.nav.sameDeck(mid(lo),mid(hi))).toBe(false);
    expect(ai.nav.verticallyLinked(mid(lo),mid(lo))).toBe(true);
    expect(hearsFight(ai.nav,mid(lo),mid(hi))).toBe(false);
  });
  it('地面 / 墙面怪互相排斥不叠成一只，也不贴穿玩家',()=>{
    const n=ai.nav.nearest('crab',[815,-34.5,-1],n=>n.r.id==='westCorridor'&&n.face<0)!;
    const b=brainAt('crab',n,0),a=actor(n.p);
    for(let i=0;i<120;i++)ai.tick(b,a,[n.p[0]+9,n.p[1],n.p[2]],DT,false,0,false,[n.p]);
    expect(len3(a.pos,n.p)).toBeGreaterThan(.6);
    const c=brainAt('crab',n,1),p=actor(n.p);
    for(let i=0;i<120;i++)ai.tick(c,p,[n.p[0]+.1,n.p[1],n.p[2]],DT,false,0,false,[]);
    expect(len3(p.pos,[n.p[0]+.1,n.p[1],n.p[2]])).toBeGreaterThan(.5);
  });
});

describe('S7-3B2-3 巨蛛专项、海草去碰撞、清空气面、广播开关、反顶牛与 F8 调试叠层',()=>{
  const DT=1/60;
  it('巨蛛 8.0m 同房不穿墙球形感应 + 8–12m 仇恨迟滞不瞬丢，不影响其他怪 130° 视野',()=>{
    // Use RM-L02's open starboard aisle (z = 2.5, clear of central forklift).
    const holdPos:Point=[790,-35.4,2.5];
    // Facing +X (yaw = PI/2), player 6.0m behind (-X) in same room: spider senses 360° within 8.0m.
    const sp=actor([796,-35.4,2.5],Math.PI/2);
    expect(perceives(ai.nav,'spider',sp,holdPos)).toBe(true);
    // Beyond 8.0m in same room -> not perceived before aggro; across room boundary -> not perceived.
    expect(perceives(ai.nav,'spider',sp,[787.2,-35.4,2.5])).toBe(false);
    expect(perceives(ai.nav,'spider',actor([801,-35.4,-1],Math.PI/2),[803,-35.4,-1])).toBe(false);
    // Non-spider keeps 130° horizontal cone (cannot see 4m behind).
    expect(perceives(ai.nav,'drowned',actor([796,-34.5,2.5],Math.PI/2),[792,-34.5,2.5])).toBe(false);
    // Aggro hysteresis: once chasing, pulling back to 10.5m (8–12m) with clear LOS keeps chase without instant drop.
    const n=ai.nav.nearest('spider',[799,-35.4,2],n=>n.r.id==='RM-L02'&&n.face<0)!;
    const b=brainAt('spider',n,0),a=actor(n.p,0);
    b.phase='chase';
    const pulled:Point=[788.5,-34.8,2];
    expect(len3(a.pos,pulled)).toBeGreaterThan(9);
    expect(len3(a.pos,pulled)).toBeLessThan(12);
    for(let i=0;i<120;i++)ai.tick(b,a,pulled,DT,false,0,false,[]);
    expect(b.phase).toBe('chase');
  });

  it('地面飞扑限高 2.2m + 高空目标先爬墙齐高并经 0.25–0.3s 预兆再扑下',()=>{
    const s=createShipArena(g),ship=s.arena.ship!;
    const spider=s.targets.find(t=>t.monster!.kind==='spider')!,m=spider.monster!,b=ship.brains.get(spider.id)!;
    s.targets=[spider];
    const start=ship.nav.nearest('spider',[791.5,-35.4,-2],n=>n.r.id==='RM-L02'&&n.face<0&&!n.door&&ship.nav.isReachableNode('spider',n))!;
    spider.pos=start.p;m.surface=FLOOR;b.face=-1;b.patrolAnchor=start.p;b.home='RM-L02';b.path=[];b.phase='chase';
    // Hover 3.4m above floor (> 2.2m ground-leap cap) and ~3.8m from bow wall (beyond wall bite, inside 5.5m pounce).
    const hover:Point=[790.0,-32.2,-2.0];
    let floorLeapt=false,climbed=false,peakTelegraph=0,telegraphY=-Infinity,pouncedFromWall=false;
    for(let f=0;f<900&&s.hp===100;f++){
      s.position=hover;
      const prevSurf=m.surface;
      stepMonsterArena(s,{...input},DT);
      expect(ship.nav.region(spider.pos)?.id).toBe('RM-L02');
      if(prevSurf===FLOOR&&m.phase==='leap')floorLeapt=true;
      if(m.surface>=0)climbed=true;
      if(m.leapTelegraph>0){
        peakTelegraph=Math.max(peakTelegraph,m.leapTelegraph);
        if(m.surface>=0)telegraphY=Math.max(telegraphY,spider.pos[1]);
      }
      if(prevSurf>=0&&m.phase==='leap')pouncedFromWall=true;
    }
    expect(floorLeapt).toBe(false);
    expect(climbed).toBe(true);
    expect(peakTelegraph).toBeGreaterThanOrEqual(SPIDER_LEAP_SLOTS.telegraph[0]-1e-6);
    expect(peakTelegraph).toBeLessThanOrEqual(SPIDER_LEAP_SLOTS.telegraph[1]+1e-6);
    expect(Math.abs(telegraphY-hover[1])).toBeLessThan(1.0);
    expect(pouncedFromWall).toBe(true);
    expect(s.hp).toBeLessThan(100);
  });

  it('赶路下墙飞扑 1.0s 无伤与主动攻击飞扑 5.0s 冷却分离',()=>{
    // 1) Travel drop off wall: 1.0s travel cooldown, 0 damage even when passing right by player, attack cooldown stays 0.
    const s1=createShipArena(g),ship1=s1.arena.ship!;
    const sp1=s1.targets.find(t=>t.monster!.kind==='spider'&&ship1.brains.get(t.id)!.home==='RM-M03')!,m1=sp1.monster!,b1=ship1.brains.get(sp1.id)!;
    s1.targets=[sp1];
    const goal:Point=[806,-34.6,-1.5];
    b1.phase='chase';b1.lastKnownPos=goal;b1.target=goal;b1.path=[];b1.repath=0;
    s1.position=[817,-34.6,-2];
    let travelLeapt=false;
    for(let f=0;f<240;f++){
      stepMonsterArena(s1,{...input},DT);
      if(m1.phase==='leap'){
        travelLeapt=true;
        expect(m1.leapKind).toBe('travel');
        // Put player directly on the spider's airborne body during travel drop: must deal 0 damage!
        s1.position=[...sp1.pos];
      }
      if(travelLeapt&&m1.surface===FLOOR)break;
    }
    expect(travelLeapt).toBe(true);
    expect(s1.hp).toBe(100);
    expect(m1.travelLeapCooldown).toBeGreaterThan(0.8);
    expect(m1.travelLeapCooldown).toBeLessThanOrEqual(SPIDER_LEAP_SLOTS.travelCooldown);
    expect(m1.attackLeapCooldown).toBe(0);

    // 2) Attack pounce: deals damage and applies 5.0s attackLeapCooldown while travelLeapCooldown stays 0.
    const s2=createShipArena(g),ship2=s2.arena.ship!;
    const sp2=s2.targets.find(t=>t.monster!.kind==='spider')!,m2=sp2.monster!,b2=ship2.brains.get(sp2.id)!;
    s2.targets=[sp2];
    const start=ship2.nav.nearest('spider',[792,-35.4,2.5],n=>n.r.id==='RM-L02'&&n.face<0&&!n.door)!;
    sp2.pos=start.p;m2.surface=FLOOR;m2.cooldown=0;b2.face=-1;b2.patrolAnchor=start.p;b2.home='RM-L02';b2.phase='chase';
    s2.position=[start.p[0]+4.0,start.p[1]+1.0,start.p[2]];
    let attackLeapt=false,landed=false;
    for(let f=0;f<300&&!landed;f++){
      stepMonsterArena(s2,{...input},DT);
      if(m2.phase==='leap'&&m2.leapKind==='attack')attackLeapt=true;
      if(attackLeapt&&m2.surface===FLOOR)landed=true;
    }
    expect(attackLeapt).toBe(true);
    expect(s2.hp).toBeLessThan(100);
    expect(landed).toBe(true);
    expect(m2.attackLeapCooldown).toBeGreaterThan(4.5);
    expect(m2.attackLeapCooldown).toBeLessThanOrEqual(SPIDER_LEAP_SLOTS.attackCooldown);
    expect(m2.travelLeapCooldown).toBe(0);
  });

  it('破口货舱海草无碰撞且无悬空空气可爬面，正常房间保留完整实墙',()=>{
    // Kelp tufts along RM-L02 walls/breach are decorative (no collision solid at their positions).
    const kelpSpots:Point[]=[[794-4.2,-35.7,-1-5.38],[794+4.35,-35.7,-1-5.28],[794+7.25,-35.7,-1-2.25]];
    for(const pt of kelpSpots) expect(ai.nav.clear(pt,pt,[.05,.05,.05])).toBe(true);
    // Every climbable face across the ship is grounded to its room floor, >= 2.4m tall, and clipped inside its room.
    for(const f of g.surfaces){
      const r=g.regions.find(r=>r.id===f.region)!;
      const lat=f.axis===0?2:0;
      expect(f.bottom).toBeLessThanOrEqual(r.min[1]+.5);
      expect(f.top-f.bottom).toBeGreaterThanOrEqual(2.4);
      expect(f.span[0]).toBeGreaterThanOrEqual(r.min[lat]-.01);
      expect(f.span[1]).toBeLessThanOrEqual(r.max[lat]+.01);
    }
    // No floating breach-overhead face exists over RM-L02's hull breach (x in 790..798, z around -6.78).
    const breachFaces=g.surfaces.filter(f=>f.region==='RM-L02'&&f.axis===2&&f.at<-6&&f.span[0]<798&&f.span[1]>790);
    expect(breachFaces).toHaveLength(0);
    // Normal spider rooms still keep complete solid walls.
    expect(g.surfaces.filter(f=>f.region==='RM-M03').length).toBeGreaterThanOrEqual(5);
    expect(g.surfaces.filter(f=>f.region==='n2').length).toBeGreaterThanOrEqual(5);
    expect(g.surfaces.filter(f=>f.region==='RM-L02').length).toBeGreaterThanOrEqual(10);
  });

  it('broadcastAggro = false 同步关闭同房目标共享与同伴呼救拉人，且 F8 / ?ai-debug=1 调试通道生效',()=>{
    const s=createShipArena(g,true),ship=s.arena.ship!;
    expect(s.arena.debug).toBe(true);
    expect(arenaHud(s).status).toContain('[AI DEBUG]');
    expect(arenaHud(s).keys).toContain('F8 调试叠层');
    stepMonsterArena(s,{...input,toggleDebug:true},DT);
    expect(s.arena.debug).toBe(false);
    expect(arenaHud(s).status).not.toContain('[AI DEBUG]');

    ship.broadcastAggro=false;
    const drowned=s.targets.find(t=>t.monster!.kind==='drowned'&&ship.brains.get(t.id)!.home==='westCorridor')!;
    const crab=s.targets.find(t=>t.monster!.kind==='crab')!;
    s.targets=[drowned,crab];
    const bd=ship.brains.get(drowned.id)!,bc=ship.brains.get(crab.id)!;
    // Drowned chases & sees player in RM-M03 (5m apart so no melee hit noise fires); crab faces away in the same room.
    drowned.pos=[804,-34.6,2.0];bd.phase='chase';
    crab.pos=[804,-35.0,5.6];crab.monster!.yaw=0;bc.phase='patrol';bc.patrolAnchor=[...crab.pos];bc.wait=5;bc.path=[];
    s.position=[809,-34.6,2.0];
    for(let f=0;f<60;f++)stepMonsterArena(s,{...input},DT);
    expect(bc.phase).toBe('patrol');
    expect(ship.shareTargets(1,s.targets,s.position).size).toBe(0);
  });

  it('被队友挡路卡滞 5s 必须放弃进入冷静期，不再因 reached 假清零',()=>{
    const n=ai.nav.nearest('juggernaut',[805,-34.8,-1],n=>n.r.id==='westCorridor'&&n.face<0)!;
    const b=brainAt('juggernaut',n,0),a=actor(n.p,Math.PI/2);
    const player:Point=[816,-34.8,-1];
    b.phase='chase';
    // Surround the juggernaut with stationary teammate positions so keepApart cancels forward steps in place.
    const blockers:Point[]=[[n.p[0]+.8,n.p[1],n.p[2]],[n.p[0]+.8,n.p[1],n.p[2]+.6],[n.p[0]+.8,n.p[1],n.p[2]-.6]];
    let t=0;
    for(;t<8&&b.phase==='chase';t+=DT){
      // Pin back to simulate an impassable narrow jam while path.reached remains true.
      const prev=a.pos;
      ai.tick(b,a,player,DT,false,1.15,false,blockers);
      if(a.pos[0]>n.p[0]+.05)a.pos=prev;
    }
    expect(b.phase).toBe('patrol');
    expect(t).toBeLessThan(6.5);
    expect(b.grace).toBeGreaterThan(0);
  });
});

describe('S7-3B2-4 电鳗嘴部前哨/中轴起伏与巨蛛贴墙硬边界/高墙飞扑',()=>{
  const DT=1/60;

  it('电鳗贴墙转向/蓄力/急退时 0.92m 嘴部前哨平滑反推零插墙（不锁 yaw），且能顺滑 90° 过门不卡死',()=>{
    // Part A: near corridor wall & safe-zone wall, rotating yaw continuously into wall pushes body smoothly back without locking yaw.
    const s=createShipArena(g),ship=s.arena.ship!;
    const eel=s.targets.find(t=>t.monster!.kind==='eel')!,m=eel.monster!,b=ship.brains.get(eel.id)!;
    s.targets=[eel];
    const corr=g.regions.find(r=>r.id==='westCorridor')!;
    const nearWall:Point=[corr.min[0]+6.0,corr.min[1]+1.7,corr.max[2]-.45];
    expect(ship.nav.isValid('eel',nearWall,-1)).toBe(true);
    eel.pos=nearWall;m.yaw=-Math.PI/2;b.patrolAnchor=nearWall;b.home='westCorridor';b.phase='chase';b.path=[];
    // Place player visible down the corridor, then swing player across the near-wall side so eel rotates yaw toward the wall & flees.
    s.position=[nearWall[0]+3.0,nearWall[1],corr.max[2]-.45];
    const yaw0=m.yaw;
    let totalYawTurn=0,prevYaw=yaw0,minMouthClearAfterSettle=true;
    for(let f=0;f<150;f++){
      if(f===50)s.position=[eel.pos[0]+1.0,eel.pos[1],corr.max[2]-.3];
      if(f===100)s.position=[eel.pos[0]-2.2,eel.pos[1],corr.max[2]-.35];
      stepMonsterArena(s,{...input},DT);
      totalYawTurn+=Math.abs(Math.atan2(Math.sin(m.yaw-prevYaw),Math.cos(m.yaw-prevYaw)));
      prevYaw=m.yaw;
      expect(ship.nav.isValid('eel',eel.pos,-1)).toBe(true);
      expect(ship.nav.hasHeadroom('eel',eel.pos)).toBe(true);
      if(f>=15&&!ship.nav.eelMouthClear(eel.pos,m.yaw))minMouthClearAfterSettle=false;
    }
    expect(totalYawTurn).toBeGreaterThan(1.0);
    expect(minMouthClearAfterSettle).toBe(true);

    // Part B: 90° turn from westCorridor through an opened side-room door without snagging.
    const s2=createShipArena(g),ship2=s2.arena.ship!;
    const eel2=s2.targets.find(t=>t.monster!.kind==='eel')!,m2=eel2.monster!,b2=ship2.brains.get(eel2.id)!;
    s2.targets=[eel2];
    const sideDoor=g.doors.find(d=>d.rooms.includes('westCorridor')&&d.rooms.includes('RM-M03'))!;
    sideDoor.opened=true;sideDoor.progress=1;
    const m03=g.regions.find(r=>r.id==='RM-M03')!;
    const startNode=ship2.nav.nearest('eel',[sideDoor.pos[0]+3.2,corr.min[1]+1.6,(corr.min[2]+corr.max[2])/2],n=>n.r.id==='westCorridor'&&!n.door)!;
    // Target tucked around the corner inside RM-M03 (no corridor sightline) so eel must genuinely turn 90° through the open door.
    const goalNode=ship2.nav.nearest('eel',[m03.min[0]+1.2,m03.min[1]+1.6,m03.max[2]-1.2],n=>n.r.id==='RM-M03'&&!n.door)!;
    eel2.pos=startNode.p;m2.yaw=-Math.PI/2;b2.patrolAnchor=startNode.p;b2.home='westCorridor';
    b2.phase='investigate';b2.probing=true;b2.lastKnownPos=goalNode.p;b2.target=goalNode.p;b2.countdown=10;
    b2.path=ship2.nav.path('eel',startNode.p,goalNode.p).steps;
    s2.position=[corr.min[0]-10,corr.min[1]+1.6,corr.min[2]-10];
    let enteredSideRoom=false,mouthViolations=0;
    for(let f=0;f<420;f++){
      stepMonsterArena(s2,{...input},DT);
      if(!ship2.nav.eelMouthClear(eel2.pos,m2.yaw))mouthViolations++;
      if(ship2.nav.region(eel2.pos)?.id==='RM-M03'){enteredSideRoom=true;break;}
    }
    expect(enteredSideRoom).toBe(true);
    expect(mouthViolations).toBe(0);
  });

  it('电鳗寻路与巡逻优先贴近走廊中轴线，并保持约 ±0.5m 柔和上下起伏且严守顶部净空',({onTestFinished})=>{
    const random=vi.spyOn(Math,'random').mockReturnValue(.61);
    onTestFinished(()=>{random.mockRestore();});
    const s=createShipArena(g),ship=s.arena.ship!;
    const eel=s.targets.find(t=>t.monster!.kind==='eel')!,b=ship.brains.get(eel.id)!;
    s.targets=[eel];
    const corr=g.regions.find(r=>r.id==='westCorridor')!;
    const midZ=(corr.min[2]+corr.max[2])/2;
    const wallStart:Point=[corr.min[0]+2,corr.min[1]+1.6,corr.min[2]+.5];
    const route=ship.nav.path('eel',wallStart,[corr.max[0]-2,corr.min[1]+1.6,corr.min[2]+.5]);
    expect(route.reached).toBe(true);
    const midSteps=route.steps.slice(1,-1).filter(n=>!n.door);
    const avgRouteGap=midSteps.reduce((acc,n)=>acc+ship.nav.horizontalClearance(n.p,bodies.eel.height),0)/Math.max(1,midSteps.length);
    const wallGap=ship.nav.horizontalClearance(wallStart,bodies.eel.height);
    expect(avgRouteGap).toBeGreaterThanOrEqual(.75);
    expect(avgRouteGap).toBeGreaterThan(wallGap+.25);

    const anchor=ship.nav.nearest('eel',[corr.min[0]+8,corr.min[1]+1.6,midZ],n=>n.r.id==='westCorridor'&&!n.door)!;
    eel.pos=anchor.p;b.patrolAnchor=anchor.p;b.home='westCorridor';b.phase='patrol';b.wait=0;b.path=[];b.swimClock=0;
    // Put player far away in another room so eel stays in pure patrol.
    s.position=[corr.min[0]-8,corr.min[1]+1.2,corr.min[2]-8];
    let minY=Infinity,maxY=-Infinity,gapSum=0,samples=0;
    const floorSafe=corr.min[1]+bodies.eel.height/2+.14-1e-3;
    for(let f=0;f<420;f++){
      stepMonsterArena(s,{...input},DT);
      const r=ship.nav.region(eel.pos)!;
      expect(r).toBeTruthy();
      expect(ship.nav.hasHeadroom('eel',eel.pos,r)).toBe(true);
      expect(eel.pos[1]).toBeGreaterThanOrEqual(r.min[1]+bodies.eel.height/2+.14-1e-3);
      if(r.id==='westCorridor'){
        minY=Math.min(minY,eel.pos[1]);
        maxY=Math.max(maxY,eel.pos[1]);
        gapSum+=ship.nav.horizontalClearance(eel.pos,bodies.eel.height);
        samples++;
      }
    }
    expect(minY).toBeGreaterThanOrEqual(floorSafe);
    expect(maxY-minY).toBeGreaterThanOrEqual(.65);
    expect(maxY-minY).toBeLessThanOrEqual(1.15);
    expect(gapSum/Math.max(1,samples)).toBeGreaterThanOrEqual(.8);
  });

  it('巨蛛贴墙硬边界拦截越界/离墙，攻击前压改切向与推斥永不越出 surface 边框飘入空气',()=>{
    const s=createShipArena(g),ship=s.arena.ship!;
    const spider=s.targets.find(t=>t.monster!.kind==='spider'&&ship.brains.get(t.id)!.home==='RM-M03')!,m=spider.monster!,b=ship.brains.get(spider.id)!;
    const face=m.surface;
    expect(face).toBeGreaterThanOrEqual(0);
    const f=g.surfaces[face],lat=f.axis===0?2:0;
    const wallNode=ship.nav.nodes('spider').filter(n=>n.face===face).sort((a,c)=>a.p[lat]-c.p[lat])[0]!;

    // 1) Direct nav boundary rejections: stepping off wall plane, past free span edge, or above f.top must fail.
    const offPlane:[number,number,number]=[wallNode.p[0],wallNode.p[1],wallNode.p[2]];
    offPlane[f.axis]+=f.sign*1.2;
    expect(ship.nav.isValid('spider',offPlane,face)).toBe(false);
    expect(ship.nav.canMove('spider',wallNode.p,offPlane,face)).toBe(false);
    const pastTop:Point=[wallNode.p[0],f.top+.5,wallNode.p[2]];
    expect(ship.nav.isValid('spider',pastTop,face)).toBe(false);
    const pastFreeSpan:[number,number,number]=[wallNode.p[0],wallNode.p[1],wallNode.p[2]];
    pastFreeSpan[lat]=f.span[0]-1.2;
    expect(ship.nav.isValid('spider',pastFreeSpan,face)).toBe(false);

    // 2) Wall windup/recover spiderPress + teammate keepApart pushing toward wall edge must never leave surface.
    const buddy=s.targets.find(t=>t!==spider&&t.monster!.kind==='spider')!;
    s.targets=[spider,buddy];
    spider.pos=[...wallNode.p];b.face=face;m.surface=face;b.phase='chase';b.path=[];
    const buddyPos:[number,number,number]=[wallNode.p[0],wallNode.p[1],wallNode.p[2]];
    buddyPos[lat]+=0.35;
    buddy.pos=buddyPos;
    ship.brains.get(buddy.id)!.face=face;buddy.monster!.surface=face;
    // Player hovers off the wall plane AND past the span edge so horizontal forwardOf(yaw) would walk spider into midair.
    const target:[number,number,number]=[wallNode.p[0],wallNode.p[1]-.4,wallNode.p[2]];
    target[f.axis]+=f.sign*1.4;
    target[lat]=f.span[0]-.8;
    s.position=target;
    m.phase='windup';m.phaseTime=0;m.phaseLength=0.8;
    for(let fIdx=0;fIdx<90;fIdx++){
      if(m.phase!=='windup'&&m.phase!=='recover'){m.phase='recover';m.phaseTime=0;m.phaseLength=0.5;}
      stepMonsterArena(s,{...input},DT);
      expect(m.surface).toBe(face);
      expect(ship.nav.onSurface('spider',spider.pos,face)).toBe(true);
    }
  });

  it('巨蛛在高墙上追地面玩家时能直接高墙赶路扑落或高墙俯冲预兆扑击，不再死爬到底',()=>{
    // Part A: high wall travel drop pounce when path down has > 2 wall nodes (no i <= 2 cap).
    const s1=createShipArena(g),ship1=s1.arena.ship!;
    const sp1=s1.targets.find(t=>t.monster!.kind==='spider')!,m1=sp1.monster!,b1=ship1.brains.get(sp1.id)!;
    s1.targets=[sp1];
    const hold=g.regions.find(r=>r.id==='RM-L02')!;
    const highWall=ship1.nav.nodes('spider')
      .filter(n=>n.r.id==='RM-L02'&&n.face>=0&&n.p[1]-hold.min[1]>=2.8&&n.p[1]-hold.min[1]<=4.2&&ship1.nav.isReachableNode('spider',n))
      .sort((a,c)=>c.p[1]-a.p[1])[0]!;
    expect(highWall).toBeTruthy();
    sp1.pos=[...highWall.p];m1.surface=highWall.face;b1.face=highWall.face;
    b1.patrolAnchor=[...highWall.p];b1.home='RM-L02';b1.phase='chase';b1.path=[];b1.repath=0;
    m1.travelLeapCooldown=0;m1.attackLeapCooldown=5;m1.leapCooldown=5;
    // Far floor target in RM-L02 (> 5.5m away) so spider drops via travel pounce rather than attack pounce.
    const farFloor=ship1.nav.nodes('spider')
      .filter(n=>n.r.id==='RM-L02'&&n.face<0&&!n.door&&len3(n.p,highWall.p)>7.5&&ship1.nav.isReachableNode('spider',n))[0]!;
    s1.position=farFloor.p;
    let travelStartY=-Infinity,travelDropped=false;
    for(let f=0;f<120;f++){
      const prevY=sp1.pos[1],prevSurf=m1.surface;
      stepMonsterArena(s1,{...input},DT);
      if(prevSurf>=0&&m1.phase==='leap'&&m1.leapKind==='travel'){travelDropped=true;travelStartY=prevY;break;}
    }
    expect(travelDropped).toBe(true);
    expect(travelStartY-hold.min[1]).toBeGreaterThanOrEqual(2.2);

    // Part B: high wall attack dive-pounce directly onto ground player within 5.5m (with 0.28s telegraph, no crawl-down first).
    const s2=createShipArena(g),ship2=s2.arena.ship!;
    const sp2=s2.targets.find(t=>t.monster!.kind==='spider')!,m2=sp2.monster!,b2=ship2.brains.get(sp2.id)!;
    s2.targets=[sp2];
    const f2=g.surfaces[highWall.face];
    const wallNormal:Point=f2.axis===0?[f2.sign,0,0]:[0,0,f2.sign];
    const jumpOrigin:Point=[highWall.p[0]+wallNormal[0]*ARENA_TUNING.leapWallOffset,highWall.p[1],highWall.p[2]+wallNormal[2]*ARENA_TUNING.leapWallOffset];
    const groundTarget:[number,number,number]=[highWall.p[0],hold.min[1]+1.0,highWall.p[2]];
    groundTarget[f2.axis]+=f2.sign*3.0;
    const validGround=ship2.nav.nearest('spider',groundTarget,n=>n.r.id==='RM-L02'&&n.face<0&&!n.door&&len3(n.p,highWall.p)<=5.0&&ship2.nav.clear(jumpOrigin,[n.p[0],hold.min[1]+1.0,n.p[2]],ARENA_TUNING.spiderAirHalf))!;
    expect(validGround).toBeTruthy();
    sp2.pos=[...highWall.p];m2.surface=highWall.face;b2.face=highWall.face;
    b2.patrolAnchor=[...highWall.p];b2.home='RM-L02';b2.phase='chase';b2.path=[];b2.repath=0;
    m2.cooldown=0;m2.attackLeapCooldown=0;m2.leapCooldown=0;
    s2.position=[validGround.p[0],hold.min[1]+1.0,validGround.p[2]];
    let telegraphedHigh=false,diveAttacked=false,telegraphY=-Infinity;
    for(let f=0;f<180;f++){
      const prevSurf=m2.surface;
      stepMonsterArena(s2,{...input},DT);
      if(m2.leapTelegraph>0&&m2.surface>=0){telegraphedHigh=true;telegraphY=Math.max(telegraphY,sp2.pos[1]);}
      if(prevSurf>=0&&m2.phase==='leap'&&m2.leapKind==='attack'){diveAttacked=true;break;}
    }
    expect(telegraphedHigh).toBe(true);
    expect(telegraphY-s2.position[1]).toBeGreaterThan(1.2);
    expect(diveAttacked).toBe(true);
  });
});

describe('S7-3B2-4b 电鳗摇尾丝滑化 + 巨蛛高墙远扑/贴墙不冤杀/内墙角直拐',()=>{
  const DT=1/60;

  it('电鳗贴墙退让与切态时 swimPhase 连续单调递增无相位跳变，且尾巴关节无暴跳',()=>{
    const s=createShipArena(g),ship=s.arena.ship!;
    const eel=s.targets.find(t=>t.monster!.kind==='eel')!,m=eel.monster!,b=ship.brains.get(eel.id)!;
    s.targets=[eel];
    const corr=g.regions.find(r=>r.id==='westCorridor')!;
    const nearWall:Point=[corr.min[0]+6.0,corr.min[1]+1.7,corr.max[2]-.45];
    eel.pos=nearWall;m.yaw=-Math.PI/2;b.patrolAnchor=nearWall;b.home='westCorridor';b.phase='chase';b.path=[];
    s.position=[nearWall[0]+3.0,nearWall[1],corr.max[2]-.45];
    let prevPhase=m.swimPhase;
    let prevTail=animateMonster(m,eel,0).pose['tail'];
    let maxStepPhase=0,maxTailJump=0,sawFlee=false;
    for(let f=0;f<180;f++){
      if(f===40)s.position=[eel.pos[0]+1.0,eel.pos[1],corr.max[2]-.32];
      if(f===95)s.position=[eel.pos[0]+6.5,eel.pos[1],(corr.min[2]+corr.max[2])/2];
      stepMonsterArena(s,{...input},DT);
      if(m.phase==='flee')sawFlee=true;
      const dp=m.swimPhase-prevPhase;
      expect(dp).toBeGreaterThan(0);
      maxStepPhase=Math.max(maxStepPhase,dp);
      prevPhase=m.swimPhase;
      const tail=animateMonster(m,eel,0).pose['tail'];
      const qDot=Math.abs(prevTail[0]*tail[0]+prevTail[1]*tail[1]+prevTail[2]*tail[2]+prevTail[3]*tail[3]);
      const angle=2*Math.acos(Math.min(1,qDot));
      maxTailJump=Math.max(maxTailJump,angle);
      prevTail=tail;
    }
    expect(sawFlee).toBe(true);
    expect(maxStepPhase).toBeLessThanOrEqual(8.5*DT+1e-6);
    expect(maxTailJump).toBeLessThan(0.35);
  });

  it('巨蛛高墙赶路下墙飞扑优先选路径靠后远落点，水平前跨显著而非原地垂直坠落',()=>{
    const s=createShipArena(g),ship=s.arena.ship!;
    const sp=s.targets.find(t=>t.monster!.kind==='spider')!,m=sp.monster!,b=ship.brains.get(sp.id)!;
    s.targets=[sp];
    const hold=g.regions.find(r=>r.id==='RM-L02')!;
    const highWall=ship.nav.nodes('spider')
      .filter(n=>n.r.id==='RM-L02'&&n.face>=0&&n.p[1]-hold.min[1]>=2.8&&n.p[1]-hold.min[1]<=4.2&&ship.nav.isReachableNode('spider',n))
      .sort((a,c)=>c.p[1]-a.p[1])[0]!;
    sp.pos=[...highWall.p];m.surface=highWall.face;b.face=highWall.face;
    b.patrolAnchor=[...highWall.p];b.home='RM-L02';b.phase='chase';b.path=[];b.repath=0;
    m.travelLeapCooldown=0;m.attackLeapCooldown=5;m.leapCooldown=5;
    const farFloor=ship.nav.nodes('spider')
      .filter(n=>n.r.id==='RM-L02'&&n.face<0&&!n.door&&len3(n.p,highWall.p)>7.5&&ship.nav.isReachableNode('spider',n))[0]!;
    s.position=farFloor.p;
    let startPos:Point|null=null,landPos:Point|null=null;
    for(let f=0;f<240;f++){
      const prevSurf=m.surface,prevPos:Point=[...sp.pos];
      stepMonsterArena(s,{...input},DT);
      if(!startPos&&prevSurf>=0&&m.phase==='leap'&&m.leapKind==='travel')startPos=prevPos;
      if(startPos&&m.surface===FLOOR){landPos=[...sp.pos];break;}
    }
    expect(startPos).toBeTruthy();
    expect(landPos).toBeTruthy();
    const horiz=Math.hypot(landPos![0]-startPos![0],landPos![2]-startPos![2]);
    expect(horiz).toBeGreaterThanOrEqual(2.0);
    expect(len3(landPos!,farFloor.p)).toBeLessThan(len3(startPos!,farFloor.p)-1.5);
  });

  it('玩家贴墙站在约 2.8m 处时墙上巨蛛照常触发 0.28s 预兆并飞扑，撞墙/咬中后受重力迅速落地不滞空',()=>{
    const s=createShipArena(g),ship=s.arena.ship!;
    const sp=s.targets.find(t=>t.monster!.kind==='spider')!,m=sp.monster!,b=ship.brains.get(sp.id)!;
    s.targets=[sp];
    const hold=g.regions.find(r=>r.id==='RM-L02')!;
    // Spider on RM-L02 east wall (axis=0, sign=-1, at≈801.78); player stands flush against adjacent north wall (~0.18m off wall) ~2.8m away.
    const eastWall=g.surfaces.findIndex(f=>f.region==='RM-L02'&&f.axis===0&&f.sign===-1&&f.span[0]<-5);
    const northWall=g.surfaces.find(f=>f.region==='RM-L02'&&f.axis===2&&f.sign===1&&f.span[1]>801)!;
    const spiderNode=ship.nav.nearest('spider',[801.4,hold.min[1]+2.2,-4.0],n=>n.face===eastWall&&ship.nav.isReachableNode('spider',n))!;
    expect(spiderNode).toBeTruthy();
    const wallHuggingPlayer:Point=[799.6,hold.min[1]+1.5,northWall.at+0.18];
    const dist=len3(spiderNode.p,wallHuggingPlayer);
    expect(dist).toBeGreaterThan(2.3);
    expect(dist).toBeLessThan(3.4);
    const wallNormal:Point=[-1,0,0];
    const jumpStart:Point=[spiderNode.p[0]+wallNormal[0]*ARENA_TUNING.leapWallOffset,spiderNode.p[1],spiderNode.p[2]];
    expect(ship.nav.sight(jumpStart,wallHuggingPlayer)).toBe(true);
    // Confirm the raw player center is too close to the wall for an un-pulled spiderAirHalf sweep (the old false rejection).
    expect(ship.nav.clear(jumpStart,wallHuggingPlayer,ARENA_TUNING.spiderAirHalf)).toBe(false);

    sp.pos=[...spiderNode.p];m.surface=eastWall;b.face=eastWall;
    b.patrolAnchor=[...spiderNode.p];b.home='RM-L02';b.phase='chase';b.path=[];b.repath=0;
    m.cooldown=0;m.attackLeapCooldown=0;m.leapCooldown=0;
    s.position=wallHuggingPlayer;
    let peakTele=0,leapt=false,fell=false,landed=false;
    for(let f=0;f<180;f++){
      const prevSurf=m.surface;
      stepMonsterArena(s,{...input},DT);
      if(m.leapTelegraph>0)peakTele=Math.max(peakTele,m.leapTelegraph);
      if(prevSurf>=0&&m.phase==='leap'&&m.leapKind==='attack')leapt=true;
      if(leapt&&m.phase==='fall')fell=true;
      if(leapt&&m.surface===FLOOR){landed=true;break;}
    }
    expect(peakTele).toBeGreaterThanOrEqual(SPIDER_LEAP_TELEGRAPH-DT-1e-6);
    expect(leapt).toBe(true);
    expect(fell).toBe(true);
    expect(landed).toBe(true);
    expect(s.hp).toBeLessThan(100);
  });

  it('破口货舱相邻实墙上的巨蛛在玩家高度直接沿内墙角换面追击而不先下地绕路',()=>{
    const s=createShipArena(g),ship=s.arena.ship!;
    const sp=s.targets.find(t=>t.monster!.kind==='spider')!,m=sp.monster!,b=ship.brains.get(sp.id)!;
    s.targets=[sp];
    const hold=g.regions.find(r=>r.id==='RM-L02')!;
    const northWall=g.surfaces.findIndex(f=>f.region==='RM-L02'&&f.axis===2&&f.sign===1&&f.span[1]>801);
    const eastWall=g.surfaces.findIndex(f=>f.region==='RM-L02'&&f.axis===0&&f.sign===-1&&f.span[0]<-5);
    expect(northWall).toBeGreaterThanOrEqual(0);
    expect(eastWall).toBeGreaterThanOrEqual(0);
    const startNode=ship.nav.nearest('spider',[799.3,hold.min[1]+1.55,-6.4],n=>n.face===northWall&&ship.nav.isReachableNode('spider',n))!;
    expect(startNode).toBeTruthy();
    sp.pos=[...startNode.p];m.surface=northWall;b.face=northWall;
    b.patrolAnchor=[...startNode.p];b.home='RM-L02';b.phase='chase';b.path=[];b.repath=0;
    // Disable leaps so the spider commits to wall crawling around the inner corner toward the player hugging the east wall.
    m.attackLeapCooldown=99;m.leapCooldown=99;m.travelLeapCooldown=99;
    s.position=[800.65,hold.min[1]+1.55,-3.8];
    let reachedEastWall=false,leftWall=false;
    for(let f=0;f<300;f++){
      stepMonsterArena(s,{...input},DT);
      if(m.surface<0)leftWall=true;
      if(m.surface===eastWall){reachedEastWall=true;break;}
    }
    expect(leftWall).toBe(false);
    expect(reachedEastWall).toBe(true);
  });
});
