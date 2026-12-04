import { definePack } from '@forgeax/engine/pack/source';
import { CharacterController, Collider, ColliderShapeValue, RigidBody, RigidBodyTypeValue } from '@forgeax/engine/physics';
import { Camera, DirectionalLight, Fog, FogModeValue, MeshFilter, MeshRenderer, PointLight, Skylight, SpotLight, perspective, ANTIALIAS_FXAA, ANTIALIAS_MSAA, ANTIALIAS_NONE, BLOOM_DISABLED, BLOOM_ENABLED, TONEMAP_NEUTRAL } from '@forgeax/engine/render';
import { ChildOf, Name, Transform } from '@forgeax/engine/scene';
import { ok, type SceneAsset, type SceneEntity } from '@forgeax/engine/types';
import { assetGuid, guidText, PACKAGE_IDS } from './shared/asset-refs.ts';
import { ATMOSPHERE, CAMERA_OUTPUT, HEADLAMP, LIGHT_COLORS, RENDER, TUNING } from '../src/data/config.ts';
import { HUB_BOAT, HUB_LIGHTS, HUB_ORIGIN, HUB_SPAWN, hubSolids } from '../src/data/hub.ts';
import { HUB_CHUNKS } from '../src/data/hub-model.ts';
import { shipSolids } from '../src/data/ship.ts';
import { BOAT_MESH, DIVE_BOAT } from '../src/data/game-models.ts';
import { lightColor } from '../src/data/palette.ts';
import { GALLERY_TURN, galleryLayout } from '../src/logic/gallery.ts';
import { DECAL_PLACEMENTS, WRECK_DECALS, decalFaceZ } from '../src/data/decals.ts';
import { VOXEL_SAMPLES } from '../src/data/voxel-samples.ts';
import { SHIP_CHUNKS, wreckPackKey } from '../src/data/ship-model.ts';
import { VOXEL_MATERIALS } from './voxels.pack.ts';
import { CARGO_CASE, LAB_ORIGIN, LAB_ROOMS, buildRoom, labReducer } from '../src/data/room-models.ts';

function labEntities(): Record<string, SceneEntity> {
  const out: Record<string,SceneEntity> = {};
  const parts = LAB_ROOMS.map(r => ({offset:r.offset, parts:buildRoom(r.id,r.doors)}));
  parts.push({offset:[-10,0,0], parts:labReducer()});
  for(const {offset,parts:{model,solids,decals}} of parts) {
    const key=`lab-${model.id.toLowerCase()}`;
    const world=(point:readonly number[])=>point.map((n,i)=>n+LAB_ORIGIN[i]+offset[i]);
    out[key]={components:{Name:{value:model.id},Transform:{pos:world([0,0,0])},
      MeshFilter:{assetHandle:guidText(assetGuid(PACKAGE_IDS.roomLab,`mesh/${model.id.toLowerCase()}`))},
      MeshRenderer:{materials:VOXEL_MATERIALS.map(m=>guidText(assetGuid(PACKAGE_IDS.materials,`material/${m}`)))} }};
    solids.forEach(({min,max},i)=>{
      const name=`${key}-solid-${i}`;
      out[name]=colliderEntity(name,world(min.map((n,j)=>(n+max[j])/2)),max.map((n,j)=>n-min[j]));
    });
    model.lights?.forEach((l,i)=>{out[`${key}-light-${i}`]={components:{Transform:{pos:world(l.at)},
      PointLight:{color:lightColor(l.color),intensity:l.intensity,range:l.range}}};});
    decals.forEach((d,i)=>{out[`${key}-decal-${i}`]={components:{
      Transform:{pos:world(d.pos),quat:[0,Math.sin(d.yaw/2),0,Math.cos(d.yaw/2)]},
      MeshFilter:{assetHandle:guidText(assetGuid(PACKAGE_IDS.decals,`mesh/${d.decal}`))},
      MeshRenderer:{materials:[guidText(assetGuid(PACKAGE_IDS.decals,`material/${d.decal}`))]}}};});
    if (model.id === 'RM-L02') {
      const chest = VOXEL_SAMPLES.find(sample => sample.id === 'chest-gold')!;
      // Half a fine voxel seats the bottom face on the lid. The lock faces the entry.
      const {x, top, z} = CARGO_CASE, y = top + chest.unit / 2;
      out['lab-preview-chest'] = { components: {
        Name: {value: 'Salvage chest sample'}, Transform: {pos:world([x,y,z]), quat:GALLERY_TURN},
        MeshFilter:{assetHandle:guidText(assetGuid(PACKAGE_IDS.voxels,`mesh/sample/${chest.id}`))},
        MeshRenderer:{materials:VOXEL_MATERIALS.map(m=>guidText(assetGuid(PACKAGE_IDS.materials,`material/${m}`)))},
      }};
      out['lab-preview-chest-solid'] = colliderEntity('Salvage chest',world([x,top+.375,z]),[.94,.75,.62]);
      for(const [i,l] of chest.lights!.entries()) out[`lab-preview-chest-light-${i}`]={components:{
        Transform:{pos:world([x-l.at[0],y+l.at[1],z-l.at[2]])},
        PointLight:{color:lightColor(l.color),intensity:l.intensity,range:l.range},
      }};
    }
  }
  return out;
}

