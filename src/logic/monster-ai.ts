import { ARENA_TUNING, MONSTER_STATS, SAFE_ZONE, surfaceNormal } from '../data/arena-gallery.ts';
import { offset, type Box, type Passage, type ShipGallery } from '../data/arena-ship-gallery.ts';
import type { MonsterModelId as Kind } from '../data/monster-models.ts';
import type { Point } from '../data/ship.ts';
import { ShipNav, bodies, doorClosed, type Node } from './ship-nav3d.ts';
import { navigationFrames } from './monster-director.ts';
import { MONSTER_RESPAWN_RULES } from '../data/monster-spawns.ts';

export const PATROL_RADIUS: Record<Kind, number> = { drowned: 4.5, eel: 8, crab: 5.5, juggernaut: 6.5, spider: 0 };
export const CHASE_LEASH = 18;
export const INVESTIGATE_TIME = 5.0;
export const DOOR_TAUNT_RANGE = 2.6;
/** 够不着规则：持续够不着多久必须换行为 / 放弃（负责人 3B2-P4 拍板）。 */
export const UNREACH_SWITCH = 2.0;
export const UNREACH_GIVEUP = 5.0;
/** 换行为的实际触发点，留余量保证在 UNREACH_SWITCH 内已经动起来（实现暂定）。 */
const UNREACH_ACT = 1.0;
/** 放弃后短暂不因"看见"重新追；路径真的可达或被击中时立即恢复（实现暂定）。 */
const REAGGRO_GRACE = 3.0;
/** 放弃冷却期间"玩家是否重新可达"的寻路复查间隔（节流，实现暂定）。 */
const GRACE_PROBE = 0.4;
const HEAR_RANGE = 12;
const LIVE_RANGE = 16;
/** 追击态视线记忆：被门框 / 栏杆 / 高低差短暂遮挡时继续追玩家实时位置（3B2-P6，实现暂定）。 */
export const SIGHT_MEMORY = 1.35;
/** 极近距无墙遮挡即视为发现，无条件重锁追击（实现暂定）。 */
export const CLOSE_LOCK = 2.0;
/** 同房目标共享间隔（负责人拍板约 0.5 s）。 */
export const ROOM_SHARE = 0.5;
/** 游泳怪直线直追的最大检查距离（节流，实现暂定）。 */
const DIRECT_SWIM = 8;
/** 玩家进安全区 / 游出船外后，追击怪就地朝安全区停望的纯计时器时长（秒，不看路点）。 */
export const WATCH_TIME = 1.0;
/** 路点到达半径（原 0.065 m 死踩点）：门口节点收紧防裁门框，普通节点随体型放宽，换面节点保持精确。 */
const DOOR_REACH = .12, FACE_REACH = .065;
const nodeReach = (k: Kind) => Math.min(.2, Math.max(.12, bodies[k].width * .1));
/** 怪与怪最小体心间距（相对体宽）、怪与玩家最小体心间距。 */
const BODY_GAP = .9, PLAYER_RADIUS = .3;

export interface Brain {
  kind: Kind;
  /**
   * Brain owns high-level decisions only: perception, target, phase machine, route, safe-zone watch and grace cool-down.
   * MonsterState (monster-arena.ts) owns low-level motion execution plus attack wind-up / strike / recover / cooldowns.
   * Brain reads nothing from MonsterState; MonsterState only reads Brain.phase (chase vs idle) when no attack is running.
   * watch: the player entered a safe zone (shaft or open sea); stand still facing it for WATCH_TIME, then walk back to patrolAnchor.
   */
  phase: 'patrol' | 'chase' | 'investigate' | 'watch';
  patrolAnchor: Point;
  home: string;
  lastKnownPos: Point;
  path: Node[];
  target: Point;
  face: number;
  unseen: number;
  wait: number;
  travelled: number;
  countdown: number;
  repath: number;
  planDelay: number;
  leashDelay: number;
  playerOutside: boolean;
  probeDelay: number;
  probeGoal: Point;
  pending?: { phase: Brain['phase']; goal: Point; face?: number; patrol: boolean; anchor: Point; path: Node[] };
  refresh: number;
  stuck: number;
  stuckCount: number;
  sample: Point;
  bias: number;
  aimFace?: number;
  relocating: boolean;
  probing: boolean;
  wanderWait: number;
  lookPhase: number;
  lastPlayerPos: Point | null;
  lastPlayerDir: Point;
  evading: boolean;
  evadeTimer: number;
  doorBlocked: Passage | null;
  /** Continuous seconds the player has been perceived but neither attackable nor reachable. */
  unreach: number;
  /** Stall tracker for chase movement so teammate body-blocking cannot falsely forgive `unreach`. */
  stallAnchor: Point;
  stallClock: number;
  /** Currently executing a reposition picked by the unreachable rule. */
  flanking: boolean;
  /** Last chase plan actually ended at the player. */
  reached: boolean;
  /** After giving up, seconds during which sight alone does not restart a chase. */
  grace: number;
  /** Countdown to the next throttled reachability check during grace, and its last result. */
  graceProbe: number;
  graceOpen: boolean;
  /** Seconds left of the hit / point-blank lock: unseen and leash exits are suppressed meanwhile. */
  lock: number;
  /** Seconds the live player position is still tracked after losing direct sight (SIGHT_MEMORY). */
  memory: number;
  /** Continuous phase clock for eel ±0.5 m patrol/cruise vertical bobbing. */
  swimClock: number;
}

export interface Actor { pos: Point; yaw: number; face: number }

const len3 = (a: Point, b: Point) => {
  const dx = a[0]-b[0], dy = a[1]-b[1], dz = a[2]-b[2];
  return Math.sqrt(dx*dx + dy*dy + dz*dz);
};
const horizontal = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[2] - b[2]);
const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export function perceives(nav: ShipNav, k: Kind, actor: Actor, player: Point, visible = nav.sight(actor.pos, player)) {
  const p = actor.pos;
  if (!visible) return false;
  // Spider sense (GDD §12.4 final): 8.0 m 3D sphere within the same room with clear LOS, ignoring the 130° yaw cone.
  if (k === 'spider') {
    const a = nav.region(p);
    return !!a && nav.region(player) === a && len3(p, player) <= ARENA_TUNING.spiderSenseRange;
  }
  if (!nav.verticallyLinked(p, player)) return false;
  if (len3(p, player) <= 1.25) return true;
  const h = horizontal(p, player), reach = k === 'eel' ? 10 : 9;
  return h <= reach && ((player[0] - p[0]) * Math.sin(actor.yaw) + (player[2] - p[2]) * Math.cos(actor.yaw) >= h * Math.cos(65 * Math.PI / 180));
}

