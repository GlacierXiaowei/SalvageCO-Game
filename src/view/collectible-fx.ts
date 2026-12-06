import { Time, Update, type EntityHandle, type World } from '@forgeax/engine/ecs';
import type { Plugin } from '@forgeax/engine/plugin';
import { MeshFilter, MeshRenderer, PointLight } from '@forgeax/engine/render';
import { Name, PROPAGATE_TRANSFORMS_SYSTEM, Transform } from '@forgeax/engine/scene';
import type { AssetHandle } from '@forgeax/engine/types';
import type { Collectible, Grade } from '../data/collectible-models.ts';
import type { V3 } from '../data/voxel-shapes.ts';

type Beam = {rgb:V3; height:number; radius:number; alpha:number};
export const BEAMS:Record<Grade,Beam> = {
  white: {rgb:[.64,.72,.76],height:.32,radius:.028,alpha:.105},
  blue:  {rgb:[.055,.49,.99],height:.54,radius:.038,alpha:.21},
  purple:{rgb:[.59,.12,.97],height:.78,radius:.052,alpha:.31},
  gold:  {rgb:[1,.56,.075],height:1.03,radius:.069,alpha:.40},
  red:   {rgb:[1,.065,.13],height:1.32,radius:.087,alpha:.52},
};
export const RAINBOW:V3[]=[[1,.07,.12],[1,.34,.04],[1,.84,.08],[.12,.9,.32],[.04,.76,.94],[.16,.26,1],[.72,.13,.96]];
export const ITEM_MATS=['item-matte','item-metal','item-gloss','item-glow','item-translucent','item-beam'] as const;
export type ItemRefs={meshes:Record<string,string>; materials:string[]};
export interface LootSite {pos:V3; grade:Grade; item?:Collectible; antique?:boolean}

const yaw=(a:number)=>[0,Math.sin(a/2),0,Math.cos(a/2)];
// Local Z roll, then X tilt, then world Y bank (quaternion product Y*X*Z).
function spin(tilt:number,bank:number,roll:number){
  const x=Math.sin(tilt/2),X=Math.cos(tilt/2),y=Math.sin(bank/2),Y=Math.cos(bank/2),z=Math.sin(roll/2),Z=Math.cos(roll/2);
  return [Y*x*Z+y*X*z,y*X*Z-Y*x*z,Y*X*z-y*x*Z,Y*X*Z+y*x*z];
}

// One reusable instance per loot drop. The owner supplies shared handles and drives time.
export function mountCollectible(world:World,site:LootSite,meshes:Map<string,AssetHandle<'mesh'>>,
  materials:AssetHandle<'material'>[],phase:number){
  const entities:EntityHandle[]=[], updates:((t:number)=>void)[]=[];
  const {pos:[x,y,z],grade,item}=site, beam=BEAMS[grade], fxMat=materials[5];
  function mesh(id:string,mats:AssetHandle<'material'>[],pos:V3,scale:V3=[1,1,1]){
    const entity=world.spawn({component:Name,data:{value:id}},
      {component:Transform,data:{pos,scale}},{component:MeshFilter,data:{assetHandle:meshes.get(id)!}},
      {component:MeshRenderer,data:{materials:mats}}).unwrap();
    entities.push(entity);
    return entity;
  }
  if(item){
    const light=world.spawn({component:Transform,data:{pos:[x-.09,y+item.height*.62,z-.17]}},
      {component:PointLight,data:{color:beam.rgb.map(v=>.66+.34*v),range:.55,intensity:.20}}).unwrap();
    entities.push(light);
    for(const {model,crystal,rotor} of item.parts){
      const e=mesh(model.id,crystal?Array(4).fill(materials[4]):materials.slice(0,4),site.pos);
      updates.push(t=>{
        const bob=.022+.012*Math.sin(t*.85);
        world.set(e,Transform,{pos:[x,y+bob+(rotor?.height??0),z],
          quat:rotor?spin(rotor.tilt,rotor.bank,t*rotor.speed):yaw(t*.21)}).unwrap();
      });
    }
  }
  const base=y+(item?item.height+.018:.015);
  mesh('tail-'+grade,[fxMat],[x,base,z],[beam.radius,beam.height,beam.radius]);
  for(let i=0;i<3;i++){
    const mote=mesh('mote-'+grade,[fxMat],[x,base,z]);
    updates.push(t=>{
      const h=(t*.19+i/3+phase*.13)%1, a=4*h+i*2.4+phase, r=beam.radius*(1.25-.85*h);
      const size=Math.sin(Math.PI*h);
      world.set(mote,Transform,{pos:[x+r*Math.cos(a),base+h*beam.height,z+r*Math.sin(a)],scale:[size,size,size]}).unwrap();
    });
  }
  if(site.antique){
    const e=mesh('antique-glints',[fxMat],site.pos);
    updates.push(t=>world.set(e,Transform,{pos:[x,y+.025+.016*Math.sin(t),z],quat:yaw(t*.83)}).unwrap());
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
      const meshes=new Map<string,AssetHandle<'mesh'>>(),materials:AssetHandle<'material'>[]=[];
      for(const [key,guid] of Object.entries(refs.meshes)){
        const mesh=(await assets.load(assets.parseGuid(guid),'mesh')).unwrap();
        meshes.set(key,mesh);
        yield ()=>assets.release(mesh).unwrap();
      }
      for(const guid of refs.materials){
        const mat=(await assets.load(assets.parseGuid(guid),'material')).unwrap();
        materials.push(mat);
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