export function boxEntity(name: string, pos: readonly number[], scale: readonly number[], material = 'hull', solid = true): SceneEntity {
  return { components: {
    Name: { value: name }, Transform: { pos, scale },
    MeshFilter: { assetHandle: guidText(assetGuid(PACKAGE_IDS.geometry, 'mesh/box')) },
    MeshRenderer: { materials: [guidText(assetGuid(PACKAGE_IDS.materials, `material/${material}`))] },
    ...(solid ? {
      RigidBody: { type: RigidBodyTypeValue.static },
      Collider: { shape: ColliderShapeValue.cuboid, halfExtents: [0.5, 0.5, 0.5] },
    } : {}),
  } };
}
/** 只有碰撞、没有画面的方盒：沉船的画面是体素网格（assets/wreck.pack.ts），碰撞仍用 ship.ts 的盒子。 */
export function colliderEntity(name: string, pos: readonly number[], scale: readonly number[]): SceneEntity {
  return { components: {
    Name: { value: name }, Transform: { pos, scale },
    RigidBody: { type: RigidBodyTypeValue.static },
    Collider: { shape: ColliderShapeValue.cuboid, halfExtents: [0.5, 0.5, 0.5] },
  } };
}
/** 沉船的画面：每块一个实体，网格顶点已经是世界坐标。 */
function wreckEntities(): Record<string, SceneEntity> {
  const material = (name: string) => guidText(assetGuid(PACKAGE_IDS.materials, `material/${name}`));
  return Object.fromEntries(SHIP_CHUNKS.map(chunk => [`wreck-${chunk.id}`, { components: {
    Name: { value: `Wreck ${chunk.id}` }, Transform: { pos: [0, 0, 0] },
    MeshFilter: { assetHandle: guidText(assetGuid(PACKAGE_IDS[wreckPackKey(chunk)], `mesh/chunk/${chunk.id}`)) },
    MeshRenderer: { materials: VOXEL_MATERIALS.map(material) },
  } }]));
}
/** 体素样张的预览场景（src/data/gallery.ts）：浅水、深水各一份。样张不加碰撞，只有地面是实心的。 */
function galleryEntities(): Record<string, SceneEntity> {
  const out: Record<string, SceneEntity> = {};
  const material = (name: string) => guidText(assetGuid(PACKAGE_IDS.materials, `material/${name}`));
  for (const stop of ['shallow', 'deep'] as const) {
    const layout = galleryLayout(stop);
    for (const p of layout.pieces) out[`gallery-${stop}-${p.model}`] = { components: {
      Name: { value: `Sample ${p.model} (${stop})` }, Transform: { pos: p.pos, quat: GALLERY_TURN },
      MeshFilter: { assetHandle: guidText(assetGuid(PACKAGE_IDS.voxels, `mesh/sample/${p.model}`)) },
      MeshRenderer: { materials: VOXEL_MATERIALS.map(material) },
    } };
    // 贴画：和模型一样转半圈（局部 x、z 取反）；后贴的离墙稍远一点，重叠的地方不会抢深度。
    for (const p of layout.pieces) (DECAL_PLACEMENTS[p.model] ?? []).forEach((d, i) => {
      const z = decalFaceZ(d, VOXEL_SAMPLES.find(m => m.id === p.model)!.unit, i);
      out[`gallery-${stop}-${p.model}-decal-${i}`] = { components: {
        Name: { value: `Decal ${d.decal} (${stop})` },
        Transform: { pos: [p.pos[0] - d.center[0], p.pos[1] + d.center[1], p.pos[2] - z], quat: GALLERY_TURN },
        MeshFilter: { assetHandle: guidText(assetGuid(PACKAGE_IDS.decals, `mesh/${d.decal}`)) },
        MeshRenderer: { materials: [guidText(assetGuid(PACKAGE_IDS.decals, `material/${d.decal}`))] },
      } };
    });
    for (const b of layout.blocks) out[`gallery-${stop}-${b.id}`] = boxEntity(`Gallery ${b.id}`, b.pos, b.size, b.material, b.id === 'floor');
    layout.lights.forEach((l, i) => { out[`gallery-${stop}-light-${i}`] = { components: {
      Name: { value: `Gallery light ${i}` }, Transform: { pos: l.pos },
      PointLight: { color: l.color, intensity: l.intensity, range: l.range },
    } }; });
  }
  return out;
}
const ANTIALIAS_VALUE = { none: ANTIALIAS_NONE, fxaa: ANTIALIAS_FXAA, msaa: ANTIALIAS_MSAA } as const;
const TONEMAP_VALUE = { neutral: TONEMAP_NEUTRAL } as const;

