import { drawFromPacks, packReserve, shellPackKey } from './shell-packs.ts';
import { ARSENAL as A, HIT_STOP, LAB_NAMES, LAB_TOOLS, SHIELD, type LabTool } from '../data/combat-arsenal.ts';
import { INSPECT, DURABILITY, STAMINA, TUNING, type ItemId } from '../data/config.ts';
import type { Point } from '../data/ship.ts';
import { swimDelta, type SwimInput } from './movement.ts';
import type { MonsterState } from './monster-arena.ts';

type Box = { min: Point; max: Point };
export interface CombatTargetSpec {
  id: string; pos: Point; size: Point; shield: boolean; movable: boolean;
  /** HUD 显示名（实怪场里 id 带流水号，显示名不带）与初始血量（缺省沿用木桩靶 85 / 160）。 */
  label?: string; hp?: number;
}
export interface CombatLayout {
  traceWall?: (from: Point, delta: Point) => number;
  spawn: Point;
  solids: readonly Box[];
  targets: readonly CombatTargetSpec[];
  safeRoom?: Box;
}
export interface CombatLabInput extends SwimInput {
  yaw: number; pitch: number; held: boolean; pressed: boolean; released: boolean; dash: boolean;
  reload: boolean; reset: boolean; hurt: boolean; slot?: number; inspect?: boolean;
}
export interface Target extends CombatTargetSpec {
  hp: number; maxHp: number; hurt: number; slow: number; velocity: Point;
  /** 打击顿挫：目标动画冻结剩余秒数（逻辑层把怪物动作时钟压到 0.05x，显示层冻结受击脉冲）。 */
  freeze: number;
  /** 解冻瞬间才放出的击退速度。 */
  knock: Point;
  /** 护盾在身但处于攻击后摇破绽（寄居蟹伸钳后摇）：此时吃满伤害并溅血。 */
  exposed: boolean;
  /** 已累计的护盾击破值（满 SHIELD.poise 碎盾）。 */
  poise: number;
  lastHitAt: number; lastSawAt: number; lastSource: HitSource | null; lastHitDir: Point; lastHeavy: boolean; lastGuarded: boolean;
  /** 实怪场的怪物状态；木桩靶为 undefined。 */
  monster?: MonsterState;
}
interface Projectile {
  id: number; kind: 'harpoon' | 'mine'; pos: Point; dir: Point; flying: boolean;
  age: number; travelled: number; velocity: Point; target: Target | null; offset: Point;
}
type Effect = 'swing' | 'stab' | 'thrust' | 'dash' | 'harpoon' | 'shotgun' | 'throw' | 'blast' | 'hit' | 'break' | 'heal'
  | 'playerHit' | 'bolt' | 'monsterStrike' | 'death';
/** 命中来源：显示层据此挑选命中特效，而不是猜「当前手里拿的是什么」。 */
export type HitSource = 'fist' | 'crowbar' | 'lance' | 'harpoon' | 'shotgun' | 'saw' | 'mine' | 'dash';
interface LabEvent {
  id: number; kind: Effect; at: number; pos: Point; dir: Point;
  /** 仅 'hit'：伤害来源，以及挨打时护盾是否仍在（护盾挡下只出金属火花，不出血）。 */
  source?: HitSource; shielded?: boolean;
  /** 'hit'：本次顿挫秒数（显示层在解冻时才放血花与微震）；'playerHit' / 'monsterStrike'：出手的怪物种类。 */
  stop?: number; heavy?: boolean; monster?: string;
  /** 'hit'：护盾仍在时本次命中后的击破进度 0..1（显示层按它加多锈屑）；是否为击杀实怪的一击。 */
  poise?: number; kill?: boolean;
}
/** 冲刺按指数衰减的速度走完 distance：起步最快，末速为初速的 falloff 倍。 */
interface Rush {
  kind: 'dash' | 'thrust'; dir: Point; left: number; duration: number; distance: number; decay: number;
  damage: number; hit: Set<Target>; dashRefunded: boolean;
  /** 蓄力比例（E 技能为 1）：钢矛突刺击破值按它在 1.0–1.5 间插值。 */
  ratio: number;
}
interface PendingStrike { kind: 'fist' | 'crowbar' | 'lance' | 'mine'; left: number }
export type LabEventKind = Effect;
export type { LabEvent };
export type InspectTarget =
  | { kind: 'weapon'; tool: LabTool }
  | { kind: 'collectible'; itemId: ItemId; antique: boolean };
export interface InspectState {
  target: InspectTarget;
  elapsed: number;
}
export interface CombatSandbox {
  layout: CombatLayout; time: number; position: Point; tool: LabTool; hand: 'weapon' | 'empty' | 'item'; emptySwingAt: number; switchedAt: number; actionAt: number;
  inspect: InspectState | null; inspectCancelAt: number; inspectSwallowHeld: boolean;
  pendingStrike: PendingStrike | null;
  cooldown: number; lanceHeld: boolean; lanceHoldTime: number; charging: boolean; charge: number; stamina: number; staminaIdle: number; exhausted: boolean;
  loaded: number; reserve: number; reloadLeft: number; shotgunLoaded: number; shotgunReserve: number; ammoSlots: (string | null)[]; sawSeconds: number; sawHeat: number;
  sawRunTime: number; sawBilled: number;
  overheated: boolean; sawing: boolean; sawTargets: Target[]; sawTick: number; mines: number; kits: number;
  repairTime: number; repairing: boolean; hp: number; maxHp: number; charges: number; recharging: number; rush: Rush | null;
  surgeCooldown: number | null;
  /** 喷子后坐力：沿开火反方向的速度，与游泳位移叠加，按水阻指数衰减。 */
  recoilVel: Point;
  targets: Target[]; projectiles: Projectile[]; events: LabEvent[]; serial: number; lastHit: {target: Target; damage: number} | null;
  /** 打击顿挫：手持武器动画冻结剩余秒数。只冻动画，不冻视角和移动。 */
  hitStop: number;
  /** 玩家最近一次被怪物打中的时间（HUD 红闪）。 */
  hurtAt: number;
  /** 最近一次打中目标的时间与结果（准星中央 ✕ 命中标记：白 = 血肉，灰蓝 = 护盾挡下，红 = 击杀）。 */
  markAt: number; mark: 'flesh' | 'shell' | 'kill';
  /** 玩家在安全区内：仅便携修复器可用，E 冲刺只位移不伤害，HUD 隐藏准心。 */
  safe: boolean;
  /** 玩家眩晕剩余秒数：期间锁定移动、冲刺、开火与技能，只保留慢速转视角。 */
  stun: number;
  /** 实怪场刷怪用的玩家水平朝向。 */
  lookYaw?: number;
  /** 可选的目标击退位移裁剪器（实船模式用于防穿墙、防卡门框、防越界）。 */
  moveTarget?: (s: CombatSandbox, t: Target, delta: Point) => Point;
}
const ZERO: Point = [0, 0, 0], UP: Point = [0, 1, 0];
const add = (a: Point, b: Point, k = 1): Point => [a[0]+b[0]*k, a[1]+b[1]*k, a[2]+b[2]*k];
const length = (p: Point) => Math.hypot(...p);
const unit = (p: Point): Point => add(ZERO, p, 1 / length(p));
const dot = (a: Point, b: Point) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
const boxOf = (t: CombatTargetSpec): Box => ({min: add(t.pos,t.size,-0.5), max: add(t.pos,t.size,0.5)});
const radius = TUNING.playerRadius;
const body: Point = [radius,radius,radius];
const remaining = (v: number, dt: number) => v - dt < 1e-8 ? 0 : v - dt;
/** 解冻击退初速（m/s，按怪物质量折算）：仅重武器与 E 技能。 */
const KNOCK = { shotgun: 5.2, thrust: 3.4, mine: 4.0, dash: 1.6 } as const;
const HARPOON_TOTAL = A.harpoon.capacity;


