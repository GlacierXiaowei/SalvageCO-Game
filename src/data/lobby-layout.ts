import type { V3 } from './voxel-shapes.ts';
export { LOBBY_MOUNTS } from './lobby/equip-contract.ts';
const shot = (pos: V3, target: V3) => ({pos,target});
export const LOBBY_CAMERAS = {
  hub: shot([3.8,3.5,-10.9],[-1.3,2.6,4.1]),
  contracts: shot([10.65,2.08,-5.42],[15.2,1.95,-5.16]),
  equipment: shot([-11.05,1.92,-5.18],[-14.82,1.69,-5.18]),
  treasure: shot([7.9,1.92,3.06],[11.45,1.88,3.11]),
  potential: shot([-7.65,2.16,3.22],[-12,1.97,3]),
  potentialFocus: shot([-9.12,2.10,2.55],[-12,2.03,2.13]),
  prep: shot([-7.85,3.58,3.15],[.30,2.85,8.55]),
  launch: shot([-6.98,2.42,5.56],[-1.90,1.86,8.50]),
};
export const LOBBY_SUB = {key:'submarine',start:[0,1.6,8.5] as V3,end:[0,-3.4,8.5] as V3};