export function hearsFight(nav: ShipNav, source: Point, at: Point) {
  const a = nav.region(source), b = nav.region(at);
  if (!a || !b || !nav.sameDeck(source, at)) return false;
  if (a === b) return len3(source, at) <= HEAR_RANGE;
  // Room combat carries into the directly connected corridor (even through a closed unlocked door).
  if (!a.corridor && b.corridor) {
    return nav.gallery.doors.some(d => !d.locked && d.rooms.includes(a.id) && d.rooms.includes(b.id)
      && Math.min(len3(source, at), len3(d.pos, at)) <= HEAR_RANGE);
  }
  // Corridor combat never leaks through closed walls into side rooms; only an already-open door with clear LOS carries in.
  if (a.corridor && !b.corridor) {
    return len3(source, at) <= HEAR_RANGE && nav.sight(source, at) &&
      nav.gallery.doors.some(d => !doorClosed(d) && !d.locked && d.rooms.includes(a.id) && d.rooms.includes(b.id));
  }
  return false;
}

export function brainAt(k: Kind, n: Node, ordinal: number): Brain {
  return {
    kind: k, phase: 'patrol', patrolAnchor: n.p, home: n.r.id, lastKnownPos: n.p, path: [], target: n.p, face: n.face,
    unseen: 0, wait: 0, travelled: 0, countdown: INVESTIGATE_TIME, repath: 0, refresh: .25 + (ordinal % 8) / 80,
    planDelay: 0, leashDelay: 0, playerOutside: false, probeDelay: 0, probeGoal: n.p,
    stuck: 0, stuckCount: 0, sample: n.p, bias: ordinal, relocating: false, probing: false, wanderWait: 0, lookPhase: 0,
    lastPlayerPos: null, lastPlayerDir: [0, 0, 0], evading: false, evadeTimer: 0, doorBlocked: null,
    unreach: 0, stallAnchor: n.p, stallClock: 0, flanking: false, reached: true, grace: 0, graceProbe: 0, graceOpen: false, lock: 0, memory: 0,
    swimClock: ordinal * 1.7,
  };
}

export class ShipAI {
  lastNoise = 0;
  /** Single switch gating same-room target sharing (shareTargets) and ally combat callouts (callers). */
  broadcastAggro: boolean = ARENA_TUNING.broadcastAggro;
  readonly nav: ShipNav;
  readonly solids: Box[];
  readonly brains = new Map<string, Brain>();
  private remaining = 2;
  private waiting = new Set<Brain>();
  private reserved = new Set<Brain>();
  private directorFrames = false;
  private ticked = new Set<Brain>();
  private validated = new WeakMap<Brain, Point>();

  constructor(readonly gallery: ShipGallery, readonly random = Math.random) {
    this.nav = new ShipNav(gallery);
    this.solids = [...gallery.solids];
    if ('availableRoomIds' in gallery) {
      navigationFrames.set(gallery.availableRoomIds as ReadonlySet<string>, {
        beginFrame: () => {
          this.directorFrames = true;
          this.beginFrame();
        },
        prepareAnchor: (kind, pos) => this.nav.prepareAnchor(MONSTER_RESPAWN_RULES[kind].model, pos),
      });
    }
    this.updateDoors(0);
  }

  private beginFrame() {
    this.remaining = 2;
    this.reserved.clear();
    for (const b of this.waiting) {
      if (!this.ticked.has(b) || b.pending?.phase !== b.phase) {
        this.waiting.delete(b);
        b.pending = undefined;
      } else if (b.planDelay <= 0 && this.reserved.size < 2) {
        this.reserved.add(b);
      }
    }
    this.ticked.clear();
  }

  /** Doors only block movement and sight when fully closed (!opened && progress <= 0.05). */
  updateDoors(dt: number, _occupants: readonly { pos: Point; half: Point }[] = []) {
    if (!this.directorFrames && this.ticked.size) this.beginFrame();
    let changed = false;
    this.solids.length = this.gallery.solids.length;
    for (const d of this.gallery.doors) {
      if (!d.hinged) continue;
      const goal = Number(d.opened);
      d.progress += Math.sign(goal - d.progress) * Math.min(Math.abs(goal - d.progress), dt / .25);
      if (doorClosed(d)) {
        if (d.progress > 0 || dt === 0) changed = true;
        this.solids.push(this.nav.closedBox(d));
      }
    }
    if (changed) this.validated = new WeakMap();
  }

  resetDoors() {
    for (const d of this.gallery.doors) if (d.hinged) { d.opened = false; d.progress = 0; }
    this.updateDoors(0);
  }

  spawn(k: Kind, pos: Point, region: string, ordinal: number) {
    const n = this.nav.nearest(k, pos, n => n.r.id === region && this.nav.safe(n) && (k !== 'spider' || n.face >= 0))!;
    return brainAt(k, n, ordinal);
  }

  private plan(b: Brain, p: Point, to: Point, patrol = false) {
    if (b.planDelay > 0 || this.remaining <= this.reserved.size && !this.reserved.has(b)) {
      this.waiting.add(b);
      b.pending = { phase: b.phase, goal: to, face: b.aimFace, patrol, anchor: b.patrolAnchor, path: b.path };
      return b.reached;
    }
    this.waiting.delete(b);
    this.reserved.delete(b);
    b.pending = undefined;
    this.remaining--;
    b.planDelay = .25;
    const route = this.nav.path(b.kind, p, to, d => !patrol || d.opened || horizontal(d.pos, b.patrolAnchor) <= PATROL_RADIUS[b.kind], b.bias, b.aimFace);
    b.path = route.steps;
    while (b.path.length && len3(p, b.path[0].p) < .05 && b.face === b.path[0].face) b.path.shift();
    if (b.path.length > 1 && b.path[0].face === b.face && b.path[1].face === b.face &&
      this.nav.clear(p, b.path[1].p, this.nav.extent(b.kind, b.face))) {
      const d0 = b.path[0].door;
      if (!d0) b.path.shift();
      else if (d0 === b.path[1].door) {
        const lat = d0.normal[0] ? 2 : 0;
        if (Math.abs(p[lat] - d0.pos[lat]) <= .2) b.path.shift();
      }
    }
    b.target = to;
    return route.reached;
  }

  /** Clip a planned polyline so no point strays beyond CHASE_LEASH net distance from patrolAnchor. */
  private clipToLeash(b: Brain, from: Point) {
    const anchor = b.patrolAnchor;
    let prev = from;
    let prevDist = this.nav.anchorDistance(b.kind, anchor, prev);
    if (prevDist >= CHASE_LEASH - .02) { b.path.length = 0; return; }
    let count = 0;
    for (const n of b.path) {
      const seg = len3(prev, n.p);
      const d = this.nav.anchorNodeDistance(b.kind, anchor, n);
      if (d > CHASE_LEASH && seg > 1e-4) {
        const ratio = Math.max(0, Math.min(1, (CHASE_LEASH - prevDist) / Math.max(d - prevDist, 1e-4)));
        const clipped = offset(prev, offset(n.p, prev, -1), ratio);
        if (len3(prev, clipped) > .05) { b.path[count] = { ...n, p: clipped }; count++; }
        break;
      }
      prev = n.p; prevDist = d; count++;
    }
    b.path.length = count;
  }

