import {
  ARENA_BOUNDS, ARENA_FLOOR, ARENA_SPAWN_DISTANCE, ARENA_SQUAD, ARENA_TUNING as T, CLIMB_SURFACES, CRAB_RAGE, MONSTER_KINDS,
  MONSTER_SCALE, MONSTER_STATS, surfaceNormal, type ClimbSurface,
} from '../data/arena-gallery.ts';
import { DOOR_TAUNT_RANGE, ShipAI, hearsFight } from './monster-ai.ts';
import { bodies, doorClosed, isInsideSafeRoom } from './ship-nav3d.ts';
import { len3, type ShipGallery } from '../data/arena-ship-gallery.ts';
import { ARSENAL } from '../data/combat-arsenal.ts';
import type { MonsterModelId } from '../data/monster-models.ts';
import type { Point } from '../data/ship.ts';
import { TUNING } from '../data/config.ts';
import {
  combatHud, createCombatSandbox, hurtPlayer, moveTarget, pushEffect, spawnTarget, stepCombatSandbox, stunPlayer, wallTime,
  type CombatLabInput, type CombatLayout, type CombatSandbox, type Target,
} from './combat-sandbox.ts';

/**
 * 3B-1 实怪对战：开阔场地里怪物只做「平滑转向 → 直线 / 水下三维接近 → 进射程出招」，招式节奏按 GDD §12.4。
 * 巨蛛在本场地的舱壁与参照柱上爬墙、墙面直接攻击和三维飞扑；跨舱寻路、视野巡逻属于 3B-2，不在这里。
 */
export type MonsterPhase = 'idle' | 'chase' | 'windup' | 'recover' | 'rest' | 'stagger' | 'flee' | 'leap' | 'fall' | 'dead';
/** 所在表面：-1 地面，-2 空中（飞扑 / 坠落），≥ 0 为 CLIMB_SURFACES 的下标。 */
export const FLOOR = -1, AIR = -2;
/** Spider pounce timing (seconds): travel-drop cooldown, attack cooldown, take-off telegraph window. */
export const SPIDER_LEAP_SLOTS = { travelCooldown: 1.0, attackCooldown: 5.0, telegraph: [0.25, 0.3] } as const;
export const SPIDER_LEAP_TELEGRAPH = 0.28;
export interface MonsterState {
  kind: MonsterModelId; mass: number;
  phase: MonsterPhase;
  /** 当前阶段已进行时间与总长（怪物时钟，受顿挫 0.05x 与水雷 80% 减速同步拖慢）。 */
  phaseTime: number; phaseLength: number;
  /** 怪物自己的动画时钟：待机、步态、出招动作都读它。 */
  clock: number;
  /** 电鳗连续累加的游动摇尾相位（rad），单调递增以杜绝频率变化时的相位跳变。 */
  swimPhase: number;
  /** 地面朝向：模型静止面朝 +Z，yaw 为绕 Y 轴转角，前方 = [sin yaw, 0, cos yaw]。 */
  yaw: number;
  /** 三维姿态：模型 +Z 指向 fwd、+Y 指向 up（巨蛛贴墙时 up 为墙面法线）。 */
  fwd: Point; up: Point; surface: number;
  /** 头部俯仰锁定玩家（电鳗蓄力）。 */
  aim: number;
  /** 巨蛛连击序号（0–2）；swing 为每次出手递增的左右交替计数。 */
  combo: number; swing: number; cooldown: number;
  /** 步态：累计走过的距离与当前平滑速度（m/s）。 */
  stride: number; speed: number;
  /** 受击反应：方向（世界）、强度 0..1、已过时间。 */
  react: { dir: Point; strength: number; age: number } | null;
  /** 死亡后经过的真实秒数。 */
  deathTime: number;
  /** 电鳗最近一次放电的怪物时钟；出手瞬间的怪物时钟。 */
  firedAt: number; strikeAt: number;
  /** 电鳗急退：方向与内置冷却；巨蛛飞扑 / 坠落速度与飞扑剩余距离、是否咬中。 */
  fleeDir: Point; fleeCooldown: number;
  velocity: Point; leapLeft: number; bit: boolean;
  /** 巨蛛飞扑独立冷却（与 attackLeapCooldown 同步）；是否已参战（未参战时伏在墙上不动）。 */
  leapCooldown: number; alert: boolean;
  /**
   * Split spider pounce cooldowns: non-damaging wall-drop travel leap (SPIDER_LEAP_SLOTS.travelCooldown),
   * damaging attack pounce (attackCooldown), take-off telegraph timer, and current airborne leap kind.
   */
  travelLeapCooldown: number; attackLeapCooldown: number; leapTelegraph: number; leapKind: 'attack' | 'travel';
  /** 正在绕过棱角换到的墙 / 柱面下标，-1 表示没有在换面。 */
  hopTo: number;
  /** 巨蛛：参战后多久没出手；正在撤回墙面潜伏；已失去过兴趣（不再被群体追击拉入战斗）。 */
  idleFor: number; retreat: boolean; gaveUp: boolean;
  /** 绕障：正面被柱子挡住时偏转的侧向（±1，0 = 不绕）与剩余记忆时间。 */
  detour: number; detourLeft: number;
  /** 寄居蟹破壳狂暴。 */
  rage: boolean;
  /** Ship spider folds its outer leg joints in narrow spaces. */
  tuck?: number;
  /** Ship drowned: 0 upright .. 1 prone (lengthwise under a low beam), eased in the logic so the view can pose it. */
  stoop?: number;
}
export interface Bolt { id: number; pos: Point; dir: Point; travelled: number }
export interface ArenaPlacement { kind: MonsterModelId; pos: Point; yaw: number; surface?: number }
export interface ArenaBounds { min: Point; max: Point }
export interface ArenaState {
  ship?: ExtractionShipAI;
  extracted?: true;
  mode: 'active' | 'passive';
  debug: boolean;
  placements: ArenaPlacement[];
  bolts: Bolt[];
  /** 熄灭的电弹（显示层放消散电火花）。 */
  spent: { id: number; pos: Point; at: number }[];
  count: number;
  bounds?: ArenaBounds;
  floorY?: number;
}
export interface ArenaSandbox extends CombatSandbox { arena: ArenaState }
export interface ArenaInput extends CombatLabInput {
  /** 1–5：单刷对应怪物；6：五只全员。 */
  spawn?: number;
  toggleMode?: boolean;
  toggleDebug?: boolean;
}

const ZERO: Point = [0, 0, 0], UP: Point = [0, 1, 0];
const add = (a: Point, b: Point, k = 1): Point => [a[0]+b[0]*k, a[1]+b[1]*k, a[2]+b[2]*k];
const dot = (a: Point, b: Point) => a[0]*b[0] + a[1]*b[1] + a[2]*b[2];
const len = (a: Point) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: Point, fallback: Point = UP): Point => { const l = len(a); return l > 1e-6 ? add(ZERO, a, 1 / l) : fallback; };
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const forwardOf = (yaw: number): Point => [Math.sin(yaw), 0, Math.cos(yaw)];
const walkers = (kind: MonsterModelId) => kind !== 'eel' && kind !== 'drowned';
const SPIDER_WALL_SIZE = (c: ClimbSurface): Point => {
  const [width, height, depth] = MONSTER_STATS.spider.size;
  return c.axis === 0 ? [height, width, depth] : [width, depth, height];
};
const lateralAxis = (c: ClimbSurface) => (c.axis === 0 ? 2 : 0) as 0 | 2;

/** 当前生效的数值：寄居蟹破壳后换成狂暴档。 */
export function liveStats(m: MonsterState) {
  const st = MONSTER_STATS[m.kind];
  return m.rage ? { ...st, ...CRAB_RAGE } : st;
}
/** 电鳗摇尾角频率（rad/s）：常态较原版放柔至 ~60%，急退保留干脆甩尾感。 */
export function eelTailOmega(m: MonsterState): number {
  if (m.phase === 'windup') return 1.2;
  if (m.phase === 'flee') return 8.0;
  const w = clamp(m.speed / liveStats(m).speed, 0, 1);
  return 1.8 + 2.1 * w;
}

const arenaBounds = (s: ArenaSandbox): ArenaBounds => s.arena.bounds ?? ARENA_BOUNDS;
const arenaFloor = (s: ArenaSandbox): number => s.arena.floorY ?? ARENA_FLOOR;

export function createArena(
  layout: CombatLayout,
  kinds: readonly MonsterModelId[] = ['crab'],
  options?: { bounds?: ArenaBounds; floorY?: number },
): ArenaSandbox {
  const s = createCombatSandbox(layout) as ArenaSandbox;
  s.arena = { mode: 'passive', debug: false, placements: [], bolts: [], spent: [], count: 0, ...options };
  if (kinds.length) spawnSet(s, kinds.map(kind => ({ kind, ahead: ARENA_SPAWN_DISTANCE[kind], side: 0 })));
  return s;
}

export function spawnArenaPlacements(s: ArenaSandbox, placements: readonly ArenaPlacement[], replace = false): Target[] {
  if (replace) {
    s.targets = [];
    s.arena.bolts = [];
    s.lastHit = null;
    s.sawTargets = [];
    for (const p of s.projectiles) p.target = null;
    s.arena.placements = [...placements];
  } else {
    s.arena.placements = [...s.arena.placements, ...placements];
  }
  return placements.map(p => place(s, p));
}

class ExtractionShipAI extends ShipAI {
  clearAggroOnExtract(): void {
    for (const b of this.brains.values()) {
      b.phase = 'patrol';
      b.target = b.lastKnownPos = b.patrolAnchor;
      b.lastPlayerPos = null;
      b.lastPlayerDir = ZERO;
      b.path = [];
      b.doorBlocked = null;
      b.evading = false;
      b.evadeTimer = b.unseen = b.lock = b.memory = 0;
    }
  }
}