export function createCombatSandbox(layout: CombatLayout): CombatSandbox {
  return {
    layout, time: 0, position: layout.spawn, tool:'crowbar', hand:'weapon', emptySwingAt:-1, switchedAt:0, actionAt:-10, pendingStrike:null,
    inspect: null, inspectCancelAt: -10, inspectSwallowHeld: false,
    cooldown:0, lanceHeld:false, lanceHoldTime:0, charging:false, charge:0, stamina:STAMINA.max, staminaIdle:0, exhausted:false,
    loaded:A.harpoon.clip, reserve:HARPOON_TOTAL-A.harpoon.clip, reloadLeft:0,
    shotgunLoaded:A.shotgun.clip, shotgunReserve:A.shotgun.capacity-A.shotgun.clip,
    ammoSlots:[shellPackKey(A.shotgun.reservePack)],
    sawSeconds:A.saw.seconds, sawHeat:0, sawRunTime:0, sawBilled:0, overheated:false, sawing:false, sawTargets:[], sawTick:0,
    mines:A.mine.capacity, kits:A.repair.capacity, repairTime:0, repairing:false, hp:DURABILITY.max, maxHp:DURABILITY.max,
    charges:A.dash.initial, recharging:0, surgeCooldown:A.dash.recharge, rush:null, recoilVel:ZERO, projectiles:[], events:[], serial:0, lastHit:null,
    targets:layout.targets.map(t=>spawnTarget(t)), hitStop:0, hurtAt:-10, markAt:-10, mark:'flesh', stun:0, safe:false,
  };
}
export function spawnTarget(t: CombatTargetSpec, monster?: MonsterState): Target {
  const hp=t.hp??(t.shield?85:160);
  return {...t,hp,maxHp:hp,hurt:0,slow:0,velocity:ZERO,freeze:0,knock:ZERO,exposed:false,poise:0,lastHitAt:-10,lastSawAt:-10,lastSource:null,lastHitDir:UP,lastHeavy:false,lastGuarded:false,monster};
}
/** 护盾此刻是否生效：寄居蟹伸钳后摇期间护盾失效。 */
export const shielded = (t: Target) => t.shield && !t.exposed;

// Sweep the actual displacement against an expanded box. Return the first fractional time of impact.
function entry(p: Point, delta: Point, b: Box, extent: Point = ZERO, allowExit = false): number {
  let near = -Infinity, far = Infinity;
  for (let i=0;i<3;i++) {
    const low=b.min[i]-extent[i], high=b.max[i]+extent[i];
    if (Math.abs(delta[i])<1e-12) {
      if (p[i]<low || p[i]>high) return Infinity;
    } else {
      const a=(low-p[i])/delta[i], z=(high-p[i])/delta[i];
      near=Math.max(near,Math.min(a,z)); far=Math.min(far,Math.max(a,z));
      if (near>far) return Infinity;
    }
  }
  // After phasing through a dummy the diver can finish inside it. Ignore that initial overlap until clear.
  if (near>1 || far<0 || (allowExit && near<0)) return Infinity;
  return Math.max(0,near);
}
export function wallTime(s: CombatSandbox,p: Point,d: Point,extent: Point=ZERO,allowExit=false): number {
  if (s.layout.traceWall) return s.layout.traceWall(p,d);
  let t=Infinity;
  for (const box of s.layout.solids) t=Math.min(t,entry(p,d,box,extent,allowExit));
  return t;
}
function bodyTime(s: CombatSandbox,p: Point,d: Point,extent: Point,skip?: Target): number {
  let t=wallTime(s,p,d,extent,true);
  if (skip?.monster && s.layout.safeRoom) t=Math.min(t,entry(p,d,s.layout.safeRoom,extent,true));
  for (const target of s.targets) if (target!==skip && target.hp>0) t=Math.min(t,entry(p,d,boxOf(target),extent,true));
  return t;
}
function advance(p: Point,d: Point,t: number): Point {
  return add(p,d,t===Infinity?1:Math.max(0,t-0.0001/Math.max(length(d),0.0001)));
}
function slide(s: CombatSandbox, pos: Point, delta: Point, extent: Point, skip?: Target): Point {
  for (const axis of [0,2,1]) {
    if (delta[axis]===0) continue;
    const d:[number,number,number]=[0,0,0]; d[axis]=delta[axis];
    pos=advance(pos,d,bodyTime(s,pos,d,extent,skip));
  }
  return pos;
}
function effect(s: CombatSandbox,kind: Effect,pos: Point,dir: Point): void {
  s.events.push({id:++s.serial,kind,at:s.time,pos,dir});
}
export function pushEffect(s: CombatSandbox,kind: Effect,pos: Point,dir: Point,monster?: string,heavy=false): void {
  s.events.push({id:++s.serial,kind,at:s.time,pos,dir,monster,heavy});
}
/** 目标按碰撞盒扫掠移动（不穿墙、不穿其他目标与玩家之外的实体）。 */
export function moveTarget(s: CombatSandbox,t: Target,delta: Point): void {
  t.pos=s.moveTarget?s.moveTarget(s,t,delta):slide(s,t.pos,delta,add(ZERO,t.size,0.5),t);
}
/**
 * 浮点伤害：护盾减伤后不取整。stop 为本次打击顿挫秒数，push 为解冻时放出的击退速度，
 * poise 为本次击破值：护盾在身时（含后摇破绽）照样累加，满 5 先碎盾，这一下直接打进软腹。
 */
