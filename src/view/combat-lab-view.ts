import { FixedUpdate, Time, Update, type EntityHandle } from '@forgeax/engine/ecs';
import { createMeshBuilder } from '@forgeax/engine/geometry';
import type { Plugin } from '@forgeax/engine/plugin';
import { MeshFilter, MeshRenderer, PointLight, Points, PointShapeValue, PointSizeUnitsValue } from '@forgeax/engine/render';
import { ChildOf, Name, PROPAGATE_TRANSFORMS_SYSTEM, Transform } from '@forgeax/engine/scene';
import { assetGuid, PACKAGE_IDS } from '../../assets/shared/asset-refs.ts';
import { resolveGameEntity } from '../../assets/shared/scene-refs.ts';
import { ARSENAL, LAB_TOOLS } from '../data/combat-arsenal.ts';
import { LAB_MESH_KEYS, LAB_MODELS, SPEAR_MESH } from '../data/game-models.ts';
import { VOXEL_SURFACE_ORDER, lightColor } from '../data/palette.ts';
import type { Point } from '../data/ship.ts';
import { facingQuat } from '../logic/atmosphere.ts';
import type { CombatSandbox } from '../logic/combat-sandbox.ts';
import type {} from './types.ts';

type Vec = [number, number, number];
type Quat = [number, number, number, number];
const ZERO: Point = [0,0,0];
const IDENTITY: Quat = [0,0,0,1];
const AMBER: Point = [1,0.53,0.13], MINT: Point = [0.33,1,0.64];
const add = (a: Point,b: Point,k=1): Vec => [a[0]+b[0]*k,a[1]+b[1]*k,a[2]+b[2]*k];
const clamp = (v: number) => Math.min(1,Math.max(0,v));
const qx = (angle: number): Quat => [Math.sin(angle/2),0,0,Math.cos(angle/2)];
const qz = (angle: number): Quat => [0,0,Math.sin(angle/2),Math.cos(angle/2)];
const product = ([x,y,z,w]: Quat,[a,b,c,d]: Quat): Quat => [
  w*a+x*d+y*c-z*b,w*b-x*c+y*d+z*a,w*c+x*b-y*a+z*d,w*d-x*a-y*b-z*c];
