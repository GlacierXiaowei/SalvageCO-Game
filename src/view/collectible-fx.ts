import { Time, Update, type EntityHandle, type World } from '@forgeax/engine/ecs';
import type { Context, Plugin } from '@forgeax/engine/plugin';
import { MeshFilter, MeshRenderer } from '@forgeax/engine/render';
import { ChildOf, Name, PROPAGATE_TRANSFORMS_SYSTEM, Transform } from '@forgeax/engine/scene';
import type { AssetHandle } from '@forgeax/engine/types';
import type { Collectible, Grade, ItemPart } from '../data/collectible-models.ts';
import type { V3 } from '../data/voxel-shapes.ts';
import { createLootResidency, lootAssetNeeds } from './loot-residency.ts';

// Grade order is shared with assets/shaders/collectible-palette.wgsl (grade index = position here).
export const GRADES:Grade[]=['white','blue','purple','gold','red'];
// Particle tiers per grade: cube motes, soft voxel mist, bling cross-star flashes.
type Fx={sparks:number; mist:number; stars:number};
export const FX:Record<Grade,Fx> = {
  white: {sparks:4, mist:0,stars:0},
  blue:  {sparks:5, mist:1,stars:0},
  purple:{sparks:6, mist:2,stars:2},
  gold:  {sparks:8, mist:3,stars:4},
  red:   {sparks:10,mist:4,stars:6},
};
// Antique sites replace the grade particles with one rainbow set of the same size and behaviour.
const ANTIQUE_FX:Fx={sparks:9,mist:3,stars:4};
// Bare grade sites (no model) pretend to be a small item of this height.
const BARE_HEIGHT=.26;
// Cube edge lengths (m). Mist is a thin haze: .042 / .049 / .056.
const SPARK=.0135, MIST=.042, STAR=.04;
const KINDS=['matte','metal','gloss'] as const;
export const ITEM_MATS:string[]=[
  'item-glow','item-translucent', ...KINDS.map(k=>`item-lit-${k}`),
  ...GRADES.flatMap(g=>['spark','mist'].map(k=>`item-${k}-${g}`)), 'item-antique-spark','item-antique-mist'];

// Every particle cube mesh carries its own life cycle in its vertex colour (r = phase, g = period selector).
// salvage_lab::collectible_fx decodes it with the same constants (PERIOD_MIN / PERIOD_SPAN) to fade alpha in and out.
export const LIFE_VARIANTS=16, PERIOD_MIN=3.4, PERIOD_SPAN=2.2;
export const ITEM_MESHES=Array.from({length:LIFE_VARIANTS},(_,k)=>`fx-cube-${k}`);
export function cubeLife(variant:number){
  const phase=Math.fround((variant*.618034)%1), selector=Math.fround((variant*.381966+.13)%1);
  return {phase,selector,period:PERIOD_MIN+PERIOD_SPAN*selector};
}
const smooth=(a:number,b:number,x:number)=>{const k=Math.min(1,Math.max(0,(x-a)/(b-a)));return k*k*(3-2*k);};
// Same envelope as lifeEnvelope() in the shader: 0 -> fade in -> hold -> smooth fade out to 0.
const envelope=(u:number)=>smooth(0,.25,u)*(1-smooth(.6,1,u));
const hash=(a:number,b:number,c:number)=>{const v=Math.sin(a*127.1+b*311.7+c*74.7)*43758.5453;return v-Math.floor(v);};
const TAU=Math.PI*2;

export type ItemRefs={meshes:Record<string,string>; materials:string[]};
// baseR: horizontal outer radius of the model; particles orbit outside it.
export interface LootSite {pos:V3; grade:Grade; item?:Collectible; antique?:boolean; onBench?:boolean; baseR:number; parent?:EntityHandle}

export function collectiblePartMaterials(part: ItemPart): string[] {
  return part.crystal ? Array(4).fill('item-translucent') : [...KINDS.map(k=>`item-lit-${k}`), 'item-glow'];
}