function strike(s: CombatSandbox,t: Target,amount: number,dir: Point,source: HitSource,stop: number=HIT_STOP[source],push=0,poise: number=SHIELD.hits[source]): number {
  let bonus=0;
  if (t.shield) {
    t.poise=Math.min(SHIELD.poise,t.poise+poise);
    if (t.poise>=SHIELD.poise-1e-9) bonus=breakShield(s,t);
  }
  const guarded=shielded(t);
  const damage=amount*(guarded?1-SHIELD.reduction:1)+bonus;
  t.hp=Math.max(0,t.hp-damage); t.hurt=0.2;
  t.lastHitAt=s.time; t.lastSource=source; t.lastHitDir=dir; t.lastHeavy=push>0; t.lastGuarded=guarded;
  if (source==='saw') t.lastSawAt=s.time;
  s.lastHit={target:t,damage};
  const lethal=t.hp===0;
  const kill=lethal&&t.monster!==undefined;
  // HUD snapshots are periodic; keep the killing blow through the next snapshot.
  if (lethal || s.mark!=='kill' || s.time-s.markAt>=2*TUNING.hudInterval) {
    s.mark=lethal?'kill':guarded?'shell':'flesh';
    s.markAt=s.time;
  }
  if (kill) stop=Math.max(stop,HIT_STOP.kill);
  // 远程只顿被击目标；电锯在同一跳结算完所有目标后统一顿挫。
  if (source!=='harpoon' && source!=='mine' && source!=='saw') s.hitStop=Math.max(s.hitStop,stop);
  t.freeze=Math.max(t.freeze,stop);
  // 怪物被重武器打中血肉：解冻时放出击退（护盾挡下时稳如泰山）。木桩靶保持原有推动规则。
  if (t.monster && !guarded && push>0) {
    const flat=Math.hypot(dir[0],dir[2])||1;
    t.knock=add(t.knock,[dir[0]/flat,0.12,dir[2]/flat],push/t.monster.mass);
  }
  s.events.push({id:++s.serial,kind:'hit',at:s.time,pos:t.pos,dir,source,shielded:guarded,stop,heavy:push>0,
    poise:t.shield?t.poise/SHIELD.poise:undefined,kill});
  return stop;
}
/** 碎盾；实怪（寄居蟹）碎壳时本体额外承受 SHIELD.breakDamage，返回这份额外伤害。 */
function breakShield(s: CombatSandbox,t: Target): number {
  if (!t.shield) return 0;
  t.shield=false; t.exposed=false; effect(s,'break',t.pos,UP);
  s.hitStop=Math.max(s.hitStop,HIT_STOP.shieldBreak); t.freeze=Math.max(t.freeze,HIT_STOP.shieldBreak);
  return t.monster?SHIELD.breakDamage:0;
}
function firstTarget(s: CombatSandbox, p: Point, d: Point, extent: Point=ZERO) {
  let time=wallTime(s,p,d,extent), target: Target|null=null;
  for (const t of s.targets) {
    if (t.hp<=0) continue;
    const contact=entry(p,d,boxOf(t),extent);
    if (contact<time) { time=contact; target=t; }
  }
  return {time,target};
}
function stabLance(s: CombatSandbox, dir: Point): void {
  s.actionAt = s.time; s.cooldown = A.lance.cooldown;
  s.lanceHeld = false; s.lanceHoldTime = 0; s.charging = false; s.charge = 0;
  s.pendingStrike = { kind: 'lance', left: A.lance.stabDelay };
  effect(s, 'stab', s.position, dir);
}
function startRush(s: CombatSandbox,kind: Rush['kind'],dir: Point): void {
  const dash=kind==='dash';
  const ratio=dash?1:s.charge;
  const distance=dash?A.dash.range:A.lance.minRush+(A.lance.rushRange-A.lance.minRush)*ratio;
  const time=dash?A.dash.duration:A.lance.travelTime*(0.52+0.48*ratio);
  const damage=dash?A.dash.damage:A.lance.damage*(1+(A.lance.multiplier-1)*ratio);
  const decay=-Math.log(dash?A.dash.falloff:A.lance.falloff)/time;
  s.rush={kind,dir,damage,left:time,duration:time,distance,decay,hit:new Set(),ratio,dashRefunded:false};
  if (s.pendingStrike) { s.pendingStrike = null; if (dash) s.actionAt = -10; }
  s.recoilVel=ZERO; s.repairing=false; s.lanceHeld=false; s.lanceHoldTime=0; s.charging=false; s.charge=0; s.repairTime=0;
  if (dash) s.charges--; else {s.actionAt=s.time;s.cooldown=A.lance.cooldown;}
  effect(s,kind,s.position,dir);
}
/** 冲刺开始后 t 秒走过的距离占比（0..1）；速度 ∝ e^(-decay·t)。 */
function rushProgress(rush: Rush,t: number): number {
  return (1-Math.exp(-rush.decay*t))/(1-Math.exp(-rush.decay*rush.duration));
}
function stepRush(s: CombatSandbox,rush: Rush,dt: number,safeAt?: (p: Point) => boolean): void {
  const t0=rush.duration-rush.left, t1=t0+Math.min(dt,rush.left);
  const delta=add(ZERO,rush.dir,rush.distance*(rushProgress(rush,t1)-rushProgress(rush,t0)));
  const wall=wallTime(s,s.position,delta,body), end=advance(s.position,delta,wall);
  const actual=add(end,s.position,-1);
  // 钢矛突刺额外扫一段「路径 + 矛尖前探」：矛尖随出矛动作在 reachRamp 内伸满，撞墙处截断。
  let tip: Point|null=null;
  if (rush.kind==='thrust') {
    const reach=A.lance.thrustReach*(0.65+0.35*Math.min(1,t1/A.lance.reachRamp));
    const tipDelta=add(actual,rush.dir,reach);
    tip=add(ZERO,tipDelta,Math.min(1,wallTime(s,s.position,tipDelta,[0.14,0.14,0.14])));
  }
  for (const t of s.targets) {
    if (t.hp<=0 || rush.hit.has(t) || s.safe) continue;
    const box=boxOf(t);
    const contact=entry(s.position,actual,box,body);
    if ((contact<=1 || (tip && entry(s.position,tip,box,[0.22,0.22,0.22])<=1)) &&
        !safeAt?.(add(s.position,actual,Math.min(1,contact)))) {
      rush.hit.add(t);
      if (rush.kind==='dash') {
        strike(s,t,rush.damage,rush.dir,'dash',HIT_STOP.dash,KNOCK.dash);
        if (t.hp<=0 && !rush.dashRefunded) {
          if (s.surgeCooldown !== null) advanceSurgeCharge(s, s.surgeCooldown);
          rush.dashRefunded=true;
        }
      } else strike(s,t,rush.damage,rush.dir,'lance',HIT_STOP.thrust,KNOCK.thrust,
        SHIELD.hits.lance+(SHIELD.hits.thrust-SHIELD.hits.lance)*rush.ratio);
    }
  }
  s.position=end; rush.left=remaining(rush.left,dt);
  if(safeAt) s.safe=safeAt(end);
  if (rush.left===0) s.rush=null;
}
function reload(s: CombatSandbox): void {
  if (s.reloadLeft>0) return;
  if (s.tool==='harpoon' && s.reserve>0 && s.loaded<A.harpoon.clip) s.reloadLeft=A.harpoon.reload;
  else if (s.tool==='shotgun' && s.shotgunReserve+packReserve(s.ammoSlots)>0 && s.shotgunLoaded<A.shotgun.clip) s.reloadLeft=A.shotgun.reload;
}
function launch(s: CombatSandbox,kind: Projectile['kind'],dir: Point): void {
  if (kind==='harpoon') {
    const velocity=add(ZERO,dir,A.harpoon.speed);
    s.projectiles.push({id:++s.serial,kind,pos:s.position,dir,velocity,flying:true,age:0,travelled:0,target:null,offset:ZERO});
    return;
  }
  // 震荡水雷：发射起点精准对齐手部甩出释放帧（相机空间 [+0.18, -0.08, -0.58]），无缝衔接手里这颗飞出
  const hx=-dir[2], hz=dir[0], hlen=Math.hypot(hx,hz);
  const right: Point=hlen>1e-4?[hx/hlen,0,hz/hlen]:[1,0,0];
  const camUp: Point=[
    right[1]*dir[2]-right[2]*dir[1],
    right[2]*dir[0]-right[0]*dir[2],
    right[0]*dir[1]-right[1]*dir[0],
  ];
  const offset: Point=[
    dir[0]*0.58+right[0]*0.18-camUp[0]*0.08,
    dir[1]*0.58+right[1]*0.18-camUp[1]*0.08,
    dir[2]*0.58+right[2]*0.18-camUp[2]*0.08,
  ];
  const clear=wallTime(s,s.position,offset,[0.13,0.13,0.13]);
  const spawn=clear>=1?add(s.position,offset):advance(s.position,offset,clear);
  const velocity=add(add(ZERO,dir,A.mine.speed),UP,A.mine.lift);
  s.projectiles.push({id:++s.serial,kind,pos:spawn,dir:unit(velocity),velocity,flying:true,age:0,travelled:0,target:null,offset:ZERO});
}
function blast(s: CombatSandbox,p: Point): void {
  effect(s,'blast',p,UP);
  for(const t of s.targets) {
    if(t.hp<=0) continue;
    const box=boxOf(t);
    const dx=Math.max(0,box.min[0]-p[0],p[0]-box.max[0]), dy=Math.max(0,box.min[1]-p[1],p[1]-box.max[1]);
    const dz=Math.max(0,box.min[2]-p[2],p[2]-box.max[2]);
    if(Math.hypot(dx,dy,dz)>A.mine.radius) continue;
    const away=add(t.pos,p,-1), far=length(away);
    strike(s,t,A.mine.damage,far>1e-4?add(ZERO,away,1/far):UP,'mine',HIT_STOP.mine,KNOCK.mine); t.slow=A.mine.slowSeconds;
  }
}
function stepProjectiles(s: CombatSandbox,dt: number): void {
  for (const p of s.projectiles) {
    p.age+=dt;
    if (!p.flying) {
      if (p.target) {
        p.pos=add(p.target.pos,p.offset);
        if (p.target.hp<=0) p.target=null;
      }
      continue;
    }
    const harpoon=p.kind==='harpoon';
    const falling=harpoon?Math.max(0,dt-Math.max(0,A.harpoon.dropAfter-p.travelled)/A.harpoon.speed):dt;
    const gravity=harpoon?A.harpoon.drop:A.mine.drop;
    let d=add(add(ZERO,p.velocity,dt),UP,-0.5*gravity*falling*falling);
    p.velocity=add(p.velocity,UP,-gravity*falling);
    const hit=firstTarget(s,p.pos,d,harpoon?ZERO:[0.13,0.13,0.13]);
    const moved=Math.min(1,hit.time);
    p.pos=add(p.pos,d,moved); p.dir=unit(p.velocity); p.travelled+=length(d)*moved;
    if (hit.time<=1 || (harpoon ? (p.age>=6 || p.travelled>=60) : p.age>=A.mine.fuse)) {
      p.flying=false;
      if (!harpoon) blast(s,p.pos);
      else if (hit.target) {
        strike(s,hit.target,A.harpoon.damage,p.dir,'harpoon');
        if (hit.target.hp>0) { p.target=hit.target; p.offset=add(p.pos,hit.target.pos,-1); }
      }
    }
  }
  s.projectiles=s.projectiles.filter(p=>{
    if (p.flying) return true;
    if (p.kind==='mine') return false;
    if (p.target || p.age+1e-8<A.harpoon.pickupDelay || s.loaded+s.reserve>=HARPOON_TOTAL) return true;
    const to=add(p.pos,s.position,-1);
    if (length(to)>A.harpoon.pickupRadius || wallTime(s,s.position,to)<0.998) return true;
    s.reserve++;
    return false;
  });
}

