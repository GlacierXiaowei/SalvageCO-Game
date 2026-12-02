import { Time, Update, type EntityHandle } from '@forgeax/engine/ecs';
import type { Plugin } from '@forgeax/engine/plugin';
import { MeshFilter, MeshRenderer } from '@forgeax/engine/render';
import { Name, PROPAGATE_TRANSFORMS_SYSTEM, Transform } from '@forgeax/engine/scene';
import { assetGuid, PACKAGE_IDS } from '../../assets/shared/asset-refs.ts';
import type { V3 } from '../data/voxel-shapes.ts';

const between = (low: number, high: number) => low + Math.random() * (high-low);
type Puff = {
  entity: EntityHandle; pos: V3; drift: V3; age: number; life: number;
  size: number; angle: number; spin: number;
};

export const monsterLabView: Plugin.Object<{origins: V3[]}> = {
  name: 'salvage/monster-lab-view', inject: ['world','assets'],
  async apply(ctx, {origins}) {
    const {world, assets} = ctx;
    if (!assets) throw new Error('Monster lab mist requires assets');
    await ctx.effect(async function* () {
      const box = (await assets.load(assetGuid(PACKAGE_IDS.geometry,'mesh/box'),'mesh')).unwrap();
      yield () => assets.release(box).unwrap();
      const main = (await assets.load(assetGuid(PACKAGE_IDS.materials,'material/lab-mist-mutant'),'material')).unwrap();
      yield () => assets.release(main).unwrap();
      const sporeMat = (await assets.load(assetGuid(PACKAGE_IDS.materials,'material/lab-mist-spore'),'material')).unwrap();
      yield () => assets.release(sporeMat).unwrap();
      const sources = origins.map(pos => ({pos, delay: between(.05,.75)}));
      const puffs: Puff[] = [];
      yield () => { for (const puff of puffs) world.despawn(puff.entity).unwrap(); };
      function emit(origin: V3, spore: boolean) {
        const heading = between(0,Math.PI*2), radius = between(.045,.12);
        const pos: V3 = [origin[0]+radius*Math.cos(heading), origin[1]+between(.04,.14), origin[2]+radius*Math.sin(heading)];
        const entity = world.spawn(
          {component: Name, data: {value:'mutant-mist'}},
          {component: Transform, data: {pos:[...pos],scale:[0,0,0]}},
          {component: MeshFilter, data: {assetHandle:box}},
          {component: MeshRenderer, data: {materials:[spore ? sporeMat : main]}},
        ).unwrap();
        puffs.push({entity,pos,drift:[.13*Math.cos(heading),between(.19,.32),.13*Math.sin(heading)],
          age:0,life:between(.72,1.04),size:spore ? between(.12,.16) : between(.15,.24),
          angle:heading,spin:between(-1.1,1.1)});
      }
      const name = 'salvage-monster-mist';
      world.addSystem(Update,{name, before:[PROPAGATE_TRANSFORMS_SYSTEM], queries:[], fn() {
        const dt = world.getResource(Time).delta;
        for (const source of sources) {
          source.delay -= dt;
          if (source.delay > 0) continue;
          source.delay = between(.35,.75);
          emit(source.pos,false);
          if (Math.random()<.38) emit(source.pos,true);
        }
        for (let i=puffs.length-1;i>=0;i--) {
          const puff = puffs[i];
          puff.age += dt;
          const t = puff.age/puff.life;
          if (t>=1) {
            world.despawn(puff.entity).unwrap();
            puffs.splice(i,1);
            continue;
          }
          const fade = Math.min(1,(1-t)/.68);
          const size = puff.size * (1-(1-Math.min(1,t/.25))**2) * fade*fade*(3-2*fade);
          const angle = (puff.angle+puff.spin*puff.age)/2, sin = Math.sin(angle);
          world.set(puff.entity,Transform,{
            pos:puff.pos.map((n,axis)=>n+puff.drift[axis]*puff.age),
            quat:[sin*.6,sin*.8,0,Math.cos(angle)],scale:[size,size*.88,size],
          }).unwrap();
        }
      }}).unwrap();
      yield () => world.removeSystem(Update,name).unwrap();
    });
  },
};