export function collectibleParticles(grade: Grade, antique: boolean, seed: number) {
  const fx = antique ? ANTIQUE_FX : FX[grade];
  const prefix = antique ? 'item-antique-' : 'item-';
  return (['sparks','mist','stars'] as const).flatMap(kind =>
    Array.from({ length: fx[kind] }, (_, index) => ({ kind, index }))).map(({ kind, index }, id) => {
      const variant = (id * 5 + seed * 7) % LIFE_VARIANTS;
      const type = kind === 'mist' ? 'mist' : 'spark';
      return { id, kind, index, variant, mesh: ITEM_MESHES[variant],
        material: antique ? prefix + type : prefix + type + '-' + grade };
    });
}

const mul=(a:number[],b:number[])=>[
  a[3]*b[0]+a[0]*b[3]+a[1]*b[2]-a[2]*b[1], a[3]*b[1]-a[0]*b[2]+a[1]*b[3]+a[2]*b[0],
  a[3]*b[2]+a[0]*b[1]-a[1]*b[0]+a[2]*b[3], a[3]*b[3]-a[0]*b[0]-a[1]*b[1]-a[2]*b[2]];
const about=(x:number,y:number,z:number,a:number)=>{const s=Math.sin(a/2);return [x*s,y*s,z*s,Math.cos(a/2)];};
const yaw=(a:number)=>about(0,1,0,a);
// World Y bank * X tilt * in-plane flip (optional) * local Z roll about the ring's own axle.
function spin(r:NonNullable<ItemPart['rotor']>,t:number){
  let q=about(0,0,1,(r.phase??0)+t*r.speed);
  if(r.flip)q=mul(about(Math.cos(r.flip.axis),Math.sin(r.flip.axis),0,r.flip.phase+t*r.flip.speed),q);
  return mul(about(0,1,0,r.bank),mul(about(1,0,0,r.tilt),q));
}