export function createShipArena(gallery:ShipGallery,debug=false):ArenaSandbox {
  const ai=new ExtractionShipAI(gallery);
  const s=createArena({spawn:gallery.spawn,targets:[],solids:ai.solids},[]);
  s.arena.ship=ai;s.arena.mode='active';s.arena.debug=debug;
  s.moveTarget=(_s,t,delta)=>moveShipKnockback(ai,t,delta);
  resetShipSquad(s,ai);return s;
}
function moveShipKnockback(ai:ShipAI,t:Target,delta:Point):Point{
  const m=t.monster;if(!m)return t.pos;
  const b=ai.brains.get(t.id),face=b?.face??m.surface;
  if(face>=0){t.velocity=ZERO;return t.pos;}
  const swimmer=m.kind==='eel'||m.kind==='drowned';
  const req:Point=[delta[0],swimmer?delta[1]:0,delta[2]];
  const dist=len(req);
  if(dist<1e-6)return t.pos;
  const steps=Math.max(1,Math.ceil(dist/.1));
  const step:Point=[req[0]/steps,req[1]/steps,req[2]/steps];
  let cur:Point=t.pos;
  const vel:[number,number,number]=[t.velocity[0],swimmer?t.velocity[1]:0,t.velocity[2]];
  for(let i=0;i<steps;i++){
    const cand:[number,number,number]=[cur[0]+step[0],cur[1]+step[1],cur[2]+step[2]];
    const rCand=ai.nav.region(cand);
    if(swimmer&&rCand){
      const minY=rCand.min[1]+bodies[m.kind].height/2+.14,maxY=ai.nav.maxSwimY(m.kind,cand,rCand);
      cand[1]=clamp(cand[1],minY,Math.max(minY,maxY));
    }
    if(ai.nav.canMove(m.kind,cur,cand,face)){cur=cand;continue;}
    for(const axis of [0,2,1] as const){
      if(Math.abs(step[axis])<1e-6)continue;
      const q:[number,number,number]=[cur[0],cur[1],cur[2]];
      q[axis]=cand[axis];
      if(ai.nav.canMove(m.kind,cur,q,face))cur=q;
      else vel[axis]=0;
    }
  }
  t.velocity=vel;
  const safe=ai.nav.projectSafe(m.kind,cur,face);
  if(safe.projected){cur=safe.pos;m.surface=safe.face;if(b)b.face=safe.face;}
  if(b){b.path=[];b.repath=0;}
  return cur;
}
function stepShipSlide(ai:ShipAI,k:MonsterModelId,pos:Point,dir:Point,dist:number,face:number,targetY?:number):Point{
  const rNow=ai.nav.region(pos);
  let dy=face>=0?dir[1]*dist:0;
  if(targetY!==undefined&&rNow){
    const minY=rNow.min[1]+bodies[k].height/2+.14,maxY=ai.nav.maxSwimY(k,pos,rNow);
    const goalY=clamp(targetY,minY,Math.max(minY,maxY));
    dy=clamp(goalY-pos[1],-dist*.55,dist*.55);
  }
  const cand:[number,number,number]=[pos[0]+dir[0]*dist,pos[1]+dy,pos[2]+dir[2]*dist];
  const rCand=ai.nav.region(cand);
  if(bodies[k].mode==='swim3d'&&rCand){
    const minY=rCand.min[1]+bodies[k].height/2+.14,maxY=Math.max(minY,ai.nav.maxSwimY(k,cand,rCand));
    cand[1]=clamp(cand[1],minY,maxY);
  }
  if(ai.nav.canMove(k,pos,cand,face))return cand;
  let cur:Point=pos;
  const axes=Math.abs(dir[0])>=Math.abs(dir[2])?[0,2,1]:[2,0,1];
  for(const axis of axes){
    const q:[number,number,number]=[cur[0],cur[1],cur[2]];
    q[axis]=cand[axis];
    if(ai.nav.canMove(k,cur,q,face))cur=q;
  }
  return cur;
}
function pickShipEelDir(ai:ShipAI,pos:Point,away:Point,preferSide:number):Point{
  const angles=[0,25,-25,50,-50,75,-75,100,-100,125,-125];
  let best:Point=away,bestScore=-Infinity;
  for(const deg of angles){
    const rad=(deg*preferSide)*Math.PI/180,c=Math.cos(rad),sn=Math.sin(rad);
    const d:Point=[away[0]*c-away[2]*sn,0,away[0]*sn+away[2]*c];
    const clear=ai.nav.rayClearance('eel',pos,d,3.6,-1);
    const probeDist=Math.min(1.4,clear*.7);
    const probe:Point=[pos[0]+d[0]*probeDist,pos[1],pos[2]+d[2]*probeDist];
    const centerGap=ai.nav.horizontalClearance(probe,bodies.eel.height);
    const align=d[0]*away[0]+d[2]*away[2];
    const score=clear*1.25+centerGap*.75+align*1.5;
    if(score>bestScore){bestScore=score;best=d;}
  }
  return best;
}
function startShipFlee(ai:ShipAI,t:Target,m:MonsterState,to:Point):void{
  const flat=Math.hypot(to[0],to[2])||1;
  const away:Point=[-to[0]/flat,0,-to[2]/flat];
  const side=m.swing%2===0?1:-1;
  m.fleeDir=pickShipEelDir(ai,t.pos,away,side);
  m.fleeCooldown=T.fleeCooldown;m.swing++;
  setPhase(m,'flee',T.fleeTime);
}
function resetShipSquad(s:ArenaSandbox,ai:ShipAI){
  ai.brains.clear();ai.resetDoors();s.targets=[];s.arena.bolts=[];s.arena.spent=[];
  for(const [index,spec] of ai.gallery.squad.entries()){
    const b=ai.spawn(spec.kind,spec.pos,spec.region,index);
    const t=place(s,{kind:spec.kind,pos:b.patrolAnchor,yaw:index*Math.PI*.75});
    ai.brains.set(t.id,b);t.monster!.surface=b.face;t.monster!.up=ai.normal(b.face);
    if(b.face>=0)t.monster!.fwd=UP;
  }
}

function restHeight(kind: MonsterModelId, playerY: number, floorY = ARENA_FLOOR): number {
  const st = MONSTER_STATS[kind];
  if (kind === 'eel') return clamp(playerY - 0.1, floorY + 0.8, floorY + 4);
  return floorY + st.center + (kind === 'drowned' ? 0.12 : 0);
}

/** 巨蛛贴墙的中心位置，限制在墙面的宽度和上下边距内。 */
function onSurface(c: ClimbSurface, lateral: number, y: number, floorY = ARENA_FLOOR): Point {
  const p: [number, number, number] = [0, clamp(y, floorY + T.wallMargin, c.top - T.wallMargin), 0];
  p[c.axis] = c.at + c.sign * MONSTER_STATS.spider.center;
  p[lateralAxis(c)] = clamp(lateral, c.span[0], c.span[1]);
  return p;
}
/** 面内朝向：把目标方向投影到墙面上；投影太短就保留原朝向。 */
function alongSurface(up: Point, to: Point, fallback: Point): Point {
  const flat = add(to, up, -dot(to, up));
  return len(flat) > 0.05 ? unit(flat) : fallback;
}
function attach(t: Target, m: MonsterState, index: number, lateral: number, y: number, look: Point, floorY = ARENA_FLOOR): void {
  const c = CLIMB_SURFACES[index];
  m.surface = index; m.up = surfaceNormal(c); m.hopTo = -1;
  t.pos = onSurface(c, lateral, y, floorY); t.size = SPIDER_WALL_SIZE(c);
  m.fwd = alongSurface(m.up, add(look, t.pos, -1), UP);
  t.velocity = ZERO; t.knock = ZERO;
}
/** 回到地面：恢复地面碰撞盒，朝向取当前前方的水平分量。 */
export function landOnFloor(
  t: Target, m: MonsterState, at: Point = t.pos, bounds: ArenaBounds = ARENA_BOUNDS, floorY: number = ARENA_FLOOR,
): void {
  const st = MONSTER_STATS[m.kind];
  m.surface = FLOOR; m.up = UP; t.size = st.size; m.hopTo = -1;
  const h = st.size[0] / 2;
  t.pos = [clamp(at[0], bounds.min[0] + h, bounds.max[0] - h), floorY + st.center,
    clamp(at[2], bounds.min[2] + h, bounds.max[2] - h)];
  const flat: Point = [m.fwd[0], 0, m.fwd[2]];
  m.fwd = unit(flat, forwardOf(m.yaw));
  m.yaw = Math.atan2(m.fwd[0], m.fwd[2]);
}

function place(s: ArenaSandbox, p: ArenaPlacement): Target {
  const st = MONSTER_STATS[p.kind];
  const id = p.kind + '-' + ++s.arena.count;
  const monster: MonsterState = {
    kind: p.kind, mass: st.mass, phase: s.arena.mode === 'active' ? 'chase' : 'idle', phaseTime: 0, phaseLength: 0,
    clock: Math.random() * 10, swimPhase: 0, yaw: p.yaw, fwd: forwardOf(p.yaw), up: UP, surface: FLOOR, aim: 0,
    combo: 0, swing: 0, cooldown: 0.6, stride: 0, speed: 0, react: null,
    deathTime: 0, firedAt: -10, strikeAt: -10, fleeDir: ZERO, fleeCooldown: 0, velocity: ZERO, leapLeft: 0, bit: false, rage: false,
    leapCooldown: 0, travelLeapCooldown: 0, attackLeapCooldown: 0, leapTelegraph: 0, leapKind: 'attack', alert: false, hopTo: -1, detour: 0, detourLeft: 0, idleFor: 0, retreat: false, gaveUp: false,
  };
  const t = spawnTarget({ id, label: st.name, pos: p.pos, size: st.size, shield: p.kind === 'crab', movable: false, hp: st.hp }, monster);
  if (p.surface !== undefined) {
    const c = CLIMB_SURFACES[p.surface];
    attach(t, monster, p.surface, p.pos[lateralAxis(c)], p.pos[1], s.position, arenaFloor(s));
  }
  s.targets.push(t);
  return t;
}

/** 在玩家前方按「前方距离 / 横向偏移」刷一组怪，全部面朝玩家；先清空场上怪物与电弹。巨蛛刷在最近一侧舱壁高处。 */
function spawnSet(s: ArenaSandbox, set: readonly { kind: MonsterModelId; ahead: number; side: number }[]): void {
  s.targets = []; s.arena.bolts = []; s.lastHit = null; s.sawTargets = [];
  for (const p of s.projectiles) p.target = null;
  s.arena.placements = set.map(({ kind, ahead, side }) => kind === 'spider' ? wallPlacement(s) : placement(s, kind, ahead, side));
  for (const p of s.arena.placements) place(s, p);
}
function placement(s: ArenaSandbox, kind: MonsterModelId, ahead: number, side: number): ArenaPlacement {
  const look = s.lookYaw ?? 0;
  const f: Point = [Math.sin(look), 0, -Math.cos(look)], r: Point = [Math.cos(look), 0, Math.sin(look)];
  const st = MONSTER_STATS[kind], bounds = arenaBounds(s), floorY = arenaFloor(s);
  const at = add(add(s.position, f, ahead), r, side);
  const h = st.size[0] / 2;
  const pos: Point = [clamp(at[0], bounds.min[0] + h, bounds.max[0] - h), restHeight(kind, s.position[1], floorY),
    clamp(at[2], bounds.min[2] + h, bounds.max[2] - h)];
  const to = add(s.position, pos, -1);
  return { kind, pos, yaw: Math.atan2(to[0], to[2]) };
}
/** 离玩家最近的一面舱壁（前 4 个面是四周舱壁），在玩家正对的位置、离地 2.4 m 处。 */
function wallPlacement(s: ArenaSandbox): ArenaPlacement {
  let best = 0, gap = Infinity;
  for (let i = 0; i < 4; i++) {
    const c = CLIMB_SURFACES[i], d = Math.abs(s.position[c.axis] - c.at);
    if (d < gap) { gap = d; best = i; }
  }
  const c = CLIMB_SURFACES[best], floorY = arenaFloor(s);
  const pos = onSurface(c, s.position[lateralAxis(c)], floorY + T.wallSpawnHeight, floorY);
  return { kind: 'spider', pos, yaw: 0, surface: best };
}

export function spawnArena(s: ArenaSandbox, slot: number): void {
  if (slot >= 1 && slot <= 5) {
    const kind = MONSTER_KINDS[slot - 1];
    spawnSet(s, [{ kind, ahead: ARENA_SPAWN_DISTANCE[kind], side: 0 }]);
  } else if (slot === 6) spawnSet(s, ARENA_SQUAD);
}

function setPhase(m: MonsterState, phase: MonsterPhase, length = 0): void {
  m.phase = phase; m.phaseTime = 0; m.phaseLength = length;
}

