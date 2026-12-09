import { GAME_MESHES, LAB_MODELS } from './game-models.ts';
import { modelBounds } from '../logic/voxelize.ts';
import type { ModelLight, V3 } from './voxel-shapes.ts';

const shot=(pos:V3,target:V3)=>({pos,target});
export const LOBBY_CAMERAS={
  hub:shot([0,5.4,-6.15],[0,1.35,3.9]),
  contracts:shot([2,2.03,-1.75],[5.49,1.75,-2.05]),
  equipment:shot([.30,2.22,-1.55],[-5.56,1.68,-1.94]),
  treasure:shot([1.88,1.80,3.44],[4.68,1.80,3.44]),
  potential:shot([-1.18,2.05,3.42],[-4.76,1.68,3.42]),
  potentialFocus:shot([-2.28,1.96,2.88],[-4.78,1.70,2.68]),
  prep:shot([0,3.08,2.76],[0,1.48,8.50]),
  launch:shot([-2.42,2.17,5.35],[-.92,1.30,8.50]),
};
export const LOBBY_SUB={key:'submarine',start:[0,1.48,8.5] as V3,end:[0,-4.8,8.5] as V3};
export const LOBBY_SEA={height:-2.6,halfExtent:185};
export const LOBBY_LIGHTS:ModelLight[]=[
  {at:[-4.75,2.45,3.42],color:'survey-cyan',intensity:4,range:3},
  {at:[4.55,2.47,3.44],color:'lamp',intensity:3,range:2.6},
  {at:[-5.15,2.95,-2],color:'survey-white',intensity:5,range:4},
];
// Min/max include pivot, child mount offset, and half a voxel including seam overlap.
const slots=[[1.92,-4.34],[2.53,-2.42],[1.72,-2.54],[2.46,-.53],[1.53,-.57],
  [2.57,1.03],[1.91,1.02],[1.40,1.02]];
export const LOBBY_MOUNTS=LAB_MODELS.map((m,i)=>{
  const parts=[{key:m.key,at:[0,0,0] as V3},...m.parts];
  const lo=[Infinity,Infinity,Infinity],hi=lo.map(n=>-n);
  for(const p of parts){
    const model=GAME_MESHES[p.key],[a,b]=modelBounds(model);
    for(let k=0;k<3;k++){
      const shift=p.at[k]-(model.pivot?.[k]??0),pad=model.unit*.53;
      lo[k]=Math.min(lo[k],a[k]+shift-pad);hi[k]=Math.max(hi[k],b[k]+shift+pad);
    }
  }
  const pos:V3=[-5.32-lo[0],slots[i][0]-(lo[1]+hi[1])/2,slots[i][1]-(lo[2]+hi[2])/2];
  const move=(a:readonly number[]):V3=>[pos[0]+a[0],pos[1]+a[1],pos[2]+a[2]];
  return {key:m.key,pos,yaw:0,min:move(lo),max:move(hi),parts:parts.map(p=>({key:p.key,pos:move(p.at)}))};
});

