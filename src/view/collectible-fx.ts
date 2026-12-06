import { Time, Update, type EntityHandle, type World } from '@forgeax/engine/ecs';
import type { Plugin } from '@forgeax/engine/plugin';
import { MeshFilter, MeshRenderer, PointLight } from '@forgeax/engine/render';
import { Name, PROPAGATE_TRANSFORMS_SYSTEM, Transform } from '@forgeax/engine/scene';
import type { AssetHandle } from '@forgeax/engine/types';
import type { Collectible, Grade, ItemPart } from '../data/collectible-models.ts';
import type { V3 } from '../data/voxel-shapes.ts';

// Grade order is shared with assets/shaders/collectible-palette.wgsl (grade index = position here).
export const GRADES:Grade[]=['white','blue','purple','gold','red'];
// `rgb` only tints the micro point light; halo/tail/body colours live in the WGSL palette.
type Beam={rgb:V3; height:number; radius:number; halo:number; range:number; sparks:number; mist:number; stars:number};
export const BEAMS:Record<Grade,Beam> = {
  white: {rgb:[.64,.72,.76],height:.21,radius:.020,halo:.55,range:.55,sparks:2, mist:0,stars:0},
  blue:  {rgb:[.055,.49,.99],height:.36,radius:.027,halo:.60,range:.60,sparks:3, mist:0,stars:0},
  purple:{rgb:[.59,.12,.97],height:.52,radius:.037,halo:.70,range:.68,sparks:5, mist:3,stars:0},
  gold:  {rgb:[1,.56,.075],height:.70,radius:.048,halo:.80,range:.76,sparks:7, mist:4,stars:2},
  red:   {rgb:[1,.065,.13],height:.90,radius:.061,halo:.90,range:.85,sparks:10,mist:5,stars:3},
};
// Bare grade sites (no model) pretend to be a small item of this height.
const BARE_HEIGHT=.26, ANTIQUE_SPARKS=8;
const LIT_KINDS=['matte','metal','gloss'] as const;
export const ITEM_MATS:string[]=[
  ...GRADES.flatMap(g=>LIT_KINDS.map(k=>`item-lit-${k}-${g}`)), 'item-glow','item-translucent',
  ...GRADES.flatMap(g=>['halo','tail','spark','mist'].map(k=>`item-${k}-${g}`)), 'item-antique-halo','item-antique-spark'];
export const ITEM_MESHES=['fx-sphere','fx-cube','fx-tail'] as const;
export type ItemRefs={meshes:Record<string,string>; materials:string[]};
export interface LootSite {pos:V3; grade:Grade; item?:Collectible; antique?:boolean}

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
  const {pos:[x,y,z],grade,item,antique}=site, beam=BEAMS[grade], H=item?item.height:BARE_HEIGHT;
  const mat=(name:string)=>mats.get(name)!, cy=y+H*.5, ty=y+H*.45, R=H*beam.halo;
  function mesh(id:string,materials:AssetHandle<'material'>[],pos:V3,scale:V3=[1,1,1]){
    const entity=world.spawn({component:Name,data:{value:id}},
      {component:Transform,data:{pos,scale}},{component:MeshFilter,data:{assetHandle:meshes.get(id)!}},
      {component:MeshRenderer,data:{materials}}).unwrap();
    entities.push(entity);
    return entity;
  }
  // Unit voxel cube; the returned mover sets position and a per-axis scale factor.
  const cube=(material:string,size:number)=>{
    const e=mesh('fx-cube',[mat(material)],[x,cy,z],[0,0,0]);
    return (px:number,py:number,pz:number,sx:number,sy=sx,sz=sx)=>
      world.set(e,Transform,{pos:[px,py,pz],scale:[sx*size,sy*size,sz*size]}).unwrap();
  };
  // Micro light sits dead centre of the item; the halo shell wraps it.
  entities.push(world.spawn({component:Transform,data:{pos:[x,cy,z]}},
    {component:PointLight,data:{color:beam.rgb.map(v=>.66+.34*v),range:beam.range,intensity:.22}}).unwrap());
  if(item){
    const lit=LIT_KINDS.map(k=>mat(`item-lit-${k}-${grade}`));
    for(const {model,crystal,rotor} of item.parts){
      const e=mesh(model.id,crystal?Array(4).fill(mat('item-translucent')):[...lit,mat('item-glow')],site.pos);
      updates.push(t=>{
        const bob=.022+.012*Math.sin(t*.85);
        world.set(e,Transform,{pos:[x,y+bob+(rotor?.height??0),z],
          quat:rotor?spin(rotor,t):yaw(t*.21)}).unwrap();
      });
    }
  }
  mesh('fx-sphere',[mat(`item-halo-${grade}`)],[x,cy,z],[R,R,R]);
  mesh('fx-tail',[mat(`item-tail-${grade}`)],[x,ty,z],[beam.radius,beam.height,beam.radius]);
  // Voxel cube motes: slow spiral up the tail, pulsing size for a bling shimmer.
  for(let i=0;i<beam.sparks;i++){
    const move=cube(`item-spark-${grade}`,.0095);
    updates.push(t=>{
      const h=(t*.17+i/beam.sparks+phase*.13)%1, a=4*h+i*2.4+phase, r=(R*.55+.02)*(1.05-.7*h);
      const tw=.45+.55*Math.abs(Math.sin(t*3.1+i*1.7))*Math.sin(Math.PI*h);
      move(x+r*Math.cos(a),ty+h*(beam.height+H*.3),z+r*Math.sin(a),tw);
    });
  }
  // Soft voxel mist drifting up from the lower half and fading by shrinking.
  for(let i=0;i<beam.mist;i++){
    const move=cube(`item-mist-${grade}`,.05+.008*(i%3));
    updates.push(t=>{
      const h=(t*.07+i/beam.mist+phase*.21)%1, a=i*2.1+phase+t*.25, r=R*.4*(.6+.4*Math.sin(a*.7));
      move(x+r*Math.cos(a),y+H*.3+h*(beam.height*.6+H*.4),z+r*Math.sin(a),Math.sin(Math.PI*h));
    });
  }
  // Gold / red cross-star flashes: three crossed voxel bars that pulse briefly in turn.
  for(let k=0;k<beam.stars;k++){
    const bars=[0,1,2].map(()=>cube(`item-spark-${grade}`,.034));
    const a0=k*2.4+phase, r=R*.85, py=cy+H*(.1+.22*k);
    updates.push(t=>{
      const s=Math.max(0,Math.sin(t*1.9+k*2.1+phase))**10+.0001, f=.2*s+.0001;
      const px=x+r*Math.cos(a0+t*.2), pz=z+r*Math.sin(a0+t*.2);
      bars[0](px,py,pz,s,f,f); bars[1](px,py,pz,f,s,f); bars[2](px,py,pz,f,f,s);
    });
  }
  if(antique){
    const w=R*1.3;
    mesh('fx-sphere',[mat('item-antique-halo')],[x,cy,z],[w,w,w]);
    for(let i=0;i<ANTIQUE_SPARKS;i++){
      const move=cube('item-antique-spark',.0095);
      updates.push(t=>{
        const h=(t*.15+i/ANTIQUE_SPARKS)%1, a=i*2.4+t*.9, r=w*.8*(1-.25*h);
        move(x+r*Math.cos(a),cy-H*.35+h*(H*.9),z+r*Math.sin(a),.4+.6*Math.sin(Math.PI*h));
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
