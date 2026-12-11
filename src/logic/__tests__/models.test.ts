import { describe, expect, it } from 'vitest';
import { COMBAT, ITEMS, TUNING, type ContainerKind, type ItemId } from '../../data/config.ts';
import { ANGLER_LIGHT, CONTAINER_MODELS, DIVE_BOAT, GAME_MESHES, HAND_MESH, HAND_VIEW, LAB_MESH_KEYS, LURE_COLORS, anglerMeshKey, anglerModel, containerMeshKey,
  handModel, itemMeshKey, toolMeshKey, toolModel, type ContainerModel } from '../../data/game-models.ts';
import { hubSolids } from '../../data/hub.ts';
import { sub } from '../../data/freighter-model.ts';
import { ITEM_MODELS } from '../../data/item-models.ts';
import { COLLECTIBLES } from '../../data/collectible-models.ts';
import { MATERIAL_NAMES, voxelColor } from '../../data/palette.ts';
import { CONTAINER_SIZE, OBJECT_TUNING, shipSolids } from '../../data/ship.ts';
import type { VoxelModel } from '../../data/voxel-shapes.ts';
import { facingQuat } from '../atmosphere.ts';
import { LURES } from '../combat.ts';
import { containerFacing, containerPoint, containerPose, itemLift } from '../placement.ts';
import { meshVoxels } from '../voxel-mesh.ts';
import { modelBounds, voxelizeModel } from '../voxelize.ts';

it('gives the submarine canopy its own submesh and wraps it in collision', () => {
  const {model,solids}=sub();
  const {groups,positions}=meshVoxels(voxelizeModel(model));
  const glass=groups['cockpit-glass'];
  expect(glass.length).toBeGreaterThan(0);
  expect(glass.every(i=>solids.some(({min,max})=>min.every((v,axis)=>{
    const point=positions[3*i+axis];
    return point>=v-1e-6 && point<=max[axis]+1e-6;
  })))).toBe(true);
});

const glows = (model: VoxelModel) =>
  model.shapes.some(s => s.kind !== 'pattern' && s.material !== null && voxelColor(s.material).surface === 'glow');
type Q = readonly [number, number, number, number];
/** 用四元数 [x, y, z, w] 旋转一个向量。 */
function rotate(q: Q, v: number[]): number[] {
  const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const u = [q[0], q[1], q[2]], t = cross(u, v).map(x => 2 * x), k = cross(u, t);
  return v.map((x, i) => x + q[3] * t[i] + k[i]);
}
const KEY = /^[a-z0-9][a-z0-9._-]*(\/[a-z0-9][a-z0-9._-]*)*$/;

describe('game voxel models', () => {
  it('every mesh the game loads can be generated and is not empty', () => {
    for (const [key, model] of Object.entries(GAME_MESHES)) {
      expect(key).toMatch(KEY);
      expect(meshVoxels(voxelizeModel(model)).quads, key).toBeGreaterThan(0);
    }
  });
  it('has a mesh for every container part, item, lure colour and tool state the views ask for', () => {
    for (const kind of Object.keys(CONTAINER_MODELS) as ContainerKind[]) for (const part of ['body', 'lid'] as const)
      expect(GAME_MESHES[containerMeshKey(kind, part)], `${kind} ${part}`).toBeDefined();
    for (const id of Object.keys(ITEM_MODELS) as ItemId[]) expect(GAME_MESHES[itemMeshKey(id)], id).toBeDefined();
    for (const lure of LURES) {
      expect(GAME_MESHES[anglerMeshKey(lure)], lure).toBeDefined();
      expect(LURE_COLORS[lure], lure).toBeDefined();
    }
    expect(GAME_MESHES[anglerMeshKey('dead')]).toBeDefined();
    for (const tool of COMBAT.tools) for (const loaded of [true, false]) expect(GAME_MESHES[toolMeshKey(tool, loaded)], tool).toBeDefined();
  });
  it('every material name used by the scene boxes exists in the palette', () => {
    for (const solid of [...shipSolids(), ...hubSolids()]) expect(MATERIAL_NAMES, `${solid.id}: ${solid.material}`).toContain(solid.material);
  });
  it('covers every loot ID exactly once with detailed collectible meshes of its quality', () => {
    expect(COLLECTIBLES.map(item => item.id).sort()).toEqual(Object.keys(ITEMS).sort());
    for (const item of COLLECTIBLES) {
      expect(item.grade, item.id).toBe(ITEMS[item.id].quality);
      expect(itemLift(item.id), item.id).toBeGreaterThan(0);
      for (const { model } of item.parts) {
        expect([1 / 128, 1 / 64], model.id).toContain(model.unit);
        expect(meshVoxels(voxelizeModel(model)).quads, model.id).toBeGreaterThan(0);
      }
    }
  });
});

