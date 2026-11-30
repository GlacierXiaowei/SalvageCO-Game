import { FixedUpdate, Time, Update, type EntityHandle } from '@forgeax/engine/ecs';
import { createConeGeometry, createMeshBuilder, createSphereGeometry } from '@forgeax/engine/geometry';
import type { Plugin } from '@forgeax/engine/plugin';
import { MeshFilter, MeshRenderer, PointLight, Points, PointShapeValue, PointSizeUnitsValue } from '@forgeax/engine/render';
import { ChildOf, Name, PROPAGATE_TRANSFORMS_SYSTEM, Transform } from '@forgeax/engine/scene';
import { assetGuid, PACKAGE_IDS } from '../../assets/shared/asset-refs.ts';
import { resolveGameEntity } from '../../assets/shared/scene-refs.ts';
import { ARSENAL, LAB_TOOLS } from '../data/combat-arsenal.ts';
import { HAND_MESH, HAND_VIEW, LAB_MESH_KEYS, LAB_MODELS, LAB_SUPPORT_HAND, SPEAR_MESH } from '../data/game-models.ts';
import { VOXEL_SURFACE_ORDER, lightColor } from '../data/palette.ts';
import type { Point } from '../data/ship.ts';
import { facingQuat } from '../logic/atmosphere.ts';
import type { CombatSandbox } from '../logic/combat-sandbox.ts';
import type {} from './types.ts';

type Vec = [number, number, number];
type Quat = [number, number, number, number];
const ZERO: Point = [0,0,0];
const IDENTITY: Quat = [0,0,0,1];
const WATER: Point = [0.42,0.83,1], AMBER: Point = [1,0.53,0.13], MINT: Point = [0.33,1,0.64];
const add = (a: Point,b: Point,k=1): Vec => [a[0]+b[0]*k,a[1]+b[1]*k,a[2]+b[2]*k];
const scale = (k: number): Vec => [k,k,k];
const clamp = (v: number) => Math.min(1,Math.max(0,v));
const sweep = (age: number, duration: number) => Math.sin(Math.PI*clamp(age/duration));
const qx = (angle: number): Quat => [Math.sin(angle/2),0,0,Math.cos(angle/2)];
const product = ([x,y,z,w]: Quat,[a,b,c,d]: Quat): Quat => [
  w*a+x*d+y*c-z*b,w*b-x*c+y*d+z*a,w*c+x*b-y*a+z*d,w*d-x*a-y*b-z*c];
const orient = (dir:Point) => facingQuat(Math.atan2(dir[0],-dir[2]),Math.asin(Math.min(1,Math.max(-1,dir[1]))));
const sprinkle = () => Math.random()*2-1;