function shootShotgun(s: CombatSandbox,dir: Point): void {
  s.shotgunLoaded--; s.cooldown=A.shotgun.cooldown; s.actionAt=s.time;
  effect(s,'shotgun',s.position,dir);
  for(const t of s.targets) {
    if(t.hp<=0) continue;
    const to=add(t.pos,s.position,-1), distance=length(to), depth=dot(to,dir);
    if(depth<0 || distance>A.shotgun.range) continue;
    const cross=length(add(to,dir,-depth));
    const halfWidth=Math.min(t.size[0],t.size[2])/2;
    if(cross>halfWidth+A.shotgun.nearRadius+depth*A.shotgun.spread || wallTime(s,s.position,to)<=1) continue;
    const falloff=distance<=A.shotgun.fullRange
      ? 1
      : Math.max(0,1-(distance-A.shotgun.fullRange)/(A.shotgun.range-A.shotgun.fullRange));
    // Hard range cap at 8.0 m; full 60 damage within 2.2 m, linearly decaying to 0.15 at 8.0 m.
    const intensity=0.15+0.85*falloff;
    // 顿挫随距离衰减：贴脸 55ms，远端只剩轻顿。
    strike(s,t,A.shotgun.damage*intensity,dir,'shotgun',HIT_STOP.shotgun*(0.35+0.65*falloff),KNOCK.shotgun*intensity,
      SHIELD.hits.shotgunFar+(SHIELD.hits.shotgunNear-SHIELD.hits.shotgunFar)*falloff);
    if(t.movable && !t.monster) t.velocity=add(t.velocity,add(dir,UP,0.16),A.shotgun.impulse*intensity);
  }
  // 伤害先按开火瞬间的位置结算，随后的物理步才开始被水流推退（与游泳位移矢量叠加）。
  s.recoilVel=add(s.recoilVel,dir,-A.shotgun.recoilSpeed);
}
function press(s: CombatSandbox,dir: Point): void {
  if(s.rush || (s.safe && (s.hand!=='weapon' || s.tool!=='repair'))) return;
  if(s.hand==='empty') {
    if(s.cooldown>0) return;
    s.cooldown=A.fist.cooldown;
    s.emptySwingAt=s.actionAt=s.time;
    s.pendingStrike={kind:'fist',left:A.fist.hitDelay};
    return;
  }
  if(s.tool==='shotgun' && s.shotgunLoaded===0 && s.reloadLeft===0 && s.time-s.actionAt>=0.24) {
    reload(s); return;
  }
  if(s.cooldown>0) return;
  switch(s.tool) {
    case 'crowbar': {
      s.cooldown=A.crowbar.cooldown;
      s.actionAt=s.time;
      s.pendingStrike={kind:'crowbar',left:A.crowbar.hitDelay};
      effect(s,'swing',s.position,dir);
      break;
    }
    case 'lance': s.lanceHeld=true; s.lanceHoldTime=0; s.charging=false; s.charge=0; break;
    case 'harpoon':
      if(s.loaded===0) {reload(s);break;}
      if(s.reloadLeft>0) break;
      s.loaded--; s.cooldown=A.harpoon.cooldown; s.actionAt=s.time;
      launch(s,'harpoon',dir); effect(s,'harpoon',s.position,dir); break;
    case 'shotgun':
      if(s.shotgunLoaded===0) {reload(s);break;}
      if(s.reloadLeft>0) break;
      shootShotgun(s,dir); break;
    case 'mine':
      if(s.mines>0) {
        s.actionAt=s.time; s.cooldown=0.52;
        s.pendingStrike={kind:'mine',left:A.mine.throwDelay};
      }
      break;
    case 'repair': if(s.kits>0 && s.hp<s.maxHp) s.repairing=true; break;
  }
}
function stepPendingStrike(s: CombatSandbox, dir: Point, dt: number): void {
  if (!s.pendingStrike || s.actionAt === s.time) return;
  s.pendingStrike.left = remaining(s.pendingStrike.left, dt);
  if (s.pendingStrike.left > 0) return;
  const { kind } = s.pendingStrike;
  s.pendingStrike = null;
  if (kind === 'fist') {
    const { target } = firstTarget(s, s.position, add(ZERO, dir, A.fist.range));
    if (target) strike(s, target, A.fist.damage, dir, 'fist');
  } else if (kind === 'crowbar') {
    const { target } = firstTarget(s, s.position, add(ZERO, dir, A.crowbar.range), [0.22, 0.18, 0.22]);
    if (target) strike(s, target, A.crowbar.damage, dir, 'crowbar');
  } else if (kind === 'lance') {
    const { target } = firstTarget(s, s.position, add(ZERO, dir, A.lance.range), [0.16, 0.16, 0.16]);
    if (target) strike(s, target, A.lance.damage, dir, 'lance');
  } else if (kind === 'mine' && s.mines > 0) {
    s.mines--;
    launch(s, 'mine', dir);
    effect(s, 'throw', s.position, dir);
  }
}
function sawContact(origin: Point, dir: Point, target: Target): Point {
  const { min, max } = boxOf(target);
  const lo = add(min, origin, -1), hi = add(max, origin, -1);
  const axes = [0, 1, 2] as const;
  // The closest point to the ray is the box clamp of p = dir * t.
  // Between face crossings, the squared distance from p to the box is quadratic.
  const cuts = [0];
  for (const i of axes) {
    if (dir[i] === 0) continue;
    for (const edge of [lo[i], hi[i]]) {
      const t = edge / dir[i];
      if (t > 0) cuts.push(t);
    }
  }
  cuts.sort((a, b) => a - b);
  // A ray starting inside the box first meets its surface at the exit.
  if (axes.every(i => lo[i] < 0 && hi[i] > 0)) return add(ZERO, dir, cuts[1]);

  let t = 0;
  for (let j = 1; j < cuts.length; j++) {
    const start = cuts[j - 1], end = cuts[j];
    const mid = start + (end - start) / 2;
    let weightedEdge = 0, weight = 0;
    for (const i of axes) {
      const p = mid * dir[i];
      if (p >= lo[i] && p <= hi[i]) continue;
      weightedEdge += dir[i] * (p < lo[i] ? lo[i] : hi[i]);
      weight += dir[i] * dir[i];
    }
    t = weight > 0 ? Math.max(start, Math.min(end, weightedEdge / weight)) : start;
    if (t < end) break;
  }
  return [
    Math.max(lo[0], Math.min(hi[0], t * dir[0])),
    Math.max(lo[1], Math.min(hi[1], t * dir[1])),
    Math.max(lo[2], Math.min(hi[2], t * dir[2])),
  ];
}