/** 地面平面 + 竖直移动；不重叠玩家、不穿墙与其他怪（共用沙盒的扫掠碰撞，撞墙时沿墙切线滑开）。返回实际平面位移。 */
function travel(s: ArenaSandbox, t: Target, m: MonsterState, dir: Point, speed: number, dt: number, vertical = 0): number {
  const before = t.pos;
  let delta = add(ZERO, dir, speed * dt);
  // 与玩家保持最小间距：只截掉向玩家逼近的那部分。
  const minGap = keepGap(t);
  const next = add(t.pos, delta);
  const gapNow = Math.hypot(s.position[0] - t.pos[0], s.position[2] - t.pos[2]);
  const gapNext = Math.hypot(s.position[0] - next[0], s.position[2] - next[2]);
  const overlapY = Math.abs(s.position[1] - t.pos[1]) < t.size[1] / 2 + TUNING.playerRadius;
  if (overlapY && gapNext < minGap && gapNext < gapNow) delta = [0, delta[1], 0];
  delta = [delta[0], delta[1] + vertical * dt, delta[2]];
  const h = t.size[0] / 2, bounds = arenaBounds(s);
  const go = (d: Point) => {
    t.pos = before;
    moveTarget(s, t, d);
    t.pos = [clamp(t.pos[0], bounds.min[0] + h, bounds.max[0] - h), t.pos[1],
      clamp(t.pos[2], bounds.min[2] + h, bounds.max[2] - h)];
    return Math.hypot(t.pos[0] - before[0], t.pos[2] - before[2]);
  };
  const turned = (side: number): Point => {
    const a = side * T.detourAngle, c = Math.cos(a), n = Math.sin(a);
    return [delta[0] * c + delta[2] * n, delta[1], -delta[0] * n + delta[2] * c];
  };
  const want = Math.hypot(delta[0], delta[2]);
  let moved = go(m.detourLeft > 0 ? turned(m.detour) : delta);
  // 绕障：正面撞上柱子（沿切线也滑不动）时，向一侧偏转绕开一小段，并记住这一侧，防止左右抖。
  if (m.kind !== 'spider' && want > 1e-5 && moved < want * 0.35) {
    const sides = m.detour !== 0 ? [m.detour, -m.detour] : [1, -1];
    for (const side of sides) {
      const got = go(turned(side));
      if (got >= want * 0.35) { moved = got; m.detour = side; m.detourLeft = T.detourMemory; break; }
    }
    if (moved < want * 0.35) moved = go(delta);
  }
  m.stride += moved;
  return moved;
}

/** travel() 让怪与玩家保持的最小平面间距。 */
const keepGap = (t: Target) => t.size[0] / 2 + TUNING.playerRadius + 0.12;
/** 地面出招距离：至少比最小间距多 0.1 m，玩家站着不动也能被打到。 */
const engageRange = (t: Target, reach: number) => Math.max(reach, keepGap(t) + 0.1);
const inMeleeHeight = (t: Target, dy: number, kind: 'drowned' | 'crab') =>
  Math.abs(dy) <= t.size[1] / 2 + T.meleeVerticalSlack[kind];

function turnToward(m: MonsterState, yaw: number, rate: number, dt: number): number {
  const diff = wrap(yaw - m.yaw), step = rate * dt;
  m.yaw = wrap(m.yaw + clamp(diff, -step, step));
  return Math.abs(wrap(yaw - m.yaw));
}

const floorAt=(s:ArenaSandbox,p:Point)=>s.arena.ship?.nav.region(p)?.min[1]??arenaFloor(s);
const heightAboveFeet = (player: Point, t: Target, center: number) => player[1] - (t.pos[1] - center);
const eelMouth = (pos: Point, yaw: number) => add(add(pos, UP, T.eelMouth[1]), forwardOf(yaw), T.eelMouth[2]);

/** 出伤瞬间：近战看距离与正面夹角，电鳗放出电弹，潜航傀按正面区 / 贴地冲击波分区结算。 */
function release(s: ArenaSandbox, t: Target, m: MonsterState): void {
  const st = liveStats(m);
  m.strikeAt = m.clock; m.swing++;
  if (s.arena.ship && m.kind !== 'juggernaut' && !s.arena.ship.strikeLine(m.kind, t.pos, s.position)) return;
  if (m.kind === 'eel') {
    const mouth = eelMouth(t.pos, m.yaw);
    const dir = unit(add(s.position, mouth, -1));
    s.arena.bolts.push({ id: ++s.serial, pos: mouth, dir, travelled: 0 });
    pushEffect(s, 'bolt', mouth, dir);
    m.firedAt = m.clock;
    return;
  }
  const to = add(s.position, t.pos, -1), flat = Math.hypot(to[0], to[2]);
  const facing = flat > 1e-4 ? (to[0] * Math.sin(m.yaw) + to[2] * Math.cos(m.yaw)) / flat : 1;
  if (m.kind === 'juggernaut') {
    const impact: Point = [t.pos[0] + Math.sin(m.yaw) * T.slamAhead, floorAt(s,t.pos), t.pos[2] + Math.cos(m.yaw) * T.slamAhead];
    const impactEye = add(impact, UP, T.slamSightHeight);
    if (s.arena.ship && !s.arena.ship.nav.sight(t.pos, s.position) && !s.arena.ship.nav.sight(impactEye, s.position)) return;
    pushEffect(s, 'monsterStrike', impact, forwardOf(m.yaw), m.kind, true);
    const height = heightAboveFeet(s.position, t, st.center);
    const front = flat <= T.slamFront && facing >= T.slamFacing && height <= T.slamFrontHeight;
    if (front) { if (hurtPlayer(s, st.damage, t.pos, m.kind, true)) stunPlayer(s, T.slamFrontStun); return; }
    const wave = Math.hypot(s.position[0] - impact[0], s.position[2] - impact[2]);
    // 贴地冲击波只眩晕，玩家游高即可躲开。
    if (wave <= T.slamWave && height <= T.slamWaveHeight && stunPlayer(s, T.slamWaveStun))
      s.events.push({ id: ++s.serial, kind: 'playerHit', at: s.time, pos: impact, dir: UP, monster: m.kind, heavy: false });
    return;
  }
  pushEffect(s, 'monsterStrike', add(t.pos, m.fwd, st.size[0] * 0.55), m.fwd, m.kind, false);
  if (m.kind === 'spider') {
    // 墙上的正面方向取墙面内的投影，地面则取水平朝向。
    const bite = m.surface >= 0
      ? len(to) <= T.wallBiteReach && dot(m.fwd, alongSurface(m.up, to, m.fwd)) >= T.wallBiteFacing
      : len(to) <= T.biteReach && facing >= 0.2;
    if (bite) hurtPlayer(s, st.damage, t.pos, m.kind);
    return;
  }
  if (flat <= engageRange(t, st.reach) + T.meleeSlack[m.kind] && facing >= 0.35 && inMeleeHeight(t, to[1], m.kind))
    hurtPlayer(s, st.damage, t.pos, m.kind);
}

function startAttack(m: MonsterState): void {
  m.idleFor = 0;
  setPhase(m, 'windup', liveStats(m).windup);
}

/** 两个面的公共棱角两侧落点：a 面上靠近 b 的边缘点、b 面上靠近 a 的边缘点（同柱相邻侧面、相交舱壁才足够近）。 */
function edges(a: ClimbSurface, b: ClimbSurface, y: number): [Point, Point] {
  return [onSurface(a, b.at, y), onSurface(b, a.at, y)];
}
const adjacent = (a: ClimbSurface, b: ClimbSurface, y: number) => {
  if (a.axis === b.axis) return false;
  const [p, q] = edges(a, b, y);
  return len(add(p, q, -1)) < 1.2;
};
/**
 * 玩家贴着另一面墙 / 柱面时的换面路线：返回下一个要爬上的面（相邻面直接绕过棱角，对面先绕到侧面），
 * 'down' = 不相邻，先下地再走过去；null = 留在当前面。
 */
function wallRoute(s: ArenaSandbox, t: Target, m: MonsterState): number | 'down' | null {
  const cur = CLIMB_SURFACES[m.surface], y = t.pos[1];
  const near = (c: ClimbSurface) => len(add(s.position, onSurface(c, s.position[lateralAxis(c)], s.position[1]), -1));
  const hug = (c: ClimbSurface) => (s.position[c.axis] - c.at) * c.sign < 0 ? Infinity : near(c);
  const front = (c: ClimbSurface) => (s.position[c.axis] - c.at) * c.sign;
  if (front(cur) < 0.3) {
    // 玩家在这一面背后（绕到柱子另一侧）：翻到更朝向玩家的相邻面。
    let side = -1, ahead = front(cur);
    CLIMB_SURFACES.forEach((c, i) => { if (i !== m.surface && adjacent(cur, c, y) && front(c) > ahead) { ahead = front(c); side = i; } });
    if (side >= 0) return side;
  }
  let best = -1, bestD = Infinity;
  CLIMB_SURFACES.forEach((c, i) => { const d = hug(c); if (d < bestD) { bestD = d; best = i; } });
  if (best < 0 || best === m.surface || bestD > T.wallReach + 0.6 || hug(cur) < bestD + 0.3) return null;
  const goal = CLIMB_SURFACES[best];
  if (adjacent(cur, goal, y)) return best;
  // 同一根柱子的对面：先绕到同时挨着两面的侧面。
  let via = -1, viaD = Infinity;
  CLIMB_SURFACES.forEach((c, i) => {
    if (i === m.surface || !adjacent(cur, c, y) || !adjacent(c, goal, y)) return;
    const d = near(c);
    if (d < viaD) { viaD = d; via = i; }
  });
  return via >= 0 ? via : 'down';
}

/** 视线：两点之间没有舱壁 / 柱子挡着。 */
const clearLine = (s: ArenaSandbox, from: Point) => wallTime(s, from, add(s.position, from, -1)) > 1;
const leapStart = (t: Target, m: MonsterState) => add(t.pos, m.up, m.surface >= 0 ? T.leapWallOffset : T.leapFloorOffset);
const canLeap = (s: ArenaSandbox, t: Target, m: MonsterState, dist: number) =>
  m.cooldown === 0 && m.attackLeapCooldown === 0 && m.leapCooldown === 0 && dist <= T.leapRange && clearLine(s, leapStart(t, m));

function finishLeapCooldown(m: MonsterState): void {
  if (m.leapKind === 'travel') {
    m.travelLeapCooldown = SPIDER_LEAP_SLOTS.travelCooldown;
  } else {
    m.attackLeapCooldown = SPIDER_LEAP_SLOTS.attackCooldown;
    m.leapCooldown = SPIDER_LEAP_SLOTS.attackCooldown;
  }
}

/** 飞扑起跳：沿三维直线扑向目标坐标；travel 为赶路下墙纯位移（无伤），attack 为主动扑咬。 */
function startLeap(t: Target, m: MonsterState, to: Point, kind: 'attack' | 'travel' = 'attack'): void {
  const dir = unit(to);
  m.leapKind = kind; m.leapTelegraph = 0;
  m.velocity = add(ZERO, dir, T.leapSpeed); m.leapLeft = len(to) + 1.5; m.bit = false;
  t.pos = leapStart(t, m);
  m.idleFor = 0;
  m.surface = AIR; m.fwd = dir; m.up = UP; m.hopTo = -1; t.size = add(ZERO, [1.2, 0.9, 1.2], MONSTER_SCALE.spider);
  setPhase(m, 'leap');
}