// One reusable instance per loot drop. The owner supplies shared handles and drives time.
function mountResidentCollectible(world:World,site:LootSite,meshes:Map<string,AssetHandle<'mesh'>>,
  mats:Map<string,AssetHandle<'material'>>,seed:number,deferParticles=false){
  const entities:EntityHandle[]=[], updates:((t:number)=>void)[]=[];
  const models:((t:number,airborne:boolean)=>void)[]=[];
  const {grade,item,baseR}=site, H=item?item.height:BARE_HEIGHT;
  const root=world.spawn({component:Transform,data:{pos:site.pos}},
    ...(site.parent===undefined?[]:[{component:ChildOf,data:{parent:site.parent}}])).unwrap();
  let position: readonly number[]=site.pos;
  const mat=(name:string)=>mats.get(name)!;
  // Particles are born around the lower body to waist (y+.03 .. y+.75H) and are gone by y+H+.18.
  // Orbit bands sit outside the model: sparks/stars baseR+.06..+.15, mist baseR+.05..+.14.
  const CEIL=H+.18, LOW=.03, BIRTH=H*.75-LOW;
  const band=(lo:number,hi:number,k:number)=>baseR+lo+(hi-lo)*k;
  function mesh(id:string,materials:AssetHandle<'material'>[],pos:V3,scale:V3=[1,1,1]){
    const entity=world.spawn({component:Name,data:{value:id}},
      {component:Transform,data:{pos,scale}},{component:MeshFilter,data:{assetHandle:meshes.get(id)!}},
      {component:MeshRenderer,data:{materials}},
      {component:ChildOf,data:{parent:root}}).unwrap();
    entities.push(entity);
    return entity;
  }
  // A unit voxel cube on its own life cycle; the mover sets position and a per-axis scale factor.
  const cube=(material:string,size:number,variant:number)=>{
    const e=mesh(ITEM_MESHES[variant],[mat(material)],[0,H*.5,0],[0,0,0]);
    return (px:number,py:number,pz:number,sx:number,sy=sx,sz=sx)=>
      world.set(e,Transform,{pos:[px,py,pz],scale:[Math.max(sx,1e-4)*size,Math.max(sy,1e-4)*size,Math.max(sz,1e-4)*size]}).unwrap();
  };
  const cycle=(variant:number,t:number)=>{
    const {phase,period}=cubeLife(variant), v=t/period+phase, n=Math.floor(v);
    return {n,u:v-n};
  };
  if(item){
    for(const part of item.parts){
      const { model, rotor }=part;
      const e=mesh(model.id,collectiblePartMaterials(part).map(mat),[0,rotor?.height??0,0]);
      models.push((t,flying)=>{
        const bob=site.onBench||site.parent!==undefined?0:.022+.012*Math.sin(t*.85);
        world.set(e,Transform,{pos:[0,(flying?0:bob)+(rotor?.height??0),0],
          quat:rotor?spin(rotor,t):site.parent!==undefined||flying?yaw(0):yaw(t*.21)}).unwrap();
      });
    }
  }
  const particles=collectibleParticles(grade,site.antique===true,seed);
  let next=0;
  function prepareParticles(budget:number):number {
    let created=0;
    while(next<particles.length){
      const {kind,index,id,variant,material}=particles[next];
      const cost=kind==='stars'?3:1;
      if(cost>budget-created)break;
      next++;
      created+=cost;
      // Cube motes: orbit the body continuously, bob gently, and each fades 0 -> peak -> 0 on its own schedule,
      // then is re-seated at a new angle / radius / height while invisible.
      if(kind==='sparks'){
        const move=cube(material,SPARK,variant), w=.6+.4*hash(id,seed,9);
        updates.push(t=>{
          const {n,u}=cycle(variant,t), e=envelope(u);
          const a=w*t+TAU*hash(id,n,1), r=band(.06,.15,hash(id,n,2)), b=LOW+hash(id,n,3)*BIRTH;
          move(r*Math.cos(a),b+u*(CEIL-b)+.008*Math.sin(t*1.7+id),r*Math.sin(a),e*(.8+.2*Math.sin(t*5+id*1.7)));
        });
      } else if(kind==='mist'){
        // Soft voxel mist: thin haze blocks that drift up the lower half of the body and dissolve.
        const move=cube(material,MIST+.007*(index%3),variant), w=.35+.2*hash(id,seed,8);
        updates.push(t=>{
          const {n,u}=cycle(variant,t), e=Math.sqrt(envelope(u));
          const a=w*t+TAU*hash(id,n,1), r=band(.05,.14,hash(id,n,2)), b=LOW+H*.08+hash(id,n,3)*H*.3;
          move(r*Math.cos(a),b+u*H*.4,r*Math.sin(a),e);
        });
      } else {
        // Bling stars: three crossed voxel bars that grow out of a point, glint and shrink away on the same cycle.
        const bars=[0,1,2].map(()=>cube(material,STAR,variant)), w=.5+.3*hash(id,seed,7);
        updates.push(t=>{
          const {n,u}=cycle(variant,t), e=envelope(u), f=.2*e;
          const a=w*t+TAU*hash(id,n,1), r=band(.06,.15,hash(id,n,2)), py=H*(.15+.6*hash(id,n,3))+u*.05;
          const px=r*Math.cos(a), pz=r*Math.sin(a);
          bars[0](px,py,pz,e,f,f); bars[1](px,py,pz,f,e,f); bars[2](px,py,pz,f,f,e);
        });
      }
    }
    return created;
  }
  if(!deferParticles)prepareParticles(Infinity);
  let rootAlive=true;
  function retire(budget:number):number {
    let removed=0;
    while(entities.length && removed<budget){
      world.despawn(entities.pop()!).unwrap();
      removed++;
    }
    if(!entities.length && rootAlive && removed<budget){
      world.despawn(root).unwrap();
      rootAlive=false;
      removed++;
    }
    return removed;
  }
  return {prepareParticles,update(t:number,flightPos?:readonly number[]){
      const at=flightPos??site.pos;
      if(at!==position){
        world.set(root,Transform,{pos:[...at]}).unwrap();
        position=at;
      }
      for(const move of models)move(t,flightPos!==undefined);
      for(const move of updates)move(t);
    },
    retire, get retired(){return !rootAlive;},
    dispose(){retire(Infinity);}};
}

const onDemand = new WeakMap<Map<string,AssetHandle<'mesh'>>, ReturnType<typeof createLootResidency>>();

