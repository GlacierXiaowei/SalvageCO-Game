import type { AssetRegistry } from '@forgeax/engine/assets-runtime';
import type { EntityHandle, World } from '@forgeax/engine/ecs';
import { createMeshBuilder } from '@forgeax/engine/geometry';
import { Collider, ColliderShapeValue, type PhysicsWorld } from '@forgeax/engine/physics';
import { Lines, LineWidthUnitsValue, Materials, MeshFilter, MeshRenderer } from '@forgeax/engine/render';
import { GlobalTransform, Transform } from '@forgeax/engine/scene';
import type { V3 } from '../data/voxel-shapes.ts';

const corners = Array.from({ length: 8 }, (_, i) => [i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1]);
const edges = corners.flatMap((_, i) => [1, 2, 4].flatMap(bit => i & bit ? [] : [i, i | bit]));

export function createCollisionWireframe(world: World, assets: AssetRegistry, legacy: boolean) {
  const mesh = assets.create(createMeshBuilder({
    attributes: { position: Float32Array.from(corners.flat()) },
    indices: edges,
    submeshes: [{ topology: 'line-list' }],
  }).build().unwrap()).unwrap();
  const material = assets.create(Materials.unlit(legacy ? [1, .58, .14, 1] : [.16, 1, .84, 1], {
    renderState: { depthCompare: 'always', depthWriteEnabled: false, fog: false },
  })).unwrap();
  const lines = new Map<EntityHandle, EntityHandle>();
  return {
    draw(bodies: Iterable<EntityHandle>) {
      const physics = world.getResource<PhysicsWorld>('PhysicsWorld');
      const seen = new Set<EntityHandle>();
      for (const entity of bodies) {
        const shape = world.get(entity, Collider).unwrap();
        if (shape.shape !== ColliderShapeValue.cuboid || !physics.hasBody(entity)) continue;
        const { world: matrix } = world.get(entity, GlobalTransform).unwrap();
        const { position, rotation } = physics.getBodyMotion!(entity).unwrap();
        const scale: V3 = [
          shape.halfExtents[0] * Math.hypot(matrix[0], matrix[1], matrix[2]),
          shape.halfExtents[1] * Math.hypot(matrix[4], matrix[5], matrix[6]),
          shape.halfExtents[2] * Math.hypot(matrix[8], matrix[9], matrix[10]),
        ];
        const pose = { pos: [...position], quat: [...rotation], scale };
        const line = lines.get(entity);
        if (line !== undefined) world.set(line, Transform, pose).unwrap();
        else lines.set(entity, world.spawn({ component: Transform, data: pose },
          { component: MeshFilter, data: { assetHandle: mesh } },
          { component: MeshRenderer, data: { materials: [material] } },
          { component: Lines, data: { width: 2, widthUnits: LineWidthUnitsValue.pixels } },
        ).unwrap());
        seen.add(entity);
      }
      for (const [entity, line] of lines) if (!seen.has(entity)) {
        world.despawn(line).unwrap();
        lines.delete(entity);
      }
      const otherBodies = Array.from(world.query({ with: [Collider] }).unwrap())
        .filter(({entity}) => !seen.has(entity) && physics.hasBody(entity)).length;
      return { cargoBodies: seen.size, otherBodies, edges: seen.size * (edges.length / 2) };
    },
    dispose() {
      for (const line of lines.values()) world.despawn(line).unwrap();
      assets.release(material).unwrap();
      assets.release(mesh).unwrap();
    },
  };
}
