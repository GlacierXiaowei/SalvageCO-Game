import { heightGauge } from './container-gallery.ts';
import { monsterMeshKey } from './game-models.ts';
import { MONSTER_MODELS, MUTATION_SITES, type MonsterModelId } from './monster-models.ts';
import { RoomParts } from './room-models.ts';
import { voxelizeModel } from '../logic/voxelize.ts';
import type { VoxelModel, V3 } from './voxel-shapes.ts';
import { quatMul, turnY, type Quat } from '../logic/placement.ts';

const deck = -25;
const add = (a: V3, b: V3): V3 => [a[0]+b[0], a[1]+b[1], a[2]+b[2]];
const subtract = (a: V3, b: V3): V3 => [a[0]-b[0], a[1]-b[1], a[2]-b[2]];
const identity: Quat = [0,0,0,1];

// Pose angles in degrees: pitch, yaw, roll. Positive Y is up and the exhibits face +Z.
function rotation(pitch: number, yaw = 0, roll = 0): Quat {
  const h = Math.PI/360;
  return quatMul(turnY(yaw*2*h), quatMul([Math.sin(pitch*h),0,0,Math.cos(pitch*h)],
    [0,0,Math.sin(roll*h),Math.cos(roll*h)]));
}

function rotate(q: Quat, v: V3): V3 {
  const [x,y,z,w] = q;
  const [a,b,c] = quatMul(quatMul(q,[...v,0]),[-x,-y,-z,w]);
  return [a,b,c];
}

type Piece = {
  key: string; pos: V3; turns: number; outside: false; parts: () => RoomParts;
  meshQuat?: Quat; deckSize?: V3; mistOrigin?: V3; visorOrigin?: V3; bubbleSites?: V3[];
};
type Joint = {pos: V3; quat: Quat; rest: V3};
type Pose = Readonly<Record<string, Quat>>;

// Retain the outermost point in each 12 cm tile from above and from all four sides.
// Doing this again after posing removes origins hidden under the bell or behind a bent limb.
function outerSites(points: V3[]): V3[] {
  const surface = new Set<V3>();
  for(const [axis,sign] of [[1,1],[0,-1],[0,1],[2,-1],[2,1]]) {
    const tiles = new Map<string,V3>();
    for(const point of points) {
      const key = Math.floor(point[(axis+1)%3]/.12)+','+Math.floor(point[(axis+2)%3]/.12);
      const old = tiles.get(key);
      if(!old || sign*(point[axis]-old[axis])>0) tiles.set(key,point);
    }
    for(const p of tiles.values()) surface.add(p);
  }
  return [...surface];
}

const modelSites = new WeakMap<VoxelModel,V3[]>();
function localSites(model: VoxelModel): V3[] {
  const cached = modelSites.get(model);
  if(cached) return cached;
  const {cells,origin,size,unit} = voxelizeModel(model);
  const points: V3[] = [];
  for(let i=0;i<cells.length;i++) {
    if(!cells[i]) continue;
    points.push([origin[0]+(i%size[0]+.5)*unit,
      origin[1]+(Math.floor(i/size[0])%size[1]+.5)*unit,
      origin[2]+(Math.floor(i/(size[0]*size[1]))+.5)*unit]);
  }
  const sites = outerSites(points);
  modelSites.set(model,sites);
  return sites;
}

function specimen(kind: MonsterModelId, base: V3, facing: Quat, pose: Pose, hide: string[] = []): Piece[] {
  const skin: V3[] = [];
  const joints = new Map<string, Joint>();
  const pieces: Piece[] = [];
  const site = kind==='crab'
    ? (hide.includes('shell') ? MUTATION_SITES.crabCore : MUTATION_SITES.crabShell)
    : MUTATION_SITES[kind];
  const baseJoint: Joint = {pos:base, quat:facing, rest:[0,0,0]};
  for (const {id,parent,model} of MONSTER_MODELS[kind]) {
    const joint = parent === null ? baseJoint : joints.get(parent)!;
    const pos = add(joint.pos, rotate(joint.quat, subtract(model.pivot,joint.rest)));
    const quat = quatMul(joint.quat, pose[id] ?? identity);
    joints.set(id,{pos,quat,rest:model.pivot});
    if (hide.includes(id)) continue;
    for(const point of localSites(model)) skin.push(add(pos,rotate(quat,point)));
    const key = monsterMeshKey(kind,id);
    const parts = new RoomParts(key);
    // The preview places lights as offsets from the mesh hinge. Bake the static joint pose once.
    if (model.lights) parts.model.lights = model.lights.map(l => ({
      ...l, at:rotate(quat, subtract(l.at,model.pivot))
    }));
    const piece: Piece = {key,pos,meshQuat:quat,turns:0,outside:false,parts:()=>parts};
    if (parent===null) {
      const posed = (at: V3) => add(pos, rotate(quat, subtract(at,model.pivot)));
      piece.mistOrigin = posed(site);
      if (kind==='juggernaut') piece.visorOrigin = posed(add(MUTATION_SITES.visor,[0,0,.085]));
    }
    pieces.push(piece);
  }
  const surface = outerSites(skin);
  const span = [0,1,2].map(axis => {
    const coordinates=surface.map(p=>p[axis]);
    return Math.max(...coordinates)-Math.min(...coordinates);
  });
  const longest=span.indexOf(Math.max(...span));
  pieces[0].bubbleSites=surface.sort((a,b)=>a[longest]-b[longest]);
  return pieces;
}