function handPose(s:CombatSandbox) {
  const t=s.time, age=t-s.actionAt, lift=(1-clamp((t-s.switchedAt)/0.28))**2;
  let x=0, y=Math.sin(t*1.74)*0.005-lift*0.135, z=0;
  let yaw=-HAND_VIEW.yaw, pitch=HAND_VIEW.pitch-lift*0.44, roll=Math.sin(t*1.12)*0.009;
  const thrust=sweep(age,0.31);
  switch(s.tool) {
    case 'crowbar': {
      const cut=sweep(age,s.combo===3?0.48:0.32);
      if(s.combo===1){ x-=0.12*cut; z-=0.10*cut; pitch-=0.36*cut; roll-=0.53*cut; }
      if(s.combo===2){ x+=0.08*cut; yaw-=0.48*cut; roll+=0.50*cut; }
      if(s.combo===3){ const wind=sweep(age,0.13), slam=sweep(Math.max(0,age-0.09),0.37);
        y+=0.10*wind-0.09*slam; z-=0.09*slam; pitch+=0.42*wind-0.68*slam; }
      break;
    }
    case 'lance': z+=0.085*s.charge-0.24*thrust; y+=0.015*s.charge;
      x+=Math.sin(t*58)*0.003*s.charge; pitch-=0.16*s.charge; break;
    case 'harpoon': {
      const kick=sweep(age,0.19), reload=sweep(ARSENAL.harpoon.reload-s.reloadLeft,ARSENAL.harpoon.reload);
      z+=0.06*kick; y-=0.12*reload; pitch+=0.23*kick-0.53*reload; roll-=0.23*reload; break;
    }
    case 'shotgun': {
      const kick=sweep(age,0.27); z+=0.085*kick; pitch+=0.37*kick;
      x+=0.009*kick*Math.sin(age*90); roll+=0.08*kick; break;
    }
    case 'saw': if(s.sawing){x+=0.004*Math.sin(t*83);y+=0.005*Math.cos(t*73);z-=0.042;}
      else if(s.overheated){ y-=0.046*s.sawHeat; pitch-=0.17*s.sawHeat; } break;
    case 'mine': {
      const wind=sweep(age,0.10), toss=sweep(Math.max(0,age-0.08),0.30);
      z+=0.055*wind-0.13*toss; pitch+=0.44*wind-0.46*toss; roll-=0.23*toss; break;
    }
    case 'repair': if(s.repairing){
      const push=clamp(s.repairTime/0.18);
      x-=0.072*push; z-=0.09*push; pitch+=0.21*push; y+=Math.sin(t*7)*0.005*push;
    } break;
  }
  return {pos:add(HAND_VIEW.pivot,[x,y,z]),quat:product(facingQuat(yaw,pitch),[0,0,Math.sin(roll/2),Math.cos(roll/2)])};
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
          const box=keep((await registry.load(assetGuid(PACKAGE_IDS.geometry,'mesh/box'),'mesh')).unwrap());
          const mat=async (id:string) => keep((await registry.load(assetGuid(PACKAGE_IDS.materials,'material/'+id),'material')).unwrap());
          const vox:Mat[]=[];
          for(const k of VOXEL_SURFACE_ORDER)vox.push(await mat('voxel-'+k));
          const effectSource=await mat('lab-hardware'), shellSource=await mat('lab-shell'), droplets=await mat('lab-droplets');
          if(disposed||!world.hasResource(RESOURCE)){close();return;}
          const copy=(source:Mat,values:Record<string,number>) => {
            const h=keep(registry.copy(source).unwrap());registry.update(h,{values}).unwrap();return h;
          };
          const blade=copy(effectSource,{effectKind:0,activity:0}), tip=copy(effectSource,{effectKind:1,activity:0});
          const serum=copy(effectSource,{effectKind:2,activity:0}), hurt=copy(effectSource,{effectKind:3,activity:1});
          const coneMat=copy(shellSource,{effectKind:0}), ripple=copy(shellSource,{effectKind:1}), shield=copy(shellSource,{effectKind:2});
          const sphere=keep(registry.create(createSphereGeometry(1,24,16).unwrap()).unwrap());
          const cone=keep(registry.create(createConeGeometry(0.5,1,28,5,true).unwrap()).unwrap());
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
          const hand=entity('lab-diver-arm',meshes.get(HAND_MESH)!,vox,HAND_VIEW.pivot,camera);
          let tool:EntityHandle|undefined, shown='',bodyKey='', spin=0, lastEvent=0, nextStream=0;
          const parts: {entity:EntityHandle;at:Point;role:string}[]=[];
          const targetViews=new Map<string,{body:EntityHandle;shell?:EntityHandle;flashing:boolean;bar:EntityHandle}>();
          const missiles=new Map<number,EntityHandle>();
          const waves:{entity:EntityHandle;kind:'shotgun'|'blast';pos:Point;dir:Point;at:number}[]=[];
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
                age:0,life:0.32+Math.random()*0.54,radius:radius*(0.5+Math.random()),color});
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
              tool=entity('lab-held-'+s.tool,meshes.get(key)!,vox,HAND_VIEW.grip,hand);
              transform(tool,HAND_VIEW.grip,qx(model.tilt),scale(model.scale));
              if(model.support)entity('lab-support-hand',meshes.get(LAB_SUPPORT_HAND)!,vox,model.support,tool);
              parts.length=0;
              for(const part of model.parts){
                const custom=part.role==='blade'?blade:part.role==='tip'?tip:part.role==='serum'?serum:null;
                const e=entity('lab-part-'+part.role,meshes.get(part.key)!,custom?format(custom):vox,part.at,tool);
                if(part.role==='serum')glowLamp(e,ZERO,'med-mint',0.12,0.48);
                parts.push({entity:e,at:part.at,role:part.role});
              }
              shown=s.tool;bodyKey=key;
            } else if(bodyKey!==key){
              world.set(tool!,MeshFilter,{assetHandle:meshes.get(key)!}).unwrap();bodyKey=key;
            }
            const pose=handPose(s);transform(hand,pose.pos,pose.quat);
            if(s.sawing)spin=(spin+dt*53)%(2*Math.PI);
            for(const p of parts){
              let pos=p.at,rot=IDENTITY;
              if(p.role==='pump')pos=add(pos,[0,0,0.095],sweep(Math.max(0,age-0.14),0.38));
              if(p.role==='needle'&&s.repairing)pos=add(pos,[0,0,-0.046],clamp(s.repairTime/0.17));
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
              transform(v.body,t.pos,IDENTITY,[t.size[0]/0.72*(1+pulse),t.size[1]/1.8*(1-pulse)*squat,t.size[2]/0.72*(1+pulse)]);
              transform(v.bar,add(t.pos,[-0.31*(1-ratio),t.size[1]*0.5+0.14,0]),facingQuat(player.yaw,0),[Math.max(0.002,0.62*ratio),0.032,0.038]);
              if(t.shield){
                if(v.shell===undefined)v.shell=entity('lab-pressure-armour',sphere,[shield],t.pos);
                transform(v.shell,t.pos,IDENTITY,[t.size[0]*0.81,t.size[1]*0.59,t.size[2]*0.81]);
              }else if(v.shell!==undefined){remove(v.shell);v.shell=undefined;}
            }
          }
          function displayProjectiles(s:CombatSandbox,stream:boolean){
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
              if(stream&&p.flying){
                const count=p.kind==='mine'?2:7;
                for(let i=0;i<count;i++)emit(add(p.pos,p.dir,-(i+0.2)*0.06),p.dir,1,WATER,-0.54,0.15,0.047);
              }
            }
            for(const [id,e] of missiles)if(!alive.has(id)){remove(e);missiles.delete(id);}
          }
          function displayEvents(s:CombatSandbox){
            for(const ev of s.events){
              if(ev.id<=lastEvent)continue;
              lastEvent=ev.id;
              const p=ev.pos,d=ev.dir;
              if(ev.kind==='shotgun'||ev.kind==='blast'){
                const blast=ev.kind==='blast', pos=blast?p:add(p,d,0.72);
                waves.push({kind:ev.kind,pos,dir:d,at:ev.at,entity:entity('lab-wave-'+ev.kind,blast?sphere:cone,[blast?ripple:coneMat],pos)});
                emit(pos,d,blast?46:34,WATER,blast?0.2:7,blast?3.5:1.85,blast?0.12:0.09);
              }else if(ev.kind==='harpoon')emit(add(p,d,0.85),d,20,WATER,2.7,1.0,0.082);
              else if(ev.kind==='thrust'||ev.kind==='dash')emit(add(p,d,0.7),d,26,WATER,-1.4,0.64,0.075);
              else if(ev.kind==='hit'||ev.kind==='sawHit')emit(p,d,ev.kind==='sawHit'?17:9,AMBER,-0.6,1.75,0.052);
              else if(ev.kind==='break')emit(p,d,40,WATER,0.25,2.8,0.14);
              else if(ev.kind==='heal'){
                for(let i=0;i<36;i++){const a=i*Math.PI/18;
                  emit(add(p,[Math.cos(a)*0.55,-0.14,Math.sin(a)*0.55]),[Math.cos(a),0.6,Math.sin(a)],1,MINT,0.68,0.08,0.078);}
              }
            }
            for(let i=waves.length-1;i>=0;i--){
              const w=waves[i],age=s.time-w.at,blast=w.kind==='blast',life=blast?ARSENAL.mine.slowSeconds:0.24;
              if(age>=life||age<0){remove(w.entity);waves.splice(i,1);continue;}
              if(blast){
                const radius=ARSENAL.mine.radius*(0.08+0.92*clamp(age/0.35))*(0.965+0.035*Math.cos(age*9));
                transform(w.entity,w.pos,IDENTITY,scale(radius));
              }else{
                const distance=0.16+4.2*clamp(age/life);
                transform(w.entity,add(w.pos,w.dir,distance*0.5),product(orient(w.dir),qx(Math.PI/2)),
                  [distance*0.68,distance,distance*0.68]);
              }
            }
          }
          active={dispose:close,draw(s,dt){
            const stream=s.time>=nextStream;
            if(stream)nextStream=s.time+0.033;
            displayHand(s,dt);displayTargets(s);displayProjectiles(s,stream);displayEvents(s);
            if(stream&&s.sawing) {
              const cp=Math.cos(player.pitch),dir:Point=[Math.sin(player.yaw)*cp,Math.sin(player.pitch),-Math.cos(player.yaw)*cp];
              const p=add(add(s.position,dir,0.82),[0.18*Math.cos(player.yaw),-0.28,0.18*Math.sin(player.yaw)]);
              emit(p,dir,2,WATER,0.48,0.42,0.048);
              if(s.sawTarget)emit(s.sawTarget.pos,dir,2,AMBER,-0.58,0.92,0.035);
            }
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