/**
 * 参战判定（只判一次，参战后不再潜伏）：
 * 1. 玩家出现在它视线内（墙面朝向一侧、没被挡住）且进入飞扑距离；2. 被玩家打中（stepMonster 里置位）；
 * 3. 场上已有别的怪在追玩家，且玩家离它 12 m 以内（隔墙也算，3B-2 再接寻路）。
 */
function spiderEngage(s: ArenaSandbox, t: Target, m: MonsterState): void {
  if (m.alert) return;
  const join = () => { m.alert = true; m.retreat = false; m.gaveUp = false; m.idleFor = 0; };
  const to = add(s.position, t.pos, -1), dist = len(to);
  const facing = m.surface < 0 || dot(to, m.up) > 0;
  const seen = dist <= T.leapRange && facing && clearLine(s, add(t.pos, m.up, 0.3));
  const pack = !m.gaveUp && dist <= T.packRadius && s.targets.some(o => o !== t && o.hp > 0 && o.monster
    && (o.monster.kind === 'spider' ? o.monster.alert : o.monster.phase !== 'idle'));
  if (seen || pack) join();
}

/**
 * 巨蛛贴墙：未参战时伏在原处不动；参战后按「哪条路最快够到玩家」行动——
 * 墙上够得着就三连咬，飞扑冷却好了且在 5.5 m 内就扑；玩家贴在相邻面 / 绕到柱子背后就翻过棱角换面；
 * 留在墙上能咬到（或等飞扑冷却比下地追更快）就沿墙贴近，否则爬下墙到地面追。
 */
function stepWallSpider(s: ArenaSandbox, t: Target, m: MonsterState, mdt: number): void {
  const c = CLIMB_SURFACES[m.surface], lat = lateralAxis(c), st = MONSTER_STATS.spider, floorY = arenaFloor(s);
  const to = add(s.position, t.pos, -1), dist = len(to);
  const fromWall = (s.position[c.axis] - c.at) * c.sign;
  spiderEngage(s, t, m);
  const route = m.phase === 'chase' && m.alert && m.hopTo < 0 ? wallRoute(s, t, m) : null;
  const proj = onSurface(c, s.position[lat], s.position[1], floorY);
  const fromProj = len(add(s.position, proj, -1));
  // 下地追：爬到墙根 + 地面跑到玩家身边的时间，和留在墙上等飞扑冷却比较。
  const runDown = ((t.pos[1] - floorY) + Math.hypot(to[0], to[2])) / st.speed;
  // 玩家悬得比地面咬击高：地面也只能等飞扑，留在墙上；玩家贴地则等冷却比下地慢就下地追。
  const high = s.position[1] - (floorY + st.center) > T.biteReach - 0.15;
  const stay = fromProj <= T.wallReach || fromProj <= T.leapRange && (high || m.leapCooldown <= runDown);
  const down = route === 'down' || route === null && !stay;
  const goalY = down && m.phase === 'chase' ? floorY : s.position[1];
  const crawl = (speed: number, goal: Point = onSurface(c, s.position[lat], goalY, floorY)) => {
    const step = add(goal, t.pos, -1), d = len(step);
    if (d < 1e-4) return 0;
    const move = Math.min(d, speed * mdt);
    t.pos = add(t.pos, step, move / d);
    if (m.phase !== 'windup') m.fwd = alongSurface(m.up, step, m.fwd);
    m.stride += move;
    return move;
  };
  let moved = 0;
  switch (m.phase) {
    case 'chase': {
      // 未参战：伏在原处不跟随玩家走位；失去兴趣时先爬回离地 2.4 m 处再潜伏。
      if (!m.alert) {
        if (m.retreat) {
          const perch = onSurface(c, t.pos[lat], floorY + T.wallSpawnHeight, floorY);
          moved = crawl(st.speed * 0.6, perch);
          if (len(add(perch, t.pos, -1)) < 0.03) m.retreat = false;
        }
        break;
      }
      if (m.hopTo >= 0) {
        // 绕过棱角：沿两面落点间的短弦爬到新面上，身体法线取两面法线的中间。
        const next = CLIMB_SURFACES[m.hopTo], [, entry] = edges(c, next, t.pos[1]);
        m.up = unit(add(surfaceNormal(c), surfaceNormal(next)));
        moved = crawl(st.speed, entry);
        if (len(add(entry, t.pos, -1)) < 0.03) attach(t, m, m.hopTo, entry[lateralAxis(next)], entry[1], s.position, floorY);
        break;
      }
      if (m.cooldown === 0 && dist <= T.wallReach) {
        m.fwd = alongSurface(m.up, to, m.fwd);
        m.combo = 0; startAttack(m); break;
      }
      if (fromWall > T.wallReach && canLeap(s, t, m, dist)) { startLeap(t, m, to); break; }
      if (typeof route === 'number') {
        // 先沿当前面爬到公共棱角，再开始换面。
        const [exit] = edges(c, CLIMB_SURFACES[route], t.pos[1]);
        moved = crawl(st.speed, exit);
        if (len(add(exit, t.pos, -1)) < 0.03) m.hopTo = route;
        break;
      }
      moved = crawl(st.speed);
      // 下地：爬到墙根后落回地面追。
      if (goalY === floorY && t.pos[1] <= floorY + 0.8) {
        landOnFloor(t, m, add(t.pos, surfaceNormal(c), 0.45), arenaBounds(s), floorY);
        m.yaw = Math.atan2(to[0], to[2]); m.fwd = forwardOf(m.yaw);
      }
      break;
    }
    case 'windup': case 'recover': {
      moved = crawl(st.speed * T.spiderPress);
      if (m.phase === 'recover') m.fwd = alongSurface(m.up, to, m.fwd);
      phaseEnd(s, t, m);
      break;
    }
    case 'rest': case 'stagger': phaseEnd(s, t, m); break;
  }
  const speed = mdt > 0 ? moved / mdt : 0;
  m.speed += (speed - m.speed) * Math.min(1, mdt * 8);
}

/** 飞扑与坠落：直线扑向起跳时玩家的 3D 坐标，近身即咬；撞墙 / 扑空后受水阻坠回地面。 */
function stepAirSpider(s: ArenaSandbox, t: Target, m: MonsterState, mdt: number): void {
  const st = MONSTER_STATS.spider;
  const step = add(ZERO, m.velocity, mdt);
  if (m.phase === 'leap') {
    const blocked = wallTime(s, t.pos, step, T.spiderAirHalf);
    const move = blocked <= 1 ? Math.max(0, blocked - 0.02) : 1;
    t.pos = add(t.pos, step, move); m.leapLeft -= len(step) * move; m.stride += len(step) * move;
    if (m.leapKind === 'attack' && len(add(s.position, t.pos, -1)) <= T.airBiteReach) {
      m.strikeAt = m.clock; m.bit = true; m.swing++;
      pushEffect(s, 'monsterStrike', t.pos, m.fwd, m.kind, false);
      hurtPlayer(s, st.damage, t.pos, m.kind);
    }
    if (m.bit || blocked <= 1 || m.leapLeft <= 0) {
      m.velocity = [m.velocity[0] * 0.15, Math.min(0, m.velocity[1] * 0.2), m.velocity[2] * 0.15];
      setPhase(m, 'fall');
    }
    return;
  }
  // 坠落：水下下沉加速度（实现暂定 7 m/s²），机身逐渐摆平。
  m.velocity = add(m.velocity, UP, -7 * mdt);
  const blocked = wallTime(s, t.pos, step, T.spiderAirHalf);
  let floorBlocked = blocked <= 1;
  if (blocked <= 1) {
    const fallStep: Point = [0, m.velocity[1] * mdt, 0];
    const vBlocked = wallTime(s, t.pos, fallStep, T.spiderAirHalf);
    if (vBlocked > 1) {
      // Blocked sideways by a vertical wall/jamb: kill horizontal drift and keep falling cleanly under gravity.
      t.pos = add(t.pos, fallStep);
      m.velocity = [0, m.velocity[1], 0];
      floorBlocked = false;
    } else {
      t.pos = add(t.pos, step, Math.max(0, blocked - 0.02));
    }
  } else {
    t.pos = add(t.pos, step);
  }
  const flat: Point = [m.fwd[0], 0, m.fwd[2]];
  m.fwd = unit(add(m.fwd, flat, 4 * mdt), forwardOf(m.yaw));
  const floor=floorAt(s,t.pos);
  if(s.arena.ship){
    const ai=s.arena.ship,b=ai.brains.get(t.id)!,groundY=floor+st.center+.13,region=ai.nav.region(t.pos);
    // If blocked vertically on top of a crate/shelf/table above true floor, never finalize landing there:
    // attach to an adjacent climbable wall or slide smoothly off toward the nearest walkable floor node!
    if(floorBlocked&&m.velocity[1]<0&&t.pos[1]>groundY+.35&&m.phaseTime<1.35){
      const wall=region?ai.nav.nearest('spider',t.pos,n=>n.r===region&&n.face>=0&&ai.nav.isReachableNode('spider',n)&&len3(n.p,t.pos)<=.85):undefined;
      if(wall){
        t.pos=wall.p;m.surface=wall.face;m.up=ai.normal(wall.face);t.size=SPIDER_WALL_SIZE(ai.gallery.surfaces[wall.face]);
        b.face=wall.face;b.path=[];b.repath=0;m.velocity=ZERO;m.combo=0;m.cooldown=.3;finishLeapCooldown(m);
        setPhase(m,'chase');return;
      }
      const drop=region?ai.nav.nearest('spider',t.pos,n=>n.r===region&&!n.door&&n.face<0&&ai.nav.isReachableNode('spider',n)):undefined;
      if(drop){
        const dx=drop.p[0]-t.pos[0],dz=drop.p[2]-t.pos[2],fl=Math.hypot(dx,dz);
        if(fl>.05){
          const slideStep:Point=[dx/fl*4.5*mdt,0,dz/fl*4.5*mdt];
          const w=wallTime(s,t.pos,slideStep,T.spiderSlideHalf);
          t.pos=add(t.pos,slideStep,w<=1?Math.max(0,w-.02):1);
          m.velocity=[dx/fl*2.4,Math.min(m.velocity[1],-1.2),dz/fl*2.4];
        }
      }
      return;
    }
    if(t.pos[1]<=groundY+.35||m.phaseTime>=1.35){
      const ground=ai.nav.connectedGround('spider',t.pos);
      if(ground){
        const safe=ai.nav.projectSafe('spider',t.pos,FLOOR);
        t.pos=safe.pos;m.surface=safe.face;m.up=ai.normal(safe.face);t.size=safe.face>=0?SPIDER_WALL_SIZE(ai.gallery.surfaces[safe.face]):st.size;
        b.face=safe.face;
      }else{
        const fallback=region?ai.nav.nearest('spider',t.pos,n=>n.r===region&&!n.door&&n.face<0&&ai.nav.isReachableNode('spider',n))
          ??ai.nav.nearest('spider',t.pos,n=>n.r===region&&n.face>=0&&ai.nav.isReachableNode('spider',n))
          :ai.nav.startNode('spider',t.pos,FLOOR);
        if(fallback){
          t.pos=fallback.p;m.surface=fallback.face;m.up=ai.normal(fallback.face);
          t.size=fallback.face>=0?SPIDER_WALL_SIZE(ai.gallery.surfaces[fallback.face]):st.size;b.face=fallback.face;
        }else{m.surface=FLOOR;m.up=UP;t.size=st.size;b.face=FLOOR;}
      }
      b.path=[];b.repath=0;m.velocity=ZERO;m.combo=0;m.cooldown=.3;finishLeapCooldown(m);
      setPhase(m,'chase');
    }
    return;
  }
  if (t.pos[1] <= floor + st.center + 0.02 || blocked <= 1 && m.velocity[1] < 0 && t.pos[1] <= floor + 1) {
    landOnFloor(t, m, t.pos, arenaBounds(s), floor);
    m.velocity = ZERO; m.combo = 0; m.cooldown = 0.3; finishLeapCooldown(m);
    // 飞扑后摇只是 5 s 内不能再扑，落地即可照常移动、撕咬。
    setPhase(m, 'chase');
  }
}