function stepSaw(s: CombatSandbox,dir: Point,held: boolean,dt: number): void {
  s.sawing=s.hand==='weapon' && s.tool==='saw' && held && !s.rush && s.sawSeconds>0 && !s.overheated;
  if(!s.sawing) {
    s.sawHeat=remaining(s.sawHeat,dt/A.saw.heatTime);
    if(s.sawHeat===0) s.overheated=false;
    s.sawTargets=[]; s.sawTick=0; s.sawRunTime=0; s.sawBilled=0; return;
  }
  const used=Math.min(dt,(1-s.sawHeat)*A.saw.heatTime);
  s.sawHeat=Math.min(1,s.sawHeat+used/A.saw.heatTime);
  s.sawRunTime+=used;
  // 阶梯免扣耐久：<0.2s 松手不扣；满 0.2s 立即扣 0.2s；之后每满 0.1s 扣 0.1s，未满余量松手舍弃
  if(s.sawRunTime+1e-8>=A.saw.interval) {
    const extra=Math.floor((s.sawRunTime-A.saw.interval+1e-8)/A.saw.stepSize);
    const targetBilled=A.saw.interval+extra*A.saw.stepSize;
    const billDelta=Math.max(0,targetBilled-s.sawBilled);
    if(billDelta>0) {
      const spent=Math.min(s.sawSeconds,billDelta);
      s.sawSeconds=Math.round(Math.max(0,s.sawSeconds-spent)*10)/10;
      s.sawBilled=targetBilled;
    }
  }
  s.sawTargets=s.targets.filter(t=>{
    if (t.hp<=0) return false;
    const contact=sawContact(s.position,dir,t);
    const depth=dot(contact,dir);
    return depth>=0 && depth<=A.saw.range && length(add(contact,dir,-depth))<=A.saw.radius
      && wallTime(s,s.position,contact)>1;
  });
  s.sawTick+=used;
  while(s.sawTick>=A.saw.interval-1e-8) {
    s.sawTick=Math.max(0,s.sawTick-A.saw.interval);
    let stop=0;
    for(const target of s.sawTargets) {
      if (target.hp>0) stop=Math.max(stop,strike(s,target,A.saw.damage,dir,'saw'));
    }
    s.hitStop=Math.max(s.hitStop,stop);
  }
  if(s.sawHeat>=1-1e-8) {
    s.sawHeat=1; s.overheated=true; s.sawing=false;
  }
  if(s.overheated || s.sawSeconds===0) {
    s.sawing=false; s.sawTargets=[]; s.sawTick=0; s.sawRunTime=0; s.sawBilled=0;
  }
}
/** 玩家挨打：E 突飞猛进全程无敌；挨打打断便携修复器读条与检视。返回是否真的扣了血。 */
export function hurtPlayer(s: CombatSandbox,amount: number,from?: Point,monster?: string,heavy=false): boolean {
  if(s.rush?.kind==='dash' || (s.safe && monster)) return false;
  cancelInspect(s);
  s.hp=Math.max(0,s.hp-amount); s.repairTime=0; s.repairing=false;
  if(from) {
    s.hurtAt=s.time;
    const to=add(s.position,from,-1), d=length(to);
    s.events.push({id:++s.serial,kind:'playerHit',at:s.time,pos:from,dir:d>1e-4?add(ZERO,to,1/d):UP,monster,heavy});
  }
  return true;
}
/** 玩家眩晕（E 技能无敌帧期间免疫）：打断修复器读条、蓄力与检视。返回是否生效。 */
export function stunPlayer(s: CombatSandbox,seconds: number): boolean {
  if(s.rush?.kind==='dash' || seconds<=0) return false;
  cancelInspect(s);
  s.stun=Math.max(s.stun,seconds); s.repairing=false; s.repairTime=0;
  s.lanceHeld=false; s.lanceHoldTime=0; s.charging=false; s.charge=0; s.pendingStrike=null;
  return true;
}
function refillTimers(s: CombatSandbox, dt: number): void {
  s.cooldown=remaining(s.cooldown,dt);
  s.stun=remaining(s.stun,dt);
  s.hitStop=remaining(s.hitStop,dt);
  if(s.reloadLeft>0) {
    s.reloadLeft=remaining(s.reloadLeft,dt);
    if(s.reloadLeft===0) {
      if(s.tool==='harpoon') {
        const used=Math.min(A.harpoon.clip-s.loaded,s.reserve);
        s.loaded+=used; s.reserve-=used;
      } else if(s.tool==='shotgun') {
        const needed = A.shotgun.clip - s.shotgunLoaded;
        const packed = drawFromPacks(s.ammoSlots, needed);
        const loose = Math.min(needed - packed, s.shotgunReserve);
        s.shotgunLoaded += packed + loose;
        s.shotgunReserve -= loose;
      }
    }
  }
  advanceSurgeCharge(s, dt);
}

