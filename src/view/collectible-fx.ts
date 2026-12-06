import { Time, Update, type EntityHandle, type World } from '@forgeax/engine/ecs';
import type { Plugin } from '@forgeax/engine/plugin';
import { MeshFilter, MeshRenderer } from '@forgeax/engine/render';
import { Name, PROPAGATE_TRANSFORMS_SYSTEM, Transform } from '@forgeax/engine/scene';
import type { AssetHandle } from '@forgeax/engine/types';
import type { Collectible, Grade, ItemPart } from '../data/collectible-models.ts';
import type { V3 } from '../data/voxel-shapes.ts';

// Grade order is shared with assets/shaders/collectible-palette.wgsl (grade index = position here).
export const GRADES:Grade[]=['white','blue','purple','gold','red'];
// Particle tiers per grade: cube motes, soft voxel mist, bling cross-star flashes.
type Fx={sparks:number; mist:number; stars:number};
export const FX:Record<Grade,Fx> = {
  white: {sparks:6, mist:0,stars:0},
  blue:  {sparks:8, mist:2,stars:0},
  purple:{sparks:10,mist:4,stars:0},
  gold:  {sparks:13,mist:5,stars:3},
  red:   {sparks:16,mist:6,stars:4},
};
// Bare grade sites (no model) pretend to be a small item of this height.
const BARE_HEIGHT=.26, ANTIQUE_SPARKS=12, ANTIQUE_MIST=5;
// Cube edge lengths (m). Antique particles are ~1.45x the regular ones.
const SPARK=.0135, MIST=.05, STAR=.034, ANTIQUE_SPARK=.0195, ANTIQUE_MIST_SIZE=.072;
const KINDS=['matte','metal','gloss'] as const;
export const ITEM_MATS:string[]=[
  'item-glow','item-translucent', ...GRADES.flatMap(g=>KINDS.map(k=>`item-lit-${k}-${g}`)),
  ...GRADES.flatMap(g=>['spark','mist'].map(k=>`item-${k}-${g}`)), 'item-antique-spark','item-antique-mist'];
