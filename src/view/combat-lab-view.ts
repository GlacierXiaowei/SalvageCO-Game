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

function strikeShape(age: number, wind: number, hit: number, hold: number, end: number) {
  if (age < 0 || age >= end) return { back: 0, strike: 0 };
  if (age < wind) return { back: inOut(age / wind), strike: 0 };
  if (age < hit) {
    const k = outExpo((age - wind) / (hit - wind));
    return { back: 1 - k, strike: k };
  }
  if (age < hold) return { back: 0, strike: 1 };
  return { back: 0, strike: 1 - inOut((age - hold) / (end - hold)) };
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
}

function weaponPose(s: CombatSandbox, blends: PoseBlends) {
  const model = LAB_MODELS[LAB_TOOLS.indexOf(s.tool)];
  const t = s.time, age = t - s.actionAt;
  const lift = (1 - clamp((t - s.switchedAt) / 0.24)) ** 2;
  let x = 0, y = Math.sin(t * 1.65) * 0.004 - lift * 0.14, z = 0;
  let yaw = model.yaw, pitch = model.pitch - lift * 0.42, roll = model.roll + Math.sin(t * 1.1) * 0.008;

  switch (s.tool) {
    case 'crowbar': {
      if (s.combo === 1) {
        const { back, strike } = strikeShape(age, 0.04, 0.11, 0.15, 0.35);
        x += 0.06 * back - 0.28 * strike; y += 0.08 * back - 0.14 * strike; z += 0.03 * back - 0.15 * strike;
        yaw -= 0.32 * strike; pitch += 0.26 * back - 0.78 * strike; roll += -0.22 * back + 0.62 * strike;
      } else if (s.combo === 2) {
        const { back, strike } = strikeShape(age, 0.045, 0.12, 0.16, 0.37);
        x += -0.24 * back + 0.16 * strike; y += -0.06 * back + 0.02 * strike; z -= 0.13 * strike;
        yaw += -0.42 * back + 0.58 * strike; pitch -= 0.25 * strike; roll += 0.75 * back - 0.68 * strike;
      } else if (s.combo === 3) {
        const { back, strike } = strikeShape(age, 0.095, 0.17, 0.24, 0.48);
        x += -0.08 * back - 0.16 * strike; y += 0.20 * back - 0.18 * strike; z += 0.07 * back - 0.18 * strike;
        yaw -= 0.18 * strike; pitch += 0.62 * back - 1.05 * strike; roll += 0.12 * back + 0.24 * strike;
      }
      break;
    }
    case 'lance': {
      if (s.charging) {
        const k = outExpo(clamp(s.charge * 1.2 + 0.12));
        x -= 0.08 * k - Math.sin(t * 62) * 0.0025 * s.charge;
        y -= 0.04 * k; z += 0.16 * k;
        yaw -= 0.14 * k; pitch -= 0.14 * k; roll += 0.12 * k;
      } else if (s.lanceHeld) {
        const ready = inOut(s.lanceHoldTime / ARSENAL.lance.chargeDelay);
        z += 0.04 * ready; yaw -= 0.06 * ready;
      } else if (blends.lanceMode === 'thrust') {
        const { back, strike } = strikeShape(age, 0.001, 0.08, 0.22, 0.45);
        x -= 0.08 * back + 0.18 * strike; y += 0.04 * strike; z += 0.16 * back - 0.46 * strike;
        yaw -= 0.14 * back + 0.26 * strike; pitch -= 0.14 * back + 0.18 * strike; roll += 0.18 * strike;
      } else {
        const { back, strike } = strikeShape(age, 0.035, 0.10, 0.14, 0.32);
        x -= 0.14 * strike; y += 0.03 * strike; z += 0.07 * back - 0.32 * strike;
        yaw -= 0.10 * back + 0.22 * strike; pitch -= 0.16 * strike; roll += 0.12 * strike;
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
      x += -0.24 * k + (s.sawing ? amp * Math.sin(t * 88) : 0);
      y += 0.16 * k + (s.sawing ? amp * Math.cos(t * 76) : 0);
      z += -0.14 * k;
      yaw += 0.17 * k; pitch -= 0.03 * k; roll += 0.12 * k;
      if (!s.sawing && s.overheated) {
        y -= 0.06 * s.sawHeat; pitch -= 0.22 * s.sawHeat;
      }
      break;
    }
    case 'mine': {
      const { back, strike } = strikeShape(age, 0.075, 0.16, 0.20, 0.42);
      x -= 0.10 * strike; y += 0.06 * back - 0.06 * strike; z += 0.08 * back - 0.22 * strike;
      pitch += 0.48 * back - 0.58 * strike; roll -= 0.28 * strike;
      break;
    }
    case 'repair': {
      const k = blends.repair;
      x -= 0.11 * k; y += 0.03 * k + (s.repairing ? Math.sin(t * 6.5) * 0.004 * k : 0); z -= 0.10 * k;
      yaw -= 0.14 * k; pitch += 0.18 * k; roll -= 0.10 * k;
      break;
    }
  }
  return {
    pos: add(model.pos, [x, y, z]),
    quat: product(facingQuat(yaw, pitch), qz(roll)),
  };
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
          const blends: PoseBlends = { saw: 0, repair: 0, lanceMode: 'stab' };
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
            } else if(bodyKey!==key){
              world.set(tool!,MeshFilter,{assetHandle:meshes.get(key)!}).unwrap();bodyKey=key;
            }
            const sawTarget = s.sawing ? 1 : 0;
            blends.saw += (sawTarget - blends.saw) * (1 - Math.exp(-(sawTarget > blends.saw ? 16 : 10) * dt));
            const repTarget = s.repairing ? 1 : 0;
            blends.repair += (repTarget - blends.repair) * (1 - Math.exp(-(repTarget > blends.repair ? 12 : 9) * dt));

            const pose=weaponPose(s,blends);transform(hand,pose.pos,pose.quat);
            if(s.sawing)spin=(spin+dt*58)%(2*Math.PI);
            for(const p of parts){
              let pos=p.at,rot=IDENTITY;
              if(p.role==='pump'){
                const rack=kickCurve(age-0.20,0.09,0.42);
                pos=add(pos,[0,0,0.095],rack);
              }
              if(p.role==='needle'&&s.repairing)pos=add(pos,[0,0,-0.055],clamp(s.repairTime/0.16));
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