function advanceSurgeCharge(s: CombatSandbox, seconds: number): void {
  if (s.surgeCooldown === null || s.charges === A.dash.max) return;
  s.recharging += seconds;
  while (s.charges < A.dash.max && s.recharging + 1e-8 >= s.surgeCooldown) {
    s.charges++;
    s.recharging = Math.max(0, s.recharging - s.surgeCooldown);
  }
  if (s.charges === A.dash.max) s.recharging = 0;
}
function stepTargets(s: CombatSandbox, dt: number): void {
  for(const t of s.targets) {
    // 顿挫期间受击脉冲停住；解冻瞬间放出击退。
    if(t.freeze>0) {
      t.freeze=remaining(t.freeze,dt);
      if(t.freeze===0 && t.knock!==ZERO) { t.velocity=add(t.velocity,t.knock); t.knock=ZERO; }
      if(t.freeze>0) continue;
    }
    t.hurt=remaining(t.hurt,dt);
    if(length(t.velocity)>0.01) {
      const delta=add(ZERO,t.velocity,dt*(t.slow>0?A.mine.slowFactor:1));
      moveTarget(s,t,delta);
      t.velocity=add(ZERO,t.velocity,Math.exp(-2.6*dt));
    }
    t.slow=remaining(t.slow,dt);
  }
}
function spendStamina(s: CombatSandbox, baseCost: number, durationMultiplier: number): number {
  const paid = Math.min(s.stamina, baseCost / durationMultiplier);
  s.stamina = remaining(s.stamina, paid);
  return paid;
}
function stepStamina(s: CombatSandbox,sprinting: boolean,dt: number,
  durationMultiplier: number, recoveryMultiplier: number): void {
  if(s.charging) {
    const baseCost = Math.min(1 - s.charge, dt / A.lance.windup) * A.lance.stamina;
    const paid = spendStamina(s, baseCost, durationMultiplier);
    s.charge = Math.min(1, s.charge + paid * durationMultiplier / A.lance.stamina);
  }
  if(sprinting) spendStamina(s, STAMINA.drainPerSecond * dt, durationMultiplier);
  if(s.charging||sprinting) {
    s.staminaIdle=0;
    if(s.stamina===0) s.exhausted=true;
  } else {
    s.staminaIdle+=dt;
    if(s.staminaIdle>=STAMINA.recoverDelay*recoveryMultiplier) {
      s.stamina=Math.min(STAMINA.max,s.stamina+STAMINA.recoverPerSecond*dt/recoveryMultiplier);
    }
    if(s.stamina>=STAMINA.resumeAt) s.exhausted=false;
  }
}
function clearActiveAction(s: CombatSandbox): void {
  s.actionAt = -10; s.pendingStrike = null;
  s.lanceHeld = false; s.lanceHoldTime = 0; s.charging = false; s.charge = 0; s.repairing = false; s.repairTime = 0; s.reloadLeft = 0;
  s.sawing = false; s.sawRunTime = 0; s.sawBilled = 0; s.sawTargets = []; s.sawTick = 0;
}
/** 结束当前检视并记下时间，供显示层平滑插值回到正常手持。 */
export function cancelInspect(s: CombatSandbox): boolean {
  if (!s.inspect) return false;
  s.inspect = null;
  s.inspectCancelAt = s.time;
  return true;
}
/** 手持武器时进入第一人称检视。空手/道具/突进/眩晕时不生效。 */
export function startWeaponInspect(s: CombatSandbox): boolean {
  if (s.hand !== 'weapon' || s.inspect !== null || s.stun > 0 || s.rush !== null) return false;
  clearActiveAction(s);
  s.inspect = { target: { kind: 'weapon', tool: s.tool }, elapsed: 0 };
  return true;
}
/** 从背包触发指定武器/工具的第一人称临时检视，不改动当前手持栏位以便结束后还原。 */
export function startToolInspect(s: CombatSandbox, tool: LabTool): boolean {
  if (s.stun > 0 || s.rush !== null) return false;
  clearActiveAction(s);
  s.inspect = { target: { kind: 'weapon', tool }, elapsed: 0 };
  return true;
}
/** 从背包触发藏品第一人称检视，不改动当前手持武器栏位以便结束后还原。 */
export function startCollectibleInspect(s: CombatSandbox, itemId: ItemId, antique: boolean): boolean {
  if (s.stun > 0 || s.rush !== null) return false;
  clearActiveAction(s);
  s.inspect = { target: { kind: 'collectible', itemId, antique }, elapsed: 0 };
  return true;
}
/** 切到空槽时也要取消未完成的蓄力、挥击、装填、修复与检视。 */
export function equipWeapon(s: CombatSandbox, tool: LabTool | undefined, occupied = false): void {
  const hand = tool ? 'weapon' : occupied ? 'item' : 'empty';
  if (s.hand === hand && (!tool || tool === s.tool)) return;
  cancelInspect(s);
  s.hand = hand;
  s.emptySwingAt = -1;
  if (tool !== undefined) s.tool = tool;
  s.switchedAt = s.time;
  clearActiveAction(s);
}
export function stepCombatSandbox(s: CombatSandbox,i: CombatLabInput,dt: number, externalSwim?: {
  moving: boolean; sprinting: boolean; durationMultiplier?: number; recoveryMultiplier?: number;
}, safeAt?: (p: Point) => boolean): void {
  if(i.reset) {
    const time=s.time,serial=s.serial,tool=s.tool,hand=s.hand;
    Object.assign(s,createCombatSandbox(s.layout),{time,serial,tool,hand,switchedAt:time});
    return;
  }
  s.time+=dt;
  s.events=s.events.filter(e=>s.time-e.at<2.2);
  // 眩晕：吞掉移动、冲刺、开火、换弹、技能、检视与切换道具输入（视角由调用方减速）。
  if(s.stun>0) i={...i,forward:0,right:0,up:0,sprint:false,held:false,pressed:false,released:false,dash:false,reload:false,slot:undefined,inspect:false};
  refillTimers(s,dt); stepTargets(s,dt);
  if(i.slot!==undefined) {
    cancelInspect(s);
    equipWeapon(s,LAB_TOOLS[i.slot-1]);
  }
  if(s.safe) {
    i={...i,held:false,pressed:i.pressed && s.hand==='weapon' && s.tool==='repair',released:false,dash:false};
    s.pendingStrike=null; s.lanceHeld=false; s.lanceHoldTime=0; s.charging=false; s.charge=0;
  }
  const dir:Point=[Math.sin(i.yaw)*Math.cos(i.pitch),Math.sin(i.pitch),-Math.cos(i.yaw)*Math.cos(i.pitch)];
  if(i.reload) {
    cancelInspect(s);
    if(s.hand === 'weapon') reload(s);
  }
  if(i.dash) {
    cancelInspect(s);
    if(s.surgeCooldown !== null && s.charges>0 && !s.rush) startRush(s,'dash',dir);
  }
  if(i.hurt) hurtPlayer(s,40);
  if(i.pressed && s.inspect) {
    cancelInspect(s);
    s.inspectSwallowHeld = true;
    i = { ...i, pressed: false, held: false, released: false };
  } else if (s.inspectSwallowHeld) {
    if (!i.held) s.inspectSwallowHeld = false;
    else i = { ...i, held: false, released: false };
  }
  if(s.inspect) {
    s.inspect.elapsed += dt;
    if(s.inspect.elapsed >= INSPECT.duration - 1e-8) s.inspect = null;
  } else if(i.inspect) {
    startWeaponInspect(s);
  }
  if(i.pressed && s.hand !== 'item') press(s,dir);
  if(s.lanceHeld && i.held && !i.released) {
    s.lanceHoldTime+=dt;
    if(s.lanceHoldTime>=A.lance.chargeDelay) s.charging=true;
  }
  const moving=externalSwim?.moving ?? (i.forward!==0 || i.right!==0 || i.up!==0);
  const sprinting=externalSwim?.sprinting ?? (i.sprint && moving && !s.exhausted && s.stamina>0 && !s.rush);
  stepStamina(s,sprinting,dt,externalSwim?.durationMultiplier ?? 1,externalSwim?.recoveryMultiplier ?? 1);
  if(s.lanceHeld && (i.released||!i.held)) {
    if(!s.charging || s.charge<=1e-4) stabLance(s,dir);
    else startRush(s,'thrust',dir);
  }
  const sawingNow=!s.safe && !s.inspect && s.hand==='weapon' && s.tool==='saw' && i.held && !s.rush && s.sawSeconds>0 && !s.overheated;
  if(s.rush) stepRush(s,s.rush,dt,safeAt);
  else {
    const recoiling=s.recoilVel!==ZERO;
    if((moving && !externalSwim) || recoiling) {
      const moveScale=(sawingNow || s.charging)?A.saw.moveScale:1;
      const swim=moving && !externalSwim?add(ZERO,swimDelta(i.yaw,i.pitch,{...i,sprint:sprinting},0,dt),moveScale):ZERO;
      const push=add(ZERO,s.recoilVel,dt), delta=add(swim,push);
      const before=s.position;
      s.position=slide(s,s.position,delta,body);
      if(recoiling) {
        // 推退撞墙的那根轴清零，避免贴墙继续「滑」；其余按水阻指数衰减。
        const moved=add(s.position,before,-1);
        const v:[number,number,number]=[...s.recoilVel];
        for(let k=0;k<3;k++) if(Math.abs(delta[k])>1e-6 && Math.abs(moved[k])<Math.abs(delta[k])*0.5 && Math.sign(push[k])===Math.sign(delta[k])) v[k]=0;
        const kept=add(ZERO,v,Math.exp(-A.shotgun.recoilDrag*dt));
        s.recoilVel=length(kept)<0.03?ZERO:kept;
      }
    }
  }
  stepPendingStrike(s,dir,dt);
  stepSaw(s,dir,!s.safe && !s.inspect && i.held,dt);
  if(s.repairing) {
    if(moving || s.rush) {s.repairing=false; s.repairTime=0;}
    else {
      s.repairTime+=dt;
      if(s.repairTime>=A.repair.time-1e-8) {
        s.kits--; s.hp=Math.min(s.maxHp,s.hp+A.repair.heal); s.repairing=false; s.repairTime=0;
        effect(s,'heal',s.position,UP);
      }
    }
  }
  stepProjectiles(s,dt);
}
export function weaponProgress(s: CombatSandbox) {
  let bar: {label:string;progress:number;tone:'yellow'|'white'} | null=null;
  if(s.hand==='weapon' && s.tool==='saw') {
    if(s.sawing) bar={label:'电锯发动中',progress:1-s.sawHeat,tone:'yellow'};
    else if(s.sawHeat>0 || s.overheated) bar={label:'电锯冷却中',progress:1-s.sawHeat,tone:'white'};
  }
  if(s.reloadLeft>0) {
    bar=s.tool==='shotgun'
      ? {label:'喷子装填中',progress:1-s.reloadLeft/A.shotgun.reload,tone:'white'}
      : {label:'弩箭装填中',progress:1-s.reloadLeft/A.harpoon.reload,tone:'white'};
  }
  if(s.repairing) bar={label:'便携修复中',progress:s.repairTime/A.repair.time,tone:'white'};
  return bar;
}
export function ammoLabel(mag: number, reserve: number): string { return mag + '/' + reserve; }
export function combatHud(s: CombatSandbox) {
  const extras:Record<LabTool,string>={
    crowbar:'单段挥击', lance:'蓄力 '+Math.round(s.charge*100)+'%',
    harpoon:ammoLabel(s.loaded, s.reserve),
    shotgun:ammoLabel(s.shotgunLoaded, s.shotgunReserve + packReserve(s.ammoSlots)),
    saw:'耐久 '+s.sawSeconds.toFixed(1)+'s · 能量 '+Math.round((1-s.sawHeat)*100)+'%',
    mine:'库存 '+s.mines+'/4', repair:'剩余 '+s.kits+'/'+A.repair.capacity+' 次',
  };
  const spearActive=s.tool==='lance' && s.charging;
  const bar=weaponProgress(s);
  const last=s.lastHit;
  const integrity=(t: Target)=>'护盾 '+(SHIELD.poise-t.poise).toFixed(1)+'/'+SHIELD.poise;
  const guard=last?(last.target.shield?integrity(last.target)+(last.target.exposed?' · 后摇破绽':''):'无护盾'):'';
  const hit=last?(last.target.label??last.target.id)+'  −'+last.damage.toFixed(1)+'  ·  HP '+last.target.hp.toFixed(1)+'  ·  '+guard:'';
  const status=(s.stun>0?'眩晕 '+s.stun.toFixed(1)+'s  ·  ':'')+(s.hand==='empty'?'[8] 空手':'['+(LAB_TOOLS.indexOf(s.tool)+1)+'] '+LAB_NAMES[s.tool]+'  ·  '+extras[s.tool])+'  |  体力 '+Math.round(s.stamina)+'  ·  生命 '+Math.round(s.hp)+'  ·  E '+s.charges+'/3';
  return {status,hit,spear:{active:spearActive,progress:spearActive?s.charge:0},bar,
    keys:'1–7 换装　8 空手　E 突进　R 装填　H 受伤　T 复位　·　靠近自动拾箭',
    hurtAt:s.hurtAt, markAt:s.markAt, mark:s.mark, time:s.time, stun:s.stun, safe:s.safe};
}
