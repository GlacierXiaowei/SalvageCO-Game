import { createMeshBuilder } from '@forgeax/engine/geometry';
import { definePack } from '@forgeax/engine/pack/source';
import { ok, type AssetError, type MeshAsset, type Result } from '@forgeax/engine/types';
import { VOXEL_SURFACE_ORDER } from '../src/data/palette.ts';
import { VOXEL_SAMPLES } from '../src/data/voxel-samples.ts';
import { meshVoxels, type VoxelMesh } from '../src/logic/voxel-mesh.ts';
import { voxelizeModel } from '../src/logic/voxelize.ts';
import { PACKAGE_IDS } from './shared/asset-refs.ts';

/** 每个面向四周多盖住的宽度（体素边长的比例），盖住合并面之间的缝；见 meshVoxels。 */
export const SEAM_OVERLAP = 0.02;

/** 体素模型的材质槽，顺序即 VOXEL_SURFACE_ORDER；MeshRenderer 按这个顺序挂 voxel-* 材质。 */
export const VOXEL_MATERIALS = VOXEL_SURFACE_ORDER.map(surface => `voxel-${surface}`);

/** 体素网格交给引擎：每类表面一个子网格，空的类不出子网格；颜色全在顶点色里。 */
export function voxelMeshAsset(mesh: VoxelMesh, mergeMatte = false): Result<MeshAsset, AssetError> {
  // Keep glow and cockpit-glass at their original material binding indices.
  const builder = createMeshBuilder({ materialSlots: VOXEL_SURFACE_ORDER.map(slotName => ({ slotName })) });
  const vertices = builder.appendVertices({ position: mesh.positions, normal: mesh.normals, color: mesh.colors });
  if (!vertices.ok) return vertices;
  let offset = 0;
  for (const [slot, surface] of VOXEL_SURFACE_ORDER.entries()) {
    if (mergeMatte && (surface === 'metal' || surface === 'gloss')) continue;
    const groups = mergeMatte && surface === 'matte' ? ['matte', 'metal', 'gloss'] as const : [surface];
    let count = 0;
    for (const group of groups) {
      const indices = mesh.groups[group];
      if (!indices.length) continue;
      const appended = builder.appendIndices(indices);
      if (!appended.ok) return appended;
      count += indices.length;
    }
    if (!count) continue;
    const added = builder.addSubmesh({ indexOffset: offset, indexCount: count, topology: 'triangle-list', materialSlot: slot });
    if (!added.ok) return added;
    offset += count;
  }
  return builder.build();
}

export default definePack({
  schemaVersion: '2.0.0', packageId: PACKAGE_IDS.voxels, name: 'Salvage / Voxel samples',
  build() {
    const out: Record<string, MeshAsset> = {};
    for (const model of VOXEL_SAMPLES) {
      const mesh = voxelMeshAsset(meshVoxels(voxelizeModel(model), model.unit * SEAM_OVERLAP));
      if (!mesh.ok) return mesh;
      out[`mesh/sample/${model.id}`] = mesh.value;
    }
    return ok(out);
  },
});
