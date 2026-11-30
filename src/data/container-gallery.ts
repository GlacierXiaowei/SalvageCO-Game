import type { ContainerKind } from './config.ts';
import { containerMeshKey, CONTAINER_MODELS, type ContainerPart } from './game-models.ts';
import { RoomParts } from './room-models.ts';
import { containerPose, type Quat } from '../logic/placement.ts';
import type { V3 } from './voxel-shapes.ts';

const grades = ['small','locker','bronze','gold','platinum','safe','ruby'] as const;
const deck = -25;
type ExhibitPiece = {key:string; pos:V3; turns:number; outside:false; parts:()=>RoomParts;
  exhibit?:{kind:ContainerKind;part:ContainerPart}; meshQuat?:Quat; yaw?:number; deckSize?:V3};

export function heightGauge() {
  const p = new RoomParts('container-height-gauge');
  p.block([-.15,0,-.15],[.15,.063,.15],'worn-steel');
  p.block([-.075,.063,-.063],[.075,1.8,.063],'paint-navy');
  for (let i=1;i<=9;i++) p.block([-.075,i*.2-.035,.032],[(i===5 || i===9) ? .075 : 0,i*.2,.063],'enamel-cream',false);
  return p;
}

export function containerGallery() {
  const pieces:ExhibitPiece[] = [];
  const views:{eye:V3;look:V3}[] = [];
  const platform:V3 = [0,deck-.125,-3];
  pieces.push({key:'plate',pos:platform,turns:0,outside:false,parts:()=>new RoomParts('plate'),
    deckSize:[32,.25,14]});
  pieces.push({key:'container-height-gauge',pos:[-13.7,deck,-2],turns:0,outside:false,parts:heightGauge});

  grades.forEach((kind,i)=>{
    const center = (i-3)*4;
    for(const open of [0,1]){
      const base:V3=[center,deck,open ? -5.5 : -2];
      const pose=containerPose(base,CONTAINER_MODELS[kind],open);
      for(const part of ['body','lid'] as const){
        const key=containerMeshKey(kind,part);
        pieces.push({key,pos:pose[part].pos,meshQuat:pose[part].quat,exhibit:{kind,part},
          turns:0,parts:()=>new RoomParts(key),outside:false});
      }
    }
    views.push({eye:[center,deck+1.48,1.15],look:[center,deck+.55,-2.35]});
  });
  return {pieces,views};
}