  /** Extend last seen position ~1.35m along player's last fleeing direction, keeping it clear and within leash. */
  private probeForward(b: Brain, a: Actor, base: Point): Point {
    if (b.probeDelay > 0) return b.probeGoal;
    b.probeDelay = .3;
    const dir = b.lastPlayerDir;
    const flat = Math.hypot(dir[0], dir[2]);
    const e = this.nav.extent(b.kind, a.face < 0 ? -1 : a.face);
    if (flat > .1) {
      const u: Point = [dir[0] / flat, 0, dir[2] / flat];
      for (const dist of [1.4, 1.0, .6]) {
        const cand = offset(base, u, dist);
        const r = this.nav.region(cand);
        if (r && !r.shaft && this.nav.clear(base, cand, e) && this.nav.hasHeadroom(b.kind, cand, r) &&
          this.nav.anchorDistance(b.kind, b.patrolAnchor, cand) <= CHASE_LEASH) return b.probeGoal = cand;
      }
    }
    // Clip the one investigation plan at the leash, without a second route from home.
    return b.probeGoal = base;
  }

  private enterInvestigate(b: Brain, a: Actor, dest: Point, probe: boolean) {
    b.phase = 'investigate';
    b.countdown = INVESTIGATE_TIME;
    b.relocating = false;
    b.evading = false;
    b.evadeTimer = 0;
    b.aimFace = undefined;
    b.wanderWait = .35;
    b.lookPhase = 0;
    b.lastKnownPos = dest;
    if (probe && len3(a.pos, dest) > .25) {
      b.probing = true;
      this.plan(b, a.pos, dest);
      if (b.pending) { b.path.length = 0; return; }
      this.clipToLeash(b, a.pos);
      if (b.path.length) b.lastKnownPos = b.path[b.path.length - 1].p;
      else b.probing = false;
    } else {
      b.probing = false;
      b.path = [];
    }
  }

  private pickWander(b: Brain, a: Actor) {
    if (b.kind === 'spider' && a.face >= 0) return;
    const r = this.nav.region(a.pos);
    if (!r) return;
    const center = b.lastKnownPos;
    const choices = this.nav.inRoom(b.kind, r).filter(n =>
      n.r === r && !n.door && n.face < 0 &&
      horizontal(n.p, center) >= 1.0 && horizontal(n.p, center) <= 2.5 &&
      len3(n.p, a.pos) >= .8 && this.nav.safe(n));
    const pool = choices.length ? choices : this.nav.inRoom(b.kind, r).filter(n =>
      n.r === r && !n.door && n.face < 0 &&
      horizontal(n.p, center) <= 2.6 && len3(n.p, a.pos) >= .6);
    if (!pool.length) return;
    const pick = pool[Math.floor(this.random() * pool.length)];
    this.plan(b, a.pos, pick.p, false);
  }

  private patrol(b: Brain, a: Actor, dt: number) {
    if (b.pending || b.path.length || b.planDelay > 0 || b.kind === 'spider' && a.face >= 0) return;
    if (b.wait > 0) { b.wait -= dt; return; }
    // A floor spider whose anchor is a wall spot of the room it is in climbs back up to lurk there.
    const wall = b.kind === 'spider' ? this.homeFace(b, a) : undefined;
    if (wall !== undefined) {
      b.aimFace = wall;
      this.plan(b, a.pos, b.patrolAnchor);
      b.aimFace = undefined;
      b.wait = 1;
      return;
    }
    const radius = PATROL_RADIUS[b.kind];
    const choices = this.nav.around(b.kind, b.patrolAnchor, radius).filter(n =>
      !n.door && n.face < 0 && len3(n.p, a.pos) > .8);
    if (choices.length) {
      let pool = choices;
      if (b.kind === 'eel') {
        const gaps = choices.map(n => this.nav.horizontalClearance(n.p, bodies.eel.height));
        const maxGap = Math.max(...gaps);
        const wide = choices.filter((_, i) => gaps[i] >= Math.max(.85, maxGap - .25));
        const midPool = wide.length ? wide : choices.filter((_, i) => gaps[i] >= .6);
        const centered = midPool.length ? midPool : choices;
        const band = centered.filter(n => {
          const midY = this.nav.eelCruiseY(n.p, 0, n.r);
          return Math.abs(n.p[1] - midY) <= .65 && horizontal(n.p, a.pos) > 1.2;
        });
        pool = band.length ? band : centered;
      } else if (b.kind === 'drowned') {
        const depths = choices.filter(n => Math.abs(n.p[1] - a.pos[1]) >= .45);
        pool = depths.length ? depths : choices;
      }
      const n = pool[Math.floor(this.random() * pool.length)];
      this.plan(b, a.pos, n.p, true);
    }
    b.wait = 1 + 1.2 * this.random();
  }

  private newHome(b: Brain, a: Actor) {
    if (!b.relocating) {
      const n = this.nav.refuge(b.kind, a.pos, b.kind === 'spider') ?? this.nav.refuge(b.kind, a.pos, false);
      if (!n) return;
      b.aimFace = n.face;
      this.plan(b, a.pos, n.p);
      b.relocating = true;
    }
    if (b.pending) return;
    if (!b.path.length) {
      const r = this.nav.region(a.pos);
      if (!r) return;
      if (this.gallery.doors.some(d => len3(offset(d.pos, [0, 1, 0]), a.pos) < 1.25)) {
        b.relocating = false;
        return;
      }
      b.patrolAnchor = a.pos;
      b.home = r.id;
      b.phase = 'patrol';
      b.wait = 0;
      b.aimFace = undefined;
      b.travelled = 0;
      b.relocating = false;
      b.probing = false;
      b.evading = false;
      b.doorBlocked = null;
    }
  }

  /** Attack line: centre or head height clear of walls (crates lower than the head don't block a swing). */
  strikeLine(kind: Kind, from: Point, player: Point) {
    return this.nav.sight(from, player) || this.nav.sight(offset(from, [0, bodies[kind].height * .4, 0]), player);
  }

  /**
   * Unreachable rule, step 1: pick somewhere reachable that improves the angle (closer + line of sight),
   * else break line of sight, else any reachable spot a few metres away (never stand still).
   */
  private reposition(b: Brain, a: Actor, player: Point) {
    const room = this.nav.region(a.pos);
    const start = this.nav.startNode(b.kind, a.pos, -1);
    const pool = this.nav.reachableAround(b.kind, start, 6).filter(n => n.face < 0 && !n.door && len3(n.p, a.pos) >= 1.0 &&
      this.nav.anchorNodeDistance(b.kind, b.patrolAnchor, n) <= CHASE_LEASH);
    const here = horizontal(a.pos, player);
    let best: Node | undefined, score = Infinity;
    for (const n of pool) {
      const d = horizontal(n.p, player);
      const s = (this.nav.sight(n.p, player) ? 0 : 4) + d * .6 + (d < here - .3 ? 0 : 2) + this.random() * .8;
      if (s < score) { score = s; best = n; }
    }
    const cover = !best || score >= 6 ? this.nav.findCover(b.kind, a.pos, player, room) : undefined;
    const goal = cover ?? best ?? pool[Math.floor(this.random() * pool.length)];
    b.flanking = !!goal;
    // Throttle the search: even when nothing usable was found, wait one repath interval before trying again.
    b.repath = b.refresh;
    if (goal) this.plan(b, a.pos, goal.p);
  }