/** 失去兴趣的地面巨蛛：走到最近的墙 / 柱爬上去（之后在墙上爬回离地 2.4 m 潜伏）。 */
function retreatToWall(s: ArenaSandbox, t: Target, m: MonsterState, mdt: number): number {
  const st = MONSTER_STATS.spider, floorY = arenaFloor(s);
  let best = -1, gap = Infinity, base: Point = t.pos;
  CLIMB_SURFACES.forEach((c, i) => {
    const p: [number, number, number] = [0, t.pos[1], 0];
    p[c.axis] = c.at + c.sign * (st.size[0] / 2 + 0.05);
    p[lateralAxis(c)] = clamp(t.pos[lateralAxis(c)], c.span[0], c.span[1]);
    const d = Math.hypot(p[0] - t.pos[0], p[2] - t.pos[2]);
    if (d < gap) { gap = d; best = i; base = p; }
  });
  if (best < 0) return 0;
  const c = CLIMB_SURFACES[best];
  if (gap <= 0.4 || m.speed < st.speed * 0.2 && gap <= 1.2 && m.phaseTime > 0.3) {
    attach(t, m, best, base[lateralAxis(c)], floorY + 0.9, s.position, floorY);
    return 0;
  }
  const way: Point = [(base[0] - t.pos[0]) / gap, 0, (base[2] - t.pos[2]) / gap];
  turnToward(m, Math.atan2(way[0], way[2]), st.turn, mdt);
  return travel(s, t, m, way, st.speed * 0.6, mdt);
}

/** 地面巨蛛正面撞上的可攀爬面（墙 / 柱），没有返回 -1。 */
function contactSurface(t: Target, dir: Point): number {
  const h = MONSTER_STATS.spider.size[0] / 2;
  return CLIMB_SURFACES.findIndex(c => {
    const lat = lateralAxis(c), off = (t.pos[c.axis] - c.at) * c.sign;
    const aside = Math.abs(t.pos[lat] - clamp(t.pos[lat], c.span[0], c.span[1]));
    // 舱壁的肋板比可攀爬面凸出约 0.7 m，贴到肋板上也算撞墙。
    return off >= 0 && off <= h + 0.8 && aside <= h + 0.1 && dot(dir, surfaceNormal(c)) < -0.3;
  });
}

/**
 * 地面巨蛛：按最快够到玩家的路线行动——三维距离够得着就咬；玩家悬在头顶咬不到时，
 * 比较「原地等飞扑冷却」与「跑到能咬 / 能扑到玩家的墙柱上爬上去」哪个更快；途中被柱子挡住就直接爬上去翻过。
 */
function stepFloorSpider(s: ArenaSandbox, t: Target, m: MonsterState, mdt: number, to: Point, off: number, toward: Point): number {
  const st = MONSTER_STATS.spider, dist = len(to), flat = Math.hypot(to[0], to[2]), lift = to[1], floorY = arenaFloor(s);
  if (m.cooldown === 0 && dist <= T.biteReach - 0.05 && off < 0.5) { m.combo = 0; startAttack(m); return 0; }
  let dir = toward, speed = st.speed * (off < 1.2 ? 1 : 0.35), go = dist > T.biteReach - 0.1 && flat > 0.3;
  if (lift > T.biteReach - 0.15) {
    if (canLeap(s, t, m, dist)) { startLeap(t, m, to); return 0; }
    // 等飞扑：先走到玩家下方，冷却好了就扑；玩家太高扑不到则不考虑。
    const wait = lift <= T.leapRange ? m.leapCooldown : Infinity;
    let climbAt = -1, climbTime = Infinity, base: Point = t.pos;
    CLIMB_SURFACES.forEach((c, i) => {
      const lateral = s.position[lateralAxis(c)];
      const reach = len(add(s.position, onSurface(c, lateral, s.position[1], floorY), -1));
      if (reach > T.leapRange || (s.position[c.axis] - c.at) * c.sign < 0) return;
      const p: [number, number, number] = [0, t.pos[1], 0];
      p[c.axis] = c.at + c.sign * (st.size[0] / 2 + 0.05);
      p[lateralAxis(c)] = clamp(lateral, c.span[0], c.span[1]);
      const time = (Math.hypot(p[0] - t.pos[0], p[2] - t.pos[2]) + Math.max(0, s.position[1] - floorY - 0.9)) / st.speed;
      if (time < climbTime) { climbTime = time; climbAt = i; base = p; }
    });
    if (climbAt >= 0 && climbTime < wait) {
      const way: Point = [base[0] - t.pos[0], 0, base[2] - t.pos[2]];
      const gap = Math.hypot(way[0], way[2]);
      const stuck = m.speed < st.speed * 0.2 && gap <= 1.2;
      if (gap <= 0.4 || stuck) {
        const c = CLIMB_SURFACES[climbAt];
        attach(t, m, climbAt, base[lateralAxis(c)], floorY + 0.9, s.position, floorY);
        m.alert = true;
        return 0;
      }
      dir = add(ZERO, way, 1 / gap);
      turnToward(m, Math.atan2(way[0], way[2]), st.turn, mdt);
      go = true; speed = st.speed;
    } else go = flat > 0.6;
  }
  if (!go) return 0;
  const want = speed * mdt;
  const moved = travel(s, t, m, dir, speed, mdt);
  // 正面被墙 / 柱挡住走不动：直接爬上去，之后在墙上翻过棱角。
  if (moved < want * 0.35) {
    const hit = contactSurface(t, dir);
    if (hit >= 0) { attach(t, m, hit, t.pos[lateralAxis(CLIMB_SURFACES[hit])], floorY + 0.9, s.position, floorY); m.alert = true; }
  }
  return moved;
}

function phaseEnd(s: ArenaSandbox, t: Target, m: MonsterState): void {
  const st = liveStats(m);
  if (m.phaseTime < m.phaseLength - 1e-8) return;
  switch (m.phase) {
    case 'windup':
      release(s, t, m);
      setPhase(m, 'recover', st.recover);
      if (m.kind === 'crab' && t.shield) t.exposed = true;
      break;
    case 'recover':
      t.exposed = false;
      if (m.kind === 'spider') {
        m.combo++;
        if (m.combo < T.spiderCombo) setPhase(m, 'windup', st.windup);
        else { m.combo = 0; setPhase(m, 'rest', T.spiderRest); }
      } else { m.cooldown = m.rage ? 0 : m.kind === 'eel' ? Math.max(0, T.eelCooldown - st.recover) : T.recoverGap; setPhase(m, 'chase'); }
      break;
    case 'rest': case 'stagger': case 'flee':
      if (m.phase !== 'flee') m.cooldown = m.kind === 'eel' ? 1 : T.recoverGap;
      setPhase(m, 'chase');
      break;
  }
}

