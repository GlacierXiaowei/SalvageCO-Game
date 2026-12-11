import type { V3 } from './voxel-shapes.ts';
export { LOBBY_MOUNTS } from './lobby/equip-contract.ts';
const shot = (pos: V3, target: V3) => ({pos,target});
export const LOBBY_CAMERAS = {
  hub: shot([-12.7,3.75,-12.35],[-5.55,2.15,3.55]),
  contracts: shot([10.65,2.08,-5.42],[15.2,1.95,-5.16]),
  equipment: shot([-11.05,1.92,-5.18],[-14.82,1.69,-5.18]),
  treasure: shot([7.9,1.92,3.06],[11.45,1.88,3.11]),
  potential: shot([-7.35,2.48,-0.95],[-11.8,2.65,2.55]),
  potentialFocus: shot([-9.35,2.20,0.55],[-11.8,2.18,2.55]),
  prep: shot([-7.85,3.58,3.15],[.30,2.85,8.55]),
  launch: shot([-6.98,2.42,5.56],[-1.90,1.86,8.50]),
};
export const LOBBY_SUB = {key:'submarine',start:[0,1.6,8.5] as V3,end:[0,-3.4,8.5] as V3};