  /** Unreachable rule, step 2: give up and set a new patrol point right here. */
  private abandon(b: Brain, a: Actor) {
    const r = this.nav.region(a.pos);
    const spot = r && this.nav.isValid(b.kind, a.pos, a.face) ? a.pos
      : this.nav.nearest(b.kind, a.pos, n => this.nav.safe(n) && n.face < 0 && this.nav.isReachableNode(b.kind, n))?.p ?? a.pos;
    const rr = this.nav.region(spot);
    b.patrolAnchor = spot;
    if (rr) b.home = rr.id;
    b.phase = 'patrol';
    b.path = [];
    b.wait = 0;
    b.travelled = 0;
    b.unreach = 0;
    b.stallAnchor = spot;
    b.stallClock = 0;
    b.flanking = false;
    b.evading = false;
    b.probing = false;
    b.relocating = false;
    b.aimFace = undefined;
    b.grace = REAGGRO_GRACE;
    b.graceProbe = GRACE_PROBE;
    b.graceOpen = false;
  }

  /** Swimmers with an unobstructed straight body sweep to the player swim straight at them instead of following the graph. */
  private directSwim(b: Brain, a: Actor, to: Point) {
    if (bodies[b.kind].mode !== 'swim3d' || a.face !== -1 || len3(a.pos, to) > DIRECT_SWIM) return false;
    const r = this.nav.region(to);
    if (!r) return false;
    const goal: Point = [to[0], Math.min(to[1], this.nav.maxSwimY(b.kind, to, r)), to[2]];
    if (!this.nav.canMove(b.kind, a.pos, goal, -1)) return false;
    b.path = [{ p: goal, r, id: -1, face: -1 }];
    b.target = to;
    return true;
  }

  /**
   * Same-region wall-or-floor choice (3B2-P7): compare the route to the cheapest floor spot that can bite the player with
   * the route to the cheapest wall spot of this region that can bite from the wall. A wall win returns that spot; a floor
   * win (or nothing in reach) keeps the normal chase. The search never leaves the spider's current region.
   */
  private spiderApproach(b: Brain, a: Actor, player: Point): { node?: Node; stay: boolean } | undefined {
    if (b.kind !== 'spider') return undefined;
    const r = this.nav.region(a.pos);
    if (!r || this.nav.region(player) !== r) return undefined;
    const { wallReach, spiderApproachReach: bite, leapRange, spiderGroundLeapMaxRise, spiderAirHalf } = ARENA_TUNING;
    if (a.face >= 0 && len3(a.pos, player) <= wallReach - .05 && this.strikeLine('spider', a.pos, player)) return { stay: true };
    const { nodes, cost } = this.nav.regionCosts('spider', a.pos);
    let best: Node | undefined, score = Infinity;
    for (const n of nodes) {
      if (!(cost[n.id] < score) || n.door) continue;
      const d = len3(n.p, player);
      if ((n.face >= 0 ? d <= wallReach : d <= bite) && this.strikeLine('spider', n.p, player)) { best = n; score = cost[n.id]; }
    }
    if (best) return best.face >= 0 ? { node: best, stay: false } : undefined;
    // Target suspended above the 2.2 m ground-leap cap: climb the nearest covering wall to roughly the player's height.
    const floorSpiderY = r.min[1] + MONSTER_STATS.spider.center + .13;
    if (player[1] - floorSpiderY <= spiderGroundLeapMaxRise) return undefined;
    const wallLift = ARENA_TUNING.leapWallOffset;
    const launchClear = (pos: Point, face: number) =>
      this.nav.clear(offset(pos, this.normal(face), wallLift), player, spiderAirHalf);
    let perch: Node | undefined, perchScore = Infinity;
    for (const n of nodes) {
      if (n.face < 0 || n.door || !(cost[n.id] < Infinity)) continue;
      const d = len3(n.p, player);
      if (d > leapRange || !launchClear(n.p, n.face)) continue;
      const s = cost[n.id] + Math.abs(n.p[1] - player[1]) * 4 + d * .35;
      if (s < perchScore) { perchScore = s; perch = n; }
    }
    if (!perch) return undefined;
    if (a.face >= 0 && len3(a.pos, player) <= leapRange && launchClear(a.pos, a.face)
      && Math.abs(a.pos[1] - player[1]) <= Math.abs(perch.p[1] - player[1]) + .45) {
      return { stay: true };
    }
    return { node: perch, stay: false };
  }

  /** Wall face of the spider's anchor when that anchor is a wall spot in the region the spider stands in. */
  private homeFace(b: Brain, a: Actor) {
    const r = this.nav.region(a.pos);
    if (!r || this.nav.region(b.patrolAnchor) !== r || len3(a.pos, b.patrolAnchor) <= .3) return undefined;
    const n = this.nav.nearest('spider', b.patrolAnchor, n => n.r === r);
    return n && n.face >= 0 && len3(n.p, b.patrolAnchor) < .3 ? n.face : undefined;
  }

  /** The player entered a safe zone (shaft or open sea): stop where it stands and face the zone; a pure WATCH_TIME timer runs from here. */
  private enterWatch(b: Brain, player: Point) {
    b.phase = 'watch';
    b.countdown = WATCH_TIME;
    b.lookPhase = 0;
    b.path = [];
    b.aimFace = undefined;
    b.evading = b.flanking = b.probing = b.relocating = false;
    b.evadeTimer = b.unreach = b.stallClock = b.lock = b.memory = b.grace = 0;
    b.doorBlocked = null;
    b.lastKnownPos = player;
  }

  /** Watch over: walk straight back to the original patrol anchor (spiders climb back onto a wall anchor). */
  private goHome(b: Brain, a: Actor) {
    b.phase = 'patrol';
    b.wait = 0;
    b.travelled = 0;
    b.aimFace = b.kind === 'spider' ? this.homeFace(b, a) : undefined;
    this.plan(b, a.pos, b.patrolAnchor);
    b.aimFace = undefined;
  }

  /** Last committed safe-zone state (hysteresis input) and whether it was a stair shaft. */
  playerSafe = false;
  private playerInShaft = false;
  /**
   * Call once per frame before the monsters tick: commits the player's safe-zone state (shaft hysteresis 0.28 m in / 0.16 m out,
   * open sea outside the hull). The frame the player steps out of a stair shaft, every non-chasing monster on the same deck
   * within SAFE_ZONE.startle metres horizontally investigates the exit point. Returns the ids that were startled.
   */
  updateSafeZone(units: readonly { id: string; pos: Point }[], player: Point) {
    const safe = this.nav.isInSafeZone(player, this.playerSafe), left = this.playerInShaft && !safe;
    this.playerSafe = safe;
    this.playerInShaft = safe && !this.nav.outsideShip(player);
    const out = new Set<string>();
    if (!left) return out;
    for (const u of units) {
      const b = this.brains.get(u.id);
      if (!b || b.phase === 'chase' || !this.nav.sameDeck(u.pos, player) || horizontal(u.pos, player) > SAFE_ZONE.startle) continue;
      this.enterInvestigate(b, { pos: u.pos, yaw: 0, face: b.face }, player, true);
      out.add(u.id);
    }
    return out;
  }