describe('containers', () => {
  it('the model of each kind matches its collision box: not much bigger, not much smaller', () => {
    for (const [kind, c] of Object.entries(CONTAINER_MODELS) as [ContainerKind, ContainerModel][]) {
      const size = CONTAINER_SIZE[kind];
      const [bodyLo, bodyHi] = modelBounds(c.body), [lidLo, lidHi] = modelBounds(c.lid);
      const lo = [0, 1, 2].map(i => Math.min(bodyLo[i], lidLo[i])), hi = [0, 1, 2].map(i => Math.max(bodyHi[i], lidHi[i]));
      expect(lo[1], kind).toBeGreaterThanOrEqual(-1e-6);
      // 拉环、晶簇这类细件可以伸出碰撞盒一点。
      for (const axis of [0, 2]) {
        expect(hi[axis] - lo[axis], `${kind} axis ${axis}`).toBeLessThanOrEqual(size[axis] + 0.24);
        expect(hi[axis] - lo[axis], `${kind} axis ${axis}`).toBeGreaterThanOrEqual(size[axis] - 0.1);
      }
      expect(hi[1], kind).toBeLessThanOrEqual(size[1] + 0.25);
      expect(hi[1], kind).toBeGreaterThanOrEqual(size[1] - 0.1);
    }
  });
  it('a container whose model glows carries a light of a palette colour (art rule 22)', () => {
    for (const [kind, c] of Object.entries(CONTAINER_MODELS)) {
      if (glows(c.body) || glows(c.lid)) expect(c.light, kind).toBeDefined();
      if (c.light) expect(() => voxelColor(c.light!.color), kind).not.toThrow();
    }
  });
  it('faces the corridor, and the lid turns about its hinge without moving the hinge', () => {
    const port = [10, -32, -4.5] as const, star = [10, -32, 4.5] as const;
    expect(containerFacing(port)).toBe(1);
    expect(containerFacing(star)).toBe(-1);
    // 模型正面是 -Z：右舷的容器正面朝 -z（走廊），左舷的转半圈朝 +z。
    expect(containerPoint(star, [0, 0, -1])[2]).toBeCloseTo(3.5);
    expect(containerPoint(port, [0, 0, -1])[2]).toBeCloseTo(-3.5);
    for (const [kind, c] of Object.entries(CONTAINER_MODELS)) for (const pos of [port, star]) {
      const shut = containerPose(pos, c, 0), open = containerPose(pos, c, 1);
      expect(open.lid.pos, kind).toEqual(shut.lid.pos);
      expect(shut.lid.quat, kind).toEqual(shut.body.quat);
      expect(open.lid.quat, kind).not.toEqual(shut.lid.quat);
      expect(Math.hypot(...open.lid.quat), kind).toBeCloseTo(1);
    }
  });
});