function stepMonster(s: ArenaSandbox, t: Target, m: MonsterState, dt: number, alert=false, alertPos: Point | null = null): void {
  if (t.hp <= 0) {
    if (m.phase !== 'dead') {
      setPhase(m, 'dead'); m.deathTime = 0; t.exposed = false; t.velocity = ZERO; t.knock = ZERO;
      // 死在墙上 / 空中：离开墙面，坠回地面再翻倒。
      if (m.surface >= 0) t.pos = add(t.pos, m.up, 0.35);
      if (m.surface !== FLOOR) { m.surface = AIR; m.up = UP; m.velocity = ZERO; }
      pushEffect(s, 'death', t.pos, UP, m.kind);
    }
    if (m.surface === AIR) {
      m.velocity = add(m.velocity, UP, -7 * dt);
      t.pos = add(t.pos, m.velocity, dt);
      if(s.arena.ship){
        const y=floorAt(s,t.pos)+MONSTER_STATS[m.kind].center+.13;
        if(t.pos[1]<=y){t.pos=[t.pos[0],y,t.pos[2]];m.surface=FLOOR;m.velocity=ZERO;}
      }else if (t.pos[1] <= arenaFloor(s) + MONSTER_STATS[m.kind].center) landOnFloor(t, m, t.pos, arenaBounds(s), arenaFloor(s));
    }
    m.deathTime += dt; m.clock += dt;
    return;
  }
  // 顿挫把动作压到 0.05x；水雷减速 80% 时动作与移动同步变慢。
  const scale = (t.freeze > 0 ? 0.05 : 1) * (t.slow > 0 ? ARSENAL.mine.slowFactor : 1);
  const mdt = dt * scale;
  m.clock += mdt; m.phaseTime += mdt; m.cooldown = Math.max(0, m.cooldown - mdt);
  if (m.kind === 'eel') m.swimPhase += eelTailOmega(m) * mdt;
  m.fleeCooldown = Math.max(0, m.fleeCooldown - mdt); m.leapCooldown = Math.max(0, m.leapCooldown - mdt);
  m.travelLeapCooldown = Math.max(0, m.travelLeapCooldown - mdt); m.attackLeapCooldown = Math.max(0, m.attackLeapCooldown - mdt);
  if (!s.arena.ship) m.leapTelegraph = Math.max(0, m.leapTelegraph - mdt);
  m.detourLeft = Math.max(0, m.detourLeft - mdt);
  if (m.react) { m.react.age += mdt; if (m.react.age > 0.7) m.react = null; }
  // 寄居蟹碎壳：立刻进入狂暴，击退质量骤降。
  if (m.kind === 'crab' && !t.shield && !m.rage) {
    m.rage = true; m.mass = CRAB_RAGE.mass; t.exposed = false; m.cooldown = 0.25;
    if (m.phase !== 'idle') setPhase(m, 'stagger', 0.35);
  }
  const st = liveStats(m);
  const to = add(s.position, t.pos, -1), flat = Math.hypot(to[0], to[2]), dist = len(to);
  // 电锯锯中血肉或护盾都会打断前摇，包括同一帧还受到其他武器伤害的情况。
  if (t.lastSawAt === s.time && m.phase === 'windup') { setPhase(m, 'stagger', T.staggerTime); m.combo = 0; }
  if (t.lastHitAt === s.time) {
    const guarded = t.lastGuarded;
    let strength = guarded ? 0.14 : t.lastHeavy ? 1 : t.lastSource === 'saw' ? 0.3 : 0.55;
    if (m.rage && !guarded) {
      // 玻璃疯狗：破壳后普通武器也能把它打退并打断出手。
      strength = Math.max(strength, 0.8);
      const d = t.lastHitDir, f = Math.hypot(d[0], d[2]) || 1;
      // 电锯是持续伤害：每跳都追加会把蟹越锯越远，所以锯齿不触发这份额外击退；撬棍 / 短刺等单次轻击保留。
      if (!t.lastHeavy && t.lastSource !== 'saw') t.knock = add(t.knock, [d[0] / f, 0, d[2] / f], 2.2);
      if (m.phase === 'windup') setPhase(m, 'stagger', 0.22);
    }
    if (!m.react || m.react.age > 0.08 || strength > m.react.strength) m.react = { dir: t.lastHitDir, strength, age: 0 };
    if (m.kind === 'spider') { m.alert = true; m.retreat = false; m.gaveUp = false; m.idleFor = 0; }
    // 电鳗被贴脸打中：哪怕在蓄力也立刻甩尾急退；放电后 2.5 s 后摇僵直期间不能急退。
    if (m.kind === 'eel' && m.phase !== 'recover' && flat < T.fleeRange && m.fleeCooldown === 0 && s.arena.mode === 'active') {
      if (s.arena.ship) startShipFlee(s.arena.ship, t, m, to);
      else startFlee(m, to);
    }
  }
  if(s.arena.ship){stepShipMonster(s,t,m,mdt,alert,alertPos);return;}
  if (m.kind === 'spider' && s.arena.mode === 'active' && (m.alert || m.surface === FLOOR) && !m.retreat) {
    m.idleFor += m.phase === 'chase' ? mdt : 0;
    if (m.idleFor >= T.giveUp) { m.alert = false; m.retreat = true; m.gaveUp = true; m.idleFor = 0; m.hopTo = -1; }
  }
  if (m.kind === 'spider' && m.surface !== FLOOR) {
    t.velocity = ZERO; t.knock = ZERO;
    if (s.arena.mode === 'passive') { if (m.phase !== 'idle') setPhase(m, 'idle'); m.speed = 0; return; }
    if (m.phase === 'idle') setPhase(m, 'chase');
    if (m.surface === AIR) stepAirSpider(s, t, m, mdt);
    else stepWallSpider(s, t, m, mdt);
    return;
  }
  // 行走类怪物贴地；击退的竖直分量不保留。
  const floorY = arenaFloor(s);
  if (walkers(m.kind)) t.pos = [t.pos[0], floorY + st.center, t.pos[2]];
  const toward: Point = flat > 1e-4 ? [to[0] / flat, 0, to[2] / flat] : forwardOf(m.yaw);
  const wantYaw = Math.atan2(to[0], to[2]);
  m.aim = clamp(Math.atan2(to[1], Math.max(0.3, flat)), -0.75, 0.75);
  let moved = 0;
  if (s.arena.mode === 'passive') {
    if (m.phase !== 'idle') { setPhase(m, 'idle'); t.exposed = false; m.combo = 0; }
    m.speed += (0 - m.speed) * Math.min(1, dt * 6);
    m.fwd = forwardOf(m.yaw);
    return;
  }
  if (m.phase === 'idle') setPhase(m, 'chase');
  const heightGoal = m.kind === 'eel'
    ? clamp(s.position[1] - 0.1, floorY + 0.8, floorY + 4)
    : m.kind === 'drowned' ? clamp(s.position[1] - 0.35, floorY + st.center + 0.1, floorY + st.center + 1.6) : t.pos[1];
  const climb = clamp((heightGoal - t.pos[1]) * 2, -0.9, 0.9);
  switch (m.phase) {
    case 'chase': {
      const off = turnToward(m, wantYaw, st.turn, mdt);
      if (m.kind === 'eel') {
        if (flat < T.fleeRange && m.fleeCooldown === 0) { startFlee(m, to); break; }
        moved = eelSwim(s, t, m, toward, flat, st.speed, mdt, climb);
        const clear = clearLine(s, eelMouth(t.pos, m.yaw));
        if (m.cooldown === 0 && dist <= st.reach && off < 0.35 && clear) startAttack(m);
      } else if (m.kind === 'spider') {
        if (m.retreat) spiderEngage(s, t, m);
        moved = m.retreat ? retreatToWall(s, t, m, mdt) : stepFloorSpider(s, t, m, mdt, to, off, toward);
      } else {
        if (flat > st.reach * 0.85) moved = travel(s, t, m, toward, st.speed * (off < 1.2 ? 1 : 0.35), mdt, climb);
        else if (m.kind === 'drowned') moved = travel(s, t, m, ZERO, 0, mdt, climb);
        if (m.cooldown === 0 && flat <= engageRange(t, st.reach) && off < 0.5) startAttack(m);
      }
      break;
    }
    case 'windup': {
      // 蓄力期间重型怪只微调朝向（读得懂要出招），电鳗、巨蛛与狂暴蟹持续锁定。
      const rate = m.kind === 'eel' || m.kind === 'spider' || m.rage ? st.turn : st.turn * 0.35;
      turnToward(m, wantYaw, rate, mdt);
      if (m.kind === 'spider') moved = travel(s, t, m, toward, st.speed * T.spiderPress, mdt);
      if (m.rage) moved = travel(s, t, m, toward, st.speed * 0.4, mdt);
      phaseEnd(s, t, m);
      break;
    }
    case 'recover': {
      if (m.kind === 'eel') { turnToward(m, wantYaw, st.turn, mdt); moved = eelSwim(s, t, m, toward, flat, st.speed * eelRecoverPace(m.phaseTime), mdt, climb); }
      if (m.kind === 'spider') { turnToward(m, wantYaw, st.turn, mdt); moved = travel(s, t, m, toward, st.speed * T.spiderPress, mdt); }
      phaseEnd(s, t, m);
      break;
    }
    case 'flee': {
      // 受惊甩尾急退：4.8 m/s 斜向滑退，撞墙由扫掠碰撞沿墙切线滑开；头仍朝着玩家。
      turnToward(m, wantYaw, st.turn, mdt);
      moved = travel(s, t, m, m.fleeDir, T.fleeSpeed, mdt, climb);
      phaseEnd(s, t, m);
      break;
    }
    case 'rest': case 'stagger': phaseEnd(s, t, m); break;
  }
  m.fwd = forwardOf(m.yaw);
  const speed = mdt > 0 ? moved / dt : 0;
  m.speed += (speed - m.speed) * Math.min(1, dt * 8);
}