  private shareClock = 0;
  /**
   * Same-room light target sharing: every ROOM_SHARE seconds, any chaser that can see the player hands the player's
   * position to the other monsters standing in its own region. Returns the ids to alert with the player position.
   */
  shareTargets(dt: number, units: readonly { id: string; pos: Point }[], player: Point) {
    const out = new Set<string>();
    if (!this.broadcastAggro || !ARENA_TUNING.broadcastAggro) return out;
    if ((this.shareClock -= dt) > 0) return out;
    this.shareClock = ROOM_SHARE;
    for (const s of units) {
      const sb = this.brains.get(s.id);
      if (!sb || sb.phase !== 'chase' || sb.evading || !this.nav.sight(s.pos, player)) continue;
      const room = this.nav.region(s.pos);
      if (!room) continue;
      for (const u of units) {
        const ub = this.brains.get(u.id);
        if (u === s || !ub || this.nav.region(u.pos) !== room) continue;
        if (ub.phase === 'chase') { if (!ub.evading) { ub.unseen = 0; ub.memory = SIGHT_MEMORY; } continue; }
        out.add(u.id);
      }
    }
    return out;
  }

  private stepToward(b: Brain, a: Actor, step: Node, stride: number, dt: number, others: readonly Point[]) {
    const delta = offset(step.p, a.pos, -1), distance = len3(step.p, a.pos);
    if (distance <= .001) return;
    let next = offset(a.pos, delta, stride / distance);
    // Gentle doorway centering pull keeps wide walkers (crab/spider) aligned down the doorway centerline.
    if (step.door) {
      const lat = step.door.normal[0] ? 2 : 0;
      const pull = (step.door.pos[lat] - next[lat]) * Math.min(1, dt * 6);
      const centered: [number, number, number] = [next[0], next[1], next[2]];
      centered[lat] += pull;
      next = centered;
    } else if (step.face < 0) {
      const sideSign = b.bias % 2 === 0 ? 1 : -1;
      for (const other of others) {
        const gap = len3(a.pos, other);
        if (gap > .001 && gap < .95) {
          const away = offset(a.pos, other, -1), k = (.95 - gap) * 1.15 * dt / gap;
          next = offset(next, away, k);
          // Tangential bias lets a blocked rear monster steer around an ally instead of deadlocking head-on.
          const flat = Math.hypot(away[0], away[2]);
          if (flat > 1e-4) next = [next[0] - away[2] / flat * sideSign * k * .65, next[1], next[2] + away[0] / flat * sideSign * k * .65];
        }
      }
    }
    const rNext = this.nav.region(next);
    if (bodies[b.kind].mode === 'swim3d' && rNext) {
      const minY = rNext.min[1] + bodies[b.kind].height / 2 + .14;
      const maxY = Math.max(minY, this.nav.maxSwimY(b.kind, next, rNext));
      let goalY = next[1];
      if (b.kind === 'eel' && b.phase === 'patrol' && !step.door) {
        const bobY = this.nav.eelCruiseY(next, b.swimClock, rNext);
        const maxDy = Math.max(stride * .55, 1.1 * dt);
        goalY = a.pos[1] + Math.max(-maxDy, Math.min(maxDy, bobY - a.pos[1]));
      }
      next = [next[0], Math.max(minY, Math.min(maxY, goalY)), next[2]];
    }
    const transition = step.face !== a.face || !!step.hinge;
    const moveFace = step.face === a.face ? step.face
      : a.face < 0 && step.face >= 0 ? step.face
      : a.face >= 0 && step.face < 0 ? a.face
      : distance > .55 ? a.face : step.face;
    const before = a.pos;
    if (this.nav.canMove(b.kind, a.pos, next, moveFace, transition)) {
      a.pos = next;
    } else {
      // Axis-separated slide along dominant axes first.
      const axes = Math.abs(delta[0]) >= Math.abs(delta[2]) ? [0, 2, 1] : [2, 0, 1];
      for (const axis of axes) {
        const q: [number, number, number] = [a.pos[0], a.pos[1], a.pos[2]];
        q[axis] = next[axis];
        if (this.nav.canMove(b.kind, a.pos, q, moveFace, transition)) a.pos = q;
      }
      // If still mostly blocked, probe local steering angles around the obstacle.
      if (len3(before, a.pos) < stride * .3 && moveFace < 0) {
        const flat = Math.hypot(delta[0], delta[2]);
        if (flat > 1e-4) {
          const sign = b.bias % 2 === 0 ? 1 : -1;
          const angles = [.48, -.48, .96, -.96, 1.42, -1.42];
          let bestPos: Point | null = null, bestScore = Infinity;
          for (const rad of angles) {
            const ang = rad * sign, c = Math.cos(ang), s = Math.sin(ang);
            const dx = (delta[0] * c - delta[2] * s) / flat * stride;
            const dz = (delta[0] * s + delta[2] * c) / flat * stride;
            const dy = bodies[b.kind].mode === 'swim3d' ? Math.min(next[1] - before[1], -.08 * stride) : next[1] - before[1];
            const cand: Point = [before[0] + dx, before[1] + dy, before[2] + dz];
            if (this.nav.canMove(b.kind, before, cand, moveFace, transition)) {
              const score = len3(cand, step.p);
              if (score < bestScore) { bestScore = score; bestPos = cand; }
            }
          }
          if (bestPos) a.pos = bestPos;
        }
      }
    }
    if (!transition) {
      a.face = moveFace;
    } else if (a.face >= 0 && step.face >= 0 && moveFace !== a.face && this.nav.onSurface(b.kind, a.pos, moveFace)) {
      a.face = moveFace;
    }
    // Ignore sub-centimetre nudges (separation push, self-heal) so a stopping body never spins in place.
    if (horizontal(before, a.pos) > Math.min(.004, stride * .5)) a.yaw = Math.atan2(a.pos[0] - before[0], a.pos[2] - before[2]);
  }