function climbPanel() {
  const wall = new RoomParts('monster-climb-panel');
  wall.block([-1.38,0,-.125],[1.38,2.625,0],'deck-plate-a');
  for (const x of [-1.34,1.34]) {
    wall.cbox([x-.09,0,-.22],[x+.09,2.69,.063],.04,'door-frame',true);
    for (const y of [.25,1.25,2.25]) wall.drum(2,[x,y,.063],.052,.03,'worn-steel');
  }
  for (const y of [.125,2.5])
    wall.block([-1.25,y,-.031],[1.25,y+.063,.031],'deck-tread',false);
  return wall;
}

// Cast station numbers on low steel plates; placed on the deck outside the silhouette.
const digits = [
  ['010','110','010','010','111'], ['111','001','111','100','111'],
  ['111','001','111','001','111'], ['101','101','111','001','001'],
  ['111','100','111','001','111'], ['111','100','111','101','111']
];
const labels = digits.map((rows,i) => {
  const p = new RoomParts('monster-station-'+(i+1));
  p.cbox([-.25,0,-.09],[.25,.44,.09],.04,'paint-navy',true);
  rows.forEach((row,r) => [...row].forEach((pixel,c) => {
    if (pixel === '1') {
      const x = (c-1.5)/16, y = (5-r)/16;
      p.block([x,y,.09],[x+1/16,y+1/16,.125],'enamel-cream',false);
    }
  }));
  return p;
});
const wall = climbPanel();
export const MONSTER_SCENERY = [wall,...labels];
const stationX = [-9,-5.4,-1.45,2.2,4.7,8.35];
export const MONSTER_OVERVIEW = {eye:[-.2,deck+3,10.8] as V3,look:[-.2,deck+1,-1.2] as V3};

export function monsterGallery() {
  const pieces: Piece[] = [];
  function prop(p: RoomParts, pos: V3) {
    pieces.push({key:p.model.id,pos,parts:()=>p,turns:0,outside:false});
  }
  pieces.push({key:'plate',pos:[0,deck-.125,2],turns:0,outside:false,
    deckSize:[24,.25,21],parts:()=>new RoomParts('plate')});
  stationX.forEach((x,i) => prop(labels[i],[x-.8,deck,1.2]));
  prop(heightGauge(),[stationX[0]-.93,deck,-.15]);
  prop(wall,[stationX[2]-1.1,deck,-3.25]);
  const at = (i:number,x:number,y:number,z:number): V3 => [stationX[i]+x,deck+y,z];

  pieces.push(...specimen('drowned',at(0,0,.15,0),rotation(9,-13),{
    'arm-l':rotation(-19,0,-8),'arm-r':rotation(-29,0,8),'leg-l':rotation(12),'leg-r':rotation(-10)
  }), ...specimen('drowned',at(0,.8,.58,-2.3),rotation(32,-24),{
    'arm-l':rotation(-104,-7,-13),'arm-r':rotation(-91,10,15),'leg-r':rotation(28)
  }));

  pieces.push(...specimen('eel',at(1,-.25,.51,0),rotation(0,38),{
    'lip-upper':rotation(16), jaw:rotation(-17), 'lip-l':rotation(0,16), 'lip-r':rotation(0,-16)
  },['organ-lit']),
    ...specimen('eel',at(1,.65,.82,-1.80),rotation(0,-12),{
      head:rotation(-9), 'seg-1':rotation(20,36), 'seg-2':rotation(19,-24),
      'seg-3':rotation(3,-38), tail:rotation(-10,23)
    },['organ-dim']));

  const leap: Record<string,Quat> = {'fang-l':rotation(0,-19),'fang-r':rotation(0,19)};
  for (const [side,sign] of [['l',-1],['r',1]] as const) {
    leap['leg-'+side+'-1'] = rotation(-24,-sign*19,-sign*12);
    leap['leg-'+side+'-2'] = rotation(-15,-sign*12,-sign*9);
    leap['leg-'+side+'-4'] = rotation(19,sign*15);
  }
  pieces.push(...specimen('spider',at(2,0,-1/64,0),rotation(0,-12),{}),
    ...specimen('spider',at(2,-1.1,1.45,-3.25-1/64),quatMul(rotation(90),rotation(0,148)),{}),
    ...specimen('spider',at(2,1.32,.78,-1.71),rotation(-16,19),leap));

  // The same three-quarter view shows the valve wheel or the torn opening above the claws.
  const crabFacing = rotation(0,38);
  pieces.push(...specimen('crab',at(3,0,-1/64,0),crabFacing,{
    'claw-l':rotation(-8,12),'claw-r':rotation(-12,-13)
  },['shell-broken']), ...specimen('crab',at(4,0,-1/64,0),crabFacing,{
    'claw-l':rotation(-31,-26),'claw-r':rotation(19,20)
  },['shell']));

  pieces.push(...specimen('juggernaut',at(5,-.25,.02,0),rotation(0,-16),{}),
    ...specimen('juggernaut',at(5,.93,.06,-2.7),rotation(0,-30),{
      torso:rotation(-7),'arm-l':rotation(-152,0,-15),'arm-r':rotation(-133,0,19),
      'leg-l':rotation(8),'leg-r':rotation(-8)
    }));

  const views = stationX.map((x,i) => ({
    eye:[x,deck+1.75,3.05] as V3, look:[x,deck+(i===2 ? .82 : 1),-.75] as V3
  }));
  views[3] = {eye:[2.1,deck+1.65,3.15],look:[3.2,deck+.78,0]};
  views[4] = {eye:[5.05,deck+1.48,2.82],look:[3.95,deck+.66,0]};
  const mistOrigins = pieces.flatMap(piece => piece.mistOrigin ? [piece.mistOrigin] : []);
  const visorOrigins = pieces.flatMap(piece => piece.visorOrigin ? [piece.visorOrigin] : []);
  const bubbleSites = pieces.flatMap(piece => piece.bubbleSites ? [piece.bubbleSites] : []);
  return {pieces,views,mistOrigins,visorOrigins,bubbleSites};
}
