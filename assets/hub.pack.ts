import { createMeshBuilder } from '@forgeax/engine/geometry';
import { definePack } from '@forgeax/engine/pack/source';
import { Materials } from '@forgeax/engine/render';
import { ok, RenderQueue, type AssetError, type MeshAsset, type Result, type TextureAsset } from '@forgeax/engine/types';
import { HUB_ASSETS } from '../src/data/hub-model.ts';
import { LOBBY_SUB } from '../src/data/lobby-layout.ts';
import { FREIGHTER_PREVIEW_X } from '../src/data/room-modules.ts';
import { meshVoxels } from '../src/logic/voxel-mesh.ts';
import { voxelizeModel } from '../src/logic/voxelize.ts';
import { PACKAGE_IDS } from './shared/asset-refs.ts';
import { SEAM_OVERLAP, voxelMeshAsset } from './voxels.pack.ts';

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function lobbyFogDensityTexture(): TextureAsset {
  const width = 32;
  const height = 16;
  const depth = 32;
  const data = new Uint8Array(width * height * depth);
  for (let z = 0; z < depth; z++) {
    const w = (z + 0.5) / depth;
    const zMask = smoothstep(0, 0.30, w) * smoothstep(1, 0.90, w);
    const zWeight = 0.40 + 0.60 * smoothstep(0.22, 0.80, w);
    for (let y = 0; y < height; y++) {
      const v = (y + 0.5) / height;
      const yMask = smoothstep(0.05, 0.28, v) * smoothstep(1, 0.78, v);
      for (let x = 0; x < width; x++) {
        const u = (x + 0.5) / width;
        const xMask = smoothstep(0, 0.24, u) * smoothstep(1, 0.76, u);
        const density = xMask * yMask * zMask * zWeight;
        data[(z * height + y) * width + x] = Math.round(Math.max(0, Math.min(1, density)) * 210);
      }
    }
  }
  return {
    kind: 'texture',
    shape: { viewDimension: '3d', extent: { width, height, depth } },
    format: 'r8unorm',
    colorSpace: 'linear',
    mips: { kind: 'none' },
    data,
  };
}

function dnaTankMesh(): Result<MeshAsset, AssetError> {
  const radius = 0.80;
  const y0 = 0.92;
  const y1 = 3.48;
  const segments = 32;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];

  for (let ring = 0; ring < 2; ring++) {
    const y = ring === 0 ? y0 : y1;
    for (let i = 0; i <= segments; i++) {
      const u = i / segments;
      const theta = u * Math.PI * 2;
      const c = Math.cos(theta);
      const s = Math.sin(theta);
      positions.push(c * radius, y, s * radius);
      normals.push(c, 0, s);
      uvs.push(u, ring);
      colors.push(1, 1, 1, 1);
    }
  }

  const stride = segments + 1;
  for (let i = 0; i < segments; i++) {
    const a = i;
    const b = i + 1;
    const c = stride + i;
    const d = stride + i + 1;
    indices.push(a, c, b, b, c, d);
  }

  const builder = createMeshBuilder();
  const vertices = builder.appendVertices({
    position: new Float32Array(positions),
    normal: new Float32Array(normals),
    uv: new Float32Array(uvs),
    color: new Float32Array(colors),
  });
  if (!vertices.ok) return vertices;
  const idx = builder.appendIndices(indices);
  if (!idx.ok) return idx;
  return builder.build();
}

export default definePack({
  schemaVersion: '2.0.0',
  packageId: PACKAGE_IDS.hub,
  name: 'Salvage / Survey vessel',
  build() {
    const out: Record<string, MeshAsset | TextureAsset | ReturnType<typeof Materials.standard>> = {};
    for (const { id, build } of HUB_ASSETS) {
      const { model } = build();
      const mesh = voxelMeshAsset(meshVoxels(voxelizeModel(model), model.unit * SEAM_OVERLAP));
      if (!mesh.ok) return mesh;
      out['mesh/chunk/' + id] = mesh.value;
    }
    const tankMesh = dnaTankMesh();
    if (!tankMesh.ok) return tankMesh;
    out['mesh/dna-tank'] = tankMesh.value;
    const screen = createMeshBuilder();
    const vertices = screen.appendVertices({
      position:new Float32Array([-.722,1.73,-.79, -.722,1.73,.79, -.722,2.83,.79, -.722,2.83,-.79]),
      normal:new Float32Array([-1,0,0,-1,0,0,-1,0,0,-1,0,0]),
      uv:new Float32Array([0,0,1,0,1,1,0,1]), color:new Float32Array(16).fill(1),
    });
    if(!vertices.ok)return vertices;
    const indices=screen.appendIndices([0,1,2,0,2,3]);
    if(!indices.ok)return indices;
    const screenMesh=screen.build();
    if(!screenMesh.ok)return screenMesh;
    out['mesh/slot-crt']=screenMesh.value;
    out['material/slot-crt']=Materials.standard({surfaceModule:'salvage_lobby::slot_crt',
      parameters:[{name:'travel',type:'vec3'}],values:{travel:[0,0,0]}});
    out['texture/lobby-fog-density'] = lobbyFogDensityTexture();
    const water = (pool: number) => Materials.standard({
      surfaceModule: 'salvage_lobby::water',
      parameters: [{ name: 'pool', type: 'f32' }, { name: 'subCenter', type: 'vec3' }],
      values: { pool, subCenter: [FREIGHTER_PREVIEW_X + LOBBY_SUB.start[0], LOBBY_SUB.start[1], LOBBY_SUB.start[2]] },
    });
    return ok({
      ...out,
      'material/pool-water': water(1),
      'material/open-water': water(0),
      'material/dna-tank': Materials.standard({
        surfaceModule: 'salvage_lobby::dna_tank',
        parameters: [{ name: 'glow', type: 'f32' }],
        values: { glow: 1 },
        queue: RenderQueue.Transparent,
        renderState: {
          depthWriteEnabled: false,
          cullMode: 'none',
          blend: {
            color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha', operation: 'add' },
            alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' },
          },
        },
      }),
    });
  },
});