  /**
   * Anti-stacking: ground monsters, wall monsters (several spiders) and swimmers keep BODY_GAP of their own width from every
   * other monster, and every non-eel monster keeps a body-sized gap from the player. Pushes go through canMove, so walls win.
   */
  private keepApart(b: Brain, a: Actor, player: Point, others: readonly Point[], dt: number) {
    const body = bodies[b.kind];
    const away: [number, number, number] = [0, 0, 0];
    const side: [number, number, number] = [0, 0, 0];
    const sideSign = b.bias % 2 === 0 ? 1 : -1;
    const shove = (from: Point, min: number, share: number, tangent: boolean) => {
      if (Math.abs(a.pos[0] - from[0]) >= min || Math.abs(a.pos[2] - from[2]) >= min) return;
      const gap = len3(a.pos, from);
      if (gap >= min) return;
      // Exactly overlapping bodies split along a per-monster bearing so the pair never stays glued.
      const unit: Point = gap > .001 ? [(a.pos[0] - from[0]) / gap, (a.pos[1] - from[1]) / gap, (a.pos[2] - from[2]) / gap]
        : [Math.cos(b.bias * 2.4), 0, Math.sin(b.bias * 2.4)];
      const push = (min - gap) * share;
      for (let i = 0; i < 3; i++) away[i] += unit[i] * push;
      if (tangent) {
        const flat = Math.hypot(unit[0], unit[2]);
        if (flat > 1e-4) {
          side[0] += -unit[2] / flat * sideSign * push * .75;
          side[2] += unit[0] / flat * sideSign * push * .75;
        }
      }
    };
    const gap = Math.max(.7, body.width * BODY_GAP);
    for (let i = 0; i < others.length; i++) {
      const o = others[i];
      if (Math.abs(a.pos[0]-o[0]) < gap && Math.abs(a.pos[2]-o[2]) < gap) shove(o, gap, .5, true);
    }
    if (b.kind !== 'eel') shove(player, Math.min(PLAYER_RADIUS + body.width * .4, MONSTER_STATS[b.kind].reach * .8), 1, false);
    const project = (v: [number, number, number]) => {
      if (a.face >= 0) {
        const n = this.normal(a.face), d = v[0] * n[0] + v[1] * n[1] + v[2] * n[2];
        for (let i = 0; i < 3; i++) v[i] -= n[i] * d;
      } else if (body.mode !== 'swim3d') v[1] = 0;
    };
    if (!away[0] && !away[1] && !away[2] && !side[0] && !side[2]) return;
    project(away); project(side);
    const combined: Point = [away[0] + side[0], away[1] + side[1], away[2] + side[2]];
    const tryMove = (v: Point) => {
      const mag = Math.hypot(v[0], v[1], v[2]);
      if (mag < 1e-4) return false;
      const cand = offset(a.pos, v, Math.min(mag, 3 * dt) / mag);
      if (!this.nav.canMove(b.kind, a.pos, cand, a.face)) return false;
      a.pos = cand;
      return true;
    };
    if (!tryMove(combined) && !tryMove(away)) {
      const alt: Point = [away[0] - side[0], away[1] - side[1], away[2] - side[2]];
      if (!tryMove(alt)) tryMove(side);
    }
  }