export function mountCollectible(world:World,site:LootSite,meshes:Map<string,AssetHandle<'mesh'>>,
  mats:Map<string,AssetHandle<'material'>>,seed:number,deferParticles=false): ReturnType<typeof mountResidentCollectible> {
  const residency=onDemand.get(meshes);
  if(!residency)return mountResidentCollectible(world,site,meshes,mats,seed,deferParticles);

  // The hand mounts its chosen item synchronously; resolve its handles before adding visible children.
  const needs=lootAssetNeeds(site.item!,site.antique===true,seed);
  const keys=[...needs.model,...needs.particles];
  let instance: ReturnType<typeof mountResidentCollectible> | undefined;
  let disposed=false;
  residency.sync(keys);
  return {
    prepareParticles(budget){return instance?.prepareParticles(budget) ?? 0;},
    update(t,flightPos){
      residency.sync(keys);
      if(!instance && residency.ready(keys))instance=mountResidentCollectible(world,site,meshes,mats,seed,deferParticles);
      instance?.update(t,flightPos);
    },
    retire(budget){return instance?.retire(budget) ?? 0;},
    get retired(){return disposed || instance?.retired === true;},
    dispose(){
      instance?.dispose();
      residency.clear();
      disposed=true;
    },
  };
}

export async function* loadCollectibleAssets(assets: NonNullable<Context['assets']>, refs: ItemRefs, gallery=false) {
  if(!gallery){
    const fx=createLootResidency(assets,refs);
    onDemand.set(fx.meshes,fx);
    yield () => { void fx.dispose(); };
    let clock=0;
    return { meshes:fx.meshes,materials:fx.materials,
      updateClock(t:number){clock=t;},
      setLampDim(dim:number){fx.tick(clock,dim);},
    };
  }
  const meshes=new Map<string,AssetHandle<'mesh'>>(),materials=new Map<string,AssetHandle<'material'>>();
  for(const [key,guid] of Object.entries(refs.meshes)){
    const mesh=(await assets.load(assets.parseGuid(guid),'mesh')).unwrap();
    meshes.set(key,mesh);
    yield ()=>assets.release(mesh).unwrap();
  }
  // Particle materials need a per-session clock; lit bodies get a per-session copy for headlamp dimming.
  const clocked:AssetHandle<'material'>[]=[], lit:AssetHandle<'material'>[]=[];
  for(const [i,guid] of refs.materials.entries()){
    const name=ITEM_MATS[i];
    const source=(await assets.load(assets.parseGuid(guid),'material')).unwrap();
    yield ()=>assets.release(source).unwrap();
    const isLit=name.startsWith('item-lit-');
    if(!isLit&&!name.startsWith('item-spark-')&&!name.startsWith('item-mist-')&&!name.startsWith('item-antique-')){
      materials.set(name,source);
      continue;
    }
    const copy=assets.copy(source).unwrap();
    yield ()=>assets.release(copy).unwrap();
    materials.set(name,copy);
    (isLit?lit:clocked).push(copy);
  }
  let lampDim=1;
  return { meshes, materials, updateClock(t: number) {
    for (const handle of clocked) assets.update(handle, { values: { clock: t } }).unwrap();
  }, setLampDim(value: number) {
    // 平滑过程中每帧都有微小变化；低于 0.001 的变化肉眼不可见，跳过以免每帧改材质。
    if (Math.abs(value - lampDim) < 1e-3) return;
    lampDim = value;
    for (const handle of lit) assets.update(handle, { values: { lampDim: value } }).unwrap();
  } };
}

export const collectibleFx:Plugin.Object<{sites:LootSite[];refs:ItemRefs}>={
  name:'salvage/collectible-fx', inject:['world','assets'],
  async apply(ctx,{sites,refs}){
    const {world,assets}=ctx;
    if(!assets)throw new Error('Collectible effects require assets');
    await ctx.effect(async function*(){
      const { meshes, materials, updateClock } = yield* loadCollectibleAssets(assets, refs, true);
      const instances=sites.map((s,i)=>mountCollectible(world,s,meshes,materials,i));
      yield ()=>instances.forEach(instance=>instance.dispose());
      let t=0;
      const name='salvage-collectible-animation';
      world.addSystem(Update,{name,before:[PROPAGATE_TRANSFORMS_SYSTEM],queries:[],fn(){
        t+=world.getResource(Time).delta;
        // One shared clock drives the CPU re-seating and the shader alpha envelope, so they can never drift apart.
        updateClock(t);
        for(const instance of instances)instance.update(t);
      }}).unwrap();
      yield ()=>world.removeSystem(Update,name).unwrap();
    });
  },
};