/**
 * 一个场景里放两块互不可见的区域：沉船（原点附近）和作业平台大厅（HUB_ORIGIN，在相机远裁剪面之外）。
 * 玩家在大厅出生；下水和回平台都是传送，大气由 src/view/atmosphere.ts 按画面切换。
 */
export function makeScene(): SceneAsset {
  const air = ATMOSPHERE.hub;
  return { kind: 'scene', entities: {
    // 海床还是一块方盒（一个平面，不需要体素）；船体其余部分只留碰撞。
    ...Object.fromEntries(shipSolids().map(s => [s.id, s.id === 'seabed' ? boxEntity(s.id, s.pos, s.size, s.material)
      : colliderEntity(s.id, s.pos, s.size)])),
    ...wreckEntities(),
    // 沉船里的贴画：锈迹、藻、号牌、警示牌。
    ...Object.fromEntries(WRECK_DECALS.map((d, i) => [`wreck-decal-${i}`, { components: {
      Name: { value: `Wreck decal ${d.decal}` },
      Transform: { pos: d.pos, quat: [0, Math.sin(d.yaw / 2), 0, Math.cos(d.yaw / 2)] },
      MeshFilter: { assetHandle: guidText(assetGuid(PACKAGE_IDS.decals, `mesh/${d.decal}`)) },
      MeshRenderer: { materials: [guidText(assetGuid(PACKAGE_IDS.decals, `material/${d.decal}`))] },
    } }])),
    // 作业平台：画面是体素网格（assets/hub.pack.ts），碰撞用 hub.ts 的方盒；只有水面还是纯色方盒。
    ...Object.fromEntries(hubSolids().filter(s => s.solid || s.visible).map(s =>
      [s.id, s.visible ? boxEntity(s.id, s.pos, s.size, s.material, s.solid) : colliderEntity(s.id, s.pos, s.size)])),
    ...Object.fromEntries(HUB_CHUNKS.map(chunk => [`hub-mesh-${chunk.id}`, { components: {
      Name: { value: `Hub ${chunk.id}` }, Transform: { pos: HUB_ORIGIN },
      MeshFilter: { assetHandle: guidText(assetGuid(PACKAGE_IDS.hub, `mesh/chunk/${chunk.id}`)) },
      MeshRenderer: { materials: VOXEL_MATERIALS.map(name => guidText(assetGuid(PACKAGE_IDS.materials, `material/${name}`))) },
    } }])),
    'hub-boat': { components: {
      Name: { value: 'Hub Boat' }, Transform: { pos: HUB_BOAT },
      MeshFilter: { assetHandle: guidText(assetGuid(PACKAGE_IDS.models, BOAT_MESH)) },
      MeshRenderer: { materials: VOXEL_MATERIALS.map(name => guidText(assetGuid(PACKAGE_IDS.materials, `material/${name}`))) },
    } },
    ...galleryEntities(),
    ...labEntities(),
    ...Object.fromEntries(HUB_LIGHTS.map(l => [`hub-light-${l.id}`, { components: {
      Name: { value: `Hub light ${l.id}` }, Transform: { pos: l.pos },
      PointLight: { color: l.color, intensity: l.intensity, range: l.range },
    } }])),
    // 水面上的潜水小船：体素网格（登船梯是模型的一部分），船身一个碰撞盒，航行灯一盏点光。
    boat: { components: {
      Name: { value: 'Dive Boat' }, Transform: { pos: DIVE_BOAT.origin },
      MeshFilter: { assetHandle: guidText(assetGuid(PACKAGE_IDS.models, BOAT_MESH)) },
      MeshRenderer: { materials: VOXEL_MATERIALS.map(name => guidText(assetGuid(PACKAGE_IDS.materials, `material/${name}`))) },
    } },
    'boat-solid': colliderEntity('Dive Boat Hull', DIVE_BOAT.collider.pos, DIVE_BOAT.collider.size),
    'boat-light': { components: { Name: { value: 'Dive Boat Lamp' },
      Transform: { pos: DIVE_BOAT.light.at.map((v, i) => v + DIVE_BOAT.origin[i]) },
      PointLight: { color: lightColor(DIVE_BOAT.light.color), intensity: DIVE_BOAT.light.intensity, range: DIVE_BOAT.light.range } } },
    sun: { components: { DirectionalLight: {
      direction: [-0.42, -0.8, -0.43], color: [...LIGHT_COLORS.sun], intensity: air.sun,
      ...RENDER.sunShadow,
    } } },
    ambient: { components: { Skylight: { color: [...LIGHT_COLORS.sky], groundColor: [...LIGHT_COLORS.ground], intensity: air.sky } } },
    fog: { components: { Fog: { mode: FogModeValue.linear, color: air.fogColor, near: air.fogNear, far: air.fogFar } } },
    // 头灯（GDD §12.1 探照灯）：位置和朝向每帧跟随相机；大厅里强度为 0。
    headlamp: { components: { Name: { value: 'Headlamp' }, Transform: { pos: HUB_SPAWN },
      SpotLight: { direction: [0, 0, -1], color: HEADLAMP.color, intensity: 0, range: HEADLAMP.range,
        innerConeDeg: HEADLAMP.innerConeDeg, outerConeDeg: HEADLAMP.outerConeDeg, castShadow: false } } },
    camera: { components: { Name: { value: 'Main Camera' }, Transform: { pos: HUB_SPAWN },
      Camera: { ...perspective({ fov: TUNING.cameraFov * Math.PI / 180, aspect: 16 / 9, near: 0.08, far: TUNING.cameraFar }),
        antialias: ANTIALIAS_VALUE[RENDER.antialias], tonemap: TONEMAP_VALUE[CAMERA_OUTPUT.tonemap],
        exposure: CAMERA_OUTPUT.exposure,
        bloom: CAMERA_OUTPUT.bloom ? BLOOM_ENABLED : BLOOM_DISABLED,
        bloomIntensity: CAMERA_OUTPUT.bloomIntensity,
        clearColor: [...air.fogColor, 1] } } },
    // 球形碰撞体：水里朝任意方向游，大厅里在地面上滚动式滑行。重力由玩家插件在大厅里自己积分。
    player: { components: {
      Name: { value: 'Diver' }, Transform: { pos: HUB_SPAWN },
      RigidBody: { type: RigidBodyTypeValue.kinematic, gravityScale: 0 },
      Collider: { shape: ColliderShapeValue.sphere, radius: TUNING.playerRadius },
      CharacterController: { offset: 0.02, snapToGroundDist: 0, autoStepMaxHeight: 0 },
    } },
  } };
}
export default definePack({
  schemaVersion: '2.0.0', packageId: PACKAGE_IDS.scene, name: 'Salvage / Scene',
  sceneComponents: [Camera, CharacterController, ChildOf, Collider, DirectionalLight, Fog, MeshFilter, MeshRenderer, Name, PointLight, RigidBody, Skylight, SpotLight, Transform],
  build: () => ok({ 'scene/showcase': makeScene() }),
});
