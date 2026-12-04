import { Time, Update, type EntityHandle } from '@forgeax/engine/ecs';
import { createMeshBuilder } from '@forgeax/engine/geometry';
import type { Plugin } from '@forgeax/engine/plugin';
import { MeshFilter, MeshRenderer, Points, PointShapeValue, PointSizeUnitsValue } from '@forgeax/engine/render';
import { Name, PROPAGATE_TRANSFORMS_SYSTEM, Transform } from '@forgeax/engine/scene';
import { assetGuid, PACKAGE_IDS } from '../../assets/shared/asset-refs.ts';
import type { V3 } from '../data/voxel-shapes.ts';

const between = (low: number, high: number) => low + Math.random() * (high-low);
const grainsPerPose = 16;
type Puff = {
  entity: EntityHandle; pos: V3; drift: V3; age: number; life: number;
  size: number; angle: number; spin: number;
};

export const monsterLabView: Plugin.Object<{origins: V3[]; visorOrigins: V3[]; bubbleSites: V3[][]}> = {
  name: 'salvage/monster-lab-view', inject: ['world','assets'],
  async apply(ctx, {origins, visorOrigins, bubbleSites}) {
    const {world, assets} = ctx;
    if (!assets) throw new Error('Monster lab mist requires assets');
    const registry = assets;
    await ctx.effect(async function* () {
      const box = (await assets.load(assetGuid(PACKAGE_IDS.geometry,'mesh/box'),'mesh')).unwrap();
      yield () => assets.release(box).unwrap();
      const main = (await assets.load(assetGuid(PACKAGE_IDS.materials,'material/lab-mist-mutant'),'material')).unwrap();
      yield () => assets.release(main).unwrap();
      const sporeMat = (await assets.load(assetGuid(PACKAGE_IDS.materials,'material/lab-mist-spore'),'material')).unwrap();
      yield () => assets.release(sporeMat).unwrap();
      const mistSources = [
        ...origins.map(pos => ({pos, minInterval:1.5, maxInterval:2.8})),
        ...visorOrigins.map(pos => ({pos, minInterval:2.2, maxInterval:3.2})),
      ].map(source => ({...source, delay:between(source.minInterval,source.maxInterval)}));

      const center = origins[0];
      const slots = bubbleSites.length*grainsPerPose;
      const positions = new Float32Array(slots*3);
      const colors = new Float32Array(slots*4);
      const sizes = new Float32Array(slots*2);
      const streams = bubbleSites.map(sites => {
        const interval = between(.10,.12);
        return {sites, interval, life:grainsPerPose*interval, phase:between(0,interval)};
      });
      function grainAt(sites: V3[], band: number, age: number) {
        const index = Math.floor((band+Math.random())*sites.length/grainsPerPose);
        return {start:sites[index], age, angle:between(0,2*Math.PI), size:between(.014,.026)};
      }
      // Stagger all sixteen lifetimes. One slot recycles per interval, including on entry.
      const grains = streams.flatMap(({sites,interval,phase}) =>
        Array.from({length:grainsPerPose},(_,lane)=>grainAt(sites,lane,lane*interval+phase)));
      function stepGrains(dt: number) {
        for (const [i,stream] of streams.entries()) {
          for (let lane=0;lane<grainsPerPose;lane++) {
            const slot=i*grainsPerPose+lane;
            let g=grains[slot];
            g.age+=dt;
            if(g.age>=stream.life) {
              grains[slot]=g=grainAt(stream.sites,lane,g.age%stream.life);
            }
            const t=g.age/stream.life, radius=.012+.045*g.age;
            positions.set([g.start[0]-center[0]+radius*Math.cos(g.angle+.28*t),
              g.start[1]-center[1]+.025+.15*g.age,g.start[2]-center[2]+radius*Math.sin(g.angle+.28*t)],slot*3);
            colors.set([.94,.15,.67,.22+.58*Math.sin(Math.PI*t)],slot*4);
            sizes[slot*2]=g.size*(1-t*.45);
          }
        }
      }
      stepGrains(0);
      const dustMesh = assets.create(createMeshBuilder({
        attributes:{position:positions,color:colors,uv1:sizes},
        submeshes:[{topology:'point-list'}],
      }).build().unwrap()).unwrap();
      yield () => assets.release(dustMesh).unwrap();
      const dots = (await assets.load(assetGuid(PACKAGE_IDS.materials,'material/lab-droplets'),'material')).unwrap();
      yield () => assets.release(dots).unwrap();
      const cloud = world.spawn({component:Name,data:{value:'mutant-fine-spores'}},
        {component:Transform,data:{pos:[...center]}},{component:MeshFilter,data:{assetHandle:dustMesh}},
        {component:MeshRenderer,data:{materials:[dots]}},
        {component:Points,data:{size:1,sizeUnits:PointSizeUnitsValue.world,shape:PointShapeValue.square}}).unwrap();
      yield () => world.despawn(cloud).unwrap();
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
        puffs.push({entity,pos,drift:[.05*Math.cos(heading),between(.08,.14),.05*Math.sin(heading)],
          age:0,life:between(2.2,3.2),size:spore ? between(.12,.16) : between(.15,.24),
          angle:heading,spin:between(-.5,.5)});
      }
      const name = 'salvage-monster-mist';
      world.addSystem(Update,{name, before:[PROPAGATE_TRANSFORMS_SYSTEM], queries:[], fn() {
        const dt = world.getResource(Time).delta;
        stepGrains(dt);
        registry.writeRange(dustMesh,[
          {attribute:'position', first:0, values:positions},
          {attribute:'color', first:0, values:colors},
          {attribute:'uv1', first:0, values:sizes},
        ]).unwrap();
        for (const source of mistSources) {
          source.delay-=dt;
          if(source.delay<=0) {
            emit(source.pos,Math.random()<.38);
            source.delay=between(source.minInterval,source.maxInterval);
          }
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