const orient = (dir:Point) => facingQuat(Math.atan2(dir[0],-dir[2]),Math.asin(Math.min(1,Math.max(-1,dir[1]))));
const sprinkle = () => Math.random()*2-1;
const outExpo = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : 1 - 2 ** (-10 * t));
const inOut = (t: number) => { const c = clamp(t); return c * c * (3 - 2 * c); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerpV3 = (a: Vec, b: Vec, t: number): Vec => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
function slerpQuat(a: Quat, b: Quat, t: number): Quat {
  let dot = a[0]*b[0] + a[1]*b[1] + a[2]*b[2] + a[3]*b[3];
  const target: Quat = dot < 0 ? [-b[0], -b[1], -b[2], -b[3]] : [...b];
  if (dot < 0) dot = -dot;
  if (dot > 0.9995) {
    const res: Quat = [lerp(a[0],target[0],t), lerp(a[1],target[1],t), lerp(a[2],target[2],t), lerp(a[3],target[3],t)];
    const len = Math.hypot(...res) || 1;
    return [res[0]/len, res[1]/len, res[2]/len, res[3]/len];
  }
  const theta0 = Math.acos(Math.min(1, dot)), theta = theta0 * t, sin0 = Math.sin(theta0);
  const s0 = Math.sin(theta0 - theta) / sin0, s1 = Math.sin(theta) / sin0;
  return [a[0]*s0 + target[0]*s1, a[1]*s0 + target[1]*s1, a[2]*s0 + target[2]*s1, a[3]*s0 + target[3]*s1];
}

interface PoseKey {
  t: number;
  off: Vec;
  dyaw: number;
  dpitch: number;
  droll: number;
  ease?: 'inOut' | 'out';
}

function evalTrack(age: number, keys: readonly PoseKey[]): PoseKey {
  if (age < 0 || age >= keys[keys.length - 1].t) return { t: age, off: [0, 0, 0], dyaw: 0, dpitch: 0, droll: 0 };
  for (let i = 0; i < keys.length - 1; i++) {
    const a = keys[i], b = keys[i + 1];
    if (age <= b.t) {
      const span = Math.max(1e-5, b.t - a.t), u = clamp((age - a.t) / span);
      const k = b.ease === 'out' ? outExpo(u) : inOut(u);
      return {
        t: age,
        off: lerpV3(a.off, b.off, k),
        dyaw: lerp(a.dyaw, b.dyaw, k),
        dpitch: lerp(a.dpitch, b.dpitch, k),
        droll: lerp(a.droll, b.droll, k),
      };
    }
  }
  return { t: age, off: [0, 0, 0], dyaw: 0, dpitch: 0, droll: 0 };
}

function kickCurve(age: number, rise: number, end: number) {
  if (age < 0 || age >= end) return 0;
  if (age < rise) return outExpo(age / rise);
  return 1 - inOut((age - rise) / (end - rise));
}

interface PoseBlends {
  saw: number;
  repair: number;
  lanceMode: 'stab' | 'thrust';
  lastTool: string;
  lastActionAt: number;
  lastPos: Vec;
  lastQuat: Quat;
  fromPos: Vec;
  fromQuat: Quat;
}

const CROWBAR_TRACKS: readonly (readonly PoseKey[])[] = [
  // 第 1 段：右上方起势 → 前上方扫过准星 → 左下落位（0.40s 落位结束硬后摇）→ 舒缓回正（0.40..0.94s 可打断衔接）
  [
    { t: 0.00, off: [0, 0, 0], dyaw: 0, dpitch: 0, droll: 0 },
    { t: 0.11, off: [0.06, 0.12, 0.04], dyaw: 0.14, dpitch: 0.38, droll: -0.20, ease: 'inOut' },
    { t: 0.25, off: [-0.14, 0.14, -0.44], dyaw: -0.28, dpitch: 0.08, droll: 0.35, ease: 'out' },
    { t: 0.37, off: [-0.34, -0.04, -0.34], dyaw: -0.62, dpitch: -0.18, droll: 0.65, ease: 'out' },
    { t: 0.40, off: [-0.34, -0.04, -0.34], dyaw: -0.62, dpitch: -0.18, droll: 0.65 },
    { t: 0.94, off: [0, 0, 0], dyaw: 0, dpitch: 0, droll: 0, ease: 'inOut' },
  ],
  // 第 2 段：顺势由左下反手引棍 → 横扫准星区（XOY 平面大步前探）→ 右侧收势（0.40s）→ 舒缓回正（0.40..0.94s）
  [
    { t: 0.00, off: [-0.36, 0.02, -0.22], dyaw: -0.62, dpitch: 0.18, droll: 0.92 },
    { t: 0.11, off: [-0.36, 0.02, -0.22], dyaw: -0.62, dpitch: 0.18, droll: 0.92, ease: 'inOut' },
    { t: 0.25, off: [-0.10, 0.10, -0.46], dyaw: 0.02, dpitch: 0.10, droll: -0.05, ease: 'out' },
    { t: 0.37, off: [0.16, -0.02, -0.32], dyaw: 0.56, dpitch: 0.02, droll: -0.82, ease: 'out' },
    { t: 0.40, off: [0.16, -0.02, -0.32], dyaw: 0.56, dpitch: 0.02, droll: -0.82 },
    { t: 0.94, off: [0, 0, 0], dyaw: 0, dpitch: 0, droll: 0, ease: 'inOut' },
  ],
  // 第 3 段：高位提棍重劈 → 猛力前探贯下 → 低位落势（0.52s 落位）→ 舒缓回正（0.52..1.12s）
  [
    { t: 0.00, off: [-0.08, 0.28, -0.04], dyaw: 0.08, dpitch: 0.92, droll: -0.28 },
    { t: 0.17, off: [-0.08, 0.28, -0.04], dyaw: 0.08, dpitch: 0.92, droll: -0.28, ease: 'inOut' },
    { t: 0.34, off: [-0.14, 0.08, -0.48], dyaw: -0.14, dpitch: -0.02, droll: -0.22, ease: 'out' },
    { t: 0.46, off: [-0.20, -0.14, -0.40], dyaw: -0.22, dpitch: -0.38, droll: -0.18, ease: 'out' },
    { t: 0.52, off: [-0.20, -0.14, -0.40], dyaw: -0.22, dpitch: -0.38, droll: -0.18 },
    { t: 1.12, off: [0, 0, 0], dyaw: 0, dpitch: 0, droll: 0, ease: 'inOut' },
  ],
];

const LANCE_STAB_TRACK: readonly PoseKey[] = [
  // 单击：小幅侧身引矛 → 向前上方贯穿突刺（展露矛头与长杆侧面）→ 稳健回收
  { t: 0.00, off: [0, 0, 0], dyaw: 0, dpitch: 0, droll: 0 },
  { t: 0.12, off: [0.04, -0.04, 0.12], dyaw: 0.08, dpitch: -0.05, droll: -0.14, ease: 'inOut' },
  { t: 0.28, off: [-0.22, 0.10, -0.48], dyaw: -0.24, dpitch: 0.08, droll: 0.22, ease: 'out' },
  { t: 0.36, off: [-0.22, 0.10, -0.48], dyaw: -0.24, dpitch: 0.08, droll: 0.22 },
  { t: 0.64, off: [0, 0, 0], dyaw: 0, dpitch: 0, droll: 0, ease: 'inOut' },
];

const LANCE_THRUST_TRACK: readonly PoseKey[] = [
  // 蓄力松手：从后拉蓄势直接猛烈向前上方贯出 → 稳健回收
  { t: 0.00, off: [0.03, -0.09, 0.28], dyaw: -0.22, dpitch: -0.04, droll: 0.26 },
  { t: 0.11, off: [-0.24, 0.12, -0.58], dyaw: -0.26, dpitch: 0.09, droll: 0.24, ease: 'out' },
  { t: 0.27, off: [-0.24, 0.12, -0.58], dyaw: -0.26, dpitch: 0.09, droll: 0.24 },
  { t: 0.58, off: [0, 0, 0], dyaw: 0, dpitch: 0, droll: 0, ease: 'inOut' },
];

const MINE_THROW_TRACK: readonly PoseKey[] = [
  // 水雷：干脆后拉抬手 → 向前上方甩臂抛投 → 下沉抓新雷回位
  { t: 0.00, off: [0, 0, 0], dyaw: 0, dpitch: 0, droll: 0 },
  { t: 0.09, off: [0.06, 0.09, 0.14], dyaw: 0.06, dpitch: 0.42, droll: -0.18, ease: 'inOut' },
  { t: 0.20, off: [-0.14, 0.16, -0.34], dyaw: -0.12, dpitch: -0.28, droll: 0.24, ease: 'out' },
  { t: 0.29, off: [-0.08, -0.26, -0.10], dyaw: -0.06, dpitch: -0.20, droll: 0.10, ease: 'inOut' },
  { t: 0.44, off: [0, 0, 0], dyaw: 0, dpitch: 0, droll: 0, ease: 'inOut' },
];

function weaponPose(s: CombatSandbox, blends: PoseBlends) {
  const model = LAB_MODELS[LAB_TOOLS.indexOf(s.tool)];
  const t = s.time, age = t - s.actionAt;
  const lift = (1 - clamp((t - s.switchedAt) / 0.24)) ** 2;
  let x = 0, y = Math.sin(t * 1.65) * 0.004 - lift * 0.14, z = 0;
  let yaw = model.yaw, pitch = model.pitch - lift * 0.42, roll = model.roll + Math.sin(t * 1.1) * 0.008;
  let trackBlendT = 0;

  switch (s.tool) {
    case 'crowbar': {
      if (s.combo >= 1 && s.combo <= 3) {
        const track = CROWBAR_TRACKS[s.combo - 1];
        if (age >= 0 && age < track[track.length - 1].t) {
          const p = evalTrack(age, track);
          x += p.off[0]; y += p.off[1]; z += p.off[2];
          yaw += p.dyaw; pitch += p.dpitch; roll += p.droll;
          trackBlendT = s.combo === 3 ? 0.16 : 0.11;
        }
      }
      break;
    }
    case 'lance': {
      if (s.charging) {
        const k = inOut(clamp(s.charge));
        const trem = s.charge > 0.3 ? Math.sin(t * 58) * 0.002 * s.charge : 0;
        x += 0.03 * k + trem;
        y += -0.03 - 0.06 * k;
        z += 0.08 + 0.20 * k;
        yaw += -0.08 - 0.14 * k;
        pitch += -0.04 * k;
        roll += 0.10 + 0.16 * k;
      } else if (s.lanceHeld) {
        const ready = inOut(s.lanceHoldTime / ARSENAL.lance.chargeDelay);
        y -= 0.03 * ready; z += 0.08 * ready;
        yaw -= 0.08 * ready; roll += 0.10 * ready;
      } else {
        const track = blends.lanceMode === 'thrust' ? LANCE_THRUST_TRACK : LANCE_STAB_TRACK;
        if (age >= 0 && age < track[track.length - 1].t) {
          const p = evalTrack(age, track);
          x += p.off[0]; y += p.off[1]; z += p.off[2];
          yaw += p.dyaw; pitch += p.dpitch; roll += p.droll;
          trackBlendT = blends.lanceMode === 'thrust' ? 0.09 : 0;
        }
      }
      break;
    }
    case 'harpoon': {
      const kick = kickCurve(age, 0.04, 0.22);
      z += 0.09 * kick; pitch += 0.26 * kick;
      if (s.reloadLeft > 0) {
        const p = 1 - s.reloadLeft / ARSENAL.harpoon.reload;
        const dip = p < 0.2 ? inOut(p / 0.2) : p > 0.8 ? inOut((1 - p) / 0.2) : 1;
        y -= 0.14 * dip; pitch -= 0.52 * dip; roll -= 0.45 * dip;
      }
      break;
    }
    case 'shotgun': {
      const kick = kickCurve(age, 0.045, 0.24);
      z += 0.13 * kick; pitch += 0.44 * kick; roll += 0.12 * kick;
      x += 0.008 * kick * Math.sin(age * 85);
      break;
    }
    case 'saw': {
      const k = blends.saw;
      const amp = s.sawTarget ? 0.0055 : 0.0028;
      // 开锯时向视野中前延伸并略侧转，展示锯盘与锯身侧面轮廓
      x += -0.14 * k + (s.sawing ? amp * Math.sin(t * 88) : 0);
      y += 0.22 * k + (s.sawing ? amp * Math.cos(t * 76) : 0);
      z += -0.30 * k;
      yaw += -0.24 * k; pitch += 0.16 * k; roll += 0.28 * k;
      if (!s.sawing && s.overheated) {
        y -= 0.06 * s.sawHeat; pitch -= 0.22 * s.sawHeat;
      }
      break;
    }
    case 'mine': {
      if (age >= 0 && age < MINE_THROW_TRACK[MINE_THROW_TRACK.length - 1].t) {
        const p = evalTrack(age, MINE_THROW_TRACK);
        x += p.off[0]; y += p.off[1]; z += p.off[2];
        yaw += p.dyaw; pitch += p.dpitch; roll += p.droll;
      }
      break;
    }
    case 'repair': {
      const k = blends.repair;
      const plunge = s.repairing ? clamp((s.repairTime - 0.28) / 0.24) : 0;
      const pulse = s.repairing ? Math.sin(t * 5.2) * 0.004 * k : 0;
      // 翻转针筒让针头明确朝向玩家自身左前臂方向扎入（严禁朝前方空气乱戳）
      x += -0.07 * k - 0.035 * plunge;
      y += 0.11 * k - 0.015 * plunge + pulse;
      z += -0.04 * k + 0.025 * plunge;
      yaw += -1.85 * k;
      pitch += -0.42 * k;
      roll += 0.12 * k;
      break;
    }
  }
  const targetPos = add(model.pos, [x, y, z]);
  const targetQuat = product(facingQuat(yaw, pitch), qz(roll));
  if (trackBlendT > 0 && age >= 0 && age < trackBlendT) {
    const a = inOut(age / trackBlendT);
    return { pos: lerpV3(blends.fromPos, targetPos, a), quat: slerpQuat(blends.fromQuat, targetQuat, a) };
  }
  return { pos: targetPos, quat: targetQuat };
}

interface Droplet { p:Vec; velocity:Vec; age:number; life:number; radius:number; color:Point }
const CAPACITY=256;
const RESOURCE='salvage/combat-lab';

export const combatLabView: Plugin.Object<{}> = {
  name:'salvage/combat-lab-view', inject:['world','assets','gameScene','salvagePlayer'],
  async apply(ctx) {
    const {world,assets,salvagePlayer:player}=ctx;
    if(!assets) throw new Error('Combat lab rendering requires assets');
    const registry=assets, camera=resolveGameEntity(world,ctx.gameScene,'camera');
    type Mesh=ReturnType<Awaited<ReturnType<typeof registry.load<'mesh'>>>['unwrap']>;
    type Mat=ReturnType<Awaited<ReturnType<typeof registry.load<'material'>>>['unwrap']>;
    await ctx.effect(async function*(){
      let active: { draw(s:CombatSandbox,dt:number):void; dispose():void }|undefined;
      let loading=false, disposed=false, failure:unknown;
      async function enter() {
        loading=true;
        const handles:number[]=[], roots=new Set<EntityHandle>();
        const keep=<T extends number>(h:T) => {handles.push(h);return h;};
        const remove=(e:EntityHandle) => {world.despawn(e).unwrap();roots.delete(e);};
        const close=()=>{for(const e of roots)remove(e);for(const h of handles.reverse())registry.release(h).unwrap();};
        try {
          const meshes=new Map<string,Mesh>();
          for(const k of LAB_MESH_KEYS) meshes.set(k,keep((await registry.load(assetGuid(PACKAGE_IDS.models,k),'mesh')).unwrap()));
          const dummy=keep((await registry.load(assetGuid(PACKAGE_IDS.preview,'mesh/combat-dummy'),'mesh')).unwrap());
          const armour=keep((await registry.load(assetGuid(PACKAGE_IDS.preview,'mesh/combat-armour'),'mesh')).unwrap());
          const box=keep((await registry.load(assetGuid(PACKAGE_IDS.geometry,'mesh/box'),'mesh')).unwrap());
          const mat=async (id:string) => keep((await registry.load(assetGuid(PACKAGE_IDS.materials,'material/'+id),'material')).unwrap());
          const vox:Mat[]=[];
          for(const k of VOXEL_SURFACE_ORDER)vox.push(await mat('voxel-'+k));
          const effectSource=await mat('lab-hardware'), droplets=await mat('lab-droplets');
          if(disposed||!world.hasResource(RESOURCE)){close();return;}
          const copy=(source:Mat,values:Record<string,number>) => {
            const h=keep(registry.copy(source).unwrap());registry.update(h,{values}).unwrap();return h;
          };
          const blade=copy(effectSource,{effectKind:0,activity:0}), tip=copy(effectSource,{effectKind:1,activity:0});
          const serum=copy(effectSource,{effectKind:2,activity:0}), hurt=copy(effectSource,{effectKind:3,activity:1});
          const entity=(name:string,m:Mesh,mats:Mat[],pos:Point,parent?:EntityHandle) => {
            const e=world.spawn({component:Name,data:{value:name}},{component:Transform,data:{pos:[...pos]}},
              {component:MeshFilter,data:{assetHandle:m}},{component:MeshRenderer,data:{materials:mats}},
              ...(parent===undefined?[]:[{component:ChildOf,data:{parent}}])).unwrap();
            if(parent===undefined||parent===camera)roots.add(e);
            return e;
          };
          const glowLamp=(parent:EntityHandle,at:Point,color:string,intensity:number,range:number) =>
            world.spawn({component:ChildOf,data:{parent}},{component:Transform,data:{pos:[...at]}},
              {component:PointLight,data:{color:lightColor(color),intensity,range}}).unwrap();
          const transform=(e:EntityHandle,pos:Point,quat:Quat=IDENTITY,size:Point=[1,1,1]) =>
            world.set(e,Transform,{pos:[...pos],quat,scale:[...size]}).unwrap();
          const format=(h:Mat) => vox.map(()=>h);
          // 隐藏第一人称手臂与左手：挂点仅作纯 Transform 锚点，手持模型保持 1:1 真实尺寸。
          const hand=world.spawn({component:Name,data:{value:'lab-weapon-anchor'}},{component:Transform,data:{pos:[...LAB_MODELS[0].pos]}},
            {component:ChildOf,data:{parent:camera}}).unwrap();
          roots.add(hand);
          let tool:EntityHandle|undefined, shown='',bodyKey='', spin=0, lastEvent=0;
          const initQuat = product(facingQuat(LAB_MODELS[0].yaw, LAB_MODELS[0].pitch), qz(LAB_MODELS[0].roll));
          const blends: PoseBlends = {
            saw: 0, repair: 0, lanceMode: 'stab', lastTool: '', lastActionAt: -10,
            lastPos: [...LAB_MODELS[0].pos], lastQuat: initQuat,
            fromPos: [...LAB_MODELS[0].pos], fromQuat: initQuat,
          };
          const parts: {entity:EntityHandle;at:Point;role:string}[]=[];
          const targetViews=new Map<string,{body:EntityHandle;shell?:EntityHandle;flashing:boolean;bar:EntityHandle}>();
          const missiles=new Map<number,EntityHandle>();
          const particles:Droplet[]=[];
          let used=0;
          const origin=world.getResource<CombatSandbox>(RESOURCE).layout.spawn;
          const positions=new Float32Array(CAPACITY*3),colors=new Float32Array(CAPACITY*4),sizes=new Float32Array(CAPACITY*2);
          const particleGeometry=createMeshBuilder({attributes:{position:positions,color:colors,uv1:sizes},
            submeshes:[{topology:'point-list'}]}).build().unwrap();
          const particleMesh=keep(registry.create(particleGeometry).unwrap());
          const cloud=entity('lab-water-particles',particleMesh,[droplets],origin);
          world.addComponent(cloud,{component:Points,data:{size:1,sizeUnits:PointSizeUnitsValue.world,shape:PointShapeValue.soft}}).unwrap();
          function emit(p:Point,dir:Point,count:number,color:Point,power:number,scatter:number,radius:number) {
            for(let i=0;i<count;i++){
              if(particles.length===CAPACITY)particles.shift();
              const drift=power*(0.35+Math.random()*0.65);
              particles.push({p:[...p],velocity:add([sprinkle()*scatter,sprinkle()*scatter,sprinkle()*scatter],dir,drift),
                age:0,life:0.26+Math.random()*0.36,radius:radius*(0.5+Math.random()),color});
            }
          }
          function stepParticles(dt:number) {
            if(!used&&!particles.length)return;
            for(let i=particles.length-1;i>=0;i--) {
              const p=particles[i];p.age+=dt;
              if(p.age>=p.life){particles.splice(i,1);continue;}
              p.p=add(p.p,p.velocity,dt);p.velocity[1]+=dt*0.6;
            }
            for(const [i,p] of particles.entries()){
              positions.set(add(p.p,origin,-1),i*3);
              colors.set([...p.color,0.9*(1-p.age/p.life)],i*4);
              sizes[i*2]=p.radius*(0.8+p.age/p.life);
            }
            const n=Math.max(used,particles.length);
            colors.fill(0,particles.length*4,n*4);sizes.fill(0,particles.length*2,n*2);
            registry.writeRange(particleMesh,[
              {attribute:'position',first:0,values:positions.subarray(0,n*3)},
              {attribute:'color',first:0,values:colors.subarray(0,n*4)},
              {attribute:'uv1',first:0,values:sizes.subarray(0,n*2)}
            ]).unwrap();
            used=particles.length;
          }
          function displayHand(s:CombatSandbox,dt:number) {
            const model=LAB_MODELS[LAB_TOOLS.indexOf(s.tool)],age=s.time-s.actionAt;
            const key=model.emptyKey&&(s.loaded===0||s.reloadLeft>0||age<0.20)?model.emptyKey:model.key;
            if(shown!==s.tool) {
              if(tool!==undefined)remove(tool);
              tool=entity('lab-held-'+s.tool,meshes.get(key)!,vox,ZERO,hand);
              transform(tool,ZERO,IDENTITY,[1,1,1]);
              parts.length=0;
              for(const part of model.parts){
                const custom=part.role==='blade'?blade:part.role==='tip'?tip:part.role==='serum'?serum:null;
                const e=entity('lab-part-'+part.role,meshes.get(part.key)!,custom?format(custom):vox,part.at,tool);
                if(part.role==='serum')glowLamp(e,ZERO,'med-mint',0.12,0.48);
                parts.push({entity:e,at:part.at,role:part.role});
              }
              shown=s.tool;bodyKey=key;blends.saw=0;blends.repair=0;
              const restQuat = product(facingQuat(model.yaw, model.pitch), qz(model.roll));
              blends.lastTool = s.tool; blends.lastActionAt = s.actionAt;
              blends.lastPos = [...model.pos]; blends.lastQuat = restQuat;
              blends.fromPos = [...model.pos]; blends.fromQuat = restQuat;
            } else {
              if(bodyKey!==key){
                world.set(tool!,MeshFilter,{assetHandle:meshes.get(key)!}).unwrap();bodyKey=key;
              }
              if(s.actionAt !== blends.lastActionAt) {
                blends.fromPos = [...blends.lastPos];
                blends.fromQuat = [...blends.lastQuat];
                blends.lastActionAt = s.actionAt;
              }
            }
            const sawTarget = s.sawing ? 1 : 0;
            blends.saw += (sawTarget - blends.saw) * (1 - Math.exp(-(sawTarget > blends.saw ? 16 : 10) * dt));
            const repTarget = s.repairing ? 1 : 0;
            blends.repair += (repTarget - blends.repair) * (1 - Math.exp(-(repTarget > blends.repair ? 12 : 9) * dt));

            const pose=weaponPose(s,blends);transform(hand,pose.pos,pose.quat);
            blends.lastPos = pose.pos; blends.lastQuat = pose.quat;
            const hideMine = s.tool === 'mine' && (
              (s.mines === 0 && (s.actionAt < 0 || age >= 0.20)) ||
              (s.mines > 0 && age >= 0.20 && age < 0.29)
            );
            transform(tool!, hideMine ? [0, -5, 0] : ZERO, IDENTITY, hideMine ? [0.001, 0.001, 0.001] : [1, 1, 1]);
            if(s.sawing)spin=(spin+dt*58)%(2*Math.PI);
            for(const p of parts){
              let pos=p.at,rot=IDENTITY;
              if(p.role==='pump'){
                const rack=kickCurve(age-0.20,0.09,0.42);
                pos=add(pos,[0,0,0.095],rack);
              }
              if(p.role==='needle'&&s.repairing)pos=add(pos,[0,0,-0.045],clamp((s.repairTime-0.14)/0.22));
              if(p.role==='blade')rot=qx(spin);
              transform(p.entity,pos,rot);
            }
            const value=s.tool==='lance'?s.charge:s.tool==='saw'?s.sawHeat:s.tool==='repair'&&s.repairing?1:0;
            if(s.tool==='saw'||s.tool==='lance'||s.tool==='repair'){
              const which=s.tool==='lance'?1:s.tool==='saw'?0:2, level=Math.round(value*32)/32;
              if(level!==levels[which]){registry.update([blade,tip,serum][which],{values:{effectKind:which,activity:level}}).unwrap();levels[which]=level;}
            }
          }
          const levels=[0,0,0];
          function displayTargets(s:CombatSandbox) {
            for(const t of s.targets){
              let v=targetViews.get(t.id);
              if(!v){
                v={body:entity('lab-target-'+t.id,dummy,vox,t.pos),bar:entity('lab-hp-'+t.id,box,[hurt],t.pos),flashing:false};
                targetViews.set(t.id,v);
              }
              const hit=t.hurt>0, pulse=hit?Math.sin(clamp(t.hurt/0.16)*Math.PI)*0.065:0;
              if(v.flashing!==hit){world.set(v.body,MeshRenderer,{materials:hit?format(hurt):vox}).unwrap();v.flashing=hit;}
              const ratio=clamp(t.hp/t.maxHp), squat=t.hp<=0?0.72:1;
              const bodyScale: Point = [t.size[0]/0.72*(1+pulse),t.size[1]/1.8*(1-pulse)*squat,t.size[2]/0.72*(1+pulse)];
              transform(v.body,t.pos,IDENTITY,bodyScale);
              transform(v.bar,add(t.pos,[-0.31*(1-ratio),t.size[1]*0.5+0.14,0]),facingQuat(player.yaw,0),[Math.max(0.002,0.62*ratio),0.032,0.038]);
              if(t.shield){
                if(v.shell===undefined)v.shell=entity('lab-pressure-armour',armour,vox,t.pos);
                transform(v.shell,t.pos,IDENTITY,bodyScale);
              }else if(v.shell!==undefined){remove(v.shell);v.shell=undefined;}
            }
          }
          function displayProjectiles(s:CombatSandbox){
            const alive=new Set<number>();
            for(const p of s.projectiles){
              alive.add(p.id);
              let e=missiles.get(p.id);
              if(e===undefined){
                e=entity('lab-flight-'+p.kind,meshes.get(p.kind==='mine'?LAB_MODELS[5].key:SPEAR_MESH)!,vox,p.pos);
                if(p.kind==='harpoon')glowLamp(e,[0,0,0.20],'med-mint',0.32,1.0);
                missiles.set(p.id,e);
              }
              transform(e,p.pos,p.kind==='mine'?product(orient(p.dir),qx(p.age*1.8)):orient(p.dir));
            }
            for(const [id,e] of missiles)if(!alive.has(id)){remove(e);missiles.delete(id);}
          }
          function displayEvents(s:CombatSandbox){
            for(const ev of s.events){
              if(ev.id<=lastEvent)continue;
              lastEvent=ev.id;
              if(ev.kind==='stab'||ev.kind==='thrust') blends.lanceMode=ev.kind;
              const p=ev.pos,d=ev.dir;
              if(ev.kind==='hit'||ev.kind==='sawHit') emit(p,d,ev.kind==='sawHit'?6:5,AMBER,-0.5,1.25,0.042);
              else if(ev.kind==='heal'){
                for(let i=0;i<24;i++){const a=i*Math.PI/12;
                  emit(add(p,[Math.cos(a)*0.5,-0.12,Math.sin(a)*0.5]),[Math.cos(a),0.55,Math.sin(a)],1,MINT,0.62,0.06,0.06);}
              }
            }
          }
          active={dispose:close,draw(s,dt){
            displayEvents(s);displayHand(s,dt);displayTargets(s);displayProjectiles(s);
            stepParticles(dt);
          }};
        }catch(error){close();failure=error;}finally{loading=false;}
      }
      const name='salvage-combat-lab-render';
      world.addSystem(Update,{name,after:[FixedUpdate,'salvage-input'],before:[PROPAGATE_TRANSFORMS_SYSTEM],queries:[],fn(){
        if(failure)throw failure;
        if(!world.hasResource(RESOURCE)){active?.dispose();active=undefined;return;}
        if(active)active.draw(world.getResource<CombatSandbox>(RESOURCE),world.getResource(Time).delta);
        else if(!loading)void enter();
      }}).unwrap();
      yield ()=>{disposed=true;world.removeSystem(Update,name).unwrap();active?.dispose();};
    });
  },
};