  tick(b: Brain, a: Actor, player: Point, dt: number, alert: boolean, speed: number, canAttack: boolean,
    others: readonly Point[], hit = false, alertPos: Point | null = null, canHurt = true) {
    // Standalone arena ticks have no residency director.
    if (!this.directorFrames && this.ticked.has(b)) this.beginFrame();
    this.ticked.add(b);
    b.planDelay -= dt;
    b.repath -= dt;
    b.leashDelay -= dt;
    b.probeDelay -= dt;
    b.swimClock += dt;
    // Self-heal if nudged slightly off nav clearance (e.g., doorway scrape or knockback); preserve active wall-hinge transitions.
    const nextStep = b.path[0];
    const midTransition = !!nextStep && (nextStep.face !== a.face || !!nextStep.hinge);
    const checkFace = midTransition && nextStep.face >= 0 ? nextStep.face : a.face;
    if (midTransition ? !this.nav.isValid(b.kind, a.pos, checkFace, true) :
        this.validated.get(b) !== a.pos || a.face !== b.face) {
      const safe = this.nav.projectSafe(b.kind, a.pos, a.face);
      if (safe.projected) { a.pos = safe.pos; a.face = safe.face; b.face = safe.face; }
      this.validated.set(b, a.pos);
    }
    const tickStartPos = a.pos, tickStartDist = len3(a.pos, player);

    // A player inside a stair shaft or out in the open sea is in a safe zone: nothing there starts or keeps a chase (3B2-P7).
    const safeZone = this.nav.isInSafeZone(player, this.playerSafe);
    if (safeZone) {
      hit = false;
      alert = false;
      if (b.phase === 'chase') this.enterWatch(b, player);
    }
    if (b.pending && (b.pending.phase !== b.phase || b.pending.anchor !== b.patrolAnchor || b.pending.path !== b.path)) {
      b.pending = undefined;
      this.waiting.delete(b);
      this.reserved.delete(b);
    }
    if (b.pending && b.planDelay <= 0 && (this.reserved.has(b) || this.remaining > this.reserved.size)) {
      const request = b.pending;
      const face = b.aimFace;
      b.aimFace = request.face;
      b.reached = this.plan(b, a.pos, request.goal, request.patrol);
      b.aimFace = face;
      b.repath = b.refresh;
      if (b.phase === 'chase' || b.probing) this.clipToLeash(b, a.pos);
      if (b.probing && b.path.length) b.lastKnownPos = b.path[b.path.length - 1].p;
    }
    this.keepApart(b, a, player, others, dt);
    const visible = this.nav.sight(a.pos, player);
    // Point-blank with a clear line (and a body that could actually hurt the player from here) counts as being seen.
    const pointBlank = !safeZone && visible && canHurt && len3(a.pos, player) <= CLOSE_LOCK;
    const seen = !safeZone && (pointBlank || perceives(this.nav, b.kind, a, player, visible));
    // Spider aggro hysteresis: once chasing, keep pursuit while visible up to the 18 m chase leash (no instant drop at 8–12 m).
    const live = len3(player, a.pos) <= (b.kind === 'spider' ? CHASE_LEASH : LIVE_RANGE);
    b.lock = Math.max(0, b.lock - dt);
    if (hit || pointBlank) {
      // Strong lock: a hit or a face-to-face sighting always cancels investigate and the give-up grace.
      if (hit && (b.phase === 'chase' ? b.travelled : this.nav.anchorDistance(b.kind, b.patrolAnchor, a.pos)) >= CHASE_LEASH - 2) {
        const r = this.nav.region(a.pos);
        if (r) { b.patrolAnchor = a.pos; b.home = r.id; b.travelled = 0; }
      }
      b.grace = 0;
      b.graceOpen = false;
      b.unseen = 0;
      b.lock = SIGHT_MEMORY;
    }
    // Chasers keep tracking the live position through a short occlusion (door frame, railing, step).
    b.memory = visible || hit ? SIGHT_MEMORY : Math.max(0, b.memory - dt);
    let tracking = b.phase === 'chase' && (visible || hit || b.memory > 0);
    if ((visible || tracking) && (b.phase === 'chase' || seen || hit)) {
      if (b.lastPlayerPos) {
        const dx = player[0] - b.lastPlayerPos[0], dz = player[2] - b.lastPlayerPos[2];
        const fl = Math.hypot(dx, dz);
        if (fl > .02) {
          const ux = dx / fl, uz = dz / fl;
          b.lastPlayerDir = [b.lastPlayerDir[0] * .4 + ux * .6, 0, b.lastPlayerDir[2] * .4 + uz * .6];
        }
      }
      b.lastPlayerPos = player;
    }

    const strike = canAttack && this.strikeLine(b.kind, a.pos, player);
    // Back inside bite / pounce range (or hit above): the give-up cool-down ends at once, never waiting on path reachability.
    if (b.grace > 0 && !safeZone && canHurt && strike) { b.grace = 0; b.graceOpen = false; }
    b.grace = Math.max(0, b.grace - dt);
    b.graceProbe -= dt;
    // During grace, sight alone re-aggroes only if the player became reachable; that path query is throttled.
    if (b.grace > 0 && b.phase !== 'chase' && (seen || alert) && !hit && b.graceProbe <= 0) {
      b.graceProbe = GRACE_PROBE;
      b.graceOpen = canHurt && this.nav.reachable(b.kind, a.pos, player);
    }
    const graceBlocks = b.grace > 0 && !hit && !b.graceOpen;
    // Wake up / resume chase on sight, hit, or combat sound/ally call.
    if (b.phase !== 'chase' && (hit || alert || seen) && !graceBlocks) {
      const targetPos = (seen || hit || visible) ? player : (alertPos ?? player);
      const anchorDistNow = this.nav.anchorDistance(b.kind, b.patrolAnchor, a.pos);
      const withinBudget = hit || pointBlank || b.phase === 'patrol' ||
        ((live || !!alertPos) && anchorDistNow < CHASE_LEASH - .15 &&
          (this.nav.anchorDistance(b.kind, b.patrolAnchor, targetPos) <= CHASE_LEASH + 1.5 ||
            this.nav.reachable(b.kind, a.pos, targetPos)));
      if (withinBudget) {
        b.travelled = anchorDistNow;
        b.phase = 'chase';
        b.relocating = false;
        b.probing = false;
        b.evading = false;
        b.evadeTimer = 0;
        b.unseen = 0;
        b.repath = Math.max(0, b.planDelay);
        b.leashDelay = 0;
        b.playerOutside = false;
        this.waiting.delete(b);
        this.reserved.delete(b);
        b.pending = undefined;
        b.lastKnownPos = targetPos;
        b.path = [];
        b.aimFace = undefined;
        b.unreach = 0;
        b.stallAnchor = a.pos;
        b.stallClock = 0;
        b.flanking = false;
        b.reached = true;
      }
    }

    tracking = b.phase === 'chase' && (visible || hit || b.memory > 0);
    let attackReady = false, unreachTicked = false;
    if (b.phase === 'chase') {
      const aRegion = this.nav.region(a.pos), pRegion = this.nav.region(player);
      const blocker = this.nav.blockingDoor(b.kind, aRegion, pRegion);
      b.doorBlocked = blocker ?? null;

      if (blocker && aRegion) {
        const doorDist = horizontal(player, blocker.pos);
        const closed = doorClosed(blocker);
        if (!closed && doorDist <= DOOR_TAUNT_RANGE) {
          // Player taunting right outside the doorway: rush the threshold and punish with slam/attack!
          b.evading = false;
          b.evadeTimer = 0;
          b.unseen = 0;
          if (b.repath <= 0 && !b.pending) {
            b.repath = b.refresh;
            const stand = this.nav.nearest(b.kind, offset(blocker.pos, [0, bodies[b.kind].height / 2, 0]), n => n.r === aRegion && !n.door);
            if (stand && len3(a.pos, stand.p) > .35) this.plan(b, a.pos, stand.p);
          }
          if (canAttack && (visible || len3(a.pos, blocker.pos) <= 2.15)) attackReady = true;
        } else if (hit || visible || b.evading) {
          // Player sniping from afar outside an impassable door: immediately sidestep to LOS-broken cover inside the room!
          b.unseen = 0;
          if ((!b.evading || ((hit || visible) && !b.path.length)) && b.repath <= 0 && !b.pending) {
            b.repath = b.refresh;
            const cover = this.nav.findCover(b.kind, a.pos, player, aRegion);
            b.evading = true;
            b.evadeTimer = 3.2;
            if (cover && len3(a.pos, cover.p) > .25) this.plan(b, a.pos, cover.p);
            else b.path = [];
          } else if (!b.path.length) {
            b.evadeTimer -= dt;
            if (b.evadeTimer <= 0) {
              this.enterInvestigate(b, a, a.pos, false);
            }
          }
        } else {
          // Player unseen behind impassable door: briefly investigate inside the room.
          b.unseen += dt;
          if (b.unseen >= 2.0) this.enterInvestigate(b, a, a.pos, false);
        }
      } else {
        b.evading = false;
        b.unseen = visible ? 0 : b.unseen + dt;
        if (b.repath <= 0 && !b.pending && b.leashDelay <= 0) {
          b.travelled = this.nav.anchorDistance(b.kind, b.patrolAnchor, a.pos);
          if (b.travelled < CHASE_LEASH - .05) b.leashDelay = .2;
        }
        if (b.travelled >= CHASE_LEASH - .05 && b.leashDelay <= 0) {
          b.playerOutside = this.nav.anchorDistance(b.kind, b.patrolAnchor, player) > CHASE_LEASH;
          b.leashDelay = .2;
        }
        const playerOutOfLeash = b.travelled >= CHASE_LEASH - .05 && b.playerOutside;
        if (!live || b.lock <= 0 && (b.unseen >= 3 || playerOutOfLeash)) {
          const probeDest = this.probeForward(b, a, b.lastPlayerPos ?? b.lastKnownPos);
          this.enterInvestigate(b, a, probeDest, true);
        } else if (b.repath <= 0 && !b.pending && (!b.flanking || !b.path.length) &&
          (!b.path.length || (tracking && len3(player, b.target) > .35) || (alert && alertPos && len3(alertPos, b.target) > .6))) {
          b.repath = b.refresh;
          const observed = tracking || alert;
          const perch = tracking ? this.spiderApproach(b, a, player) : undefined;
          const chaseGoal = perch?.node ? perch.node.p : tracking ? player : (alertPos ?? b.lastKnownPos);
          b.aimFace = perch?.node?.face;
          let reached: boolean;
          if (perch?.stay) { b.path = []; b.target = a.pos; reached = true; }
          else reached = !perch && tracking && this.directSwim(b, a, chaseGoal) || this.plan(b, a.pos, chaseGoal);
          b.flanking = false;
          b.reached = reached;
          if (!b.pending) this.clipToLeash(b, a.pos);
          if (observed) b.lastKnownPos = perch ? player : b.path.length ? b.path[b.path.length - 1].p : (tracking ? player : chaseGoal);
          if (!b.pending && !reached && !b.path.length && !tracking) {
            const probeDest = this.probeForward(b, a, b.lastKnownPos);
            this.enterInvestigate(b, a, probeDest, true);
          }
        }
      }
      // "能打到就打": distance (canAttack) + facing (checked by caller) + no wall in the way. Independent of pathing.
      // The swing itself only needs horizontal reach (caller); whether it can hurt is checked separately (canHurt),
      // so a melee body under a hovering diver swings at air instead of standing still.
      if (b.phase === 'chase' && strike) attackReady = true;
      const whiff = attackReady && !canHurt;
      // Unreachable rule: perceived but cannot hurt and cannot path there -> reposition by 2 s, give up at 5 s.
      // Standing idle (route finished, nothing to swing at) counts as unreachable too: `reached` alone must not freeze the timers.
      const idle = !b.path.length && !attackReady;
      if (b.phase === 'chase' && (!attackReady || whiff) && (visible || hit) && (!b.reached || whiff || idle) && !b.evading) {
        b.unreach += dt;
        unreachTicked = true;
        if (b.unreach >= UNREACH_GIVEUP) this.abandon(b, a);
        else if (b.unreach >= UNREACH_ACT && !b.path.length && b.repath <= 0) this.reposition(b, a, player);
        // While repositioning, walk the new route instead of swinging on the spot.
        if (whiff && b.flanking && b.path.length) attackReady = false;
      } else if (b.phase === 'chase' && attackReady && canHurt) {
        b.unreach = 0;
        b.stallAnchor = a.pos;
        b.stallClock = 0;
        b.flanking = false;
      }
      if (b.phase !== 'chase') attackReady = false;
    }

    if (b.phase === 'investigate') {
      if (b.probing) {
        if (!b.pending && (!b.path.length || len3(a.pos, b.lastKnownPos) <= .35)) {
          b.probing = false;
          b.path = [];
          b.wanderWait = .25;
          b.lookPhase = 0;
        }
      } else {
        b.countdown = Math.max(0, b.countdown - dt);
        if (b.countdown > 0) {
          b.lookPhase += dt;
          if (!b.path.length && !b.pending) {
            // Gently scan left and right while pausing between investigative steps.
            a.yaw = wrapAngle(a.yaw + Math.cos(b.lookPhase * 2.1) * 1.15 * dt);
            b.wanderWait -= dt;
            if (b.wanderWait <= 0) {
              this.pickWander(b, a);
              b.wanderWait = .65 + .65 * this.random();
            }
          }
        } else {
          if (!b.relocating) b.path = [];
          this.newHome(b, a);
        }
      }
    }

    if (b.phase === 'watch') {
      // Pure timer: stand still facing the safe zone for WATCH_TIME, then go home. Never reads `reached` or the path.
      const look = b.lastKnownPos;
      if (horizontal(look, a.pos) > .05) a.yaw = Math.atan2(look[0] - a.pos[0], look[2] - a.pos[2]);
      b.countdown -= dt;
      if (b.countdown <= 0) this.goHome(b, a);
    }
    if (b.phase === 'patrol') this.patrol(b, a, dt);
    if (attackReady) {
      if (b.kind === 'eel') a.pos = this.nav.resolveEelMouth(a.pos, a.yaw, 6.5 * dt);
      return true;
    }

    // Eel smooth corner lookahead: start curving toward the next waypoint before poking its 0.92 m mouth into a turn wall.
    if (b.kind === 'eel' && b.path.length > 1 && !b.path[0].door &&
      len3(a.pos, b.path[0].p) < 1.15 && this.nav.canMove('eel', a.pos, b.path[1].p, -1)) {
      b.path.shift();
    }

    const step = b.path[0];
    if (!step || speed === 0) {
      if (b.kind === 'eel' && b.phase === 'patrol' && speed > 0) {
        const bobY = this.nav.eelCruiseY(a.pos, b.swimClock);
        const dy = Math.max(-1.0 * dt, Math.min(1.0 * dt, bobY - a.pos[1]));
        const cand: Point = [a.pos[0], a.pos[1] + dy, a.pos[2]];
        if (Math.abs(dy) > 1e-4 && this.nav.canMove('eel', a.pos, cand, -1)) a.pos = cand;
      }
      if (b.kind === 'eel') a.pos = this.nav.resolveEelMouth(a.pos, a.yaw, 6.5 * dt);
      return false;
    }

    // Proactively push open any unlocked hinged door along the immediate path; never stall or auto-close.
    for (let i = 0; i < Math.min(2, b.path.length); i++) {
      const door = b.path[i].door;
      if (door?.hinged && !door.locked && !door.opened && len3(offset(door.pos, [0, door.height / 2, 0]), a.pos) <= 1.85) {
        door.opened = true;
      }
    }

    const paceMult = b.phase === 'patrol' ? .75 : (b.phase === 'investigate' && !b.probing && !b.relocating) ? .5 : 1;
    const distance = len3(step.p, a.pos);
    const stride = Math.min(distance, speed * paceMult * dt);
    const before = a.pos;
    this.stepToward(b, a, step, stride, dt, others);

    const reach = (step.face !== a.face || step.hinge) ? FACE_REACH : step.door ? DOOR_REACH : nodeReach(b.kind);
    const consumed = (b.kind === 'eel' && b.phase === 'patrol' && !step.door ? horizontal(a.pos, step.p) : len3(a.pos, step.p)) < reach;
    if (consumed) {
      if (step.hinge && this.nav.canMove(b.kind, a.pos, step.p, a.face >= 0 ? a.face : step.face, true)) a.pos = step.p;
      a.face = step.face;
      b.path.shift();
    }
    b.face = a.face;
    if (!midTransition && a.face < 0) this.validated.set(b, a.pos);
    if (b.kind === 'eel') a.pos = this.nav.resolveEelMouth(a.pos, a.yaw, 6.5 * dt);
    // Verify genuine chase movement / closing progress after keepApart + stepToward so teammate stalls still accumulate `unreach`.
    if (b.phase === 'chase' && !unreachTicked && !b.evading && (visible || hit)) {
      const netMoved = len3(tickStartPos, a.pos);
      const closed = tickStartDist - len3(a.pos, player);
      const expected = speed * paceMult * dt;
      if (consumed || (netMoved >= expected * .25 && closed >= expected * .15)) {
        b.stallAnchor = a.pos;
        b.stallClock = 0;
      } else {
        b.stallClock += dt;
      }
      const stalled = expected > 1e-4 && (netMoved < expected * .25 || b.stallClock >= .5);
      if (stalled) {
        b.unreach += dt;
        if (b.unreach >= UNREACH_GIVEUP) this.abandon(b, a);
        else if (b.unreach >= UNREACH_ACT && !b.flanking && b.repath <= 0) this.reposition(b, a, player);
      } else if (b.reached && b.path.length > 0 && !b.flanking && closed > expected * .15 && netMoved >= expected * .25) {
        b.unreach = Math.max(0, b.unreach - dt * .5);
      }
    }
    if (b.phase === 'chase' && this.nav.region(a.pos) === this.nav.region(b.patrolAnchor) &&
      this.nav.clear(b.patrolAnchor, a.pos, this.nav.extent(b.kind))) {
      b.travelled = len3(b.patrolAnchor, a.pos);
    }

    b.stuck += dt;
    if (b.stuck >= .45) {
      if (!b.pending && b.planDelay <= 0 && len3(a.pos, b.sample) < .10 && b.path.length) {
        b.stuckCount++;
        b.bias++;
        if (b.stuckCount >= 2 && b.path.length > 1) b.path.shift();
        this.plan(b, a.pos, b.target, b.phase === 'patrol');
        if (b.phase === 'chase' && !b.pending) this.clipToLeash(b, a.pos);
      } else {
        b.stuckCount = 0;
      }
      b.sample = a.pos;
      b.stuck = 0;
    }
    return false;
  }

  normal(face: number): Point {
    return face === -3 ? [-1, 0, 0] : face >= 0 ? surfaceNormal(this.gallery.surfaces[face]) : [0, 1, 0];
  }
}