function stepShipMonster(s:ArenaSandbox,t:Target,m:MonsterState,dt:number,alert:boolean,alertPos:Point|null){
  const ai=s.arena.ship!,b=ai.brains.get(t.id)!,st=liveStats(m),before=t.pos;
  if(s.arena.mode==='passive'){m.speed=0;setPhase(m,'idle');return;}
  const actor={pos:t.pos,yaw:m.yaw,face:b.face},to=add(s.position,t.pos,-1),dist=len(to),flat=Math.hypot(to[0],to[2])||1;
  const away:Point=[-to[0]/flat,0,-to[2]/flat];
  if(m.surface===AIR){
    const prev=t.pos;
    stepAirSpider(s,t,m,dt);
    // A pounce or fall never leaves the cabin box: the breach opening has no solid, so the region box is the wall.
    if(!ai.nav.region(t.pos)){t.pos=prev;m.velocity=[0,Math.min(0,m.velocity[1]),0];if(m.phase==='leap')setPhase(m,'fall');}
    b.travelled=ai.nav.anchorDistance(m.kind,b.patrolAnchor,t.pos);
    return;
  }
  const attacking=['windup','recover','stagger','rest','flee'].includes(m.phase);
  const sight=ai.nav.sight(t.pos,s.position);
  const blocker=ai.nav.blockingDoor(m.kind,ai.nav.region(t.pos),ai.nav.region(s.position));
  const tauntSlam=m.kind==='juggernaut'&&!!blocker&&!doorClosed(blocker)&&
    Math.hypot(s.position[0]-blocker.pos[0],s.position[2]-blocker.pos[2])<=DOOR_TAUNT_RANGE&&len3(t.pos,blocker.pos)<=2.15;
  const eelHold=m.kind==='eel'&&b.phase==='chase'&&!b.evading&&sight&&dist<=T.eelHold[1];
  // The crab and juggernaut can swing at a hovering diver; the drowned swims into its hit height first.
  const canHurt = m.kind === 'juggernaut' ? heightAboveFeet(s.position, t, st.center) <= T.slamFrontHeight
    : m.kind === 'crab' || m.kind === 'drowned' ? inMeleeHeight(t, to[1], m.kind) : true;
  const ready = m.kind === 'eel' ? dist <= st.reach
    : m.kind === 'spider' ? dist <= (m.surface >= 0 ? T.wallReach : T.spiderApproachReach)
    : tauntSlam || (m.kind !== 'drowned' || canHurt) && flat <= engageRange(t, st.reach);
  const yaw0=m.yaw;
  const telegraphing=m.kind==='spider'&&m.leapTelegraph>0;
  const attack=ai.tick(b,actor,s.position,dt,alert,attacking||eelHold||telegraphing?0:st.speed,ready,
    s.targets.filter(o=>o!==t&&o.hp>0).map(o=>o.pos),t.lastHitAt===s.time,alertPos,canHurt);
  t.pos=actor.pos;
  if(m.kind==='drowned'){
    // The lengthwise duck under the return-flight beam is posed by the animator at half the old facing-snap rate.
    m.stoop=(m.stoop??0)+(Number(actor.face===-3)-(m.stoop??0))*Math.min(1,dt*7);
    m.up=UP;m.surface=actor.face===-3?FLOOR:actor.face;
  }else{m.up=ai.normal(actor.face);m.surface=actor.face;}
  if(m.kind==='spider'){
    const narrow=ai.gallery.doors.some(d=>len3(t.pos,add(d.pos,UP,.8))<2.2)||
      !ai.nav.clear(t.pos,t.pos,m.surface<0?add(ZERO,[1.06,.39,1.06],MONSTER_SCALE.spider):ai.nav.extent('spider',m.surface));
    const tuck=m.tuck??0;m.tuck=tuck+(Number(narrow)-tuck)*Math.min(1,dt*12);
  }
  if(attack||attacking||eelHold||telegraphing)turnToward(m,Math.atan2(to[0],to[2]),st.turn,dt);
  else m.yaw=actor.yaw;
  if (actor.face < 0) m.fwd = forwardOf(m.yaw);
  else if (m.phase !== 'windup') m.fwd = alongSurface(m.up, attack || telegraphing || m.phase === 'recover' ? to : add(actor.pos, before, -1), m.fwd);
  const rSpider=ai.nav.region(t.pos),rPlayer=ai.nav.region(s.position);
  const leapRoomOk=!!rSpider&&!!rPlayer&&!rPlayer.shaft&&(rSpider===rPlayer
    ||ai.gallery.doors.some(d=>!doorClosed(d)&&d.rooms.includes(rSpider.id)&&d.rooms.includes(rPlayer.id)&&len3(s.position,add(d.pos,UP,1))<=1.6));
  const spiderLeapClear=(start:Point):boolean=>{
    if(!ai.nav.sight(start,s.position))return false;
    const diff=add(s.position,start,-1),d=len(diff);
    const pull=Math.min(.5,Math.max(0,d-.15));
    const end=d>1e-4?add(s.position,diff,-pull/d):start;
    if(ai.nav.clear(start,end,T.spiderAirHalf))return true;
    // Slight vertical clearance slack for doorway lintels/jamb tops at launch while keeping sight strictly clear.
    const lintelHalf:Point=[T.spiderAirHalf[0],T.spiderAirHalf[1]*.72,T.spiderAirHalf[2]];
    return ai.nav.clear(start,end,lintelHalf);
  };
  if(telegraphing){
    const groundY=floorAt(s,t.pos)+st.center+.13;
    const riseOk=m.surface>=0||(s.position[1]-t.pos[1]<=T.spiderGroundLeapMaxRise&&s.position[1]-groundY<=T.spiderGroundLeapMaxRise);
    const valid=!attacking&&b.phase==='chase'&&!ai.playerSafe&&leapRoomOk
      &&riseOk&&dist<=T.leapRange+.75&&spiderLeapClear(leapStart(t,m));
    if(!valid){m.leapTelegraph=0;}
    else{
      m.leapTelegraph=Math.max(0,m.leapTelegraph-dt);
      m.speed+= -m.speed*Math.min(1,dt*12);
      if(m.leapTelegraph===0){startLeap(t,m,to,'attack');return;}
      if(m.phase!=='chase')setPhase(m,'chase');
      return;
    }
  }
  if(!attacking&&!attack&&m.kind==='spider'&&b.phase==='chase'&&!ai.playerSafe&&
    leapRoomOk&&dist>st.reach&&canLeap(s,t,m,dist)&&b.travelled+dist<18){
    // Ground pounce is capped at 2.2 m rise (measured from floor too, never cheating via a wall hinge);
    // when climbing a wall toward a high target, finish attaching and levelling with the player first.
    const groundY=floorAt(s,t.pos)+st.center+.13;
    const climbGoal=b.path.length?b.path[b.path.length-1]:undefined;
    const headingToWall=m.surface===FLOOR&&!!climbGoal&&climbGoal.face>=0;
    const riseOk=m.surface>=0
      ||(!headingToWall&&s.position[1]-t.pos[1]<=T.spiderGroundLeapMaxRise&&s.position[1]-groundY<=T.spiderGroundLeapMaxRise);
    const climbingToLevel=m.surface>=0&&!!climbGoal&&climbGoal.face>=0
      &&s.position[1]>t.pos[1]+.85
      &&climbGoal.p[1]>t.pos[1]+.35
      &&Math.abs(climbGoal.p[1]-s.position[1])<Math.abs(t.pos[1]-s.position[1])-.35;
    if(riseOk&&!climbingToLevel&&spiderLeapClear(leapStart(t,m))){
      m.leapTelegraph=SPIDER_LEAP_TELEGRAPH;m.leapKind='attack';m.speed=0;
      if(actor.face<0){turnToward(m,Math.atan2(to[0],to[2]),st.turn,dt);m.fwd=forwardOf(m.yaw);}
      else m.fwd=alongSurface(m.up,to,m.fwd);
      if(m.phase!=='chase')setPhase(m,'chase');
      return;
    }
  }
  if(!attacking&&m.kind==='spider'&&m.surface>=0&&m.travelLeapCooldown===0){
    const start=leapStart(t,m);
    if(b.path.length>0&&b.path[b.path.length-1].face<0){
      // Travel wall-drop pounce (1.0 s cooldown, non-damaging): pick the furthest clear forward floor point along the path
      // (sampling string-pulled floor segments) preferring horizontal reach >= 1.5 m within leapRange.
      const candidates:Point[]=[];
      let prevFloor:Point|null=null;
      let prevFloorRegion:string|null=null;
      for(const n of b.path){
        if(n.face>=0||n.hinge){prevFloor=null;prevFloorRegion=null;continue;}
        if(prevFloor&&prevFloorRegion===n.r.id){
          const seg=len3(prevFloor,n.p);
          if(seg>.75){
            const steps=Math.ceil(seg/.5);
            for(let k=1;k<steps;k++){
              const u=k/steps;
              candidates.push([prevFloor[0]+(n.p[0]-prevFloor[0])*u,prevFloor[1]+(n.p[1]-prevFloor[1])*u,prevFloor[2]+(n.p[2]-prevFloor[2])*u]);
            }
          }
        }
        candidates.push(n.p);
        prevFloor=n.p;prevFloorRegion=n.r.id;
      }
      let bestFar:Point|null=null,bestFarHoriz=-1;
      let bestNear:Point|null=null,bestNearHoriz=-1;
      for(let i=candidates.length-1;i>=0;i--){
        const p=candidates[i];
        const rLand=ai.nav.region(p);
        if(!rLand||rLand.shaft||len3(start,p)>T.leapRange)continue;
        if(!ai.nav.isValid('spider',p,FLOOR)||!ai.nav.clear(start,p,T.spiderAirHalf))continue;
        const horiz=Math.hypot(p[0]-start[0],p[2]-start[2]);
        if(horiz>=1.5){
          if(horiz>bestFarHoriz){bestFarHoriz=horiz;bestFar=p;}
        }else if(horiz>bestNearHoriz){
          bestNearHoriz=horiz;bestNear=p;
        }
      }
      const land=bestFar??bestNear;
      if(land){b.path=[];startLeap(t,m,add(land,start,-1),'travel');return;}
    }else if(!attack&&!ready&&b.phase==='chase'&&b.path.length===0&&rSpider){
      // Isolated narrow wall (e.g. doorway jamb) with no valid chase path: drop to a clear floor node toward the player
      // unless waiting on a high wall to dive-pounce a high-hovering player in this room.
      const groundY=floorAt(s,t.pos)+st.center+.13;
      const waitingHighHover=rSpider===rPlayer&&s.position[1]-groundY>T.spiderGroundLeapMaxRise&&dist<=T.leapRange;
      if(!waitingHighHover){
        let bestFar:Point|null=null,bestFarScore=Infinity;
        let bestNear:Point|null=null,bestNearScore=Infinity;
        const aimPos=b.lastKnownPos;
        for(const n of ai.nav.nodes('spider')){
          if(n.r!==rSpider||n.face>=0||n.door||!ai.nav.isReachableNode('spider',n))continue;
          if(len3(start,n.p)>T.leapRange||!ai.nav.clear(start,n.p,T.spiderAirHalf))continue;
          const horiz=Math.hypot(n.p[0]-start[0],n.p[2]-start[2]);
          const score=len3(n.p,aimPos)-horiz*.25;
          if(horiz>=1.5){
            if(score<bestFarScore){bestFarScore=score;bestFar=n.p;}
          }else if(score<bestNearScore){
            bestNearScore=score;bestNear=n.p;
          }
        }
        const land=bestFar??bestNear;
        if(land){b.path=[];startLeap(t,m,add(land,start,-1),'travel');return;}
      }
    }
  }
  const eelBob=Math.sin(b.swimClock*T.eelBobRate)*T.eelBobAmp;
  const eelGoalY=s.position[1]-.1+eelBob;
  const pickEelWeave=():Point=>{
    const pref=Math.sin(m.clock*.7)>=0?1:-1;
    const left:Point=[-away[2]*pref,0,away[0]*pref],right:Point=[-left[0],0,-left[2]];
    const scoreDir=(d:Point)=>{
      const clr=ai.nav.rayClearance('eel',t.pos,d,1.6,-1);
      const probe:Point=[t.pos[0]+d[0]*Math.min(1,clr*.7),t.pos[1],t.pos[2]+d[2]*Math.min(1,clr*.7)];
      return clr+ai.nav.horizontalClearance(probe,bodies.eel.height)*.9;
    };
    return scoreDir(left)>=scoreDir(right)?left:right;
  };
  if(attacking){
    if(m.kind==='eel'&&m.phase==='flee'){
      const next=stepShipSlide(ai,'eel',t.pos,m.fleeDir,T.fleeSpeed*dt,b.face,eelGoalY);
      if(len3(t.pos,next)<T.fleeSpeed*dt*.35){
        m.fleeDir=pickShipEelDir(ai,t.pos,away,m.swing%2===0?1:-1);
        t.pos=stepShipSlide(ai,'eel',t.pos,m.fleeDir,T.fleeSpeed*dt,b.face,eelGoalY);
      }else t.pos=next;
    }else if(m.kind==='eel'&&m.phase==='recover'){
      const pace=st.speed*eelRecoverPace(m.phaseTime);
      const [nearHold,farHold]=T.eelHold;
      let moveDir:Point;
      if(dist<nearHold)moveDir=pickShipEelDir(ai,t.pos,away,m.swing%2===0?1:-1);
      else if(dist>farHold&&sight)moveDir=[-away[0],0,-away[2]];
      else moveDir=pickEelWeave();
      t.pos=stepShipSlide(ai,'eel',t.pos,moveDir,pace*(dist>=nearHold&&dist<=farHold?.6:1)*dt,b.face,eelGoalY);
    }else{
      const dir=m.phase==='flee'?m.fleeDir
        :m.kind==='spider'&&b.face>=0?alongSurface(m.up,to,m.fwd)
        :forwardOf(m.yaw);
      const pace=m.phase==='flee'?T.fleeSpeed:
        (m.phase==='windup'||m.phase==='recover')&&m.kind==='spider'?st.speed*T.spiderPress:0;
      if(pace)t.pos=stepShipSlide(ai,m.kind,t.pos,dir,pace*dt,b.face);
    }
    phaseEnd(s,t,m);
  }else if(eelHold&&b.phase==='chase'){
    if(m.phase!=='chase')setPhase(m,'chase');
    if(dist<T.fleeRange&&m.fleeCooldown===0){startShipFlee(ai,t,m,to);}
    else{
      const [nearHold]=T.eelHold;
      if(dist<nearHold){
        const retreat=pickShipEelDir(ai,t.pos,away,m.swing%2===0?1:-1);
        t.pos=stepShipSlide(ai,'eel',t.pos,retreat,st.speed*dt,b.face,eelGoalY);
      }else{
        t.pos=stepShipSlide(ai,'eel',t.pos,pickEelWeave(),st.speed*.6*dt,b.face,eelGoalY);
      }
      if(m.cooldown===0&&dist<=st.reach&&Math.abs(wrap(Math.atan2(to[0],to[2])-m.yaw))<.5)startAttack(m);
    }
  }else if(attack){
    if(m.phase!=='chase')setPhase(m,'chase');
    if(m.kind==='eel'&&dist<T.fleeRange&&m.fleeCooldown===0)startShipFlee(ai,t,m,to);
    else if(m.cooldown===0&&Math.abs(wrap(Math.atan2(to[0],to[2])-m.yaw))<.5)startAttack(m);
  }else if(m.phase!==(b.phase==='chase'?'chase':'idle'))setPhase(m,b.phase==='chase'?'chase':'idle');
  const activeEnd=t.pos;
  // Smooth mouth-outpost wall clearance after all eel motion & yaw turns (aiming, patrol, cruise, flee), never locking yaw.
  if(m.kind==='eel')t.pos=ai.nav.resolveEelMouth(t.pos,m.yaw,3.5*dt);
  // Spider legs step through an in-place turn and ease back to rest instead of snapping (stop-start crowding).
  const turned=m.kind==='spider'&&m.surface!==AIR?Math.abs(wrap(m.yaw-yaw0))*.45:0;
  // Exclude passive mouth-outpost pushback from eel animation speed and low-pass smooth it like the spider.
  const moved=len3(before,m.kind==='eel'?activeEnd:t.pos)+turned;m.stride+=moved;
  const speed=dt>0?moved/dt:0;
  m.speed=m.kind==='spider'?m.speed+(speed-m.speed)*Math.min(1,dt*8)
    :m.kind==='eel'?m.speed+(speed-m.speed)*Math.min(1,dt*6):speed;
}