describe('monster, hand and boat', () => {
  it('keeps the angler body inside its collision radius sideways, and its lure light out in front at the bulb', () => {
    const model = anglerModel('gold'), [lo, hi] = modelBounds(model), pivot = model.pivot!;
    expect(Math.max(hi[0] - pivot[0], pivot[0] - lo[0])).toBeLessThanOrEqual(COMBAT.angler.radius);
    expect(ANGLER_LIGHT.at[2]).toBeLessThan(-0.6);
    expect(ANGLER_LIGHT.intensity).toBeGreaterThan(0);
  });
  it('shows the spear in the gun only while one is loaded', () => {
    expect(toolMeshKey('harpoon', true)).not.toBe(toolMeshKey('harpoon', false));
    expect(toolMeshKey('crowbar', true)).toBe(toolMeshKey('crowbar', false));
    const length = (loaded: boolean) => { const [lo, hi] = modelBounds(toolModel('harpoon', loaded).model); return hi[2] - lo[2]; };
    expect(length(true)).toBeGreaterThan(length(false));
  });
  it('holds the hand and tool in front of the camera near plane and close to the diver, not out in the scene', () => {
    // 相机近裁剪面 0.08（assets/scene.pack.ts）；手和工具离眼睛不超过 1.5 米。
    expect(LAB_MESH_KEYS).toContain(HAND_MESH);
    const hand = GAME_MESHES[HAND_MESH];
    expect(hand.id).toBe(handModel().id);
    const [handLo, handHi] = modelBounds(hand);
    expect(HAND_VIEW.pivot[2] + handHi[2]).toBeLessThan(-0.08);
    // A rotation cannot put any voxel nearer the camera than its distance from the knuckles.
    const radius = Math.hypot(...handLo.map((v,i) => Math.max(Math.abs(v), Math.abs(handHi[i])) + hand.unit/2));
    expect(HAND_VIEW.knuckles[2] + radius).toBeLessThan(-0.08);
    for (const tool of COMBAT.tools) {
      // 按显示层静止时的摆法算工具包围盒八个角在相机空间里的位置：工具先缩放、绕 X 倾斜，挂在拳心；手再按朝向转。
      const held = toolModel(tool, true), pivot = held.model.pivot ?? [0, 0, 0];
      const [lo, hi] = modelBounds(held.model);
      const tilt: Q = [Math.sin(held.tilt / 2), 0, 0, Math.cos(held.tilt / 2)];
      const rest = facingQuat(-HAND_VIEW.yaw, HAND_VIEW.pitch);
      for (const pick of [0, 1, 2, 3, 4, 5, 6, 7]) {
        const corner = [0, 1, 2].map(i => ((pick >> i) & 1 ? hi[i] : lo[i]) - pivot[i]);
        const inHand = rotate(tilt, corner.map(v => v * held.scale)).map((v, i) => v + HAND_VIEW.grip[i]);
        const eye = rotate(rest, inHand).map((v, i) => v + HAND_VIEW.pivot[i]);
        expect(Math.hypot(...eye), tool).toBeLessThan(1.5);
      }
    }
    expect(TUNING.playerRadius).toBeGreaterThan(0);
  });
  it('moors the dive boat with its ladder at the boarding point, and the diver does not spawn inside the hull', () => {
    // 模型里登船梯在右舷 x 0.86–0.91、z 0.6–1.0。
    const ladder = [0.885 + DIVE_BOAT.origin[0], 0.8 + DIVE_BOAT.origin[2]];
    expect(Math.hypot(ladder[0] - TUNING.ladder[0], ladder[1] - TUNING.ladder[2])).toBeLessThan(0.3);
    const { pos, size } = DIVE_BOAT.collider, r = TUNING.playerRadius;
    const touching = (p: readonly number[]) => [0, 1, 2].every(i => Math.abs(p[i] - pos[i]) < size[i] / 2 + r);
    expect(touching(TUNING.spawn)).toBe(false);
    // 船梯贴着船身：潜水员停在船梯外侧半米处不碰船身，而且够得着上船。
    const beside = [TUNING.ladder[0] + 0.5, TUNING.ladder[1], TUNING.ladder[2]];
    expect(touching(beside)).toBe(false);
    expect(Math.hypot(...beside.map((v, i) => v - TUNING.ladder[i]))).toBeLessThan(TUNING.interactDistance);
  });
});