export const ITEM_MESHES=['fx-cube'] as const;
export type ItemRefs={meshes:Record<string,string>; materials:string[]};
// baseR: horizontal outer radius of the model; particles orbit outside it.
export interface LootSite {pos:V3; grade:Grade; item?:Collectible; antique?:boolean; baseR:number}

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
export function mountCollectible(world:World,site:LootSite,meshes:Map<string,AssetHandle<'mesh'>>,
  mats:Map<string,AssetHandle<'material'>>,phase:number){
  const entities:EntityHandle[]=[], updates:((t:number)=>void)[]=[];
  const {pos:[x,y,z],grade,item,antique,baseR}=site, fx=FX[grade], H=item?item.height:BARE_HEIGHT;
  const mat=(name:string)=>mats.get(name)!;
  // Particles live around the lower-to-waist body (y+.03 .. y+.75H at birth) and fade out by y+H+.18.
  // Orbit bands sit outside the model: sparks/stars baseR+.06..+.15, mist baseR+.05..+.14.
  const CEIL=H+.18, LOW=.03, BIRTH=H*.75-LOW;
  const band=(lo:number,hi:number,k:number)=>baseR+lo+(hi-lo)*k;
  // Rise from a staggered birth height to the ceiling; returns height and 0..1 life.
  const rise=(h:number,k:number)=>{const b=LOW+((k*.618+phase*.17)%1)*BIRTH;return y+b+h*(CEIL-b);};
  function mesh(id:string,materials:AssetHandle<'material'>[],pos:V3,scale:V3=[1,1,1]){
    const entity=world.spawn({component:Name,data:{value:id}},
      {component:Transform,data:{pos,scale}},{component:MeshFilter,data:{assetHandle:meshes.get(id)!}},
      {component:MeshRenderer,data:{materials}}).unwrap();
    entities.push(entity);
    return entity;
  }
  // Unit voxel cube; the returned mover sets position and a per-axis scale factor.
  const cube=(material:string,size:number)=>{
    const e=mesh('fx-cube',[mat(material)],[x,y+H*.5,z],[0,0,0]);
    return (px:number,py:number,pz:number,sx:number,sy=sx,sz=sx)=>
      world.set(e,Transform,{pos:[px,py,pz],scale:[sx*size,sy*size,sz*size]}).unwrap();
  };
  if(item){
    const kinds=KINDS.map(k=>mat(`item-lit-${k}-${grade}`));
    for(const {model,crystal,rotor} of item.parts){
      const e=mesh(model.id,crystal?Array(4).fill(mat('item-translucent')):[...kinds,mat('item-glow')],site.pos);
      updates.push(t=>{
        const bob=.022+.012*Math.sin(t*.85);
        world.set(e,Transform,{pos:[x,y+bob+(rotor?.height??0),z],
          quat:rotor?spin(rotor,t):yaw(t*.21)}).unwrap();
      });
    }
  }
  // Voxel cube motes: slow spiral around the body, pulsing size for a bling shimmer.
  for(let i=0;i<fx.sparks;i++){
    const move=cube(`item-spark-${grade}`,SPARK);
    updates.push(t=>{
      const h=(t*.15+i/fx.sparks+phase*.13)%1, a=3.2*h+i*2.4+phase, r=band(.06,.15,.5+.5*Math.sin(i*1.9+h*2.6));
      const tw=.45+.55*Math.abs(Math.sin(t*3.1+i*1.7))*Math.sin(Math.PI*h);
      move(x+r*Math.cos(a),rise(h,i),z+r*Math.sin(a),tw);
    });
  }
  // Soft voxel mist: born in the lower half, drifting up and fading by shrinking.
  for(let i=0;i<fx.mist;i++){
    const move=cube(`item-mist-${grade}`,MIST+.01*(i%3));
    updates.push(t=>{
      const h=(t*.07+i/fx.mist+phase*.21)%1, a=i*2.1+phase+t*.25, r=band(.05,.14,.5+.5*Math.sin(a*.7));
      move(x+r*Math.cos(a),y+LOW+H*.1+h*(H*.8),z+r*Math.sin(a),Math.sin(Math.PI*h));
    });
  }
  // Gold / red cross-star flashes: three crossed voxel bars that pulse briefly in turn.
  for(let k=0;k<fx.stars;k++){
    const bars=[0,1,2].map(()=>cube(`item-spark-${grade}`,STAR));
    const a0=k*2.4+phase, py=y+H*(.25+.22*k);
    updates.push(t=>{
      const s=Math.max(0,Math.sin(t*1.9+k*2.1+phase))**10+.0001, f=.2*s+.0001;
      const rs=band(.06,.15,.7), px=x+rs*Math.cos(a0+t*.2), pz=z+rs*Math.sin(a0+t*.2);
      bars[0](px,py,pz,s,f,f); bars[1](px,py,pz,f,s,f); bars[2](px,py,pz,f,f,s);
    });
  }
  if(antique){
    for(let i=0;i<ANTIQUE_SPARKS;i++){
      const move=cube('item-antique-spark',ANTIQUE_SPARK);
      updates.push(t=>{
        const h=(t*.15+i/ANTIQUE_SPARKS)%1, a=i*2.4+t*.7, r=band(.06,.15,.5+.5*Math.sin(i*2.3+h*2.2));
        move(x+r*Math.cos(a),rise(h,i),z+r*Math.sin(a),.4+.6*Math.sin(Math.PI*h));
      });
    }
    for(let i=0;i<ANTIQUE_MIST;i++){
      const move=cube('item-antique-mist',ANTIQUE_MIST_SIZE);
      updates.push(t=>{
        const h=(t*.07+i/ANTIQUE_MIST)%1, a=i*1.6+t*.22, r=band(.05,.14,.5+.5*Math.sin(a*.8));
        move(x+r*Math.cos(a),y+LOW+H*.1+h*(H*.8),z+r*Math.sin(a),Math.sin(Math.PI*h));
      });
    }
  }
  return {update(t:number){for(const move of updates)move(t);},
    dispose(){for(const e of entities)world.despawn(e).unwrap();}};
}

export const collectibleFx:Plugin.Object<{sites:LootSite[];refs:ItemRefs}>={
  name:'salvage/collectible-fx', inject:['world','assets'],
  async apply(ctx,{sites,refs}){
    const {world,assets}=ctx;
    if(!assets)throw new Error('Collectible effects require assets');
    await ctx.effect(async function*(){
      const meshes=new Map<string,AssetHandle<'mesh'>>(),materials=new Map<string,AssetHandle<'material'>>();
      for(const [key,guid] of Object.entries(refs.meshes)){
        const mesh=(await assets.load(assets.parseGuid(guid),'mesh')).unwrap();
        meshes.set(key,mesh);
        yield ()=>assets.release(mesh).unwrap();
      }
      for(const [i,guid] of refs.materials.entries()){
        const mat=(await assets.load(assets.parseGuid(guid),'material')).unwrap();
        materials.set(ITEM_MATS[i],mat);
        yield ()=>assets.release(mat).unwrap();
      }
      const instances=sites.map((s,i)=>mountCollectible(world,s,meshes,materials,i));
      yield ()=>instances.forEach(instance=>instance.dispose());
      let t=0;
      const name='salvage-collectible-animation';
      world.addSystem(Update,{name,before:[PROPAGATE_TRANSFORMS_SYSTEM],queries:[],fn(){
        t+=world.getResource(Time).delta;
        for(const instance of instances)instance.update(t);
      }}).unwrap();
      yield ()=>world.removeSystem(Update,name).unwrap();
    });
  },
};