/** 电鳗后摇移速倍率：前 1 s 50%，之后 1 s 线性回到 100%，最后 0.5 s 正常。 */
export function eelRecoverPace(time: number): number {
  const ramp = clamp((time - T.eelRecoverHold) / T.eelRecoverRamp, 0, 1);
  return T.eelRecoverSlow + (1 - T.eelRecoverSlow) * ramp;
}

/** 电鳗中距离游弋：保持 5.5–8.5 m，缓慢横移，不贴脸硬撞。返回平面位移。 */
function eelSwim(s: ArenaSandbox, t: Target, m: MonsterState, toward: Point, flat: number, speed: number, mdt: number, climb: number): number {
  const [near, far] = T.eelHold;
  const dirSign = flat > far ? 1 : flat < near ? -1 : 0;
  const side: Point = [-toward[2], 0, toward[0]];
  const weave = Math.sin(m.clock * 0.7) * 0.45;
  const dir = add(add(ZERO, toward, dirSign), side, weave);
  const l = Math.hypot(dir[0], dir[2]) || 1;
  return travel(s, t, m, add(ZERO, dir, 1 / l), speed * Math.min(1, l), mdt, climb);
}

function startFlee(m: MonsterState, to: Point): void {
  const flat = Math.hypot(to[0], to[2]) || 1;
  const away: Point = [-to[0] / flat, 0, -to[2] / flat];
  const side = m.swing % 2 === 0 ? 1 : -1;
  // 远离玩家并带约 30° 侧翼斜角。
  m.fleeDir = unit(add(away, [-away[2] * side, 0, away[0] * side], 0.55));
  m.fleeCooldown = T.fleeCooldown; m.swing++;
  setPhase(m, 'flee', T.fleeTime);
}

function stepBolts(s: ArenaSandbox, dt: number): void {
  const a = s.arena;
  a.spent = a.spent.filter(b => s.time - b.at < 1);
  const keep: Bolt[] = [];
  for (const b of a.bolts) {
    const step = T.boltSpeed * dt;
    const delta = add(ZERO, b.dir, step);
    const wall = wallTime(s, b.pos, delta);
    // 线段到玩家球心的最近距离。
    const rel = add(s.position, b.pos, -1);
    const along = clamp(dot(rel, b.dir), 0, Math.min(step, wall * step));
    const close = add(b.pos, b.dir, along);
    const miss = len(add(s.position, close, -1));
    if (miss <= T.boltRadius && hurtPlayer(s, MONSTER_STATS.eel.damage, close, 'eel')) { a.spent.push({ id: b.id, pos: close, at: s.time }); continue; }
    if (wall <= 1) { a.spent.push({ id: b.id, pos: add(b.pos, delta, wall), at: s.time }); continue; }
    b.pos = add(b.pos, delta); b.travelled += step;
    if (b.travelled > MONSTER_STATS.eel.reach + 4) { a.spent.push({ id: b.id, pos: b.pos, at: s.time }); continue; }
    keep.push(b);
  }
  a.bolts = keep;
}

export function clearAggroOnExtract(s: ArenaSandbox): void {
  s.arena.extracted = true;
  s.arena.bolts = [];
  s.pendingStrike = null;
  s.arena.ship?.clearAggroOnExtract();
  for (const target of s.targets) {
    const m = target.monster;
    if (!m || target.hp <= 0) continue;
    setPhase(m, 'idle');
    m.alert = m.bit = m.retreat = false;
    m.combo = m.aim = m.leapLeft = m.leapTelegraph = 0;
    m.velocity = ZERO;
    target.exposed = false;
  }
}

export function stepArenaDisengaged(s: ArenaSandbox, dt: number): void {
  s.arena.bolts = [];
  for (const target of s.targets) {
    const monster = target.monster;
    if (!monster) continue;
    if (target.hp <= 0) {
      stepMonster(s, target, monster, dt);
      continue;
    }
    const away = add(target.pos, s.position, -1);
    const flat = Math.hypot(away[0], away[2]);
    monster.alert = false;
    monster.combo = 0;
    monster.aim = 0;
    target.exposed = false;
    if (monster.phase !== 'flee') setPhase(monster, 'flee');
    if (flat > 1e-4) monster.yaw = Math.atan2(away[0], away[2]);
    monster.fwd = forwardOf(monster.yaw);
    monster.clock += dt;
    const before = target.pos;
    moveTarget(s, target, add(ZERO, monster.fwd, liveStats(monster).speed * dt));
    monster.speed = dt > 0 ? len(add(target.pos, before, -1)) / dt : 0;
  }
}

export function stepMonsterArena(
  s: ArenaSandbox, i: ArenaInput, dt: number, externalSwim?: Parameters<typeof stepCombatSandbox>[3],
): void {
  if (s.arena.extracted) return;
  s.lookYaw = i.yaw;
  const placements = s.arena.placements,ai=s.arena.ship;
  if(ai){
    if(i.spawn===6)i={...i,reset:true};
    // In safe zones, weapon attacks are blocked and only the repair kit can be used.
    // Safe zone = shaft interior (0.28 m in / 0.16 m out hysteresis) or the open sea outside the hull; committed once per frame.
    ai.updateSafeZone(s.targets.filter(t=>t.hp>0),s.position);
    s.safe=ai.playerSafe;
    ai.updateDoors(dt,[{pos:s.position,half:[.28,.3,.28]},...s.targets.filter(t=>t.hp>0).map(t=>({pos:t.pos,half:ai.nav.extent(t.monster!.kind,t.monster!.surface)}))]);
  } else if(s.layout.safeRoom) {
    s.safe=isInsideSafeRoom(s.position,s.layout.safeRoom,s.safe);
  }
  const room=s.layout.safeRoom;
  const safeAt=ai ? (p: Point) => ai.nav.isInSafeZone(p,s.safe)
    : room ? (p: Point) => isInsideSafeRoom(p,room,s.safe) : undefined;
  stepCombatSandbox(s, i, dt, externalSwim, safeAt);
  if (i.reset) {
    if(ai){resetShipSquad(s,ai);return;}
    // T：满血满弹，并把当前这组怪按原站位重新刷出（满盾）。
    s.arena.bolts = [];
    s.targets = [];
    s.arena.placements = placements;
    for (const p of placements) place(s, p);
    return;
  }
  if (!ai && i.spawn !== undefined) spawnArena(s, i.spawn);
  if (i.toggleMode) s.arena.mode = s.arena.mode === 'active' ? 'passive' : 'active';
  if (i.toggleDebug) s.arena.debug = !s.arena.debug;
  stepBolts(s, dt);
  const noises=ai?s.events.filter(e=>e.id>ai.lastNoise&&['shotgun','harpoon','swing','stab','playerHit','monsterStrike','blast','bolt','hit','saw'].includes(e.kind)).map(e=>e.pos):[];
  if(ai)ai.lastNoise=s.serial;
  const broadcast=!!ai&&ai.broadcastAggro&&T.broadcastAggro;
  const callers=broadcast?s.targets.filter(t=>t.hp>0&&ai.brains.get(t.id)!.phase==='chase'&&!ai.brains.get(t.id)!.evading&&
    (ai.nav.sight(t.pos,s.position)||t.monster!.phase==='windup'||t.monster!.phase==='recover')):[];
  // Same-room sharing: a chaser that sees the diver refreshes its roommates every ~0.5 s (never next door / upstairs).
  const shared=broadcast?ai.shareTargets(dt,s.targets.filter(t=>t.hp>0),s.position):undefined;
  for(const t of s.targets)if(t.monster){
    let alertPos:Point|null=null;
    if(ai){
      const heardNoise=noises.find(p=>hearsFight(ai.nav,p,t.pos));
      if(heardNoise)alertPos=heardNoise;
      else{
        const caller=callers.find(o=>o!==t&&hearsFight(ai.nav,o.pos,t.pos));
        if(caller)alertPos=caller.pos;
      }
      if(shared?.has(t.id))alertPos=s.position;
    }
    stepMonster(s,t,t.monster,dt,!!alertPos,alertPos);
  }
  s.targets = s.targets.filter(t => !t.monster || t.monster.phase !== 'dead' || t.monster.deathTime < T.corpseTime);
}

export function formatAiDebugHud(s: ArenaSandbox): string {
  const ai = s.arena.ship;
  if (!ai) return '';
  const here = ai.nav.region(s.position);
  const facesHere = here ? ai.gallery.surfaces.filter(f => f.region === here.id).length : 0;
  const safeLabel = ai.playerSafe ? (ai.nav.outsideShip(s.position) ? 'SEA' : 'SHAFT') : 'no';
  const lines = [`[AI DEBUG] safe:${safeLabel} | room:${here?.id ?? 'outside'} (faces ${facesHere}) | broadcast:${ai.broadcastAggro ? 'on' : 'off'}`];
  for (const t of s.targets) {
    const m = t.monster, b = ai.brains.get(t.id);
    if (!m || !b || t.hp <= 0) continue;
    const dist = len3(t.pos, s.position);
    const label = b.relocating ? 'Relocate' : b.phase === 'patrol' && b.grace > 0 ? 'Cooldown' : b.phase;
    const extra = b.phase === 'watch' ? ` watch ${Math.max(0, b.countdown).toFixed(1)}s`
      : b.grace > 0 ? ` grace ${b.grace.toFixed(1)}s` : '';
    const tele = m.leapTelegraph > 0 ? ` tele ${m.leapTelegraph.toFixed(2)}s` : '';
    lines.push(`${MONSTER_STATS[b.kind].name}#${t.id} ${label}/${m.phase} ${dist.toFixed(1)}m wp:${b.path.length}${extra}${tele}${b.unreach > 0 ? ` unr:${b.unreach.toFixed(1)}` : ''}`);
  }
  return lines.join('\n');
}

export function arenaHud(s: ArenaSandbox) {
  const hud = combatHud(s);
  const alive = s.targets.filter(t => t.monster && t.hp > 0).length;
  const mode = s.arena.mode === 'active' ? '[K] 主动交战' : '[K] 木桩呆立';
  const ai=s.arena.ship;
  if(ai){
    const nearest=s.targets.filter(t=>t.hp>0).sort((a,b)=>len3(a.pos,s.position)-len3(b.pos,s.position))[0];
    let state='场上 0 只';
    if(nearest){
      const brain=ai.brains.get(nearest.id)!;
      const phase=brain.phase==='patrol'?'巡逻':brain.phase==='chase'?(brain.evading?'规避':'追击'):
        brain.phase==='watch'?'张望 '+Math.max(0,brain.countdown).toFixed(1)+'s':'排查 '+brain.countdown.toFixed(1)+'s';
      const region=ai.nav.region(nearest.pos)?.name??ai.gallery.regions.find(r=>r.id===brain.home)?.name??'舱外';
      state=MONSTER_STATS[brain.kind].name+'　状态: '+phase+'　'+region+'　锚点 '+len3(nearest.pos,brain.patrolAnchor).toFixed(1)+'m';
    }
    const debugBlock = s.arena.debug ? '\n' + formatAiDebugHud(s) : '';
    return {...hud,status:mode+'　'+state+' | '+hud.status+debugBlock,keys:'F 开关门　F6 重置编队与门　K 切换模式　F8 调试叠层\n'+hud.keys};
  }
  return {
    ...hud,
    status: mode + '  ·  场上 ' + alive + ' 只  |  ' + hud.status,
    keys: 'F1 溺尸　F2 电鳗　F3 巨蛛　F4 寄居蟹　F5 潜航傀　F6 全员　K 切换模式\n' + hud.keys,
  };
}
